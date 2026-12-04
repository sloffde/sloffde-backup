// 回归测试：验证题解区编辑收集不会把按钮的空 value 写进选项
var fs = require('fs');
var path = require('path');
var newSrc = fs.readFileSync(path.join(__dirname, '../../quiz.js'), 'utf8');
var oldSrc = fs.readFileSync(path.join(__dirname, 'quiz.js'), 'utf8');

function extract(src, tag) {
  var a = src.indexOf('function collectReviewEdits()');
  var b = src.indexOf('function newQuestion()', a);
  if (a < 0 || b < 0) throw new Error('未找到 ' + tag + ' 的 collectReviewEdits');
  return src.slice(a, b);
}

function makeState() {
  return { questions: [
    { stem: '题干1', options: [{ letter: 'A', text: '顶骨' }, { letter: 'B', text: '蝶骨' }], answer: 'A', explain: '' },
    { stem: '题干2', options: [{ letter: 'A', text: '甲' }, { letter: 'B', text: '乙' }], answer: '', explain: '' }
  ] };
}

// 模拟真实 DOM：选项输入框 + 两个操作按钮（按钮 value 为 ''）
function makeEls() {
  return [
    { tagName: 'INPUT', dataset: { ri: '0', opt: '0' }, value: '顶骨' },
    { tagName: 'BUTTON', dataset: { ri: '0', opt: '0' }, value: '' }, // × 清空
    { tagName: 'INPUT', dataset: { ri: '0', opt: '1' }, value: '蝶骨' },
    { tagName: 'BUTTON', dataset: { ri: '0', opt: '1' }, value: '' }, // − 删除
    { tagName: 'TEXTAREA', dataset: { ri: '1', field: 'stem' }, value: '题干2（已修改）' },
    { tagName: 'INPUT', dataset: { ri: '1', opt: '0' }, value: '甲' },
    { tagName: 'BUTTON', dataset: { ri: '1', opt: '0' }, value: '' },
    { tagName: 'INPUT', dataset: { ri: '1', opt: '1' }, value: '乙' },
    { tagName: 'BUTTON', dataset: { ri: '1', opt: '1' }, value: '' },
    { tagName: 'INPUT', dataset: { ri: '1', field: 'answer' }, value: 'b' }
  ];
}

function run(fnSrc, label) {
  var state = makeState();
  var document = {
    querySelectorAll: function (sel) {
      var wantsInput = sel.indexOf('input[data-ri]') >= 0;
      var wantsTextarea = sel.indexOf('textarea[data-ri]') >= 0;
      return makeEls().filter(function (el) {
        if (!wantsInput && !wantsTextarea) return true; // 旧选择器按全部返回
        return (wantsInput && el.tagName === 'INPUT') || (wantsTextarea && el.tagName === 'TEXTAREA');
      });
    }
  };
  eval(fnSrc + '\ncollectReviewEdits();');
  return state;
}

var oldState = run(extract(oldSrc, '旧版本'), 'old');
var newState = run(extract(newSrc, '新版本'), 'new');

var pass = 0, total = 4;
function check(name, ok) { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (ok) pass++; }

check('旧逻辑确实会清空所有选项（复现 bug）',
  oldState.questions.every(function (q) { return q.options.every(function (o) { return o.text === ''; }); }));

check('新逻辑保留第 1 题全部选项',
  newState.questions[0].options[0].text === '顶骨' && newState.questions[0].options[1].text === '蝶骨');
check('新逻辑保留第 2 题全部选项',
  newState.questions[1].options[0].text === '甲' && newState.questions[1].options[1].text === '乙');
check('新逻辑仍正确收集题干与答案编辑',
  newState.questions[1].stem === '题干2（已修改）' && newState.questions[1].answer === 'B');

console.log('\n通过 ' + pass + '/' + total);
process.exit(pass === total ? 0 : 1);
