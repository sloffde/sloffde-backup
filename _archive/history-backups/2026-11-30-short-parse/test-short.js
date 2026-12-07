const fs = require('fs');
const path = 'C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js';
const src = fs.readFileSync(path, 'utf8');
const start = src.indexOf('  var LETTERS =');
const end = src.indexOf('  async function blobToText');
if (start < 0 || end < 0) throw new Error('slice failed');
const code = src.slice(start, end).replace(/var params[\s\S]*?var isPreview[^\n]*\n/, '');
eval(code);

const cases = [
  {
    name: '无小节标题 · 答：/ 答案：',
    text: `1. 简述急性阑尾炎的临床表现。
答：转移性右下腹痛，伴恶心、呕吐、发热。
2. 简述休克的治疗原则。
答案：补充血容量，纠正酸中毒，合理应用血管活性药物。`,
    check: qs => qs.length === 2 && qs.every(q => q.type === 'short' && q.refAnswer && !/答[：:]/.test(q.stem))
  },
  {
    name: '一、简答题 · 答：单独成行 + 多段答案',
    text: `一、简答题（每题5分）
1. 简述急性阑尾炎的临床表现。
答：
转移性右下腹痛，伴恶心呕吐、发热。
麦氏点压痛、反跳痛。
2. 简述休克的治疗原则。
参考答案：补充血容量
纠正酸中毒
去除病因`,
    check: qs => qs.length === 2 && qs[0].refAnswer.split('\n').length >= 2 && qs[1].refAnswer.split('\n').length >= 2 && !/参考答案/.test(qs[1].refAnswer)
  },
  {
    name: '文末统一参考答案区',
    text: `1. 简述心动周期的概念。
2. 简述肾小球滤过率的影响因素。
参考答案
1. 心脏一次收缩和舒张构成的一个机械活动周期。
2. 有效滤过压、滤过膜通透性与面积、肾血浆流量。`,
    check: qs => qs.length === 2 && qs[0].refAnswer.includes('机械活动周期') && qs[1].refAnswer.includes('有效滤过压')
  },
  {
    name: '题干与答案同一行',
    text: `1. 简述体温的生理变动。 答：清晨最低，午后最高；女性随月经周期波动。
2. 简述血浆蛋白的功能。 参考答案：维持胶体渗透压、运输、免疫、缓冲。`,
    check: qs => qs.length === 2 && qs.every(q => q.type === 'short' && q.refAnswer && !/答[：:]/.test(q.stem))
  },
  {
    name: '答案 + 解析分离',
    text: `1. 简述肺通气的动力。
答：呼吸肌的收缩和舒张引起的胸廓运动。
解析：直接动力是肺内压与大气压之差。`,
    check: qs => qs.length === 1 && qs[0].refAnswer.includes('呼吸肌') && qs[0].explain.includes('直接动力')
  },
  {
    name: '选择题不受影响',
    text: `1. 下列属于脑颅骨的是 A.顶骨 B.蝶骨 C.下颌骨
答案：A
解析：蝶骨属脑颅，下颌骨属面颅。
2. 颈椎的特征是
A. 有横突孔
B. 棘突分叉
C. 椎体呈心形
答案：AB`,
    check: qs => qs.length === 2 && qs[0].options.length === 3 && qs[0].answer === 'A' && qs[1].answer === 'AB' && qs[1].type === 'multi'
  },
  {
    name: '判断题不受影响',
    text: `一、判断题
1. 肺泡表面活性物质由Ⅱ型肺泡细胞分泌。（√）
2. 肾小球滤过膜包括内皮细胞、基膜和足细胞裂孔膜。（×）`,
    check: qs => qs.length === 2 && qs.every(q => q.type === 'tf') && qs[0].answer === 'A' && qs[1].answer === 'B'
  },
  {
    name: '【答案】方括号形式',
    text: `1. 名词解释：休克
【答案】机体在严重创伤、感染等打击下，有效循环血量锐减，组织灌注不足的临床综合征。
2. 名词解释：水肿
【参考答案】过多液体在组织间隙或体腔内积聚。`,
    check: qs => qs.length === 2 && qs[0].refAnswer.includes('有效循环血量') && !/【/.test(qs[0].stem)
  }
];

let pass = 0;
cases.forEach((c, i) => {
  let qs;
  try { qs = parsePlainText(c.text); } catch (e) { console.log('ERR', c.name, e.message); return; }
  const ok = c.check(qs);
  if (ok) pass++;
  console.log((ok ? 'PASS ' : 'FAIL ') + (i + 1) + '. ' + c.name + ' → ' + qs.length + ' 题');
  if (!ok) {
    qs.forEach((q, j) => console.log('   #' + (j + 1), JSON.stringify({
      type: q.type, stem: q.stem, refAnswer: q.refAnswer, explain: q.explain,
      answer: q.answer, options: q.options.map(o => o.letter + '.' + o.text)
    }, null, 0)));
  }
});
console.log('\n通过 ' + pass + '/' + cases.length);
process.exit(pass === cases.length ? 0 : 1);
