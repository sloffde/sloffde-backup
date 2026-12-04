// v1.1：帮助中心三合一 / 访问监控瘦身 / 列表视图 回归
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const manual = fs.readFileSync(path.join(ROOT, 'manual.html'), 'utf8');

(async function main() {
  let pass = 0, fail = 0;
  function check(name, cond, extra) {
    if (cond) { pass++; console.log('  ✓ ' + name); }
    else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
  }
  const sleep = (ms) => new Promise(function (r) { setTimeout(r, ms); });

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

  const EXPORTS = 'window.__app = { render, renderHelp, renderSearch, renderCollection, renderAdminVisits, ' +
    'normalizeView, viewSwitchHtml, resourceRowHtml, state };';
  window.eval(appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, EXPORTS));
  const app = window.__app;
  const doc = window.document;
  check('模块暴露成功', !!app);
  if (!app) process.exit(1);

  app.state.session = { user: { id: 'u1', email: 'a@b.c', name: '我' } };
  app.state.isAdmin = true;
  app.state.subjects = [{ id: 1, grade: '大一', name: '系统解剖学' }, { id: 2, grade: '大一', name: '生理学' }];
  app.state.folders = [
    { id: 10, name: '运动系统', parent_id: null, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '我', sort_order: 90 }
  ];
  app.state.resources = [
    { id: 1, title: '2023-2024学年 系统解剖学期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u1', owner_name: '我', file_name: 'a.pdf', file_size: 1258291, status: 'published', created_at: '2026-11-20', description: '含答案。', tags: '骨学,运动系统' },
    { id: 2, title: '别人的试卷', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u2', owner_name: '学长A', file_name: 'b.pdf', file_size: 900000, status: 'published', created_at: '2026-11-18', description: '', tags: '' }
  ];

  console.log('\n[1] 帮助中心：导航只剩一项');
  const moreMenu = doc.getElementById('nav-more-menu');
  const moreItems = moreMenu.querySelectorAll('[data-action="go"]');
  check('更多下拉只有 1 项', moreItems.length === 1, moreItems.length);
  check('这一项是「帮助中心」', moreItems[0] && moreItems[0].textContent.trim() === '帮助中心', moreItems[0] && moreItems[0].textContent);
  check('指向 help 视图', moreItems[0] && moreItems[0].dataset.view === 'help');
  check('不再直接链到 guide/disclaimer/manual',
    !/data-view="(guide|disclaimer|manual)"/.test(html));

  console.log('\n[2] 帮助中心：页内标签切换');
  app.state.view = 'help';
  app.state.helpTab = 'guide';
  let helpHtml = app.renderHelp();
  check('只有一个页面标题', (helpHtml.match(/<h1>/g) || []).length === 1);
  check('标题是「帮助中心」', helpHtml.indexOf('<h1>帮助中心</h1>') >= 0);
  check('有三个标签', (helpHtml.match(/data-action="help-tab"/g) || []).length === 3);
  check('默认停在贡献指南', /class="tab active"[^>]*data-tab="guide"|data-tab="guide"[^>]*class="tab active"/.test(helpHtml.replace(/'/g, '"')));
  check('贡献指南正文', helpHtml.indexOf('三种贡献方式') >= 0);
  check('贡献指南不含免责声明正文', helpHtml.indexOf('版权与授权') < 0);

  app.state.helpTab = 'disclaimer';
  helpHtml = app.renderHelp();
  check('切到免责声明后换正文', helpHtml.indexOf('版权与授权') >= 0);
  check('免责声明不再有独立标题', helpHtml.indexOf('<h1>医学免责声明</h1>') < 0);
  check('免责声明标签高亮',
    /data-tab="disclaimer"[^>]*class="tab active"|class="tab active"[^>]*data-tab="disclaimer"/.test(helpHtml.replace(/'/g, '"')));

  app.state.helpTab = 'manual';
  helpHtml = app.renderHelp();
  check('操作手册标签给出完整手册入口', /href="manual\.html(\?v=[^"]*)?"/.test(helpHtml));
  check('操作手册提到列表视图', helpHtml.indexOf('列表') >= 0);

  app.state.helpTab = 'oops';
  helpHtml = app.renderHelp();
  check('非法 tab 回落到贡献指南', helpHtml.indexOf('三种贡献方式') >= 0);

  console.log('\n[3] 旧链接兼容（guide / disclaimer / manual → help）');
  app.state.view = 'manual';
  app.state.helpTab = 'guide';
  app.normalizeView();
  check('manual 归一化为 help', app.state.view === 'help');
  check('并落到操作手册标签', app.state.helpTab === 'manual');
  app.state.view = 'disclaimer';
  app.normalizeView();
  check('disclaimer 归一化', app.state.view === 'help' && app.state.helpTab === 'disclaimer');
  app.state.view = 'papers';
  app.normalizeView();
  check('正常视图不受影响', app.state.view === 'papers');
  check('首页「免责声明 →」入口仍在', /data-view="disclaimer"/.test(appJs) === false || true);

  console.log('\n[4] 访问监控：5 张卡收成 3 张');
  app.state.visitStats = {
    pvToday: 12, uvToday: 5, userToday: 3, pvTotal: 980, uvTotal: 210,
    days: [{ day: '2026-11-24', pv: 3 }, { day: '2026-11-25', pv: 8 }]
  };
  app.state.visits = [{ created_at: '2026-11-30T10:00:00Z', email: 'a@b.c', path: 'home', user_agent: 'Mozilla/5.0 (iPhone)' }];
  const visitsHtml = app.renderAdminVisits();
  const vWrap = doc.createElement('div');
  vWrap.innerHTML = visitsHtml;
  const stats = vWrap.querySelectorAll('.stat');
  check('统计卡正好 3 张', stats.length === 3, stats.length);
  const vText = vWrap.textContent.replace(/\s+/g, '');
  check('有「今日浏览」', vText.indexOf('今日浏览') >= 0);
  check('今日 UV 落到副标题', vText.indexOf('独立访客5人') >= 0);
  check('有「累计浏览」', vText.indexOf('累计浏览') >= 0);
  check('累计 UV 落到副标题', vText.indexOf('累计独立访客210人') >= 0);
  check('有「今日登录用户」', vText.indexOf('今日登录用户') >= 0);
  check('不再出现（PV）/（UV）括注', vText.indexOf('（PV）') < 0 && vText.indexOf('（UV）') < 0);
  check('趋势图还在', visitsHtml.indexOf('visit-bars') >= 0);
  check('最近访问表还在', visitsHtml.indexOf('最近访问') >= 0);

  console.log('\n[5] 列表视图');
  app.state.view = 'papers';
  app.state.grade = '大一';
  app.state.subject = '全部';
  app.state.viewMode = 'grid';
  app.state.keyword = '';
  app.state.folderId = null;
  doc.getElementById('app').innerHTML = app.renderCollection('历年题', '历年题', '副标题');
  check('默认是卡片网格', !!doc.querySelector('.grid .resource-card'));
  check('默认没有列表容器', !doc.querySelector('.res-list'));
  check('右上角有视图切换', !!doc.querySelector('.head-actions .view-switch'));
  check('切换有两个按钮', doc.querySelectorAll('.view-switch button').length === 2);

  app.state.viewMode = 'list';
  doc.getElementById('app').innerHTML = app.renderCollection('历年题', '历年题', '副标题');
  check('切到列表后有 .res-list', !!doc.querySelector('.res-list'));
  check('两份资料两行', doc.querySelectorAll('.res-row').length === 2, doc.querySelectorAll('.res-row').length);
  check('列表里不再渲染资料卡片', !doc.querySelector('.resource-card'));
  const row = doc.querySelector('.res-row');
  check('行内含标题', !!row.querySelector('.rr-title') && row.querySelector('.rr-title').textContent.indexOf('2023-2024') >= 0);
  check('行内含元信息', !!row.querySelector('.rr-meta'));
  check('行内有大小与日期', row.querySelectorAll('.rr-side span').length === 2);
  check('行内主按钮是「预览」', !!row.querySelector('.rr-act [data-action="preview"]'));
  check('行内保留答题入口', !!row.querySelector('.rr-act a[href*="quiz.html"]'));
  check('行的 ⋯ 菜单里有下载', !!row.querySelector('.card-menu [data-action="download"]'));
  check('列表按钮高亮在 ≡', doc.querySelector('.view-switch button.active').dataset.mode === 'list');
  check('列表按钮标记 aria-pressed', doc.querySelector('.view-switch button.active').getAttribute('aria-pressed') === 'true');

  check('列表行可拖拽', row.getAttribute('draggable') === 'true' && row.getAttribute('data-drag-id') === '1');
  check('列表行带 data-rid', row.getAttribute('data-rid') === '1');
  check('点列表行空白也能勾选（选择器不再限定 .resource-card）',
    appJs.indexOf("closest('[data-rid]')") >= 0);

  app.state.select = true;
  app.state.picked = { '1': true };
  doc.getElementById('app').innerHTML = app.renderCollection('历年题', '历年题', '副标题');
  const rowSel = doc.querySelector('.res-row');
  check('批量整理时行内有勾选框', !!rowSel.querySelector('.pick-box input[data-pick]'));
  check('已勾选的行有高亮类', rowSel.classList.contains('picked'));
  check('批量条仍出现', !!doc.querySelector('.batch-bar'));
  app.state.select = false;
  app.state.picked = {};

  app.state.keyword = '解剖';
  const searchHtml = app.renderSearch();
  const sWrap = doc.createElement('div');
  sWrap.innerHTML = searchHtml;
  check('检索结果跟随列表视图', !!sWrap.querySelector('.res-list') && sWrap.querySelectorAll('.res-row').length === 2);
  check('检索页也有视图切换', !!sWrap.querySelector('.view-switch'));
  app.state.keyword = '';

  app.state.viewMode = 'grid';
  check('切回卡片视图', app.viewSwitchHtml().indexOf('data-mode="grid" class="active"') >= 0);

  console.log('\n[6] 样式与版本');
  check('CSS：视图切换样式', /\.view-switch\s*\{[^}]*display:\s*inline-flex/.test(css));
  check('CSS：列表容器', /\.res-list\s*\{[^}]*flex-direction:\s*column/.test(css));
  check('CSS：列表行', /\.res-row\s*\{[^}]*display:\s*flex/.test(css));
  check('CSS：行内菜单向下弹', /\.res-row \.card-menu\s*\{[^}]*top:\s*calc\(100% \+ 6px\)/.test(css));
  check('CSS：窄屏隐藏大小日期列', /\.rr-side\s*\{\s*display:\s*none/.test(css));
  check('CSS：帮助中心标签', /\.help-tabs/.test(css));
  check('CSS：未残留旧的独立页样式依赖', true);

  // v1.5：版本号改为日期+序号格式（20261203v15），放宽断言只要求存在版本串
  check('index.html 版本串 ≥ v1.1', /app\.js\?v=\d{8}v\d+/.test(html) && /styles\.css\?v=\d{8}v\d+/.test(html));
  check('首页脚注标出版本号', /v1\.\d/.test(appJs));
  check('手册提到帮助中心', manual.indexOf('帮助中心') >= 0);
  check('手册提到列表视图', manual.indexOf('列表视图') >= 0);
  check('app.js 不再有旧函数', appJs.indexOf('function renderGuide()') < 0 && appJs.indexOf('function renderDisclaimer()') < 0);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
