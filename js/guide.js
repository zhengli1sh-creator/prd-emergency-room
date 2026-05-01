/* PRD虚拟评审团 - 新人引导（简化版） */
const PRDGuide = (() => {
    const KEY = 'vrt_guided';
    function shouldGuide() { return !localStorage.getItem(KEY); }
    function start() {
        if (!shouldGuide()) return;
        // MVP阶段跳过复杂引导，首次访问显示一个简单提示即可
        const toast = document.createElement('div');
        toast.className = 'toast info';
        toast.style.maxWidth = '400px';
        toast.innerHTML = '👋 欢迎使用PRD虚拟评审团！点击"+ 新建评审"开始你的第一次评审。';
        document.getElementById('toast-container').appendChild(toast);
        setTimeout(() => { toast.classList.add('toast-exit'); setTimeout(() => toast.remove(), 300); }, 5000);
        localStorage.setItem(KEY, 'true');
    }
    return { shouldGuide, start };
})();
