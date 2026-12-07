// 题目整理器 / 图片识题入口：DOM 冒烟测试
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

const exportCode = '  window.__q = { state: state, renderReview: renderReview, openToolkit: openToolkit, openImageOcr: openImageOcr, toolkitStats: toolkitStats, cleanQuestions: cleanQuestions, dedupeQuestions: dedupeQuestions, setMode: function (m) { state.mode = m; } };';
const script = quizJs.replace(/\n\s*init\(\);\s*\r?\n\}\)\(\);\s*$/, '\n' + exportCode + '\n})();');
window.eval(script);
const q = window.__q;

check('模块暴露成功', !!q);

q.state.session = { user: { id: 'u1', email: 'a@b.c' } };
q.state.resource = { id: 'r1', title: '测试题库', file_name: 'a.docx', grade: '大一', subject: '系统解剖学' };
q.state.questions = [
  { type: 'single', stem: '1. 下列属于面颅骨的是', options: [{ letter: 'A', text: 'A. 额骨 √' }, { letter: 'B', text: '顶骨' }], answer: 'c', explain: '', refAnswer: '' },
  { type: 'single', stem: '下列属于面颅骨的是', options: [{ letter: 'A', text: '额骨' }, { letter: 'B', text: '顶骨' }], answer: 'C', explain: '额骨属于脑颅骨', refAnswer: '' },
  { type: 'short', stem: '简述肝门静脉的组成 答：肠系膜上静脉与脾静脉汇合', options: [], answer: '', explain: '', refAnswer: '' }
];

console.log('[1] 核对页入口');
q.renderReview();
const reviewHtml = doc.getElementById('quiz-app').innerHTML;
check('核对页有「题目整理」按钮', /data-qaction="toolkit"/.test(reviewHtml));
check('核对页有「图片识题」按钮', /data-qaction="ocr-image"/.test(reviewHtml));
check('按钮文案含「题目整理」', /题目整理/.test(reviewHtml));

console.log('\n[2] 整理器弹窗');
q.setMode('review');
q.openToolkit();
const modal = doc.querySelector('#modal-root .modal');
check('打开整理器', !!modal);
check('有统计卡片', doc.querySelectorAll('.tk-stat').length === 4, doc.querySelectorAll('.tk-stat').length);
check('统计显示总题数 3', /3/.test(doc.querySelector('.tk-stat b').textContent));
check('五项操作齐全', ['tk-clean', 'tk-dedup', 'tk-split', 'tk-fill-opt', 'tk-fill-ans'].every(function (a) {
  return !!doc.querySelector('[data-qaction="' + a + '"]');
}));
check('有完成按钮', !!doc.querySelector('[data-qaction="tk-done"]'));
check('清理前不计重复（题号残留导致指纹不同）', doc.querySelectorAll('.tk-stat b')[3].textContent === '0', doc.querySelectorAll('.tk-stat b')[3].textContent);

console.log('\n[3] 本地整理操作');
doc.querySelector('[data-qaction="tk-clean"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('清理后题干去掉题号', q.state.questions[0].stem.indexOf('1.') !== 0, q.state.questions[0].stem);
check('清理后答案变大写', q.state.questions[0].answer === 'C', q.state.questions[0].answer);
check('清理后选项去勾', q.state.questions[0].options[0].text === '额骨', q.state.questions[0].options[0].text);
check('日志记录了清理结果', /清理完成/.test(doc.getElementById('tk-log').textContent), doc.getElementById('tk-log').textContent);
check('清理后统计出 1 道重复题', doc.querySelectorAll('.tk-stat b')[3].textContent === '1', doc.querySelectorAll('.tk-stat b')[3].textContent);

doc.querySelector('[data-qaction="tk-dedup"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('去重后剩 2 题', q.state.questions.length === 2, q.state.questions.length);
check('日志记录了合并结果', /合并完成/.test(doc.getElementById('tk-log').textContent));

doc.querySelector('[data-qaction="tk-split"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('拆分后题干无「答：」', !/答：/.test(q.state.questions[1].stem), q.state.questions[1].stem);
check('拆分后参考答案有内容', /肠系膜上静脉/.test(q.state.questions[1].refAnswer), q.state.questions[1].refAnswer);

console.log('\n[4] 图片识题弹窗');
q.openImageOcr();
const ocrModal = doc.querySelector('#modal-root .modal');
check('打开图片识题', !!ocrModal);
check('有文件选择框', !!doc.getElementById('ocr-file'));
check('接受图片类型', /image\/\*/.test(doc.getElementById('ocr-file').getAttribute('accept')));
check('有识别按钮', !!doc.querySelector('[data-qaction="ocr-run"]'));
check('说明提到拍照/截图', /拍照|截图|扫描/.test(ocrModal.textContent));

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
