// 带题号的「试卷元信息」段落（题目来源 / 共 X 道题 / 声明）不能被识别成题目；
// 同时不能误伤真正的题目（含「共 3 个关节面」这类正常表述）
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../quiz.js'), 'utf8');
const s = src.indexOf('  var LETTERS ='), e = src.indexOf('  async function blobToText');
eval(src.slice(s, e).replace(/var params[\s\S]*?var isPreview[^\n]*\n/, ''));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}

console.log('\n[1] 截图原例：题目来源说明段落');
const doc1 = `1. 本卷题目来源：eesiroo 版记录 30 道选择题（注明"留待评论区补充"）与 10 个名词解释、3 道简答题；H2668 版记录 40 道选择题与同等的 10 个名词解释、3 道简答题。两版按考查知识点对齐去重后，共 39 道单项选择题。
2. 下列属于面颅骨的是
A. 额骨
B. 顶骨
C. 上颌骨
D. 枕骨
答案：C`;
const r1 = parsePlainText(doc1);
check('只剩 1 道真題', r1.length === 1, '实际 ' + r1.length);
check('第一题是选择题', r1[0] && r1[0].type === 'single', r1[0] && r1[0].type);
check('题干不含「题目来源」', r1[0] && !/题目来源/.test(r1[0].stem), r1[0] && r1[0].stem);

console.log('\n[2] 多条元信息 + 真題混排');
const doc2 = `1. 本卷共 39 题，满分 100 分，考试时间 90 分钟。
2. 本套试题由解剖教研室整理，仅供参考。
3. 下列属于面颅骨的是
A. 额骨
B. 顶骨
C. 上颌骨
D. 枕骨
答案：C
4. 简述肩关节的组成。
答：由肱骨头与关节盂构成。
（1）关节盂浅小。
（2）关节囊松弛。`;
const r2 = parsePlainText(doc2);
check('只剩 2 道真題', r2.length === 2, '实际 ' + r2.length);
check('第 1 题是选择题', r2[0] && r2[0].type === 'single');
check('第 2 题是问答且答案 2 分点', r2[1] && r2[1].type === 'short' && /（2）关节囊松弛/.test(r2[1].refAnswer), r2[1] && r2[1].refAnswer);

console.log('\n[3] 不误伤：题干里出现「共 3 个」「来源」等正常表述');
const doc3 = `1. 膝关节由 3 块骨组成，共 3 个关节面，其辅助结构不包括
A. 髌韧带
B. 腓侧副韧带
C. 半月板
D. 髌骨
答案：D
2. 体内酸性物质的来源包括
A. 碳酸
B. 乳酸
C. 酮体
D. 以上均是
答案：D
3. 试述胃酸的来源及生理作用。
答：由壁细胞分泌。`;
const r3 = parsePlainText(doc3);
check('3 道题全保留', r3.length === 3, '实际 ' + r3.length);
check('第 1 题未被删', r3[0] && /膝关节由 3 块骨组成/.test(r3[0].stem), r3[0] && r3[0].stem);
check('第 2 题未被删', r3[1] && /酸性物质的来源/.test(r3[1].stem), r3[1] && r3[1].stem);
check('第 3 题未被删', r3[2] && /胃酸的来源/.test(r3[2].stem), r3[2] && r3[2].stem);

console.log('\n[4] 元信息在分节后、题目之间');
const doc4 = `一、单选题
1. 成人正常心率是
A. 40~60 次/分
B. 60~100 次/分
答案：B
二、简答题
本卷简答题共 3 道，每题 10 分。
2. 简述影响动脉血压的因素。
答：每搏输出量、外周阻力、心率。`;
const r4 = parsePlainText(doc4);
check('2 道题', r4.length === 2, '实际 ' + r4.length);
check('答案里没有混进「共 3 道」', !/本卷简答题共/.test((r4[0] || {}).explain || '') && !/本卷简答题共/.test((r4[1] || {}).stem || ''));

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
