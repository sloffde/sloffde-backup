// 统一页脚：备案号等合规信息只在这里维护，避免改多个 HTML。
(function () {
  function render() {
    if (document.getElementById('site-footer')) return;
    var cfg = window.APP_PUBLIC_CONFIG || {};
    var footer = document.createElement('footer');
    footer.id = 'site-footer';
    footer.className = 'site-footer';

    var base = document.createElement('span');
    base.textContent = 'SLOFFDE 学习资料库 · 资料由本科生整理，仅供学习交流';
    footer.appendChild(base);

    var icp = String(cfg.icpNumber || '').trim();
    if (icp) {
      var sep = document.createElement('span');
      sep.textContent = ' · ';
      footer.appendChild(sep);
      var link = document.createElement('a');
      link.href = 'https://beian.miit.gov.cn/';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = icp;
      footer.appendChild(link);
    }

    var sep2 = document.createElement('span');
    sep2.textContent = ' · ';
    footer.appendChild(sep2);
    var mcp = document.createElement('a');
    mcp.href = 'mcp.html';
    mcp.textContent = 'MCP 接入';
    mcp.title = '在 AI 客户端里调用本站资料';
    footer.appendChild(mcp);

    (document.body || document.documentElement).appendChild(footer);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();
