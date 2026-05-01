/**
 * PRD虚拟评审团 - 数据持久化层
 * 内存缓存 + 服务端文件持久化
 * 数据存储在服务器 data/ 目录下的 JSON 文件中
 */

const Store = (() => {
    const KEYS = {
        TASKS: 'vrt_tasks',              // 评审任务列表
        SETTINGS: 'vrt_settings',        // 用户设置
        USER_PROMPTS: 'vrt_user_prompts', // 用户自定义prompt
        LLM_CONFIGS: 'vrt_llm_configs',   // 大模型配置列表
    };

    // 内存缓存
    let cache = {};
    let saveTimer = null;

    // ============ 初始化与持久化 ============

    async function loadFromServer() {
        try {
            const resp = await fetch('/api/data/load');
            const result = await resp.json();
            if (result.success && result.data) {
                cache = result.data;
                console.log('[Store] 数据已从服务器加载');
            }
        } catch (e) {
            console.warn('[Store] 从服务器加载数据失败，使用空缓存:', e);
            cache = {};
        }
    }

    function saveToServer() {
        // 防抖：500ms 内多次写入只触发一次保存
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(async () => {
            try {
                await fetch('/api/data/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ data: cache })
                });
            } catch (e) {
                console.error('[Store] 保存到服务器失败:', e);
            }
        }, 500);
    }

    // ============ 内部读写 ============

    function _get(key) {
        return cache[key];
    }

    function _set(key, value) {
        cache[key] = value;
        saveToServer();
    }

    // ============ 评审任务 CRUD ============

    function getTasks() {
        return _get(KEYS.TASKS) || [];
    }

    function saveTasks(tasks) {
        _set(KEYS.TASKS, tasks);
    }

    function createTask(name, prdText, prdFileName) {
        const tasks = getTasks();
        const task = {
            id: generateId(),
            name: name || '未命名评审任务',
            prdText: prdText,
            prdFileName: prdFileName || '',
            createdAt: new Date().toLocaleString('zh-CN'),
            updatedAt: new Date().toLocaleString('zh-CN'),
            meetings: []
        };
        tasks.unshift(task);
        if (tasks.length > 10) tasks.length = 10;
        saveTasks(tasks);
        return task;
    }

    function getTask(taskId) {
        return getTasks().find(t => t.id === taskId) || null;
    }

    function updateTask(taskId, updates) {
        const tasks = getTasks();
        const idx = tasks.findIndex(t => t.id === taskId);
        if (idx === -1) return null;
        Object.assign(tasks[idx], updates, { updatedAt: new Date().toLocaleString('zh-CN') });
        saveTasks(tasks);
        return tasks[idx];
    }

    function deleteTask(taskId) {
        saveTasks(getTasks().filter(t => t.id !== taskId));
    }

    // ============ 评审会 CRUD ============

    function addMeeting(taskId, meetingType, meetingName) {
        const task = getTask(taskId);
        if (!task) return null;
        const meeting = {
            id: generateId(),
            type: meetingType,
            name: meetingName,
            roles: [],
            rounds: [],
            createdAt: new Date().toLocaleString('zh-CN'),
            status: 'pending'
        };
        task.meetings.push(meeting);
        updateTask(taskId, { meetings: task.meetings });
        return meeting;
    }

    function getMeeting(taskId, meetingId) {
        const task = getTask(taskId);
        if (!task) return null;
        return task.meetings.find(m => m.id === meetingId) || null;
    }

    function updateMeeting(taskId, meetingId, updates) {
        const task = getTask(taskId);
        if (!task) return null;
        const meeting = task.meetings.find(m => m.id === meetingId);
        if (!meeting) return null;
        Object.assign(meeting, updates);
        updateTask(taskId, { meetings: task.meetings });
        return meeting;
    }

    // ============ 评审轮次 CRUD ============

    function addRound(taskId, meetingId, roundData) {
        const meeting = getMeeting(taskId, meetingId);
        if (!meeting) return null;
        const round = {
            id: generateId(),
            roundNumber: meeting.rounds.length + 1,
            scanResult: roundData.scanResult || null,
            roleResults: roundData.roleResults || [],
            detailResult: roundData.detailResult || null,
            createdAt: new Date().toLocaleString('zh-CN'),
            userNote: ''
        };
        meeting.rounds.push(round);
        meeting.status = 'in_progress';
        updateMeeting(taskId, meetingId, { rounds: meeting.rounds, status: 'in_progress' });
        return round;
    }

    function updateRound(taskId, meetingId, roundId, updates) {
        const meeting = getMeeting(taskId, meetingId);
        if (!meeting) return null;
        const round = meeting.rounds.find(r => r.id === roundId);
        if (!round) return null;
        Object.assign(round, updates);
        updateMeeting(taskId, meetingId, { rounds: meeting.rounds });
        return round;
    }

    function updateRound(taskId, meetingId, roundId, updates) {
        const meeting = getMeeting(taskId, meetingId);
        if (!meeting) return null;
        const round = meeting.rounds.find(r => r.id === roundId);
        if (!round) return null;
        Object.assign(round, updates);
        updateMeeting(taskId, meetingId, { rounds: meeting.rounds });
        return round;
    }

    // ============ 设置管理 ============

    const DEFAULT_PRESET_MODELS = [
        { id: 'glm-4-flash', label: 'GLM-4-Flash（快速·免费）', desc: '推荐日常使用' },
        { id: 'glm-4-plus', label: 'GLM-4-Plus（均衡）', desc: '' },
        { id: 'glm-5.1', label: 'GLM-5.1（深度·慢速）', desc: '重要评审前使用' }
    ];

    function getPresetModels() {
        const models = _get('vrt_preset_models');
        if (models && models.length > 0) return models;
        // 首次使用，写入默认值
        _set('vrt_preset_models', DEFAULT_PRESET_MODELS);
        return DEFAULT_PRESET_MODELS;
    }

    function removePresetModel(modelId) {
        const models = getPresetModels().filter(m => m.id !== modelId);
        _set('vrt_preset_models', models);
        // 如果删除的是当前选中的预设模型，切换到第一个剩余的
        const current = getSetting('model', '');
        if (current === modelId) {
            if (models.length > 0) {
                saveSetting('model', models[0].id);
            } else {
                // 没有预设模型了，清除选择
                cache[KEYS.SETTINGS] = cache[KEYS.SETTINGS] || {};
                delete cache[KEYS.SETTINGS]['model'];
                saveToServer();
            }
        }
    }

    function getSettings() {
        return _get(KEYS.SETTINGS) || {};
    }

    function saveSetting(key, value) {
        const settings = getSettings();
        settings[key] = value;
        _set(KEYS.SETTINGS, settings);
    }

    function getSetting(key, defaultValue) {
        const settings = getSettings();
        return settings[key] !== undefined ? settings[key] : defaultValue;
    }

    // ============ 大模型配置 CRUD ============

    function getLLMConfigs() {
        return _get(KEYS.LLM_CONFIGS) || [];
    }

    function saveLLMConfigs(configs) {
        _set(KEYS.LLM_CONFIGS, configs);
    }

    function addLLMConfig(config) {
        const configs = getLLMConfigs();
        config.id = generateId();
        config.createdAt = new Date().toLocaleString('zh-CN');
        config.isVerified = false;
        configs.push(config);
        saveLLMConfigs(configs);
        return config;
    }

    function updateLLMConfig(id, updates) {
        const configs = getLLMConfigs();
        const idx = configs.findIndex(c => c.id === id);
        if (idx === -1) return null;
        Object.assign(configs[idx], updates);
        saveLLMConfigs(configs);
        return configs[idx];
    }

    function deleteLLMConfig(id) {
        saveLLMConfigs(getLLMConfigs().filter(c => c.id !== id));
        // 如果删除的是当前使用的模型，切换回默认
        const currentId = _get('prd_llm_current');
        if (currentId === id) {
            _set('prd_llm_current', null);
        }
    }

    function getCurrentLLMConfig() {
        const currentId = _get('prd_llm_current');
        if (currentId) {
            const configs = getLLMConfigs();
            const found = configs.find(c => c.id === currentId);
            if (found) return found;
        }
        return null;
    }

    function setCurrentLLMConfig(id) {
        _set('prd_llm_current', id);
    }

    function clearCurrentLLMConfig() {
        _set('prd_llm_current', null);
    }

    // ============ 工具函数 ============

    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
    }

    function clearAll() {
        Object.values(KEYS).forEach(k => { cache[k] = null; });
        saveToServer();
    }

    function getStorageUsage() {
        // 计算内存缓存大小
        let total = 0;
        const json = JSON.stringify(cache);
        total = json.length;
        return {
            used: (total / 1024).toFixed(1) + ' KB',
            limit: '无限制（本地文件存储）',
            percent: 'N/A',
            location: 'data/ 目录（服务器本地文件）'
        };
    }

    return {
        loadFromServer,
        getTasks, createTask, getTask, updateTask, deleteTask,
        addMeeting, getMeeting, updateMeeting,
        addRound, updateRound,
        getSettings, saveSetting, getSetting,
        getPresetModels, removePresetModel,
        getLLMConfigs, saveLLMConfigs, addLLMConfig, updateLLMConfig, deleteLLMConfig,
        getCurrentLLMConfig, setCurrentLLMConfig, clearCurrentLLMConfig,
        clearAll, getStorageUsage
    };
})();
