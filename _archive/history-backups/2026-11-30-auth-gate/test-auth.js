// 验证答题页权限：未登录可答题但 AI/编辑入口隐藏；AI 面板在重建页面后恢复
var fs = require('fs');
var path = require('path');
var src = fs.readFileSync(path.join(__dirname, '../../quiz.js'), 'utf8');

function between(startMark, endMark) {
  var a = src.indexOf(startMark);
  var b = src.indexOf(endMark, a);
  if (a < 0 || b < 0) throw new Error('未找到 ' + startMark);
  return src.slice(a, b);
}

var state, appRoot = { innerHTML: '' };
var loginOpened = 0;
function toolbarHtml(extra) { return 'TOOLBAR[' + extra + ']'; }
function esc(s) { return String(s == null ? '' : s); }
function $() { return null; }
function toast() {}
function openLogin() { loginOpened++; }
function showResult() {}

eval(between('function needLogin(msg)', 'function toast(msg, type)') +
     between('function aiPanelHtml(idx, hit, note)', 'function renderAIPanel(idx, hit, note)') +
     between('function renderQuiz()', 'function toggleOption(letter)') + '\n');

function baseState(session) {
  return {
    session: session,
    mode: 'quiz',
    index: 0,
    questions: [{ stem: '题干', options: [{ letter: 'A', text: '甲' }, { letter: 'B', text: '乙' }], answer: 'A', explain: '' }],
    selections: {}, submitted: {}, aiState: {},
    resource: {}, title: '测试题库', cloudReady: true
  };
}

var pass = 0, total = 5;
function check(name, ok) { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (ok) pass++; }

state = baseState(null);
var guestHtml = (renderQuiz(), appRoot.innerHTML);
check('未登录显示「登录后使用 AI」', guestHtml.indexOf('登录后使用 AI') >= 0);
check('未登录隐藏编辑题目入口', guestHtml.indexOf('data-qaction="edit-bank"') < 0);
check('未登录仍可答题（选项与提交按钮存在）', guestHtml.indexOf('data-qaction="opt"') >= 0 && guestHtml.indexOf('data-qaction="submit"') >= 0);

state = baseState({ user: { email: 'a@b.com' } });
var userHtml = (renderQuiz(), appRoot.innerHTML);
check('登录后显示 AI 与编辑入口', userHtml.indexOf('data-qaction="ai"') >= 0 && userHtml.indexOf('data-qaction="edit-bank"') >= 0);

state = baseState({ user: { email: 'a@b.com' } });
state.aiState[0] = { answer: 'B', explain: '解析内容', basis: '教材' };
var withPanel = (renderQuiz(), appRoot.innerHTML);
check('重建答题页后 AI 面板仍保留', withPanel.indexOf('采纳这个答案与解析') >= 0 && withPanel.indexOf('解析内容') >= 0);

console.log('\n通过 ' + pass + '/' + total);
process.exit(pass === total ? 0 : 1);
