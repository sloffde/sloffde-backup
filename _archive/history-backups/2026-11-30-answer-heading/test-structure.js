// 结构化判定：一段文字必须「具备题目形态」才算题目，而不是靠关键词黑名单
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

console.log('\n[1] 截图原例：两段「非题目」');
const doc1 = `1. 选项补全原则：原版记全选项者按原样保留并标注来源；原版仅记题干或答案者，按《医学细胞生物学》（人卫版）教材表述补足为四个选项，干扰项取自易混的邻近概念（如同类细胞器、同族蛋白、同通路分子、同一病理过程的不同阶段）。
2. 选项顺序已打乱，正确答案在 A—D 中的分布为：A 10 题、B 10 题、C 9 题、D 10 题。
3. 下列属于细胞骨架的是
A. 微丝
B. 微管
C. 中间纤维
D. 以上均是
答案：D
4. 简述细胞膜的物质转运方式。
答：被动转运与主动转运。`;
const r1 = parsePlainText(doc1);
check('只剩 2 道真題', r1.length === 2, '实际 ' + r1.length);
check('第 1 题是选择题', r1[0] && r1[0].type === 'single');
check('第 2 题是问答', r1[1] && r1[1].type === 'short');
check('记录已忽略 2 段', r1.meta && r1.meta.ignored === 2, r1.meta && r1.meta.ignored);
check('忽略内容可回看', r1.meta && (r1.meta.ignoredTexts || []).length === 2);

console.log('\n[2] 无关键词、纯叙述的长段落（不带题号也照样不算题目）');
const doc2 = `1. 本套资料按章节顺序编排，每题后附考点提示；若与教材表述不一致，以人民卫生出版社最新版教材为准，标注"待核实"的条目请自行核对原书页码后再使用。
2. 下列关于 DNA 复制的叙述，正确的是
A. 半保留复制
B. 全保留复制
答案：A`;
const r2 = parsePlainText(doc2);
check('只剩 1 道真題', r2.length === 1, '实际 ' + r2.length);
check('题干不含"编排"', r2[0] && !/编排/.test(r2[0].stem), r2[0] && r2[0].stem);

console.log('\n[3] 真题目各种形态都要保留');
const doc3 = `1. 细胞膜的化学组成包括哪些？
答：脂质、蛋白质、糖类。
2. 名词解释：肾单位
答：由肾小体和肾小管构成。
3. 肝小叶的组织结构
答：中央静脉、肝板、肝血窦、窦周隙。
4. 患者，男，45 岁，因突发胸痛 2 小时入院，心电图示 ST 段抬高，最可能的诊断及首要处理是什么？
答：急性心肌梗死，再灌注治疗。
5. 试述胃酸的来源及生理作用。
6. 正常成人安静时心率为
A. 40~60 次/分
B. 60~100 次/分
答案：B`;
const r3 = parsePlainText(doc3);
check('6 道题全保留', r3.length === 6, '实际 ' + r3.length);
check('疑问句保留', r3[0] && /化学组成/.test(r3[0].stem));
check('名词解释保留', r3[1] && /肾单位/.test(r3[1].stem));
check('短标题式题干保留', r3[2] && /肝小叶/.test(r3[2].stem), r3[2] && r3[2].stem);
check('长病例题干保留', r3[3] && /胸痛/.test(r3[3].stem), r3[3] && r3[3].stem);
check('有答案但无疑问的长题保留', r3[4] && /胃酸/.test(r3[4].stem), r3[4] && r3[4].stem);
check('选择题保留', r3[5] && r3[5].type === 'single');

console.log('\n[4] 空白与噪声不计数');
const doc4 = `一、单项选择题
1. 成人正常心率是
A. 40~60 次/分
B. 60~100 次/分
答案：B`;
const r4 = parsePlainText(doc4);
check('1 道题', r4.length === 1, '实际 ' + r4.length);
check('无忽略项', !r4.meta || r4.meta.ignored === 0, r4.meta && r4.meta.ignored);

console.log('\n[5] 分节预置「简答题」时，说明段落也要复核掉（文档末尾附注）');
const doc5 = `三、简答题
60. 简述细胞膜的物质转运方式。
答：被动转运与主动转运。
61. 分值：单项选择题沿用原卷每题 1 分（合并后 39 题），名词解释 10×3、简答题 3×10 沿用原卷标注，总分仍为 100 分。
62. 本卷为整理稿，排版非原卷样式；解析依据教材整理，仅供复习参考。`;
const r5 = parsePlainText(doc5);
check('只剩 1 道真題', r5.length === 1, '实际 ' + r5.length);
check('保留的是简答题', r5[0] && r5[0].type === 'short');
check('剔除 2 段附注', r5.meta && r5.meta.ignored === 2, r5.meta && r5.meta.ignored);
check('附注可回看', r5.meta && (r5.meta.ignoredTexts || []).some(function (t) { return /本卷为整理稿/.test(t); }));

console.log('\n[6] 简答题节里的短标题题干仍然保留');
const doc6 = `二、简答题
1. 肝小叶的组织结构
答：中央静脉、肝板、肝血窦、窦周隙。
2. 肾单位的组成
答：肾小体与肾小管。`;
const r6 = parsePlainText(doc6);
check('2 道题都保留', r6.length === 2, '实际 ' + r6.length);
check('第 1 题题干正确', r6[0] && /肝小叶/.test(r6[0].stem), r6[0] && r6[0].stem);
check('第 2 题题干正确', r6[1] && /肾单位/.test(r6[1].stem), r6[1] && r6[1].stem);

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
