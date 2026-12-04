// 批量整理 / 文件夹排序置顶 / 拖拽归档 / 管理后台文件夹页 回归
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}
const sleep = (ms) => new Promise(function (r) { setTimeout(r, ms); });

// ---------- 可写的假数据库 ----------
const DB = { resources: [], folders: [], subjects: [], announcements: [], admins: [], profiles: [], site_visits: [] };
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

const EXPORTS = 'window.__app = { render, state, renderCollection, resourceCardHtml, folderCardHtml, visibleFolders, ' +
  'sortedChildren, folderById, canManage, setSelectMode, togglePick, pickedIds, batchBarHtml, openBatchMoveModal, ' +
  'submitBatchMove, batchToRoot, moveResourcesTo, reorderFolder, renderAdminFolders, cleanEmptyFolders, ' +
  'loadResources, loadFolders, closeModal, viewDocType, ADMIN_TABS };';
const script = appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, EXPORTS);
window.eval(script);

const app = window.__app;
check('模块暴露成功', !!app);
if (!app) process.exit(1);
const doc = window.document;

const FOLDERS = [
  { id: 10, name: '运动系统', parent_id: null, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '学长A', sort_order: 90, created_at: '2026-01-01' },
  { id: 11, name: '骨学', parent_id: 10, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '学长A', sort_order: 90, created_at: '2026-01-02' },
  { id: 12, name: '期末真题合集', parent_id: null, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '学长A', sort_order: 90, created_at: '2026-01-03' },
  { id: 13, name: '空文件夹', parent_id: null, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '学长A', sort_order: 90, created_at: '2026-01-04' },
  { id: 14, name: '别人的笔记夹', parent_id: null, doc_type: '学习笔记', grade: '大二', subject: '神经解剖学', owner_id: 'u2', owner_name: '学姐B', sort_order: 90, created_at: '2026-01-05' }
];
const RES = [
  { id: 1, title: '2023 解剖期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u1', owner_name: '学长A', file_name: 'a.pdf', file_size: 100, created_at: '2026-01-01' },
  { id: 2, title: '运动系统习题', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: 10, owner_id: 'u1', owner_name: '学长A', file_name: 'b.pdf', file_size: 100, created_at: '2026-01-02' },
  { id: 3, title: '2022 解剖期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u1', owner_name: '学长A', file_name: 'c.pdf', file_size: 100, created_at: '2026-01-03' },
  { id: 4, title: '别人上传的资料', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u2', owner_name: '学姐B', file_name: 'd.pdf', file_size: 100, created_at: '2026-01-04' }
];

DB.folders = JSON.parse(JSON.stringify(FOLDERS));
DB.resources = JSON.parse(JSON.stringify(RES));

app.state.session = { user: { id: 'u1', email: 'a@b.c' } };
app.state.isAdmin = false;
app.state.folders = DB.folders;
app.state.resources = DB.resources;
app.state.subjects = [{ id: 1, grade: '大一', name: '系统解剖学', sort_order: 1 }];
app.state.view = 'papers';
app.state.grade = '大一';
app.state.subject = '系统解剖学';
app.state.keyword = '';
app.state.folderId = null;
app.state.select = false;
app.state.picked = {};

console.log('\n[1] 拖拽所需的标记');
app.render();
const card = doc.querySelector('.resource-card');
check('资料卡带 data-rid', !!card && card.getAttribute('data-rid') === '1', card && card.getAttribute('data-rid'));
check('自己能管的资料可拖拽', card.getAttribute('draggable') === 'true');
check('拖拽带 data-drag-id', card.getAttribute('data-drag-id') === '1');
const otherCard = doc.querySelector('.resource-card[data-rid="4"]');
check('别人的资料不能拖拽', !!otherCard && otherCard.getAttribute('draggable') === null);
const fCard = doc.querySelector('.folder-card');
check('文件夹卡是放置目标', !!fCard && fCard.getAttribute('data-drop-folder') === '10', fCard && fCard.getAttribute('data-drop-folder'));
check('有拖拽提示文案', /拖动[^。]{0,20}到文件夹|到文件夹即可归档/.test(doc.body.textContent));

console.log('\n[2] 批量整理入口');
// v1.5：批量整理/新建文件夹已收紧为管理员专属，此处以管理员身份验证后恢复普通用户
app.state.isAdmin = true; app.render();
check('有「批量整理」按钮', !!doc.querySelector('[data-action="batch-toggle"]'));
app.state.isAdmin = false; app.render();
app.setSelectMode(true);
check('state.select 打开', app.state.select === true);
check('卡片出现勾选框', doc.querySelectorAll('.resource-card .pick-box input').length > 0, doc.querySelectorAll('.resource-card .pick-box input').length);
check('勾选框只给能管的资料（2 份）', doc.querySelectorAll('.resource-card .pick-box input').length === 2, doc.querySelectorAll('.resource-card .pick-box input').length);
check('出现底部批量操作栏', !!doc.querySelector('.batch-bar'));
check('批量栏默认禁用移动按钮', doc.querySelector('[data-action="batch-move"]').hasAttribute('disabled'));
check('可整理数量登记为 2（根目录里自己能管的）', (app.state.visibleIds || []).length === 2, (app.state.visibleIds || []).length);

console.log('\n[3] 勾选与全选');
app.togglePick('1');
check('勾选后 picked 记录 1', app.pickedIds().length === 1 && app.pickedIds()[0] === '1', app.pickedIds().join(','));
check('勾选的卡片有 picked 类', !!doc.querySelector('.resource-card[data-rid="1"].picked'));
check('批量栏计数更新', /已选 <b>1<\/b>/.test(doc.querySelector('.batch-count').innerHTML));
app.togglePick('1');
check('再点一次取消勾选', app.pickedIds().length === 0);
app.togglePick('4');
check('别人的资料无法勾选', app.pickedIds().length === 0);
doc.querySelector('[data-action="pick-all"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('全选本页 = 2 份', app.pickedIds().length === 2, app.pickedIds().length);
check('全选后按钮变「取消全选」', /取消全选/.test(doc.querySelector('[data-action="pick-all"]').textContent));
doc.querySelector('[data-action="pick-all"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('再点一次清空选择', app.pickedIds().length === 0);

console.log('\n[4] 点卡片空白处勾选');
app.setSelectMode(true);
const t1 = doc.querySelector('.resource-card[data-rid="3"] .resource-title');
t1.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('点标题即勾选', app.pickedIds().indexOf('3') >= 0, app.pickedIds().join(','));
const t2 = doc.querySelector('.resource-card[data-rid="3"] .resource-title');
t2.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('再点一次取消', app.pickedIds().indexOf('3') < 0);

(async function run() {
  console.log('\n[5] 批量移入文件夹');
  app.state.picked = { '1': true, '3': true };
  app.render();
  app.openBatchMoveModal();
  const modal = doc.querySelector('#modal-root .modal');
  check('打开批量移动弹窗', !!modal);
  const opts = modal ? Array.from(modal.querySelectorAll('select[name="folder_id"] option')).map(function (o) { return o.textContent; }) : [];
  check('目标下拉含根目录选项', opts.some(function (t) { return /根目录/.test(t); }), opts.join('|'));
  check('目标下拉列出兼容文件夹', opts.some(function (t) { return /运动系统/.test(t); }), opts.join('|'));
  check('不列出类型不匹配的文件夹', !opts.some(function (t) { return /别人的笔记夹/.test(t); }), opts.join('|'));
  check('弹窗列出待移动资料', /2023 解剖期末/.test(modal.textContent) && /2022 解剖期末/.test(modal.textContent));
  check('按钮文案带数量', /移动这 2 份/.test(modal.textContent));

  const form = modal.querySelector('form');
  form.querySelector('select[name="folder_id"]').value = '12';
  await app.submitBatchMove(form);
  check('两份资料都移到 12', DB.resources.filter(function (r) { return r.folder_id === 12; }).length === 2,
    JSON.stringify(DB.resources.map(function (r) { return r.id + ':' + r.folder_id; })));
  check('移动后清空选择', app.pickedIds().length === 0);
  check('弹窗已关闭', !doc.querySelector('#modal-root .modal'));

  console.log('\n[6] 批量移出到根目录');
  app.state.picked = { '1': true, '3': true };
  window.confirm = function () { return true; };
  await app.batchToRoot();
  check('两份资料回到根目录', DB.resources.filter(function (r) { return r.id === 1 || r.id === 3; }).every(function (r) { return !r.folder_id; }),
    JSON.stringify(DB.resources.map(function (r) { return r.id + ':' + r.folder_id; })));

  console.log('\n[7] 拖拽归档');
  app.state.folders = DB.folders;
  app.state.resources = DB.resources;
  app.state.select = false;
  app.state.picked = {};
  app.state.folderId = null;
  app.render();
  const dragSrc = doc.querySelector('.resource-card[data-rid="1"]');
  const dropDst = doc.querySelector('.folder-card[data-drop-folder="10"]');
  check('拖拽源和目标都在', !!dragSrc && !!dropDst);
  dragSrc.dispatchEvent(new window.Event('dragstart', { bubbles: true }));
  check('拖拽中卡片有 dragging 类', dragSrc.classList.contains('dragging'));
  check('body 标记 is-dragging', doc.body.classList.contains('is-dragging'));
  dropDst.dispatchEvent(new window.Event('dragover', { bubbles: true, cancelable: true }));
  check('悬停高亮 drop-hover', dropDst.classList.contains('drop-hover'));
  dropDst.dispatchEvent(new window.Event('drop', { bubbles: true, cancelable: true }));
  await sleep(60);
  check('放下后资料归入文件夹 10', DB.resources.find(function (r) { return r.id === 1; }).folder_id === 10,
    JSON.stringify(DB.resources.find(function (r) { return r.id === 1; })));
  check('拖拽状态清理', !doc.body.classList.contains('is-dragging') && !doc.querySelector('.drop-hover'));

  console.log('\n[8] 拖到面包屑移出文件夹');
  app.state.folderId = '10';
  app.render();
  const inner = doc.querySelector('.resource-card[data-rid="2"]');
  const rootCrumb = doc.querySelector('.crumb [data-drop-root]');
  check('文件夹内有资料卡与根节点', !!inner && !!rootCrumb);
  inner.dispatchEvent(new window.Event('dragstart', { bubbles: true }));
  rootCrumb.dispatchEvent(new window.Event('drop', { bubbles: true, cancelable: true }));
  await sleep(60);
  check('拖到根节点后 folder_id 置空', !DB.resources.find(function (r) { return r.id === 2; }).folder_id,
    JSON.stringify(DB.resources.find(function (r) { return r.id === 2; })));

  console.log('\n[9] 文件夹排序 / 置顶');
  app.state.folderId = null;
  app.state.resources = DB.resources;
  app.render();
  const before = app.sortedChildren('').map(function (f) { return f.name; });
  check('同层初始顺序按创建时间', before[0] === '运动系统', before.join('|'));
  await app.reorderFolder('12', 'top');
  const after = app.sortedChildren('').map(function (f) { return f.name; });
  check('置顶后排到第一', after[0] === '期末真题合集', after.join('|'));
  check('sort_order 被重排成 10/20/30/40', app.sortedChildren('').map(function (f) { return f.sort_order; }).join(',') === '10,20,30,40',
    app.sortedChildren('').map(function (f) { return f.sort_order; }).join(','));
  await app.reorderFolder('12', 'down');
  check('下移后到第二位', app.sortedChildren('')[1].name === '期末真题合集', app.sortedChildren('').map(function (f) { return f.name; }).join('|'));
  await app.reorderFolder('12', 'up');
  check('上移后回到第一位', app.sortedChildren('')[0].name === '期末真题合集');
  await app.reorderFolder('14', 'top');
  check('别人的文件夹不能排序（仍排在后面）', app.sortedChildren('')[0].name === '期末真题合集');

  console.log('\n[10] 管理后台 · 文件夹管理');
  check('ADMIN_TABS 含文件夹管理', app.ADMIN_TABS.some(function (t) { return t[0] === 'folders'; }));
  app.state.isAdmin = true;
  doc.getElementById('app').innerHTML = app.renderAdminFolders();
  check('表格列出所有文件夹', doc.querySelectorAll('table.data tbody tr').length === DB.folders.length, doc.querySelectorAll('table.data tbody tr').length);
  check('子文件夹有层级缩进', /padding-left:16px/.test(doc.querySelector('table.data tbody').innerHTML));
  check('每行有置顶/上移/下移/改名/删除', ['pin-folder', 'up-folder', 'down-folder', 'rename-folder', 'delete-folder'].every(function (a) {
    return !!doc.querySelector('[data-action="' + a + '"]');
  }));
  check('统计出空文件夹数量', /空文件夹/.test(doc.querySelector('.admin-sum').textContent));
  check('有清理空文件夹按钮', /清理空文件夹/.test(doc.body.textContent));

  console.log('\n[11] 清理空文件夹');
  const emptyBefore = DB.folders.length;
  const empties = DB.folders.filter(function (f) {
    return !DB.resources.some(function (r) { return String(r.folder_id) === String(f.id); }) &&
      !DB.folders.some(function (k) { return String(k.parent_id) === String(f.id); });
  }).length;
  check('确实存在空文件夹', empties > 0, empties);
  await app.cleanEmptyFolders();
  check('空文件夹被删除', DB.folders.length === emptyBefore - empties, DB.folders.length + '/' + emptyBefore);
  check('有资料的文件夹保留', DB.folders.some(function (f) { return f.id === 10; }));
  check('空文件夹提示消失前的清理日志', DB.folders.length > 0);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail) process.exit(1);
})();
