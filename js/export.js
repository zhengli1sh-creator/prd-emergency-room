/**
 * PRD虚拟评审团 - 导出功能
 */
const PRDExport = (() => {
    function exportMarkdown(data) {
        if (!data) return;
        const scan = data.scanResult || {};
        const roles = data.roleResults || [];
        const detail = data.detailResult || {};

        let md = '# PRD虚拟评审团 - 评审报告\n\n';
        md += `> 生成时间：${new Date().toLocaleString('zh-CN')}\n`;
        if (data.prdFileName) md += `> PRD文档：${data.prdFileName}\n`;
        md += '\n---\n\n';

        // 全局扫描
        md += '## 📋 全局扫描\n\n';
        if (scan.overall_impression) md += `> ${scan.overall_impression}\n\n`;
        if (scan.suggestion) md += `💡 ${scan.suggestion}\n\n`;
        (scan.problem_list || []).forEach(p => {
            md += `- ${p.emoji || '🟡'} **[${p.area || ''}]** ${p.title || ''}\n  ${p.description || ''}\n\n`;
        });

        md += '---\n\n';

        // 角色评审
        md += '## 🎭 角色评审结果\n\n';
        roles.forEach(r => {
            md += `### ${r.roleName}\n\n`;
            const text = typeof r.result === 'string' ? r.result : JSON.stringify(r.result, null, 2);
            md += '```\n' + text + '\n```\n\n';
        });

        md += '---\n\n';

        // 细节检查
        md += '## 🔍 细节检查\n\n';
        if (detail.summary) md += `> ${detail.summary}\n\n`;
        (detail.detail_issues || []).forEach(issue => {
            const icon = issue.severity === 'high' ? '🔴' : issue.severity === 'medium' ? '🟡' : '🟢';
            md += `- ${icon} **[${issue.category || ''}]** ${issue.title || ''}\n  ${issue.description || ''}\n  ✏️ ${issue.suggestion || ''}\n\n`;
        });

        downloadFile(md, `评审报告_${formatDate()}.md`, 'text/markdown;charset=utf-8');
    }

    function downloadFile(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function formatDate() {
        const d = new Date();
        return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    }
    function pad(n) { return n < 10 ? '0'+n : ''+n; }

    return { exportMarkdown };
})();
