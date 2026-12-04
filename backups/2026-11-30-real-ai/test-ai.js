// 验证 AI 输出解析器：标准 JSON / 代码围栏 / 纯文本 / 多选排序
var fs = require('fs');
var path = require('path');
var src = fs.readFileSync(path.join(__dirname, '../../quiz.js'), 'utf8');
var a = src.indexOf('function parseAIOutput(raw)');
var b = src.indexOf('function aiErrorText(e)', a);
if (a < 0 || b < 0) throw new Error('未找到 parseAIOutput');
eval(src.slice(a, b) + '\n');

var cases = [
  { name: '标准 JSON', raw: '{"answer":"B","explain":"脑颅共8块。","basis":"系统解剖学"}', ans: 'B', ex: '脑颅共8块。' },
  { name: '代码围栏', raw: '```json\n{"answer":"ABD","explain":"颈椎有横突孔。","basis":"教材"}\n```', ans: 'ABD', ex: '颈椎有横突孔。' },
  { name: '夹杂说明文字', raw: '好的，结果如下：\n{"answer":"C","explain":"椎间盘由三部分组成","basis":"外科学"}', ans: 'C', ex: '椎间盘由三部分组成' },
  { name: '多选自动按ABC排序', raw: '{"answer":"DBA","explain":"多选","basis":""}', ans: 'ABD', ex: '多选' },
  { name: '纯文本兜底', raw: '答案：C\n解析：这是解析内容', ans: 'C', ex: '这是解析内容' }
];

var pass = 0;
cases.forEach(function (c) {
  var r = parseAIOutput(c.raw);
  var ok = r.answer === c.ans && r.explain === c.ex;
  console.log((ok ? 'PASS ' : 'FAIL ') + c.name + ' => ' + JSON.stringify(r));
  if (ok) pass++;
});
console.log('\n通过 ' + pass + '/' + cases.length);
process.exit(pass === cases.length ? 0 : 1);
