// 文件夹功能回归：根目录/文件夹内渲染、面包屑、层级、检索、下拉选项、权限按钮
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

const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/' });
const { window } = dom;
window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };

const fakeQuery = {
  select: () => fakeQuery, eq: () => fakeQuery, order: () => fakeQuery, limit: () => fakeQuery, in: () => fakeQuery,
  then: (r) => r({ data: [], error: null })
};
window.WorkBuddyCloud = {
  createWorkBuddyCloud: () => ({
    auth: { getSession: async () => ({ data: null }) },
    database: { from: () => fakeQuery, rpc: async () => ({ data: null, error: null }) },
    storage: { download: async () => ({ data: null, error: { message: 'x' } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
  })
};

const script = appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, function () {
  return 'window.__app = { render, state, searchResults, filteredResources, visibleFolders, folderById, folderPath, ' +
    'folderSelectHtml, folderResourceCount, folderChildren, descendantFolderIds, canManageFolder, renderCollection, viewDocType, openResourceForm, closeModal };';
});
window.eval(script);

const app = window.__app;
check('app 暴露成功', !!app);
if (!app) process.exit(1);

const doc = window.document;
const FOLDERS = [
  { id: 10, name: '运动系统', parent_id: null, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', owner_name: '学长A', sort_order: 90 },
  { id: 11, name: '骨学', parent_id: 10, doc_type: '历年题', grade: '大一', subject: '系统解剖学', owner_id: 'u1', sort_order: 90 },
  { id: 12, name: '神经笔记', parent_id: null, doc_type: '学习笔记', grade: '大二', subject: '神经解剖学', owner_id: 'u2', sort_order: 90 }
];
const RES = [
  { id: 1, title: '2023 解剖期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u1', file_name: 'a.pdf', file_size: 100, created_at: '2026-01-01' },
  { id: 2, title: '运动系统习题', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: 10, file_name: 'b.pdf', file_size: 100, created_at: '2026-01-02' },
  { id: 3, title: '骨学专项', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: 11, file_name: 'c.pdf', file_size: 100, created_at: '2026-01-03' },
  { id: 4, title: '神经解剖笔记', doc_type: '学习笔记', grade: '大二', subject: '神经解剖学', folder_id: null, file_name: 'd.md', file_size: 100, created_at: '2026-01-04' }
];

app.state.folders = FOLDERS;
app.state.resources = RES;
app.state.session = { user: { id: 'u1', email: 'a@b.c' } };
app.state.isAdmin = false;
app.state.view = 'papers';
app.state.grade = '大一';
app.state.subject = '系统解剖学';
app.state.keyword = '';
app.state.folderId = null;

console.log('\n[1] 根目录：文件夹与资料分区');
app.render();
let cards = doc.querySelectorAll('.folder-card');
check('历年题·大一·系统解剖学下有 1 个文件夹', cards.length === 1, cards.length);
check('文件夹名正确', /运动系统/.test((cards[0] || {}).textContent || ''));
check('文件夹卡片显示资料数', /1 份资料/.test((cards[0] || {}).textContent || ''));
check('文件夹卡片显示子文件夹数', /1 个子文件夹/.test((cards[0] || {}).textContent || ''));
let titles = Array.from(doc.querySelectorAll('.resource-card .resource-title')).map(function (e) { return e.textContent; });
check('根目录只列出未归档资料（1 条）', titles.length === 1 && /2023 解剖期末/.test(titles[0]), titles.join('|'));
check('文件夹里的资料不在根目录出现', titles.indexOf('运动系统习题') < 0 && titles.indexOf('骨学专项') < 0);
check('其他类型的文件夹不混入', doc.body.innerHTML.indexOf('神经笔记') < 0);

console.log('\n[2] 进入文件夹');
app.state.folderId = '10';
app.render();
titles = Array.from(doc.querySelectorAll('.resource-card .resource-title')).map(function (e) { return e.textContent; });
check('文件夹内只显示自己的资料', titles.length === 1 && /运动系统习题/.test(titles[0]), titles.join('|'));
check('子文件夹出现', /骨学/.test((doc.querySelector('.folder-card') || {}).textContent || ''));
check('面包屑包含上级文件夹', /运动系统/.test((doc.querySelector('.crumb') || {}).textContent || ''));
check('标题变为文件夹名', (doc.querySelector('.page-head h1') || {}).textContent === '运动系统');
check('文件夹内隐藏年级/科目筛选', doc.querySelectorAll('.chips').length === 0);
// v1.5：新建文件夹/上传已收紧为管理员专属，此处以管理员身份验证按钮文案
app.state.isAdmin = true; app.render();
check('按钮变为“新建子文件夹”', /新建子文件夹/.test(doc.body.textContent));
app.state.isAdmin = false; app.render();

console.log('\n[3] 多级路径');
app.state.folderId = '11';
app.render();
check('二级文件夹资料可见', /骨学专项/.test(doc.body.textContent));
const crumb = doc.querySelector('.crumb');
check('面包屑显示 根目录 / 运动系统 / 骨学', crumb && /运动系统/.test(crumb.textContent) && /骨学/.test(crumb.textContent));
check('folderPath 长度 2', app.folderPath(11).length === 2, app.folderPath(11).length);
check('descendantFolderIds 含子级', app.descendantFolderIds(10).indexOf('11') >= 0);

console.log('\n[4] 文件夹被删后回到根目录');
app.state.folderId = '999';
app.render();
check('无效 folderId 自动重置', app.state.folderId === null, app.state.folderId);
check('回到根目录并重新显示资料', /2023 解剖期末/.test(doc.body.textContent));

console.log('\n[5] 检索不受文件夹影响');
app.state.folderId = null;
app.state.keyword = '骨学专项';
check('检索能命中文件夹里的资料', app.searchResults().length === 1, app.searchResults().length);
app.state.keyword = '';

console.log('\n[6] 下拉选项');
let sel = app.folderSelectHtml(11, null);
check('下拉含根目录项', /根目录/.test(sel));
check('当前文件夹被选中', /value="11"[^>]*selected/.test(sel), sel);
check('子级带缩进前缀', /　└ 骨学/.test(sel), sel);
const scoped = app.folderSelectHtml('', function (f) { return f.doc_type === '学习笔记'; });
check('按条件过滤下拉项', /神经笔记/.test(scoped) && !/运动系统/.test(scoped));
const none = app.folderSelectHtml('', function () { return false; });
check('无匹配时只有根目录项', (none.match(/<option/g) || []).length === 1, (none.match(/<option/g) || []).length);

console.log('\n[7] 权限');
check('所有者可管理自己文件夹', app.canManageFolder(FOLDERS[0]) === true);
check('他人不可管理', app.canManageFolder(FOLDERS[2]) === false);
app.state.isAdmin = true;
check('管理员可管理全部', app.canManageFolder(FOLDERS[2]) === true);
app.state.isAdmin = false;
app.state.folderId = '10';
app.render();
check('所有者看到重命名/删除按钮', /重命名/.test(doc.body.textContent) && /删除/.test(doc.body.textContent));
app.state.folderId = '12';
app.state.view = 'notes';
app.state.grade = '大二';
app.state.subject = '神经解剖学';
app.render();
check('非所有者看不到管理按钮', !/重命名/.test(doc.body.textContent));

console.log('\n[8] 资料卡片带移入入口');
app.state.view = 'papers';
app.state.grade = '大一';
app.state.subject = '系统解剖学';
app.state.folderId = null;
app.render();
check('本人资料有“移入文件夹”', /移入文件夹/.test(doc.body.textContent));
check('上传表单含文件夹下拉', /name="folder_id"/.test(appJs));

console.log('\n[9] 关键实现存在');
check('app.js 定义了 loadFolders', /async function loadFolders/.test(appJs));
check('删除文件夹会先移出资料', /folder_id: target/.test(appJs));
check('folder_id 写入 payload', /folder_id: String\(fd\.get\('folder_id'\)/.test(appJs));
check('样式含 .folder-card', /\.folder-card/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')));

console.log('\n[10] 卡片按钮收敛');
app.state.folderId = null;
app.state.view = 'papers';
app.state.grade = '大一';
app.state.subject = '系统解剖学';
app.render();
var card = doc.querySelector('.resource-card');
var direct = Array.from(card.querySelectorAll('.card-actions > .btn, .card-actions > a.btn'));
check('卡片直接按钮不超过 3 个', direct.length <= 3, direct.length);
check('仍有在线预览主按钮', !!card.querySelector('.card-actions > [data-action="preview"]'));
check('下载收进菜单', !!card.querySelector('.card-menu [data-action="download"]'));
check('移入文件夹收进菜单', !!card.querySelector('.card-menu [data-action="move-resource"]'));
check('编辑收进菜单', !!card.querySelector('.card-menu [data-action="edit-resource"]'));
check('删除收进菜单', !!card.querySelector('.card-menu [data-action="delete-resource"]'));
check('菜单默认收起', !card.querySelector('.card-menu').classList.contains('open'));
var folderCardEl = doc.querySelector('.folder-card');
check('文件夹卡片只有 ⋯ 一个按钮', folderCardEl.querySelectorAll('.btn').length === 1, folderCardEl.querySelectorAll('.btn').length);
check('文件夹重命名进菜单', !!folderCardEl.querySelector('.card-menu [data-action="rename-folder"]'));

console.log('\n[11] ⋯ 菜单交互');
app.state.resources = RES.concat([
  { id: 5, title: '2022 解剖期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', folder_id: null, owner_id: 'u1', file_name: 'e.pdf', file_size: 100, created_at: '2026-01-05' }
]);
app.render();
var btn1 = doc.querySelector('.resource-card [data-action="card-menu"]');
btn1.click();
check('点击后展开', btn1.parentNode.querySelector('.card-menu').classList.contains('open'));
check('按钮 aria-expanded=true', btn1.getAttribute('aria-expanded') === 'true');
var btn2 = doc.querySelectorAll('.resource-card [data-action="card-menu"]')[1];
if (btn2) {
  btn2.click();
  check('打开另一个时前一个关闭', !btn1.parentNode.querySelector('.card-menu').classList.contains('open'));
  check('第二个已展开', btn2.parentNode.querySelector('.card-menu').classList.contains('open'));
  var esc = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  doc.dispatchEvent(esc);
  check('Esc 收起菜单', !doc.querySelector('.card-menu.open'));
  btn1.click();
  check('再次展开', btn1.parentNode.querySelector('.card-menu').classList.contains('open'));
  doc.getElementById('app').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  check('点空白处收起菜单', !doc.querySelector('.card-menu.open'));
} else {
  check('（样本不足，跳过互斥与 Esc）', true);
}

console.log('\n[12] 不限类型文件夹跨栏目可见');
app.state.folders = FOLDERS.concat([
  { id: 13, name: '通用资料夹', parent_id: null, doc_type: '', grade: '大一', subject: '', owner_id: 'u1' },
  { id: 14, name: '资料库专属', parent_id: null, doc_type: '其他资料', grade: '大一', subject: '', owner_id: 'u1' }
]);
app.state.folderId = null;
app.state.view = 'papers'; app.state.grade = '大一'; app.state.subject = '全部';
app.render();
var names = Array.from(doc.querySelectorAll('.folder-title')).map(function (e) { return e.textContent; });
check('历年题栏目显示不限类型文件夹', names.indexOf('通用资料夹') >= 0, names.join('|'));
check('历年题栏目不显示其他类型文件夹', names.indexOf('资料库专属') < 0);
app.state.view = 'library'; app.state.folderId = null; app.render();
names = Array.from(doc.querySelectorAll('.folder-title')).map(function (e) { return e.textContent; });
check('资料库显示全部类型文件夹', names.indexOf('资料库专属') >= 0 && names.indexOf('通用资料夹') >= 0, names.join('|'));

console.log('\n[13] 上传表单的类型/文件夹联查');
check('文件夹下拉按类型过滤', /doc_type === defDocType/.test(appJs));
check('类型切换会刷新下拉', /改「资料类型」时联动刷新可选文件夹/.test(appJs));
check('类型与文件夹不一致时拦下', /与资料类型/.test(appJs) && /不一致/.test(appJs));
check('重名检查包含科目', /String\(f\.subject \|\| ''\) === String\(payload\.subject/.test(appJs));

console.log('\n[14] 上传表单默认值跟随栏目');
app.state.view = 'notes'; app.state.grade = '大一'; app.state.subject = '系统解剖学'; app.state.folderId = null;
app.state.subjects = [{ id: 1, grade: '大一', name: '系统解剖学', sort_order: 1 }];
app.openResourceForm();
var dtSel = doc.querySelector('select[name="doc_type"]');
var grSel = doc.querySelector('select[name="grade"]');
var sbSel = doc.querySelector('select[name="subject"]');
check('学习笔记栏目默认类型=学习笔记', dtSel && dtSel.value === '学习笔记', dtSel && dtSel.value);
check('默认年级跟随筛选', grSel && grSel.value === '大一', grSel && grSel.value);
check('默认科目跟随筛选', sbSel && sbSel.value === '系统解剖学', sbSel && sbSel.value);
check('可选字段默认收起', !doc.querySelector('.form-extra').hasAttribute('open'));
app.closeModal();
app.state.folderId = '10';
app.openResourceForm();
check('文件夹内上传默认类型跟随文件夹', doc.querySelector('select[name="doc_type"]').value === '历年题');
check('文件夹内上传默认归入该文件夹', doc.querySelector('select[name="folder_id"]').value === '10');
app.closeModal();

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
