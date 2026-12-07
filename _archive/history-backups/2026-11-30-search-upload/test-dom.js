// DOM 冒烟：顶部全站检索 + 分组渲染 + 上传大小限制提示
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

const RES = [
  { id: 1, title: '2023 系统解剖学期末', doc_type: '历年题', grade: '大一', subject: '系统解剖学', tags: '骨学', owner_name: '学长A', file_name: 'a.pdf', file_size: 1024, status: 'published', created_at: new Date().toISOString() },
  { id: 2, title: '生理学笔记（血液循环）', doc_type: '学习笔记', grade: '大二', subject: '生理学', tags: '循环', owner_name: '学姐B', file_name: 'b.md', file_size: 2048, status: 'published', created_at: new Date().toISOString() },
  { id: 3, title: '系统解剖学图谱', doc_type: '其他资料', grade: '大一', subject: '系统解剖学', tags: '图谱', owner_name: 'C', file_name: 'c.pdf', file_size: 4096, status: 'published', created_at: new Date().toISOString() }
];

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}

const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/' });
const { window } = dom;
window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };

const fakeQuery = {
  select: () => fakeQuery, eq: () => fakeQuery, order: () => fakeQuery, limit: () => fakeQuery,
  then: (r) => r({ data: [], error: null })
};
window.WorkBuddyCloud = {
  createWorkBuddyCloud: () => ({
    auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {} },
    database: { from: () => fakeQuery, rpc: async () => ({ data: null, error: null }) },
    storage: { download: async () => ({ data: null, error: { message: 'x' } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
  })
};

// 不跑 init 的网络逻辑，只加载函数定义
const script = appJs.replace(/\(async function init\(\)[\s\S]*?\}\)\(\);/, 'window.__app = { render, state, searchResults, MAX_UPLOAD_MB };');
window.eval(script);

const app = window.__app;
check('app 暴露成功', !!app, 'app 未定义');
if (app) {
  app.state.resources = RES;
  app.state.view = 'home';

  console.log('\n[1] 检索框在顶部');
  const box = window.document.getElementById('global-search');
  check('存在顶部检索框', !!box);
  const header = window.document.querySelector('.topbar');
  check('检索框位于 header 内', header && header.contains(box));

  console.log('\n[2] 全站检索不分年级');
  app.state.grade = '大一'; app.state.subject = '系统解剖学';
  app.state.keyword = '生理';
  let list = app.searchResults();
  check('跨年级命中「大二 生理学」', list.length === 1 && list[0].id === 2, JSON.stringify(list.map(r => r.id)));

  app.state.keyword = '系统解剖学';
  list = app.searchResults();
  check('命中 2 条（历年题+其他资料）', list.length === 2, list.length);

  app.state.keyword = '';
  check('空词不出结果', app.searchResults().length === 0);

  console.log('\n[3] 结果按 年级·科目 分组');
  app.state.keyword = '系统解剖学';
  app.render();
  const groups = window.document.querySelectorAll('.search-group');
  check('渲染出 1 个分组（大一·系统解剖学）', groups.length === 1, groups.length);
  const head = window.document.querySelector('.search-group-head');
  check('分组标题显示年级', head && /大一/.test(head.textContent), head && head.textContent);
  check('分组标题显示科目', head && /系统解剖学/.test(head.textContent));
  check('页头显示命中总数', /2/.test(window.document.querySelector('.page-head').textContent));

  app.state.keyword = '生理';
  app.render();
  const g2 = window.document.querySelectorAll('.search-group');
  check('搜索「生理」渲染 1 组', g2.length === 1, g2.length);
  check('该组标注大二·生理学', /大二/.test(window.document.querySelector('.search-group-head').textContent) && /生理学/.test(window.document.querySelector('.search-group-head').textContent));

  console.log('\n[4] 清除检索恢复原页面');
  app.state.keyword = '';
  app.state.view = 'home';
  app.render();
  check('恢复首页', /hero/.test(window.document.getElementById('app').innerHTML));

  console.log('\n[5] 上传大小上限');
  check('上限值为 50MB', app.MAX_UPLOAD_MB === 50, app.MAX_UPLOAD_MB);
  check('app.js 含超限校验', /超过单个文件上限/.test(appJs));
  check('表单提示显示上限', /单个文件最大/.test(appJs));
}

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
