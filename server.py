#!/usr/bin/env python3
"""
PRD虚拟评审团 - 本地代理服务器
解决浏览器CORS跨域问题，代理转发请求到智谱AI API
支持Word文档解析、RAG文档检索
"""

import http.server
import json
import urllib.request
import urllib.error
import os
import cgi
import io
import re
import math
import hashlib
from collections import Counter

# ============ 配置 ============
ZHIPU_API_URL = "https://open.bigmodel.cn/api/paas/v4"
ZHIPU_API_KEY = "544e99a4ab3b480fb14d03beb3f342a1.zHgAmCnLLKocXwsQ"
DEFAULT_MODEL = "glm-4-flash"
PORT = 8080

# RAG 配置
RAG_DIR = "rag_files"          # RAG 文档存储目录
RAG_INDEX_DIR = "rag_index"    # RAG 索引存储目录
RAG_MAX_FILES = 5              # 每角色最多文件数
RAG_MAX_FILE_SIZE = 5 * 1024 * 1024  # 单文件最大 5MB
RAG_MAX_CONTEXT = 5000         # RAG 片段最大字符数
RAG_TOP_K = 3                  # 检索返回 Top K 片段
RAG_CHUNK_SIZE = 500           # 文本切分块大小（字符数）
RAG_CHUNK_OVERLAP = 50         # 切分重叠字符数

MODEL_CONFIG = {
    "glm-4-flash": {"timeout": 120, "max_tokens": 4096, "label": "GLM-4-Flash（快速·免费）"},
    "glm-4-plus":  {"timeout": 180, "max_tokens": 4096, "label": "GLM-4-Plus（均衡）"},
    "glm-5.1":     {"timeout": 600, "max_tokens": 8192, "label": "GLM-5.1（深度·慢速）"},
}

# 尝试导入docx解析库
try:
    from docx import Document
    HAS_DOCX = True
except ImportError:
    HAS_DOCX = False
    print("[WARN] python-docx未安装，Word文档解析不可用。安装命令: pip install python-docx")

# 尝试导入PDF解析库
try:
    import PyPDF2
    HAS_PDF = True
except ImportError:
    HAS_PDF = False
    print("[WARN] PyPDF2未安装，PDF解析不可用。安装命令: pip install PyPDF2 --break-system-packages")

# ==============================
# 文档解析
# ==============================

def parse_docx(file_bytes):
    """解析Word文档，提取纯文本"""
    if not HAS_DOCX:
        return None, "python-docx未安装"
    try:
        doc = Document(io.BytesIO(file_bytes))
        paragraphs = []
        for para in doc.paragraphs:
            text = para.text.strip()
            if text:
                paragraphs.append(text)
        for table in doc.tables:
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells]
                if any(cells):
                    paragraphs.append(" | ".join(cells))
        return "\n".join(paragraphs), None
    except Exception as e:
        return None, f"Word文档解析失败: {str(e)}"

def parse_pdf(file_bytes):
    """解析PDF文档，提取纯文本"""
    if not HAS_PDF:
        return None, "PyPDF2未安装"
    try:
        reader = PyPDF2.PdfReader(io.BytesIO(file_bytes))
        paragraphs = []
        for page in reader.pages:
            text = page.extract_text()
            if text and text.strip():
                paragraphs.append(text.strip())
        return "\n".join(paragraphs), None
    except Exception as e:
        return None, f"PDF解析失败: {str(e)}"

def parse_markdown(file_bytes):
    try:
        return file_bytes.decode("utf-8"), None
    except Exception as e:
        return None, f"Markdown解析失败: {str(e)}"

def parse_txt(file_bytes):
    try:
        return file_bytes.decode("utf-8"), None
    except:
        try:
            return file_bytes.decode("gbk"), None
        except Exception as e:
            return None, f"文本文件解析失败: {str(e)}"

def parse_file(file_bytes, filename):
    """根据文件扩展名自动选择解析器"""
    fn = filename.lower()
    if fn.endswith(".docx"):
        return parse_docx(file_bytes)
    elif fn.endswith(".pdf"):
        return parse_pdf(file_bytes)
    elif fn.endswith(".md") or fn.endswith(".markdown"):
        return parse_markdown(file_bytes)
    elif fn.endswith(".txt"):
        return parse_txt(file_bytes)
    else:
        return None, f"不支持的文件格式: {filename}"

# ==============================
# TF-IDF 检索引擎（纯 Python 实现）
# ==============================

class TFIDFEngine:
    """轻量级 TF-IDF 检索引擎，无需外部依赖"""

    def __init__(self):
        self.vocabulary = {}       # 词 → 索引
        self.idf = {}              # 词 → IDF 值
        self.chunks = []           # [{text, vector, filename}]
        self.doc_count = 0

    def _tokenize(self, text):
        """中文分词：按字符级别切分 + 简单的二元组"""
        text = text.lower().strip()
        # 提取中文词（连续中文字符作为词）
        chinese_words = re.findall(r'[\u4e00-\u9fff]{2,}', text)
        # 提取英文词
        english_words = re.findall(r'[a-zA-Z]{2,}', text.lower())
        # 提取数字
        numbers = re.findall(r'\d+', text)
        return chinese_words + english_words + numbers

    def _compute_tf(self, tokens):
        """计算词频 TF"""
        tf = Counter(tokens)
        total = len(tokens)
        if total == 0:
            return {}
        return {word: count / total for word, count in tf.items()}

    def build_index(self, chunks_data):
        """构建索引
        chunks_data: [{"text": str, "filename": str}, ...]
        """
        self.chunks = []
        self.doc_count = len(chunks_data)

        # 第一遍：构建词汇表和文档频率
        doc_freq = Counter()  # 每个词出现在多少个文档中
        all_token_lists = []

        for chunk in chunks_data:
            tokens = self._tokenize(chunk["text"])
            all_token_lists.append(tokens)
            unique_tokens = set(tokens)
            for token in unique_tokens:
                doc_freq[token] += 1

        # 构建 IDF
        self.idf = {}
        for word, freq in doc_freq.items():
            self.idf[word] = math.log((self.doc_count + 1) / (freq + 1)) + 1

        # 第二遍：计算每个 chunk 的 TF-IDF 向量
        for i, chunk in enumerate(chunks_data):
            tokens = all_token_lists[i]
            tf = self._compute_tf(tokens)
            vector = {}
            for word, tf_val in tf.items():
                if word in self.idf:
                    vector[word] = tf_val * self.idf[word]
            self.chunks.append({
                "text": chunk["text"],
                "filename": chunk.get("filename", ""),
                "vector": vector
            })

    def search(self, query, top_k=3, max_chars=5000):
        """检索与 query 最相关的 top_k 个片段"""
        if not self.chunks:
            return ""

        query_tokens = self._tokenize(query)
        query_tf = self._compute_tf(query_tokens)
        query_vector = {}
        for word, tf_val in query_tf.items():
            if word in self.idf:
                query_vector[word] = tf_val * self.idf[word]

        if not query_vector:
            return ""

        # 计算余弦相似度
        scores = []
        for i, chunk in enumerate(self.chunks):
            score = self._cosine_similarity(query_vector, chunk["vector"])
            if score > 0:
                scores.append((score, i))

        scores.sort(key=lambda x: x[0], reverse=True)

        # 取 Top K，拼接结果（不超过 max_chars）
        result_parts = []
        total_chars = 0
        seen_texts = set()

        for score, idx in scores[:top_k]:
            text = self.chunks[idx]["text"].strip()
            # 去重
            text_hash = hashlib.md5(text.encode()).hexdigest()[:8]
            if text_hash in seen_texts:
                continue
            seen_texts.add(text_hash)

            if total_chars + len(text) > max_chars:
                # 截断最后一个片段
                remaining = max_chars - total_chars
                if remaining > 50:
                    result_parts.append(text[:remaining] + "...")
                break
            result_parts.append(text)
            total_chars += len(text)

        return "\n\n---\n\n".join(result_parts) if result_parts else ""

    def _cosine_similarity(self, vec_a, vec_b):
        """计算两个稀疏向量的余弦相似度"""
        # 找到共同键
        common_keys = set(vec_a.keys()) & set(vec_b.keys())
        if not common_keys:
            return 0.0

        dot_product = sum(vec_a[k] * vec_b[k] for k in common_keys)
        norm_a = math.sqrt(sum(v * v for v in vec_a.values()))
        norm_b = math.sqrt(sum(v * v for v in vec_b.values()))

        if norm_a == 0 or norm_b == 0:
            return 0.0

        return dot_product / (norm_a * norm_b)

    def to_dict(self):
        """序列化为字典（用于存储）"""
        return {
            "doc_count": self.doc_count,
            "idf": self.idf,
            "chunks": [
                {"text": c["text"], "filename": c["filename"], "vector": c["vector"]}
                for c in self.chunks
            ]
        }

    def from_dict(self, data):
        """从字典反序列化"""
        self.doc_count = data.get("doc_count", 0)
        self.idf = data.get("idf", {})
        self.chunks = data.get("chunks", [])


# ==============================
# RAG 文件管理
# ==============================

def get_role_rag_dir(role_name):
    """获取角色的 RAG 文件目录"""
    # 清理角色名中的特殊字符
    safe_name = re.sub(r'[<>:"/\\|?*]', '_', role_name)
    return os.path.join(RAG_DIR, safe_name)

def get_role_index_path(role_name):
    """获取角色的索引文件路径"""
    safe_name = re.sub(r'[<>:"/\\|?*]', '_', role_name)
    return os.path.join(RAG_INDEX_DIR, f"{safe_name}.json")

def list_rag_files(role_name):
    """列出角色的 RAG 文件"""
    rag_dir = get_role_rag_dir(role_name)
    if not os.path.exists(rag_dir):
        return []
    files = []
    for fname in os.listdir(rag_dir):
        fpath = os.path.join(rag_dir, fname)
        if os.path.isfile(fpath):
            size = os.path.getsize(fpath)
            files.append({
                "filename": fname,
                "size": size,
                "size_label": _format_size(size),
                "modified": os.path.getmtime(fpath)
            })
    files.sort(key=lambda x: x["filename"])
    return files

def _format_size(size):
    if size < 1024:
        return f"{size} B"
    elif size < 1024 * 1024:
        return f"{size / 1024:.1f} KB"
    else:
        return f"{size / (1024 * 1024):.1f} MB"

def delete_rag_file(role_name, filename):
    """删除角色的 RAG 文件"""
    rag_dir = get_role_rag_dir(role_name)
    fpath = os.path.join(rag_dir, filename)
    if os.path.exists(fpath):
        os.remove(fpath)
        return True
    return False

def sync_rag_index(role_name):
    """同步角色的 RAG 索引：解析所有文档 → 切分 → 构建 TF-IDF 索引"""
    rag_dir = get_role_rag_dir(role_name)
    if not os.path.exists(rag_dir):
        return {"success": True, "chunks": 0, "files": 0, "message": "无文档目录"}

    files = [f for f in os.listdir(rag_dir) if os.path.isfile(os.path.join(rag_dir, f))]
    if not files:
        return {"success": True, "chunks": 0, "files": 0, "message": "无文档"}

    # 解析所有文档
    chunks_data = []
    total_chars = 0
    for fname in files:
        fpath = os.path.join(rag_dir, fname)
        try:
            with open(fpath, "rb") as f:
                file_bytes = f.read()
            text, error = parse_file(file_bytes, fname)
            if error or not text:
                continue
            # 切分文本
            file_chunks = _split_text(text, RAG_CHUNK_SIZE, RAG_CHUNK_OVERLAP)
            for chunk in file_chunks:
                chunks_data.append({"text": chunk, "filename": fname})
            total_chars += len(text)
        except Exception as e:
            print(f"[RAG] 解析文件失败 {fname}: {e}")

    if not chunks_data:
        return {"success": True, "chunks": 0, "files": len(files), "message": "文档解析后无内容"}

    # 构建 TF-IDF 索引
    engine = TFIDFEngine()
    engine.build_index(chunks_data)

    # 保存索引
    os.makedirs(RAG_INDEX_DIR, exist_ok=True)
    index_path = get_role_index_path(role_name)
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(engine.to_dict(), f, ensure_ascii=False)

    return {
        "success": True,
        "chunks": len(chunks_data),
        "files": len(files),
        "total_chars": total_chars,
        "message": f"已索引 {len(files)} 个文件，{len(chunks_data)} 个文本块"
    }

def search_rag(role_name, query, top_k=None, max_chars=None):
    """检索角色的 RAG 文档"""
    if top_k is None:
        top_k = RAG_TOP_K
    if max_chars is None:
        max_chars = RAG_MAX_CONTEXT

    index_path = get_role_index_path(role_name)
    if not os.path.exists(index_path):
        return ""

    try:
        with open(index_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        engine = TFIDFEngine()
        engine.from_dict(data)
        return engine.search(query, top_k, max_chars)
    except Exception as e:
        print(f"[RAG] 检索失败: {e}")
        return ""

def _split_text(text, chunk_size=500, overlap=50):
    """将文本切分为重叠的块"""
    if not text or len(text) <= chunk_size:
        return [text] if text else []

    chunks = []
    start = 0
    while start < len(text):
        end = start + chunk_size
        chunk = text[start:end]
        if chunk.strip():
            chunks.append(chunk.strip())
        start += chunk_size - overlap
    return chunks

def get_rag_status(role_name):
    """获取角色的 RAG 状态"""
    files = list_rag_files(role_name)
    index_path = get_role_index_path(role_name)
    has_index = os.path.exists(index_path)

    index_info = None
    if has_index:
        try:
            with open(index_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            index_info = {
                "chunks": data.get("doc_count", 0),
                "indexed_at": os.path.getmtime(index_path)
            }
        except:
            pass

    return {
        "files": files,
        "file_count": len(files),
        "has_index": has_index,
        "index_info": index_info,
        "max_files": RAG_MAX_FILES
    }


# ==============================
# HTTP 服务器
# ==============================

class ProxyHandler(http.server.SimpleHTTPRequestHandler):
    """处理API代理请求和静态文件服务"""

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_POST(self):
        if self.path == "/api/analyze":
            self.proxy_to_llm()
        elif self.path == "/api/test-connection":
            self.handle_test_connection()
        elif self.path == "/api/data/save":
            self.handle_data_save()
        elif self.path == "/api/upload-doc":
            self.handle_upload()
        elif self.path == "/api/rag/upload":
            self.handle_rag_upload()
        elif self.path == "/api/rag/delete":
            self.handle_rag_delete()
        elif self.path == "/api/rag/sync":
            self.handle_rag_sync()
        elif self.path == "/api/rag/search":
            self.handle_rag_search()
        else:
            self.send_error(404, "Not Found")

    def do_GET(self):
        if self.path.startswith("/api/rag/status"):
            self.handle_rag_status()
        elif self.path == "/api/data/load":
            self.handle_data_load()
        else:
            super().do_GET()

    # ---- PRD 文档上传 ----

    def handle_upload(self):
        """处理文档上传和解析"""
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type:
            self.send_json_error(400, "不支持的Content-Type")
            return

        try:
            form = cgi.FieldStorage(
                fp=self.rfile,
                headers=self.headers,
                environ={
                    "REQUEST_METHOD": "POST",
                    "CONTENT_TYPE": content_type,
                }
            )
            file_item = form["file"]
            if not file_item.filename:
                self.send_json_error(400, "未找到上传文件")
                return

            file_bytes = file_item.file.read()
            filename = file_item.filename.lower()

            if filename.endswith(".docx"):
                text, error = parse_docx(file_bytes)
            elif filename.endswith(".md") or filename.endswith(".markdown"):
                text, error = parse_markdown(file_bytes)
            elif filename.endswith(".txt"):
                text, error = parse_txt(file_bytes)
            else:
                self.send_json_error(400, f"不支持的文件格式: {filename}")
                return

            if error:
                self.send_json_error(500, error)
                return

            self.send_json_response({
                "success": True,
                "filename": file_item.filename,
                "text": text,
                "char_count": len(text)
            })

        except Exception as e:
            self.send_json_error(500, f"上传处理失败: {str(e)}")

    # ---- RAG 文档上传 ----

    def handle_rag_upload(self):
        """处理 RAG 文档上传"""
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type:
            self.send_json_error(400, "不支持的Content-Type")
            return

        try:
            form = cgi.FieldStorage(
                fp=self.rfile,
                headers=self.headers,
                environ={
                    "REQUEST_METHOD": "POST",
                    "CONTENT_TYPE": content_type,
                }
            )

            role_name = form.getvalue("role", "")
            if not role_name:
                self.send_json_error(400, "缺少角色名称")

            file_item = form["file"]
            if not file_item.filename:
                self.send_json_error(400, "未找到上传文件")
                return

            # 检查文件大小
            file_bytes = file_item.file.read()
            if len(file_bytes) > RAG_MAX_FILE_SIZE:
                self.send_json_error(400, f"文件大小超过限制（最大 {_format_size(RAG_MAX_FILE_SIZE)}）")

            # 检查文件数量
            rag_dir = get_role_rag_dir(role_name)
            os.makedirs(rag_dir, exist_ok=True)
            existing_files = [f for f in os.listdir(rag_dir) if os.path.isfile(os.path.join(rag_dir, f))]
            if len(existing_files) >= RAG_MAX_FILES:
                self.send_json_error(400, f"每个角色最多上传 {RAG_MAX_FILES} 个文件，请先删除旧文件")

            # 保存文件
            safe_filename = re.sub(r'[<>:"/\\|?*]', '_', file_item.filename)
            filepath = os.path.join(rag_dir, safe_filename)
            with open(filepath, "wb") as f:
                f.write(file_bytes)

            # 验证文件可解析
            text, error = parse_file(file_bytes, file_item.filename)
            if error:
                os.remove(filepath)
                self.send_json_error(400, f"文件解析失败: {error}")

            self.send_json_response({
                "success": True,
                "filename": file_item.filename,
                "size": len(file_bytes),
                "size_label": _format_size(len(file_bytes)),
                "char_count": len(text) if text else 0,
                "message": "文件已上传，请点击「同步索引」以更新检索索引"
            })

        except Exception as e:
            self.send_json_error(500, f"上传处理失败: {str(e)}")

    # ---- RAG 文档删除 ----

    def handle_rag_delete(self):
        """删除 RAG 文档"""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(content_length)) if content_length else {}
            role_name = body.get("role", "")
            filename = body.get("filename", "")

            if not role_name or not filename:
                self.send_json_error(400, "缺少角色名称或文件名")

            if delete_rag_file(role_name, filename):
                self.send_json_response({"success": True, "message": f"已删除 {filename}"})
            else:
                self.send_json_error(404, f"文件不存在: {filename}")

        except Exception as e:
            self.send_json_error(500, f"删除失败: {str(e)}")

    # ---- RAG 索引同步 ----

    def handle_rag_sync(self):
        """同步 RAG 索引"""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(content_length)) if content_length else {}
            role_name = body.get("role", "")

            if not role_name:
                self.send_json_error(400, "缺少角色名称")

            result = sync_rag_index(role_name)
            self.send_json_response(result)

        except Exception as e:
            self.send_json_error(500, f"同步失败: {str(e)}")

    # ---- RAG 检索 ----

    def handle_rag_search(self):
        """RAG 检索"""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(content_length)) if content_length else {}
            role_name = body.get("role", "")
            query = body.get("query", "")

            if not role_name or not query:
                self.send_json_error(400, "缺少角色名称或查询文本")

            result = search_rag(role_name, query)
            self.send_json_response({
                "success": True,
                "context": result,
                "char_count": len(result)
            })

        except Exception as e:
            self.send_json_error(500, f"检索失败: {str(e)}")

    # ---- RAG 状态 ----

    def handle_rag_status(self):
        """获取 RAG 状态"""
        try:
            from urllib.parse import urlparse, parse_qs
            parsed = urlparse(self.path)
            params = parse_qs(parsed.query)
            role_name = params.get("role", [""])[0]
            if not role_name:
                self.send_json_error(400, "缺少角色名称")

            status = get_rag_status(role_name)
            self.send_json_response(status)

        except Exception as e:
            self.send_json_error(500, f"获取状态失败: {str(e)}")

    # ---- 数据持久化 ----

    DATA_DIR = "data"

    def handle_data_load(self):
        """加载所有持久化数据"""
        try:
            os.makedirs(self.DATA_DIR, exist_ok=True)
            data = {}
            for fname in os.listdir(self.DATA_DIR):
                if fname.endswith(".json"):
                    key = fname[:-5]  # 去掉 .json
                    fpath = os.path.join(self.DATA_DIR, fname)
                    with open(fpath, "r", encoding="utf-8") as f:
                        data[key] = json.load(f)
            self.send_json_response({"success": True, "data": data})
        except Exception as e:
            self.send_json_error(500, f"加载数据失败: {str(e)}")

    def handle_data_save(self):
        """保存持久化数据"""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(content_length)) if content_length else {}
            data = body.get("data", {})

            os.makedirs(self.DATA_DIR, exist_ok=True)
            for key, value in data.items():
                fpath = os.path.join(self.DATA_DIR, f"{key}.json")
                with open(fpath, "w", encoding="utf-8") as f:
                    json.dump(value, f, ensure_ascii=False, indent=2)

            self.send_json_response({"success": True, "message": f"已保存 {len(data)} 项数据"})
        except Exception as e:
            self.send_json_error(500, f"保存数据失败: {str(e)}")

    # ---- LLM 通用代理 ----

    def proxy_to_llm(self):
        """通用 LLM 代理，支持 OpenAI 兼容格式的任意模型"""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length)
            data = json.loads(body) if body else {}

            # 判断使用用户自定义模型还是系统预设模型
            api_base = data.get("api_base", "").rstrip("/")
            api_key = data.get("api_key", "")
            model = data.get("model", "")

            # 如果没有提供自定义配置，使用系统预设（智谱）
            if not api_base or not api_key:
                api_base = ZHIPU_API_URL
                api_key = ZHIPU_API_KEY
                model = model or DEFAULT_MODEL

            # 构建 OpenAI 兼容格式的请求
            llm_payload = {
                "model": model,
                "messages": data.get("messages", []),
                "temperature": data.get("temperature", 0.7),
                "top_p": data.get("top_p", 0.9),
                "max_tokens": data.get("max_tokens", 4096),
                "response_format": {"type": "json_object"}
            }

            endpoint = f"{api_base}/chat/completions"
            print(f"[LLM] 请求: {endpoint}, 模型: {model}")
            print(f"[LLM] 请求体: {json.dumps(llm_payload, ensure_ascii=False)[:500]}")
            req_body = json.dumps(llm_payload).encode("utf-8")
            req = urllib.request.Request(
                endpoint,
                data=req_body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {api_key}"
                },
                method="POST"
            )

            # 超时配置
            timeout = 120
            if model in MODEL_CONFIG:
                timeout = MODEL_CONFIG[model]["timeout"]

            with urllib.request.urlopen(req, timeout=timeout) as resp:
                resp_body = resp.read().decode("utf-8")
                resp_data = json.loads(resp_body)
                self.send_json_response(resp_data)

        except urllib.error.HTTPError as e:
            error_msg = e.read().decode("utf-8", errors="replace")
            print(f"[ERROR] LLM API错误: {e.code} - {error_msg}")
            self.send_json_error(e.code, f"LLM API错误: {e.code}", error_msg)
        except urllib.error.URLError as e:
            self.send_json_error(502, f"网络错误: {e.reason}")
        except (BrokenPipeError, ConnectionResetError):
            print("[WARN] 客户端已断开连接")
        except Exception as e:
            print(f"[ERROR] 服务器错误: {str(e)}")
            try:
                self.send_json_error(500, f"服务器错误: {str(e)}")
            except (BrokenPipeError, ConnectionResetError):
                print("[WARN] 客户端已断开连接，无法发送错误响应")

    # ---- 测试模型连接 ----

    def handle_test_connection(self):
        """测试大模型连接是否可用"""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length)
            data = json.loads(body) if body else {}

            api_base = data.get("api_base", "").rstrip("/")
            api_key = data.get("api_key", "")
            model = data.get("model", "")

            if not api_base or not api_key or not model:
                self.send_json_error(400, "缺少必要参数")
                return

            endpoint = f"{api_base}/chat/completions"
            test_payload = {
                "model": model,
                "messages": [{"role": "user", "content": "回复OK即可"}],
                "max_tokens": 10
            }

            req_body = json.dumps(test_payload).encode("utf-8")
            req = urllib.request.Request(
                endpoint,
                data=req_body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {api_key}"
                },
                method="POST"
            )

            with urllib.request.urlopen(req, timeout=10) as resp:
                resp_body = resp.read().decode("utf-8")
                resp_data = json.loads(resp_body)
                content = resp_data.get("choices", [{}])[0].get("message", {}).get("content", "")
                self.send_json_response({
                    "success": True,
                    "message": "连接成功，模型可用",
                    "response": content[:50]
                })

        except urllib.error.HTTPError as e:
            error_msg = e.read().decode("utf-8", errors="replace")
            if e.code == 401:
                self.send_json_error(401, "API Key无效或已过期")
            elif e.code == 404:
                self.send_json_error(404, "模型ID不存在，或API Base地址错误")
            else:
                self.send_json_error(e.code, f"API错误({e.code}): {error_msg[:200]}")
        except urllib.error.URLError as e:
            self.send_json_error(502, "连接超时，请检查网络或API Base地址")
        except Exception as e:
            self.send_json_error(500, f"连接失败: {str(e)}")

    # ---- 工具方法 ----

    def send_json_response(self, data):
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

    def send_json_error(self, code, message, detail=""):
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        error_obj = {"error": True, "status": code, "message": message}
        if detail:
            error_obj["detail"] = detail
        self.wfile.write(json.dumps(error_obj, ensure_ascii=False).encode("utf-8"))

    def log_message(self, format, *args):
        print(f"[{self.log_date_time_string()}] {args[0]}")


def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    os.makedirs(RAG_DIR, exist_ok=True)
    os.makedirs(RAG_INDEX_DIR, exist_ok=True)
    server = http.server.HTTPServer(("localhost", PORT), ProxyHandler)
    print(f"""
╔══════════════════════════════════════╗
║       PRD虚拟评审团 - 本地服务器已启动            ║
╠══════════════════════════════════════╣
║  访问地址: http://localhost:{PORT}                    ║
║  默认模型: {MODEL_CONFIG[DEFAULT_MODEL]['label']:<32s}║
║  Word解析: {'✅ 可用' if HAS_DOCX else '❌ 需安装python-docx':<34s}║
║  PDF解析:  {'✅ 可用' if HAS_PDF else '❌ 需安装PyPDF2':<34s}║
║  RAG目录:  {RAG_DIR:<34s}║
║  按 Ctrl+C 停止服务器                             ║
╚══════════════════════════════════════╝
""")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务器已停止。")
        server.server_close()


if __name__ == "__main__":
    main()
