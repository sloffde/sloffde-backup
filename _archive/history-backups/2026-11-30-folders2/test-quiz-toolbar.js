// 答题页工具栏收敛：可见控件 3 个 + 更多操作下拉菜单
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'quiz.html'), 'utf8');
const quizJs = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}

const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/quiz.html?id=r1' });
const { window } = dom;
const doc = window.document;
window.APP_PUBLIC_CONFIG = { endpoint: 'https://x.test', oauthRelayBaseUrl: 'https://y.test', publishableKey: 'wbpk_test' };

const fakeQuery = { select: () => fakeQuery, eq: () => fakeQuery, order: () => fakeQuery, limit: () => fakeQuery, then: (r) => r({ data: [], error: null }) };
window.WorkBuddyCloud = {
  createWorkBuddyCloud: () => ({
    auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {}, signOut: async () => {} },
    database: { from: () => fakeQuery, rpc: async () => ({ data: null, error: null }) },
    storage: { download: async () => ({ data: null, error: { message: 'x' } }) },
    llm: { models: { list: async () => [] }, chat: { completions: { create: () => {} } } }
  })
};

const exportCode = '  window.__q = { state: state, renderReview: renderReview, toolbarHtml: toolbarHtml };';
const script = quizJs.replace(/\n\s*init\(\);\s*\r?\n\}\)\(\);\s*$/, '\n' + exportCode + '\n})();');
window.eval(script);
const q = window.__q;
check('模块暴露成功', !!q);
if (!q) process.exit(1);

q.state.session = { user: { id: 'u1', email: 'a@b.c' } };
q.state.resource = { id: 'r1', title: '2025-2026秋 医学细胞生物学回忆卷', grade: '大一', subject: '医学细胞生物学' };
q.state.cloudReady = true;
q.state.questions = [
  { type: 'single', stem: '能与特定寡糖基结合的细胞黏附分子是', options: [{ letter: 'A', text: 'IgSF' }, { letter: 'B', text: 'selectin' }], answer: 'B', explain: '', refAnswer: '' },
  { type: 'short', stem: '简述细胞凋亡与坏死的区别', options: [], answer: '', explain: '', refAnswer: '凋亡是程序性的' }
];

console.log('[1] 工具栏只留 3 个可见控件');
q.renderReview();
const acts = doc.querySelector('.qz-toolbar .acts');
check('工具栏存在', !!acts);
const direct = Array.from(acts.children).filter(function (el) {
  return el.tagName === 'BUTTON' || el.tagName === 'A';
});
check('顶层按钮 2 个（开始答题 / 已保存）', direct.length === 2, direct.map(function (b) { return b.textContent; }).join('|'));
check('第三个是「更多操作」包裹层', acts.children.length === 3 && acts.children[2].className === 'qz-more');
check('开始答题为主按钮', /开始答题/.test(direct[0].textContent) && /\bbtn-primary\b/.test(direct[0].className));
check('保存按钮文案随状态变化（已保存）', /已保存到云端/.test(direct[1].textContent), direct[1].textContent);

console.log('\n[2] 低频操作收进菜单');
const menu = acts.querySelector('.qz-more-menu');
check('存在下拉菜单', !!menu);
check('菜单默认收起', !menu.classList.contains('open'));
const items = Array.from(menu.querySelectorAll('button')).map(function (b) { return b.dataset.qaction; });
check('菜单含 5 个操作', items.length === 5, items.join(','));
['toolkit', 'ai-fill', 'ocr-image', 'export-docx', 'add-end'].forEach(function (a) {
  check('菜单含 ' + a, items.indexOf(a) >= 0);
});
check('菜单有分隔线', !!menu.querySelector('.qz-more-sep'));
check('「题目整理」在菜单里', /题目整理/.test(menu.textContent));
check('页面正文不再有裸露的工具按钮', !doc.querySelector('.qz-toolbar .acts > [data-qaction="toolkit"]'));

console.log('\n[3] 展开 / 收起');
const toggle = acts.querySelector('[data-qaction="qz-menu"]');
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('点开后展开', menu.classList.contains('open'));
check('aria-expanded=true', toggle.getAttribute('aria-expanded') === 'true');
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('再点收起', !menu.classList.contains('open'));
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
doc.getElementById('quiz-app').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('点空白处收起', !doc.querySelector('.qz-more-menu.open'));
toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('Esc 收起', !doc.querySelector('.qz-more-menu.open'));

console.log('\n[4] 保存后文案切换');
q.state.cloudReady = false;
q.renderReview();
check('未保存时显示「保存到云端」', /保存到云端/.test(doc.querySelectorAll('.qz-toolbar .acts > .btn')[1].textContent),
  doc.querySelectorAll('.qz-toolbar .acts > .btn')[1].textContent);

console.log('\n[5] 提示文案指向新入口');
const body = doc.getElementById('quiz-app').textContent;
check('提示里提到「更多操作」', /更多操作/.test(body));

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
if (fail) process.exit(1);
