// DOM 冒烟：移动端导航折叠 + 预览弹窗全屏标记
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}

const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/' });
const { window } = dom;
const doc = window.document;
window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };

const fakeQuery = {
  select: () => fakeQuery, eq: () => fakeQuery, order: () => fakeQuery, limit: () => fakeQuery,
  then: (r) => r({ data: [], error: null })
};
window.URL.createObjectURL = function () { return 'blob:fake'; };
window.URL.revokeObjectURL = function () {};
window.WorkBuddyCloud = {
  createWorkBuddyCloud: () => ({
    auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {} },
    database: { from: () => fakeQuery, rpc: async () => ({ data: null, error: null }) },
    storage: {
      download: async () => ({ data: new window.Blob(['hello'], { type: 'text/plain' }), error: null }),
      sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null })
    }
  })
};

const script = appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, 'window.__app = { render, state, setNavOpen, closeNav, openPreview };');
window.eval(script);
const app = window.__app;

console.log('[1] 折叠按钮结构');
const toggle = doc.getElementById('nav-toggle');
const nav = doc.getElementById('main-nav');
check('存在 ☰ 按钮', !!toggle);
check('按钮在顶栏内', !!(toggle && doc.querySelector('.topbar-inner').contains(toggle)));
check('默认 aria-expanded=false', toggle.getAttribute('aria-expanded') === 'false');
check('按钮关联导航', toggle.getAttribute('aria-controls') === 'main-nav');
check('导航默认无 open', !nav.classList.contains('open'));

console.log('\n[2] 点击展开 / 收起');
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('展开后 nav 有 open', nav.classList.contains('open'));
check('展开后 aria-expanded=true', toggle.getAttribute('aria-expanded') === 'true');
check('展开后按钮变 ✕', toggle.textContent.trim() === '✕');
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('再点收起', !nav.classList.contains('open'));
check('收起后按钮恢复 ☰', toggle.textContent.trim() === '☰');

console.log('\n[3] 点菜单项后自动收起');
app.state.resources = [];
app.state.view = 'home';
app.render();
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const papersLink = nav.querySelector('[data-view="papers"]');
papersLink.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('切换视图', app.state.view === 'papers', app.state.view);
check('导航已收起', !nav.classList.contains('open'));

console.log('\n[4] 点菜单外 / Esc 收起');
app.setNavOpen(true);
doc.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('点空白处收起', !nav.classList.contains('open'));
app.setNavOpen(true);
doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('Esc 收起', !nav.classList.contains('open'));

console.log('\n[5] 预览弹窗带全屏标记');
app.state.session = { user: { id: 'u1', email: 'a@b.c' } };
app.state.resources = [{
  id: 'r1', title: '测试资料', doc_type: '其他资料', grade: '大一', subject: '解剖',
  file_name: 'a.txt', file_path: 'p/a.txt', file_size: 5, status: 'published'
}];
(async () => {
  await app.openPreview('r1');
  const modal = doc.querySelector('#modal-root .modal');
  check('弹窗已生成', !!modal);
  check('modal 带 modal-preview 类', !!(modal && modal.classList.contains('modal-preview')));
  check('预览正文容器存在', !!doc.getElementById('text-view'));

  console.log('\n[6] CSS 关键规则');
  check('桌面端隐藏折叠按钮', /\.nav-toggle\s*\{\s*display:\s*none;\s*\}/.test(css));
  check('有移动端媒体查询 760px', /@media \(max-width: 760px\)/.test(css));
  const mobile = css.slice(css.indexOf('@media (max-width: 1000px)'));
  check('小屏导航默认隐藏', /\.nav\s*\{[^}]*display:\s*none/.test(mobile));
  check('小屏展开为纵向', /\.nav\.open\s*\{\s*display:\s*flex/.test(mobile));
  check('导航项宽度占满', /\.nav-link\s*\{[^}]*width:\s*100%/.test(mobile));
  check('小屏弹窗全屏', /\.modal-backdrop\s*\{\s*padding:\s*0/.test(mobile));
  check('弹窗高度 100dvh', /100dvh/.test(mobile));
  check('预览正文 flex 撑满', /\.modal-preview\s*>\s*\.modal-body\s*\{[^}]*display:\s*flex/.test(mobile));
  check('pdf/滚动区自适应高度', /\.modal-preview \.pdf-frame[\s\S]{0,200}flex:\s*1 1 auto/.test(mobile));
  check('docx A4 页面缩到屏宽', /\.docx-wrapper > section\.docx[\s\S]{0,200}max-width:\s*100%/.test(mobile));
  check('单链接顶栏不折叠', /\.nav\.nav-inline\s*\{[^}]*display:\s*flex/.test(mobile));

  console.log('\n[7] PDF / 图片的新窗口兜底');
  check('app.js 生成新窗口链接', /preview-open-new/.test(appJs));
  check('链接样式存在', /\.preview-open-new\s*\{/.test(css));
  app.state.resources = [{
    id: 'r2', title: 'PDF 测试', doc_type: '其他资料', grade: '大一', subject: '解剖',
    file_name: 'a.pdf', file_path: 'p/a.pdf', file_size: 5, status: 'published'
  }];
  await app.openPreview('r2');
  const link = doc.querySelector('.preview-open-new');
  check('PDF 预览出现「新窗口打开」', !!link, link && link.outerHTML);
  check('链接指向 blob 地址', link && /^blob:/.test(link.getAttribute('href')));
  check('iframe 存在', !!doc.querySelector('.pdf-frame'));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
