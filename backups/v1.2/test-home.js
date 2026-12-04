// v1.2：首页门户卡居中（水平 + 垂直）回归
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

(async function main() {
  let pass = 0, fail = 0;
  function check(name, cond, extra) {
    if (cond) { pass++; console.log('  ✓ ' + name); }
    else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
  }

  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/' });
  const { window } = dom;
  window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };
  window.WorkBuddyCloud = {
    createWorkBuddyCloud: () => ({
      auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {}, signOut: async () => {} },
      database: { from: () => ({ select() { return this; }, order() { return this; }, eq() { return this; }, limit() { return this; },
        in() { return this; }, is() { return this; }, then(r) { r({ data: [], error: null }); } }), rpc: async () => ({ data: null, error: null }) },
      storage: { download: async () => ({ data: null, error: { message: 'x' } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
    })
  };
  window.confirm = () => true;

  const EXPORTS = 'window.__app = { render, renderHome, state };';
  window.eval(appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, EXPORTS));
  const app = window.__app;
  const doc = window.document;
  check('模块暴露成功', !!app);
  if (!app) process.exit(1);

  app.state.resources = [
    { id: 1, title: 'a', doc_type: '历年题' },
    { id: 2, title: 'b', doc_type: '学习笔记' }
  ];
  app.state.folders = [{ id: 10, name: 'f' }];
  app.state.subjects = [{ id: 1, grade: '大一', name: '系统解剖学' }];

  console.log('\n[1] 首页结构：整块包在 .home-stage 里');
  const home = app.renderHome();
  check('外层是 .home-stage', /^<div class="home-stage">/.test(home));
  check('hero 在 home-stage 内', home.indexOf('<div class="home-stage">') === 0 && home.indexOf('<section class="hero">') > 0);
  check('脚注也在 home-stage 内', home.indexOf('site-foot') > 0 && home.trim().slice(-6) === '</div>');
  check('home-stage 正常闭合', (home.match(/<div /g) || []).length === (home.match(/<\/div>/g) || []).length);

  console.log('\n[2] 渲染到页面后仍在居中容器里');
  app.state.view = 'home';
  app.state.keyword = '';
  app.render();
  const stage = doc.querySelector('.home-stage');
  check('页面上有 .home-stage', !!stage);
  check('页面上 hero 是 stage 的子元素', !!stage && stage.querySelector(':scope > .hero') !== null);
  check('页面上没有残留的 hero-links', !doc.querySelector('.hero-links'));

  console.log('\n[3] 样式：水平居中');
  const heroCss = (css.match(/\.hero \{[\s\S]*?\n\}/) || [''])[0];
  check('hero 有定宽上限 820px', heroCss.indexOf('max-width: 820px') >= 0);
  check('hero 有 width: 100%（flex 子项不会被 auto margin 收缩）', heroCss.indexOf('width: 100%') >= 0);
  check('hero 用 margin auto 居中', /margin: 0 auto 20px/.test(heroCss));
  check('hero 文字居中', heroCss.indexOf('text-align: center') >= 0);
  check('hero 不再是两栏 grid', heroCss.indexOf('grid-template-columns') < 0);
  check('入口卡区自身也居中', /\.hero-cards \{[^}]*max-width: 500px[^}]*margin: 26px auto 0/.test(css));
  check('统计数字居中', /\.hero-stats \{[^}]*justify-content: center/.test(css));
  check('免责声明一行居中', /\.hero-note \{[^}]*justify-content: center/.test(css));
  check('hero-note 不再跨两栏', !/\.hero-note \{[^}]*grid-column/.test(css));

  console.log('\n[4] 样式：垂直居中');
  const stageCss = (css.match(/\.home-stage \{[\s\S]*?\n\}/) || [''])[0];
  check('home-stage 撑满视口高度', stageCss.indexOf('calc(100vh - 150px)') >= 0);
  check('home-stage 兼容 dvh', stageCss.indexOf('100dvh') >= 0);
  check('home-stage 纵向 flex', stageCss.indexOf('flex-direction: column') >= 0);
  check('home-stage 内容居中', stageCss.indexOf('justify-content: center') >= 0);
  check('窄屏关掉垂直居中（避免手机多出空白）', /@media \(max-width: 760px\) \{[\s\S]*?\.home-stage \{ min-height: 0; \}/.test(css));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
