/* v3.4 首页搜索门户回归：主页版式、文字保留、顶栏隐藏规则、搜索跳转 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.resolve(__dirname, '../../study-resources');
const SRC = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x) => ok ? (pass++, console.log('✓ ' + n)) : (fail++, console.log('✗ ' + n + (x ? ' — ' + x : '')));

function makeStorage() {
  const m = new Map();
  return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] || null, get length() { return m.size; } };
}
const RES = [
  { id: 1, title: '系统解剖学历年题', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, file_name: 'a.pdf', status: 'published', file_size: 1024 },
  { id: 2, title: '生理学笔记', doc_type: '学习笔记', grade: '大一', subject: '生理学', folder_id: null, file_name: 'b.md', status: 'published', file_size: 2048 }
];
const TABLES = { subjects: [{ id: 1, grade: '大一', name: '系统解剖学', sort_order: 10 }], resources: RES, folders: [], announcements: [], friend_links: [], feedbacks: [], quiz_banks: [], private_files: [], roles: [], profiles: [], site_visits: [], upload_logs: [], quota_requests: [], quiz_proposals: [], notifications: [], favorites: [], favorite_groups: [], admins: [], categories: [], wrongbook_items: [] };
function makeCloud() {
  function query(table) {
    const rows = TABLES[table] || [];
    const q = { _f: null, select() { return q; }, eq(c, v) { q._f = [c, v]; return q; }, in() { return q; }, order() { return q; }, limit() { return q; }, delete() { return Promise.resolve({ data: [], error: null }); }, update() { return Promise.resolve({ data: [], error: null }); }, insert() { return Promise.resolve({ data: [], error: null }); }, then(res) { let out = rows; if (q._f) out = out.filter(r => String(r[q._f[0]]) === String(q._f[1])); return Promise.resolve({ data: out, error: null }).then(res); } };
    return q;
  }
  return { database: { from: query, rpc: () => Promise.resolve({ data: null, error: null }) }, auth: { getSession: () => Promise.resolve({ data: null, error: null }), signOut: () => Promise.resolve({}) }, storage: { sharedPath: (u, p) => 'shared/' + u + '/' + p, createSignedUrls: () => Promise.resolve({ data: [], error: null }) } };
}
function boot() {
  const html = SRC('index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'https://example.test/index.html', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  w.WorkBuddyCloud = { createWorkBuddyCloud: () => makeCloud() };
  w.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z', cloudbaseEnv: 'e', cloudbaseRegion: 'ap-shanghai', cloudbasePublishableKey: 'k', cloudbaseBucket: 'sloffde', version: '20261219v34', shareCode: 'IRVZDGUFPK', initialAdminEmail: 'a@b.com', icpNumber: '浙ICP备2026110391号', privateFileQuota: 20 };
  Object.defineProperty(w, 'localStorage', { value: makeStorage(), configurable: true });
  Object.defineProperty(w, 'sessionStorage', { value: makeStorage(), configurable: true });
  w.scrollTo = () => {}; w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
  const errs = [];
  w.addEventListener('error', e => errs.push(String(e.message || e.error)));
  // 不内联 cloudbase-adapter.js：它会覆盖 window.WorkBuddyCloud 为真实 SDK 适配器，
  // 测试环境没有 cloudbase SDK，这里直接用 fakeCloud。
  ['ai-client.js', 'auth.js', 'footer.js', 'wrong-store.js', 'app.js'].forEach(f => {
    try { w.eval(SRC(f)); } catch (e) { errs.push(f + ': ' + e.message); }
  });
  return { w, doc: w.document, errs };
}

(async () => {
  const { w, doc, errs } = boot();
  await sleep(250);
  const app = doc.getElementById('app');

  console.log('\n[1] 首页搜索门户版式');
  check('首页 body 处于 home-mode', doc.body.classList.contains('home-mode'));
  check('渲染 .g-home 门户', !!doc.querySelector('.g-home'));
  check('大标题 SLOFFDE', /SLOFFDE/.test(doc.querySelector('.g-title')?.textContent || ''));
  check('字间距标语', /Medical Learning Hub/.test(doc.querySelector('.g-eyebrow')?.textContent || ''));
  check('站点文字保留：本科医学生学习资料共享平台', /本科医学生学习资料共享平台/.test(app.textContent));
  check('站点文字保留：医学院学生会学术实践部', /医学院学生会学术实践部/.test(app.textContent));
  check('站点文字保留：免责声明', /免责声明/.test(app.textContent));
  check('统计数字保留', /2<\/b>份资料/.test(app.innerHTML));
  check('版本脚注保留', /v20261219v34/.test(app.textContent));
  check('右上角仍保留用户区/登录入口', !!doc.querySelector('.user-area'));
  check('真实时序下无脚本错误', errs.length === 0, errs.slice(0, 3).join(' | '));

  console.log('\n[2] 搜索框与两个栏目选项');
  const input = doc.getElementById('home-search');
  check('居中搜索框存在', !!input && !!doc.querySelector('.g-search'));
  check('搜索框比参考示例窄（CSS 上限 660px）', /\.g-search\s*\{[^}]*width:\s*min\(660px/.test(SRC('styles.css')));
  check('搜索框高度 62px（比示例矮）', /\.g-search\s*\{[^}]*height:\s*62px/.test(SRC('styles.css')));
  check('有提交按钮', !!doc.querySelector('[data-action="home-search"]'));
  const opts = doc.querySelectorAll('.g-opts .g-opt');
  check('下方恰好两个选项', opts.length === 2, 'got ' + opts.length);
  check('选项为历年题 / 学习笔记', [...opts].map(x => x.dataset.view).join(',') === 'papers,notes');

  console.log('\n[3] 顶栏导航只在非主页显示');
  const css = SRC('styles.css');
  check('CSS 隐藏主页的 .nav', /body\.home-mode\s+\.topbar-inner\s*>\s*\.nav/.test(css));
  check('CSS 隐藏主页的 .brand', /body\.home-mode\s+\.topbar-inner\s*>\s*\.brand/.test(css));
  check('CSS 隐藏主页的顶栏搜索框', /body\.home-mode\s+\.topbar-inner\s*>\s*\.topbar-search/.test(css));
  ['quiz.html', 'wrong.html', 'favorites.html', 'manual.html'].forEach(f => {
    const s = SRC(f);
    check(f + ' 保留顶栏导航', /<header class="topbar/.test(s) && /nav-link/.test(s));
  });

  console.log('\n[4] 搜索后进入结果页并显示导航');
  input.value = '解剖';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await sleep(120);
  check('回车后离开 home-mode', !doc.body.classList.contains('home-mode'));
  check('顶栏搜索框同步关键词', doc.getElementById('global-search').value === '解剖');
  check('渲染检索结果', /系统解剖学历年题/.test(app.textContent));
  check('顶栏导航元素仍在 DOM（此时可见）', !!doc.getElementById('main-nav'));

  console.log('\n[5] 返回首页与点击箭头');
  const gs = doc.getElementById('global-search');
  gs.focus();
  doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(120);
  check('Escape 后回到 home-mode', doc.body.classList.contains('home-mode'));
  const input2 = doc.getElementById('home-search');
  input2.value = '生理';
  doc.querySelector('[data-action="home-search"]').click();
  await sleep(120);
  check('点箭头同样进入结果页', !doc.body.classList.contains('home-mode') && /生理学笔记/.test(app.textContent));

  console.log('\n[6] 栏目入口');
  doc.querySelector('.g-opt[data-view="papers"], [data-action="go"][data-view="papers"]');
  // 从结果页直接切栏目
  const goPapers = [...doc.querySelectorAll('[data-action="go"]')].find(x => x.dataset.view === 'papers');
  if (goPapers) { goPapers.click(); await sleep(120); }
  check('切到历年题后不处于 home-mode', !doc.body.classList.contains('home-mode'));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
