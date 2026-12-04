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
  function parsePlainText(text) {
    var normalized = normalize(text);
    var ginkgo = parseGinkgoMcqs(normalized);
    var answerKey = extractAnswerKey(normalized);
    var lines = normalized.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var questions = [], cur = null;
    function pushCur() {
      if (cur && cur.options.length >= 2 && cur.stem.replace(/[\s（()）]/g, '').length >= 2) {
        // 重新按 A、B、C 顺序编号，杜绝字母错位
        cur.options.forEach(function (o, i) { o.letter = LETTERS[i] || o.letter; });
        cur.answer = cur.answer.toUpperCase().replace(/[^A-H]/g, '');
        questions.push(cur);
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
      if (/^(参考答案|答案汇总|答案表|答案键)/.test(line)) { pushCur(); return; }
      if (/^[一二三四五六七八九十]+\s*[、．.]/.test(line) && line.length <= 12) { pushCur(); return; }

      // 1) 新题号行
      var qs = matchQuestionStart(line);
      if (qs) {
        pushCur();
        cur = { stem: qs.stem, options: [], answer: answerKey[qs.no] || '', explain: '' };
        var ia = line.match(/(?:参考答案|正确答案|【答案】|答案)\s*[:：]?\s*([A-Ha-h]{1,8})/);
        if (ia) cur.answer = ia[1].toUpperCase();
        if (!qs.stem) return; // 题号单独一行，题干在下一行
        // 题干里内嵌了选项：拆开，避免题干+选项混在一起
        var split = splitStemAndOptions(qs.stem);
        if (split) { cur.stem = split.stem; addOpts(split.options); }
        return;
      }
      if (!cur) return;

      // 2) 选项行（含行内多个选项）
      var opts = parseOptions(line);
      if (opts.length) {
        // 只有成组选项才认，避免把题干里零散的 “A型…” 当选项
        var info = optionMarks(line);
        if (opts.length >= 2 || info.marks.length === 1 || /^[（(]?[A-Ha-h][)）]?\s*[\.、:：]/.test(line)) {
          addOpts(opts);
          return;
        }
      }

      // 3) 答案行
      var ans = parseAnswerOfLine(line);
      if (ans) { cur.answer = ans; return; }
      if (/^[A-Ha-h]{1,4}$/.test(line) && !cur.answer) { cur.answer = line.toUpperCase(); return; }

      // 4) 解析行
      var ex = parseExplainOfLine(line);
      if (ex) { cur.explain = cur.explain ? cur.explain + ' ' + ex : ex; return; }

      // 5) 题干续行：仅在还没有选项时拼到题干，避免选项后又把文字塞进题干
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
      return {
        stem: q.stem || '',
        options: (q.options || []).map(function (o, j) {
          return { letter: LETTERS[j], text: typeof o === 'string' ? o : (o.text || '') };
        }),
        answer: String(q.answer || '').toUpperCase().replace(/[^A-H]/g, ''),
        explain: q.explain || ''
      };
    }).filter(function (q) { return q.options.length >= 2; });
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
      '<p class="qz-tip" style="margin-top:16px">识别支持 .docx / .pdf / .md / .txt，需要文档有规整题号（如 1.）与选项（如 A. B. C.）。扫描版图片题目无法识别。</p></div>';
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
    var noAns = qs.filter(function (q) { return !q.answer; }).length;
    var extra = '<button class="btn btn-primary" data-qaction="start-quiz">确认无误，开始答题 →</button>' +
      '<button class="btn" data-qaction="save-bank">保存到云端 · 所有人可见</button>' +
      '<button class="btn btn-ghost" data-qaction="add-end">＋ 末尾加题</button>';
    appRoot.innerHTML = toolbarHtml(extra) +
      '<div class="qz-panel"><p class="qz-tip">逐题核对：可改题干、选项、答案与解析。每道题左下方有「＋ 在此题后插入」，插入后其余题号会自动重排。' +
      (noAns ? ' 其中 <b>' + noAns + ' 题</b>未标注答案，可手动填写或用答题页的 AI 生成。' : '') + '</p>' +
      '<div id="review-list" class="qz-review-list">' + qs.map(reviewCardHtml).join('') + '</div></div>';

    renderUserArea();
  }

  function reviewCardHtml(q, i) {
    var opts = q.options.map(function (o, j) {
      return '<div class="qz-edit-opt"><span class="lt">' + LETTERS[j] + '</span>' +
        '<input type="text" data-ri="' + i + '" data-opt="' + j + '" value="' + esc(o.text) + '" placeholder="选项内容" />' +
        '<button type="button" class="qz-opt-x" data-qaction="clear-opt" data-ri="' + i + '" data-opt="' + j + '" title="清空该选项内容" aria-label="清空该选项内容">×</button>' +
        '<button type="button" class="qz-opt-minus" data-qaction="del-opt-at" data-ri="' + i + '" data-opt="' + j + '" title="删除该选项" aria-label="删除该选项">−</button>' +
        '</div>';
    }).join('');
    return '<div class="qz-edit-card" data-card="' + i + '">' +
      '<div class="qz-edit-head"><b>第 ' + (i + 1) + ' 题</b><button class="qz-del" data-qaction="del-q" data-i="' + i + '">删除本题</button></div>' +
      '<label>题干</label><textarea data-ri="' + i + '" data-field="stem" placeholder="请输入题干">' + esc(q.stem) + '</textarea>' +
      '<label>选项（按 A、B、C… 顺序）</label><div class="qz-edit-opts">' + opts + '</div>' +
      '<label>正确答案（如 B 或 ABD，留空表示未标注）</label>' +
      '<input type="text" data-ri="' + i + '" data-field="answer" value="' + esc(q.answer) + '" placeholder="例如 B / ABD" />' +
      '<label>答案解析（可选）</label>' +
      '<textarea data-ri="' + i + '" data-field="explain" placeholder="解析内容">' + esc(q.explain) + '</textarea>' +
      '<div class="qz-edit-foot"><div class="left">' +
      '<button class="qz-add-here" data-qaction="insert-after" data-i="' + i + '">＋ 在此题后插入一题</button>' +
      '<button class="btn btn-ghost btn-sm" data-qaction="add-opt" data-i="' + i + '">＋ 加一个选项</button>' +
      '</div></div></div>';
  }

  function collectReviewEdits() {
    // 只能收集输入框/文本域。× 清空按钮和 − 删除按钮同样带 data-ri / data-opt，
    // 若用 [data-ri] 全量遍历，会把按钮的空 value 写回选项，导致所有题目的选项被清空。
    document.querySelectorAll('#review-list input[data-ri], #review-list textarea[data-ri]').forEach(function (el) {
      if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return;
      var i = Number(el.dataset.ri), q = state.questions[i];
      if (!q) return;
      if (el.dataset.opt !== undefined) {
        var oi = Number(el.dataset.opt);
        if (q.options[oi]) q.options[oi].text = el.value;
      }
      else if (el.dataset.field === 'stem') q.stem = el.value;
      else if (el.dataset.field === 'answer') q.answer = el.value.toUpperCase().replace(/[^A-H]/g, '');
      else if (el.dataset.field === 'explain') q.explain = el.value;
    });
  }
  function newQuestion() {
    return { stem: '新题目：请在这里输入题干', options: [{ letter: 'A', text: '选项 A' }, { letter: 'B', text: '选项 B' }], answer: '', explain: '' };
  }
  function reletter() {
    state.questions.forEach(function (q) { q.options.forEach(function (o, i) { o.letter = LETTERS[i]; }); });
  }

  // ---------- 答题页 ----------
  function startQuiz(skipCollect) {
    if (!skipCollect) collectReviewEdits();
    state.questions = state.questions.filter(function (q) { return q.stem.trim() && q.options.length >= 2; });
    reletter();
    if (!state.questions.length) { toast('至少需要保留一道题（含 2 个选项）', 'err'); return; }
    state.mode = 'quiz';
    state.index = 0;
    state.selections = {};
    state.submitted = {};
    state.aiState = {};
    renderQuiz();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderQuiz() {
    if (state.index >= state.questions.length) { showResult(); return; }
    var q = state.questions[state.index];
    var chosen = state.selections[state.index] || [];
    var done = !!state.submitted[state.index];
    var multi = q.answer.length > 1;
    var correctSet = q.answer.split('');
    var pct = Math.round((state.index + 1) / state.questions.length * 100);

    var editBtn = state.session ? '<button class="btn btn-ghost" data-qaction="edit-bank">编辑题目</button>' : '';
    var html = toolbarHtml(editBtn +
      '<button class="btn btn-ghost" data-qaction="back-home">返回历年题</button>') +
      '<div class="qz-panel"><div class="qz-progress-row"><div class="qz-progress"><i style="width:' + pct + '%"></i></div>' +
      '<span class="qz-progress-label">第 ' + (state.index + 1) + ' / ' + state.questions.length + ' 题</span></div>' +
      '<div class="qz-card"><div class="qz-card-head"><span class="qz-no">' + (state.index + 1) + '</span>' +
      '<span class="qz-badge' + (multi ? ' multi' : '') + '">' + (multi ? '多选题' : '单选题') + '</span></div>' +
      '<div class="qz-stem">' + esc(q.stem) + '</div><div class="qz-options">';

    q.options.forEach(function (o) {
      var cls = 'qz-opt';
      if (chosen.indexOf(o.letter) >= 0) cls += ' selected';
      if (done && correctSet.indexOf(o.letter) >= 0) cls += ' correct';
      if (done && chosen.indexOf(o.letter) >= 0 && correctSet.indexOf(o.letter) < 0) cls += ' wrong';
      html += '<button class="' + cls + '" data-qaction="opt" data-l="' + esc(o.letter) + '"' + (done ? ' disabled' : '') + '>' +
        '<span class="lt">' + esc(o.letter) + '</span><span>' + esc(o.text) + '</span></button>';
    });
    html += '</div>';

    var aiBtn = state.session
      ? '<button class="qz-ai-btn" data-qaction="ai">✦ AI 生成答案与解析</button>'
      : '<button class="qz-ai-btn" data-qaction="ai-login">🔒 登录后使用 AI</button>';
    // 结果保存在状态里，选选项、提交、翻题重建页面后仍会保留，直到采纳后清除
    var aiPanel = state.aiState[state.index] ? aiPanelHtml(state.index, state.aiState[state.index], '') : '';
    html += '<div class="qz-ai" id="qz-ai-' + state.index + '">' + aiBtn +
      '<div id="qz-ai-result-' + state.index + '">' + aiPanel + '</div></div>';

    if (done) {
      var ok = chosen.slice().sort().join('') === correctSet.slice().sort().join('');
      html += '<div class="qz-feedback ' + (ok ? 'ok' : 'no') + '"><div class="h">' + (ok ? '✓ 回答正确' : '✗ 回答错误') + '</div>' +
        '<div>你的答案：' + (chosen.slice().sort().join('、') || '未选择') + '</div>' +
        '<div class="ans">正确答案：<b>' + (correctSet.join('、') || '未标注') + '</b></div>' +
        (q.explain ? '<div class="explain">' + esc(q.explain) + '</div>' : '') + '</div>';
    }
    html += '</div>' +
      '<div class="qz-controls"><button class="btn" data-qaction="prev"' + (state.index === 0 ? ' disabled' : '') + '>← 上一题</button>' +
      '<button class="btn btn-primary" data-qaction="submit"' + (done ? ' disabled' : '') + '>提交答案</button>' +
      '<button class="btn" data-qaction="next">' + (state.index === state.questions.length - 1 ? '查看结果' : '下一题 →') + '</button></div>' +
      '<div class="qz-key-tip">按 <kbd>1</kbd>–<kbd>8</kbd> 选项，<kbd>Enter</kbd> 提交，<kbd>←</kbd> <kbd>→</kbd> 翻题</div></div>';
    appRoot.innerHTML = html;
  }

  function toggleOption(letter) {
    if (state.submitted[state.index]) return;
    var q = state.questions[state.index];
    var arr = state.selections[state.index] || [];
    var i = arr.indexOf(letter);
    if (q.answer.length > 1) {
      if (i >= 0) arr.splice(i, 1); else arr.push(letter);
      arr.sort();
    } else arr = [letter];
    state.selections[state.index] = arr;
    renderQuiz();
  }
  function submit() {
    if (!(state.selections[state.index] || []).length) { toast('请先选择一个选项'); return; }
    state.submitted[state.index] = true;
    renderQuiz();
  }
  function next() {
    if (!state.submitted[state.index]) {
      if (!(state.selections[state.index] || []).length) { toast('请先选择选项，或直接点下一题跳过'); }
    }
    if (state.index < state.questions.length - 1) state.index++;
    else showResult();
    if (state.mode === 'quiz') renderQuiz();
  }
  function prev() { if (state.index > 0) { state.index--; renderQuiz(); } }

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
      return { answer: letters, explain: String(obj.explain || '').trim(), basis: String(obj.basis || '').trim() };
    }
    var am = s.match(/答案\s*[:：]?\s*([A-Ha-h]{1,8})/);
    var em = s.match(/解析\s*[:：]?\s*([\s\S]{1,600})/);
    return {
      answer: am ? am[1].toUpperCase().split('').filter(function (c, i, a) { return a.indexOf(c) === i; }).sort().join('') : '',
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
    var warn = q.answer && hit.answer && q.answer !== hit.answer
      ? '<div class="muted" style="margin-top:4px">注意：题库标注为 ' + esc(q.answer) + '，与 AI 结果不同，请核对。</div>' : '';
    return '<div class="qz-ai-panel"><div class="h">✦ AI 生成结果</div>' +
      '<div class="box"><b>推荐答案：' + esc(hit.answer || '未能确定') + '</b>' + warn + '</div>' +
      (hit.explain ? '<div class="explain">' + esc(hit.explain) + '</div>' : '') +
      (hit.basis ? '<div class="src"><b>参考依据</b><span>' + esc(hit.basis) + '</span></div>' : '') +
      (note ? '<div class="muted" style="margin-top:8px">' + esc(note) + '</div>' : '') +
      (hit.answer ? '<button class="btn btn-sm" data-qaction="adopt-ai" style="margin-top:10px">采纳这个答案与解析</button>' : '') +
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
    box.innerHTML = '<div class="qz-ai-loading"><span class="qz-spinner-sm"></span>正在调用后端 AI，依据教材知识生成答案与解析…</div>';
    try {
      var candidates = await aiModelCandidates();
      var opts = q.options.map(function (o, j) { return LETTERS[j] + '. ' + o.text; }).join('\n');
      var systemPrompt = '你是本科医学题库的辅导老师，答题须依据主流医学教材与权威临床指南的知识。不要编造网址、文献链接或页码。只输出一个 JSON 对象，格式为 {"answer":"A","explain":"简明解析，2-4句","basis":"依据的教材或指南名称/核心知识点"}。answer 为选项字母，多选题按 A、B、C 升序排列（如 ABD）；无法确定时 answer 为空字符串，并在 explain 中说明。不要输出 JSON 以外的文字。';
      var userPrompt = '题干：' + q.stem + '\n选项：\n' + opts +
        (q.answer ? '\n题库现有标注答案（仅供参考，请独立判断）：' + q.answer : '') + '\n请给出答案和解析。';
      var text = '', lastErr = null;
      for (var mi = 0; mi < candidates.length; mi++) {
        try {
          text = await askModel(candidates[mi], systemPrompt, userPrompt);
          state.aiModelId = candidates[mi];
          break;
        } catch (me) {
          lastErr = me;
          var mcode = (me && me.error && me.error.code) || '';
          if (mcode === 'model_not_granted' || mcode === 'model_unavailable' || mcode === 'model_not_found') continue;
          throw me;
        }
      }
      if (!text.trim()) throw lastErr || new Error('AI 没有返回内容，请重试');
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
  function adoptAI() {
    var idx = state.index, hit = state.aiState[idx], q = state.questions[idx];
    if (!hit || !q) return;
    q.answer = hit.answer; q.explain = hit.explain;
    // 采纳后才关闭 AI 面板；选选项、提交、翻题都不会清除它
    delete state.aiState[idx];
    delete state.submitted[idx]; state.selections[idx] = [];
    renderQuiz();
    toast('已采纳答案与解析', 'ok');
  }

  function showResult() {
    state.mode = 'result';
    var total = state.questions.length, right = 0, list = '';
    state.questions.forEach(function (q, i) {
      var c = (state.selections[i] || []).slice().sort().join('');
      var a = q.answer.split('').sort().join('');
      var ok = c === a;
      if (ok) right++;
      list += '<div class="qz-result-item"><div class="rh"><span class="tag ' + (ok ? 'ok' : 'no') + '">' + (ok ? '正确' : '错误') + '</span>' +
        '<span>' + (i + 1) + '. ' + esc(q.stem) + '</span></div>' +
        '<div class="ra">你的答案：' + (c || '未答') + '　正确答案：' + (a || '未标注') + '</div></div>';
    });
    appRoot.innerHTML = toolbarHtml('') +
      '<div class="qz-panel"><div style="text-align:center"><div class="qz-score">' + right + ' / ' + total + '</div>' +
      '<div class="qz-score-sub">答对 ' + right + ' 题，正确率 ' + Math.round(right / total * 100) + '%</div></div>' +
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
          '<p>文本共 ' + text.length + ' 字。目前支持题号开头（1. / （1） / 第1题）并以 A. B. C. 列出选项，或 Ginkgo 的 ## mcqs 格式。</p>' +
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
      'insert-after', 'del-q', 'add-opt', 'clear-opt', 'del-opt-at', 'edit-bank', 'ai', 'adopt-ai'];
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
    if (a === 'again') { state.selections = {}; state.submitted = {}; state.index = 0; state.mode = 'quiz'; renderQuiz(); return; }
    if (a === 'edit-bank') { enterReview(state.cloudReady); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (a === 'ai') { runAI(el); return; }
    if (a === 'adopt-ai') { adoptAI(); return; }
  });

  function scrollToCard(i) {
    var card = document.querySelector('[data-card="' + i + '"]');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  document.addEventListener('keydown', function (e) {
    if (state.mode !== 'quiz') return;
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= 8) { var q = state.questions[state.index]; toggleOption(LETTERS[n - 1]); return; }
    if (e.key === 'Enter') { submit(); return; }
    if (e.key === 'ArrowRight') { next(); return; }
    if (e.key === 'ArrowLeft') { prev(); return; }
  });

  init();
})();
