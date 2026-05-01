# PRD急诊室

> 让你评审时有底气，不怕被怼

PRD急诊室是一个帮助产品经理在需求评审前建立信心的AI工具。它会从8个评审角色视角（开发、测试、运营、老板、法务等）全面分析你的PRD，找出可能被质疑的地方，并给出具体的修改建议和应对话术。

## 快速开始

### 1. 启动服务器

```bash
cd prd-emergency-room
python server.py
```

### 2. 打开浏览器

访问 [http://localhost:8080](http://localhost:8080)

### 3. 使用流程

1. 粘贴你的PRD内容到文本框
2. 点击"开始诊断"
3. 查看风险评估报告
4. 查看优化版本 / 导出报告

## 功能特性

- **8维度评审**：需求完整性、边界条件、数据指标、依赖风险、业务逻辑、优先级、合规风险、沟通风险
- **信心值评分**：直观展示PRD准备程度
- **应对话术**：每个风险点都给出"如何回应质疑"的具体话术
- **情感支持**：鼓励文案贯穿始终，减少评审焦虑
- **优化版本**：AI生成优化后的PRD
- **导出报告**：支持Markdown和JSON格式
- **历史记录**：本地保存分析历史（最多20条）
- **新人引导**：首次使用时的步骤引导

## 技术栈

- 前端：HTML + CSS + JavaScript（原生，无框架依赖）
- 后端：Python标准库（http.server）
- AI模型：智谱GLM-5.1

## 项目结构

```
prd-emergency-room/
├── index.html          # 主页面
├── server.py           # 本地代理服务器
├── css/
│   └── style.css       # 样式文件
├── js/
│   ├── api.js          # API调用层
│   ├── app.js          # 主应用逻辑
│   ├── renderer.js     # 报告渲染
│   ├── export.js       # 导出功能
│   └── guide.js        # 新人引导
└── README.md           # 项目说明
```

## 注意事项

- 需要Python 3环境
- 需要联网（调用智谱AI API）
- API Key已内置在server.py中，如需更换请编辑server.py中的`ZHIPU_API_KEY`变量
