const fs = require('fs');
const src = fs.readFileSync('C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js', 'utf8');
const start = src.indexOf("  var LETTERS =");
const end = src.indexOf("  async function blobToText");
if (start < 0 || end < 0) throw new Error('slice failed');
const code = src.slice(start, end).replace(/var params[\s\S]*?var isPreview[^\n]*\n/, '');
eval(code);

const cases = {
  '题号+同行多选项+答案解析': `1. 下列属于脑颅骨的是 A.顶骨 B.蝶骨 C.下颌骨 D.颧骨
答案：B
解析：脑颅共8块，蝶骨属于脑颅骨。
2、颈椎的特征是（ ）
A. 有横突孔 B. 棘突分叉 C. 椎体心形 D. 无关节突
正确答案：AB
说明：椎体心形是胸椎特征。`,
  '括号题号+小写选项+题号单独一行': `（1）关于骨的构造，正确的是：
a. 由骨质、骨膜、骨髓构成
b. 仅有骨质
c. 无血管神经
d. 骨髓均为红骨髓
【答案】A

3.
下列哪一项不是颈椎特征
A 横突孔
B 棘突末端分叉
C 椎体横断面呈心形
D 关节面近似水平位
答案: C`,
  'Ginkgo格式+方括号题号': `## mcqs
- 椎间盘由哪几部分构成
  - [x] 纤维环
  - [x] 髓核
  - [x] 软骨板
  - [ ] 黄韧带
  - 解析：椎间盘由纤维环、髓核、软骨板构成。

[1] 属于面颅骨的是
[A] 上颌骨
[B] 颞骨
[C] 额骨
答案：A`
};

let pass = 0, total = 0;
for (const [name, text] of Object.entries(cases)) {
  const qs = parsePlainText(text);
  console.log('\n=== ' + name + ' → 识别 ' + qs.length + ' 题 ===');
  qs.forEach((q, i) => {
    console.log((i + 1) + '. ' + q.stem.slice(0, 40));
    console.log('   选项 ' + q.options.map(o => o.letter + ':' + o.text.slice(0, 16)).join(' | '));
    console.log('   答案 ' + q.answer + ' | 解析 ' + q.explain.slice(0, 30));
  });
  total++;
  if (qs.length >= 2) pass++;
}
console.log('\n通过 ' + pass + '/' + total);
process.exit(pass === total ? 0 : 1);
