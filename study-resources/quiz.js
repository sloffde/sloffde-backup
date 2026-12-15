(function () {
  'use strict';

  var appRoot = document.getElementById('quiz-app');
  var modalRoot = document.getElementById('modal-root');
  var toastRoot = document.getElementById('toast-root');
  var userArea = document.getElementById('user-area');

  if (!window.WorkBuddyCloud || !window.APP_PUBLIC_CONFIG) {
    appRoot.innerHTML = '<div class="state-block"><div class="big">!</div><h3>组件加载失败</h3><p>请检查网络后刷新页面。</p></div>';
    return;
  }
  var cfg = window.APP_PUBLIC_CONFIG;
  var cloud = (window.AppAuth && window.AppAuth.cloud) ? window.AppAuth.cloud : WorkBuddyCloud.createWorkBuddyCloud({
    endpoint: cfg.endpoint, oauthRelayBaseUrl: cfg.oauthRelayBaseUrl, publishableKey: cfg.publishableKey
  });
  // 登录用户的错题会防抖同步到云端（游客仍只存本机）
  if (window.WrongBook && window.WrongBook.attachCloud) window.WrongBook.attachCloud(cloud);

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  // 题型：single 单选 / multi 多选 / tf 判断 / short 问答（主观题）
  var TYPE_LABEL = { single: '单选题', multi: '多选题', tf: '判断题', short: '问答题' };
  function tfOptions() { return [{ letter: 'A', text: '正确' }, { letter: 'B', text: '错误' }]; }
  function isObjective(q) { return !!q && q.type !== 'short'; }
  function typeOf(q) {
    if (q.type) return q.type;
    if (!q.options || q.options.length < 2) return 'short';
    return String(q.answer || '').length > 1 ? 'multi' : 'single';
  }
  var params = new URLSearchParams(location.search);
  var resourceId = params.get('id') || '';
  var isPreview = params.get('preview') === '1'; // 从资料预览页跳过来的入口
  var privateFileId = params.get('pf') || '';  // 私密文件模式（我的文件 → 识题）
  function shareHref(path) {
    var sc = (window.APP_PUBLIC_CONFIG || {}).shareCode || '';
    if (!sc) return path;
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(sc);
  }

  var state = {
    session: null,
    resource: null,
    questions: [],
    title: '',
    mode: 'loading', // loading | review | quiz | result | error
    index: 0,
    selections: {},
    submitted: {},
    shortAnswers: {},
    bankId: null,
    bank: null,
    privateFile: null,
    aiState: {},
    aiBusy: false,
    aiCalls: 0,
    cloudReady: false,
    wrongUid: 'guest',
    favs: {},
    favGroups: [],
    favPick: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function errMessage(e, fallback) { return (e && (e.message || e.detail)) || fallback || '操作失败，请重试'; }
  // AI、上传与编辑需要登录；答题和下载对所有访问者开放
  function needLogin(msg) {
    if (state.session) return true;
    toast(msg || '请先登录后再使用此功能', 'err');
    openLogin();
    return false;
  }
  // 题库维护（上传识别 / 编辑 / AI / 保存云端）需要 admin 或 manager；
  // 私密文件的主人可以为自己的文件生成并保存私密题库
  function canMaintain() {
    return !!(state.session && window.AppAuth && window.AppAuth.canEdit());
  }
  function canMaintainHere() {
    if (canMaintain()) return true;
    return !!(state.privateFile && state.session && String(state.privateFile.owner_id || "") === String(state.session.user.id));
  }
  function needMaintain(msg) {
    if (canMaintainHere()) return true;
    if (!state.session) { toast("请先登录后再使用此功能", "err"); openLogin(); return false; }
    toast(msg || "题库由管理员或学生会维护，如需补充请提交「反馈建议」", "err");
    return false;
  }
  function toast(msg, type) {
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(function () { el.remove(); }, 4000);
  }
  function showModal(html) {
    modalRoot.innerHTML = '<div class="modal-backdrop" data-qaction="backdrop"><div class="modal">' + html + '</div></div>';
  }
  function closeModal() { modalRoot.innerHTML = ''; }
  function modalHead(title) {
    return '<div class="modal-head"><h2>' + esc(title) + '</h2><button class="modal-close" data-qaction="close-modal">×</button></div>';
  }

  // ---------- 文档识别 ----------
  function normalize(raw) {
    return String(raw || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
      .replace(/[Ａ-Ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/[ａ-ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/．/g, '.').replace(/\t/g, ' ');
  }
  function matchQuestionStart(line) {
    var src = String(line || '').replace(/^#{1,6}\s*/, '').replace(/^\*{1,2}\s*/, '').trim();
    var m;
    var withStem = [
      /^(\d{1,3})\s*[\.、\)）:：]\s*(.+)$/,
      /^[（(](\d{1,3})[)）]\s*(.+)$/,
      /^[\[【](\d{1,3})[\]】]\s*(.+)$/,
      /^第\s*(\d{1,3})\s*题\s*[:：\.、]?\s*(.+)$/,
      /^(?:Question|Q)\s*(\d{1,3})\s*[:：\.、]?\s*(.+)$/i
    ];
    for (var i = 0; i < withStem.length; i++) {
      m = src.match(withStem[i]);
      if (m && m[2].trim().length >= 2) return { no: m[1], stem: m[2].trim() };
    }
    // 题号单独一行，题干在下一行
    m = src.match(/^(\d{1,3})\s*[\.、\)）:：]?$/) ||
        src.match(/^第\s*(\d{1,3})\s*题\s*[:：]?$/) ||
        src.match(/^[（(\[【](\d{1,3})[)）\]】]\s*$/);
    if (m) return { no: m[1], stem: '' };
    return null;
  }
  // 找出一行里所有选项标记（支持 A. / A、 / （A） / [A] / A: 及小写，行内多个选项）
  // 关键：标记必须“像选项”——字母后紧跟分隔符，或字母被括号包住；避免把题干里的 "A型题" 当成选项。
  function optionMarks(line) {
    var src = String(line || '').replace(/^\s*(?:\[[ xX]\]|[（(]\s*[xX✓√]\s*[)）]|[□☑✓√])\s*/, '');
    var marks = [], m;
    var re = /(?:^|[\s，,;；])(?:[(（\[【]\s*([A-Ha-h])\s*[)）\]】]\s*[\.、\)）:：]?|([A-Ha-h])\s*[\.、\)）:：])\s*/g;
    while ((m = re.exec(src)) !== null) {
      var letter = (m[1] || m[2] || '').toUpperCase();
      if (!letter) continue;
      marks.push({ letter: letter, start: m.index, end: re.lastIndex });
    }
    var seen = {}, out = [];
    marks.forEach(function (mk) { if (!seen[mk.letter]) { seen[mk.letter] = 1; out.push(mk); } });
    return { src: src, marks: out };
  }
  // 判断一个标记序列是否“成组”：字母按 A、B、C 连续或接近连续，且在前 8 个字母内
  function marksAreGrouped(marks) {
    if (marks.length < 2) return false;
    var idx = marks.map(function (m) { return LETTERS.indexOf(m.letter); });
    if (idx[0] > 2) return false; // 通常从 A 或 B 开始
    var ok = 0;
    for (var i = 1; i < idx.length; i++) if (idx[i] > idx[i - 1] && idx[i] - idx[i - 1] <= 2) ok++;
    return ok >= Math.floor(idx.length * 0.6);
  }
  function parseOptions(line) {
    var info = optionMarks(line), src = info.src, marks = info.marks, opts = [], m;
    if (!marks.length) {
      m = src.match(/^([A-Ha-h])\s+(.{2,})$/);
      if (m) return [{ letter: m[1].toUpperCase(), text: m[2].trim() }];
      return opts;
    }
    // 若标记杂乱（题干里出现了零散字母），只保留成组的连续标记
    if (!marksAreGrouped(marks)) marks = marks.slice(0, 1);
    marks.forEach(function (mk, i) {
      var end = i + 1 < marks.length ? marks[i + 1].start : src.length;
      var t = src.slice(mk.end, end).trim().replace(/\s{2,}/g, ' ').replace(/[\s，,;；]+$/, '');
      if (t) opts.push({ letter: mk.letter, text: t });
    });
    return opts;
  }
  // 把一行按题干 + 内嵌选项拆开；返回 null 表示没有内嵌选项组
  function splitStemAndOptions(line) {
    var info = optionMarks(line), src = info.src, marks = info.marks;
    if (marks.length < 2 || !marksAreGrouped(marks)) return null;
    var stem = src.slice(0, marks[0].start).trim();
    if (stem.replace(/\s/g, '').length < 2) return null;
    var inner = src.slice(marks[0].start);
    var inOpts = parseOptions(inner);
    if (inOpts.length < 2) return null;
    return { stem: stem, options: inOpts };
  }
  function extractAnswerKey(text) {
    var key = {};
    text.split('\n').forEach(function (line) {
      var m = line.match(/(?:参考答案|答案汇总|答案表|答案)[：:]?\s*(.*)$/);
      if (!m || !/\d/.test(m[1])) return;
      (m[1].match(/\d{1,3}\s*[\.、：:、\)）]?\s*[A-Ha-h]{1,4}/g) || []).forEach(function (p) {
        var pm = p.match(/(\d{1,3})\s*[\.、：:、\)）]?\s*([A-Ha-h]{1,4})/);
        if (pm) key[pm[1]] = pm[2].toUpperCase();
      });
    });
    return key;
  }
  // 行内答案：答案：B / 【答案】ABD / 正确答案 C / 答案: B
  function parseAnswerOfLine(line) {
    var m = line.match(/[【\[]\s*(?:参考答案|正确答案|答案)\s*[】\]]\s*[:：]?\s*([A-Ha-h]{1,8})(?![\u4e00-\u9fa5A-Za-z])/i);
    if (m) return m[1].toUpperCase();
    m = line.match(/(?:参考答案|正确答案|答案)\s*[:：]?\s*([A-Ha-h]{1,8})(?![\u4e00-\u9fa5A-Za-z])/i);
    return m ? m[1].toUpperCase() : '';
  }
  // 解析标记：【解析】xxx / 答案解析：xxx / 解析 xxx / 【解析】（正文在下一段）
  function explainMark(line) {
    var s = String(line || '').trim();
    if (!s) return null;
    var m = s.match(/^[【\[]\s*(?:答案|试题)?(?:解析|详解|分析|说明)\s*[】\]]\s*[:：]?\s*([\s\S]*)$/);
    if (m) return { text: m[1].trim() };
    m = s.match(/^(?:答案|试题)?(?:解析|详解|试题解析|考点解析)\s*[:：]\s*([\s\S]*)$/);
    if (m) return { text: m[1].trim() };
    m = s.match(/^(?:答案|试题)?(?:解析|详解)\s+([\s\S]{4,})$/);
    if (m) return { text: m[1].trim() };
    m = s.match(/^(?:说明|解释)\s*[:：]\s*([\s\S]*)$/);
    return m ? { text: m[1].trim() } : null;
  }
  // 行内解析（不要求行首）：答案：C【解析】xxx
  function inlineExplain(line) {
    var s = String(line || '');
    var m = s.match(/[【\[]\s*(?:答案|试题)?(?:解析|详解|分析)\s*[】\]]\s*[:：]?\s*([\s\S]+)$/);
    if (m) return m[1].trim();
    m = s.match(/(?:答案解析|详解|解析)\s*[:：]\s*([\s\S]+)$/);
    return m ? m[1].trim() : '';
  }
  function parseExplainOfLine(line) { var r = explainMark(line); return r ? r.text : ''; }
  // 选项尾部的正确/错误标记：A. 顶骨 √ / B. 蝶骨（√）/ C. 下颌骨【×】
  var MARK_TRUE = '√✓✔☑✅';
  var MARK_FALSE = '×✗✘☒❌';
  function stripOptionMark(text) {
    var t = String(text == null ? '' : text).replace(/[\s　]+$/, '');
    var correct = false, negative = false, m, guard = 0;
    var re = /[\s　]*[（(【\[［]?\s*([√✓✔☑✅×✗✘☒❌])\s*[）)】\]］]?\s*$/;
    while ((m = t.match(re)) && guard++ < 3) {
      if (MARK_TRUE.indexOf(m[1]) >= 0) correct = true; else negative = true;
      t = t.slice(0, m.index).replace(/[\s　]+$/, '');
    }
    return { text: t, correct: correct && !negative, negative: negative };
  }
  function parseGinkgoMcqs(text) {
    var out = [];
    text.split(/\n---+\n|(?=^## )/m).forEach(function (block) {
      if (block.indexOf('## mcqs') < 0) return;
      var cur = null;
      block.split('\n').forEach(function (line) {
        if (/^##\s/.test(line)) return;
        var top = line.match(/^-\s+(?!\[)(.+)$/);
        var sub = line.match(/^\s{2,}-\s+(?:\[([ xX])\]\s*)?(.+)$/);
        if (top) {
          cur = { stem: top[1].trim(), options: [], answer: '', explain: '' };
          out.push(cur);
        } else if (cur && /^\s{2,}-\s*(?:解析|说明|答案解析)\s*[:：]\s*(.+)$/.test(line)) {
          cur.explain = line.replace(/^\s{2,}-\s*(?:解析|说明|答案解析)\s*[:：]\s*/, '');
        } else if (sub && cur) {
          var letter = LETTERS[cur.options.length] || '?';
          cur.options.push({ letter: letter, text: sub[2].trim() });
          if (/[xX]/.test(sub[1] || '')) cur.answer += letter;
        }
      });
    });
    return out.filter(function (q) { return q.options.length >= 2 && q.answer; });
  }
  // 题型小节标题：一、判断题 / 二、简答题 / A1型题 …（标题行一般很短，且不以句号结尾）
  function matchSectionHint(line) {
    var t = String(line || '').replace(/[\s　]/g, '').replace(/^#{1,6}/, '');
    if (!t || t.length > 26) return '';
    if (/[。？?]$/.test(t)) return '';
    if (/判断/.test(t)) return 'tf';
    if (/(简答|问答|论述|名词解释|病例分析|案例分析|思考题|填空)/.test(t)) return 'short';
    if (/(多项选择|多选题|X型题|不定项)/.test(t)) return 'multi';
    if (/(单项选择|单选题|A1型|A2型|A3型|A4型|最佳选择)/i.test(t)) return 'single';
    return '';
  }
  // 判断题答案：√ / × / 对 / 错 / 正确 / 错误 / 是 / 否 / T / F
  function tfLetter(word) {
    var v = String(word || '').trim();
    if (!v) return '';
    if (/^(√|✓|☑|对|正确|是|T|true)$/i.test(v)) return 'A';
    if (/^(×|✗|✘|☒|错|错误|否|F|false)$/i.test(v)) return 'B';
    return '';
  }
  function parseTFAnswer(line) {
    var s = String(line || '');
    var m = s.match(/(?:参考答案|正确答案|答案|判断)\s*[:：]?\s*(√|✓|☑|×|✗|✘|☒|对|错|正确|错误|是|否|T|F)(?![\u4e00-\u9fa5A-Za-z])/i);
    if (m) return tfLetter(m[1]);
    m = s.trim().match(/^[（(]?\s*(√|✓|☑|×|✗|✘|☒)\s*[)）]?$/);
    return m ? tfLetter(m[1]) : '';
  }
  // 题干末尾的（√）/（×）/（　）——判断题的典型写法
  function splitStemTF(stem) {
    var s = String(stem || '');
    var m = s.match(/[（(]\s*(√|✓|☑|×|✗|✘|☒|对|错|正确|错误|是|否)?\s*[)）]\s*$/);
    if (!m) return null;
    return { stem: s.slice(0, m.index).trim(), answer: m[1] ? tfLetter(m[1]) : '' };
  }

  // ---------- 非题目内容剔除（标题 / 使用说明 / 注意事项 / 附录 / 页码 / 得分栏） ----------
  var PARSER_VERSION = 'r11';
  var NOISE_HEAD = /^(使用说明|使用指南|操作说明|注意事项|考生须知|答题须知|考试说明|答题说明|试卷说明|命题说明|评分标准|评分细则|得分|评卷人|复核人|密封线|姓名\s*[:：]|学号\s*[:：]|班级\s*[:：]|专业\s*[:：]|年级\s*[:：]|考试时间|考试科目|考试方式|总分|题号\b|答案请|请将答案|本试卷|本卷共|本卷|本套|本题库|题目来源|资料来源|试题来源|内容来源|本大题共)/;
  var NOISE_ANY = /(答题卡|答题纸|密封线内|共\s*\d+\s*页|第\s*\d+\s*页|满分\s*\d+\s*分|考试时间\s*\d+\s*分钟|分值\s*[:：]?\s*\d+)/;
  var APPENDIX_HEAD = /^(附[：:录]?|附录|附表|附件|后记|致谢|参考文献|参考书目|版权声明)/;
  var TITLE_WORD = /(试卷|试题|真题|模拟题|期末|期中|单元测试|阶段测试|复习题|练习题|习题集|题库|讲义|笔记|考试)/;
  function isNoiseLine(line) {
    var t = String(line || '').trim();
    if (!t) return false;
    if (NOISE_ANY.test(t)) return true;
    // 短行以说明类词开头才算噪声，避免把题干里的“请说明…”误删
    if (NOISE_HEAD.test(t) && t.length <= 60) return true;
    return false;
  }
  // ---------- 结构化判定：一段文字到底是不是「题目」 ----------
  // 题目特征（任一成立）：有选项 / 有答案 / 是疑问句 / 以作答动词开头 / 病例描述 / 短标题式题干
  // 说明、来源、编写原则、选项分布等「非题目内容」通常：无选项、无答案、无疑问、冗长、含冒号且冒号后长
  var ASK_VERB = /^(简述|简答|问答|试述|试论|论述|叙述|阐述|说明|比较|举例|分析|解释|何谓|何者|什么是|名词解释|请|如何|为什么|判断|填空|改正|计算|病例|患者)/;
  function looksLikeShortStem(stem) {
    var t = String(stem || '').replace(/\s+/g, '');
    if (!t) return false;
    if (/[？?]/.test(t)) return true;                       // 疑问句
    if (ASK_VERB.test(t)) return true;                       // 作答动词开头
    if (/(患者|病人|患儿)[，,]?\s*[男女]?\s*\d{0,3}\s*岁?/.test(t)) return true; // 病例题干
    if (t.length > 60) return false;                         // 长说明：不是题目
    if (/[:：]/.test(t)) {                                   // 「标题：说明性长正文」→ 不是题目
      var after = t.split(/[:：]/).slice(1).join('');
      return after.replace(/[，。、；;]/g, '').length <= 12;
    }
    // 以句号结尾且含多个逗号/分号的，是一段陈述句（说明），不是题干
    if (/[。]$/.test(t) && (t.match(/[，,；;]/g) || []).length >= 2) return false;
    return true;                                             // 短标题式题干（如「肾单位的组成」）
  }

  // 试卷元信息段落（带题号却其实是说明/来源/统计）：如「1. 本卷题目来源：……共 39 道单项选择题。」
  var META_STEM = /(本卷|本试卷|本套|本题库|题量|题目来源|资料来源|试题来源|内容来源|来源[:：]|共\s*\d+\s*[道个]\s*(题|单项?选择|多项?选择|选择|简答|问答|名词解释|判断|填空|论述|病例|案例)|\d+\s*[道个]\s*(单项?选择|多项?选择|选择|简答|问答|名词解释|判断|填空|论述|病例|案例)|分值|总分|每题\s*\d+\s*分|\d+\s*[×x*]\s*\d+|去重|仅供|版权|声明|免责|留待|评论区)/;
  function isMetaStem(stem) {
    var t = String(stem || '').replace(/\s+/g, '');
    if (t.length < 12) return false;
    if (/[？?]$/.test(t)) return false;                 // 真正的提问
    if (/^(简述|试述|论述|叙述|阐述|说明|比较|举例|分析|何谓|什么是|何者|请|如何|为什么|试论|名词解释)/.test(t)) return false;
    return META_STEM.test(t);
  }

  function isTitleLine(line) {
    var t = String(line || '').replace(/[\s　]/g, '');
    if (t.length < 4 || t.length > 30) return false;
    if (/[。？?！!，,；;]$/.test(t)) return false;
    if (matchQuestionStart(line)) return false;
    if (matchSectionHint(line)) return false;
    if (shortAnswerMark(line)) return false;
    if (optionMarks(line).marks.length) return false;
    return TITLE_WORD.test(t);
  }

  // ---------- 主观题（问答/名词解释/病例分析）的题干与答案分离 ----------
  // 答案标记：参考答案：/ 答：/ 【答案】/ 答案要点：/ 解析：
  var SHORT_TOKENS = ['参考答案', '正确答案', '标准答案', '答案要点', '答题要点', '答案解析', '答案', '解答', '答', '要点', '评分标准', '解析', '分析', '说明'];
  function tokenKind(tok) {
    var t = String(tok || '').replace(/[\s　]/g, '');
    if (/^(解析|答案解析|分析|说明)$/.test(t)) return 'exp';
    return 'ans';
  }
  function shortAnswerMark(line) {
    var s = String(line || '').trim();
    if (!s || s.length > 400) return null;
    var m = s.match(/^[【\[［]\s*([^】\]］]{1,12})\s*[】\]］]\s*[:：]?\s*([\s\S]*)$/);
    if (m) {
      var k = m[1].replace(/[\s　]/g, '');
      if (/^(参考)?(答案|解答|答)(要点)?$/.test(k)) return { kind: 'ans', text: m[2].trim() };
      if (/^(答案)?(解析|分析|说明)$/.test(k)) return { kind: 'exp', text: m[2].trim() };
      return null;
    }
    m = s.match(new RegExp('^(' + SHORT_TOKENS.join('|') + ')\\s*[:：]\\s*([\\s\\S]*)$'));
    if (m) return { kind: tokenKind(m[1]), text: m[2].trim() };
    m = s.match(new RegExp('^(' + SHORT_TOKENS.join('|') + ')\\s*$'));
    if (m) return { kind: tokenKind(m[1]), text: '' };
    return null;
  }
  // 题干同一行写了答案：1. 简述xxx 答：yyy / 参考答案：yyy
  function splitInlineAnswer(text) {
    var s = String(text || '');
    var m = s.match(/[\s　]*[【\[(（]?\s*(?:参考)?(?:答案|解答|答)\s*[】\])）]?\s*[:：]\s*/);
    if (!m || m.index < 6) return null;
    var stem = s.slice(0, m.index).trim().replace(/[，,、；;]$/, '');
    var ans = s.slice(m.index + m[0].length).trim().replace(/^[）)]\s*/, '');
    if (!stem || !ans) return null;
    return { stem: stem, answer: ans };
  }
  // ---------- 题目整理（纯本地规则，不调用 AI） ----------
  var PID_RE = /^[\s　]*[（(【\[]?\s*\d{1,3}\s*[.、)）:：】\]]\s*/;      // 开头题号：1. / (2) / 3、
  var OPT_PREFIX_RE = /^[\s　]*[A-Ha-hＡ-Ｈ]\s*[.、)）:：．]\s*/;        // 选项前缀：A. / B、/ C）

  function toHalfWidthLetters(text) {
    return String(text == null ? '' : text).replace(/[Ａ-Ｈａ-ｈ]/g, function (c) {
      var code = c.charCodeAt(0);
      return String.fromCharCode(code >= 0xFF21 ? code - 0xFF21 + 65 : code - 0xFF41 + 97);
    });
  }

  // 题干清理：去首尾空白、压缩空格、去开头题号、去行尾多余标点
  function cleanStemText(raw) {
    var t = String(raw == null ? '' : raw).replace(/\u00a0/g, ' ').replace(/[\t]+/g, ' ');
    t = t.split('\n').map(function (l) { return l.replace(/[ \u3000]{2,}/g, ' ').replace(/[ \u3000]+$/, ''); }).join('\n');
    t = t.trim();
    var stripped = t.replace(PID_RE, '');
    if (stripped.length >= 4) t = stripped.trim();   // 「1. 下列…」→「下列…」；太短就别剥
    return t;
  }

  // 选项清理：去编号前缀、去尾部 √/× 标记、压缩空格
  function cleanOptionText(raw) {
    var t = String(raw == null ? '' : raw).replace(/\u00a0/g, ' ').trim();
    t = t.replace(OPT_PREFIX_RE, '').trim();
    t = stripOptionMark(t).text;
    return t.replace(/[ \u3000]{2,}/g, ' ').trim();
  }

  function normalizeAnswerKey(raw) {
    return toHalfWidthLetters(String(raw == null ? '' : raw).toUpperCase())
      .replace(/[^A-H]/g, '').split('')
      .filter(function (c, i, a) { return a.indexOf(c) === i; })
      .sort().join('');
  }

  function stemFingerprint(stem) {
    return String(stem || '').replace(/[\s　]+/g, '').replace(/[，,。.；;：:、！!？?（）()【】\[\]"'“”‘’]/g, '');
  }

  // 判定两条题是否重复：题干一致且选项集合一致（顺序无关）
  function qFingerprint(q) {
    var opts = (q.options || []).map(function (o) { return stemFingerprint(o.text); })
      .filter(Boolean).sort().join('|');
    return stemFingerprint(q.stem) + '##' + opts;
  }

  // 整理第一步：标准化所有题干、选项、答案
  function cleanQuestions(list) {
    var changed = 0;
    (list || []).forEach(function (q) {
      var before = [q.stem, q.answer, (q.options || []).map(function (o) { return o.text; }).join('|')].join('~');
      q.stem = cleanStemText(q.stem);
      (q.options || []).forEach(function (o) { o.text = cleanOptionText(o.text); });
      if (q.type !== 'short') q.answer = normalizeAnswerKey(q.answer);
      var after = [q.stem, q.answer, (q.options || []).map(function (o) { return o.text; }).join('|')].join('~');
      if (before !== after) changed++;
    });
    return { changed: changed };
  }

  // 整理第二步：合并重复题（题干 + 选项都相同）
  function dedupeQuestions(list) {
    var map = {}, out = [], removed = 0, merged = 0;
    (list || []).forEach(function (q) {
      var fp = qFingerprint(q);
      if (!fp.replace(/#/g, '')) { out.push(q); return; }
      var hit = map[fp];
      if (!hit) { map[fp] = q; out.push(q); return; }
      removed++;
      // 合并时保留信息更全的那条：答案、解析、参考答案分别补空
      var keep = hit, drop = q;
      if (!keep.answer && drop.answer) { keep.answer = drop.answer; merged++; }
      if (!keep.refAnswer && drop.refAnswer) { keep.refAnswer = drop.refAnswer; merged++; }
      if (!keep.explain && drop.explain) { keep.explain = drop.explain; merged++; }
      if ((drop.explain || '').length > (keep.explain || '').length) { keep.explain = drop.explain; merged++; }
      if (drop.aiFilled) keep.aiFilled = true;
      if (drop.options.length > keep.options.length) keep.options = drop.options;
    });
    list.length = 0;
    out.forEach(function (q) { list.push(q); });
    return { removed: removed, merged: merged, left: list.length };
  }

  // 整理第三步：把混在题干里的「答案：…」拆到参考答案
  function splitStemAnswers(list) {
    var changed = 0;
    (list || []).forEach(function (q) {
      if (!q.stem) return;
      var hit = splitInlineAnswer(q.stem);
      if (!hit) return;
      q.stem = hit.stem;
      if (q.type === 'short') {
        if (!q.refAnswer) q.refAnswer = hit.answer;
        else if (q.refAnswer.indexOf(hit.answer) < 0) q.refAnswer = hit.answer + '\n' + q.refAnswer;
      } else if (!q.answer) {
        var key = normalizeAnswerKey(hit.answer);
        if (key) q.answer = key;
        else if (!q.explain) q.explain = hit.answer;
      } else if (!q.explain) {
        q.explain = hit.answer;
      }
      changed++;
    });
    return { changed: changed };
  }

  // 文末统一的「参考答案」区：1. xxx  2. xxx（也支持 1.A 2.B）
  function extractAnswerSection(lines) {
    for (var i = 0; i < lines.length; i++) {
      var t = String(lines[i] || '').replace(/[（(][^()（）]*[)）]/g, '').replace(/[\s　:：、.]/g, '');
      if (!/^[【\[]?附?[:：]?(参考答案|标准答案|答案与解析|参考答案与解析|参考答案及解析|答案|答案速查)[】\]]?$/.test(t)) continue;
      var body = lines.slice(i + 1);
      var firstItem = '';
      for (var fi = 0; fi < body.length; fi++) { if (String(body[fi]).trim()) { firstItem = body[fi].trim(); break; } }
      // 题内答案的分点作答：（1）（2）… / ①②… 不是文末答案区
      if (/^[（(]\s*\d{1,2}\s*[)）]/.test(firstItem)) continue;
      if (/^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/.test(firstItem)) continue;
      // 答案区里不会再有选项行（A. xxx），有就说明这是某题的答案
      if (body.some(function (l) { return /^[A-Ha-h]\s*[\.、\)）:：]\s*\S/.test(l); })) continue;
      var numbered = body.filter(function (l) { return /^[（(\[【]?\d{1,3}\s*[\.、\)）:：]/.test(l); });
      if (numbered.length < 2) continue;
      // 答案项比题目还多，说明把分点当成答案项了
      var qBefore = 0;
      for (var qi = 0; qi < i; qi++) if (matchQuestionStart(lines[qi])) qBefore++;
      if (numbered.length > qBefore) continue;
      var out = { startIndex: i, letters: {}, texts: {} };
      var no = '', buf = [];
      var flush = function () {
        if (!no) return;
        var txt = buf.join('\n').trim();
        if (!txt) return;
        var plain = txt.replace(/^(?:参考答案|正确答案|标准答案|答案|解答|答)\s*[:：]\s*/, '');
        if (/^[A-Ha-h]{1,8}$/.test(plain)) out.letters[no] = plain.toUpperCase();
        else out.texts[no] = plain;
      };
      body.forEach(function (l) {
        var m = l.match(/^[（(\[【]?\s*(\d{1,3})\s*[)）\]】]?\s*[\.、\)）:：]?\s*([\s\S]*)$/);
        var isItem = m && (/^[（(\[【]/.test(l) || /^\d{1,3}\s*[\.、\)）:：]/.test(l));
        if (isItem) { flush(); no = m[1]; buf = [m[2] || '']; }
        else if (no) buf.push(l);
      });
      flush();
      return out;
    }
    return null;
  }

  // 答案里的分点：（1）（2）/ ①② / 1. 2. / • 项目符号 —— 必须并进上一题的参考答案，不能拆成新题
  var CIRCLE_NO = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  var CN_NUM_RE = '[一二三四五六七八九十]{1,3}';
  // 中文序号小标题：一、xxx / （一）xxx / 一）xxx / 第一、xxx
  function cnNumHead(line) {
    var t = String(line || '').trim().replace(/^#{1,6}\s*/, '').replace(/^\*+|\*+$/g, '');
    if (!t || t.length > 60) return null;
    var m = t.match(new RegExp('^[（(]\\s*(' + CN_NUM_RE + ')\\s*[)）]\\s*(.*)$'));
    if (m) return { label: '（' + m[1] + '）', rest: m[2] || '', raw: t };
    m = t.match(new RegExp('^第?(' + CN_NUM_RE + ')\\s*[、．.]\\s*(.*)$'));
    if (m) return { label: m[1] + '、', rest: m[2] || '', raw: t };
    m = t.match(new RegExp('^第?(' + CN_NUM_RE + ')\\s*[)）]\\s*(.*)$'));
    if (m) return { label: m[1] + '）', rest: m[2] || '', raw: t };
    return null;
  }
  // 这个中文标题是「试卷分节」（换题型/换大题）还是「答案内部的段落标题」（如 一、生物学发生 / 二、生物学功能）
  // strong：明确的题型分节；weak：像分节但不绝对（答案里也常出现「三、说明」这类小标题）
  function isSectionHeadText(rest) {
    var t = String(rest || '');
    if (/(选择|单选|多选|判断|填空|简答|问答|论述|名词解释|名词|病例|案例|综合|计算|改错|配伍|匹配|思考|题型|型题|大题|试卷|部分)/.test(t)) return 'strong';
    if (/(说明|要求|注意事项|得分|评分)/.test(t)) return 'weak';
    return '';
  }
  // 「一、请简述……？」这类是题目本身（中文序号题号），不是答案里的段落标题
  function looksLikeQuestionHead(rest) {
    var t = String(rest || '').trim();
    if (!t) return false;
    if (/[？?]\s*$/.test(t)) return true;
    if (/^(简述|试述|论述|叙述|阐述|说明|比较|举例|分析|何谓|什么是|何者|请|如何|为什么|试论|名词解释|病例|患者)/.test(t)) return true;
    return t.length >= 24;
  }
  function answerSubPoint(line, cur) {
    var s = String(line || '').trim();
    if (!s || !cur) return '';
    var m = s.match(/^[（(]\s*(\d{1,2})\s*[)）]/);
    if (m) { cur.lastSub = Number(m[1]); cur.subCount = (cur.subCount || 0) + 1; return 'in'; }
    m = s.match(/^([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳])/);
    if (m) { cur.lastSub = CIRCLE_NO.indexOf(m[1]) + 1; cur.subCount = (cur.subCount || 0) + 1; return 'in'; }
    if (/^[•·▪◦●\-–—*]\s+\S/.test(s)) return 'in';
    m = s.match(/^(\d{1,2})\s*[\.、\)）:：]\s*\S/);
    if (m) {
      var n = Number(m[1]), nextQ = Number(cur.no) + 1, last = cur.lastSub || 0;
      if (n === nextQ) {
        // 答案自身在顺序编号（上一个分点是 n-1）→ 仍属答案；否则是新题
        if (n === last + 1) {
          var body = s.replace(/^\d{1,2}\s*[\.、\)）:：]\s*/, '');
          if (last === 1 && (cur.subCount || 0) <= 1 && (body.length > 20 || /[？?]$/.test(body))) return 'new';
          cur.lastSub = n; cur.subCount = (cur.subCount || 0) + 1;
          return 'in';
        }
        return 'new';
      }
      if (n <= 30) { cur.lastSub = n; cur.subCount = (cur.subCount || 0) + 1; return 'in'; }
    }
    return '';
  }

  // 答案第一行就带分点（参考答案：1. xxx / （1）xxx）时，记下分点序号，便于后续行接续
  function noteSubStart(cur, text) {
    var s = String(text || '').trim();
    if (!s) return;
    var m = s.match(/^[（(]\s*(\d{1,2})\s*[)）]/) || s.match(/^(\d{1,2})\s*[\.、\)）]\s*\S/);
    if (m) { cur.lastSub = Number(m[1]); cur.subCount = 1; return; }
    m = s.match(/^([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳])/);
    if (m) { cur.lastSub = CIRCLE_NO.indexOf(m[1]) + 1; cur.subCount = 1; }
  }

  function parsePlainText(text) {
    var normalized = normalize(text);
    var ginkgo = parseGinkgoMcqs(normalized);
    var answerKey = extractAnswerKey(normalized);
    var lines = normalized.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var sec = extractAnswerSection(lines);
    var bodyLines = sec ? lines.slice(0, sec.startIndex) : lines;
    // 无标点的选项行（如 “A 有横突孔”）：仅当上下行字母连续时才认作选项，避免把正文当选项
    var bareOpt = {};
    for (var bi = 0; bi < bodyLines.length - 1; bi++) {
      var b1 = bodyLines[bi].match(/^([A-Ha-h])[\s　]+(\S.{1,40})$/);
      var b2 = bodyLines[bi + 1].match(/^([A-Ha-h])[\s　]+(\S.{1,40})$/);
      if (b1 && b2 && LETTERS.indexOf(b1[1].toUpperCase()) + 1 === LETTERS.indexOf(b2[1].toUpperCase())) {
        bareOpt[bi] = 1; bareOpt[bi + 1] = 1;
      }
    }
    var questions = [], cur = null, hint = '', skipNoise = false, metaTitle = '', ignoredMeta = 0, ignoredTexts = [];
    function dropCur() {
      ignoredMeta++;
      var t = String((cur && cur.stem) || '').replace(/\s+/g, ' ').trim();
      if (t && ignoredTexts.length < 30) ignoredTexts.push(t.slice(0, 160));
      cur = null;
    }
    function pushCur() {
      if (cur) {
        if (!cur.answer && cur.markAnswer) cur.answer = cur.markAnswer; // 选项后打了 √ 的，当作答案
        var stemLen = cur.stem.replace(/[\s（()）]/g, '').length;
        var type = cur.type;
        var isTFText = cur.options.length === 2 &&
          /^(对|正确|是|√|T|true)$/i.test(cur.options[0].text) &&
          /^(错|错误|否|×|F|false)$/i.test(cur.options[1].text);
        if (!type) {
          if (cur.options.length >= 2) type = isTFText ? 'tf' : (cur.answer.length > 1 ? 'multi' : 'single');
          else if (cur.tfCand) type = 'tf';
          else if (cur.refAnswer || cur.explain) type = 'short';
          else if (isMetaStem(cur.stem)) type = '';              // 来源/统计/编写说明
          else if (looksLikeShortStem(cur.stem)) type = 'short'; // 具备题目形态的短答
          else type = '';                                        // 其余：不是题目
        }
        // 分节标题会把类型预置成 short，这里必须再按「形态」复核，否则说明段落照样混进来
        if (type === 'short' && !cur.refAnswer && !cur.explain) {
          if (isMetaStem(cur.stem) || !looksLikeShortStem(cur.stem)) type = '';
        }
        if (type === 'multi' && cur.answer.length === 1) type = 'single';
        if (type === 'single' && cur.answer.length > 1) type = 'multi';
        if (type === 'tf') {
          if (cur.options.length !== 2) cur.options = tfOptions();
          if (!cur.answer && cur.tfAnswer) cur.answer = cur.tfAnswer;
        }
        var keep = stemLen >= 2 && (cur.options.length >= 2 || type === 'short');
        if (!keep && stemLen >= 6) { dropCur(); return; } // 有实际文字但不是题目 → 记为「已忽略」
        if (keep) {
          cur.type = type || 'single';
          if (cur.type === 'short') { cur.options = []; cur.answer = ''; }
          else {
            cur.options.forEach(function (o, i) { o.letter = LETTERS[i] || o.letter; });
            cur.answer = String(cur.answer || '').toUpperCase().replace(/[^A-H]/g, '');
          }
          cur.refAnswer = String(cur.refAnswer || '').trim();
          cur.explain = String(cur.explain || '').trim();
          delete cur.tfCand; delete cur.tfAnswer; delete cur.answering; delete cur.markAnswer;
          delete cur.explaining; delete cur.lastSub; delete cur.subCount;
          questions.push(cur);
        }
      }
      cur = null;
    }
    function addOpts(opts) {
      if (!cur) return;
      opts.forEach(function (o) {
        if (cur.options.length >= 8) return;
        var st = stripOptionMark(o.text);
        o.text = st.text;
        o.letter = LETTERS[cur.options.length] || o.letter;
        cur.options.push(o);
        if (st.correct) cur.markAnswer = (cur.markAnswer || '') + o.letter;
      });
    }
    bodyLines.forEach(function (line, li) {
      // 答案对照表（如 “1.A 2.B 3.C”）：结束当前题，不当作题干
      if (/^(参考答案|答案汇总|答案表|答案键)/.test(line)) {
        var restKey = line.replace(/^(参考答案|答案汇总|答案表|答案键)\s*[:：]?\s*/, '');
        var pairCnt = (restKey.match(/\d{1,3}\s*[.、:：]?\s*[A-Ha-h](?![\u4e00-\u9fa5A-Za-z])/g) || []).length;
        if (!restKey || pairCnt >= 2) { pushCur(); return; }
      }
      if (/^(?:\s*\d{1,3}\s*[.、:：]?\s*[A-H]\s*[,，、;；]?){3,}$/.test(line)) { pushCur(); return; }

      // -1) 附录 / 参考文献等：整段丢弃（「附：参考答案」留给答案区处理）
      if (APPENDIX_HEAD.test(line) && line.length <= 30) {
        pushCur();
        if (!/答案/.test(line)) skipNoise = true;
        return;
      }
      if (skipNoise) {
        if (!matchQuestionStart(line) && !matchSectionHint(line) && !/^[一二三四五六七八九十]+\s*[、．.]/.test(line)) return;
        skipNoise = false;
      }

      // 0) 题型小节标题（要放在“一、二、”判断之前，否则标题会被当成普通分节丢掉）
      var sh = matchSectionHint(line);
      if (sh && !matchQuestionStart(line)) { pushCur(); hint = sh; return; }

      // 0.1) 文档标题：记下来当题库标题，不当题目
      if (isTitleLine(line)) { if (!metaTitle) metaTitle = line.trim(); pushCur(); return; }

      // 0.2) 使用说明 / 注意事项 / 得分栏 / 页眉页脚 / 页码
      if (isNoiseLine(line)) return;
      if (/^\d{1,3}$/.test(line)) {
        var nxLine = bodyLines[li + 1] || '';
        if (!nxLine || matchQuestionStart(nxLine) || matchSectionHint(nxLine) || isTitleLine(nxLine)) { pushCur(); return; }
      }

      // 0.3) 中文序号小标题：试卷分节（一、选择题 / 二、简答题）换题；
      //      但问答题答案内部常用「一、生物学发生」「二、生物学功能」分段 → 归入参考答案，不能切题
      var cnHead = cnNumHead(line);
      if (cnHead) {
        var shKind = isSectionHeadText(cnHead.rest);
        var inAns = !!(cur && (cur.answering || (cur.type === 'short' && cur.refAnswer)));
        var looksQ = looksLikeQuestionHead(cnHead.rest);
        if (shKind === 'strong' || (shKind === 'weak' && !inAns)) { pushCur(); return; }
        // 「一、请简述……？」这类中文序号题号：是题目本身，不是答案里的段落标题
        if (looksQ && !shKind && (inAns || !cur)) {
          pushCur();
          cur = { no: '', stem: line, options: [], answer: '', explain: '', refAnswer: '', type: hint === 'short' ? 'short' : '', tfCand: false, answering: false };
          return;
        }
        if (inAns) {
          cur.refAnswer = cur.refAnswer ? cur.refAnswer + '\n' + cnHead.raw : cnHead.raw;
          return;
        }
        if (line.length <= 12) { pushCur(); return; }
      }

      // -0.5) 主观题答案里的分点：整段并进参考答案
      if (cur && cur.answering && answerSubPoint(line, cur) === 'in') {
        cur.refAnswer = cur.refAnswer ? cur.refAnswer + '\n' + line : line;
        return;
      }

      // 1) 新题号行
      var qs = matchQuestionStart(line);
      if (qs) {
        pushCur();
        cur = {
          no: qs.no,
          stem: qs.stem, options: [], answer: answerKey[qs.no] || '', explain: '', refAnswer: '',
          type: hint === 'tf' ? 'tf' : (hint === 'short' ? 'short' : (hint === 'multi' ? 'multi' : '')),
          tfCand: hint === 'tf', answering: false
        };
        var ia = line.match(/(?:参考答案|正确答案|【答案】|答案)\s*[:：]?\s*([A-Ha-h]{1,8})(?![\u4e00-\u9fa5A-Za-z])/);
        if (ia) cur.answer = ia[1].toUpperCase();
        if (!qs.stem) return; // 题号单独一行，题干在下一行
        // 判断题：末尾括号（√）/（×）/（　）；是否真是判断题等解析完选项再定
        if (!cur.type || cur.type === 'tf') {
          var tf = splitStemTF(qs.stem);
          if (tf) {
            cur.tfCand = true;
            cur.stem = tf.stem;
            if (tf.answer) cur.answer = tf.answer;
          }
        }
        // 题干里内嵌了选项：拆开，避免题干+选项混在一起
        var split = splitStemAndOptions(cur.stem);
        if (split) { cur.stem = split.stem; addOpts(split.options); return; }
        // 题干同一行就写了答案（问答题常见）：拆成题干 + 参考答案
        var inlineAns = splitInlineAnswer(cur.stem);
        if (inlineAns) {
          if (/^[A-Ha-h]{1,8}$/.test(inlineAns.answer)) { cur.answer = inlineAns.answer.toUpperCase(); cur.stem = inlineAns.stem; }
          else {
            cur.type = 'short';
            cur.stem = inlineAns.stem;
            cur.refAnswer = inlineAns.answer;
            cur.answering = true;
            noteSubStart(cur, inlineAns.answer);
          }
        }
        return;
      }
      if (!cur) return;

      // 2.0) 解析续行：新题已先行检出，其余行并入解析，直到遇到选项或答案标记
      if (cur.explaining) {
        if (!parseOptions(line).length && !shortAnswerMark(line) && !parseAnswerOfLine(line) && !/^[A-H]$/.test(line)) {
          cur.explain = cur.explain ? cur.explain + '\n' + line : line;
          return;
        }
        cur.explaining = false;
      }

      // 2) 主观题：题干 / 答案 / 解析 三分离（无选项时才走这条路，避免抢走选择题答案）
      if (!cur.options.length) {
        var sam = shortAnswerMark(line);
        if (sam && cur.type !== 'tf' && !cur.tfCand) {
          if (!cur.type) cur.type = 'short';
          if (cur.type === 'short') {
            if (sam.kind === 'exp') {
              if (sam.text) cur.explain = cur.explain ? cur.explain + '\n' + sam.text : sam.text;
              else cur.explaining = true; // 「解析：」单独一行，正文在下一段
              cur.answering = false;
            } else {
              if (sam.text) cur.refAnswer = cur.refAnswer ? cur.refAnswer + '\n' + sam.text : sam.text;
              cur.answering = true;
              cur.explaining = false;
              noteSubStart(cur, sam.text);
            }
            return;
          }
        }
        if (cur.type === 'short') {
          if (cur.answering) {
            if (line.length) cur.refAnswer += '\n' + line;
            return;
          }
          if (!cur.stem) { cur.stem = line; return; }
          cur.stem += '\n' + line;
          return;
        }
      }

      // 3) 选项行（含行内多个选项）
      var opts = parseOptions(line);
      if (opts.length) {
        var info = optionMarks(line);
        var bare = bareOpt[li] && opts.length === 1 && !info.marks.length && cur.options.length <= 7;
        if (opts.length >= 2 || info.marks.length === 1 || bare || /^[（(]?[A-Ha-h][)）]?\s*[\.、:：]/.test(line)) {
          addOpts(opts);
          return;
        }
      }

      // 4) 判断题答案（√ / 对 / 正确 …）
      if (cur.tfCand || cur.type === 'tf') {
        var tfa = parseTFAnswer(line);
        if (tfa) { cur.answer = tfa; return; }
      }

      // 5) 选择题答案（同一行里常跟着【解析】，一并取走）
      var ans = parseAnswerOfLine(line);
      if (ans) {
        cur.answer = ans;
        var ie = inlineExplain(line);
        if (ie) cur.explain = cur.explain ? cur.explain + ' ' + ie : ie;
        return;
      }
      if (/^[A-Ha-h]{1,4}$/.test(line) && !cur.answer) { cur.answer = line.toUpperCase(); return; }

      // 6) 解析行：【解析】xxx / 解析：xxx / 解析 xxx / 【解析】单独一行（正文在下一段）
      var exm = explainMark(line);
      if (exm) {
        if (exm.text) cur.explain = cur.explain ? cur.explain + '\n' + exm.text : exm.text;
        cur.explaining = true;
        return;
      }
      var ie2 = inlineExplain(line);
      if (ie2) { cur.explain = cur.explain ? cur.explain + ' ' + ie2 : ie2; return; }

      // 7) 兜底：没有选项时并进题干；已有选项时并进解析（答案后未标注的文字通常就是解析）
      if (isMetaStem(line)) return; // 题号外的说明/来源/统计段落，直接丢弃
      if (!cur.options.length) cur.stem = cur.stem ? cur.stem + ' ' + line : line;
      else cur.explain = cur.explain ? cur.explain + ' ' + line : line;
    });
    pushCur();
    // 文末「参考答案」区：按题号补全答案（题号重复时不猜，避免张冠李戴）
    var noCount = {};
    questions.forEach(function (q) { if (q.no) noCount[q.no] = (noCount[q.no] || 0) + 1; });
    questions.forEach(function (q) {
      var no = q.no, unique = no && noCount[no] === 1;
      if (unique && sec) {
        if (q.type === 'short') {
          if (!q.refAnswer && sec.texts[no]) q.refAnswer = sec.texts[no];
        } else if (!q.answer) {
          if (sec.letters[no]) q.answer = sec.letters[no];
          else if (sec.texts[no] && /^[A-Ha-h]{1,8}$/.test(sec.texts[no])) q.answer = sec.texts[no].toUpperCase();
        }
        if (q.type === 'tf' && /^[√×对错TF]$/i.test(String(q.answer || ''))) {
          var tl = tfLetter(q.answer);
          if (tl) q.answer = tl;
        }
      }
      delete q.no;
    });
    if (ginkgo.length) {
      var seen = {};
      questions.forEach(function (q) { seen[q.stem.replace(/\s/g, '')] = 1; });
      ginkgo.forEach(function (q) {
        if (!seen[q.stem.replace(/\s/g, '')]) {
          q.options.forEach(function (o, i) { o.letter = LETTERS[i] || o.letter; });
          q.type = q.answer.length > 1 ? 'multi' : 'single';
          questions.push(q);
        }
      });
    }
    questions.meta = { title: metaTitle, version: PARSER_VERSION, ignored: ignoredMeta, ignoredTexts: ignoredTexts };
    return questions;
  }
  async function blobToText(blob, fileName) {
    var lower = String(fileName || '').toLowerCase();
    if (/\.docx$/.test(lower)) {
      if (!window.JSZip || !window.JSZip.loadAsync) throw new Error('Word 解析组件未加载，请强制刷新页面（Ctrl+F5）');
      var zip = await window.JSZip.loadAsync(await blob.arrayBuffer());
      var f = zip.file('word/document.xml');
      if (!f) throw new Error('文档里没有找到正文内容');
      var xml = await f.async('string');
      var doc = new DOMParser().parseFromString(xml, 'application/xml');
      var paras = doc.getElementsByTagName('w:p'), lines = [];
      // 一个段落里可能有软回车 <w:br/>（题干与答案常这样写在同一段），必须还原成换行
      function paraText(node) {
        var out = '';
        for (var k = 0; k < node.childNodes.length; k++) {
          var n = node.childNodes[k], name = n.nodeName;
          if (name === 'w:t') out += (n.textContent || '');
          else if (name === 'w:br' || name === 'w:cr') out += '\n';
          else if (name === 'w:tab') out += ' ';
          else if (n.childNodes && n.childNodes.length) out += paraText(n);
        }
        return out;
      }
      for (var i = 0; i < paras.length; i++) {
        var t = paraText(paras[i]).replace(/\u00a0/g, ' ');
        t.split('\n').forEach(function (one) {
          if (one.trim()) lines.push(one.trim());
        });
      }
      if (!lines.length) throw new Error('没有读到文字，可能题目是图片形式');
      return lines.join('\n');
    }
    if (/\.pdf$/.test(lower)) {
      return await pdfText(await blob.arrayBuffer());
    }
    if (/\.(md|txt)$/.test(lower)) return await blob.text();
    throw new Error('该格式暂不支持自动识别，请改用 .docx / .pdf / .md / .txt / 图片，或直接手动添加题目');
  }

  // 把一组 PDF 文本项按 y 坐标聚类成行（同一行内按 x 顺序拼接）
  function itemsToLines(list) {
    var arr = list.slice().sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
    var lines = [], curY = null, cur = '', prev = null;
    arr.forEach(function (it) {
      if (curY === null || Math.abs(it.y - curY) > 3) {
        if (cur.trim()) lines.push(cur.trim());
        cur = it.str; curY = it.y;
      } else {
        if (prev && it.x - (prev.x + prev.w) > 2) cur += ' ';
        cur += it.str;
      }
      prev = it;
    });
    if (cur.trim()) lines.push(cur.trim());
    return lines;
  }

  // 检测双栏排版：在页面中部寻找 x 起始点最稀疏的窗口作为栏间空隙。
  // 只有左右两侧都有足量文本、且空隙内几乎没有行首，才判定为两栏，避免误伤单栏。
  function detectColumnCut(items) {
    if (items.length < 40) return null;
    var xs = items.map(function (it) { return it.x; });
    var minX = Math.min.apply(null, xs);
    var maxX = Math.max.apply(null, items.map(function (it) { return it.x + it.w; }));
    var span = maxX - minX;
    if (span < 200) return null;
    var lo = minX + span * 0.35, hi = minX + span * 0.65, win = span * 0.06;
    var best = null, bestCount = Infinity;
    for (var c = lo; c <= hi; c += span * 0.01) {
      var n = 0;
      for (var i = 0; i < xs.length; i++) if (xs[i] >= c - win / 2 && xs[i] <= c + win / 2) n++;
      if (n < bestCount) { bestCount = n; best = c; }
    }
    if (best === null || bestCount > items.length * 0.03) return null;
    var left = 0, right = 0;
    xs.forEach(function (x) { if (x < best) left++; else right++; });
    if (left < items.length * 0.2 || right < items.length * 0.2) return null;
    return best;
  }

  // 从 PDF 的文字层按行重排（PDF 没有段落，只能靠坐标聚类）
  async function pdfText(arrayBuffer) {
    {
      if (!window.pdfjsLib) throw new Error('PDF 解析组件未加载，请强制刷新页面（Ctrl+F5）');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js?v=20261130a';
      var pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      var chunks = [];
      for (var p = 1; p <= pdf.numPages; p++) {
        var page = await pdf.getPage(p), tc = await page.getTextContent();
        var items = tc.items.map(function (it) { return { str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 }; })
          .filter(function (it) { return it.str && it.str.trim(); });
        // 两栏试卷：原本按 y 聚类会把左右栏同一高度的文字拼成一行，
        // 先按 x 坐标找栏间空隙切开，再分别按行聚类（左栏全文 → 右栏全文）
        var cut = detectColumnCut(items);
        var lines2 = cut === null
          ? itemsToLines(items)
          : itemsToLines(items.filter(function (it) { return it.x < cut; }))
              .concat(itemsToLines(items.filter(function (it) { return it.x >= cut; })));
        chunks.push(lines2.join('\n'));
      }
      return chunks.join('\n');
    }
  }

  // ---------- 本机默认题库（自动识别结果 / 重新识别结果只存这里） ----------
  // 只走本地文字解析、不调用 AI，因此同一份文件在任何人的设备上结果一致。
  // 解析器版本变化时自动作废旧草稿，避免用旧规则的结果。
  var DRAFT_KEY = 'sloffde.quiz.draft.v1.';
  function draftKey() { return DRAFT_KEY + (privateFileId ? 'pf' + privateFileId : 'r' + resourceId); }
  function loadDraft() {
    try {
      var o = JSON.parse(window.localStorage.getItem(draftKey()) || 'null');
      if (!o || o.parser !== PARSER_VERSION || !o.questions || !o.questions.length) return null;
      return o.questions;
    } catch (e) { return null; }
  }
  function saveDraft(questions) {
    try {
      window.localStorage.setItem(draftKey(), JSON.stringify({
        parser: PARSER_VERSION, at: new Date().toISOString(), questions: questions
      }));
    } catch (e) { /* 隐私模式下忽略，仅本次会话有效 */ }
  }

  // 没有云端题库时，自动用文字层生成一份「本机默认题库」，无需手动点识别、无需配 AI。
  // 失败（扫描件 / 下载受限）时静默回退到原来的入口说明页，不影响原有行为。
  async function autoDraft() {
    if (!state.resource || !state.resource.file_path) { enterIntro(); return; }
    appRoot.innerHTML = '<div class="loading-block"><div class="spinner"></div><p>正在生成默认题库…</p></div>';
    try {
      var dl = await cloud.storage.download(state.resource.file_path);
      if (dl.error || !dl.data) throw new Error(errMessage(dl.error, '文件下载失败'));
      var text = await blobToText(dl.data, state.resource.file_name);
      var qs = parsePlainText(text);
      if (!qs.length) { enterIntro(); return; }
      state.questions = normalizeQuestions(qs);
      reletter();
      saveDraft(state.questions);
      state.cloudReady = false;
      if (state.session && canMaintainHere()) {
        enterReview(false);
        toast('已生成默认题库（本机版本，未共享），核对后可保存或申请共享', 'ok');
      } else {
        startQuiz(true);
      }
    } catch (e) {
      enterIntro();
    }
  }

  // ---------- 云端题库读写 ----------
  async function loadBank() {
    if (privateFileId) {
      var pr = await cloud.database.from('quiz_banks').select('*').eq('private_file_id', Number(privateFileId));
      if (pr.error) { console.warn('私密题库读取失败', pr.error); return null; }
      return (pr.data && pr.data[0]) || null;
    }
    if (!resourceId) return null;
    var r = await cloud.database.from('quiz_banks').select('*').eq('resource_id', resourceId);
    if (r.error) { console.warn('题库读取失败', r.error); return null; }
    return (r.data && r.data[0]) || null;
  }
  async function saveBank(questions) {
    if (!state.session) { toast('请先登录后再保存题库', 'err'); openLogin(); return false; }
    if (!needMaintain('题库由管理员或学生会维护，如需补充请提交「反馈建议」')) return false;
    var payload = {
      title: state.title,
      questions: questions,
      owner_name: state.session.user.email || state.session.user.name || '匿名用户',
      updated_at: new Date().toISOString()
    };
    if (privateFileId) {
      // 私密题库：仅本人可见，不会出现在「历年题」公开列表里
      payload.private_file_id = Number(privateFileId);
      payload.visibility = 'private';
      payload.resource_id = null;
    } else {
      payload.resource_id = Number(resourceId);
    }
    var r;
    if (state.bankId) {
      // 权限：只有题库所有者或管理员可改。数据库 RLS 已挡死，这里先拦一层避免误导
      if (state.bank && state.session && String(state.bank.owner_id || '') !== String(state.session.user.id)) {
        toast('这是别人创建的题库，你不能修改', 'err'); return false;
      }
      r = await cloud.database.from('quiz_banks').update(payload).eq('id', state.bankId).select();
    } else {
      payload.owner_id = state.session.user.id;
      r = await cloud.database.from('quiz_banks').insert(payload).select();
    }
    if (r.error || !r.data || !r.data.length) { toast('保存失败：' + errMessage(r.error, '没有权限'), 'err'); return false; }
    state.bankId = r.data[0].id;
    state.bank = r.data[0];
    return true;
  }

  // ---------- 初始化 ----------
  async function init() {
    try {
      if (window.AppAuth) {
        var authRes = await window.AppAuth.init();
        state.session = authRes || null;
      } else {
        var s0 = await cloud.auth.getSession();
        state.session = s0.data || null;
      }
      syncWrongUid(true);
      await loadFavorites();
      renderUserArea();
      if (privateFileId) { await initPrivateFile(); return; }
      if (!resourceId) {
        showError('缺少资料编号', '请从「历年题」页面点击某份资料的「答题」按钮进入。');
        return;
      }
      var rr = await cloud.database.from('resources').select('id,title,file_name,file_path,doc_type,grade,subject,description').eq('id', resourceId);
      if (rr.error || !rr.data || !rr.data.length) { showError('资料不存在', '可能已被删除，请返回历年题页面重新选择。'); return; }
      state.resource = rr.data[0];
      state.title = state.resource.title || '历年题答题';

      var bank = await loadBank();
      if (bank && bank.questions && bank.questions.length) {
        state.bank = bank;
        state.bankId = bank.id;
        state.questions = normalizeQuestions(bank.questions);
        state.cloudReady = true;
        // 未登录访客直接进入答题；编辑、AI、保存题库仍需登录
        if (state.session) enterReview(true);
        else startQuiz(true);
      } else {
        var draft = loadDraft();
        if (draft && draft.length) {
          state.questions = normalizeQuestions(draft);
          state.cloudReady = false;
          if (state.session && canMaintainHere()) enterReview(false);
          else startQuiz(true);
        } else {
          await autoDraft();
        }
      }
    } catch (e) {
      showError('加载失败', e.message || '请刷新重试');
    }
  }

  // 私密文件模式：从「我的文件」点「AI 识题」进来，识别结果只对自己可见
  async function initPrivateFile() {
    try {
      state.mode = 'loading';
      appRoot.innerHTML = '<div class="loading-block"><div class="spinner"></div><p>正在读取私密文件…</p></div>';
      var r = await cloud.database.from('private_files').select('*').eq('id', Number(privateFileId));
      if (r.error || !r.data || !r.data.length) { showError('文件不存在', '可能已被删除，或你没有访问权限。'); return; }
      state.privateFile = r.data[0];
      state.title = state.privateFile.title || state.privateFile.file_name || '我的题库';
      if (!state.session || String(state.privateFile.owner_id) !== String(state.session.user.id)) {
        showError('无法访问', '这是别人的私密文件，仅本人可以查看。');
        return;
      }
      var bank = await loadBank();
      if (bank && bank.questions && bank.questions.length) {
        state.bank = bank; state.bankId = bank.id;
        state.questions = normalizeQuestions(bank.questions);
        state.cloudReady = true;
        enterReview(true);
        return;
      }
      appRoot.innerHTML = '<div class="loading-block"><div class="spinner"></div><p>正在下载并识别题目…</p></div>';
      var dl = await cloud.storage.download(state.privateFile.file_path);
      if (dl.error || !dl.data) { showError('无法读取文件', errMessage(dl.error, '文件下载失败')); return; }
      var doc = await blobToDocument(dl.data, state.privateFile.file_name, function (step) {
        appRoot.innerHTML = '<div class="loading-block"><div class="spinner"></div><p>' + esc(step) + '</p></div>';
      });
      var qs = parsePlainText(doc.text);
      if (!qs.length) {
        state.questions = [];
        enterIntro();
        return;
      }
      state.questions = normalizeQuestions(qs);
      reletter();
      state.cloudReady = false;
      saveDraft(state.questions);
      enterReview(false);
      toast('识别到 ' + qs.length + ' 道题，核对后可保存为自己的私密题库', 'ok');
    } catch (e) {
      showError('识别失败', errMessage(e));
    }
  }

  function normalizeQuestions(list) {
    var out = (list || []).map(function (q) {
      var options = (q.options || []).map(function (o, j) {
        return { letter: LETTERS[j], text: typeof o === 'string' ? o : (o.text || '') };
      });
      var type = q.type;
      if (!type) type = options.length >= 2 ? (String(q.answer || '').length > 1 ? 'multi' : 'single') : 'short';
      if (type === 'tf' && options.length !== 2) options = tfOptions();
      if (type === 'short') options = [];
      return {
        type: type,
        stem: q.stem || '',
        options: options,
        answer: type === 'short' ? '' : String(q.answer || '').toUpperCase().replace(/[^A-H]/g, ''),
        refAnswer: q.refAnswer || '',
        explain: q.explain || '',
        aiFilled: !!q.aiFilled
      };
    }).filter(function (q) { return q.stem && (q.options.length >= 2 || q.type === 'short'); });
    if (list && list.meta) out.meta = list.meta; // 保留识别统计（引擎版本 / 已剔除段落），供核对页展示
    return out;
  }

  function showError(title, desc) {
    state.mode = 'error';
    appRoot.innerHTML = '<div class="qz-panel state-block"><div class="big">!</div><h3>' + esc(title) + '</h3><p>' + esc(desc) + '</p>' +
      '<a class="btn btn-primary" href="' + shareHref('./#papers') + '" style="text-decoration:none;display:inline-block">返回历年题</a></div>';
  }

  function renderUserArea() {
    if (!userArea) return;
    if (window.AppAuth) {
      window.AppAuth.renderUserArea(userArea, {
        guestHtml: '<button class="btn btn-primary btn-sm" data-auth-action="login">登录 / 注册</button>'
      });
      return;
    }
    userArea.innerHTML = state.session ? '' : '<button class="btn btn-primary btn-sm" data-qaction="login">登录</button>';
  }

  function aiPillHtml() {
    if (!window.AIProvider) return '';
    var s = AIProvider.summary();
    if (!s.model) return '<span class="ai-pill" title="还没配置自己的接口">AI · 未配置</span>';
    var used = s.tokens ? ' · ' + AIProvider.fmtNum(s.tokens) : '';
    var title = s.text + (s.tokens ? '　本次会话已用 ' + AIProvider.fmtNum(s.tokens) + ' tokens' : '');
    return '<span class="ai-pill own" title="' + esc(title) + '">AI · ' + esc(s.label || s.model) + used + '</span>';
  }
  function aiToolbarHtml() {
    return '<span id="qz-ai-pill">' + aiPillHtml() + '</span>' +
      '<button class="btn btn-ghost btn-sm" data-qaction="ai-settings" title="填入你自己的 API Key，使用你自己的额度">⚙ AI 接口</button>';
  }
  function renderAIToolbar() {
    var el = $('qz-ai-pill');
    if (el) el.innerHTML = aiPillHtml();
  }
  function aiOpenSettings() {
    if (!window.AIProvider) { toast('AI 组件未加载，请强制刷新页面（Ctrl+F5）', 'err'); return; }
    AIProvider.openSettings(function () {
      renderAIToolbar();
      toast(AIProvider.isConfigured() ? 'AI 接口已保存' : '已更新 AI 设置', 'ok');
    });
  }

  // 识别提示词：只存在本机浏览器，每人可自行调整两栏 / 题号 / 答案格式规则
  function openOcrPromptSettings() {
    showModal(modalHead('识别提示词（本机）') +
      '<div class="modal-body">' +
      '<p class="qz-tip">这段提示词用于「图片 / 扫描件 / AI 重新转录」时的 AI 视觉识别，决定题号、选项、答案如何转录。' +
      '文字版 Word / PDF 走本地解析器，不受这里影响。修改只保存在这台设备，不会影响其他人的题库。</p>' +
      '<label class="form-field"><span>提示词内容</span>' +
      '<textarea id="ocr-prompt-text" rows="10" spellcheck="false" style="width:100%;font-size:13px;line-height:1.6">' + esc(ocrPrompt()) + '</textarea></label>' +
      '</div>' +
      '<div class="modal-foot">' +
      '<button class="btn btn-ghost btn-sm" data-qaction="ocr-prompt-reset">恢复默认</button>' +
      '<div style="margin-left:auto;display:flex;gap:8px">' +
      '<button class="btn" data-qaction="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-qaction="ocr-prompt-save">保存</button></div>' +
      '</div>');
  }

  function toolbarHtml(extraHtml) {
    var r = state.resource || {};
    var meta = [r.grade, r.subject].filter(Boolean).join(' · ');
    return '<div class="qz-toolbar"><div class="title-wrap"><h1>' + esc(state.title) + '</h1>' +
      '<div class="sub">' + esc(meta || '历年题') + '　·　共 ' + state.questions.length + ' 题' +
      (state.cloudReady ? '　·　云端共享版，所有人可见' : '　·　本机默认题库（未共享）') + '</div></div>' +
      '<div class="acts">' + aiToolbarHtml() + (extraHtml || '') + '</div></div>';
  }

  // ---------- 入口说明页 ----------
  function enterIntro() {
    state.mode = 'intro';
    // 只有 admin / manager（或私密文件的主人）能上传识别与新建题库；
    // 普通用户和游客只看得到「返回」与提示
    var canDownload = canMaintainHere();
    appRoot.innerHTML = toolbarHtml('') +
      '<div class="qz-panel state-block"><div class="big">🧩</div><h3>这份题目还没有题库</h3>' +
      '<p>' + (canDownload
        ? '已有本机默认题库可用。重新识别的结果只保存在这台设备、不会覆盖云端共享版；确认无误后可保存到云端，普通用户的「申请共享 + 审核」将在云端表就绪后开放。'
        : '题库由管理员或学生会维护。如果你有这份资料的题目，欢迎用「反馈建议」提交，或到「我的文件」上传后申请贡献。') + '</p>' +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
      (canDownload ? '<button class="btn btn-primary" data-qaction="auto-parse">重新识别（存到本机）</button>' : '') +
      (canDownload ? '<button class="btn" data-qaction="ocr-image">📷 拍照 / 图片识题</button>' : '') +
      (canDownload ? '<button class="btn" data-qaction="blank-bank">手动新建空白题库</button>' : '') +
      '<a class="btn" href="' + shareHref('./#papers') + '">返回历年题</a></div>' +
      '<div id="qz-fill-bar" style="margin-top:14px"></div>' +
      (canDownload ? '<p class="qz-tip" style="margin-top:16px">识别支持 .docx / .pdf / .md / .txt，以及<b>图片</b>（.png / .jpg / .webp，可拍照或截图）。<b>扫描版 PDF</b>（没有文字层）和图片会自动交给 AI 视觉模型转录，逐页识别，单次最多 20 页。选择题需要题号（如 1.）与选项（如 A. B. C.，也支持「A 有横突孔」这种不带标点的写法）；判断题识别 √ / × / 对 / 错 或「一、判断题」分节；问答题、名词解释、病例分析只要答案是「答：」「参考答案：」「【答案】」开头，或统一放在文末「参考答案」区，就能把题干和答案分开。识别完可以用「更多操作 → 题目整理」统一清理、合并重复题、补全缺失选项。</p>' : '') +
      '</div>';
  }

  // ---------- 核对编辑页 ----------
  function enterReview(fromCloud) {
    if (!needMaintain('题库由管理员或学生会维护，如需补充请提交「反馈建议」')) return;
    state.mode = 'review';
    if (!fromCloud) state.cloudReady = !!state.bankId;
    renderReview();
  }

  function renderReview() {
    var qs = state.questions;
    var noAns = qs.filter(function (q) { return q.type === 'short' ? !q.refAnswer : !q.answer; }).length;
    var shortCount = qs.filter(function (q) { return q.type === 'short'; }).length;
    var extra = '<button class="btn btn-primary" data-qaction="start-quiz">开始答题 →</button>' +
      '<button class="btn" data-qaction="save-bank">' + (state.cloudReady ? '已保存到云端' : '保存到云端') + '</button>' +
      '<div class="qz-more">' +
        '<button class="btn btn-ghost" data-qaction="qz-menu" aria-haspopup="menu" aria-expanded="false">更多操作 <span class="qz-more-caret">▾</span></button>' +
        '<div class="qz-more-menu" role="menu">' +
          '<button role="menuitem" data-qaction="toolkit">题目整理</button>' +
          '<button role="menuitem" data-qaction="ai-fill">AI 补全未标注</button>' +
          '<button role="menuitem" data-qaction="ocr-image">图片识题</button>' +
          '<button role="menuitem" data-qaction="ai-retranscribe">用 AI 重新转录</button>' +
          '<button role="menuitem" data-qaction="ocr-prompt">识别提示词</button>' +
          (!state.cloudReady && resourceId ? '<button role="menuitem" data-qaction="share-proposal">申请共享识别结果</button>' : '') +
          '<div class="qz-more-sep"></div>' +
          '<button role="menuitem" data-qaction="export-docx">下载含答案解析 Word</button>' +
          '<button role="menuitem" data-qaction="add-end">在末尾加一题</button>' +
        '</div>' +
      '</div>';
    appRoot.innerHTML = toolbarHtml(extra) +
      '<div class="qz-panel"><p class="qz-tip"><span class="qz-engine">识别引擎 ' + PARSER_VERSION + '</span>逐题核对：可以改题型、题干、选项、答案与解析。每道题左下方有「＋ 在此题后插入」，插入后其余题号会自动重排。' +
      (shortCount ? ' 其中 <b>' + shortCount + ' 题</b>是问答题（主观题，不参与自动判分）。' : '') +
      (qs.meta && qs.meta.ignored ? ' 另有 <b>' + qs.meta.ignored + ' 段</b>非题目内容（说明 / 来源 / 选项分布等）已剔除，不计入题目。' : '') +
      (noAns ? ' 有 <b>' + noAns + ' 题</b>还没有答案，可手动填写，也可以从右上角「更多操作」里选「AI 补全未标注」批量生成并保存。' : '') + '</p>' +
      ignoredPanelHtml(qs.meta) +
      '<div id="qz-fill-bar"></div>' +
      '<div id="review-list" class="qz-review-list">' + qs.map(reviewCardHtml).join('') + '</div></div>';

    renderUserArea();
  }

  // 被判定为非题目而剔除的段落：折叠展示，方便核对有没有误删
  function ignoredPanelHtml(meta) {
    var list = (meta && meta.ignoredTexts) || [];
    if (!list.length) return '';
    return '<details class="qz-ignored"><summary>已剔除 ' + (meta.ignored || list.length) + ' 段非题目内容（点开核对，确认没有把题目误删）</summary>' +
      '<ol>' + list.map(function (t) {
        return '<li>' + esc(t) + (String(t).length >= 160 ? '…' : '') + '</li>';
      }).join('') + '</ol>' +
      '<p class="qz-ignored-tip">如果其中有真正的题目，可以从「更多操作」里选「在末尾加一题」手动补回，或把该段单独存成文档重新识别。</p></details>';
  }

  function reviewCardHtml(q, i) {
    var type = typeOf(q);
    var typeSel = '<select class="qz-type" data-ri="' + i + '" data-field="type">' +
      ['single', 'multi', 'tf', 'short'].map(function (t) {
        return '<option value="' + t + '"' + (t === type ? ' selected' : '') + '>' + TYPE_LABEL[t] + '</option>';
      }).join('') + '</select>';

    var opts = '';
    if (type !== 'short') {
      opts = q.options.map(function (o, j) {
        return '<div class="qz-edit-opt"><span class="lt">' + LETTERS[j] + '</span>' +
          '<input type="text" data-ri="' + i + '" data-opt="' + j + '" value="' + esc(o.text) + '" placeholder="选项内容" />' +
          '<button type="button" class="qz-opt-x" data-qaction="clear-opt" data-ri="' + i + '" data-opt="' + j + '" title="清空该选项内容" aria-label="清空该选项内容">×</button>' +
          '<button type="button" class="qz-opt-minus" data-qaction="del-opt-at" data-ri="' + i + '" data-opt="' + j + '" title="删除该选项" aria-label="删除该选项">−</button>' +
          '</div>';
      }).join('');
    }

    var answerBlock = type === 'short'
      ? '<label>参考答案（主观题，不参与自动判分）</label>' +
        '<textarea data-ri="' + i + '" data-field="refAnswer" placeholder="参考答案要点">' + esc(q.refAnswer || '') + '</textarea>'
      : '<label>正确答案（' + (type === 'tf' ? 'A=正确，B=错误' : '如 B 或 ABD，留空表示未标注') + '）</label>' +
        '<input type="text" data-ri="' + i + '" data-field="answer" value="' + esc(q.answer) + '" placeholder="' + (type === 'tf' ? 'A 或 B' : '例如 B / ABD') + '" />';

    return '<div class="qz-edit-card" data-card="' + i + '">' +
      '<div class="qz-edit-head"><b>第 ' + (i + 1) + ' 题</b>' +
      typeSel +
      (q.aiFilled ? '<span class="qz-ai-tag">AI 已补全</span>' : '') +
      '<button class="qz-del" data-qaction="del-q" data-i="' + i + '">删除本题</button></div>' +
      '<label>题干</label><textarea data-ri="' + i + '" data-field="stem" placeholder="请输入题干">' + esc(q.stem) + '</textarea>' +
      (type === 'short' ? '' : '<label>选项（按 A、B、C… 顺序）</label><div class="qz-edit-opts">' + opts + '</div>') +
      answerBlock +
      '<label>答案解析（' + (type === 'short' ? '补充说明' : '可选') + '）</label>' +
      '<textarea data-ri="' + i + '" data-field="explain" placeholder="解析内容">' + esc(q.explain) + '</textarea>' +
      '<div class="qz-edit-foot"><div class="left">' +
      '<button class="qz-add-here" data-qaction="insert-after" data-i="' + i + '">＋ 在此题后插入一题</button>' +
      (type === 'short' ? '' : '<button class="btn btn-ghost btn-sm" data-qaction="add-opt" data-i="' + i + '">＋ 加一个选项</button>') +
      (/(?:参考)?答案\s*[:：]|[\s　]答\s*[:：]/.test(q.stem) ? '<button class="btn btn-ghost btn-sm" data-qaction="split-ans" data-i="' + i + '">✂ 拆出题干里的答案</button>' : '') +
      '</div></div></div>';
  }

  function collectReviewEdits() {
    // 只能收集输入框/文本域/下拉框。× 清空按钮和 − 删除按钮同样带 data-ri / data-opt，
    // 若用 [data-ri] 全量遍历，会把按钮的空 value 写回选项，导致所有题目的选项被清空。
    document.querySelectorAll('#review-list input[data-ri], #review-list textarea[data-ri], #review-list select[data-ri]').forEach(function (el) {
      if (['INPUT', 'TEXTAREA', 'SELECT'].indexOf(el.tagName) < 0) return;
      var i = Number(el.dataset.ri), q = state.questions[i];
      if (!q) return;
      if (el.dataset.opt !== undefined) {
        var oi = Number(el.dataset.opt);
        if (q.options[oi]) q.options[oi].text = el.value;
      }
      else if (el.dataset.field === 'stem') q.stem = el.value;
      else if (el.dataset.field === 'answer') q.answer = el.value.toUpperCase().replace(/[^A-H]/g, '');
      else if (el.dataset.field === 'explain') q.explain = el.value;
      else if (el.dataset.field === 'refAnswer') q.refAnswer = el.value;
      else if (el.dataset.field === 'type') q.type = el.value;
    });
  }
  function newQuestion() {
    return { type: 'single', stem: '新题目：请在这里输入题干', options: [{ letter: 'A', text: '选项 A' }, { letter: 'B', text: '选项 B' }], answer: '', refAnswer: '', explain: '' };
  }
  function reletter() {
    state.questions.forEach(function (q) { q.options.forEach(function (o, i) { o.letter = LETTERS[i]; }); });
  }

  // ---------- 答题页 ----------
  function startQuiz(skipCollect) {
    if (!skipCollect) collectReviewEdits();
    state.questions = state.questions.filter(function (q) { return q.stem.trim() && (q.options.length >= 2 || q.type === 'short'); });
    reletter();
    if (!state.questions.length) { toast('至少需要保留一道题（选项题需 2 个选项，问答题需题干）', 'err'); return; }
    state.mode = 'quiz';
    state.index = 0;
    state.selections = {};
    state.submitted = {};
    state.shortAnswers = {};
    state.aiState = {};
    renderQuiz();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderQuiz() {
    if (state.index >= state.questions.length) { showResult(); return; }
    var q = state.questions[state.index];
    var type = typeOf(q);
    var isShort = type === 'short';
    var chosen = state.selections[state.index] || [];
    var done = !!state.submitted[state.index];
    var multi = type === 'multi' || q.answer.length > 1;
    var correctSet = q.answer.split('');
    var pct = Math.round((state.index + 1) / state.questions.length * 100);

    var editBtn = state.session ? '<button class="btn btn-ghost" data-qaction="edit-bank">编辑题目</button>' : '';
    var html = toolbarHtml(editBtn + wrongBookBtn() +
      '<button class="btn btn-ghost" data-qaction="back-home">返回历年题</button>') +
      '<div class="qz-panel"><div class="qz-progress-row"><div class="qz-progress"><i style="width:' + pct + '%"></i></div>' +
      '<span class="qz-progress-label">第 ' + (state.index + 1) + ' / ' + state.questions.length + ' 题</span></div>' +
      '<div class="qz-card"><div class="qz-card-head"><span class="qz-no">' + (state.index + 1) + '</span>' +
      '<span class="qz-badge ' + type + '">' + (TYPE_LABEL[type] || '单选题') + '</span>' +
      (q.aiFilled ? '<span class="qz-ai-tag">AI 已补全</span>' : '') + favoriteBtn(q) + '</div>' +
      '<div class="qz-stem">' + esc(q.stem) + '</div>';

    if (isShort) {
      html += '<textarea class="qz-short-input" id="qz-short" placeholder="在这里作答（主观题，提交后可对照参考答案）"' +
        (done ? ' disabled' : '') + '>' + esc(state.shortAnswers[state.index] || '') + '</textarea>';
    } else {
      html += '<div class="qz-options">';
      q.options.forEach(function (o) {
        var cls = 'qz-opt';
        var picked = chosen.indexOf(o.letter) >= 0;
        var isRight = correctSet.indexOf(o.letter) >= 0;
        if (picked) cls += ' selected';
        if (done && isRight) cls += ' correct' + (picked ? '' : ' missed');
        if (done && picked && !isRight) cls += ' wrong';
        html += '<button class="' + cls + '" data-qaction="opt" data-l="' + esc(o.letter) + '"' + (done ? ' disabled' : '') + '>' +
          '<span class="lt">' + esc(o.letter) + '</span><span>' + esc(o.text) + '</span></button>';
      });
      html += '</div>';
    }

    var aiBtn = state.session
      ? '<button class="qz-ai-btn" data-qaction="ai">✦ AI 生成' + (isShort ? '参考答案' : '答案与解析') + '</button>'
      : '<button class="qz-ai-btn" data-qaction="ai-login">🔒 登录后使用 AI</button>';
    // 结果保存在状态里，选选项、提交、翻题重建页面后仍会保留，直到采纳后清除
    var aiPanel = state.aiState[state.index] ? aiPanelHtml(state.index, state.aiState[state.index], '') : '';
    var hasSaved = isShort ? !!q.refAnswer : !!(q.answer && q.explain);
    html += '<div class="qz-ai" id="qz-ai-' + state.index + '">' + aiBtn +
      (hasSaved ? '<span class="qz-ai-saved">本题答案与解析已收录，其他人打开可直接查看</span>' : '') +
      '<div id="qz-ai-result-' + state.index + '">' + aiPanel + '</div></div>';

    if (done) {
      if (isShort) {
        html += '<div class="qz-feedback short"><div class="h">参考答案</div>' +
          (q.refAnswer ? '<div class="explain">' + esc(q.refAnswer) + '</div>' : '<div class="muted">本题暂无参考答案</div>') +
          (q.explain ? '<div class="explain">' + esc(q.explain) + '</div>' : '') +
          '<div class="muted" style="margin-top:8px">主观题不参与自动判分，请自行对照参考答案。</div></div>';
      } else {
        var ok = chosen.slice().sort().join('') === correctSet.slice().sort().join('');
        var wbItem = wrongItemOf(q);
        var need = window.WrongBook ? (WrongBook.MASTER_STREAK || 2) : 2;
        var streak = Number(wbItem && wbItem.streak) || 0;
        var wbNote = '';
        if (wbItem && ok) {
          wbNote = '<div class="qz-wb-note">' + (wbItem.mastered
            ? '这题已连续答对 ' + streak + ' 次，已移出错题本。'
            : '已连续答对 ' + streak + '/' + need + ' 次，再连对 ' + (need - streak) + ' 次就会移出错题本。') + '</div>';
        } else if (wbItem && !ok) {
          wbNote = '<div class="qz-wb-note">已收进错题本' +
            (Number(wbItem.wrong) > 1 ? '（累计错 ' + wbItem.wrong + ' 次）' : '') +
            ' · <a href="' + shareHref('wrong.html') + '">去错题本看看</a></div>';
        }
        html += '<div class="qz-feedback ' + (ok ? 'ok' : 'no') + '"><div class="h">' + (ok ? '✓ 回答正确' : '✗ 回答错误') + '</div>' +
          '<div>你的答案：' + (chosen.slice().sort().join('、') || '未选择') + '</div>' +
          '<div class="ans">正确答案：<b>' + (correctSet.join('、') || '未标注') + '</b></div>' +
          (q.explain ? '<div class="explain">' + esc(q.explain) + '</div>' : '') +
          wbNote + '</div>';
      }
    }
    html += '</div>' +
      '<div class="qz-controls"><button class="btn" data-qaction="prev"' + (state.index === 0 ? ' disabled' : '') + '>← 上一题</button>' +
      '<button class="btn btn-primary" data-qaction="submit"' + (done ? ' disabled' : '') + '>提交答案</button>' +
      '<button class="btn" data-qaction="next">' + (state.index === state.questions.length - 1 ? '查看结果' : '下一题 →') + '</button></div>' +
      '<div class="qz-key-tip">' + (isShort ? '主观题：写完后点「提交答案」查看参考答案' : '按 <kbd>1</kbd>–<kbd>8</kbd> 选项，<kbd>Enter</kbd> 提交，<kbd>←</kbd> <kbd>→</kbd> 翻题') + '</div></div>';
    appRoot.innerHTML = html;
  }

  function toggleOption(letter) {
    if (state.submitted[state.index]) return;
    var q = state.questions[state.index];
    if (typeOf(q) === 'short') return;
    var arr = state.selections[state.index] || [];
    var i = arr.indexOf(letter);
    if (typeOf(q) === 'multi' || q.answer.length > 1) {
      if (i >= 0) arr.splice(i, 1); else arr.push(letter);
      arr.sort();
    } else arr = [letter];
    state.selections[state.index] = arr;
    renderQuiz();
  }
  function submit() {
    var q = state.questions[state.index];
    if (typeOf(q) === 'short') {
      var ta = $('qz-short');
      if (ta) state.shortAnswers[state.index] = ta.value;
      state.submitted[state.index] = true;
      renderQuiz();
      return;
    }
    if (!(state.selections[state.index] || []).length) { toast('请先选择一个选项'); return; }
    var chosen = (state.selections[state.index] || []).slice();
    state.submitted[state.index] = true;
    recordAnswer(q, chosen);
    renderQuiz();
  }

  // ---------- 错题本（纯本地，按账号分区） ----------
  function syncWrongUid(merge) {
    var uid = 'guest';
    try {
      uid = window.WrongBook ? WrongBook.uidOf(state.session) : 'guest';
      state.wrongUid = uid;
      if (merge && window.WrongBook && uid !== 'guest') {
        WrongBook.mergeGuest(uid);
        // 登录后与云端合并（失败静默降级，本地记录不受影响）
        try { WrongBook.syncDown(uid); } catch (e) {}
      }
    } catch (e) {}
    return uid;
  }

  function wrongCtx() {
    return { resourceId: resourceId, resourceTitle: state.title, url: location.href };
  }

  // 提交客观题时调用：答对标记掌握，答错（或又答错）写入错题本
  function recordAnswer(q, chosen) {
    if (!window.WrongBook || !q || typeOf(q) === 'short') return null;
    try {
      var uid = state.wrongUid || syncWrongUid(false);
      var ans = String(q.answer || '').split('').sort().join('');
      if (chosen.slice().sort().join('') === ans) {
        return { right: true, item: WrongBook.markRight(uid, WrongBook.fpOf(q)) };
      }
      return { right: false, item: WrongBook.add(uid, q, chosen.join(''), wrongCtx()) };
    } catch (e) {
      return null;
    }
  }

  // 工具栏上的「错题本 N」入口
  function wrongBookBtn() {
    var n = 0;
    try { n = window.WrongBook ? WrongBook.stats(state.wrongUid).active : 0; } catch (e) { n = 0; }
    return '<a class="btn btn-ghost qz-wb-link" href="' + shareHref('wrong.html') + '" title="查看本机记录的本账号错题">错题本' +
      (n ? '<span class="qz-wb-num">' + n + '</span>' : '') + '</a>';
  }

  function questionFp(q) {
    if (window.WrongBook && window.WrongBook.fpOf) return window.WrongBook.fpOf(q);
    var base = String((q && q.stem) || '') + '#' + ((q && q.options) || []).map(function (o) { return String(o.text || ''); }).join('|');
    var h = 5381;
    for (var i = 0; i < base.length; i++) h = ((h * 33) ^ base.charCodeAt(i)) >>> 0;
    return 'f' + h.toString(36) + '_' + base.length;
  }

  async function loadFavorites() {
    state.favs = {};
    state.favGroups = [];
    if (!state.session) return;
    var uid = String(state.session.user.id);
    var r = await cloud.database.from('favorites').select('id,question_fp,group_id')
      .eq('user_id', uid);
    if (!r.error && Array.isArray(r.data)) {
      r.data.forEach(function (f) {
        if (f && f.question_fp) state.favs[String(f.question_fp)] = { id: f.id, group_id: f.group_id == null ? null : String(f.group_id) };
      });
    }
    var g = await cloud.database.from('favorite_groups').select('id,name')
      .eq('user_id', uid).order('created_at', { ascending: true });
    if (!g.error && Array.isArray(g.data)) state.favGroups = g.data;
  }

  // 按当前界面状态重绘（原先的收藏按钮调用了不存在的 render()，导致按钮不刷新）
  function render() {
    if (state.mode === 'quiz' || state.mode === 'result') renderQuiz();
    else if (state.mode === 'review') renderReview();
    else if (state.mode === 'intro') enterIntro();
  }

  function favoriteBtn(q) {
    var on = !!state.favs[questionFp(q)];
    return '<button class="btn btn-ghost btn-sm' + (on ? ' fav-on' : '') + '" data-qaction="fav-q" title="收藏这道题 / 选择分组">' +
      (on ? '★ 已收藏' : '☆ 收藏') + '</button>';
  }

  // 收藏弹窗：像 B 站那样先选收藏夹（单层分组，可当场新建）
  function openFavPicker(q) {
    if (!state.session) { toast('请先登录后再收藏', 'err'); openLogin(); return; }
    var fp = questionFp(q);
    var cur = state.favs[fp] || null;
    state.favPick = { fp: fp, q: q, cur: cur };
    renderFavPicker();
  }

  function renderFavPicker() {
    var pick = state.favPick;
    if (!pick) return;
    var curGid = pick.cur && pick.cur.group_id != null ? String(pick.cur.group_id) : '';
    var items = '<label class="fav-pick-item' + (curGid === '' ? ' active' : '') + '">' +
        '<input type="radio" name="fav-gid" value=""' + (curGid === '' ? ' checked' : '') + ' /> <span>未分组</span></label>' +
      (state.favGroups || []).map(function (g) {
        var on = curGid === String(g.id);
        return '<label class="fav-pick-item' + (on ? ' active' : '') + '">' +
          '<input type="radio" name="fav-gid" value="' + esc(g.id) + '"' + (on ? ' checked' : '') + ' /> <span>' + esc(g.name) + '</span></label>';
      }).join('');
    showModal(modalHead(pick.cur ? '收藏的题目 · 调整分组' : '收藏这道题') +
      '<div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">选择要放进的收藏分组（只有一层，不能嵌套）。</p>' +
        '<div class="fav-pick-list">' + items + '</div>' +
        '<div class="fav-new-row"><input id="fav-new-group" type="text" maxlength="30" placeholder="新建分组，如：生理学易错题" />' +
          '<button type="button" class="btn btn-sm" data-qaction="fav-new-group">新建分组</button></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        (pick.cur ? '<button type="button" class="btn btn-danger" data-qaction="fav-unfav">取消收藏</button>' : '') +
        '<button type="button" class="btn" data-qaction="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-qaction="fav-save">' + (pick.cur ? '保存分组' : '收藏') + '</button>' +
      '</div>');
  }

  function favGroupTitle(gid) {
    var g = (state.favGroups || []).filter(function (x) { return String(x.id) === String(gid); })[0];
    return g ? String(g.name || '') : '';
  }

  async function saveFavPick() {
    var pick = state.favPick;
    if (!pick || !state.session) return;
    var sel = modalRoot.querySelector('input[name="fav-gid"]:checked');
    var gid = sel && sel.value ? Number(sel.value) : null;
    var uid = String(state.session.user.id);
    var gname = gid == null ? '' : favGroupTitle(gid);
    if (pick.cur) {
      var u = await cloud.database.from('favorites').update({ group_id: gid })
        .eq('id', pick.cur.id).eq('user_id', uid).select();
      if (u.error) { toast('保存失败：' + errMessage(u.error, '请重试'), 'err'); return; }
      pick.cur.group_id = gid == null ? null : String(gid);
      state.favPick = null;
      closeModal();
      toast('已改到「' + (gname || '未分组') + '」', 'ok');
      render();
    } else {
      var r = await cloud.database.from('favorites').insert({
        user_id: uid,
        group_id: gid,
        bank_id: state.bankId ? String(state.bankId) : (resourceId || null),
        question_fp: pick.fp,
        question_json: pick.q,
        note: ''
      }).select();
      if (r.error || !r.data || !r.data.length) {
        toast('收藏失败：' + errMessage(r.error, '请重试'), 'err'); return;
      }
      state.favs[pick.fp] = { id: r.data[0].id, group_id: gid == null ? null : String(gid) };
      state.favPick = null;
      closeModal();
      toast((gname ? '已收藏到「' + gname + '」' : '已收藏') + '，可在首页「更多 → 我的收藏夹」查看', 'ok');
      render();
    }
  }

  async function createFavGroupInline() {
    if (!state.session) return;
    var input = $('fav-new-group');
    var name = input ? String(input.value || '').trim() : '';
    if (!name) { toast('请输入分组名称', 'err'); return; }
    if ((state.favGroups || []).some(function (g) { return String(g.name) === name; })) {
      toast('已有同名分组，换一个名字吧', 'err'); return;
    }
    var r = await cloud.database.from('favorite_groups').insert({
      user_id: String(state.session.user.id), name: name
    }).select();
    if (r.error || !r.data || !r.data.length) {
      toast('创建失败：' + errMessage(r.error, '请重试'), 'err'); return;
    }
    state.favGroups.push({ id: r.data[0].id, name: name });
    renderFavPicker();
    var radio = modalRoot.querySelector('input[name="fav-gid"][value="' + r.data[0].id + '"]');
    if (radio) radio.checked = true;
    toast('分组已创建并选中', 'ok');
  }

  async function unfavPick() {
    var pick = state.favPick;
    if (!pick || !pick.cur || !state.session) return;
    var d = await cloud.database.from('favorites').delete()
      .eq('id', pick.cur.id).eq('user_id', String(state.session.user.id));
    if (d.error) { toast('取消收藏失败', 'err'); return; }
    delete state.favs[pick.fp];
    state.favPick = null;
    closeModal();
    toast('已取消收藏', 'ok');
    render();
  }

  function openProposalForm() {
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    if (!state.questions.length) { toast('当前没有题目可提交', 'err'); return; }
    showModal(modalHead('申请共享识别结果') +
      '<div class="modal-body"><p class="small muted" style="margin-top:0">当前题库只保存在这台设备。提交后由管理员或学生会审核；通过前云端共享题库保持不变，通过后会自动覆盖该资料的共享题库。</p>' +
      '<div class="form-field" style="margin-bottom:12px"><label>说明（可选）</label><textarea id="proposal-note" rows="3" maxlength="500" placeholder="例如：重新识别后补全了答案与选项"></textarea></div>' +
      '<div class="small muted">共 ' + state.questions.length + ' 题　·　资料 ID ' + esc(resourceId) + '</div></div>' +
      '<div class="modal-foot"><button class="btn" data-qaction="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-qaction="proposal-submit">提交申请</button></div>');
  }

  async function submitProposal() {
    if (!state.session) { openLogin(); return; }
    if (!resourceId) { toast('私密文件暂不支持申请共享', 'err'); return; }
    var noteEl = $('proposal-note');
    var payload = {
      resource_id: Number(resourceId),
      proposer_id: String(state.session.user.id),
      proposer_name: state.session.user.email || state.session.user.name || '',
      questions: state.questions,
      parser: (state.bank && state.bank.parser) || '本机识别',
      note: noteEl ? String(noteEl.value || '').trim() : '',
      status: 'pending'
    };
    var r = await cloud.database.from('quiz_proposals').insert(payload).select();
    if (r.error || !r.data || !r.data.length) { toast('提交失败：' + errMessage(r.error, '请重试'), 'err'); return; }
    closeModal();
    toast('申请已提交，等待审核', 'ok');
  }

  function wrongItemOf(q) {
    try {
      if (!window.WrongBook) return null;
      return WrongBook.read(state.wrongUid).items[WrongBook.fpOf(q)] || null;
    } catch (e) { return null; }
  }

  function captureShort() {
    var q = state.questions[state.index];
    if (!q || typeOf(q) !== 'short') return;
    var ta = $('qz-short');
    if (ta) state.shortAnswers[state.index] = ta.value;
  }
  function next() {
    var q = state.questions[state.index];
    captureShort();
    if (!state.submitted[state.index] && typeOf(q) !== 'short') {
      if (!(state.selections[state.index] || []).length) { toast('请先选择选项，或直接点下一题跳过'); }
    }
    if (state.index < state.questions.length - 1) state.index++;
    else showResult();
    if (state.mode === 'quiz') renderQuiz();
  }
  function prev() { captureShort(); if (state.index > 0) { state.index--; renderQuiz(); } }

  // AI 一律走使用者自己填的接口：请求从浏览器直达服务商，不经过本站后端
  function aiOwnMode() {
    return !!(window.AIProvider && AIProvider.isConfigured());
  }
  // 花的是使用者自己的钱，这里只做异常保护
  function aiCallCap() { return 300; }
  function aiNotConfiguredError() {
    var e = new Error('尚未配置 AI 接口');
    e.error = { code: 'ai_not_configured', message: '' };
    return e;
  }
  function aiNeedsSetup() {
    return !window.AIProvider || !AIProvider.isConfigured();
  }
  // 未配置时直接拉起设置弹窗，避免用户点了按钮不知道去哪配
  function ensureAI() {
    if (!aiNeedsSetup()) return true;
    toast('请先填入你自己的 AI API Key（消耗你自己的额度）', 'err');
    aiOpenSettings();
    return false;
  }

  // 当前设为默认的模型优先，其余按设置里的顺序作为失败回退
  function modelCandidates(list, current) {
    var out = (list || []).filter(function (m) { return m && m !== current; });
    return current ? [current].concat(out) : out;
  }
  async function aiModelCandidates() {
    var own = window.AIProvider ? AIProvider.config() : null;
    if (!own || !own.model) throw aiNotConfiguredError();
    return modelCandidates(own.models, own.model);
  }

  async function askModel(model, systemPrompt, userContent, temperature) {
    return await AIProvider.chat({
      model: model,
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
      stream: true,
      temperature: typeof temperature === 'number' ? temperature : 0.2
    });
  }

  function buildAIPrompt(q) {
    var type = typeOf(q);
    var base = '你是本科医学题库的辅导老师，答题须依据主流医学教材与权威临床指南的知识。不要编造网址、文献链接或页码。只输出一个 JSON 对象，不要输出 JSON 以外的任何文字。';
    if (type === 'short') {
      return {
        system: base + '格式为 {"refAnswer":"参考答案要点，分点简洁","explain":"补充说明或易错点，1-2 句","basis":"依据的教材或指南名称/核心知识点"}。',
        user: '题型：问答题\n题干：' + q.stem +
          (q.refAnswer ? '\n题库现有参考答案（仅供参考，请独立判断）：' + q.refAnswer : '') +
          '\n请给出参考答案要点。'
      };
    }
    var opts = q.options.map(function (o, j) { return LETTERS[j] + '. ' + o.text; }).join('\n');
    return {
      system: base + '格式为 {"answer":"A","explain":"简明解析，2-4句","basis":"依据的教材或指南名称/核心知识点"}。answer 为选项字母，多选题按 A、B、C 升序排列（如 ABD），判断题 A=正确、B=错误；无法确定时 answer 为空字符串，并在 explain 中说明。',
      user: '题型：' + (TYPE_LABEL[type] || '单选题') + '\n题干：' + q.stem + '\n选项：\n' + opts +
        (q.answer ? '\n题库现有标注答案（仅供参考，请独立判断）：' + q.answer : '') + '\n请给出答案和解析。'
    };
  }

  async function askWithFallback(systemPrompt, userPrompt) {
    var candidates = await aiModelCandidates();
    var last = null;
    for (var i = 0; i < candidates.length; i++) {
      try { return await askModel(candidates[i], systemPrompt, userPrompt); }
      catch (e) { last = e; }
    }
    throw last || aiNotConfiguredError();
  }

  // ---------- 图片 / 扫描版 PDF 识题（调用带视觉能力的模型） ----------
  var OCR_MAX_PAGES = 20;        // 单次最多识别 20 页，避免额度被一次耗尽
  var OCR_MAX_EDGE = 1500;       // 图片长边上限，压缩后再传，减少 token
  var DEFAULT_OCR_SYSTEM = '你是医学题库的录入助手。请把图片中的试题严格按原样转录为纯文本，不要作答、不要解释、不要使用 Markdown 代码块。格式要求：' +
    '1) 题号保留在行首，如「1.」「2、」「（3）」；2) 题干单独成行；3) 每个选项单独成行并以「A. 」「B. 」开头，即使原图里选项排成一行也要拆成多行；' +
    '4) 判断题的题干原样输出，若图中已标出答案（√/×/对/错），紧接下一行写「答案：A」或「答案：B」；' +
    '5) 选择题若图中标有答案或解析，分别另起一行写「答案：C」「解析：…」；6) 简答题、名词解释的参考答案另起一行以「参考答案：」开头，多个分点保留（1）（2）编号；' +
    '7) 试卷标题、使用说明、注意事项、页码、得分栏不要输出；8) 看不清的字用「□」占位，不要猜。' +
    '9) 两栏排版时先按左栏从上到下、再按右栏从上到下输出，不要把左右两栏同一行的文字拼在一起。';
  var OCR_PROMPT_KEY = 'sloffde.quiz.ocrPrompt.v1';
  function ocrPrompt() {
    try {
      var s = window.localStorage.getItem(OCR_PROMPT_KEY);
      return s && s.trim() ? s : DEFAULT_OCR_SYSTEM;
    } catch (e) { return DEFAULT_OCR_SYSTEM; }
  }
  function setOcrPrompt(s) {
    try {
      if (!s || !s.trim() || s.trim() === DEFAULT_OCR_SYSTEM) window.localStorage.removeItem(OCR_PROMPT_KEY);
      else window.localStorage.setItem(OCR_PROMPT_KEY, s.trim());
    } catch (e) { toast('浏览器拒绝写入本地存储，提示词只在本次会话有效', 'err'); }
  }

  async function visionModelCandidates() {
    var own = window.AIProvider ? AIProvider.config() : null;
    if (!own) throw aiNotConfiguredError();
    var v = own.visionModel || own.model;
    if (!v) throw aiNotConfiguredError();
    return modelCandidates(own.visionModels, own.visionModel || v);
  }

  async function askVision(dataUrl, hint) {
    if (aiNeedsSetup()) throw aiNotConfiguredError();
    // 自带额度时必须有独立的视觉模型，否则拿文字模型发图片只会报参数错误
    if (aiOwnMode() && !AIProvider.config().visionModel) {
      var ve = new Error('未配置图片模型');
      ve.error = { code: 'vision_not_configured', message: '' };
      throw ve;
    }
    var content = [
      { type: 'text', text: hint || '请转录这张图片中的全部试题。' },
      { type: 'image_url', image_url: { url: dataUrl } }
    ];
    var ids = await visionModelCandidates();
    var last = null;
    for (var i = 0; i < ids.length; i++) {
      try { return await askModel(ids[i], ocrPrompt(), content, 0.1); }
      catch (e) { last = e; }
    }
    throw last || aiNotConfiguredError();
  }

  // 把任意图片压到长边 OCR_MAX_EDGE 内的 JPEG dataURL（顺带处理 EXIF 方向）
  async function blobToJpegDataUrl(blob) {
    var bmp = null;
    try {
      if (window.createImageBitmap) {
        bmp = await window.createImageBitmap(blob, { imageOrientation: 'from-image' });
      }
    } catch (e) { bmp = null; }
    if (!bmp) {
      bmp = await new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(blob), img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('图片读取失败，可能格式不受支持')); };
        img.src = url;
      });
    }
    var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    if (!w || !h) throw new Error('图片尺寸异常，无法识别');
    var scale = Math.min(1, OCR_MAX_EDGE / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(bmp, 0, 0, cw, ch);
    if (bmp.close) { try { bmp.close(); } catch (e) {} }
    return canvas.toDataURL('image/jpeg', 0.86);
  }

  // PDF 每页渲染成图片（扫描版 PDF 没有文字层时用）
  async function pdfPageImages(arrayBuffer, maxPages) {
    if (!window.pdfjsLib) throw new Error('PDF 解析组件未加载，请强制刷新页面（Ctrl+F5）');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js?v=20261130a';
    var pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    var total = pdf.numPages, n = Math.min(total, maxPages || OCR_MAX_PAGES);
    var out = [];
    for (var p = 1; p <= n; p++) {
      var page = await pdf.getPage(p);
      var vp = page.getViewport({ scale: 2 });
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      out.push({ page: p, dataUrl: canvas.toDataURL('image/jpeg', 0.85) });
    }
    return { pages: out, total: total, used: n };
  }

  function isImageName(name) {
    return /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(String(name || ''));
  }

  // 统一入口：文字文档走文本解析，图片 / 扫描版 PDF 走 AI 视觉识别
  async function blobToDocument(blob, fileName, onStep, forceVision) {
    var lower = String(fileName || '').toLowerCase();
    var step = typeof onStep === 'function' ? onStep : function () {};
    if (isImageName(lower)) {
      step('正在压缩图片…');
      var oneUrl = await blobToJpegDataUrl(blob);
      step('正在用 AI 识别图片中的题目…');
      var oneText = await askVision(oneUrl);
      return { text: oneText, mode: 'ocr', pages: 1 };
    }
    if (/\.pdf$/.test(lower)) {
      var buf = await blob.arrayBuffer();
      if (!forceVision) {
        step('正在读取 PDF 文字层…');
        var plain = '';
        try { plain = await pdfText(buf); } catch (e) { plain = ''; }
        if (String(plain).replace(/\s/g, '').length >= 120) return { text: plain, mode: 'text', pages: 1 };
        // 文字太少 → 大概率是扫描件，逐页渲染后交给视觉模型
        step('该 PDF 没有文字层，转为图片识别…');
      } else {
        step('正在把 PDF 逐页交给 AI 转录…');
      }
      var imgs = await pdfPageImages(buf);
      var parts = [];
      for (var i = 0; i < imgs.pages.length; i++) {
        step('正在识别第 ' + imgs.pages[i].page + ' / ' + imgs.used + ' 页' +
          (imgs.total > imgs.used ? '（共 ' + imgs.total + ' 页，本次只识别前 ' + imgs.used + ' 页）' : '') + '…');
        parts.push(await askVision(imgs.pages[i].dataUrl, '这是试卷的第 ' + imgs.pages[i].page + ' 页，请转录其中的全部试题。'));
      }
      return { text: parts.join('\n'), mode: 'ocr', pages: imgs.used, totalPages: imgs.total };
    }
    step('正在读取文档文字…');
    return { text: await blobToText(blob, fileName), mode: 'text', pages: 1 };
  }

  function parseAIOutput(raw) {
    var s = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    var obj = null;
    try { obj = JSON.parse(s); } catch (e) {
      var m = s.match(/\{[\s\S]*\}/);
      if (m) { try { obj = JSON.parse(m[0]); } catch (e2) { obj = null; } }
    }
    if (obj && typeof obj === 'object') {
      var letters = String(obj.answer || '').toUpperCase().replace(/[^A-H]/g, '').split('')
        .filter(function (c, i, a) { return a.indexOf(c) === i; }).sort().join('');
      return {
        answer: letters,
        refAnswer: String(obj.refAnswer || obj.referenceAnswer || '').trim(),
        explain: String(obj.explain || '').trim(),
        basis: String(obj.basis || '').trim()
      };
    }
    var am = s.match(/答案\s*[:：]?\s*([A-Ha-h]{1,8})/);
    var em = s.match(/解析\s*[:：]?\s*([\s\S]{1,600})/);
    return {
      answer: am ? am[1].toUpperCase().split('').filter(function (c, i, a) { return a.indexOf(c) === i; }).sort().join('') : '',
      refAnswer: '',
      explain: em ? em[1].trim() : s.slice(0, 600),
      basis: ''
    };
  }

  // 错误文案统一由 AIProvider 归类（401/429/CORS/未配置/无图片模型…）
  function aiErrorText(e) {
    if (window.AIProvider && e && e.error && e.error.code) return AIProvider.humanError(e);
    return errMessage(e, 'AI 生成失败，请稍后重试');
  }
  function aiPanelHtml(idx, hit, note) {
    var q = state.questions[idx] || {};
    var isShort = typeOf(q) === 'short';
    var warn = !isShort && q.answer && hit.answer && q.answer !== hit.answer
      ? '<div class="muted" style="margin-top:4px">注意：题库标注为 ' + esc(q.answer) + '，与 AI 结果不同，请核对。</div>' : '';
    var main = isShort
      ? (hit.refAnswer
        ? '<b>参考答案</b><div style="margin-top:6px;white-space:pre-wrap;line-height:1.7">' + esc(hit.refAnswer) + '</div>'
        : '<b>AI 未给出答案要点</b>')
      : '<b>推荐答案：' + esc(hit.answer || '未能确定') + '</b>' + warn;
    return '<div class="qz-ai-panel"><div class="h">✦ AI 生成结果</div>' +
      '<div class="box">' + main + '</div>' +
      (hit.explain ? '<div class="explain">' + esc(hit.explain) + '</div>' : '') +
      (hit.basis ? '<div class="src"><b>参考依据</b><span>' + esc(hit.basis) + '</span></div>' : '') +
      (note ? '<div class="muted" style="margin-top:8px">' + esc(note) + '</div>' : '') +
      ((hit.answer || hit.refAnswer) ? '<button class="btn btn-sm" data-qaction="adopt-ai" style="margin-top:10px">采纳并保存到云端</button>' : '') +
      '</div>';
  }
  function renderAIPanel(idx, hit, note) {
    var box = $('qz-ai-result-' + idx);
    if (!box) return;
    box.innerHTML = aiPanelHtml(idx, hit, note);
  }

  async function runAI(btn) {
    if (!needMaintain('AI 生成仅对管理员和学生会开放')) return;
    if (!ensureAI()) return;
    var idx = state.index, q = state.questions[idx];
    if (!q || state.aiBusy) return;
    var box = $('qz-ai-result-' + idx);
    if (!box) return;
    if (state.aiCalls >= aiCallCap()) {
      box.innerHTML = '<div class="qz-ai-panel"><div class="h">✦ 次数已达上限</div><div class="box">本次浏览已生成 ' + state.aiCalls + ' 次，请重新打开答题页再试。</div></div>';
      return;
    }
    state.aiBusy = true;
    state.aiCalls++;
    btn.disabled = true;
    btn.innerHTML = '<span class="qz-spinner-sm"></span>AI 正在分析…';
    box.innerHTML = '<div class="qz-ai-loading"><span class="qz-spinner-sm"></span>' +
      '正在调用你的 AI 接口（' + esc(AIProvider.config().model) + '）' +
      '，依据教材知识生成' +
      (typeOf(q) === 'short' ? '参考答案…' : '答案与解析…') + '</div>';
    try {
      var p = buildAIPrompt(q);
      var text = await askWithFallback(p.system, p.user);
      if (!text.trim()) throw new Error('AI 没有返回内容，请重试');
      var hit = parseAIOutput(text);
      state.aiState[idx] = hit;
      renderAIPanel(idx, hit, '由你配置的 ' + AIProvider.summary().text + ' 生成，请对照教材核对；接口不提供实时网页检索。');
      btn.disabled = false; btn.textContent = '✦ 重新生成';
    } catch (e) {
      var msg = aiErrorText(e);
      box.innerHTML = '<div class="qz-ai-panel"><div class="h">✦ AI 生成失败</div><div class="box">' + esc(msg) + '</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
        '<button class="btn btn-sm" data-qaction="ai">重新生成</button>' +
        '<button class="btn btn-sm btn-ghost" data-qaction="ai-settings">⚙ AI 接口设置</button></div></div>';
      btn.disabled = false; btn.textContent = '✦ 重新生成';
    } finally {
      state.aiBusy = false;
    }
  }

  // 采纳后立即写入云端题库，之后所有人打开都能看到答案与解析，不必再跑 AI
  async function adoptAI() {
    var idx = state.index, hit = state.aiState[idx], q = state.questions[idx];
    if (!hit || !q) return;
    if (typeOf(q) === 'short') {
      if (!hit.refAnswer) return;
      q.refAnswer = hit.refAnswer;
    } else {
      if (!hit.answer) return;
      q.answer = hit.answer;
    }
    if (hit.explain) q.explain = hit.explain;
    q.aiFilled = true;
    // 采纳后才关闭 AI 面板；选选项、提交、翻题都不会清除它
    delete state.aiState[idx];
    delete state.submitted[idx];
    state.selections[idx] = [];
    renderQuiz();
    if (!state.session) { toast('已采纳答案与解析', 'ok'); return; }
    toast('已采纳，正在保存到云端…');
    var ok = await saveBank(state.questions);
    state.cloudReady = state.cloudReady || ok;
    toast(ok ? '已保存到云端，其他人打开就能看到答案与解析' : '已采纳，但云端保存失败，请到「编辑题目」点保存', ok ? 'ok' : 'err');
  }

  function setFillBar(html) { var el = $('qz-fill-bar'); if (el) el.innerHTML = html; }

  // 批量补全：逐题调用后端 AI，全部完成后一次性保存到云端
  async function aiFillAll() {
    if (!needMaintain('AI 补全仅对管理员和学生会开放')) return;
    if (!ensureAI()) return;
    if (state.aiBusy) { toast('AI 正在处理，请稍候', 'err'); return; }
    collectReviewEdits();
    var targets = [];
    state.questions.forEach(function (q, i) {
      var need = typeOf(q) === 'short' ? !q.refAnswer : !q.answer;
      if (need) targets.push(i);
    });
    if (!targets.length) { toast('所有题目都已有答案，无需补全', 'ok'); return; }
    if (state.aiCalls >= aiCallCap()) { toast('本次浏览的 AI 次数已用完，请刷新页面再试', 'err'); return; }
    if (targets.length > aiCallCap() - state.aiCalls) targets = targets.slice(0, aiCallCap() - state.aiCalls);

    state.aiBusy = true;
    var filled = 0, failed = 0, total = targets.length;
    function bar(msg) { setFillBar('<div class="qz-fill-bar"><span class="qz-spinner-sm"></span>' + esc(msg) + '</div>'); }
    bar('正在用 AI 补全 0 / ' + total + ' 题…');
    for (var k = 0; k < total; k++) {
      var q = state.questions[targets[k]];
      bar('正在用 AI 补全 ' + (k + 1) + ' / ' + total + ' 题（第 ' + (targets[k] + 1) + ' 题）…');
      try {
        var p = buildAIPrompt(q);
        var text = await askWithFallback(p.system, p.user);
        state.aiCalls++;
        var hit = parseAIOutput(text), got = false;
        if (typeOf(q) === 'short') { if (hit.refAnswer) { q.refAnswer = hit.refAnswer; got = true; } }
        else if (hit.answer) { q.answer = hit.answer; got = true; }
        if (hit.explain) q.explain = hit.explain;
        if (got) { q.aiFilled = true; filled++; } else failed++;
      } catch (e) {
        failed++;
        var code = (e && e.error && e.error.code) || '';
        if (code.indexOf('quota_') === 0 || code.indexOf('auth_') === 0) {
          state.aiBusy = false; setFillBar('');
          renderReview();
          toast(aiErrorText(e), 'err');
          return;
        }
      }
    }
    state.aiBusy = false;
    setFillBar('');
    var saved = await saveBank(state.questions);
    state.cloudReady = state.cloudReady || saved;
    renderReview();
    toast('AI 补全 ' + filled + ' 题' + (failed ? '，' + failed + ' 题未成功需手动填写' : '') +
      (saved ? '，已保存到云端' : '，但云端保存失败，请手动点保存'), saved ? 'ok' : 'err');
  }

  // ---------- 导出带答案与解析的 Word ----------
  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
    }).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  }
  function docParagraph(text, opt) {
    opt = opt || {};
    var size = opt.size || 24;
    var rpr = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman"/>' +
      (opt.bold ? '<w:b/>' : '') + (opt.color ? '<w:color w:val="' + opt.color + '"/>' : '') +
      '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr>';
    var ppr = '<w:pPr>' + (opt.align ? '<w:jc w:val="' + opt.align + '"/>' : '') +
      '<w:spacing w:before="' + (opt.before || 0) + '" w:after="' + (opt.after || 80) + '" w:line="320" w:lineRule="auto"/>' +
      rpr + '</w:pPr>';
    var runs = String(text).split('\n').map(function (t) {
      return '<w:r>' + rpr + '<w:t xml:space="preserve">' + xmlEsc(t) + '</w:t></w:r>';
    }).join('<w:r><w:br/></w:r>');
    return '<w:p>' + ppr + runs + '</w:p>';
  }
  async function exportDocx() {
    if (!window.JSZip) { toast('导出组件未加载，请按 Ctrl+F5 刷新后重试', 'err'); return; }
    collectReviewEdits();
    if (!state.questions.length) { toast('还没有题目可导出', 'err'); return; }
    var body = docParagraph(state.title || '题库', { bold: true, size: 32, align: 'center', after: 120 });
    body += docParagraph('共 ' + state.questions.length + ' 题　·　导出时间 ' + new Date().toLocaleString('zh-CN'),
      { size: 18, align: 'center', color: '888888', after: 240 });
    state.questions.forEach(function (q, i) {
      var t = typeOf(q);
      body += docParagraph((i + 1) + '. ' + (t === 'short' ? '' : '[' + TYPE_LABEL[t] + '] ') + String(q.stem).replace(/\n/g, ' '),
        { bold: true, size: 24, before: 140 });
      if (t !== 'short') {
        q.options.forEach(function (o, j) { body += docParagraph(LETTERS[j] + '. ' + o.text, { size: 24 }); });
      }
      var ans = t === 'short' ? (q.refAnswer || '（待补充）') : (q.answer || '（未标注）');
      body += docParagraph('答案：' + ans, { size: 22, color: '1F5FBF' });
      if (q.explain) body += docParagraph('解析：' + q.explain, { size: 22, color: '555555' });
    });
    var docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1200" w:bottom="1440" w:left="1200" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>' +
      '</w:body></w:document>';
    var zip = new window.JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '</w:styles>');
    zip.file('word/document.xml', docXml);
    var blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (state.title || '题库').replace(/[\\/:*?"<>|]/g, '_') + '-含答案解析.docx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    toast('已导出 Word 文档，可直接发给同学', 'ok');
  }

  function showResult() {
    state.mode = 'result';
    var total = 0, right = 0, subjective = 0, wrongN = 0, list = '';
    state.questions.forEach(function (q, i) {
      if (typeOf(q) === 'short') {
        subjective++;
        list += '<div class="qz-result-item"><div class="rh"><span class="tag sub">主观题</span>' +
          '<span>' + (i + 1) + '. ' + esc(q.stem) + '</span></div>' +
          '<div class="ra">你的作答：' + (esc(state.shortAnswers[i] || '').replace(/\n/g, ' ') || '未作答') +
          '　参考答案：' + (esc(q.refAnswer || '').slice(0, 60).replace(/\n/g, ' ') || '未收录') + '</div></div>';
        return;
      }
      total++;
      var c = (state.selections[i] || []).slice().sort().join('');
      var a = q.answer.split('').sort().join('');
      var ok = c === a;
      if (ok) right++; else wrongN++;
      list += '<div class="qz-result-item"><div class="rh"><span class="tag ' + (ok ? 'ok' : 'no') + '">' + (ok ? '正确' : '错误') + '</span>' +
        '<span>' + (i + 1) + '. ' + esc(q.stem) + '</span></div>' +
        '<div class="ra">你的答案：' + (c || '未答') + '　正确答案：' + (a || '未标注') + '</div></div>';
    });
    var rate = total ? Math.round(right / total * 100) : 0;
    appRoot.innerHTML = toolbarHtml('') +
      '<div class="qz-panel"><div style="text-align:center">' +
      (total
        ? '<div class="qz-score">' + right + ' / ' + total + '</div>' +
          '<div class="qz-score-sub">答对 ' + right + ' 题，正确率 ' + rate + '%' +
          (subjective ? '（另有 ' + subjective + ' 道问答题不计入自动判分）' : '') + '</div>'
        : '<div class="qz-score">' + subjective + ' 题</div>' +
          '<div class="qz-score-sub">本次全部是问答题，请对照下方参考答案自评</div>') + '</div>' +
      (wrongN ? '<div class="qz-wb-result">本次答错 <b>' + wrongN + ' 题</b>，已自动收进错题本（只存在这台设备上）。' +
        '<a href="' + shareHref('wrong.html') + '">去错题本重做 →</a></div>' : '') +
      '<div class="qz-result-list">' + list + '</div>' +
      '<div class="qz-controls"><button class="btn btn-primary" data-qaction="again">再做一次</button>' +
      '<a class="btn" href="' + shareHref('wrong.html') + '">错题本</a>' +
      '<button class="btn" data-qaction="edit-bank">编辑题目</button>' +
      '<button class="btn btn-ghost" data-qaction="back-home">返回历年题</button></div></div>';
  }

  // ---------- 登录 / 注册（统一由 auth.js 提供，三个页面共用） ----------
  function openLogin() {
    if (!window.AppAuth) { toast("认证组件未加载，请刷新页面", "err"); return; }
    window.AppAuth.openLogin(async function (session) {
      state.session = session;
      renderUserArea();
      syncWrongUid(true);
      toast("登录成功", "ok");
      afterAuthView();
    });
  }

  function afterAuthView() {
    if (state.mode === "intro") enterIntro();
    else if (state.mode === "quiz" || state.mode === "result") renderQuiz();
    else if (state.mode === "review") {
      if (canMaintain()) renderReview();
      else if (state.questions.length) startQuiz(true);
      else enterIntro();
    }
  }

  async function signOut() {
    if (window.AppAuth) await window.AppAuth.signOut();
    state.session = null; renderUserArea(); toast("已退出", "ok");
    syncWrongUid(false);
    afterAuthView();
  }


  // ---------- 文档自动识别 ----------
  async function autoParse(forceVision) {
    if (!state.session) { toast('请先登录后再自动识别', 'err'); openLogin(); return; }
    if (!state.resource) { toast('资料信息缺失', 'err'); return; }
    if (forceVision && !ensureAI()) return;
    toast(forceVision ? '正在用 AI 重新转录…' : '正在下载并识别文档…');
    try {
      var dl = await cloud.storage.download(state.resource.file_path);
      if (dl.error || !dl.data) throw new Error(errMessage(dl.error, '文件下载失败'));
      var doc = await blobToDocument(dl.data, state.resource.file_name, function (step) {
        setFillBar('<div class="qz-fill-bar"><span class="qz-spinner-sm"></span>' + esc(step) + '</div>');
      }, forceVision);
      setFillBar('');
      var text = doc.text;
      var qs = parsePlainText(text);
      if (qs.meta && qs.meta.title && !state.title) state.title = qs.meta.title;
      if (!qs.length) {
        appRoot.innerHTML = toolbarHtml('') + '<div class="qz-panel state-block"><div class="big">🔍</div><h3>没有识别到题目</h3>' +
          '<p>文本共 ' + text.length + ' 字。目前支持题号开头（1. / （1） / 第1题）并以 A. B. C. 列出选项，或判断题（√ / × / 对 / 错），或「一、判断题」「二、简答题」分节，问答题答案以「答：」「参考答案：」开头，或 Ginkgo 的 ## mcqs 格式。</p>' +
          '<button class="btn btn-primary" data-qaction="blank-bank">手动新建题库</button></div>';
        return;
      }
      state.questions = normalizeQuestions(qs);
      reletter();
      state.cloudReady = false;
      saveDraft(state.questions);   // 重新识别只保留到本机，不覆盖云端默认
      enterReview(false);
      toast('识别到 ' + qs.length + ' 道题（引擎 ' + PARSER_VERSION + (doc.mode === 'ocr' ? ' · 图片识别' : '') + '）' +
        (doc.mode === 'ocr' && doc.totalPages ? '，已识别 ' + doc.pages + '/' + doc.totalPages + ' 页' : '') +
        (qs.meta && qs.meta.ignored ? '，已剔除 ' + qs.meta.ignored + ' 段非题目内容' : '') + '，已存为本机版本（未共享），请核对', 'ok');
    } catch (e) {
      setFillBar('');
      var cfgCode = (e && e.error && e.error.code) || '';
      if (cfgCode === 'ai_not_configured' || cfgCode === 'vision_not_configured') {
        toast(cfgCode === 'vision_not_configured' ? '请先填一个支持图片的模型' : '图片 / 扫描件要靠 AI 识别，请先填入你自己的接口', 'err');
        if (window.AIProvider) AIProvider.openSettings(function () { toast('AI 接口已保存，请重新识别', 'ok'); });
        return;
      }
      toast('识别失败：' + aiErrorText(e), 'err');
    }
  }

  // ---------- 图片识题（拍照 / 截图 / 扫描件） ----------
  function openImageOcr() {
    if (!needMaintain('图片识题仅对管理员和学生会开放')) return;
    if (!ensureAI()) return;
    if (aiOwnMode() && !AIProvider.config().visionModel) {
      toast('当前接口没有填图片模型，图片识题不可用；可补一个支持视觉的模型', 'err');
      aiOpenSettings();
      return;
    }
    var has = state.questions.length > 0;
    showModal(modalHead('拍照 / 图片识题') +
      '<div class="modal-body">' +
      '<p class="qz-tip">选一张试卷照片、手机截图或扫描件，AI 会把里面的题目转录成可编辑的题库。建议光线均匀、不要歪斜，一页一张效果最好。</p>' +
      '<label class="form-field"><span>选择图片</span>' +
      '<input type="file" id="ocr-file" accept="image/*" multiple /></label>' +
      '<div id="ocr-progress" class="qz-fill-bar" style="display:none"></div>' +
      '<p class="qz-tip" style="margin-top:10px">识别会消耗 AI 额度；一次最多 6 张。识别完成后可在核对页修改。</p>' +
      '</div>' +
      '<div class="modal-foot">' +
      '<button class="btn" data-qaction="close-modal">取消</button>' +
      (has ? '<button class="btn" data-qaction="ocr-run" data-mode="append">识别并追加</button>' +
             '<button class="btn btn-primary" data-qaction="ocr-run" data-mode="replace">识别并替换</button>'
           : '<button class="btn btn-primary" data-qaction="ocr-run" data-mode="replace">开始识别</button>') +
      '</div>');
  }

  async function runImageOcr(mode) {
    var input = $('ocr-file');
    var files = input && input.files ? Array.prototype.slice.call(input.files) : [];
    if (!files.length) { toast('请先选择图片', 'err'); return; }
    if (files.length > 6) { toast('一次最多识别 6 张，请分次上传', 'err'); return; }
    var box = $('ocr-progress');
    function step(msg) {
      if (!box) return;
      box.style.display = '';
      box.innerHTML = '<span class="qz-spinner-sm"></span>' + esc(msg);
    }
    var parts = [], failed = [];
    for (var i = 0; i < files.length; i++) {
      try {
        step('正在识别第 ' + (i + 1) + ' / ' + files.length + ' 张：' + files[i].name);
        var url = await blobToJpegDataUrl(files[i]);
        var text = await askVision(url, files.length > 1
          ? '这是同一份试卷的第 ' + (i + 1) + ' 张图片，请转录其中的全部试题。'
          : '请转录这张图片中的全部试题。');
        state.aiCalls++;
        if (text && text.trim()) parts.push(text.trim());
      } catch (e) {
        failed.push(files[i].name);
        var code = (e && e.error && e.error.code) || '';
        if (code === 'ai_not_configured' || code === 'vision_not_configured') {
          if (box) box.style.display = 'none';
          toast(code === 'vision_not_configured' ? '请先填一个支持图片的模型' : '请先配置你自己的 AI 接口', 'err');
          AIProvider.openSettings(function () { toast('AI 接口已保存，请重新识别', 'ok'); });
          return;
        }
        if (code.indexOf('quota_') === 0 || code.indexOf('auth_') === 0 ||
            code === 'quota_exceeded' || code === 'auth_invalid_key') {
          if (box) box.style.display = 'none';
          toast(aiErrorText(e), 'err');
          return;
        }
      }
    }
    if (box) box.style.display = 'none';
    if (!parts.length) { toast('没有识别到文字，请换一张更清晰的图片', 'err'); return; }
    var qs = parsePlainText(parts.join('\n'));
    if (!qs.length) {
      showModal(modalHead('没有识别到题目') + '<div class="modal-body"><div class="empty"><div class="big">🔍</div>' +
        '<h3>识别到文字，但没找到题目结构</h3><p>可以尝试更清晰的照片，或在核对页用「＋ 末尾加题」手动补录。</p></div></div>' +
        '<div class="modal-foot"><button class="btn" data-qaction="close-modal">关闭</button></div>');
      return;
    }
    var added = normalizeQuestions(qs);
    if (mode === 'append' && state.questions.length) {
      state.questions = state.questions.concat(added);
    } else {
      state.questions = added;
    }
    reletter();
    state.cloudReady = false;
    closeModal();
    enterReview(false);
    toast('识别到 ' + qs.length + ' 道题' + (failed.length ? '，' + failed.length + ' 张失败' : '') + '，请核对', 'ok');
  }

  // ---------- 题目整理器 ----------
  var tkLog = [];

  function toolkitStats() {
    var qs = state.questions;
    var missOpt = 0, missAns = 0, missExp = 0, shortN = 0;
    qs.forEach(function (q) {
      var t = typeOf(q);
      if (t === 'short') { shortN++; if (!q.refAnswer) missAns++; }
      else {
        if ((q.options || []).length < 4) missOpt++;
        if (!q.answer) missAns++;
      }
      if (!q.explain) missExp++;
    });
    var seen = {}, dup = 0;
    qs.forEach(function (q) {
      var fp = qFingerprint(q);
      if (seen[fp]) dup++; else seen[fp] = 1;
    });
    return { total: qs.length, missOpt: missOpt, missAns: missAns, missExp: missExp, shortN: shortN, dup: dup };
  }

  function openToolkit() {
    if (!needMaintain('题目整理仅对管理员和学生会开放')) return;
    collectReviewEdits();
    tkLog = [];
    renderToolkit();
  }

  function renderToolkit() {
    var st = toolkitStats();
    var row = function (id, title, desc, btn, disabled) {
      return '<div class="tk-item"><div class="tk-info"><b>' + title + '</b><span>' + desc + '</span></div>' +
        '<button class="btn btn-sm" data-qaction="' + id + '"' + (disabled ? ' disabled' : '') + '>' + btn + '</button></div>';
    };
    showModal(modalHead('🛠 题目整理器') +
      '<div class="modal-body">' +
      '<div class="tk-stats">' +
        '<div class="tk-stat"><b>' + st.total + '</b><span>总题数</span></div>' +
        '<div class="tk-stat' + (st.missOpt ? ' warn' : '') + '"><b>' + st.missOpt + '</b><span>选项不足 4 个</span></div>' +
        '<div class="tk-stat' + (st.missAns ? ' warn' : '') + '"><b>' + st.missAns + '</b><span>缺答案</span></div>' +
        '<div class="tk-stat' + (st.dup ? ' warn' : '') + '"><b>' + st.dup + '</b><span>重复题</span></div>' +
      '</div>' +
      row('tk-clean', '① 清理与标准化', '去掉题干开头残留的题号、选项里的「A.」前缀与尾部 √/× 标记，压缩多余空格，答案统一为大写字母', '立即清理') +
      row('tk-dedup', '② 合并重复题', '题干与选项都相同的题合并为一道，保留已有的答案、解析与参考答案', '合并' + (st.dup ? ' ' + st.dup + ' 题' : ''), !st.dup) +
      row('tk-split', '③ 拆分题干里的答案', '把「1. 简述xxx 答：yyy」里混在题干中的答案拆到参考答案，题干只留问题', '批量拆分') +
      row('tk-fill-opt', '④ 补全缺失选项', '对选项少于 4 个的选择题，用 AI 补齐为 4 个（保留已有选项文字与正确答案字母）', 'AI 补全' + (st.missOpt ? ' ' + st.missOpt + ' 题' : ''), !st.missOpt) +
      row('tk-fill-ans', '⑤ 补全答案与解析', '对没有答案的题，用 AI 生成答案与解析（问答题生成参考答案），完成后自动保存到云端', 'AI 补全' + (st.missAns ? ' ' + st.missAns + ' 题' : ''), !st.missAns) +
      '<p class="qz-tip" style="margin:12px 0 0">①–③ 是本地规则，瞬间完成、不消耗额度；④–⑤ 调用 AI，逐题进行，可以随时关闭窗口中止。改动后回核对页记得点「保存到云端」。</p>' +
      '<div id="tk-log">' + (tkLog.length ? '<ul class="tk-log">' + tkLog.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') + '</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-qaction="close-modal">关闭</button>' +
      '<button class="btn btn-primary" data-qaction="tk-done">完成，回到核对页</button></div>');
  }

  function tkNote(msg) { tkLog.push(msg); }

  function tkClean() {
    collectReviewEdits();
    var r = cleanQuestions(state.questions);
    tkNote(r.changed ? '清理完成：' + r.changed + ' 道题有改动' : '清理完成：没有需要改动的内容');
    renderToolkit();
    renderReview();
  }

  function tkDedup() {
    collectReviewEdits();
    var r = dedupeQuestions(state.questions);
    tkNote(r.removed ? '合并完成：去掉 ' + r.removed + ' 道重复题，现共 ' + r.left + ' 题' + (r.merged ? '（补全了 ' + r.merged + ' 处空白）' : '')
      : '没有发现重复题');
    renderToolkit();
    renderReview();
  }

  function tkSplit() {
    collectReviewEdits();
    var r = splitStemAnswers(state.questions);
    tkNote(r.changed ? '拆分完成：' + r.changed + ' 道题的题干已分离出答案' : '没有发现题干里带答案的题');
    renderToolkit();
    renderReview();
  }

  // AI 补全选项：只补缺失的字母位，已有选项文字原样保留
  function buildOptionPrompt(q) {
    var cur = q.options.map(function (o, j) { return LETTERS[j] + '. ' + o.text; }).join('\n');
    var answerInRange = q.answer && q.answer.split('').every(function (c) { return LETTERS.indexOf(c) < q.options.length; });
    return {
      system: '你是本科医学题库的编辑。只输出一个 JSON 对象，不要输出其它文字。' +
        '格式：{"options":["选项A","选项B","选项C","选项D"],"note":"一句话说明"}。' +
        '规则：已有的选项文字必须原样保留、顺序不变；只补齐缺失的选项位；新增选项应是同一知识点下容易混淆的干扰项，长度与已有选项接近；不要重复已有内容。',
      user: '题型：' + (TYPE_LABEL[typeOf(q)] || '单选题') + '\n题干：' + q.stem + '\n现有选项：\n' + cur + '\n' +
        (answerInRange
          ? '正确答案字母：' + q.answer + '（已存在，请勿改动其内容）'
          : (q.answer ? '正确答案字母：' + q.answer + '（该选项内容在原文档中缺失，请给出符合正确答案的选项内容）' : '')) +
        '\n请补全为 4 个选项（A、B、C、D）。'
    };
  }

  async function tkFillOptions() {
    collectReviewEdits();
    var targets = [];
    state.questions.forEach(function (q, i) {
      if (typeOf(q) !== 'short' && (q.options || []).length > 0 && q.options.length < 4) targets.push(i);
    });
    if (!targets.length) { toast('没有需要补全选项的题', 'ok'); return; }
    var n = Math.min(targets.length, 10);
    if (targets.length > 10) targets = targets.slice(0, 10);
    if (state.aiBusy) { toast('AI 正在处理，请稍候', 'err'); return; }
    state.aiBusy = true;
    var ok = 0, fail = 0;
    var logEl = $('tk-log');
    function box(msg) {
      if (!logEl) return;
      logEl.innerHTML = '<div class="qz-fill-bar"><span class="qz-spinner-sm"></span>' + esc(msg) + '</div>';
    }
    for (var k = 0; k < targets.length; k++) {
      var q = state.questions[targets[k]];
      box('正在用 AI 补全选项 ' + (k + 1) + ' / ' + targets.length + '（第 ' + (targets[k] + 1) + ' 题）…');
      try {
        var p = buildOptionPrompt(q);
        var text = await askWithFallback(p.system, p.user);
        state.aiCalls++;
        var obj = null;
        try { obj = JSON.parse(String(text).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); } catch (e) {
          var m = String(text).match(/\{[\s\S]*\}/);
          if (m) { try { obj = JSON.parse(m[0]); } catch (e2) {} }
        }
        var arr = obj && (obj.options || obj.choices);
        if (!Array.isArray(arr) || arr.length < 2) { fail++; continue; }
        // 只填补缺失位，保留原选项
        var next = q.options.map(function (o) { return o.text; });
        for (var j = next.length; j < 4 && j < arr.length; j++) {
          var t = String(arr[j] == null ? '' : arr[j]).replace(/^[A-Ha-h][.、)）:：]\s*/, '').trim();
          if (t) next.push(t); else break;
        }
        while (next.length < 4 && next.length < arr.length) next.push('');
        if (next.length > q.options.length) {
          q.options = next.slice(0, 4).map(function (t, j) { return { letter: LETTERS[j], text: t }; });
          q.aiFilled = true;
          ok++;
        } else fail++;
      } catch (e) {
        fail++;
        var code = (e && e.error && e.error.code) || '';
        if (code.indexOf('quota_') === 0 || code.indexOf('auth_') === 0) {
          state.aiBusy = false;
          if (logEl) logEl.innerHTML = '';
          toast(aiErrorText(e), 'err');
          return;
        }
      }
    }
    state.aiBusy = false;
    tkNote('AI 补全选项：成功 ' + ok + ' 题' + (fail ? '，失败 ' + fail + ' 题' : '') + (targets.length < n ? '' : ''));
    renderToolkit();
    renderReview();
  }

  // ---------- 事件 ----------
  function closeQzMenu() {
    Array.prototype.forEach.call(document.querySelectorAll('.qz-more-menu.open'), function (m) {
      m.classList.remove('open');
      var b = m.parentNode.querySelector('[data-qaction="qz-menu"]');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }

  document.addEventListener('click', async function (e) {
    var el = e.target.closest('[data-qaction]');
    if (!el) { closeQzMenu(); return; }
    var a = el.dataset.qaction;
    if (a === 'qz-menu') {
      var wrap = el.parentNode.querySelector('.qz-more-menu');
      var willOpen = !!wrap && !wrap.classList.contains('open');
      closeQzMenu();
      if (willOpen) { wrap.classList.add('open'); el.setAttribute('aria-expanded', 'true'); }
      return;
    }
    closeQzMenu();
    // 识别、题库编辑、AI 生成与采纳统一要求登录；答题（opt/submit/next/prev）和下载不受限制
    var loginRequired = ['auto-parse', 'blank-bank', 'start-quiz', 'save-bank', 'add-end',
      'insert-after', 'del-q', 'add-opt', 'clear-opt', 'del-opt-at', 'split-ans', 'edit-bank', 'ai', 'adopt-ai',
      'ai-fill', 'export-docx', 'ocr-image', 'ocr-run', 'ai-retranscribe', 'toolkit', 'tk-clean', 'tk-dedup', 'tk-split', 'tk-fill-opt', 'tk-fill-ans'];
    if (loginRequired.indexOf(a) >= 0 && !needMaintain('题库维护仅对管理员和学生会开放，如需补充请提交「反馈建议」')) return;
    if (a === 'fav-q') { openFavPicker(state.questions[state.index]); return; }
    if (a === 'fav-save') { await saveFavPick(); return; }
    if (a === 'fav-new-group') { await createFavGroupInline(); return; }
    if (a === 'fav-unfav') { await unfavPick(); return; }
    if (a === 'share-proposal') { openProposalForm(); return; }
    if (a === 'proposal-submit') { await submitProposal(); return; }
    if (a === 'ai-login') { needMaintain('AI 生成仅对管理员和学生会开放'); return; }
    if (a === 'ai-settings') { aiOpenSettings(); return; }
    if (a === 'ocr-prompt') { openOcrPromptSettings(); return; }
    if (a === 'ocr-prompt-save') {
      var pt = $('ocr-prompt-text');
      setOcrPrompt(pt ? pt.value : '');
      closeModal(); toast('识别提示词已保存到本机', 'ok'); return;
    }
    if (a === 'ocr-prompt-reset') { setOcrPrompt(''); closeModal(); toast('已恢复默认提示词', 'ok'); return; }
    if (a === 'backdrop') { if (e.target === el) { state.favPick = null; closeModal(); } return; }
    if (a === 'close-modal') { state.favPick = null; closeModal(); return; }
    if (a === 'login') { openLogin(); return; }
    if (a === 'auth-tab') { switchAuthTab(el.dataset.tab); return; }
    if (a === 'send-otp') { await sendOtp(); return; }
    if (a === 'do-auth') { await doAuth(); return; }
    if (a === 'do-login') { await doAuth(); return; }
    if (a === 'signout') { await signOut(); return; }
    if (a === 'back-home') { location.href = shareHref('./#papers'); return; }
    if (a === 'auto-parse') { await autoParse(); return; }
    if (a === 'ai-retranscribe') { await autoParse(true); return; }
    if (a === 'blank-bank') { state.questions = [newQuestion()]; state.cloudReady = false; enterReview(false); return; }
    if (a === 'start-quiz') { startQuiz(); return; }
    if (a === 'save-bank') {
      collectReviewEdits();
      reletter();
      if (!window.confirm('保存会覆盖这份资料的云端共享题库，所有使用者都会看到新版本。确定继续吗？\n\n（普通用户的「申请共享 + 审核」将在云端表就绪后开放）')) return;
      var ok = await saveBank(state.questions);
      if (ok) { state.cloudReady = true; renderReview(); }
      return;
    }
    if (a === 'add-end') {
      collectReviewEdits();
      state.questions.push(newQuestion());
      renderReview();
      scrollToCard(state.questions.length - 1);
      return;
    }
    if (a === 'insert-after') {
      collectReviewEdits();
      var i = Number(el.dataset.i);
      state.questions.splice(i + 1, 0, newQuestion());
      renderReview();
      scrollToCard(i + 1);
      return;
    }
    if (a === 'del-q') {
      collectReviewEdits();
      var di = Number(el.dataset.i);
      if (state.questions.length <= 1) { toast('至少保留一道题', 'err'); return; }
      state.questions.splice(di, 1);
      renderReview();
      return;
    }
    if (a === 'split-ans') {
      collectReviewEdits();
      var si = Number(el.dataset.i), sq = state.questions[si];
      if (!sq) return;
      var sp = splitInlineAnswer(sq.stem);
      if (!sp) { toast('题干里没找到「答：」「参考答案：」标记，请手动把答案剪切到参考答案框', 'err'); return; }
      sq.stem = sp.stem;
      sq.refAnswer = sq.refAnswer ? sp.answer + '\n' + sq.refAnswer : sp.answer;
      sq.type = 'short';
      renderReview();
      toast('已拆分为题干 + 参考答案', 'ok');
      return;
    }
    if (a === 'add-opt') {
      collectReviewEdits();
      var oi = Number(el.dataset.i);
      var oq = state.questions[oi];
      if (oq.options.length >= 8) { toast('最多 8 个选项', 'err'); return; }
      oq.options.push({ letter: LETTERS[oq.options.length], text: '新选项' });
      renderReview();
      return;
    }
    if (a === 'clear-opt') {
      collectReviewEdits();
      var cri = Number(el.dataset.ri), cjo = Number(el.dataset.opt);
      var cq = state.questions[cri];
      if (!cq || !cq.options[cjo]) return;
      cq.options[cjo].text = '';
      renderReview();
      return;
    }
    if (a === 'del-opt-at') {
      collectReviewEdits();
      var ari = Number(el.dataset.ri), ajo = Number(el.dataset.opt);
      var aq = state.questions[ari];
      if (!aq || aq.options.length <= 2) { toast('至少保留 2 个选项', 'err'); return; }
      var removedLetter = aq.options[ajo].letter;
      aq.options.splice(ajo, 1);
      // 删除中间选项后，后面选项字母前移，答案中的字母同步映射
      var newAnswer = '';
      for (var ai = 0; ai < aq.answer.length; ai++) {
        var ch = aq.answer.charAt(ai);
        var pos = LETTERS.indexOf(ch);
        if (ch === removedLetter) continue;
        if (pos > LETTERS.indexOf(removedLetter)) ch = LETTERS[pos - 1];
        newAnswer += ch;
      }
      aq.answer = newAnswer;
      reletter();
      renderReview();
      return;
    }
    if (a === 'opt') { toggleOption(el.dataset.l); return; }
    if (a === 'submit') { submit(); return; }
    if (a === 'next') { next(); return; }
    if (a === 'prev') { prev(); return; }
    if (a === 'again') { state.selections = {}; state.submitted = {}; state.shortAnswers = {}; state.index = 0; state.mode = 'quiz'; renderQuiz(); return; }
    if (a === 'edit-bank') { enterReview(state.cloudReady); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (a === 'ai') { runAI(el); return; }
    if (a === 'adopt-ai') { adoptAI(); return; }
    if (a === 'ai-fill') { await aiFillAll(); return; }
    if (a === 'ocr-image') { openImageOcr(); return; }
    if (a === 'ocr-run') { await runImageOcr(el.dataset.mode || 'replace'); return; }
    if (a === 'toolkit') { openToolkit(); return; }
    if (a === 'tk-clean') { tkClean(); return; }
    if (a === 'tk-dedup') { tkDedup(); return; }
    if (a === 'tk-split') { tkSplit(); return; }
    if (a === 'tk-fill-opt') { await tkFillOptions(); return; }
    if (a === 'tk-fill-ans') { closeModal(); await aiFillAll(); return; }
    if (a === 'tk-done') { closeModal(); renderReview(); return; }
    if (a === 'export-docx') { await exportDocx(); return; }
  });

  // 题型切换：判断/问答题需要不同的数据结构
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.matches || !el.matches('#review-list [data-field="type"]')) return;
    collectReviewEdits();
    var i = Number(el.dataset.ri), q = state.questions[i];
    if (!q) return;
    var t = el.value;
    q.type = t;
    if (t === 'tf') { q.options = tfOptions(); if (q.answer && q.answer !== 'A' && q.answer !== 'B') q.answer = ''; }
    else if (t === 'short') { q.options = []; q.answer = ''; }
    else {
      if (q.options.length < 2) q.options = [{ letter: 'A', text: '选项 A' }, { letter: 'B', text: '选项 B' }];
    }
    renderReview();
  });

  function scrollToCard(i) {
    var card = document.querySelector('[data-card="' + i + '"]');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeQzMenu();
    if (state.mode !== 'quiz') return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
    if (typeOf(state.questions[state.index]) === 'short') return;
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= 8) { var q = state.questions[state.index]; toggleOption(LETTERS[n - 1]); return; }
    if (e.key === 'Enter') { submit(); return; }
    if (e.key === 'ArrowRight') { next(); return; }
    if (e.key === 'ArrowLeft') { prev(); return; }
  });

  init();
})();
