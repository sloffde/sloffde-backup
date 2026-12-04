const fs = require('fs');
const path = 'C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js';
const src = fs.readFileSync(path, 'utf8');
const start = src.indexOf('  var LETTERS =');
const end = src.indexOf('  async function blobToText');
if (start < 0 || end < 0) throw new Error('slice failed');
eval(src.slice(start, end).replace(/var params[\s\S]*?var isPreview[^\n]*\n/, ''));

let pass = 0, total = 0;
function check(name, cond, detail) {
  total++;
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else console.log('  ✗ ' + name + (detail ? ' → ' + detail : ''));
}
function show(qs) {
  return JSON.stringify(qs.map(q => ({ t: q.type, s: q.stem.slice(0, 18), a: q.answer, o: q.options.map(o => o.text), e: (q.explain || '').slice(0, 20) })));
}

// 1) 选项尾部 √ / （√）/ 【×】 → 变答案并去除
console.log('\n[1] 选项打勾');
let r = parsePlainText(`1. 下列属于脑颅骨的是
A. 顶骨 √
B. 下颌骨
C. 蝶骨（√）
D. 颧骨`);
check('选项文字不带 √', r[0].options.every(o => !/[√✓✔☑]/.test(o.text)), show(r));
check('答案 = AC', r[0].answer === 'AC', r[0].answer);
check('题型 multi', r[0].type === 'multi', r[0].type);

r = parsePlainText(`1. 成人有 206 块骨。
A. 对
B. 错（√）`);
check('判断题选项打勾也生效', r[0].answer === 'B', show(r));

// 2) 【解析】/ 无冒号解析
console.log('\n[2] 解析识别');
r = parsePlainText(`1. 下列属于脑颅骨的是
A. 顶骨
B. 下颌骨
答案：A
【解析】顶骨属脑颅骨，下颌骨属面颅骨。
2. 颈椎的特征是
A. 有横突孔
B. 椎体呈心形
答案：A
解析 椎体心形是胸椎特征。`);
check('两题都拿到解析', r.length === 2 && r[0].explain.includes('顶骨属脑颅骨') && r[1].explain.includes('胸椎'), show(r));
check('解析不混进题干', !/解析/.test(r[0].stem), r[0].stem);

// 3) 非题目内容剔除
console.log('\n[3] 噪声剔除');
const noisy = `《系统解剖学》期末考试试卷
考试时间：120 分钟    满分 100 分
姓名：______  学号：______  班级：______

使用说明
1. 请将答案写在答题卡上，试卷上作答无效。
2. 考试结束后交回答题卡。
题号  一  二  三  总分
得分

一、单项选择题（每题 1 分，共 10 分）
1. 下列属于脑颅骨的是（ ）
A. 顶骨
B. 下颌骨
C. 蝶骨
D. 颧骨
答案：A
2. 成人骨共有多少块
A. 106
B. 206
C. 306
答案：B
第 1 页 共 2 页
附录：名词索引
A 型题……12
B 型题……15`;
r = parsePlainText(noisy);
check('只识别出 2 道题', r.length === 2, show(r));
check('题干不含说明文字', !/答题卡|使用说明|得分/.test(r[0].stem), r[0].stem);
check('题干不含标题', !/试卷|解剖学/.test(r[0].stem), r[0].stem);
check('标题被记录', r.meta && /系统解剖学/.test(r.meta.title || ''), r.meta && r.meta.title);
check('引擎版本存在', r.meta && /^r\d+$/.test(r.meta.version || ''), r.meta && r.meta.version);
check('附录内容未成题', !r.some(q => /名词索引|型题/.test(q.stem)), show(r));

// 4) 页码不中断题目
console.log('\n[4] 页码');
r = parsePlainText(`1. 简述骨的构造。
答：骨质、骨膜、骨髓。
2
2. 简述关节的基本结构。
答：关节面、关节囊、关节腔。`);
check('页码 2 未造成错题', r.length === 2 && r[0].refAnswer.includes('骨膜'), show(r));

// 5) 回归：纯问答题 / 选择题
console.log('\n[5] 回归');
r = parsePlainText(`一、简答题
1. 简述休克的治疗原则。
答：补充血容量，纠正酸中毒。
2. 简述急性阑尾炎的临床表现。
参考答案：转移性右下腹痛。`);
check('问答题仍分离', r.length === 2 && r[1].refAnswer === '转移性右下腹痛。', show(r));
r = parsePlainText(`1. 下列属于脑颅骨的是 A.顶骨 B.蝶骨 C.下颌骨
答案：B`);
check('内联选项+答案正常', r[0].options.length === 3 && r[0].answer === 'B', show(r));

console.log('\n通过 ' + pass + '/' + total);
process.exit(pass === total ? 0 : 1);
