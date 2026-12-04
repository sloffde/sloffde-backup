const fs = require('fs');
const JSZip = require('C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/vendor/jszip.min.js');
const src = fs.readFileSync('C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/quiz.js', 'utf8');

// 取出归一化 + 题型 + AI 提示词相关函数
const s1 = src.indexOf('  function normalizeQuestions');
const e1 = src.indexOf('  function showError');
const s2 = src.indexOf('  var LETTERS =');
const e2 = src.indexOf('  var params = new URLSearchParams');
const s3 = src.indexOf('  function buildAIPrompt');
const e3 = src.indexOf('  async function askWithFallback');
const s4 = src.indexOf('  function parseAIOutput');
const e4 = src.indexOf('  function aiErrorText');
const s5 = src.indexOf('  function xmlEsc');
const e5 = src.indexOf('  async function exportDocx');
eval(src.slice(s1, e1) + src.slice(s2, e2) + src.slice(s3, e3) + src.slice(s4, e4) + src.slice(s5, e5).replace('function xmlEsc', 'function xmlEsc'));

let pass = 0, total = 0;
function check(name, cond, detail) {
  total++;
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else console.log('  ✗ ' + name + (detail ? ' → ' + detail : ''));
}

console.log('\n[1] 旧/新题库归一化');
let list = normalizeQuestions([
  { stem: '旧选择题', options: [{ text: '甲' }, { text: '乙' }], answer: 'a', explain: '旧解析' },
  { type: 'tf', stem: '判断题', options: [], answer: 'A' },
  { type: 'short', stem: '简答题', options: [], answer: '', refAnswer: '参考要点', aiFilled: true },
  { type: 'short', stem: '缺答案的问答题', options: [] }
]);
check('保留 4 题', list.length === 4, '得到 ' + list.length);
check('旧选择题推断为 single 且答案大写', list[0].type === 'single' && list[0].answer === 'A', list[0].type + '/' + list[0].answer);
check('判断题自动补 正确/错误', list[1].options.length === 2 && list[1].options[1].text === '错误');
check('问答题保留参考答案与 AI 标记', list[2].refAnswer === '参考要点' && list[2].aiFilled === true);
check('问答题不留选项和答案', list[2].options.length === 0 && list[2].answer === '');

console.log('\n[2] AI 提示词按题型区分');
let p = buildAIPrompt({ type: 'short', stem: '简述颅骨组成', options: [], answer: '', refAnswer: '' });
check('问答题要求 refAnswer', p.system.indexOf('refAnswer') >= 0);
check('问答题提示词带题型', p.user.indexOf('问答题') >= 0);
p = buildAIPrompt({ type: 'tf', stem: '蝶骨属于脑颅骨', options: [{ letter: 'A', text: '正确' }, { letter: 'B', text: '错误' }], answer: '', refAnswer: '' });
check('判断题提示词注明 A=正确', p.system.indexOf('A=正确') >= 0);
check('判断题提示词带题型', p.user.indexOf('判断题') >= 0);

console.log('\n[3] AI 输出解析');
let hit = parseAIOutput('```json\n{"refAnswer":"1. 脑颅骨 8 块 2. 面颅骨 15 块","explain":"注意区分","basis":"系统解剖学"}\n```');
check('解析出 refAnswer', hit.refAnswer.indexOf('脑颅骨') >= 0, JSON.stringify(hit));
hit = parseAIOutput('{"answer":"cba","explain":"解析内容"}');
check('答案字母排序去重', hit.answer === 'ABC', hit.answer);
hit = parseAIOutput('答案：D\n解析：因为……');
check('纯文本兜底仍可用', hit.answer === 'D' && hit.explain.indexOf('因为') >= 0);

console.log('\n[4] 导出 Word 结构');
(async function () {
  const body = docParagraph('组织学与胚胎学 模拟题', { bold: true, size: 32, align: 'center' })
    + docParagraph('1. [判断题] 蝶骨属于脑颅骨', { bold: true })
    + docParagraph('A. 正确', {})
    + docParagraph('B. 错误', {})
    + docParagraph('答案：A & <B>', { color: '1F5FBF' })
    + docParagraph('解析：第一行\n第二行', {});
  const docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>';
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', docXml);
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync('test-export.docx', buf);
  const back = await JSZip.loadAsync(buf);
  check('zip 含三个必需部件', !!back.file('[Content_Types].xml') && !!back.file('_rels/.rels') && !!back.file('word/document.xml'));
  const xml = await back.file('word/document.xml').async('string');
  check('答案里的 & < > 已转义', xml.indexOf('答案：A &amp; &lt;B&gt;') >= 0);
  check('换行转成 Word 软换行', xml.indexOf('<w:br/>') >= 0);
  check('中文正文存在', xml.indexOf('蝶骨属于脑颅骨') >= 0);
  // 简易标签平衡检查
  const stack = [];
  const re = /<\/?([a-zA-Z:]+)[^>]*?(\/?)>/g; let m, ok = true;
  const selfClosing = { 'w:br': 1, 'w:pgSz': 1, 'w:sectPr': 0 };
  while ((m = re.exec(xml)) !== null) {
    const tag = m[1], closing = m[0][1] === '/', self = m[2] === '/';
    if (closing) { if (stack.pop() !== tag) { ok = false; break; } }
    else if (!self && !selfClosing[tag]) stack.push(tag);
  }
  check('XML 标签闭合平衡', ok && stack.length === 0, 'stack=' + stack.join(','));

  console.log('\n通过 ' + pass + '/' + total);
  process.exit(pass === total ? 0 : 1);
})();
