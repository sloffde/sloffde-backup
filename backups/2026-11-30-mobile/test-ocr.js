// 图片 / 扫描版 PDF 识题：OCR 分支与模型选择
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const quizJs = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');

// 解析区：var LETTERS → async function blobToText（含本地整理逻辑）
const parsePart = quizJs.slice(quizJs.indexOf('  var LETTERS ='), quizJs.indexOf('  async function blobToText'));
// OCR 区：视觉识题注释 → parseAIOutput 之前
const ocrStart = quizJs.indexOf('  // ---------- 图片 / 扫描版 PDF 识题');
const ocrPart = quizJs.slice(ocrStart, quizJs.indexOf('  function parseAIOutput(raw) {'));

const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', url: 'https://example.com/' });
const { window } = dom;
const doc = window.document;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}

// canvas 打桩（jsdom 无 canvas 实现）
const origCreate = doc.createElement.bind(doc);
doc.createElement = function (tag) {
  if (String(tag).toLowerCase() === 'canvas') {
    return {
      width: 0, height: 0,
      getContext: function () { return { fillStyle: '', fillRect: function () {}, drawImage: function () {} }; },
      toDataURL: function () { return 'data:image/jpeg;base64,FAKEJPEG'; }
    };
  }
  return origCreate(tag);
};
window.createImageBitmap = async function () { return { width: 2400, height: 3200, close: function () {} }; };
window.URL.createObjectURL = function () { return 'blob:fake'; };
window.URL.revokeObjectURL = function () {};

window.__modelList = [
  { id: 'auto', supportsImages: true, enabled: true },
  { id: 'text-only', supportsImages: false, enabled: true },
  { id: 'vision-b', supportsImages: true, enabled: true }
];
window.__asked = []; window.__lastContent = null; window.__lastSystem = '';

window.eval(parsePart + '\n' + ocrPart + `
  var cloud = {
    llm: {
      models: { list: async function () { return __models(); } },
      chat: { completions: { create: function () {} } }
    }
  };
  async function askModel(model, sys, content, temp) {
    window.__asked.push(model);
    window.__lastContent = content; window.__lastSystem = sys;
    if (model === 'vision-b' || model === 'auto') return '1. 测试题干\\nA. 甲\\nB. 乙\\n答案：A';
    var e = new Error('not granted'); e.error = { code: 'model_not_granted' }; throw e;
  }
  window.__api = {
    isImageName: isImageName, visionModelCandidates: visionModelCandidates,
    askVision: askVision, blobToDocument: blobToDocument, blobToJpegDataUrl: blobToJpegDataUrl,
    setModels: function (l) { window.__modelList = l; },
    setAsk: function (fn) { askModel = fn; },
    asked: function () { return window.__asked; },
    lastContent: function () { return window.__lastContent; },
    lastSystem: function () { return window.__lastSystem; },
    cleanQuestions: cleanQuestions, dedupeQuestions: dedupeQuestions,
    splitStemAnswers: splitStemAnswers, qFingerprint: qFingerprint, typeOf: typeOf
  };
  function __models() { return window.__modelList; }
  // 片段外依赖（真实环境由 quiz.js 提供）
  async function blobToText(blob, name) {
    if (/\.pdf$/i.test(String(name))) return '';
    return await blob.text();
  }
  async function pdfText(buf) { return window.__pdfText || ''; }
`);

const api = window.__api;

(async () => {
  console.log('[1] 图片扩展名判断');
  ['a.png', 'b.JPG', 'c.jpeg', 'd.webp', 'e.gif', 'f.bmp', 'g.tif'].forEach(function (n) {
    check('识别 ' + n + ' 为图片', api.isImageName(n) === true);
  });
  ['a.pdf', 'b.docx', 'c.md', 'd.txt'].forEach(function (n) {
    check(n + ' 不当作图片', api.isImageName(n) === false);
  });

  console.log('\n[2] 视觉模型筛选');
  let ids = await api.visionModelCandidates();
  check('auto 排在最前', ids[0] === 'auto', ids.join(','));
  check('过滤掉不支持图片的模型', ids.indexOf('text-only') < 0, ids.join(','));
  check('保留其它视觉模型', ids.indexOf('vision-b') >= 0, ids.join(','));

  console.log('\n[3] askVision 请求结构');
  api.setAsk(async function (model, sys, content) {
    window.__asked.push(model); window.__lastContent = content; window.__lastSystem = sys;
    return '1. 题干\nA. 甲\nB. 乙\nC. 丙\nD. 丁';
  });
  const out = await api.askVision('data:image/jpeg;base64,ABC', '请转录第 2 页');
  check('返回文本', /题干/.test(out));
  check('content 是数组（多模态）', Array.isArray(api.lastContent()));
  check('含 text 片段', api.lastContent()[0] && api.lastContent()[0].type === 'text');
  check('含 image_url 片段', api.lastContent()[1] && api.lastContent()[1].type === 'image_url');
  check('image_url 带 data URL', /^data:image\/jpeg;base64,/.test(api.lastContent()[1].image_url.url));
  check('系统提示要求转录不答题', /转录/.test(api.lastSystem()) && /不要作答/.test(api.lastSystem()));
  check('沿用调用方给的提示', /第 2 页/.test(api.lastContent()[0].text));

  console.log('\n[4] 模型不可用时自动回退');
  window.__asked = [];
  api.setAsk(async function (model, sys, content) {
    window.__asked.push(model);
    if (model === 'auto') { const e = new Error('x'); e.error = { code: 'model_not_granted' }; throw e; }
    return '1. 回退成功';
  });
  const out2 = await api.askVision('data:image/jpeg;base64,ABC');
  check('第一个模型失败后继续尝试', window.__asked.length >= 2, window.__asked.join(','));
  check('最终拿到内容', /回退成功/.test(out2));

  console.log('\n[5] 图片压缩');
  const dataUrl = await api.blobToJpegDataUrl(new window.Blob(['x'], { type: 'image/png' }));
  check('输出 JPEG data URL', /^data:image\/jpeg;base64,/.test(dataUrl), dataUrl.slice(0, 40));

  console.log('\n[6] blobToDocument 分流');
  const steps = [];
  const mdDoc = await api.blobToDocument(new window.Blob(['# 标题'], { type: 'text/markdown' }), 'a.md', function (s) { steps.push(s); });
  check('md 走文字模式', mdDoc.mode === 'text', mdDoc.mode);
  check('md 内容正确', /标题/.test(mdDoc.text), mdDoc.text);
  check('有进度回调', steps.length >= 1, JSON.stringify(steps));

  api.setAsk(async function () { return '1. 图片题目\nA. 甲\nB. 乙'; });
  const imgDoc = await api.blobToDocument(new window.Blob(['x'], { type: 'image/png' }), 'p.png');
  check('图片走 OCR 模式', imgDoc.mode === 'ocr', imgDoc.mode);
  check('图片识别结果进入 text', /图片题目/.test(imgDoc.text), imgDoc.text);

  console.log('\n[7] 扫描版 PDF 逐页识别');
  window.pdfjsLib = {
    GlobalWorkerOptions: {},
    getDocument: function () {
      return {
        promise: Promise.resolve({
          numPages: 3,
          getPage: async function () {
            return {
              getViewport: function () { return { width: 800, height: 1100 }; },
              render: function () { return { promise: Promise.resolve() }; }
            };
          }
        })
      };
    }
  };
  window.__asked = [];
  api.setAsk(async function (model, sys, content) {
    window.__asked.push({ model: model, hint: content && content[0] && content[0].text });
    return '1. 扫描页题目\nA. 甲\nB. 乙';
  });
  window.__pdfText = '';
  const scanDoc = await api.blobToDocument(new window.Blob(['%PDF'], { type: 'application/pdf' }), 'scan.pdf', function () {});
  check('无文字层的 PDF 走 OCR', scanDoc.mode === 'ocr', scanDoc.mode);
  check('识别页数 = 3', scanDoc.pages === 3, scanDoc.pages);
  check('每页调用一次视觉模型', window.__asked.length === 3, window.__asked.length);
  check('提示里带页码', /第 2 页/.test(window.__asked[1].hint), window.__asked[1].hint);
  check('结果按页拼接', /扫描页题目/.test(scanDoc.text));

  window.__pdfText = '这是一段足够长的PDF文字层内容，用来验证有文字时不会调用视觉模型。'.repeat(6);
  window.__asked = [];
  const textPdf = await api.blobToDocument(new window.Blob(['%PDF'], { type: 'application/pdf' }), 'text.pdf', function () {});
  check('有文字层的 PDF 走文本模式', textPdf.mode === 'text', textPdf.mode);
  check('有文字层时不调用视觉模型', window.__asked.length === 0, window.__asked.length);

  console.log('\n[8] 本地整理：清理 / 去重 / 拆分');
  const list = [
    { type: 'single', stem: '1. 下列属于面颅骨的是', options: [{ letter: 'A', text: 'A. 额骨 √' }, { letter: 'B', text: '顶骨' }], answer: 'b', explain: '', refAnswer: '' },
    { type: 'single', stem: '下列属于面颅骨的是', options: [{ letter: 'A', text: '额骨' }, { letter: 'B', text: '顶骨' }], answer: '', explain: '额骨属于脑颅骨', refAnswer: '' },
    { type: 'short', stem: '简述肝门静脉的组成 答：由肠系膜上静脉与脾静脉汇合而成', options: [], answer: '', explain: '', refAnswer: '' }
  ];
  const cr = api.cleanQuestions(list);
  check('清理：题干去掉题号', list[0].stem === '下列属于面颅骨的是', list[0].stem);
  check('清理：选项去前缀与勾', list[0].options[0].text === '额骨', list[0].options[0].text);
  check('清理：答案统一大写', list[0].answer === 'B', list[0].answer);
  check('清理：报告改动数', cr.changed >= 1, cr.changed);

  const dr = api.dedupeQuestions(list);
  check('去重：合并同一题', dr.removed === 1, dr.removed);
  check('去重后剩 2 题', list.length === 2, list.length);
  check('去重：补上原来空着的解析', /脑颅骨/.test(list[0].explain), list[0].explain);

  const sr = api.splitStemAnswers(list);
  check('拆分：题干里的答案被分离', sr.changed === 1, sr.changed);
  check('拆分：题干只剩问题', !/答：/.test(list[1].stem), list[1].stem);
  check('拆分：答案进入参考答案', /肠系膜上静脉/.test(list[1].refAnswer), list[1].refAnswer);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
