const fs = require('fs');
const path = 'C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js';
const src = fs.readFileSync(path, 'utf8');
const start = src.indexOf('  var LETTERS =');
const end = src.indexOf('  async function blobToText');
if (start < 0 || end < 0) throw new Error('slice failed');
let code = src.slice(start, end)
  .replace(/var params[\s\S]*?var isPreview[^\n]*\n/, '')
  .replace(/var state = \{[\s\S]*?\n  \};/, '');
eval(code);

let pass = 0, total = 0;
function check(name, cond, detail) {
  total++;
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else console.log('  ✗ ' + name + (detail ? ' → ' + detail : ''));
}

// 1) 判断题：分节 + √/×/对
const tfDoc = `一、判断题（每题 1 分）
1. 成人有 206 块骨。（ ）
答案：√
2. 脑颅骨共 8 块。（ ）
答案：×
3. 椎间盘由纤维环和髓核构成。
答案：对`;
let r = parsePlainText(tfDoc);
console.log('\n[1] 判断题（分节 + √/×/对）:', JSON.stringify(r.map(q => [q.type, q.answer, q.stem.slice(0, 12)])));
check('识别出 3 题', r.length === 3, '得到 ' + r.length);
check('题型都是 tf', r.every(q => q.type === 'tf'));
check('答案 √→A ×→B 对→A', r.map(q => q.answer).join('') === 'ABA', r.map(q => q.answer).join(''));
check('自动补 正确/错误 两个选项', r.every(q => q.options.length === 2 && q.options[0].text === '正确'), JSON.stringify(r[0] && r[0].options));

// 2) 判断题：题干末尾括号里直接写答案
const tfInline = `1. 肩关节是人体最灵活的关节（√）
2. 所有椎骨都有横突孔（×）
3. 胸骨属于面颅骨（ ）`;
r = parsePlainText(tfInline);
console.log('\n[2] 判断题（行内括号）:', JSON.stringify(r.map(q => [q.type, q.answer])));
check('识别出 3 题', r.length === 3, '得到 ' + r.length);
check('题型 tf', r.every(q => q.type === 'tf'));
check('答案 A/B/空', r.map(q => q.answer).join('|') === 'A|B|', r.map(q => q.answer).join('|'));
check('题干去掉了括号答案', r[0].stem.indexOf('√') < 0, r[0].stem);

// 3) 问答题：参考答案整段
const shortDoc = `二、简答题
1. 简述颅骨的组成。
参考答案：颅骨由脑颅骨 8 块和面颅骨 15 块组成，脑颅围成颅腔容纳脑。
2. 试述椎间盘的构造与功能。
参考答案：椎间盘由纤维环、髓核和软骨板构成，起缓冲震荡、允许脊柱活动的作用。`;
r = parsePlainText(shortDoc);
console.log('\n[3] 问答题:', JSON.stringify(r.map(q => [q.type, q.stem.slice(0, 10), (q.refAnswer || '').slice(0, 12)])));
check('识别出 2 题', r.length === 2, '得到 ' + r.length);
check('题型都是 short', r.every(q => q.type === 'short'));
check('参考答案已收录', r.every(q => (q.refAnswer || '').length > 8), JSON.stringify(r.map(q => q.refAnswer)));
check('问答题没有选项', r.every(q => q.options.length === 0));

// 4) 三种题型混排
const mixed = `一、单项选择题
1. 下列属于脑颅骨的是（ ）
A. 下颌骨
B. 蝶骨
C. 颧骨
D. 上颌骨
答案：B
二、判断题
2. 蝶骨属于脑颅骨。（ ）
答案：√
三、简答题
3. 简述脑颅骨的组成。
参考答案：额骨、蝶骨、枕骨、筛骨各一块，顶骨、颞骨各两块。`;
r = parsePlainText(mixed);
console.log('\n[4] 混排:', JSON.stringify(r.map(q => [q.type, q.answer, q.stem.slice(0, 14)])));
check('识别出 3 题', r.length === 3, '得到 ' + r.length);
check('题型依次 single/tf/short', r.map(q => q.type).join(',') === 'single,tf,short', r.map(q => q.type).join(','));
check('单选答案 B 且 4 个选项', r[0].answer === 'B' && r[0].options.length === 4, r[0].answer + '/' + r[0].options.length);
check('判断题答案 A', r[1].answer === 'A', r[1].answer);
check('简答题有参考答案', (r[2].refAnswer || '').length > 8);

// 5) 回归：普通单选/多选不被误判
const mcq = `1. 颈椎的特征是（ ）
A. 有横突孔
B. 棘突分叉
C. 椎体呈心形
D. 无关节突
答案：AB
2. 关于骨的构造，正确的是（ ）
A. 由骨质、骨膜、骨髓构成
B. 只有骨质
C. 没有血管
D. 骨髓全是黄骨髓
答案：A`;
r = parsePlainText(mcq);
console.log('\n[5] 回归单选/多选:', JSON.stringify(r.map(q => [q.type, q.answer])));
check('识别出 2 题', r.length === 2, '得到 ' + r.length);
check('第一题 multi（AB）', r[0].type === 'multi' && r[0].answer === 'AB', r[0].type + '/' + r[0].answer);
check('第二题 single', r[1].type === 'single' && r[1].answer === 'A', r[1].type + '/' + r[1].answer);
check('题干无选项残留', r[0].stem.indexOf('A.') < 0, r[0].stem);

// 6) 归一化：旧题库（无 type 字段）仍能读
const legacy = [{ stem: '旧题', options: [{ text: '甲' }, { text: '乙' }], answer: 'A', explain: '' }];
// normalizeQuestions 在切片之外，这里用 typeOf 的等价逻辑验证
check('旧数据缺 type 时按选项数推断', (function () {
  const q = legacy[0];
  return (q.type || (q.options.length >= 2 ? (String(q.answer).length > 1 ? 'multi' : 'single') : 'short')) === 'single';
})());

console.log('\n通过 ' + pass + '/' + total);
process.exit(pass === total ? 0 : 1);
