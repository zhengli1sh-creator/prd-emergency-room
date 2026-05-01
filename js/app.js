/**
 * PRD虚拟评审团 - 主应用逻辑
 * 页面路由 + 三步评审流程控制
 */

const App = (() => {
    let currentTaskId = null;
    let currentMeetingId = null;
    let currentRoundData = null;
    let uploadedPrdText = '';
    let uploadedFileName = '';
    let selectedMeetingType = 'internal';
    let reviewCancelled = false;

    // ============ 初始化 ============
    async function init() {
        // 从服务器加载数据
        await Store.loadFromServer();
        bindEvents();
        showPage('home');
        refreshTaskList();
    }

    // ============ 页面路由 ============
    function showPage(pageId) {
        document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
        const page = document.getElementById('page-' + pageId);
        if (page) page.style.display = 'block';
        window.scrollTo(0, 0);
    }

    // ============ 事件绑定 ============
    function bindEvents() {
        // 导航
        el('btn-home').addEventListener('click', () => { showPage('home'); refreshTaskList(); });
        el('btn-back-home').addEventListener('click', () => { showPage('home'); refreshTaskList(); });
        el('btn-back-home2').addEventListener('click', () => { showPage('home'); refreshTaskList(); });
        el('btn-back-task').addEventListener('click', () => openTask(currentTaskId));
        el('btn-back-to-task').addEventListener('click', () => openTask(currentTaskId));
        el('btn-cancel-review').addEventListener('click', () => { reviewCancelled = true; openTask(currentTaskId); });

        // 新建任务
        el('btn-new-task').addEventListener('click', () => { el('input-task-name').value = ''; showPage('new-task'); });
        el('btn-create-task').addEventListener('click', createTask);

        // 新建评审会
        el('btn-new-meeting').addEventListener('click', openNewMeetingPage);
        el('btn-create-meeting').addEventListener('click', createMeeting);

        // 评审会类型选择（由 renderMeetingTypeCards 内部绑定）

        // 意见处理
        el('btn-export-template').addEventListener('click', exportModifyTemplate);
        el('btn-confirm-feedback').addEventListener('click', confirmFeedback);

        // 设置
        el('btn-settings').addEventListener('click', openSettings);
        el('btn-close-settings').addEventListener('click', () => el('settings-modal').style.display = 'none');
        el('btn-clear-data').addEventListener('click', () => { if (confirm('确定清空所有数据？')) { Store.clearAll(); refreshTaskList(); showToast('数据已清空'); } });
        document.querySelector('#settings-modal .modal-overlay').addEventListener('click', () => el('settings-modal').style.display = 'none');

        // 设置页 Tab 切换
        document.querySelectorAll('.settings-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.settings-tab-content').forEach(c => c.style.display = 'none');
                tab.classList.add('active');
                el(tab.dataset.tab).style.display = 'block';
            });
        });

        // 大模型配置
        el('btn-add-llm').addEventListener('click', () => openLLMForm());
        el('btn-cancel-llm').addEventListener('click', () => { el('llm-config-form').style.display = 'none'; editingLLMId = null; });
        el('btn-save-llm').addEventListener('click', saveLLMConfig);
        el('btn-test-llm').addEventListener('click', testLLMConnection);
        el('llm-provider-select').addEventListener('change', applyProviderTemplate);

        // 多轮评审 - 上传PRD弹窗
        el('round-prd-file').addEventListener('change', handleRoundPrdFile);
        el('round-modify-file').addEventListener('change', handleRoundModifyFile);
        el('btn-start-round-review').addEventListener('click', startRoundReview);
        document.querySelector('#upload-prd-modal .modal-overlay').addEventListener('click', () => el('upload-prd-modal').style.display = 'none');
        document.querySelector('#round-detail-modal .modal-overlay').addEventListener('click', () => el('round-detail-modal').style.display = 'none');
        el('btn-export-template-from-detail').addEventListener('click', () => {
            el('round-detail-modal').style.display = 'none';
            loadRoundToFeedback(currentViewingRoundId);
            exportModifyTemplate();
        });
        el('btn-open-feedback-page').addEventListener('click', () => {
            el('round-detail-modal').style.display = 'none';
            loadRoundToFeedback(currentViewingRoundId);
            showPage('result');
        });

        // 角色管理
        el('btn-manage-roles').addEventListener('click', openRoleManage);
        el('btn-back-from-roles').addEventListener('click', () => { showPage('home'); refreshTaskList(); });
        el('btn-add-role').addEventListener('click', () => { el('role-add-section').style.display = 'block'; el('new-role-name').value = ''; el('new-role-prompt').value = ''; });
        el('btn-cancel-add-role').addEventListener('click', () => el('role-add-section').style.display = 'none');
        el('btn-confirm-add-role').addEventListener('click', addCustomRole);
        el('btn-save-role-prompt').addEventListener('click', saveRolePrompt);
        el('btn-cancel-role-edit').addEventListener('click', () => el('role-edit-section').style.display = 'none');
        el('btn-reset-role-prompt').addEventListener('click', resetRolePrompt);
        el('btn-delete-role').addEventListener('click', deleteRole);
        el('btn-generate-role-template').addEventListener('click', generateRoleTemplate);
        el('rag-file-input').addEventListener('change', uploadRAGFile);
        el('btn-rag-sync').addEventListener('click', syncRAGIndex);

        // 评审会管理
        el('btn-manage-meetings').addEventListener('click', openMeetingManage);
        el('btn-back-from-meetings').addEventListener('click', () => { showPage('home'); refreshTaskList(); });

        // 配置评审会
        el('btn-toggle-create-meeting').addEventListener('click', toggleCreateMeetingForm);
        el('btn-cancel-create-meeting').addEventListener('click', () => { el('create-meeting-form').style.display = 'none'; editingCustomMeeting = null; });
        el('btn-generate-meeting-prompt').addEventListener('click', generateMeetingPromptFromForm);
        el('btn-save-custom-meeting').addEventListener('click', saveCustomMeeting);
        el('input-custom-meeting-name').addEventListener('input', generateMeetingPromptFromForm);
        el('input-custom-meeting-goals').addEventListener('input', generateMeetingPromptFromForm);

        // 键盘
        document.addEventListener('keydown', e => { if (e.key === 'Escape') el('settings-modal').style.display = 'none'; });
    }

    // ============ 任务管理 ============
    function createTask() {
        const name = el('input-task-name').value.trim();
        if (!name) { showToast('请输入任务名称', 'error'); return; }
        const task = Store.createTask(name || '未命名评审任务', '', '');
        currentTaskId = task.id;
        showToast('评审任务已创建');
        openTask(task.id);
    }

    function openTask(taskId) {
        currentTaskId = taskId;
        const task = Store.getTask(taskId);
        if (!task) { showPage('home'); return; }
        el('task-title').textContent = task.name;
        el('meeting-list').innerHTML = Renderer.renderMeetingList(task.meetings);
        el('round-timeline').innerHTML = Renderer.renderRoundTimeline(getAllRounds(task));
        el('task-content').innerHTML = '<div class="empty-state"><div class="empty-icon">📋</div><p>选择一个评审会开始评审</p></div>';
        showPage('task');
    }

    function openMeeting(meetingId) {
        const task = Store.getTask(currentTaskId);
        if (!task) { showToast('任务不存在', 'error'); return; }
        const meeting = Store.getMeeting(currentTaskId, meetingId);
        if (!meeting) { showToast('评审会不存在', 'error'); return; }
        currentMeetingId = meetingId;
        // 确保在任务页面，再弹出上传弹窗
        showPage('task');
        el('round-prd-file').value = '';
        el('round-prd-filename').textContent = '';
        el('round-prd-text').value = '';
        el('round-modify-file').value = '';
        el('round-modify-filename').textContent = '';
        roundPrdText = '';
        roundModifyText = '';
        // 延迟弹出弹窗，确保页面切换完成
        setTimeout(() => { el('upload-prd-modal').style.display = 'flex'; }, 50);
    }

    // ============ 多轮评审 ============
    let roundPrdText = '';
    let roundModifyText = '';
    let currentViewingRoundId = null;

    async function handleRoundPrdFile(event) {
        const file = event.target.files[0];
        if (!file) return;
        el('round-prd-filename').textContent = file.name;
        try {
            const formData = new FormData();
            formData.append('file', file);
            const resp = await fetch('/api/upload-doc', { method: 'POST', body: formData });
            const result = await resp.json();
            if (result.success) {
                roundPrdText = result.text;
                el('round-prd-text').value = roundPrdText.substring(0, 500) + (roundPrdText.length > 500 ? '\n...(已加载完整内容)' : '');
                showToast('PRD文件解析成功', 'success');
            } else {
                showToast(result.message || '文件解析失败', 'error');
            }
        } catch (e) {
            showToast('文件上传失败: ' + e.message, 'error');
        }
    }

    async function handleRoundModifyFile(event) {
        const file = event.target.files[0];
        if (!file) return;
        el('round-modify-filename').textContent = file.name;
        try {
            const formData = new FormData();
            formData.append('file', file);
            const resp = await fetch('/api/upload-doc', { method: 'POST', body: formData });
            const result = await resp.json();
            if (result.success) {
                roundModifyText = result.text;
                showToast('修改说明文档解析成功', 'success');
            } else {
                showToast(result.message || '文件解析失败', 'error');
            }
        } catch (e) {
            showToast('文件上传失败: ' + e.message, 'error');
        }
    }

    function startRoundReview() {
        const pastedText = el('round-prd-text').value.trim();
        const prdText = roundPrdText || pastedText;
        if (!prdText) { showToast('请上传PRD文件或粘贴PRD文本', 'error'); return; }
        el('upload-prd-modal').style.display = 'none';
        const task = Store.getTask(currentTaskId);
        const meeting = Store.getMeeting(currentTaskId, currentMeetingId);
        if (!task || !meeting) return;
        const fileName = el('round-prd-filename').textContent || '粘贴输入';
        roundPrdText = '';

        // 如果上传了修改说明文档，解析处理结果
        if (roundModifyText) {
            const parsedFeedback = parseModifyDocument(roundModifyText);
            roundModifyText = '';

            if (parsedFeedback) {
                // 检查是否有"需澄清"的意见
                const clarifyItems = parsedFeedback.filter(i => i.status === 'clarify');
                if (clarifyItems.length > 0) {
                    // 有需澄清的意见 → 进入澄清环节
                    feedbackItems = parsedFeedback;
                    currentPrdFileName = fileName;
                    showClarifyPage(meeting.name, clarifyItems);
                    return;
                }
                // 没有需澄清的 → 直接开始评审
                showToast('修改说明文档已解析，开始评审', 'success');
                startReview(prdText, meeting.name, meeting.roles, fileName);
                return;
            }
        }

        // 没有上传修改说明文档 → 直接开始评审
        startReview(prdText, meeting.name, meeting.roles, fileName);
    }

    function parseModifyDocument(text) {
        // 解析 Markdown 表格格式的修改说明文档
        const lines = text.split('\n');
        const dataLines = [];
        let inTable = false;

        for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith('|') && trimmed.includes('---')) continue; // 跳过分隔行
            if (trimmed.startsWith('|')) {
                inTable = true;
                // 跳过表头行
                if (trimmed.includes('评审角色') || trimmed.includes('序号')) continue;
                const cells = trimmed.split('|').map(c => c.trim()).filter(c => c);
                if (cells.length >= 5) {
                    dataLines.push(cells);
                }
            } else if (inTable) {
                break; // 表格结束
            }
        }

        if (dataLines.length === 0) return null;

        // 从上一轮的 feedbackItems 获取对应的意见数据
        const lastRound = getLastRoundFeedback();
        const result = [];

        dataLines.forEach((cells, i) => {
            const seq = parseInt(cells[0]) || (i + 1);
            const roleName = cells[1] || '';
            const opinion = cells[2] || '';
            const evaluation = cells[3] || '';
            const explanation = cells[4] || '';

            let status = 'pending';
            if (evaluation.includes('接受') && !evaluation.includes('不接受')) {
                status = 'accepted';
            } else if (evaluation.includes('不接受')) {
                status = 'rejected';
            } else if (evaluation.includes('澄清')) {
                status = 'clarify';
            }

            // 尝试匹配上一轮的意见
            const matched = lastRound ? lastRound.find(f => f.roleName === roleName && opinion.includes(f.title)) : null;

            result.push({
                id: matched ? matched.id : `imported_${i}`,
                roleName: roleName,
                roleSummary: matched ? matched.roleSummary : '',
                title: matched ? matched.title : opinion.substring(0, 50),
                description: matched ? matched.description : opinion,
                category: matched ? matched.category : '其他',
                status: status,
                clarifyQuestion: status === 'clarify' ? explanation : '',
                clarifyReply: '',
                rejectReason: status === 'rejected' ? explanation : ''
            });
        });

        return result;
    }

    function getLastRoundFeedback() {
        const task = Store.getTask(currentTaskId);
        if (!task) return null;
        const meeting = Store.getMeeting(currentTaskId, currentMeetingId);
        if (!meeting || !meeting.rounds || meeting.rounds.length === 0) return null;
        const lastRound = meeting.rounds[meeting.rounds.length - 1];
        return lastRound.feedbackItems || null;
    }

    function showClarifyPage(meetingName, clarifyItems) {
        el('result-title').textContent = meetingName + ' - 澄清环节';
        el('feedback-summary').style.display = 'flex';
        el('feedback-actions').style.display = 'none';

        // 更新统计
        const total = feedbackItems.length;
        const accepted = feedbackItems.filter(i => i.status === 'accepted').length;
        const rejected = feedbackItems.filter(i => i.status === 'rejected').length;
        const clarify = feedbackItems.filter(i => i.status === 'clarify').length;
        const pending = feedbackItems.filter(i => i.status === 'pending').length;
        el('stat-total').textContent = total;
        el('stat-accepted').textContent = accepted;
        el('stat-clarify').textContent = clarify;
        el('stat-rejected').textContent = rejected;
        el('stat-pending').textContent = pending;

        renderFeedbackList();
        showPage('result');
        showToast(`有 ${clarifyItems.length} 条意见需要澄清，请逐条发起澄清`, 'info');
    }

    function viewRoundDetail(roundId) {
        const task = Store.getTask(currentTaskId);
        if (!task) { showToast('任务不存在', 'error'); return; }

        // 查找轮次所属的评审会
        let round = null;
        let meeting = null;
        for (const m of (task.meetings || [])) {
            const found = (m.rounds || []).find(r => r.id === roundId);
            if (found) {
                round = found;
                meeting = m;
                break;
            }
        }
        if (!round) { showToast('未找到该轮评审数据', 'error'); return; }

        currentViewingRoundId = roundId;
        el('round-detail-title').textContent = `📋 ${meeting.name || ''} · 第${round.roundNumber}轮评审明细`;

        const roleResults = round.roleResults || [];

        if (roleResults.length === 0) {
            el('round-detail-tabs').style.display = 'none';
            el('round-detail-body').innerHTML = '<p class="empty-hint">无角色评审数据</p>';
        } else if (roleResults.length === 1) {
            // 单角色，直接展示
            el('round-detail-tabs').style.display = 'none';
            el('round-detail-body').innerHTML = Renderer.renderRoleResult(roleResults[0].roleName, roleResults[0].result);
        } else {
            // 多角色，用标签页切换
            let tabsHtml = '';
            let panelsHtml = '';
            roleResults.forEach((r, i) => {
                const active = i === 0 ? ' active' : '';
                tabsHtml += `<button class="tab-btn${active}" data-tab="detail-role-${i}">🎭 ${r.roleName}</button>`;
                panelsHtml += `<div class="result-panel${active}" id="detail-role-${i}">${Renderer.renderRoleResult(r.roleName, r.result)}</div>`;
            });
            el('round-detail-tabs').style.display = 'flex';
            el('round-detail-tabs').innerHTML = tabsHtml;
            el('round-detail-body').innerHTML = panelsHtml;

            // 绑定标签页切换
            el('round-detail-tabs').querySelectorAll('.tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    el('round-detail-tabs').querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    el('round-detail-body').querySelectorAll('.result-panel').forEach(p => p.classList.remove('active'));
                    el(btn.dataset.tab).classList.add('active');
                });
            });
        }

        el('round-detail-modal').style.display = 'flex';
    }

    function exportRound(roundId) {
        const task = Store.getTask(currentTaskId);
        if (!task) { showToast('任务不存在', 'error'); return; }

        // 查找轮次所属的评审会
        let round = null;
        let meeting = null;
        for (const m of (task.meetings || [])) {
            const found = (m.rounds || []).find(r => r.id === roundId);
            if (found) {
                round = found;
                meeting = m;
                break;
            }
        }
        if (!round) { showToast('未找到该轮评审数据', 'error'); return; }

        // 使用已有的导出功能
        if (typeof ExportModule !== 'undefined' && ExportModule.exportRoundReport) {
            ExportModule.exportRoundReport(task.name, meeting.name, round);
        } else {
            // 降级：导出为文本
            const text = generateRoundText(task.name, meeting.name, round);
            downloadText(task.name + '_' + meeting.name + '_第' + round.roundNumber + '轮评审.txt', text);
            showToast('评审报告已导出', 'success');
        }
    }

    function generateRoundText(taskName, meetingName, round) {
        let text = `评审报告\n${'='.repeat(40)}\n`;
        text += `任务: ${taskName}\n评审会: ${meetingName}\n轮次: 第${round.roundNumber}轮\n时间: ${round.createdAt || ''}\n`;
        if (round.prdFileName) text += `PRD文档: ${round.prdFileName}\n`;
        text += '\n';

        text += `【全局扫描】\n${'-'.repeat(20)}\n`;
        if (round.scanResult) {
            const problems = round.scanResult.problem_list || [];
            problems.forEach(p => { text += `${p.emoji || ''} [${p.area}] ${p.title}\n  ${p.description}\n\n`; });
        }

        text += `\n【角色评审】\n${'-'.repeat(20)}\n`;
        (round.roleResults || []).forEach(r => {
            text += `\n--- ${r.roleName} ---\n`;
            if (r.result) {
                const resultText = typeof r.result === 'string' ? r.result : JSON.stringify(r.result, null, 2);
                text += resultText + '\n';
            } else if (r.error) {
                text += '评审失败: ' + r.error + '\n';
            }
        });

        text += `\n【细节检查】\n${'-'.repeat(20)}\n`;
        if (round.detailResult) {
            const issues = round.detailResult.detail_issues || [];
            issues.forEach(i => { text += `${i.severity === 'high' ? '🔴' : i.severity === 'medium' ? '🟡' : '🟢'} [${i.category}] ${i.title}\n  ${i.description}\n  建议: ${i.suggestion || '无'}\n\n`; });
        }

        return text;
    }

    function downloadText(filename, text) {
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    function deleteTask(taskId) {
        if (!confirm('确定删除此评审任务？')) return;
        Store.deleteTask(taskId);
        refreshTaskList();
        showToast('已删除');
    }

    function refreshTaskList() {
        el('task-list').innerHTML = Renderer.renderTaskList(Store.getTasks());
    }

    function getAllRounds(task) {
        let rounds = [];
        (task.meetings || []).forEach(m => {
            (m.rounds || []).forEach(r => rounds.push({ ...r, meetingName: m.name, meetingType: m.type || '' }));
        });
        return rounds.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }

    // ============ 评审会管理 ============
    function openNewMeetingPage() {
        selectedMeetingType = 'internal';
        el('input-meeting-name').value = '';
        renderMeetingTypeCards();
        updateRoleCheckboxes();
        showPage('new-meeting');
    }

    function renderMeetingTypeCards() {
        const container = el('meeting-type-cards');
        // 系统预设评审会
        const systemTypes = [
            { type: 'internal', icon: '🔍', name: 'PRD内审', desc: '产品团队内部评审，关注完整性和合理性', roles: '产品负责人、产品同事' },
            { type: 'technical', icon: '💻', name: 'PRD技术评审', desc: '与技术团队评审，关注可行性和技术风险', roles: '技术负责人、架构师、运维人员' },
            { type: 'public', icon: '🏛️', name: 'PRD公审评审', desc: '全角色参与，全面评审PRD', roles: '产品负责人、技术经理、前端/后端开发、测试、设计、运维、运营、业务方' }
        ];

        let html = '';
        systemTypes.forEach(t => {
            const active = selectedMeetingType === t.type ? 'active' : '';
            html += `<div class="type-card ${active}" data-type="${t.type}">
                <div class="type-icon">${t.icon}</div>
                <div class="type-name">${t.name}</div>
                <div class="type-desc">${t.desc}</div>
                <div class="type-roles">默认角色：${t.roles}</div>
            </div>`;
        });

        // 自定义评审会
        const customMeetings = PromptSystem.getAllCustomMeetings();
        Object.keys(customMeetings).forEach(meetingName => {
            const info = customMeetings[meetingName];
            const active = selectedMeetingType === meetingName ? 'active' : '';
            const rolesPreview = (info.roles || []).join('、');
            html += `<div class="type-card ${active}" data-type="${meetingName}">
                <div class="type-icon">✨</div>
                <div class="type-name">${meetingName}</div>
                <div class="type-desc">自定义评审会</div>
                <div class="type-roles">默认角色：${rolesPreview}</div>
            </div>`;
        });

        container.innerHTML = html;

        // 重新绑定点击事件（因为innerHTML替换了DOM）
        container.querySelectorAll('.type-card').forEach(card => {
            card.addEventListener('click', () => {
                container.querySelectorAll('.type-card').forEach(c => c.classList.remove('active'));
                card.classList.add('active');
                selectedMeetingType = card.dataset.type;
                updateRoleCheckboxes();
            });
        });
    }

    function createMeeting() {
        const task = Store.getTask(currentTaskId);
        if (!task) return;

        const typeMap = { internal: 'PRD内审', technical: 'PRD技术评审', public: 'PRD公审评审' };
        const defaultMeetingName = typeMap[selectedMeetingType] || selectedMeetingType;
        const meetingName = el('input-meeting-name').value.trim() || defaultMeetingName;
        const selectedRoles = getSelectedRoles();

        if (selectedRoles.length === 0) { showToast('请至少选择一个评审角色', 'error'); return; }

        const meeting = Store.addMeeting(currentTaskId, selectedMeetingType, meetingName);
        if (!meeting) return;
        currentMeetingId = meeting.id;

        // 保存角色列表
        Store.updateMeeting(currentTaskId, currentMeetingId, { roles: selectedRoles });

        showToast('评审会已创建');
        openTask(currentTaskId);
        openMeeting(meeting.id);
    }

    function getSelectedRoles() {
        const checkboxes = el('role-checkboxes').querySelectorAll('input[type="checkbox"]:checked');
        return Array.from(checkboxes).map(cb => cb.value);
    }

    function updateRoleCheckboxes() {
        const typeMap = { internal: 'PRD内审', technical: 'PRD技术评审', public: 'PRD公审评审' };
        const meetingName = typeMap[selectedMeetingType] || selectedMeetingType;
        // 优先读取用户自定义的角色配置
        const userPrompts = PromptSystem.getUserPrompts();
        const customRoles = (userPrompts.meetingRoles && userPrompts.meetingRoles[meetingName]) || PromptSystem.getMeetingDefaultRoles(meetingName);
        const allRoles = [...new Set([...PromptSystem.getAllRoleNames(), ...Object.keys(userPrompts.roles || {})])];

        el('role-checkboxes').innerHTML = allRoles.map(role => {
            const checked = customRoles.includes(role) ? 'checked' : '';
            const isSystem = PromptSystem.isSystemRole(role);
            return `<label class="role-checkbox ${checked ? 'checked' : ''}">
                <input type="checkbox" value="${role}" ${checked} onchange="this.parentElement.classList.toggle('checked', this.checked)">
                <span class="role-checkbox-icon">🎭</span>
                <span class="role-checkbox-name">${role}${isSystem ? '' : ' ✨'}</span>
            </label>`;
        }).join('');
    }

    // ============ 三步评审流程 ============
    let currentPrdFileName = '';

    function buildRoleHistoryMap() {
        const map = {};
        const task = Store.getTask(currentTaskId);
        if (!task) return map;
        const meeting = Store.getMeeting(currentTaskId, currentMeetingId);
        if (!meeting || !meeting.rounds || meeting.rounds.length === 0) return map;

        const lastRound = meeting.rounds[meeting.rounds.length - 1];
        const feedbackItems = lastRound.feedbackItems || [];

        // 按角色分组
        feedbackItems.forEach(item => {
            if (!map[item.roleName]) map[item.roleName] = '';
            const statusLabel = { accepted: '接受', clarify: '需澄清', rejected: '不接受', pending: '未处理' };
            const status = statusLabel[item.status] || item.status;
            let line = `- 意见：${item.title}\n  产品经理处理：${status}`;
            if (item.status === 'rejected' && item.rejectReason) {
                line += `\n  不接受原因：${item.rejectReason}`;
            }
            if (item.status === 'accepted') {
                line += `\n  修改说明：${item.description || '已接受修改'}`;
            }
            if (item.status === 'clarify' && item.clarifyQuestion) {
                line += `\n  追问内容：${item.clarifyQuestion}`;
                if (item.clarifyReply) line += `\n  澄清回复：${item.clarifyReply}`;
            }
            map[item.roleName] += line + '\n\n';
        });

        return map;
    }

    async function startReview(prdText, meetingName, roles, prdFileName) {
        reviewCancelled = false;
        currentPrdFileName = prdFileName || '';
        showPage('review');
        el('review-title').textContent = meetingName;

        // 重置
        el('review-role-tabs').style.display = 'none';
        el('review-role-tabs').innerHTML = '';
        el('live-roles-content').innerHTML = '';
        updateRoleIndicator('准备中', '即将开始评审...', '🎭', 0);

        // 构建每个角色的历史上下文（从上一轮的 feedbackItems 中提取）
        const roleHistoryMap = buildRoleHistoryMap();

        let roleResults = [];

        try {
            // 角色评审（逐个角色）
            el('review-role-tabs').style.display = 'flex';
            let tabsHtml = '';
            let panelsHtml = '';
            roles.forEach((role, i) => {
                const tabId = `live-role-${i}`;
                tabsHtml += `<button class="tab-btn" data-tab="${tabId}" id="tab-${tabId}">🎭 ${role}</button>`;
                panelsHtml += `<div class="result-panel" id="${tabId}"><div class="reviewing-placeholder"><div class="reviewing-spinner"></div><span>正在评审中...</span></div></div>`;
            });
            el('review-role-tabs').innerHTML = tabsHtml;
            el('live-roles-content').innerHTML = panelsHtml;

            // 绑定标签页切换
            el('review-role-tabs').querySelectorAll('.tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    el('review-role-tabs').querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    el('live-roles-content').querySelectorAll('.result-panel').forEach(p => p.classList.remove('active'));
                    el(btn.dataset.tab).classList.add('active');
                });
            });

            for (let i = 0; i < roles.length; i++) {
                if (reviewCancelled) return;
                const roleName = roles[i];
                const pct = Math.round(((i + 1) / roles.length) * 100);

                // 更新角色指示器动画
                updateRoleIndicator(roleName, `正在评审中（${i + 1}/${roles.length}）...`, '🎭', pct);

                // 高亮当前标签页
                el('review-role-tabs').querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                const currentTab = document.getElementById(`tab-live-role-${i}`);
                if (currentTab) currentTab.classList.add('active');
                el('live-roles-content').querySelectorAll('.result-panel').forEach(p => p.classList.remove('active'));
                const currentPanel = document.getElementById(`live-role-${i}`);
                if (currentPanel) currentPanel.classList.add('active');

                const historyContext = roleHistoryMap[roleName] || null;

                try {
                    const result = await PRDApi.reviewByRole(meetingName, roleName, prdText, null, historyContext);
                    roleResults.push({ roleName, result });
                    // 渲染到对应面板
                    if (currentPanel) currentPanel.innerHTML = Renderer.renderRoleResult(roleName, result);
                    // 标签页标记完成
                    if (currentTab) currentTab.innerHTML = `✅ ${roleName}`;
                } catch (err) {
                    // 速率限制或网络错误时自动重试一次
                    updateRoleIndicator(roleName, `等待重试（速率限制，3秒后重试）...`, '⚠️', pct);
                    await new Promise(r => setTimeout(r, 3000));
                    try {
                        const result = await PRDApi.reviewByRole(meetingName, roleName, prdText, null, historyContext);
                        roleResults.push({ roleName, result });
                        if (currentPanel) currentPanel.innerHTML = Renderer.renderRoleResult(roleName, result);
                        if (currentTab) currentTab.innerHTML = `✅ ${roleName}`;
                        continue;
                    } catch (retryErr) {
                        err = retryErr;
                    }
                    roleResults.push({ roleName, error: err.message });
                    if (currentPanel) currentPanel.innerHTML = `<div class="role-result-card"><div class="role-result-header"><span class="role-name">🎭 ${roleName}</span><span class="verdict verdict-fail">失败</span></div><div class="role-result-body"><p style="color:var(--color-p0)">${err.message}</p></div></div>`;
                    if (currentTab) currentTab.innerHTML = `❌ ${roleName}`;
                }

                // 角色之间添加间隔，避免触发速率限制
                if (i < roles.length - 1) {
                    updateRoleIndicator(roleName, '评审完成，等待下一个角色...', '✅', pct);
                    await new Promise(r => setTimeout(r, 2000));
                }
            }
            updateRoleIndicator('评审完成', '所有角色评审已完成', '🎉', 100);

            // 保存结果
            currentRoundData = { roleResults, prdFileName: currentPrdFileName };
            Store.addRound(currentTaskId, currentMeetingId, {
                roleResults, prdFileName: currentPrdFileName
            });

            // 更新评审会状态
            Store.updateMeeting(currentTaskId, currentMeetingId, { status: 'completed' });

            showToast('评审完成！', 'success');

            // 延迟跳转到意见处理页
            setTimeout(() => showFeedbackPage(meetingName, roleResults), 1500);

        } catch (err) {
            if (!reviewCancelled) {
                showToast('评审失败: ' + err.message, 'error');
                console.error(err);
            }
        }
    }

    function startNewRound() {
        const task = Store.getTask(currentTaskId);
        const meeting = Store.getMeeting(currentTaskId, currentMeetingId);
        if (!task || !meeting) return;

        // 标记上一轮
        const rounds = meeting.rounds || [];
        if (rounds.length > 0) {
            const lastRound = rounds[rounds.length - 1];
            Store.updateRound(currentTaskId, currentMeetingId, lastRound.id, { userNote: '进入下一轮' });
        }

        // 弹出上传弹窗
        openMeeting(currentMeetingId);
    }

    function updateRoleIndicator(name, status, icon, percent) {
        el('role-indicator-name').textContent = name;
        el('role-indicator-status').textContent = status;
        el('role-indicator-avatar').textContent = icon;
        el('role-indicator-progress-bar').style.width = percent + '%';
        // 评审中时添加脉冲动画
        const indicator = el('review-role-indicator');
        if (icon === '🎭') {
            indicator.classList.add('reviewing');
        } else {
            indicator.classList.remove('reviewing');
        }
    }

    // ============ 从历史轮次加载意见到反馈页 ============
    function loadRoundToFeedback(roundId) {
        const task = Store.getTask(currentTaskId);
        if (!task) return;

        let round = null;
        let meeting = null;
        for (const m of (task.meetings || [])) {
            const found = (m.rounds || []).find(r => r.id === roundId);
            if (found) { round = found; meeting = m; break; }
        }
        if (!round) return;

        currentMeetingId = meeting.id;

        // 如果已有 feedbackItems（之前处理过），直接恢复
        if (round.feedbackItems && round.feedbackItems.length > 0) {
            feedbackItems = round.feedbackItems;
            templateExported = false;
        } else {
            // 从 roleResults 解析
            feedbackItems = [];
            templateExported = false;
            (round.roleResults || []).forEach(r => {
                if (r.error) return;
                const result = typeof r.result === 'string' ? tryParseJSON(r.result) : r.result;
                if (!result) return;
                (result.opinions || []).forEach(op => {
                    feedbackItems.push({
                        id: `${r.roleName}_${op.id || feedbackItems.length}`,
                        roleName: r.roleName,
                        roleSummary: result.role_summary || '',
                        title: op.title || '无标题',
                        description: op.description || '',
                        category: op.category || '其他',
                        status: 'pending',
                        clarifyQuestion: '',
                        clarifyReply: '',
                        rejectReason: ''
                    });
                });
            });
        }

        el('result-title').textContent = meeting.name + ' - 第' + round.roundNumber + '轮评审意见处理';

        if (feedbackItems.length === 0) {
            el('feedback-list').innerHTML = '<div class="empty-state"><div class="empty-icon">🎉</div><p>该轮评审未提出意见</p></div>';
            el('feedback-summary').style.display = 'none';
            el('feedback-actions').style.display = 'none';
        } else {
            el('feedback-summary').style.display = 'flex';
            el('feedback-actions').style.display = 'flex';
            renderFeedbackList();
            updateFeedbackStats();
        }
    }

    // ============ 意见处理页 ============
    let feedbackItems = []; // 所有意见条目
    let templateExported = false;

    function showFeedbackPage(meetingName, roleResults) {
        el('result-title').textContent = meetingName + ' - 评审意见处理';
        feedbackItems = [];
        templateExported = false;

        // 解析角色评审结果为结构化意见
        roleResults.forEach(r => {
            if (r.error) return; // 跳过失败的角色
            const result = typeof r.result === 'string' ? tryParseJSON(r.result) : r.result;
            if (!result) return;

            const opinions = result.opinions || [];
            opinions.forEach(op => {
                feedbackItems.push({
                    id: `${r.roleName}_${op.id || feedbackItems.length}`,
                    roleName: r.roleName,
                    roleSummary: result.role_summary || '',
                    title: op.title || '无标题',
                    description: op.description || '',
                    category: op.category || '其他',
                    status: 'pending', // pending / accepted / clarify / rejected
                    clarifyQuestion: '', // PM的追问
                    clarifyReply: '', // 角色的澄清回复
                    rejectReason: '' // 不接受的原因
                });
            });
        });

        if (feedbackItems.length === 0) {
            el('feedback-list').innerHTML = '<div class="empty-state"><div class="empty-icon">🎉</div><p>所有角色未提出评审意见</p></div>';
            el('feedback-summary').style.display = 'none';
            el('feedback-actions').style.display = 'none';
        } else {
            el('feedback-summary').style.display = 'flex';
            el('feedback-actions').style.display = 'flex';
            renderFeedbackList();
            updateFeedbackStats();
        }

        showPage('result');
    }

    function tryParseJSON(str) {
        if (typeof str !== 'string') return str;
        str = str.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
        try { return JSON.parse(str); } catch { return null; }
    }

    function escapeHtml(str) {
        if (!str) return '';
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function renderFeedbackList() {
        let html = '';
        let currentRole = '';
        feedbackItems.forEach((item, idx) => {
            // 角色分组标题
            if (item.roleName !== currentRole) {
                currentRole = item.roleName;
                const roleItems = feedbackItems.filter(i => i.roleName === currentRole);
                html += `<div class="feedback-role-header">
                    <span>🎭 ${currentRole}</span>
                    <span class="feedback-role-summary">${item.roleSummary}</span>
                </div>`;
            }

            const statusBadge = {
                pending: '<span class="fb-badge fb-pending">未处理</span>',
                accepted: '<span class="fb-badge fb-accepted">✅ 已接受</span>',
                clarify: '<span class="fb-badge fb-clarify">❓ 需澄清</span>',
                rejected: '<span class="fb-badge fb-rejected">❌ 不接受</span>'
            };

            const isFollowUp = item.category === '追问';

            html += `<div class="feedback-item ${isFollowUp ? 'feedback-followup' : ''}" data-idx="${idx}">
                <div class="feedback-item-header">
                    <span class="feedback-item-num">#${idx + 1}</span>
                    <span class="feedback-item-category">${item.category}</span>
                    ${statusBadge[item.status]}
                    ${isFollowUp ? '<span class="fb-badge" style="background:#EDE9FE;color:#5B21B6">🔄 追问</span>' : ''}
                </div>
                <div class="feedback-item-title">${escapeHtml(item.title)}</div>
                <div class="feedback-item-desc">${escapeHtml(item.description)}</div>
                <div class="feedback-item-actions">
                    <button class="btn btn-sm ${item.status === 'accepted' ? 'btn-primary' : 'btn-ghost'}" onclick="App.handleOpinion(${idx}, 'accepted')">接受</button>
                    <button class="btn btn-sm ${item.status === 'clarify' ? 'btn-primary' : 'btn-ghost'}" onclick="App.handleOpinion(${idx}, 'clarify')">需澄清</button>
                    <button class="btn btn-sm ${item.status === 'rejected' ? 'btn-primary' : 'btn-ghost'}" onclick="App.handleOpinion(${idx}, 'rejected')">不接受</button>
                </div>
                ${item.status === 'clarify' && !item.clarifyReply ? `
                    <div class="feedback-clarify-section">
                        <label class="form-label">你的追问（向该角色请教）：</label>
                        <textarea class="prompt-textarea" id="clarify-q-${idx}" rows="2" placeholder="请描述你不清楚的地方...">${escapeHtml(item.clarifyQuestion)}</textarea>
                        <button class="btn btn-sm btn-secondary" onclick="App.requestClarify(${idx})">💬 发起澄清</button>
                    </div>` : ''}
                ${item.status === 'clarify' && item.clarifyReply ? `
                    <div class="feedback-clarify-reply">
                        <div class="clarify-q"><strong>你的追问：</strong>${escapeHtml(item.clarifyQuestion)}</div>
                        <div class="clarify-a"><strong>角色回复：</strong>${escapeHtml(item.clarifyReply)}</div>
                        <div class="feedback-item-actions" style="margin-top:var(--space-xs);">
                            <button class="btn btn-sm btn-primary" onclick="App.handleOpinion(${idx}, 'accepted')">接受</button>
                            <button class="btn btn-sm btn-ghost" onclick="App.handleOpinion(${idx}, 'rejected')">不接受</button>
                        </div>
                    </div>` : ''}
                ${item.status === 'rejected' ? `
                    <div class="feedback-reject-section">
                        <label class="form-label">不接受的原因：</label>
                        <textarea class="prompt-textarea" id="reject-r-${idx}" rows="2" placeholder="请说明不接受的原因...">${escapeHtml(item.rejectReason)}</textarea>
                    </div>` : ''}
            </div>`;
        });
        el('feedback-list').innerHTML = html;
    }

    function handleOpinion(idx, status) {
        const item = feedbackItems[idx];
        if (!item) return;

        if (status === 'rejected') {
            const reasonEl = document.getElementById(`reject-r-${idx}`);
            if (reasonEl) item.rejectReason = reasonEl.value.trim();
        }
        if (status === 'clarify') {
            const qEl = document.getElementById(`clarify-q-${idx}`);
            if (qEl) item.clarifyQuestion = qEl.value.trim();
        }

        // 如果是"追问"类意见被接受，更新争议登记簿状态
        if (item.category === '追问' && status === 'accepted') {
            resolveDispute(item.roleName, item.title);
        }

        item.status = status;
        renderFeedbackList();
        updateFeedbackStats();
    }

    function resolveDispute(roleName, title) {
        const disputes = Store.getSetting('disputes', []);
        const found = disputes.find(d => d.roleName === roleName && d.title === title);
        if (found) {
            found.status = '已解决';
            found.resolvedNote = '产品经理在后续轮次中接受了追问意见';
            Store.saveSetting('disputes', disputes);
        }
    }

    function updateFeedbackStats() {
        const total = feedbackItems.length;
        const accepted = feedbackItems.filter(i => i.status === 'accepted').length;
        const clarify = feedbackItems.filter(i => i.status === 'clarify').length;
        const rejected = feedbackItems.filter(i => i.status === 'rejected').length;
        const pending = feedbackItems.filter(i => i.status === 'pending').length;
        el('stat-total').textContent = total;
        el('stat-accepted').textContent = accepted;
        el('stat-clarify').textContent = clarify;
        el('stat-rejected').textContent = rejected;
        el('stat-pending').textContent = pending;
    }

    // ============ 澄清功能 ============
    async function requestClarify(idx) {
        const item = feedbackItems[idx];
        if (!item) return;
        const qEl = document.getElementById(`clarify-q-${idx}`);
        const question = qEl ? qEl.value.trim() : '';
        if (!question) { showToast('请输入追问内容', 'error'); return; }
        item.clarifyQuestion = question;

        showToast('正在向' + item.roleName + '发起澄清...', 'info');
        try {
            const prompt = `你正在参与PRD评审会，你是【${item.roleName}】角色。
之前你提出了以下评审意见：
标题：${item.title}
描述：${item.description}

产品经理对此意见有疑问，向你请教：
${question}

请以【${item.roleName}】的身份，简要回答产品经理的疑问。直接给出回答，不要重复问题。`;

            const result = await PRDApi.callAPI(prompt, '');
            item.clarifyReply = typeof result === 'string' ? result : JSON.stringify(result);
            showToast('澄清完成', 'success');
        } catch (err) {
            showToast('澄清请求失败: ' + err.message, 'error');
        }
        renderFeedbackList();
    }

    // ============ 导出修改说明模板 ============
    function exportModifyTemplate() {
        let text = `PRD修改说明文档\n${'='.repeat(60)}\n`;
        text += `生成时间：${new Date().toLocaleString('zh-CN')}\n\n`;

        text += `【填写说明】\n`;
        text += `本模板由系统自动生成，评审角色和评审意见已预填。\n`;
        text += `请产品经理在"评估意见"和"说明"列中填写处理内容。\n\n`;
        text += `评估意见（三选一）：\n`;
        text += `  - 接受：同意该意见，将在PRD中进行修改\n`;
        text += `  - 需澄清：评审意见不够清晰，需要进一步沟通\n`;
        text += `  - 不接受：不同意该意见，不进行修改\n\n`;
        text += `说明列填写要求：\n`;
        text += `  - 评估意见=接受时：说明对PRD做了什么修改\n`;
        text += `  - 评估意见=需澄清时：说明评审意见哪里不清晰、需要怎样的澄清\n`;
        text += `  - 评估意见=不接受时：说明不接受的原因\n\n`;
        text += `${'─'.repeat(60)}\n\n`;

        // 表格（Markdown格式）
        text += `| 序号 | 评审角色 | 评审意见 | 评估意见 | 说明 |\n`;
        text += `|------|----------|----------|----------|------|\n`;

        feedbackItems.forEach((item, i) => {
            const role = item.roleName;
            const opinion = (item.title + '：' + item.description).replace(/\n/g, ' ').replace(/\|/g, '｜');
            text += `| ${i + 1} | ${role} | ${opinion} |  |  |\n`;
        });

        text += `\n${'─'.repeat(60)}\n`;
        text += `填写完成后，请将本文档上传回系统，系统将自动解析处理结果。\n`;

        downloadText('PRD修改说明文档_' + new Date().toISOString().slice(0, 10) + '.md', text);
        templateExported = true;
        showToast('修改说明模板已导出', 'success');
    }

    // ============ 确认完成，生成反馈报告 ============
    function confirmFeedback() {
        const pending = feedbackItems.filter(i => i.status === 'pending');
        if (pending.length > 0) {
            if (!confirm(`还有 ${pending.length} 条意见未处理，确定完成？`)) return;
        }

        // 自动记录争议事项（不接受的意见）
        const rejected = feedbackItems.filter(i => i.status === 'rejected');
        if (rejected.length > 0) {
            const task = Store.getTask(currentTaskId);
            const meeting = Store.getMeeting(currentTaskId, currentMeetingId);
            if (task && meeting) {
                const roundNum = meeting.rounds ? meeting.rounds.length : 1;
                const disputes = rejected.map(item => ({
                    roundNumber: roundNum,
                    roleName: item.roleName,
                    title: item.title,
                    description: item.description,
                    rejectReason: item.rejectReason,
                    status: '争议中',
                    resolvedNote: ''
                }));
                // 追加到争议登记簿
                const existing = Store.getSetting('disputes', []);
                Store.saveSetting('disputes', [...existing, ...disputes]);
            }
        }

        // 保存处理结果到 round 数据
        if (currentTaskId && currentMeetingId) {
            Store.updateRound(currentTaskId, currentMeetingId,
                (Store.getMeeting(currentTaskId, currentMeetingId)?.rounds || []).slice(-1)[0]?.id,
                { feedbackItems: feedbackItems.map(i => ({ ...i })) }
            );
        }

        if (!templateExported) {
            // 生成反馈报告
            generateFeedbackReport();
        }

        showToast('意见处理完成！可以上传新版PRD开始下一轮评审', 'success');

        // 显示新一轮评审按钮
        el('feedback-actions').innerHTML = `
            <button class="btn btn-primary" onclick="App.openMeeting('${currentMeetingId}')">🔄 上传新版PRD，开始新一轮评审</button>
            <button class="btn btn-ghost" onclick="App.openTask('${currentTaskId}')">← 返回任务</button>
        `;
    }

    function generateFeedbackReport() {
        const accepted = feedbackItems.filter(i => i.status === 'accepted');
        const clarify = feedbackItems.filter(i => i.status === 'clarify');
        const rejected = feedbackItems.filter(i => i.status === 'rejected');

        let md = `# PRD评审反馈报告\n\n`;
        md += `> 生成时间：${new Date().toLocaleString('zh-CN')}\n\n`;
        md += `## 统计摘要\n\n`;
        md += `| 类型 | 数量 |\n|------|------|\n`;
        md += `| 总意见数 | ${feedbackItems.length} |\n`;
        md += `| 已接受 | ${accepted.length} |\n`;
        md += `| 需澄清 | ${clarify.length} |\n`;
        md += `| 不接受 | ${rejected.length} |\n\n`;

        // 按角色分组
        const roles = [...new Set(feedbackItems.map(i => i.roleName))];
        roles.forEach(role => {
            md += `## ${role}\n\n`;
            const items = feedbackItems.filter(i => i.roleName === role);
            items.forEach(item => {
                const statusLabel = { accepted: '✅ 已接受', clarify: '❓ 需澄清', rejected: '❌ 不接受', pending: '⏳ 未处理' };
                md += `### ${statusLabel[item.status]} ${item.title}\n\n`;
                md += `**分类**：${item.category}  \n`;
                md += `**描述**：${item.description}\n`;
                if (item.status === 'rejected') md += `**原因**：${item.rejectReason}\n`;
                if (item.status === 'clarify') {
                    md += `**追问**：${item.clarifyQuestion}\n`;
                    if (item.clarifyReply) md += `**回复**：${item.clarifyReply}\n`;
                }
                md += '\n';
            });
        });

        downloadText('评审反馈报告_' + new Date().toISOString().slice(0, 10) + '.md', md);
    }

    // ============ 导出争议事项登记簿 ============
    function exportDisputeLog() {
        const disputes = Store.getSetting('disputes', []);
        if (disputes.length === 0) {
            showToast('暂无争议事项', 'info');
            return;
        }

        let md = `# 争议事项登记簿\n\n`;
        md += `> 累计更新时间：${new Date().toLocaleString('zh-CN')}\n\n`;
        md += `| 轮次 | 评审角色 | 评审意见 | 拒绝理由 | 状态 | 解决说明 |\n`;
        md += `|------|----------|----------|----------|------|----------|\n`;
        disputes.forEach(d => {
            md += `| 第${d.roundNumber}轮 | ${d.roleName} | ${d.title} | ${d.rejectReason || '-'} | ${d.status} | ${d.resolvedNote || '-'} |\n`;
        });

        downloadText('争议事项登记簿_' + new Date().toISOString().slice(0, 10) + '.md', md);
        showToast('争议事项登记簿已导出', 'success');
    }

    // ============ 文件上传 ============
    async function handleFileUpload() {
        const fileInput = el('file-input');
        if (!fileInput.files || !fileInput.files[0]) return;

        const file = fileInput.files[0];
        const formData = new FormData();
        formData.append('file', file);

        showToast('正在解析文档...');

        try {
            const resp = await fetch('/api/upload-doc', { method: 'POST', body: formData });
            const data = await resp.json();

            if (data.error) {
                showToast('解析失败: ' + data.message, 'error');
                return;
            }

            uploadedPrdText = data.text;
            uploadedFileName = data.filename;

            el('file-info').style.display = 'flex';
            el('file-name').textContent = data.filename;
            el('file-chars').textContent = `(${data.char_count} 字)`;
            el('upload-area').style.display = 'none';

            // 也填充到textarea
            el('input-prd-text').value = data.text;
            updateCharCount();

            showToast('文档解析成功', 'success');
        } catch (err) {
            showToast('上传失败: ' + err.message, 'error');
        }
    }

    // ============ 导出 ============
    function exportReport() {
        if (!currentRoundData) { showToast('暂无评审结果', 'error'); return; }
        PRDExport.exportMarkdown(currentRoundData);
        showToast('报告已导出');
    }

    // ============ 设置 ============
    function openSettings() {
        el('settings-modal').style.display = 'flex';
        renderAllModelList();
        renderLLMConfigList();
        updateCurrentModelDisplay();
        renderStorageInfo();
    }

    // ============ 模型选择（统一列表） ============
    function renderAllModelList() {
        const presetModels = Store.getPresetModels();
        const customConfigs = Store.getLLMConfigs();
        const currentCustom = Store.getCurrentLLMConfig();
        const currentCustomId = currentCustom ? currentCustom.id : null;
        const currentPresetId = !currentCustom ? Store.getSetting('model', '') : '';
        const container = el('all-model-list');

        let html = '';

        // 预设模型
        if (presetModels.length > 0) {
            html += '<div class="form-hint" style="margin-bottom:var(--space-xs); font-weight:600;">系统预设</div>';
            presetModels.forEach(model => {
                const isCurrent = !currentCustomId && currentPresetId === model.id;
                html += `<div class="manage-item ${isCurrent ? 'active' : ''}">
                    <div class="manage-item-left">
                        <span class="manage-item-icon">${isCurrent ? '✅' : '🤖'}</span>
                        <div>
                            <div class="manage-item-name">${model.label} ${isCurrent ? '<span class="manage-item-badge" style="background:#D1FAE5;color:#065F46">使用中</span>' : ''}</div>
                            ${model.desc ? `<div class="manage-item-desc">${model.desc}</div>` : ''}
                        </div>
                    </div>
                    <div class="manage-item-right">
                        ${!isCurrent ? `<button class="btn btn-sm btn-primary" onclick="App.selectPresetModel('${model.id}')">选择</button>` : ''}
                    </div>
                </div>`;
            });
        }

        // 自定义模型
        if (customConfigs.length > 0) {
            html += '<div class="form-hint" style="margin:var(--space-md) 0 var(--space-xs); font-weight:600;">自定义模型</div>';
            customConfigs.forEach(config => {
                const isCurrent = currentCustomId === config.id;
                const maskedKey = config.apiKey.length > 8
                    ? config.apiKey.substring(0, 4) + '****' + config.apiKey.substring(config.apiKey.length - 4)
                    : '****';
                html += `<div class="manage-item ${isCurrent ? 'active' : ''}">
                    <div class="manage-item-left">
                        <span class="manage-item-icon">${isCurrent ? '✅' : '🤖'}</span>
                        <div>
                            <div class="manage-item-name">${config.displayName} ${isCurrent ? '<span class="manage-item-badge" style="background:#D1FAE5;color:#065F46">使用中</span>' : ''}</div>
                            <div class="manage-item-desc">${config.modelId} | Key: ${maskedKey}</div>
                        </div>
                    </div>
                    <div class="manage-item-right">
                        ${!isCurrent ? `<button class="btn btn-sm btn-primary" onclick="App.selectCustomModel('${config.id}')">选择</button>` : ''}
                    </div>
                </div>`;
            });
        }

        if (presetModels.length === 0 && customConfigs.length === 0) {
            html = '<p class="empty-hint">暂无可用模型，请先在"大模型配置"中添加</p>';
        }

        container.innerHTML = html;
    }

    function selectPresetModel(modelId) {
        Store.clearCurrentLLMConfig();
        Store.saveSetting('model', modelId);
        renderAllModelList();
        updateCurrentModelDisplay();
        showToast('已切换模型', 'success');
    }

    function selectCustomModel(id) {
        Store.setCurrentLLMConfig(id);
        renderAllModelList();
        updateCurrentModelDisplay();
        showToast('已切换模型', 'success');
    }

    function updateCurrentModelDisplay() {
        const display = el('current-model-display');
        const customConfig = Store.getCurrentLLMConfig();
        const presetModel = Store.getSetting('model', 'glm-4-flash');
        if (customConfig) {
            display.innerHTML = `<span style="color:var(--color-primary);font-weight:600">${customConfig.displayName}</span>（自定义模型）`;
        } else {
            const models = Store.getPresetModels();
            const found = models.find(m => m.id === presetModel);
            const label = found ? found.label : presetModel;
            display.innerHTML = `<span style="font-weight:600">${label}</span>（系统预设）`;
        }
    }

    // ============ 大模型配置（仅管理） ============
    let editingLLMId = null;
    let llmTestPassed = false;

    const PROVIDER_TEMPLATES = {
        openai: { apiBase: 'https://api.openai.com/v1', modelId: 'gpt-4o', name: 'OpenAI GPT-4o' },
        aliyun: { apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1', modelId: 'qwen-plus', name: '阿里云通义千问' },
        deepseek: { apiBase: 'https://api.deepseek.com/v1', modelId: 'deepseek-chat', name: 'DeepSeek' },
        zhipu: { apiBase: 'https://open.bigmodel.cn/api/paas/v4', modelId: 'glm-4-plus', name: '智谱AI' },
        kimi: { apiBase: 'https://api.moonshot.cn/v1', modelId: 'moonshot-v1-128k', name: 'KIMI' },
        custom: { apiBase: '', modelId: '', name: '' }
    };

    function applyProviderTemplate() {
        const provider = el('llm-provider-select').value;
        const template = PROVIDER_TEMPLATES[provider];
        if (template) {
            el('llm-api-base').value = template.apiBase;
            el('llm-model-id').value = template.modelId;
            if (template.name && !el('llm-display-name').value) {
                el('llm-display-name').value = template.name;
            }
        }
        llmTestPassed = false;
        el('btn-save-llm').disabled = true;
        el('llm-test-result').textContent = '';
    }

    function openLLMForm(id) {
        editingLLMId = id || null;
        llmTestPassed = false;
        el('llm-test-result').textContent = '';
        el('btn-save-llm').disabled = true;
        if (id) {
            const configs = Store.getLLMConfigs();
            const config = configs.find(c => c.id === id);
            if (!config) return;
            el('llm-form-title').textContent = '编辑大模型';
            el('llm-display-name').value = config.displayName;
            el('llm-api-base').value = config.apiBase;
            el('llm-api-key').value = config.apiKey;
            el('llm-model-id').value = config.modelId;
            el('llm-max-tokens').value = config.maxTokens || 4096;
            el('llm-temperature').value = config.temperature || 0.7;
            el('llm-provider-select').value = '';
        } else {
            el('llm-form-title').textContent = '新增大模型';
            el('llm-display-name').value = '';
            el('llm-api-base').value = '';
            el('llm-api-key').value = '';
            el('llm-model-id').value = '';
            el('llm-max-tokens').value = '4096';
            el('llm-temperature').value = '0.7';
            el('llm-provider-select').value = '';
        }
        el('llm-config-form').style.display = 'block';
        el('btn-add-llm').style.display = 'none';
    }

    function closeLLMForm() {
        el('llm-config-form').style.display = 'none';
        el('btn-add-llm').style.display = 'inline-flex';
        editingLLMId = null;
        llmTestPassed = false;
    }

    async function testLLMConnection() {
        const apiBase = el('llm-api-base').value.trim();
        const apiKey = el('llm-api-key').value.trim();
        const modelId = el('llm-model-id').value.trim();
        if (!apiBase || !apiKey || !modelId) {
            showToast('请先填写 API Base、API Key 和模型ID', 'error');
            return;
        }
        el('btn-test-llm').disabled = true;
        el('btn-test-llm').textContent = '⏳ 测试中...';
        el('llm-test-result').textContent = '';
        try {
            const result = await PRDApi.testConnection(apiBase, apiKey, modelId);
            if (result.success) {
                el('llm-test-result').innerHTML = '<span style="color:#065F46">✅ 连接成功</span>';
                llmTestPassed = true;
                el('btn-save-llm').disabled = false;
            } else {
                el('llm-test-result').innerHTML = `<span style="color:#DC2626">❌ ${result.message || '连接失败'}</span>`;
                llmTestPassed = false;
                el('btn-save-llm').disabled = true;
            }
        } catch (e) {
            el('llm-test-result').innerHTML = `<span style="color:#DC2626">❌ ${e.message}</span>`;
            llmTestPassed = false;
            el('btn-save-llm').disabled = true;
        } finally {
            el('btn-test-llm').disabled = false;
            el('btn-test-llm').textContent = '🔌 测试连接';
        }
    }

    function saveLLMConfig() {
        if (!llmTestPassed) {
            showToast('请先测试连接并确保通过', 'error');
            return;
        }
        const displayName = el('llm-display-name').value.trim();
        const apiBase = el('llm-api-base').value.trim();
        const apiKey = el('llm-api-key').value.trim();
        const modelId = el('llm-model-id').value.trim();
        const maxTokens = parseInt(el('llm-max-tokens').value) || 4096;
        const temperature = parseFloat(el('llm-temperature').value) || 0.7;

        if (!displayName) { showToast('请输入显示名称', 'error'); return; }

        if (editingLLMId) {
            Store.updateLLMConfig(editingLLMId, { displayName, apiBase, apiKey, modelId, maxTokens, temperature });
            showToast('模型配置已更新', 'success');
        } else {
            Store.addLLMConfig({ displayName, apiBase, apiKey, modelId, maxTokens, temperature });
            showToast('模型配置已添加', 'success');
        }
        closeLLMForm();
        renderLLMConfigList();
    }

    function renderLLMConfigList() {
        const configs = Store.getLLMConfigs();
        const container = el('llm-config-list');

        if (configs.length === 0) {
            container.innerHTML = '<p class="empty-hint">暂无自定义模型，点击下方"+ 新增大模型"添加</p>';
            return;
        }

        let html = '';
        configs.forEach(config => {
            const maskedKey = config.apiKey.length > 8
                ? config.apiKey.substring(0, 4) + '****' + config.apiKey.substring(config.apiKey.length - 4)
                : '****';
            html += `<div class="manage-item">
                <div class="manage-item-left">
                    <span class="manage-item-icon">🤖</span>
                    <div>
                        <div class="manage-item-name">${config.displayName}</div>
                        <div class="manage-item-desc">${config.modelId} | Key: ${maskedKey}</div>
                    </div>
                </div>
                <div class="manage-item-right">
                    <button class="btn btn-sm btn-secondary" onclick="App.openLLMForm('${config.id}')">编辑</button>
                    <button class="btn btn-sm btn-danger" onclick="App.deleteLLM('${config.id}')">删除</button>
                </div>
            </div>`;
        });
        container.innerHTML = html;
    }

    function deleteLLM(id) {
        if (!confirm('确定删除该模型配置？')) return;
        Store.deleteLLMConfig(id);
        renderLLMConfigList();
        updateCurrentModelDisplay();
        showToast('模型配置已删除', 'success');
    }

    function renderStorageInfo() {
        const tasks = Store.getTasks();
        const configs = Store.getLLMConfigs();
        const settings = Store.getSettings();
        const taskCount = tasks.length;
        let meetingCount = 0, roundCount = 0;
        tasks.forEach(t => {
            meetingCount += (t.meetings || []).length;
            (t.meetings || []).forEach(m => { roundCount += (m.rounds || []).length; });
        });
        const totalSize = JSON.stringify({ tasks, configs, settings }).length;
        const sizeKB = (totalSize / 1024).toFixed(1);
        el('storage-info').innerHTML = `
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:var(--space-sm);">
                <div class="storage-item"><span class="storage-item-label">评审任务</span><span class="storage-item-value">${taskCount} 个</span></div>
                <div class="storage-item"><span class="storage-item-label">评审会</span><span class="storage-item-value">${meetingCount} 个</span></div>
                <div class="storage-item"><span class="storage-item-label">评审轮次</span><span class="storage-item-value">${roundCount} 个</span></div>
                <div class="storage-item"><span class="storage-item-label">自定义模型</span><span class="storage-item-value">${configs.length} 个</span></div>
                <div class="storage-item" style="grid-column:1/-1"><span class="storage-item-label">数据总大小</span><span class="storage-item-value">${sizeKB} KB</span></div>
            </div>`;
    }

    // ============ 角色管理 ============
    let editingRoleName = null;

    function openRoleManage() {
        editingRoleName = null;
        el('role-edit-section').style.display = 'none';
        el('role-add-section').style.display = 'none';
        renderRoleManageList();
        renderCustomRoleList();
        showPage('manage-roles');
    }

    function renderRoleManageList() {
        // 只渲染系统预设角色
        const allRoles = PromptSystem.getAllRoleNames();
        const container = el('role-list-manage');

        let html = '';
        allRoles.forEach(roleName => {
            const prompt = PromptSystem.getRolePrompt(roleName);
            const preview = prompt.substring(0, 60).replace(/\n/g, ' ') + '...';
            html += `<div class="manage-item" data-role="${roleName}">
                <div class="manage-item-left">
                    <span class="manage-item-icon">🎭</span>
                    <div>
                        <div class="manage-item-name">${roleName} <span class="manage-item-badge">系统预设</span></div>
                        <div class="manage-item-desc">${preview}</div>
                    </div>
                </div>
                <div class="manage-item-right">
                    <button class="btn btn-sm btn-secondary" onclick="App.editRole('${roleName}')">编辑</button>
                </div>
            </div>`;
        });

        container.innerHTML = html;
    }

    function renderCustomRoleList() {
        // 渲染自定义角色到独立区域
        const userPrompts = PromptSystem.getUserPrompts();
        const systemRoles = PromptSystem.getAllRoleNames();
        const container = el('custom-role-list');

        // 找出自定义角色（在 userPrompts.roles 中但不在系统列表中的）
        const customRoles = [];
        if (userPrompts.roles) {
            Object.keys(userPrompts.roles).forEach(roleName => {
                if (!systemRoles.includes(roleName)) {
                    customRoles.push(roleName);
                }
            });
        }

        if (customRoles.length === 0) {
            container.innerHTML = '<p class="empty-hint">暂无自定义角色，点击上方"+ 新增角色"创建</p>';
            return;
        }

        let html = '';
        customRoles.forEach(roleName => {
            const prompt = userPrompts.roles[roleName] || '';
            const preview = prompt.substring(0, 60).replace(/\n/g, ' ') + '...';
            html += `<div class="manage-item" data-role="${roleName}">
                <div class="manage-item-left">
                    <span class="manage-item-icon">✨</span>
                    <div>
                        <div class="manage-item-name">${roleName} <span class="manage-item-badge" style="background:#FEF3C7;color:#92400E">自定义</span></div>
                        <div class="manage-item-desc">${preview}</div>
                    </div>
                </div>
                <div class="manage-item-right">
                    <button class="btn btn-sm btn-secondary" onclick="App.editRole('${roleName}')">编辑</button>
                    <button class="btn btn-sm btn-danger" onclick="App.deleteCustomRoleFromList('${roleName}')">删除</button>
                </div>
            </div>`;
        });

        container.innerHTML = html;
    }

    function deleteCustomRoleFromList(roleName) {
        if (!confirm(`确定删除角色"${roleName}"？`)) return;
        PromptSystem.removeCustomRole(roleName);
        showToast('角色已删除', 'success');
        renderRoleManageList();
        renderCustomRoleList();
    }

    function editRole(roleName) {
        editingRoleName = roleName;
        el('role-edit-section').style.display = 'block';
        el('role-add-section').style.display = 'none';
        el('role-edit-title').textContent = '编辑角色: ' + roleName;
        el('edit-role-name').value = roleName;
        el('edit-role-name').disabled = PromptSystem.isSystemRole(roleName);
        el('edit-role-prompt').value = PromptSystem.getRolePrompt(roleName);
        el('btn-delete-role').style.display = PromptSystem.isSystemRole(roleName) ? 'none' : 'inline-flex';
        // 加载 RAG 状态
        loadRAGStatus(roleName);
        el('role-edit-section').scrollIntoView({ behavior: 'smooth' });
    }

    // ============ RAG 文档管理 ============

    async function loadRAGStatus(roleName) {
        try {
            const status = await PRDApi.ragStatus(roleName);
            renderRAGFileList(roleName, status);
            updateRAGStatusText(status);
        } catch (e) {
            el('rag-file-list').innerHTML = '<p class="empty-hint">无法加载文档状态</p>';
        }
    }

    function renderRAGFileList(roleName, status) {
        const container = el('rag-file-list');
        const files = status.files || [];

        if (files.length === 0) {
            container.innerHTML = '<p class="empty-hint">暂无参考文档，点击"上传文档"添加</p>';
            return;
        }

        let html = '';
        files.forEach(file => {
            html += `<div class="manage-item">
                <div class="manage-item-left">
                    <span class="manage-item-icon">📄</span>
                    <div>
                        <div class="manage-item-name">${file.filename}</div>
                        <div class="manage-item-desc">${file.size_label}</div>
                    </div>
                </div>
                <div class="manage-item-right">
                    <button class="btn btn-sm btn-danger" onclick="App.deleteRAGFile('${roleName}', '${file.filename}')">删除</button>
                </div>
            </div>`;
        });
        container.innerHTML = html;
    }

    function updateRAGStatusText(status) {
        const text = el('rag-status-text');
        if (!status.has_index) {
            text.textContent = status.file_count > 0 ? '⚠️ 文档已上传但未建立索引，请点击"同步索引"' : '';
        } else {
            const info = status.index_info || {};
            text.textContent = `✅ 索引已建立（${info.chunks || 0} 个文本块）`;
        }
    }

    async function uploadRAGFile(event) {
        const file = event.target.files[0];
        if (!file || !editingRoleName) return;

        const validExts = ['.txt', '.md', '.docx', '.pdf'];
        const ext = '.' + file.name.split('.').pop().toLowerCase();
        if (!validExts.includes(ext)) {
            showToast('不支持的文件格式，请上传 .txt / .md / .docx / .pdf', 'error');
            event.target.value = '';
            return;
        }

        try {
            showToast('正在上传...', 'info');
            const result = await PRDApi.ragUpload(editingRoleName, file);
            if (result.error) {
                showToast(result.message || '上传失败', 'error');
            } else {
                showToast(result.message || '上传成功', 'success');
                loadRAGStatus(editingRoleName);
            }
        } catch (e) {
            showToast('上传失败: ' + e.message, 'error');
        }
        event.target.value = '';
    }

    async function deleteRAGFile(roleName, filename) {
        if (!confirm(`确定删除文档"${filename}"？`)) return;
        try {
            const result = await PRDApi.ragDelete(roleName, filename);
            if (result.error) {
                showToast(result.message || '删除失败', 'error');
            } else {
                showToast('文档已删除', 'success');
                loadRAGStatus(roleName);
            }
        } catch (e) {
            showToast('删除失败: ' + e.message, 'error');
        }
    }

    async function syncRAGIndex() {
        if (!editingRoleName) return;
        try {
            el('btn-rag-sync').disabled = true;
            el('btn-rag-sync').textContent = '⏳ 同步中...';
            showToast('正在同步索引...', 'info');
            const result = await PRDApi.ragSync(editingRoleName);
            if (result.error) {
                showToast(result.message || '同步失败', 'error');
            } else {
                showToast(result.message || '同步完成', 'success');
                loadRAGStatus(editingRoleName);
            }
        } catch (e) {
            showToast('同步失败: ' + e.message, 'error');
        } finally {
            el('btn-rag-sync').disabled = false;
            el('btn-rag-sync').textContent = '🔄 同步索引';
        }
    }

    function saveRolePrompt() {
        const newName = el('edit-role-name').value.trim();
        const prompt = el('edit-role-prompt').value.trim();
        if (!newName || !prompt) { showToast('名称和Prompt不能为空', 'error'); return; }

        if (editingRoleName !== newName && PromptSystem.isSystemRole(editingRoleName)) {
            showToast('系统预设角色不能改名', 'error'); return;
        }

        // 如果改名了，先删除旧的
        if (editingRoleName !== newName) {
            PromptSystem.removeCustomRole(editingRoleName);
        }
        PromptSystem.setRolePrompt(newName, prompt);
        showToast('角色Prompt已保存', 'success');
        renderRoleManageList();
        el('role-edit-section').style.display = 'none';
    }

    function resetRolePrompt() {
        if (!editingRoleName) return;
        if (PromptSystem.isSystemRole(editingRoleName)) {
            PromptSystem.resetRolePrompt(editingRoleName);
            el('edit-role-prompt').value = PromptSystem.getRolePrompt(editingRoleName);
            showToast('已恢复默认Prompt', 'success');
        } else {
            showToast('自定义角色没有默认Prompt', 'info');
        }
    }

    function deleteRole() {
        if (!editingRoleName || PromptSystem.isSystemRole(editingRoleName)) return;
        if (!confirm(`确定删除角色"${editingRoleName}"？`)) return;
        PromptSystem.removeCustomRole(editingRoleName);
        showToast('角色已删除', 'success');
        el('role-edit-section').style.display = 'none';
        renderRoleManageList();
        renderCustomRoleList();
    }

    function generateRoleTemplate() {
        const roleName = el('new-role-name').value.trim();
        if (!roleName) { showToast('请先输入角色名称', 'error'); return; }

        const template = `你是${roleName}，负责从${roleName}的视角评审PRD。

你的关注点：
1. **{关注点1}**：{具体说明，描述你需要关注什么、评判标准是什么}
2. **{关注点2}**：{具体说明}
3. **{关注点3}**：{具体说明}
4. **{关注点4}**：{具体说明}
5. **{关注点5}**：{具体说明}

输出格式：
- 【{关注点1}】评价 + 具体问题
- 【{关注点2}】评价 + 具体问题
- 【{关注点3}】评价 + 具体问题
- 【{关注点4}】评价 + 具体问题
- 【{关注点5}】评价 + 具体问题
- 【整体评价】通过/需修改/不通过`;

        el('new-role-prompt').value = template;
        showToast('模板已生成，请修改 {关注点} 和 {具体说明} 为实际内容', 'info');
    }

    function addCustomRole() {
        const name = el('new-role-name').value.trim();
        const prompt = el('new-role-prompt').value.trim();
        if (!name) { showToast('请输入角色名称', 'error'); return; }
        if (!prompt) { showToast('请输入角色Prompt', 'error'); return; }
        if (PromptSystem.isSystemRole(name)) { showToast('该角色名已存在（系统预设）', 'error'); return; }
        PromptSystem.addCustomRole(name, prompt);
        showToast('角色已添加', 'success');
        el('role-add-section').style.display = 'none';
        renderRoleManageList();
        renderCustomRoleList();
    }

    // ============ 评审会类型管理 ============
    function openMeetingManage() {
        renderMeetingManageList();
        renderCustomMeetingList();
        el('create-meeting-form').style.display = 'none';
        editingCustomMeeting = null;
        showPage('manage-meetings');
    }

    function renderMeetingManageList() {
        // 只渲染系统预设评审会（自定义评审会在下方"配置评审会"区域展示）
        const systemMeetingTypes = Object.keys({
            'PRD内审': 1, 'PRD技术评审': 1, 'PRD公审评审': 1
        });
        const allRoles = PromptSystem.getAllRoleNames();
        const userPrompts = PromptSystem.getUserPrompts();
        const container = el('meeting-manage-list');

        let html = '';
        systemMeetingTypes.forEach(meetingName => {
            const defaultRoles = PromptSystem.getMeetingDefaultRoles(meetingName);
            const prompt = PromptSystem.getMeetingPrompt(meetingName);
            const promptPreview = prompt.substring(0, 80).replace(/\n/g, ' ') + '...';

            html += `<div class="meeting-manage-card" id="mmc-${meetingName.replace(/\s/g, '')}">
                <div class="meeting-manage-header">
                    <div class="meeting-manage-title">
                        <h3>${meetingName}</h3>
                        <span class="manage-item-badge">系统预设</span>
                    </div>
                </div>
                <div class="meeting-manage-roles-section">
                    <h4>📌 参与评审角色（点击切换）</h4>
                    <div class="meeting-manage-roles-grid" id="mmr-${meetingName.replace(/\s/g, '')}">`;

            allRoles.forEach(roleName => {
                const isActive = defaultRoles.includes(roleName);
                html += `<span class="meeting-role-tag ${isActive ? 'active' : ''}" data-meeting="${meetingName}" data-role="${roleName}" onclick="App.toggleMeetingRole(this, '${meetingName}', '${roleName}')">🎭 ${roleName}</span>`;
            });

            html += `</div>
                    <p class="form-hint">默认角色: ${defaultRoles.join('、')}</p>
                </div>
                <div class="meeting-prompt-section">
                    <h4>📝 评审会Prompt</h4>
                    <span class="meeting-prompt-toggle" onclick="App.toggleMeetingPrompt('${meetingName}')">展开/收起编辑</span>
                    <div id="mp-${meetingName.replace(/\s/g, '')}" style="display:none;">
                        <textarea class="prompt-textarea" id="mpt-${meetingName.replace(/\s/g, '')}" rows="8">${prompt}</textarea>
                        <div style="margin-top:var(--space-sm); display:flex; gap:var(--space-sm);">
                            <button class="btn btn-sm btn-primary" onclick="App.saveMeetingPrompt('${meetingName}')">保存Prompt</button>
                            <button class="btn btn-sm btn-ghost" onclick="App.resetMeetingPrompt('${meetingName}')">恢复默认</button>
                        </div>
                    </div>
                    <p class="form-hint" style="margin-top:var(--space-xs)">${promptPreview}</p>
                </div>
            </div>`;
        });

        container.innerHTML = html;
    }

    function toggleMeetingRole(tagEl, meetingName, roleName) {
        tagEl.classList.toggle('active');
        // 保存到localStorage
        const userPrompts = PromptSystem.getUserPrompts();
        if (!userPrompts.meetingRoles) userPrompts.meetingRoles = {};
        if (!userPrompts.meetingRoles[meetingName]) userPrompts.meetingRoles[meetingName] = PromptSystem.getMeetingDefaultRoles(meetingName);

        const roles = userPrompts.meetingRoles[meetingName];
        const idx = roles.indexOf(roleName);
        if (idx === -1) roles.push(roleName);
        else roles.splice(idx, 1);

        localStorage.setItem('vrt_user_prompts', JSON.stringify(userPrompts));
        showToast(`${roleName} ${idx === -1 ? '已加入' : '已移出'} ${meetingName}`, 'info');
    }

    function toggleMeetingPrompt(meetingName) {
        const section = el('mp-' + meetingName.replace(/\s/g, ''));
        section.style.display = section.style.display === 'none' ? 'block' : 'none';
    }

    function saveMeetingPrompt(meetingName) {
        const textarea = el('mpt-' + meetingName.replace(/\s/g, ''));
        const prompt = textarea.value.trim();
        if (!prompt) { showToast('Prompt不能为空', 'error'); return; }
        PromptSystem.setMeetingPrompt(meetingName, prompt);
        showToast('评审会Prompt已保存', 'success');
    }

    function resetMeetingPrompt(meetingName) {
        PromptSystem.resetMeetingPrompt(meetingName);
        const textarea = el('mpt-' + meetingName.replace(/\s/g, ''));
        textarea.value = PromptSystem.getMeetingPrompt(meetingName);
        showToast('已恢复默认Prompt', 'success');
    }

    // ============ 配置评审会（自定义评审会） ============
    let editingCustomMeeting = null; // 编辑模式时记录原名称

    function toggleCreateMeetingForm() {
        const form = el('create-meeting-form');
        if (form.style.display === 'none') {
            // 新建模式
            editingCustomMeeting = null;
            el('create-meeting-form-title').textContent = '新建评审会';
            el('input-custom-meeting-name').value = '';
            el('input-custom-meeting-name').disabled = false;
            el('input-custom-meeting-goals').value = '';
            el('input-custom-meeting-prompt').value = '';
            renderCustomMeetingRoleCheckboxes([]);
            form.style.display = 'block';
            form.scrollIntoView({ behavior: 'smooth' });
        } else {
            form.style.display = 'none';
            editingCustomMeeting = null;
        }
    }

    function renderCustomMeetingRoleCheckboxes(selectedRoles) {
        const allRoles = [...new Set([
            ...PromptSystem.getAllRoleNames(),
            ...Object.keys((PromptSystem.getUserPrompts()).roles || {})
        ])];
        el('custom-meeting-role-checkboxes').innerHTML = allRoles.map(role => {
            const checked = selectedRoles.includes(role) ? 'checked' : '';
            const isSystem = PromptSystem.isSystemRole(role);
            return `<label class="role-checkbox ${checked ? 'checked' : ''}">
                <input type="checkbox" value="${role}" ${checked} onchange="this.parentElement.classList.toggle('checked', this.checked)">
                <span class="role-checkbox-icon">🎭</span>
                <span class="role-checkbox-name">${role}${isSystem ? '' : ' ✨'}</span>
            </label>`;
        }).join('');
    }

    function getCustomMeetingSelectedRoles() {
        const checkboxes = el('custom-meeting-role-checkboxes').querySelectorAll('input[type="checkbox"]:checked');
        return Array.from(checkboxes).map(cb => cb.value);
    }

    function generateMeetingPromptFromForm() {
        const name = el('input-custom-meeting-name').value.trim();
        const goals = el('input-custom-meeting-goals').value.trim();
        if (!name) return;

        // 解析用户输入的目标
        let goalLines = [];
        if (goals) {
            goalLines = goals.split('\n').map(l => l.trim()).filter(l => l);
        }
        // 如果没有自定义目标，使用默认模板
        if (goalLines.length === 0) {
            goalLines = [
                `从${name}的视角全面评审PRD`,
                `识别PRD中与${name}相关的风险和问题`,
                `确认PRD满足${name}的评审要求`
            ];
        }

        const roles = getCustomMeetingSelectedRoles();
        const rolesStr = roles.length > 0 ? roles.join('、') : '相关评审人员';

        const prompt = `本次评审会是【${name}】，由${rolesStr}参与。

评审目标：
${goalLines.map((g, i) => `${i + 1}. ${g}`).join('\n')}

评审范围：
- 需求背景与目标
- 功能需求完整性
- ${name}相关的专项要求
- 风险评估

评审重点：
- PRD是否满足${name}的核心要求？
- 有哪些${name}视角的风险点？
- 是否需要补充${name}相关的信息？
- 是否可以进入下一阶段？`;

        el('input-custom-meeting-prompt').value = prompt;
    }

    function saveCustomMeeting() {
        const name = el('input-custom-meeting-name').value.trim();
        const prompt = el('input-custom-meeting-prompt').value.trim();
        const roles = getCustomMeetingSelectedRoles();

        if (!name) { showToast('请输入评审会名称', 'error'); return; }
        if (roles.length === 0) { showToast('请至少选择一个参与角色', 'error'); return; }
        if (!prompt) { showToast('请输入评审会Prompt', 'error'); return; }

        // 检查名称冲突
        if (!editingCustomMeeting && PromptSystem.isSystemMeeting(name)) {
            showToast('该评审会名称与系统预设冲突，请换一个名称', 'error'); return;
        }
        if (!editingCustomMeeting && PromptSystem.getCustomMeeting(name)) {
            showToast('该评审会名称已存在', 'error'); return;
        }
        // 编辑模式：如果改了名字，检查新名字是否冲突
        if (editingCustomMeeting && editingCustomMeeting !== name) {
            if (PromptSystem.isSystemMeeting(name) || PromptSystem.getCustomMeeting(name)) {
                showToast('该评审会名称已存在', 'error'); return;
            }
            // 删除旧的
            PromptSystem.removeCustomMeeting(editingCustomMeeting);
        }

        if (editingCustomMeeting) {
            PromptSystem.updateCustomMeeting(name, roles, prompt);
            showToast('评审会已更新', 'success');
        } else {
            PromptSystem.addCustomMeeting(name, roles, prompt);
            showToast('评审会已创建', 'success');
        }

        el('create-meeting-form').style.display = 'none';
        editingCustomMeeting = null;
        renderCustomMeetingList();
        renderMeetingManageList();
    }

    function renderCustomMeetingList() {
        const customMeetings = PromptSystem.getAllCustomMeetings();
        const container = el('custom-meeting-list');
        const keys = Object.keys(customMeetings);

        if (keys.length === 0) {
            container.innerHTML = '<p class="empty-hint">暂无自定义评审会，点击上方"+ 新建评审会"创建</p>';
            return;
        }

        let html = '';
        keys.forEach(meetingName => {
            const info = customMeetings[meetingName];
            const rolesPreview = (info.roles || []).join('、');
            const promptPreview = (info.prompt || '').substring(0, 60).replace(/\n/g, ' ') + '...';
            html += `<div class="manage-item" data-custom-meeting="${meetingName}">
                <div class="manage-item-left">
                    <span class="manage-item-icon">✨</span>
                    <div>
                        <div class="manage-item-name">${meetingName} <span class="manage-item-badge" style="background:#FEF3C7;color:#92400E">自定义</span></div>
                        <div class="manage-item-desc">角色: ${rolesPreview}</div>
                        <div class="manage-item-desc">${promptPreview}</div>
                    </div>
                </div>
                <div class="manage-item-right">
                    <button class="btn btn-sm btn-secondary" onclick="App.editCustomMeeting('${meetingName}')">编辑</button>
                    <button class="btn btn-sm btn-danger" onclick="App.deleteCustomMeeting('${meetingName}')">删除</button>
                </div>
            </div>`;
        });

        container.innerHTML = html;
    }

    function editCustomMeeting(meetingName) {
        const info = PromptSystem.getCustomMeeting(meetingName);
        if (!info) return;

        editingCustomMeeting = meetingName;
        el('create-meeting-form-title').textContent = '编辑评审会';
        el('input-custom-meeting-name').value = meetingName;
        el('input-custom-meeting-name').disabled = false; // 允许改名
        el('input-custom-meeting-goals').value = ''; // 目标已融入prompt，不单独存储
        el('input-custom-meeting-prompt').value = info.prompt || '';
        renderCustomMeetingRoleCheckboxes(info.roles || []);
        el('create-meeting-form').style.display = 'block';
        el('create-meeting-form').scrollIntoView({ behavior: 'smooth' });
    }

    function deleteCustomMeeting(meetingName) {
        if (!confirm(`确定删除评审会"${meetingName}"？`)) return;
        PromptSystem.removeCustomMeeting(meetingName);
        showToast('评审会已删除', 'success');
        renderCustomMeetingList();
        renderMeetingManageList();
    }

    // ============ 工具 ============
    function updateCharCount() {
        el('char-count').textContent = el('input-prd-text').value.length;
    }

    function showToast(message, type = 'info') {
        const container = el('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => { toast.classList.add('toast-exit'); setTimeout(() => toast.remove(), 300); }, 3000);
    }

    function el(id) { return document.getElementById(id); }

    return { init, openTask, deleteTask, openMeeting, showToast, editRole, toggleMeetingRole, toggleMeetingPrompt, saveMeetingPrompt, resetMeetingPrompt, editCustomMeeting, deleteCustomMeeting, deleteCustomRoleFromList, deleteRAGFile, openLLMForm, deleteLLM, selectPresetModel, selectCustomModel, viewRoundDetail, exportRound, handleOpinion, requestClarify, exportDisputeLog };
})();

document.addEventListener('DOMContentLoaded', App.init);
