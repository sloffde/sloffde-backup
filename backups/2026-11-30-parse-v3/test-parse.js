const fs = require('fs');
const src = fs.readFileSync('C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js', 'utf8');
const start = src.indexOf("  var LETTERS =");
const end = src.indexOf("  async function blobToText");
if (start < 0 || end < 0) throw new Error('slice failed');
let code = src.slice(start, end).replace(/var params[\s\S]*?var isPreview[^\n]*\n/, '');
eval(code);

const cases = {
  '① 题干+选项同行（原来会混）': `1. 下列属于脑颅骨的是 A.顶骨 B.蝶骨 C.下颌骨 D.颧骨
答案：B
2. 颈椎的特征是 A.有横突孔 B.棘突分叉 C.椎体心形 D.无关节突
答案：ABC`,
  '② 题干带括号占位+换行选项': `1、下列关于骨的构造说法正确的是（  ）
A、骨质、骨膜、骨髓三部分构成
B、仅有骨质
C、没有血管神经
D、骨髓都是黄骨髓
【答案】A
2、椎间盘不包括（  ）
A. 纤维环
B. 髓核
C. 软骨板
D. 黄韧带
正确答案：D`,
  '③ 小写选项+题号单独一行+长题干续行': `（1）关于脑颅和面颅的区分，下列说法
正确的是哪一项
a. 蝶骨属于脑颅
b. 下颌骨属于面颅
c. 颞骨属于面颅
d. 额骨属于面颅
答案: A

[2]  Which one is correct
[A]选项一
[B]选项二
【答案】B`,
  '④ 题干里含字母（不能被误判成选项）': `1. 下列关于A型题和B型题的说法，哪项正确
A. A型题是单选题
B. B型题是配伍题
C. 两者相同
D. 以上都不对
答案：B`,
  '⑤ Ginkgo+普通混排': `## mcqs
- 椎间盘由哪几部分构成
  - [x] 纤维环
  - [x] 髓核
  - [x] 软骨板
  - [ ] 黄韧带
  - 解析：椎间盘由纤维环、髓核、软骨板构成。

1. 属于脑颅骨的是 A.顶骨 B.蝶骨 C.下颌骨 D.颧骨
答案：B`
};

let pass = 0, total = 0, fails = [];
for (const [name, text] of Object.entries(cases)) {
  const qs = parsePlainText(text);
  console.log('\n=== ' + name + ' → ' + qs.length + ' 题 ===');
  qs.forEach((q, i) => {
    const stemHasOpt = /[A-H][\.、:：]\s*\S/.test(q.stem);
    console.log((i + 1) + '. [' + (stemHasOpt ? '⚠题干混选项' : 'OK') + '] ' + q.stem.slice(0, 46));
    console.log('   选项 ' + q.options.map(o => o.letter + ':' + o.text.slice(0, 14)).join(' | '));
    console.log('   答案 ' + q.answer + ' | 解析 ' + q.explain.slice(0, 24));
  });
  total++;
  const good = qs.length >= 1 && qs.every(q => !/[A-H][\.、:：]\s*\S/.test(q.stem) && q.options.length >= 2);
  if (good) pass++; else fails.push(name);
}
console.log('\n通过 ' + pass + '/' + total);
if (fails.length) { console.log('失败: ' + fails.join('、')); process.exit(1); }
