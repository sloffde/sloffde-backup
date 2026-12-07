// 友情链接：URL 规整 / 顶栏面板 / 管理员快捷添加 / 后台列表 回归
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

(async function main() {

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}
const sleep = (ms) => new Promise(function (r) { setTimeout(r, ms); });

// ---------- 可写假数据库 ----------
const DB = { resources: [], folders: [], subjects: [], announcements: [], admins: [], profiles: [], site_visits: [], friend_links: [] };
function makeQuery(table) {
  const b = {
    _op: null, _payload: null, _eq: [],
    select() { return b; }, order() { return b; }, limit() { return b; }, in() { return b; }, is() { return b; },
    single() { return b; }, maybeSingle() { return b; },
    eq(k, v) { b._eq.push([k, v]); return b; },
    update(p) { b._op = 'update'; b._payload = p; return b; },
    insert(p) { b._op = 'insert'; b._payload = p; return b; },
    delete() { b._op = 'delete'; return b; },
    then(resolve) {
      const rows = DB[table] || (DB[table] = []);
      const idEq = b._eq.filter(function (e) { return e[0] === 'id'; }).pop();
      let out = [];
      if (b._op === 'update') {
        rows.forEach(function (row) {
          if (String(row.id) === String(idEq ? idEq[1] : '')) { Object.assign(row, b._payload); out.push(Object.assign({}, row)); }
        });
      } else if (b._op === 'delete') {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (String(rows[i].id) === String(idEq ? idEq[1] : '')) out.push(rows.splice(i, 1)[0]);
        }
      } else if (b._op === 'insert') {
        const row = Object.assign({ id: 100 + rows.length }, b._payload);
        rows.push(row); out.push(Object.assign({}, row));
      } else {
        out = JSON.parse(JSON.stringify(rows));
      }
      resolve({ data: out, error: null });
    }
  };
  return b;
}

const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/' });
const { window } = dom;
window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };
window.WorkBuddyCloud = {
  createWorkBuddyCloud: () => ({
    auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {}, signOut: async () => {} },
    database: { from: makeQuery, rpc: async () => ({ data: null, error: null }) },
    storage: { download: async () => ({ data: null, error: { message: 'x' } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
  })
};
let confirmed = true;
window.confirm = () => confirmed;

const EXPORTS = 'window.__app = { render, state, normalizeLinkUrl, linkHost, linkInitial, linkHue, linkList, ' +
  'linksPanelHtml, renderLinksPanel, closeLinks, openLinkForm, submitLinkForm, submitLinkQuickAdd, deleteLink, ' +
  'moveLink, renderAdminLinks, renderAdmin, loadLinks, ADMIN_TABS, findLink };';
window.eval(appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, EXPORTS));

const app = window.__app;
check('模块暴露成功', !!app);
if (!app) process.exit(1);
const doc = window.document;

const LINKS = [
  { id: 1, name: '学校图书馆', url: 'https://lib.pumc.edu.cn', note: '查文献、借阅', sort_order: 10, owner_id: 'u1', owner_name: '管理员A', created_at: '2026-01-01' },
  { id: 2, name: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/', note: '', sort_order: 20, owner_id: 'u1', owner_name: '管理员A', created_at: '2026-01-02' },
  { id: 3, name: '教务处', url: 'https://jwc.example.edu.cn/', note: '课表与考试安排', sort_order: 30, owner_id: 'u2', owner_name: '管理员B', created_at: '2026-01-03' }
];
DB.friend_links = JSON.parse(JSON.stringify(LINKS));

app.state.session = { user: { id: 'u1', email: 'a@b.c', name: '管理员A' } };
app.state.isAdmin = false;
app.state.links = JSON.parse(JSON.stringify(LINKS));
app.state.linksOpen = false;
app.state.view = 'home';
app.state.keyword = '';
app.state.folderId = null;

console.log('\n[1] 网址规整');
const n = app.normalizeLinkUrl;
check('裸域名补 https', n('lib.pumc.edu.cn') === 'https://lib.pumc.edu.cn', n('lib.pumc.edu.cn'));
check('完整网址保持不变', n('https://a.com/x?y=1') === 'https://a.com/x?y=1');
check('协议相对地址补 https', n('//a.com') === 'https://a.com');
check('大写 HTTPS 放行', n('HTTPS://a.com') === 'HTTPS://a.com');
check('javascript: 被拒', n('javascript:alert(1)') === '');
check('ftp: 被拒', n('ftp://a.com') === '');
check('data: 被拒', n('data:text/html,<b>x</b>') === '');
check('空值返回空串', n('   ') === '');
check('夹空格自动清掉', n('a.com /path') === 'https://a.com/path');
check('中文域名也能通过', n('学习.cn') === 'https://学习.cn');

console.log('\n[2] 域名与首字');
check('去掉 www', app.linkHost('https://www.lib.pumc.edu.cn/x') === 'lib.pumc.edu.cn', app.linkHost('https://www.lib.pumc.edu.cn/x'));
check('带端口保留', app.linkHost('http://127.0.0.1:8000/a') === '127.0.0.1:8000');
check('中文取首字', app.linkInitial('学校图书馆') === '学');
check('英文取首字母并大写', app.linkInitial('pubmed') === 'P');
check('空名称给图标', app.linkInitial('') === '🔗');
const h1 = app.linkHue('学校图书馆'), h2 = app.linkHue('PubMed');
check('色相在 0-359 之间', h1 >= 0 && h1 < 360 && h2 >= 0 && h2 < 360, h1 + ',' + h2);
check('同名的色相稳定', app.linkHue('学校图书馆') === h1);

console.log('\n[3] 非管理员：顶栏入口与面板');
app.render();
const navBtn = doc.getElementById('nav-links');
check('有友链时入口可见', navBtn && navBtn.style.display !== 'none');
check('未展开时面板为空', doc.getElementById('links-panel-root').innerHTML === '');
navBtn.click();
check('点击后展开面板', !!doc.getElementById('links-panel'));
check('入口标记 open', navBtn.classList.contains('open'));
check('aria-expanded=true', navBtn.getAttribute('aria-expanded') === 'true');
const cards = doc.querySelectorAll('.link-card');
check('列出了 3 条友链', cards.length === 3, cards.length);
const firstA = doc.querySelector('.link-main');
check('链接指向规整后的地址', firstA.getAttribute('href') === 'https://lib.pumc.edu.cn', firstA.getAttribute('href'));
check('新标签页打开', firstA.getAttribute('target') === '_blank');
check('带 noopener noreferrer', firstA.getAttribute('rel').indexOf('noopener') >= 0 && firstA.getAttribute('rel').indexOf('noreferrer') >= 0);
check('显示域名', /lib\.pumc\.edu\.cn/.test(doc.querySelector('.link-host').textContent));
check('显示说明文字', /查文献/.test(doc.querySelector('.link-note').textContent));
check('非管理员看不到编辑按钮', doc.querySelectorAll('.link-tools').length === 0);
check('非管理员看不到添加表单', !doc.querySelector('.link-add'));

console.log('\n[4] 收起方式');
navBtn.click();
check('再点一次收起', !doc.getElementById('links-panel'));
navBtn.click();
doc.getElementById('app').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('点页面空白处收起', !doc.getElementById('links-panel'));
navBtn.click();
doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('Esc 收起', !doc.getElementById('links-panel'));

console.log('\n[5] 管理员：卡片维护入口 + 快捷添加');
app.state.isAdmin = true;
app.state.linksOpen = true;
app.render();
check('管理员看到 3 组编辑按钮', doc.querySelectorAll('.link-tools').length === 3, doc.querySelectorAll('.link-tools').length);
check('有快捷添加表单', !!doc.querySelector('.link-add'));
check('表单三个输入框', doc.querySelectorAll('.link-add input').length === 3, doc.querySelectorAll('.link-add input').length);

const form = doc.querySelector('.link-add');
form.querySelector('[name="name"]').value = '学校教务处';
form.querySelector('[name="url"]').value = 'jwc2.example.edu.cn';
form.querySelector('[name="note"]').value = '成绩查询';
form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await sleep(40);
check('新增一条友链', DB.friend_links.length === 4, DB.friend_links.length);
const added = DB.friend_links[3];
check('网址自动补 https', added && added.url === 'https://jwc2.example.edu.cn', added && added.url);
check('排序值接在最后（40）', added && Number(added.sort_order) === 40, added && added.sort_order);
check('记录了添加者', added && added.owner_name === '管理员A', added && added.owner_name);
check('添加后面板仍打开', !!doc.getElementById('links-panel'));
check('新友链出现在面板里', /学校教务处/.test(doc.getElementById('links-panel').textContent));
check('添加后表单已清空', doc.querySelector('.link-add [name="name"]').value === '', doc.querySelector('.link-add [name="name"]').value);

console.log('\n[6] 名称留空时用域名兜底');
const form2 = doc.querySelector('.link-add');
form2.querySelector('[name="name"]').value = '';
form2.querySelector('[name="url"]').value = 'www.example.org/study';
form2.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await sleep(40);
const auto = DB.friend_links[DB.friend_links.length - 1];
check('用域名当名称（去掉 www）', auto && auto.name === 'example.org', auto && auto.name);

console.log('\n[7] 非法网址被拦下');
const before = DB.friend_links.length;
const form3 = doc.querySelector('.link-add');
form3.querySelector('[name="url"]').value = 'javascript:alert(1)';
form3.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await sleep(40);
check('没有写入数据库', DB.friend_links.length === before, DB.friend_links.length);
check('显示了错误提示', /网址/.test((doc.getElementById('link-add-err') || {}).textContent || ''), (doc.getElementById('link-add-err') || {}).textContent);

console.log('\n[8] 删除友链');
confirmed = false;
app.deleteLink(1);
await sleep(30);
check('取消时不会删', DB.friend_links.length === before);
confirmed = true;
await app.deleteLink(1);
check('确认后删除成功', !DB.friend_links.some(function (l) { return String(l.id) === '1'; }));
check('面板同步减少', doc.querySelectorAll('.link-card').length === DB.friend_links.length, doc.querySelectorAll('.link-card').length);

console.log('\n[9] 排序 / 置顶');
app.state.isAdmin = true;
const beforeOrder = app.linkList();
check('初始按排序值升序', Number(beforeOrder[0].sort_order) <= Number(beforeOrder[1].sort_order));
const third = beforeOrder[2];
await app.moveLink(third.id, 'top');
const afterTop = app.linkList();
check('置顶后排到第一位', String(afterTop[0].id) === String(third.id), afterTop.map(function (l) { return l.id; }).join('|'));
check('排序值重新编号为 10/20/30…', afterTop.map(function (l) { return Number(l.sort_order); }).join(',') === '10,20,30,40',
  afterTop.map(function (l) { return l.sort_order; }).join(','));
await app.moveLink(third.id, 'down');
check('下移一位生效', String(app.linkList()[1].id) === String(third.id), app.linkList().map(function (l) { return l.id; }).join('|'));
await app.moveLink(third.id, 'up');
check('上移可回到第一位', String(app.linkList()[0].id) === String(third.id));

console.log('\n[10] 管理后台「友情链接」页');
check('后台标签里有友情链接', app.ADMIN_TABS.some(function (t) { return t[0] === 'links' && t[1] === '友情链接'; }));
app.state.adminTab = 'links';
app.state.view = 'admin';
app.render();
const table = doc.querySelector('table.data');
check('渲染出表格', !!table);
check('表头含网址列', /网址/.test(table.textContent));
check('行数与友链数一致', doc.querySelectorAll('table.data tbody tr').length === DB.friend_links.length,
  doc.querySelectorAll('table.data tbody tr').length);
check('后台有置顶按钮', !!doc.querySelector('[data-action="link-top"]'));
check('后台有删除按钮', !!doc.querySelector('[data-action="link-delete"]'));
check('后台可跳前台预览', !!doc.querySelector('[data-action="open-links-panel"]'));

console.log('\n[11] 转义与空状态');
app.state.isAdmin = false;
app.state.linksOpen = true;
app.state.links = [{ id: 9, name: '<img src=x onerror=alert(1)>', url: 'https://a.com', note: '<b>x</b>', sort_order: 10 }];
app.render();
const panelHtml = doc.getElementById('links-panel').innerHTML;
check('名称被转义', panelHtml.indexOf('<img src=x') < 0);
check('说明被转义', panelHtml.indexOf('<b>x</b>') < 0);
app.state.links = [];
app.render();
check('没有友链时管理员入口仍可见', (function () { app.state.isAdmin = true; app.render(); return doc.getElementById('nav-links').style.display !== 'none'; })());
check('空状态给提示', /还没有友情链接/.test(doc.getElementById('links-panel').textContent));
app.state.isAdmin = false;
app.render();
check('普通访客无友链时入口隐藏', doc.getElementById('nav-links').style.display === 'none');

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
})();
