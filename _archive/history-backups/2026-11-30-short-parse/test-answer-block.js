const fs = require('fs');
const src = fs.readFileSync('C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js', 'utf8');
const start = src.indexOf('  var LETTERS ='), end = src.indexOf('  async function blobToText');
eval(src.slice(start, end).replace(/var params[\s\S]*?var isPreview[^\n]*\n/, ''));

let pass = 0, total = 0;
function check(name, cond, detail) {
  total++;
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else console.log('  ✗ ' + name + (detail ? ' → ' + detail : ''));
}

// 1) 用户案例：4 个分点 + 补充要点，必须是一整段参考答案
console.log('\n[1] 分点作答的参考答案');
const doc1 = `1. 请简述细胞运动的机制，并针对每一种机制各举一个实例。
【参考答案】（1）微丝—肌球蛋白收缩系统：肌动蛋白丝按极性方式组装，肌球蛋白头部结合并水解ATP，沿肌动蛋白丝定向行走。实例：阿米巴伪足运动与白细胞吞噬、肌细胞收缩、胞质分裂收缩环。
（2）微管—马达蛋白系统：微管的极性结构作为运动轨道，驱动蛋白沿正端、动力蛋白沿负端行走。实例：纺锤体中染色体运动、囊泡与细胞器的定向运输、胞质环流、纤毛与鞭毛的摆动。
（3）微丝—肌球蛋白与应力纤维/收缩环系统：应力纤维由双向排列的肌动蛋白平行束与肌球蛋白交联构成。实例：成纤维细胞的定向迁移、细胞分裂时收缩环的收缩。
（4）特殊化运动结构：纤毛与鞭毛以轴丝（9+2排列）为基础，动力蛋白臂消耗ATP产生滑动。实例：精子鞭毛摆动与输卵管纤毛的定向运动。
补充要点：以上运动均以ATP为能源，都依赖细胞骨架的动态装配与解聚；教材通常归纳为三大机制。`;
let r = parsePlainText(doc1);
check('只识别出 1 道题', r.length === 1, '得到 ' + r.length);
check('题型 short', r[0].type === 'short', r[0].type);
const ref = r[0].refAnswer || '';
check('答案含 4 个分点', ['（1）', '（2）', '（3）', '（4）'].every(k => ref.includes(k)), ref.slice(0, 60));
check('答案含补充要点', ref.includes('补充要点'), '');
check('题干未被污染', !/微丝/.test(r[0].stem), r[0].stem);
console.log('   refAnswer 行数 = ' + ref.split('\n').length);

// 2) 分点答案后紧跟下一题
console.log('\n[2] 分点答案 + 后续新题');
const doc2 = `1. 简述细胞运动的机制。
【参考答案】（1）微丝—肌球蛋白系统：滑动产生张力。
（2）微管—马达蛋白系统：沿微管运输。
2. 简述细胞连接的类型。
参考答案：紧密连接、黏着带、桥粒、缝隙连接。`;
r = parsePlainText(doc2);
check('识别出 2 题', r.length === 2, '得到 ' + r.length);
check('第1题答案含两个分点', r[0] && r[0].refAnswer.includes('（1）') && r[0].refAnswer.includes('（2）'), r[0] && r[0].refAnswer);
check('第2题答案独立', r[1] && r[1].refAnswer.includes('缝隙连接'), r[1] && r[1].refAnswer);

// 3) 数字分点（1. 2. 3.）也归答案
console.log('\n[3] 数字分点');
const doc3 = `1. 简述休克的治疗原则。
参考答案：1. 补充血容量，纠正酸中毒。
2. 合理应用血管活性药物。
3. 去除病因，防治并发症。
2. 简述急性阑尾炎的临床表现。
答：转移性右下腹痛。`;
r = parsePlainText(doc3);
check('识别出 2 题', r.length === 2, '得到 ' + r.length);
check('第1题含 3 个数字分点', (r[0].refAnswer.match(/\n\d\./g) || []).length === 2, r[0].refAnswer);

// 4) 解析：单独成行 / 段内 / 多段
console.log('\n[4] 选择题解析');
const doc4 = `1. 位于上皮细胞基底面、通过整合素α6β4将细胞锚定于基膜的连接是
A. 缝隙连接
B. 黏着带
C. 半桥粒
D. 桥粒
答案：C
【解析】
半桥粒通过整合素α6β4将细胞锚定于基膜。
电镜下可见附着板。
2. 下列属于脑颅骨的是
A. 顶骨
B. 下颌骨
答案：A【解析】顶骨属脑颅骨。
3. 颈椎的特征是
A. 有横突孔
B. 椎体呈心形
答案：A
解析：椎体心形是胸椎特征。`;
r = parsePlainText(doc4);
check('识别出 3 题', r.length === 3, '得到 ' + r.length);
check('第1题解析多行且完整', r[0].explain.includes('整合素') && r[0].explain.includes('附着板'), JSON.stringify(r[0].explain));
check('第2题行内解析', r[1].explain.includes('脑颅骨'), JSON.stringify(r[1].explain));
check('第3题冒号解析', r[2].explain.includes('胸椎'), JSON.stringify(r[2].explain));
check('解析未混入题干', !/解析/.test(r[0].stem), r[0].stem);

// 5) 回归：无【参考答案】标记的分点（(1)(2) 直接跟在题干后）
console.log('\n[5] 回归');
const doc5 = `一、简答题
1. 简述骨的构造。
答：骨质、骨膜、骨髓。
2. 简述关节的基本结构。
答：关节面、关节囊、关节腔。`;
r = parsePlainText(doc5);
check('普通问答仍正常', r.length === 2 && r[1].refAnswer === '关节面、关节囊、关节腔。', JSON.stringify(r.map(q => q.refAnswer)));

console.log('\n通过 ' + pass + '/' + total);
process.exit(pass === total ? 0 : 1);
