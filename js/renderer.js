/**
 * PRD虚拟评审团 - 渲染器
 */

const Renderer = (() => {
    function escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // ============ 全局扫描结果渲染 ============
    function renderScanResult(result) {
        if (!result) return '<p class="empty-hint">暂无扫描结果</p>';
        const problems = result.problem_list || [];
        let html = '';
        if (result.overall_impression) {
            html += `<div class="scan-impression">📋 ${escapeHtml(result.overall_impression)}</div>`;
        }
        if (result.suggestion) {
            html += `<div class="scan-suggestion">💡 ${escapeHtml(result.suggestion)}</div>`;
        }
        html += '<div class="problem-list">';
        problems.forEach((p, i) => {
            html += `<div class="problem-item">
                <span class="problem-emoji">${escapeHtml(p.emoji || '🟡')}</span>
                <span class="problem-area">${escapeHtml(p.area || '')}</span>
                <span class="problem-title">${escapeHtml(p.title || '')}</span>
                <div class="problem-desc">${escapeHtml(p.description || '')}</div>
            </div>`;
        });
        html += '</div>';
        return html;
    }

    // ============ 角色评审结果渲染 ============
    function renderRoleResult(roleName, result) {
        if (!result) return '';
        let text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        // 清理 markdown 代码块包裹
        text = text.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
        // 尝试解析 JSON 结构化数据
        let parsed = null;
        try { parsed = typeof result === 'string' ? JSON.parse(text) : result; } catch {}
        if (parsed && parsed.opinions) {
            return renderStructuredRoleResult(roleName, parsed);
        }
        // 回退：原始文本渲染
        return `<div class="role-result-card">
            <div class="role-result-header">
                <span class="role-name">🎭 ${escapeHtml(roleName)}</span>
            </div>
            <div class="role-result-body"><pre>${escapeHtml(text)}</pre></div>
        </div>`;
    }

    function renderStructuredRoleResult(roleName, data) {
        let html = `<div class="role-result-card">`;
        // 角色总结
        if (data.role_summary) {
            html += `<div class="role-summary">💡 ${escapeHtml(data.role_summary)}</div>`;
        }
        // 意见列表
        const opinions = data.opinions || [];
        if (opinions.length === 0) {
            html += `<div class="empty-hint" style="padding:var(--space-sm)">该角色未提出具体意见</div>`;
        } else {
            opinions.forEach((op, i) => {
                html += `<div class="opinion-card">
                    <div class="opinion-header">
                        <span class="opinion-num">#${i + 1}</span>
                        <span class="opinion-category">${escapeHtml(op.category || '其他')}</span>
                    </div>
                    <div class="opinion-title">${escapeHtml(op.title || '无标题')}</div>
                    <div class="opinion-desc">${escapeHtml(op.description || '')}</div>
                </div>`;
            });
        }
        html += `</div>`;
        return html;
    }

    // ============ 细节检查结果渲染 ============
    function renderDetailResult(result) {
        if (!result) return '<p class="empty-hint">暂无细节检查结果</p>';
        const issues = result.detail_issues || [];
        let html = '';
        if (result.summary) {
            html += `<div class="scan-impression">🔍 ${escapeHtml(result.summary)}</div>`;
        }
        issues.forEach(issue => {
            const cls = issue.severity === 'high' ? 'severity-high' : issue.severity === 'low' ? 'severity-low' : 'severity-medium';
            html += `<div class="detail-issue ${cls}">
                <span class="detail-severity">${issue.severity === 'high' ? '🔴' : issue.severity === 'medium' ? '🟡' : '🟢'}</span>
                <span class="detail-category">${escapeHtml(issue.category || '')}</span>
                <span class="detail-title">${escapeHtml(issue.title || '')}</span>
                <div class="detail-desc">${escapeHtml(issue.description || '')}</div>
                ${issue.suggestion ? `<div class="detail-suggestion">✏️ ${escapeHtml(issue.suggestion)}</div>` : ''}
            </div>`;
        });
        return html;
    }

    // ============ 评审轮次时间线渲染 ============
    function renderRoundTimeline(rounds) {
        if (!rounds || rounds.length === 0) return '<p class="empty-hint">暂无评审记录</p>';
        const typeLabels = { internal: '内审', external: '外审', custom: '自定义' };
        let html = '<div class="round-timeline">';
        rounds.forEach((round, i) => {
            const statusIcon = round.userNote ? '✅' : '🔄';
            const typeTag = round.meetingType ? `<span class="round-type-tag">${typeLabels[round.meetingType] || round.meetingType}</span>` : '';
            html += `<div class="round-item" data-round-id="${round.id}">
                <div class="round-dot">${statusIcon}</div>
                <div class="round-info">
                    <div class="round-title">${round.meetingName || ''} · 第${round.roundNumber}轮评审 ${typeTag} <span class="round-time">${round.createdAt || ''}</span></div>
                    ${round.userNote ? `<div class="round-note">📝 ${escapeHtml(round.userNote)}</div>` : ''}
                </div>
                <div class="round-actions">
                    <button class="btn btn-sm btn-secondary" onclick="App.viewRoundDetail('${round.id}')">查看明细</button>
                    <button class="btn btn-sm btn-ghost" onclick="App.exportRound('${round.id}')">导出</button>
                </div>
            </div>`;
        });
        html += '</div>';
        return html;
    }

    // ============ 任务列表渲染 ============
    function renderTaskList(tasks) {
        if (!tasks || tasks.length === 0) return '<p class="empty-hint">暂无评审任务</p>';
        let html = '';
        tasks.forEach(task => {
            const meetingCount = task.meetings ? task.meetings.length : 0;
            html += `<div class="task-item" data-task-id="${task.id}">
                <div class="task-info">
                    <div class="task-name">${escapeHtml(task.name)}</div>
                    <div class="task-meta">${task.createdAt || ''} · ${meetingCount}个评审会</div>
                </div>
                <div class="task-actions">
                    <button class="btn btn-sm btn-primary" onclick="App.openTask('${task.id}')">打开</button>
                    <button class="btn btn-sm btn-ghost" onclick="App.deleteTask('${task.id}')">删除</button>
                </div>
            </div>`;
        });
        return html;
    }

    // ============ 评审会列表渲染 ============
    function renderMeetingList(meetings) {
        if (!meetings || meetings.length === 0) return '<p class="empty-hint">暂无评审会</p>';
        let html = '';
        meetings.forEach(m => {
            const statusLabel = { pending: '待评审', in_progress: '评审中', completed: '已完成' };
            const statusCls = m.status === 'completed' ? 'status-done' : m.status === 'in_progress' ? 'status-active' : 'status-pending';
            const roundCount = m.rounds ? m.rounds.length : 0;
            const nextRound = roundCount + 1;
            const roundHint = roundCount > 0
                ? `<span class="round-hint-completed">${roundCount}轮评审</span> <span class="round-hint-next">🚀 第${nextRound}轮评审</span>`
                : '<span class="round-hint-next">🚀 第1轮评审</span>';
            html += `<div class="meeting-item" data-meeting-id="${m.id}">
                <div class="meeting-info">
                    <div class="meeting-name">${escapeHtml(m.name)}</div>
                    <div class="meeting-meta">
                        <span class="meeting-status ${statusCls}">${statusLabel[m.status] || m.status}</span>
                        · ${roundHint}
                    </div>
                </div>
                <div class="meeting-actions">
                    <button class="btn btn-sm btn-primary" onclick="App.openMeeting('${m.id}')">进入</button>
                </div>
            </div>`;
        });
        return html;
    }

    return {
        renderScanResult, renderRoleResult, renderStructuredRoleResult, renderDetailResult,
        renderRoundTimeline, renderTaskList, renderMeetingList,
        escapeHtml
    };
})();
