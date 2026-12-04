// 答题选项配色回归：确保 CSS 变量都有定义（历史上 --ok/--bad 未定义导致「不变色」），
// 且答完后正确/错误/漏选三种状态都有样式与逻辑
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const quizCss = fs.readFileSync(path.join(ROOT, 'quiz.css'), 'utf8');
const baseCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const quizJs = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}

console.log('\n[1] 所有用到的 CSS 变量都已定义');
const used = new Set((quizCss.match(/var\(--[a-z0-9-]+/g) || []).map(function (m) { return m.slice(4); }));
const defined = new Set();
[quizCss, baseCss].forEach(function (css) {
  (css.match(/--[a-z0-9-]+\s*:/g) || []).forEach(function (m) { defined.add(m.replace(/\s*:$/, '')); });
});
const missing = Array.from(used).filter(function (v) { return !defined.has(v); });
check('无未定义变量', missing.length === 0, missing.join(', '));
['ok', 'bad', 'ok-soft', 'bad-soft', 'brand', 'brand-soft', 'ink'].forEach(function (v) {
  check('已定义 --' + v, defined.has('--' + v));
});

console.log('\n[2] 三种状态的样式');
check('正确选项绿色边框/底色', /\.qz-opt\.correct\s*\{[^}]*var\(--ok\)/.test(quizCss));
check('错误选项红色边框/底色', /\.qz-opt\.wrong\s*\{[^}]*var\(--bad\)/.test(quizCss));
check('正确选项打 ✓', /\.qz-opt\.correct::after\s*\{[^}]*content:\s*"✓"/.test(quizCss));
check('错误选项打 ✗', /\.qz-opt\.wrong::after\s*\{[^}]*content:\s*"✗"/.test(quizCss));
check('漏选有独立标注', /\.qz-opt\.correct\.missed::after\s*\{[^}]*漏选/.test(quizCss));

console.log('\n[3] JS 状态拼接');
check('答对 -> correct', /if \(done && isRight\) cls \+= ' correct'/.test(quizJs));
check('答错 -> wrong', /if \(done && picked && !isRight\) cls \+= ' wrong'/.test(quizJs));
check('未选到的正确答案 -> missed', /picked \? '' : ' missed'/.test(quizJs));
check('未提交不显示对错', !/cls \+= ' correct';/.test(quizJs));

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
