// 问答题参考答案里的「一、二、」中文小标题、（一）分节、项目符号 —— 必须整段并进参考答案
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

console.log('\n[1] 用户原例：溶酶体（一、发生过程 / 二、生物学功能）');
const doc1 = `2. 请简述溶酶体的生物学发生过程和生物学功能。
【参考答案】一、生物学发生
（1）来源：高尔基体反面（trans面）与内体（endosome）。溶酶体酸性水解酶在粗面内质网合成后，经高尔基体cis面GlcNAc-1-磷酸转移酶加上甘露糖-6-磷酸（M6P）标记。
（2）成熟与酸化：溶酶体膜上的V型质子泵不断泵入H+，维持腔内pH约5的酸性环境，激活酸性水解酶。
（3）次级溶酶体形成：初级溶酶体与内吞形成的吞噬体、自噬形成的自噬体融合，形成次级溶酶体进行消化。
二、生物学功能
（1）细胞内消化与防御：降解内吞的外来物与病原体，降解衰老损伤的细胞器。
（2）参与胞外分泌性作用：破骨细胞将溶酶体酶释放至骨吸收面降解骨基质。
（3）其他：降解产物可回收再利用；溶酶体膜缺陷导致贮积病。`;
const r1 = parsePlainText(doc1);
check('只识别为 1 道题', r1.length === 1, '实际 ' + r1.length);
check('题型为问答', r1[0] && r1[0].type === 'short', r1[0] && r1[0].type);
check('题干干净', r1[0] && /^请简述溶酶体的生物学发生过程/.test(r1[0].stem.trim()), r1[0] && r1[0].stem);
const a1 = r1[0] ? r1[0].refAnswer : '';
check('答案含「一、生物学发生」', /一、生物学发生/.test(a1));
check('答案含「二、生物学功能」', /二、生物学功能/.test(a1));
check('答案保留 6 个分点', (a1.match(/（[1-3]）/g) || []).length >= 6, '分点数 ' + (a1.match(/（[1-3]）/g) || []).length);
check('答案未混进下一题', !/^2\./m.test(a1));

console.log('\n[2] 答案用（一）（二）分节');
const doc2 = `5. 试述胃液的成分及作用。
参考答案：胃液主要成分如下。
（一）盐酸
由壁细胞分泌，可激活胃蛋白酶原。
（二）内因子
由壁细胞分泌，促进回肠末端吸收维生素B12。`;
const r2 = parsePlainText(doc2);
check('1 道题', r2.length === 1, '实际 ' + r2.length);
check('含（一）盐酸', /（一）盐酸/.test(r2[0].refAnswer || ''));
check('含（二）内因子', /（二）内因子/.test(r2[0].refAnswer || ''));

console.log('\n[3] 答案用项目符号 + 分点混排');
const doc3 = `7. 简述肾小球的滤过屏障。
【答案】
• 内皮细胞窗孔：阻止血细胞通过。
• 基膜：主要机械屏障。
• 足细胞裂孔膜：阻止大分子蛋白。
（1）机械屏障由上述三层构成。
（2）电学屏障由带负电的糖蛋白构成。`;
const r3 = parsePlainText(doc3);
check('1 道题', r3.length === 1, '实际 ' + r3.length);
check('含项目符号行', /• 基膜/.test(r3[0].refAnswer || ''));
check('含（2）电学屏障', /电学屏障/.test(r3[0].refAnswer || ''));

console.log('\n[4] 真正的试卷分节仍要换题');
const doc4 = `一、单选题
1. 成人正常心率是
A. 40~60 次/分
B. 60~100 次/分
C. 100~120 次/分
D. 120 次/分
答案：B
二、简答题
2. 简述影响动脉血压的因素。
答：每搏输出量、外周阻力、心率、大动脉弹性、循环血量与血管容量。
（1）每搏输出量增加时收缩压升高明显。
（2）外周阻力增大时舒张压升高明显。`;
const r4 = parsePlainText(doc4);
check('识别 2 道题', r4.length === 2, '实际 ' + r4.length);
check('第 1 题是单选', r4[0] && r4[0].type === 'single', r4[0] && r4[0].type);
check('第 1 题答案 B', r4[0] && r4[0].answer === 'B', r4[0] && r4[0].answer);
check('第 2 题是问答', r4[1] && r4[1].type === 'short', r4[1] && r4[1].type);
check('第 2 题答案含两分点', r4[1] && /（2）外周阻力/.test(r4[1].refAnswer), r4[1] && r4[1].refAnswer);

console.log('\n[5] 小标题后接新题号：不能吞题');
const doc5 = `3. 简述淋巴回流的意义。
【参考答案】一、回收蛋白质
（1）将组织液中蛋白质回收入血。
二、运输脂肪
（1）小肠吸收的脂肪经淋巴入血。
4. 简述胸腺的功能。`;
const r5 = parsePlainText(doc5);
check('识别 2 道题', r5.length === 2, '实际 ' + r5.length);
check('第 1 题答案含「二、运输脂肪」', /二、运输脂肪/.test((r5[0] || {}).refAnswer || ''));
check('第 2 题题干正确', r5[1] && /胸腺的功能/.test(r5[1].stem), r5[1] && r5[1].stem);

console.log('\n[6] Markdown 井号标题同样并入答案');
const doc6 = `1. 简述细胞膜的物质转运方式。
答：主要有以下几种。
## 一、被动转运
（1）单纯扩散：脂溶性物质顺浓度梯度。
（2）易化扩散：载体或通道介导。
## 二、主动转运
（1）原发性主动转运：钠泵。
（2）继发性主动转运：葡萄糖与钠同向转运。`;
const r6 = parsePlainText(doc6);
check('1 道题', r6.length === 1, '实际 ' + r6.length);
check('答案含两个井号标题', /一、被动转运/.test(r6[0].refAnswer || '') && /二、主动转运/.test(r6[0].refAnswer || ''));

console.log('\n[7] 标题当行、正文紧跟在标题同一行');
const doc7 = `8. 简述突触传递的特征。
参考答案：一、单向传递：只能由突触前膜向突触后膜传递。
二、突触延搁：需要时间较长。
三、对内环境变化敏感：易受缺氧影响。`;
const r7 = parsePlainText(doc7);
check('1 道题', r7.length === 1, '实际 ' + r7.length);
check('答案 3 行', (r7[0].refAnswer || '').split('\n').length >= 3, (r7[0].refAnswer || '').split('\n').length + ' 行');

console.log('\n[8] 中文序号当题号：一、简述…… / 二、简述……');
const doc8 = `一、简述溶酶体的发生过程。
答：来源于高尔基体反面，经M6P分选形成初级溶酶体。
二、简述溶酶体的功能。
答：细胞内消化与防御，参与胞外分泌。
（1）降解外来物。
（2）参与骨吸收。`;
const r8 = parsePlainText(doc8);
check('识别 2 道题', r8.length === 2, '实际 ' + r8.length);
check('第 1 题题干正确', r8[0] && /溶酶体的发生过程/.test(r8[0].stem), r8[0] && r8[0].stem);
check('第 2 题答案含 2 分点', r8[1] && /（2）参与骨吸收/.test(r8[1].refAnswer), r8[1] && r8[1].refAnswer);
check('第 1 题答案未被第 2 题污染', r8[0] && !/骨吸收/.test(r8[0].refAnswer), r8[0] && r8[0].refAnswer);

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
