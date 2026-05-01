/**
 * PRD虚拟评审团 - API调用层
 * 支持全局扫描、角色评审、细节检查三种调用
 * 支持RAG文档检索增强
 * 支持多模型服务商（OpenAI兼容格式）
 */

const PRDApi = (() => {
    const API_BASE = '/api/analyze';

    /**
     * 通用API调用（支持自定义模型配置）
     */
    async function callAPI(systemPrompt, userContent, onProgress) {
        // 检查是否有用户自定义模型配置
        const customConfig = Store.getCurrentLLMConfig();
        const presetModel = Store.getSetting('model', 'glm-4-flash');

        let requestBody;
        // 构建消息列表（智谱API要求必须有user消息）
        const messages = [{ role: 'system', content: systemPrompt }];
        messages.push({ role: 'user', content: userContent || '请按照上述要求进行评审。' });

        if (customConfig) {
            // 使用用户自定义模型
            requestBody = {
                messages: messages,
                model: customConfig.modelId,
                temperature: customConfig.temperature || 0.7,
                top_p: 0.9,
                max_tokens: customConfig.maxTokens || 4096,
                api_base: customConfig.apiBase,
                api_key: customConfig.apiKey
            };
        } else {
            // 使用系统预设模型（智谱）
            const presetModel = Store.getSetting('model', 'glm-4-flash');
            const maxTokens = presetModel === 'glm-5.1' ? 8192 : 4096;
            requestBody = {
                messages: messages,
                model: presetModel,
                temperature: 0.7,
                top_p: 0.9,
                max_tokens: maxTokens
            };
        }

        const response = await fetch(API_BASE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            // 尝试从 detail 中提取 API 厂商的可读错误信息
            let userMsg = '';
            if (err.detail) {
                try {
                    const detailObj = typeof err.detail === 'string' ? JSON.parse(err.detail) : err.detail;
                    userMsg = detailObj.error?.message || detailObj.message || err.detail;
                } catch {
                    userMsg = err.detail;
                }
            }
            if (!userMsg) userMsg = err.message || `请求失败: ${response.status}`;
            throw new Error(userMsg);
        }

        const data = await response.json();
        if (data.error) throw new Error(data.error.message || 'API错误');

        const choice = data.choices?.[0];
        let content = choice?.message?.content || '';

        if (!content && choice?.message?.reasoning_content) {
            throw new Error('模型思考过长，输出被截断。请缩短PRD内容或切换模型。');
        }
        if (!content) throw new Error('API返回内容为空');

        return parseJSON(content);
    }

    /**
     * 解析JSON（容错）
     */
    function parseJSON(content) {
        try { return JSON.parse(content); } catch (e) {}
        const match = content.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (match) try { return JSON.parse(match[1].trim()); } catch (e) {}
        const first = content.indexOf('{');
        const last = content.lastIndexOf('}');
        if (first !== -1 && last !== -1) {
            try { return JSON.parse(content.substring(first, last + 1)); } catch (e) {}
        }
        throw new Error('无法解析API返回的JSON');
    }

    /**
     * 步骤1：全局扫描
     */
    async function scan(prdText, onProgress) {
        onProgress && onProgress('scanning', 0);
        const prompt = PromptSystem.buildScanPrompt(prdText);
        const result = await callAPI(prompt, '', (step, progress) => {
            onProgress && onProgress('scanning', progress);
        });
        onProgress && onProgress('scanning', 100);
        return result;
    }

    /**
     * RAG检索：获取角色的相关参考文档片段
     */
    async function fetchRAGContext(roleName, prdText) {
        try {
            const response = await fetch('/api/rag/search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    role: roleName,
                    query: prdText
                })
            });
            if (!response.ok) return '';
            const data = await response.json();
            if (data.error || !data.context) return '';
            return data.context;
        } catch (e) {
            console.warn('[RAG] 检索失败:', e);
            return '';
        }
    }

    /**
     * 步骤2：角色评审（每个角色一次调用，支持RAG增强）
     */
    async function reviewByRole(meetingName, roleName, prdText, onProgress, historyContext) {
        onProgress && onProgress('reviewing', 0);

        // 尝试获取RAG上下文
        let ragContext = '';
        try {
            ragContext = await fetchRAGContext(roleName, prdText);
            if (ragContext) {
                console.log(`[RAG] 角色"${roleName}"检索到 ${ragContext.length} 字符参考内容`);
            }
        } catch (e) {
            console.warn('[RAG] 检索跳过:', e);
        }

        const prompt = PromptSystem.buildRoleReviewPrompt(meetingName, roleName, prdText, ragContext, historyContext);
        const result = await callAPI(prompt, '', (step, progress) => {
            onProgress && onProgress('reviewing', progress);
        });
        onProgress && onProgress('reviewing', 100);
        return result;
    }

    /**
     * 步骤3：细节检查
     */
    async function detailCheck(prdText, scanResult, roleResults, onProgress) {
        onProgress && onProgress('detailing', 0);
        const prompt = PromptSystem.buildDetailPrompt(prdText, scanResult, roleResults);
        const result = await callAPI(prompt, '', (step, progress) => {
            onProgress && onProgress('detailing', progress);
        });
        onProgress && onProgress('detailing', 100);
        return result;
    }

    /**
     * RAG 文档管理 API
     */
    async function ragUpload(roleName, file) {
        const formData = new FormData();
        formData.append('role', roleName);
        formData.append('file', file);
        const response = await fetch('/api/rag/upload', { method: 'POST', body: formData });
        return await response.json();
    }

    async function ragDelete(roleName, filename) {
        const response = await fetch('/api/rag/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: roleName, filename: filename })
        });
        return await response.json();
    }

    async function ragSync(roleName) {
        const response = await fetch('/api/rag/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: roleName })
        });
        return await response.json();
    }

    async function ragStatus(roleName) {
        const response = await fetch(`/api/rag/status?role=${encodeURIComponent(roleName)}`);
        return await response.json();
    }

    /**
     * 测试大模型连接
     */
    async function testConnection(apiBase, apiKey, modelId) {
        const response = await fetch('/api/test-connection', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                api_base: apiBase,
                api_key: apiKey,
                model: modelId
            })
        });
        return await response.json();
    }

    return { callAPI, scan, reviewByRole, detailCheck, ragUpload, ragDelete, ragSync, ragStatus, testConnection };
})();
