// 视觉精简改版：顶栏「更多」/ 筛选条 / 卡片收敛 / 后台统计与行操作 回归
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
  const sleep = (ms) => new Promise(function (r) { setTimeout(r, ms); });

  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/' });
  const { window } = dom;
  window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };
  const DB = { resources: [], folders: [], subjects: [], announcements: [], admins: [], profiles: [], site_visits: [], friend_links: [] };
  window.WorkBuddyCloud = {
    createWorkBuddyCloud: () => ({
      auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {}, signOut: async () => {} },
      database: { from: () => ({ select() { return this; }, order() { return this; }, eq() { return this; }, limit() { return this; },
        in() { return this; }, is() { return this; }, then(r) { r({ data: [], error: null }); } }), rpc: async () => ({ data: null, error: null }) },
      storage: { download: async () => ({ data: null, error: { message: 'x' } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
    })
  };
  window.confirm = () => true;

  const EXPORTS = 'window.__app = { render, renderHome, renderCollection, renderAdmin, renderAdminFolders, renderAdminLinks, ' +
    'resourceCardHtml, folderCardHtml, closePops, openPop, state, ADMIN_TABS, canManage, filteredResources };';
  window.eval(appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, EXPORTS));
  const app = window.__app;
  const doc = window.document;
  check('模块暴露成功', !!app);
  if (!app) process.exit(1);

  app.state.session = { user: { id: 'u1', email: 'a@b.c', name: '我' } };
  app.state.isAdmin = true;
  app.state.subjects = [
    { id: 1, grade: '大一', name: '系统解剖学' },
    { id: 2, grade: '大一', name: '生理学' }
  ];
  app.state.folders = [
    { id: 10, name: '运动系统', parent_id: null, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '我', sort_order: 90 }
  ];
  app.state.resources = [
    { id: 1, title: '2023-2024学年 系统解剖学期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u1', owner_name: '我', file_name: 'a.pdf', file_size: 1258291, status: 'published', created_at: '2026-11-20', description: '含答案。', tags: '骨学,运动系统,期末,综合,重点' },
    { id: 2, title: '别人的试卷', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u2', owner_name: '学长A', file_name: 'b.pdf', file_size: 900000, status: 'published', created_at: '2026-11-18', description: '', tags: '' }
  ];

  console.log('\n[1] 顶栏收敛为一行');
  const nav = doc.getElementById('main-nav');
  const navText = nav.textContent.replace(/\s+/g, '');
  check('导航里不再直接放「贡献指南」', navText.indexOf('贡献指南') < 0);
  check('导航里不再直接放「操作手册」', navText.indexOf('操作手册') < 0);
  check('有「更多」按钮', !!doc.getElementById('nav-more'));
  check('更多按钮带下拉锚点', doc.getElementById('nav-more').getAttribute('data-pop') === 'nav-more-menu');
  const moreMenu = doc.getElementById('nav-more-menu');
  // v1.1 起三个静态页合并成「帮助中心」一项
  check('下拉里收成「帮助中心」一项', moreMenu && moreMenu.querySelectorAll('[data-action="go"]').length === 1);
  check('搜索框并入 .topbar-inner', !!doc.querySelector('.topbar-inner .topbar-search #global-search'));
  check('搜索框不再独占 header 子节点', !doc.querySelector('.topbar > .topbar-search'));
  check('CSS：顶栏高度 60px', /\.topbar-inner\s*\{[^}]*height:\s*60px/.test(css));
  check('CSS：窄屏 1000px 收导航', /@media \(max-width: 1000px\)/.test(css));
  check('CSS：浮层 fixed 定位', /\.pop-menu\s*\{[^}]*position:\s*fixed/.test(css));

  console.log('\n[2] 更多菜单开合');
  const mBtn = doc.getElementById('nav-more');
  mBtn.click();
  await sleep(10);
  check('点击后浮层打开', moreMenu.classList.contains('open'));
  check('按钮标记 aria-expanded', mBtn.getAttribute('aria-expanded') === 'true');
  mBtn.click();
  await sleep(10);
  check('再点一次收起', !moreMenu.classList.contains('open'));
  mBtn.click();
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc 收起浮层', !moreMenu.classList.contains('open'));

  console.log('\n[3] 首页 hero');
  const hero = app.renderHome();
  const heroCss = (css.match(/\.hero \{[\s\S]*?\n\}/) || [''])[0];
  check('不再有重复的胶囊链接组', hero.indexOf('hero-links') < 0);
  check('有数字统计条', hero.indexOf('hero-stats') >= 0);
  check('免责声明压成一行提示', hero.indexOf('hero-note') >= 0 && hero.indexOf('hero-note') > 0);
  check('提示里带免责声明入口', /data-view="disclaimer"/.test(hero));
  check('两个入口卡仍在', (hero.match(/class="hero-card"/g) || []).length === 2);
  // v1.2 起 hero 从「左品牌 / 右入口」两栏改成一块居中门户卡
  check('CSS：hero 是居中窄卡', heroCss.indexOf('max-width: 820px') >= 0 && heroCss.indexOf('margin: 0 auto 20px') >= 0);
  check('CSS：hero 内容居中', heroCss.indexOf('text-align: center') >= 0);

  console.log('\n[4] 筛选条');
  app.state.view = 'papers';
  app.state.grade = '大一';
  app.state.subject = '全部';
  app.state.isAdmin = false; // 用普通用户视角检查卡片权利差异
  doc.getElementById('app').innerHTML = app.renderCollection('历年题', '历年题', '副标题');
  const bar = doc.querySelector('.filter-bar');
  check('筛选条存在', !!bar);
  check('有「年级」「科目」两个标签', (bar.textContent.match(/年级|科目/g) || []).length >= 2);
  const rows = bar.querySelectorAll('.filter-row');
  check('分成两行', rows.length === 2, rows.length);
  const gradeChips = rows[0].querySelectorAll('.chip');
  check('年级多了「全部」', gradeChips[0].textContent === '全部', gradeChips[0].textContent);
  check('年级共 5 个', gradeChips.length === 5, gradeChips.length);
  const subChips = rows[1].querySelectorAll('.chip');
  check('科目也有「全部」', subChips[0].textContent === '全部');
  check('科目数量 = 全部 + 该年级科目', subChips.length === 3, subChips.length);
  check('CSS：手机上横向滚动', /\.filter-chips\s*\{[^}]*flex-wrap:\s*nowrap/.test(css));
  check('CSS：chip 不收缩', /\.chip\s*\{[^}]*flex:\s*none/.test(css));

  console.log('\n[5] 资料卡片收敛');
  const card = doc.querySelector('.resource-card');
  const direct = Array.from(card.querySelectorAll('.card-actions > .btn, .card-actions > a.btn'));
  check('一级按钮不超过 3 个', direct.length <= 3, direct.length);
  check('在线预览保留在一级', !!card.querySelector('.card-actions > [data-action="preview"]'));
  check('答题入口保留在一级', !!card.querySelector('.card-actions > a[href*="quiz.html"]'));
  check('下载收进 ⋯ 菜单', !!card.querySelector('.card-menu [data-action="download"]'));
  check('⋯ 菜单默认收起', !card.querySelector('.card-menu').classList.contains('open'));
  const sub = card.querySelector('.resource-sub');
  check('上传者与大小日期同一行', !!sub && /我/.test(sub.textContent) && /1\.2 MB/.test(sub.textContent));
  check('日期缩成 MM-DD', /11-20/.test(sub.textContent) && !/2026-11-20/.test(sub.textContent));
  check('标题最多两行（clamp）', /\.resource-title\s*\{[^}]*-webkit-line-clamp:\s*2/.test(css));
  check('简介最多两行（clamp）', /\.resource-desc\s*\{[^}]*-webkit-line-clamp:\s*2/.test(css));
  check('简介不再有固定高度', !/\.resource-desc\s*\{[^}]*min-height/.test(css));
  const tags = card.querySelectorAll('.tag-row .tag');
  check('标签最多 3 个', tags.length === 3, tags.length);

  const otherCard = doc.querySelector('.resource-card[data-rid="2"]');
  check('别人的卡片没有 ⋯ 菜单', !otherCard.querySelector('.card-menu'));
  check('别人的卡片直接给下载按钮', !!otherCard.querySelector('.card-actions > [data-action="download"]'));
  check('无简介时不输出空段落', !otherCard.querySelector('.resource-desc'));

  console.log('\n[6] 管理后台');
  app.state.isAdmin = true;
  doc.getElementById('app').innerHTML = app.renderAdmin();
  check('顶部统计卡 4 张', doc.querySelectorAll('.stat-grid .stat').length === 4, doc.querySelectorAll('.stat-grid .stat').length);
  check('统计卡带第二行说明', !!doc.querySelector('.stat .sub'));
  check('资料总数卡有构成说明', /历年题 2/.test(doc.querySelector('.stat .sub').textContent));
  check('标签页带数量徽标', doc.querySelectorAll('.tab .tab-n').length >= 2, doc.querySelectorAll('.tab .tab-n').length);

  doc.getElementById('app').innerHTML = app.renderAdminFolders();
  check('文件夹页不再有 4 张统计卡', doc.querySelectorAll('.stat-grid').length === 0);
  check('改成一行汇总', !!doc.querySelector('.admin-sum'));
  check('汇总含空文件夹数', /空文件夹/.test(doc.querySelector('.admin-sum').textContent));
  const headCols = doc.querySelectorAll('table.data thead th');
  check('表格去掉「排序」列', Array.from(headCols).some(function (th) { return th.textContent === '排序'; }) === false);
  check('表格 5 列', headCols.length === 5, headCols.length);
  check('行内保留上移下移', !!doc.querySelector('tbody [data-action="up-folder"]') && !!doc.querySelector('tbody [data-action="down-folder"]'));
  check('置顶收进浮层', !!doc.querySelector('.pop-menu [data-action="pin-folder"]'));
  check('重命名收进浮层', !!doc.querySelector('.pop-menu [data-action="rename-folder"]'));
  check('删除收进浮层', !!doc.querySelector('.pop-menu [data-action="delete-folder"]'));
  check('一行只有 3 个按钮', doc.querySelectorAll('tbody tr:first-child .row-actions > button').length === 3, doc.querySelectorAll('tbody tr:first-child .row-actions > button').length);

  const popBtn = doc.querySelector('tbody [data-action="pop"]');
  popBtn.click();
  await sleep(10);
  const pop = doc.getElementById(popBtn.getAttribute('data-pop'));
  check('点 ⋯ 打开浮层', pop && pop.classList.contains('open'));
  check('浮层带定位坐标', !!pop.style.left && !!pop.style.top);

  console.log('\n[7] 友链后台表格');
  app.state.links = [{ id: 1, name: '图书馆', url: 'https://lib.pumc.edu.cn', note: '', sort_order: 10, owner_id: 'u1', owner_name: '我' }];
  doc.getElementById('app').innerHTML = app.renderAdminLinks();
  check('友链表去掉「排序」列', Array.from(doc.querySelectorAll('table.data thead th')).some(function (th) { return th.textContent === '排序'; }) === false);
  check('友链表 4 列', doc.querySelectorAll('table.data thead th').length === 4);
  check('置顶收进浮层', !!doc.querySelector('.pop-menu [data-action="link-top"]'));
  check('编辑收进浮层', !!doc.querySelector('.pop-menu [data-action="link-edit"]'));
  check('一行 3 个按钮', doc.querySelectorAll('tbody tr:first-child .row-actions > button').length === 3);
  check('友链统计变成一行汇总', !!doc.querySelector('.admin-sum'));

  console.log('\n[8] 页脚与文案');
  check('导航高亮能落到「更多」', /nav-more.*classList\.toggle\('active'/.test(appJs.replace(/\s+/g, ' ').replace(/\(/g, '(')) || /moreBtn\.classList\.toggle\('active'/.test(appJs));
  check('拖拽提示只有一行', (app.renderCollection('历年题', '历年题', 'x').match(/drag-tip[^<]*</g) || [''])[0].length < 120);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
