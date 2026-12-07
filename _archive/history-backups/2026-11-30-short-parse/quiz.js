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
  var cloud = WorkBuddyCloud.createWorkBuddyCloud({
    endpoint: cfg.endpoint, oauthRelayBaseUrl: cfg.oauthRelayBaseUrl, publishableKey: cfg.publishableKey
  });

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
    aiState: {},
    aiModelId: '',
    aiBusy: false,
    aiCalls: 0,
    cloudReady: false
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
  // 解析：xxx / 答案解析：xxx / 【解析】xxx
  function parseExplainOfLine(line) {
    var m = line.match(/(?:答案解析|解析|【解析】|说明|解释)\s*[:：]\s*(.+)$/);
    return m ? m[1].trim() : '';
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

  function parsePlainText(text) {
    var normalized = normalize(text);
    var ginkgo = parseGinkgoMcqs(normalized);
    var answerKey = extractAnswerKey(normalized);
    var lines = normalized.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var questions = [], cur = null, hint = '';
    function pushCur() {
      if (cur) {
        var stemLen = cur.stem.replace(/[\s（()）]/g, '').length;
        var type = cur.type;
        var isTFText = cur.options.length === 2 &&
          /^(对|正确|是|√|T|true)$/i.test(cur.options[0].text) &&
          /^(错|错误|否|×|F|false)$/i.test(cur.options[1].text);
        if (!type) {
          if (cur.options.length >= 2) type = isTFText ? 'tf' : (cur.answer.length > 1 ? 'multi' : 'single');
          else if (cur.tfCand) type = 'tf';
          else if (cur.refAnswer || cur.explain) type = 'short';
          else type = '';
        }
        if (type === 'multi' && cur.answer.length === 1) type = 'single';
        if (type === 'single' && cur.answer.length > 1) type = 'multi';
        if (type === 'tf') {
          if (cur.options.length !== 2) cur.options = tfOptions();
          if (!cur.answer && cur.tfAnswer) cur.answer = cur.tfAnswer;
        }
        var keep = stemLen >= 2 && (cur.options.length >= 2 || type === 'short');
        if (keep) {
          cur.type = type || 'single';
          if (cur.type === 'short') { cur.options = []; cur.answer = ''; }
          else {
            cur.options.forEach(function (o, i) { o.letter = LETTERS[i] || o.letter; });
            cur.answer = String(cur.answer || '').toUpperCase().replace(/[^A-H]/g, '');
          }
          cur.refAnswer = cur.refAnswer || '';
          delete cur.tfCand; delete cur.tfAnswer;
          questions.push(cur);
        }
      }
      cur = null;
    }
    function addOpts(opts) {
      if (!cur) return;
      opts.forEach(function (o) {
        if (cur.options.length >= 8) return;
        o.letter = LETTERS[cur.options.length] || o.letter;
        cur.options.push(o);
      });
    }
    lines.forEach(function (line) {
      // 答案对照表（如 “1.A 2.B 3.C”）：结束当前题，不当作题干
      if (/^(参考答案|答案汇总|答案表|答案键)/.test(line) && (line.length < 12 || /\d\s*[.、:：]?\s*[A-H]\s*\d/.test(line))) { pushCur(); return; }

      // 0) 题型小节标题（要放在“一、二、”判断之前，否则标题会被当成普通分节丢掉）
      var sh = matchSectionHint(line);
      if (sh && !matchQuestionStart(line)) { pushCur(); hint = sh; return; }

      if (/^[一二三四五六七八九十]+\s*[、．.]/.test(line) && line.length <= 12) { pushCur(); return; }

      // 1) 新题号行
      var qs = matchQuestionStart(line);
      if (qs) {
        pushCur();
        cur = {
          stem: qs.stem, options: [], answer: answerKey[qs.no] || '', explain: '', refAnswer: '',
          type: hint === 'tf' ? 'tf' : (hint === 'short' ? 'short' : (hint === 'multi' ? 'multi' : '')),
          tfCand: hint === 'tf'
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
        if (split) { cur.stem = split.stem; addOpts(split.options); }
        return;
      }
      if (!cur) return;

      // 2) 问答题：参考答案可以整段写
      if (cur.type === 'short') {
        var ra = line.match(/^(?:参考答案|答案|答)\s*[:：]\s*(.*)$/);
        if (ra) { cur.refAnswer = ra[1].trim(); return; }
        var ex0 = parseExplainOfLine(line);
        if (ex0 && cur.refAnswer) { cur.explain = cur.explain ? cur.explain + ' ' + ex0 : ex0; return; }
        if (cur.refAnswer) { cur.refAnswer += '\n' + line; return; }
        if (!cur.stem) { cur.stem = line; return; }
        cur.stem += '\n' + line;
        return;
      }

      // 3) 选项行（含行内多个选项）
      var opts = parseOptions(line);
      if (opts.length) {
        var info = optionMarks(line);
        if (opts.length >= 2 || info.marks.length === 1 || /^[（(]?[A-Ha-h][)）]?\s*[\.、:：]/.test(line)) {
          addOpts(opts);
          return;
        }
      }

      // 4) 判断题答案（√ / 对 / 正确 …）
      if (cur.tfCand || cur.type === 'tf') {
        var tfa = parseTFAnswer(line);
        if (tfa) { cur.answer = tfa; return; }
      }

      // 5) 选择题答案
      var ans = parseAnswerOfLine(line);
      if (ans) { cur.answer = ans; return; }
      if (/^[A-Ha-h]{1,4}$/.test(line) && !cur.answer) { cur.answer = line.toUpperCase(); return; }

      // 6) 解析行
      var ex = parseExplainOfLine(line);
      if (ex) { cur.explain = cur.explain ? cur.explain + ' ' + ex : ex; return; }

      // 7) 题干续行：仅在还没有选项时拼到题干，避免选项后又把文字塞进题干
      if (!cur.options.length && cur.stem) cur.stem += ' ' + line;
      else if (cur.explain) cur.explain += ' ' + line;
    });
    pushCur();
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
      for (var i = 0; i < paras.length; i++) {
        var t = '', ts = paras[i].getElementsByTagName('w:t');
        for (var j = 0; j < ts.length; j++) t += (ts[j].textContent || '');
        if (t.trim()) lines.push(t.trim());
      }
      if (!lines.length) throw new Error('没有读到文字，可能题目是图片形式');
      return lines.join('\n');
    }
    if (/\.pdf$/.test(lower)) {
      if (!window.pdfjsLib) throw new Error('PDF 解析组件未加载，请强制刷新页面（Ctrl+F5）');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js?v=20261130a';
      var pdf = await window.pdfjsLib.getDocument({ data: await blob.arrayBuffer() }).promise;
      var chunks = [];
      for (var p = 1; p <= pdf.numPages; p++) {
        var page = await pdf.getPage(p), tc = await page.getTextContent();
        var items = tc.items.map(function (it) { return { str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 }; })
          .filter(function (it) { return it.str && it.str.trim(); });
        items.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
        var lines2 = [], curY = null, cur = '', prev = null;
        items.forEach(function (it) {
          if (curY === null || Math.abs(it.y - curY) > 3) {
            if (cur.trim()) lines2.push(cur.trim());
            cur = it.str; curY = it.y;
          } else {
            if (prev && it.x - (prev.x + prev.w) > 2) cur += ' ';
            cur += it.str;
          }
          prev = it;
        });
        if (cur.trim()) lines2.push(cur.trim());
        chunks.push(lines2.join('\n'));
      }
      return chunks.join('\n');
    }
    if (/\.(md|txt)$/.test(lower)) return await blob.text();
    throw new Error('该格式暂不支持自动识别，请改用 .docx / .pdf / .md / .txt，或直接手动添加题目');
  }

  // ---------- 云端题库读写 ----------
  async function loadBank() {
    if (!resourceId) return null;
    var r = await cloud.database.from('quiz_banks').select('*').eq('resource_id', resourceId);
    if (r.error) { console.warn('题库读取失败', r.error); return null; }
    return (r.data && r.data[0]) || null;
  }
  async function saveBank(questions) {
    if (!state.session) { toast('请先登录后再保存题库', 'err'); openLogin(); return false; }
    var payload = {
      resource_id: Number(resourceId),
      title: state.title,
      questions: questions,
      owner_name: state.session.user.email || state.session.user.name || '匿名用户',
      updated_at: new Date().toISOString()
    };
    var r;
    if (state.bankId) {
      r = await cloud.database.from('quiz_banks').update(payload).eq('id', state.bankId).select();
    } else {
      payload.owner_id = state.session.user.id;
      r = await cloud.database.from('quiz_banks').insert(payload).select();
    }
    if (r.error || !r.data || !r.data.length) { toast('保存失败：' + errMessage(r.error, '没有权限'), 'err'); return false; }
    state.bankId = r.data[0].id;
    return true;
  }

  // ---------- 初始化 ----------
  async function init() {
    try {
      var s = await cloud.auth.getSession();
      state.session = s.data || null;
      renderUserArea();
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
        state.bankId = bank.id;
        state.questions = normalizeQuestions(bank.questions);
        state.cloudReady = true;
        // 未登录访客直接进入答题；编辑、AI、保存题库仍需登录
        if (state.session) enterReview(true);
        else startQuiz(true);
      } else {
        enterIntro();
      }
    } catch (e) {
      showError('加载失败', e.message || '请刷新重试');
    }
  }

  function normalizeQuestions(list) {
    return (list || []).map(function (q) {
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
  }

  function showError(title, desc) {
    state.mode = 'error';
    appRoot.innerHTML = '<div class="qz-panel state-block"><div class="big">!</div><h3>' + esc(title) + '</h3><p>' + esc(desc) + '</p>' +
      '<a class="btn btn-primary" href="./?sharecode=IRVZDGUFPK#papers" style="text-decoration:none;display:inline-block">返回历年题</a></div>';
  }

  function renderUserArea() {
    if (!userArea) return;
    if (state.session) {
      var email = state.session.user.email || state.session.user.name || '已登录';
      userArea.innerHTML = '<span class="user-chip" title="' + esc(email) + '">' + esc(email.slice(0, 22)) + '</span>' +
        '<button class="btn btn-ghost btn-sm" data-qaction="signout">退出</button>';
    } else {
      userArea.innerHTML = '<button class="btn btn-primary btn-sm" data-qaction="login">登录</button>';
    }
  }

  function toolbarHtml(extraHtml) {
    var r = state.resource || {};
    var meta = [r.grade, r.subject].filter(Boolean).join(' · ');
    return '<div class="qz-toolbar"><div class="title-wrap"><h1>' + esc(state.title) + '</h1>' +
      '<div class="sub">' + esc(meta || '历年题') + '　·　共 ' + state.questions.length + ' 题' +
      (state.cloudReady ? '　·　已保存到云端，所有人可见' : '　·　本机识别，尚未保存') + '</div></div>' +
      '<div class="acts">' + (extraHtml || '') + '</div></div>';
  }

  // ---------- 入口说明页 ----------
  function enterIntro() {
    state.mode = 'intro';
    var canDownload = !!state.session;
    appRoot.innerHTML = toolbarHtml('') +
      '<div class="qz-panel state-block"><div class="big">🧩</div><h3>这份题目还没有题库</h3>' +
      '<p>可以从上传的文档自动识别题目，识别后可逐题修改、增删，再保存到云端供所有人使用。' +
      (canDownload ? '' : '<br>自动识别需要先登录。') + '</p>' +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
      '<button class="btn btn-primary" data-qaction="auto-parse">' + (canDownload ? '从文档自动识别题目' : '登录后从文档识别') + '</button>' +
      (canDownload ? '<button class="btn" data-qaction="blank-bank">手动新建空白题库</button>' : '') + '</div>' +
      '<p class="qz-tip" style="margin-top:16px">识别支持 .docx / .pdf / .md / .txt，需要文档有规整题号（如 1.）与选项（如 A. B. C.）。判断题（答案 √ / × / 对 / 错，或用「一、判断题」分节）和问答题、名词解释、病例分析（答案写在「参考答案：」后面）也能识别。扫描版图片题目无法识别。</p></div>';
  }

  // ---------- 核对编辑页 ----------
  function enterReview(fromCloud) {
    if (!needLogin('登录后才能编辑题目')) return;
    state.mode = 'review';
    if (!fromCloud) state.cloudReady = !!state.bankId;
    renderReview();
  }

  function renderReview() {
    var qs = state.questions;
    var noAns = qs.filter(function (q) { return q.type === 'short' ? !q.refAnswer : !q.answer; }).length;
    var shortCount = qs.filter(function (q) { return q.type === 'short'; }).length;
    var extra = '<button class="btn btn-primary" data-qaction="start-quiz">确认无误，开始答题 →</button>' +
      '<button class="btn" data-qaction="save-bank">保存到云端 · 所有人可见</button>' +
      '<button class="btn" data-qaction="ai-fill">✦ AI 补全未标注</button>' +
      '<button class="btn btn-ghost" data-qaction="export-docx">下载含答案解析 Word</button>' +
      '<button class="btn btn-ghost" data-qaction="add-end">＋ 末尾加题</button>';
    appRoot.innerHTML = toolbarHtml(extra) +
      '<div class="qz-panel"><p class="qz-tip">逐题核对：可以改题型、题干、选项、答案与解析。每道题左下方有「＋ 在此题后插入」，插入后其余题号会自动重排。' +
      (shortCount ? ' 其中 <b>' + shortCount + ' 题</b>是问答题（主观题，不参与自动判分）。' : '') +
      (noAns ? ' 有 <b>' + noAns + ' 题</b>还没有答案，可手动填写，或点上方「✦ AI 补全未标注」批量生成并保存。' : '') + '</p>' +
      '<div id="qz-fill-bar"></div>' +
      '<div id="review-list" class="qz-review-list">' + qs.map(reviewCardHtml).join('') + '</div></div>';

    renderUserArea();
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
    var html = toolbarHtml(editBtn +
      '<button class="btn btn-ghost" data-qaction="back-home">返回历年题</button>') +
      '<div class="qz-panel"><div class="qz-progress-row"><div class="qz-progress"><i style="width:' + pct + '%"></i></div>' +
      '<span class="qz-progress-label">第 ' + (state.index + 1) + ' / ' + state.questions.length + ' 题</span></div>' +
      '<div class="qz-card"><div class="qz-card-head"><span class="qz-no">' + (state.index + 1) + '</span>' +
      '<span class="qz-badge ' + type + '">' + (TYPE_LABEL[type] || '单选题') + '</span>' +
      (q.aiFilled ? '<span class="qz-ai-tag">AI 已补全</span>' : '') + '</div>' +
      '<div class="qz-stem">' + esc(q.stem) + '</div>';

    if (isShort) {
      html += '<textarea class="qz-short-input" id="qz-short" placeholder="在这里作答（主观题，提交后可对照参考答案）"' +
        (done ? ' disabled' : '') + '>' + esc(state.shortAnswers[state.index] || '') + '</textarea>';
    } else {
      html += '<div class="qz-options">';
      q.options.forEach(function (o) {
        var cls = 'qz-opt';
        if (chosen.indexOf(o.letter) >= 0) cls += ' selected';
        if (done && correctSet.indexOf(o.letter) >= 0) cls += ' correct';
        if (done && chosen.indexOf(o.letter) >= 0 && correctSet.indexOf(o.letter) < 0) cls += ' wrong';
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
        html += '<div class="qz-feedback ' + (ok ? 'ok' : 'no') + '"><div class="h">' + (ok ? '✓ 回答正确' : '✗ 回答错误') + '</div>' +
          '<div>你的答案：' + (chosen.slice().sort().join('、') || '未选择') + '</div>' +
          '<div class="ans">正确答案：<b>' + (correctSet.join('、') || '未标注') + '</b></div>' +
          (q.explain ? '<div class="explain">' + esc(q.explain) + '</div>' : '') + '</div>';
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
    state.submitted[state.index] = true;
    renderQuiz();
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

  // 模型目录里的模型并非都对本应用开放，因此生成候选并按顺序实际尝试，成功后记住可用模型
  async function aiModelCandidates() {
    if (state.aiModelId) return [state.aiModelId];
    var list = await cloud.llm.models.list();
    if (!Array.isArray(list) || !list.length) throw new Error('当前没有可用的 AI 模型，请稍后再试');
    var usable = list.filter(function (m) { return m && m.disabled !== true && m.enabled !== false && m.id; });
    if (!usable.length) throw new Error('当前没有可用的 AI 模型，请稍后再试');
    var ids = [];
    usable.filter(function (m) { return m.id === 'auto'; }).forEach(function (m) { ids.push(m.id); });
    usable.forEach(function (m) { if (ids.indexOf(m.id) < 0) ids.push(m.id); });
    return ids.slice(0, 6);
  }

  async function askModel(model, systemPrompt, userPrompt) {
    var text = '';
    var stream = cloud.llm.chat.completions.create({
      model: model,
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
      stream: true,
      temperature: 0.2
    });
    for await (const chunk of stream) {
      var delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
      if (delta && delta.content) text += delta.content;
    }
    return text;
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
    var text = '', lastErr = null;
    for (var mi = 0; mi < candidates.length; mi++) {
      try {
        text = await askModel(candidates[mi], systemPrompt, userPrompt);
        state.aiModelId = candidates[mi];
        return text;
      } catch (me) {
        lastErr = me;
        var mcode = (me && me.error && me.error.code) || '';
        if (mcode === 'model_not_granted' || mcode === 'model_unavailable' || mcode === 'model_not_found') continue;
        throw me;
      }
    }
    throw lastErr || new Error('AI 没有返回内容，请重试');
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

  function aiErrorText(e) {
    var code = (e && e.error && e.error.code) || '';
    if (code.indexOf('quota_') === 0) return 'AI 调用额度已用完或请求过于频繁，请稍后再试。';
    if (code.indexOf('auth_') === 0) return 'AI 接口暂时未授权，请稍后重试（无需登录）。';
    if (code.indexOf('request_') === 0) return 'AI 请求未被接受，请稍后重试。';
    if (code === 'model_not_granted' || code === 'model_unavailable') return '当前 AI 模型暂时不可用，请稍后重试。';
    if (code.indexOf('gateway_') === 0 || code.indexOf('model_') === 0) return 'AI 服务暂时不可用，请稍后重试。';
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
    if (!needLogin('请先登录后再使用 AI 生成')) return;
    var idx = state.index, q = state.questions[idx];
    if (!q || state.aiBusy) return;
    var box = $('qz-ai-result-' + idx);
    if (!box) return;
    if (state.aiCalls >= 100) {
      box.innerHTML = '<div class="qz-ai-panel"><div class="h">✦ 次数已达上限</div><div class="box">本次浏览已生成 ' + state.aiCalls + ' 次，请重新打开答题页再试。</div></div>';
      return;
    }
    state.aiBusy = true;
    state.aiCalls++;
    btn.disabled = true;
    btn.innerHTML = '<span class="qz-spinner-sm"></span>AI 正在分析…';
    box.innerHTML = '<div class="qz-ai-loading"><span class="qz-spinner-sm"></span>正在调用后端 AI，依据教材知识生成' +
      (typeOf(q) === 'short' ? '参考答案…' : '答案与解析…') + '</div>';
    try {
      var p = buildAIPrompt(q);
      var text = await askWithFallback(p.system, p.user);
      if (!text.trim()) throw new Error('AI 没有返回内容，请重试');
      var hit = parseAIOutput(text);
      state.aiState[idx] = hit;
      renderAIPanel(idx, hit, '由后端 AI 依据教材知识生成，请对照教材核对；当前接口不提供实时网页检索。');
      btn.disabled = false; btn.textContent = '✦ 重新生成';
    } catch (e) {
      var msg = aiErrorText(e);
      box.innerHTML = '<div class="qz-ai-panel"><div class="h">✦ AI 生成失败</div><div class="box">' + esc(msg) + '</div>' +
        '<button class="btn btn-sm" data-qaction="ai" style="margin-top:8px">重新生成</button></div>';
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
    if (!needLogin('登录后才能批量补全答案')) return;
    if (state.aiBusy) { toast('AI 正在处理，请稍候', 'err'); return; }
    collectReviewEdits();
    var targets = [];
    state.questions.forEach(function (q, i) {
      var need = typeOf(q) === 'short' ? !q.refAnswer : !q.answer;
      if (need) targets.push(i);
    });
    if (!targets.length) { toast('所有题目都已有答案，无需补全', 'ok'); return; }
    if (state.aiCalls >= 100) { toast('本次浏览的 AI 次数已用完，请刷新页面再试', 'err'); return; }
    if (targets.length > 100 - state.aiCalls) targets = targets.slice(0, 100 - state.aiCalls);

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
    var total = 0, right = 0, subjective = 0, list = '';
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
      if (ok) right++;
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
      '<div class="qz-result-list">' + list + '</div>' +
      '<div class="qz-controls"><button class="btn btn-primary" data-qaction="again">再做一次</button>' +
      '<button class="btn" data-qaction="edit-bank">编辑题目</button>' +
      '<button class="btn btn-ghost" data-qaction="back-home">返回历年题</button></div></div>';
  }

  // ---------- 登录 / 注册（账号密码体系，与主站一致） ----------
  var pendingOtp = null;
  var authTab = 'login'; // login | register | otp
  function authError(msg) { var el = $('auth-error'); if (el) el.textContent = msg || ''; }
  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim()); }

  function openLogin() { authTab = 'login'; renderLoginModal(); }
  function renderLoginModal() {
    var tabs = '<div class="auth-tabs">' +
      '<button type="button" class="auth-tab' + (authTab === 'login' ? ' active' : '') + '" data-qaction="auth-tab" data-tab="login">密码登录</button>' +
      '<button type="button" class="auth-tab' + (authTab === 'register' ? ' active' : '') + '" data-qaction="auth-tab" data-tab="register">注册账号</button>' +
      '<button type="button" class="auth-tab' + (authTab === 'otp' ? ' active' : '') + '" data-qaction="auth-tab" data-tab="otp">验证码登录</button>' +
      '</div>';
    var body = '';
    if (authTab === 'login') {
      body = '<p class="small muted" style="margin-top:0">用注册的邮箱和密码登录。忘记密码可用「验证码登录」进入。</p>' +
        '<div class="form-field"><label for="pw-email">邮箱地址</label><input id="pw-email" type="email" placeholder="name@example.com" autocomplete="username" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="pw-pass">密码</label><input id="pw-pass" type="password" placeholder="请输入密码" autocomplete="current-password" /></div>';
    } else if (authTab === 'register') {
      body = '<p class="small muted" style="margin-top:0">注册后即可用邮箱+密码登录。需邮箱验证码验证。</p>' +
        '<div class="form-field"><label for="reg-email">邮箱地址</label><input id="reg-email" type="email" placeholder="name@example.com" autocomplete="username" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="reg-pass">设置密码（至少 6 位）</label><input id="reg-pass" type="password" placeholder="至少 6 位" autocomplete="new-password" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="reg-pass2">确认密码</label><input id="reg-pass2" type="password" placeholder="再次输入密码" autocomplete="new-password" /></div>' +
        '<div style="margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn" data-qaction="send-otp" id="send-otp-btn">获取验证码</button>' +
          '<input id="otp-code" inputmode="numeric" placeholder="邮件中的验证码" autocomplete="one-time-code" style="max-width:200px" />' +
        '</div>';
    } else {
      body = '<p class="small muted" style="margin-top:0">免密码登录，适合老账号或忘记密码时使用。输入邮箱获取验证码即可。</p>' +
        '<div class="form-field"><label for="otp-email">邮箱地址</label><input id="otp-email" type="email" placeholder="name@example.com" autocomplete="email" /></div>' +
        '<div style="margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn" data-qaction="send-otp" id="send-otp-btn">获取验证码</button>' +
          '<input id="otp-code" inputmode="numeric" placeholder="邮件中的验证码" autocomplete="one-time-code" style="max-width:200px" />' +
        '</div>';
    }
    var footLabel = authTab === 'register' ? '注册并登录' : '登录';
    showModal(modalHead('账号登录') + '<div class="modal-body">' + tabs + body +
      '<div class="error-text" id="auth-error"></div><div class="small muted" id="otp-hint"></div></div>' +
      '<div class="modal-foot"><button class="btn btn-primary" data-qaction="do-auth">' + footLabel + '</button></div>');
  }
  function switchAuthTab(tab) { authTab = tab; renderLoginModal(); }

  async function sendOtp() {
    var emailField = authTab === 'register' ? 'reg-email' : 'otp-email';
    var email = (($(emailField) || {}).value || '').trim();
    authError('');
    if (!validEmail(email)) { authError('请填写正确的邮箱地址'); return; }
    if (authTab === 'register') {
      var pw = (($('reg-pass') || {}).value || ''), pw2 = (($('reg-pass2') || {}).value || '');
      if (pw.length < 6) { authError('密码至少需要 6 位'); return; }
      if (pw !== pw2) { authError('两次输入的密码不一致'); return; }
    }
    var btn = $('send-otp-btn');
    if (btn) btn.disabled = true;
    var r = await cloud.auth.sendOtp({ email: email });
    if (r.error) { authError(errMessage(r.error, '验证码发送失败')); if (btn) btn.disabled = false; return; }
    pendingOtp = { email: email, verificationId: r.data.verificationId, isExistingUser: !!r.data.isExistingUser };
    if (btn) btn.textContent = '重新获取（60秒）';
    if ($('otp-hint')) $('otp-hint').textContent = '验证码已发送到 ' + email;
    var left = 60, timer = setInterval(function () {
      left--;
      if (!btn || !document.body.contains(btn)) { clearInterval(timer); return; }
      if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = '重新获取'; }
      else btn.textContent = '重新获取（' + left + '秒）';
    }, 1000);
    toast('验证码已发送', 'ok');
  }

  // 登录状态变化后刷新当前页面：答题页即时切换 AI/编辑按钮，编辑页退出后回到答题
  function afterAuthView() {
    if (state.mode === 'intro') enterIntro();
    else if (state.mode === 'quiz' || state.mode === 'result') renderQuiz();
    else if (state.mode === 'review') {
      if (state.session) renderReview();
      else if (state.questions.length) startQuiz(true);
      else enterIntro();
    }
  }

  async function doAuth() {
    authError('');
    if (authTab === 'login') {
      var email = (($('pw-email') || {}).value || '').trim(), pass = (($('pw-pass') || {}).value || '');
      if (!validEmail(email)) { authError('请填写正确的邮箱地址'); return; }
      if (!pass) { authError('请填写密码'); return; }
      var r = await cloud.auth.signInWithPassword({ email: email, password: pass });
      if (r.error || !r.data) { authError(errMessage(r.error, '邮箱或密码不正确')); return; }
      state.session = r.data; closeModal(); renderUserArea();
      toast('登录成功', 'ok'); afterAuthView(); return;
    }
    var code = (($('otp-code') || {}).value || '').trim();
    if (!pendingOtp) { authError('请先获取验证码'); return; }
    if (!code) { authError('请填写验证码'); return; }
    var payload = { email: pendingOtp.email, verificationId: pendingOtp.verificationId, isExistingUser: pendingOtp.isExistingUser, token: code };
    if (authTab === 'register') {
      var pw = (($('reg-pass') || {}).value || '');
      if (pw.length < 6) { authError('密码至少需要 6 位'); return; }
      payload.password = pw;
    }
    var res = await cloud.auth.verifyOtp(payload);
    if (res.error || !res.data) { authError(errMessage(res.error, '验证码错误或已过期')); return; }
    state.session = res.data; pendingOtp = null; closeModal(); renderUserArea();
    toast(authTab === 'register' ? '注册成功，已自动登录' : '登录成功', 'ok');
    afterAuthView();
  }
  async function signOut() {
    try { await cloud.auth.signOut(); } catch (e) {}
    state.session = null; renderUserArea(); toast('已退出', 'ok');
    afterAuthView();
  }

  // ---------- 文档自动识别 ----------
  async function autoParse() {
    if (!state.session) { toast('请先登录后再自动识别', 'err'); openLogin(); return; }
    if (!state.resource) { toast('资料信息缺失', 'err'); return; }
    toast('正在下载并识别文档…');
    try {
      var dl = await cloud.storage.download(state.resource.file_path);
      if (dl.error || !dl.data) throw new Error(errMessage(dl.error, '文件下载失败'));
      var text = await blobToText(dl.data, state.resource.file_name);
      var qs = parsePlainText(text);
      if (!qs.length) {
        appRoot.innerHTML = toolbarHtml('') + '<div class="qz-panel state-block"><div class="big">🔍</div><h3>没有识别到题目</h3>' +
          '<p>文本共 ' + text.length + ' 字。目前支持题号开头（1. / （1） / 第1题）并以 A. B. C. 列出选项，或判断题（√ / × / 对 / 错），或「一、判断题」「二、简答题」分节，或 Ginkgo 的 ## mcqs 格式。</p>' +
          '<button class="btn btn-primary" data-qaction="blank-bank">手动新建题库</button></div>';
        return;
      }
      state.questions = normalizeQuestions(qs);
      reletter();
      state.cloudReady = false;
      enterReview(false);
      toast('识别到 ' + qs.length + ' 道题，请核对', 'ok');
    } catch (e) {
      toast('识别失败：' + errMessage(e), 'err');
    }
  }

  // ---------- 事件 ----------
  document.addEventListener('click', async function (e) {
    var el = e.target.closest('[data-qaction]');
    if (!el) return;
    var a = el.dataset.qaction;
    // 识别、题库编辑、AI 生成与采纳统一要求登录；答题（opt/submit/next/prev）和下载不受限制
    var loginRequired = ['auto-parse', 'blank-bank', 'start-quiz', 'save-bank', 'add-end',
      'insert-after', 'del-q', 'add-opt', 'clear-opt', 'del-opt-at', 'edit-bank', 'ai', 'adopt-ai',
      'ai-fill', 'export-docx'];
    if (loginRequired.indexOf(a) >= 0 && !needLogin('登录后才能识别、编辑题目或使用 AI')) return;
    if (a === 'ai-login') { needLogin('请先登录后再使用 AI 生成答案与解析'); return; }
    if (a === 'backdrop') { if (e.target === el) closeModal(); return; }
    if (a === 'close-modal') { closeModal(); return; }
    if (a === 'login') { openLogin(); return; }
    if (a === 'auth-tab') { switchAuthTab(el.dataset.tab); return; }
    if (a === 'send-otp') { await sendOtp(); return; }
    if (a === 'do-auth') { await doAuth(); return; }
    if (a === 'do-login') { await doAuth(); return; }
    if (a === 'signout') { await signOut(); return; }
    if (a === 'back-home') { location.href = './?sharecode=IRVZDGUFPK#papers'; return; }
    if (a === 'auto-parse') { await autoParse(); return; }
    if (a === 'blank-bank') { state.questions = [newQuestion()]; state.cloudReady = false; enterReview(false); return; }
    if (a === 'start-quiz') { startQuiz(); return; }
    if (a === 'save-bank') {
      collectReviewEdits();
      reletter();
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
