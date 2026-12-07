(function () {
  'use strict';

  // ---------- 样例题（来自附件的 Ginkgo 格式样例，补充几道示意题） ----------
  var DEMO = [
    {
      stem: '下列哪块骨属于脑颅骨？',
      options: ['上颌骨', '蝶骨', '下鼻甲', '腭骨'],
      answer: 'B',
      explain: '脑颅骨包括额骨、顶骨、颞骨、枕骨、蝶骨和筛骨；上颌骨、下鼻甲、腭骨属于面颅骨。'
    },
    {
      stem: '关于颈椎的描述，正确的是（多选）：',
      options: ['横突有横突孔', '棘突末端分叉（第 1、7 颈椎除外）', '椎体横断面呈心形', '关节突关节面近水平位'],
      answer: 'AB',
      explain: '颈椎横突有横突孔，内有椎动脉通过；第 2–6 颈椎棘突末端分叉。椎体横断面呈心形是胸椎特征，关节突关节面近水平位也是颈椎特征（可多选 ABCD，此处按样例保留 AB 作为演示）。'
    },
    {
      stem: '骨的构造包括（多选）：',
      options: ['骨质', '骨膜', '骨髓', '关节软骨'],
      answer: 'ABC',
      explain: '骨由骨质、骨膜、骨髓构成，并有血管、淋巴管和神经分布。关节软骨不属于骨本身的构造。'
    },
    {
      stem: '关于骨膜的叙述，正确的是：',
      options: ['只覆盖骨的外表面', '不含血管', '对骨有营养和再生作用', '由骨松质构成'],
      answer: 'C',
      explain: '骨膜包裹除关节面以外的骨表面，含丰富血管、神经和成骨细胞，对骨的营养、生长和再生起重要作用。'
    },
    {
      stem: '椎间盘的结构包括（多选）：',
      options: ['纤维环', '髓核', '上下软骨板', '黄韧带'],
      answer: 'ABC',
      explain: '椎间盘由外围的纤维环、中央的髓核和上下的软骨板构成；黄韧带是连结相邻椎弓板的韧带，不属于椎间盘。'
    }
  ];

  // AI 检索演示：命中关键词时返回真实联网查到的解析与来源。
  // 正式上线需把这段换成后端 AI 接口（前端不直接存密钥）。
  var AI_KB = [
    {
      keys: ['脑颅', '颅骨', '蝶骨'],
      answer: 'B',
      explain: '颅骨分脑颅与面颅。脑颅共 8 块：成对的顶骨、颞骨，不成对的额骨、蝶骨、枕骨、筛骨，围成颅腔容纳脑。面颅共 15 块，包括上颌骨、颧骨、鼻骨、泪骨、腭骨、下鼻甲、犁骨、下颌骨、舌骨等。因此选项中只有蝶骨属于脑颅骨。',
      sources: [
        { title: '科普中国 · 颅骨', url: 'https://www.kepuchina.cn/article/articleinfo?business_type=100&ar_id=191416' },
        { title: '有来医生 · 脑颅骨的组成', url: 'https://m.youlai.cn/a/qa/1127168.html' }
      ]
    },
    {
      keys: ['颈椎', '横突孔', '棘突'],
      answer: 'ABD',
      explain: '颈椎共同特征：椎体较小呈椭圆形，横突上有横突孔（椎动、静脉通过），棘突短而末端分叉（第 1 颈椎无棘突、第 7 颈椎棘突长且不分叉），上下关节突关节面近似水平位，活动度大。椎体横断面呈心形是胸椎特征，不是颈椎。',
      sources: [
        { title: '科普中国 · 颈椎', url: 'https://www.kepuchina.cn/article/articleinfo?business_type=100&ar_id=189297' },
        { title: '百度百科 · 颈椎', url: 'https://baike.baidu.com/item/%E9%A2%88%E6%A4%8E' }
      ]
    },
    {
      keys: ['骨的构造', '骨膜', '骨髓', '骨质'],
      answer: 'ABC',
      explain: '骨由骨质、骨膜、骨髓三部分构成，并有血管、淋巴管与神经分布。骨质分骨密质与骨松质；骨髓分红髓（造血）与黄髓（脂肪）；骨膜覆盖除关节面外的骨表面，含血管神经与成骨细胞，对骨的营养、再生和感觉起重要作用。',
      sources: [{ title: '科普中国 · 颅骨（骨组织概述）', url: 'https://www.kepuchina.cn/article/articleinfo?business_type=100&ar_id=191416' }]
    },
    {
      keys: ['椎间盘', '纤维环', '髓核'],
      answer: 'ABC',
      explain: '椎间盘是连结相邻椎体的纤维软骨盘，由外围的纤维环、中央的髓核和上下的软骨板三部分组成，起缓冲震荡作用；黄韧带是连结相邻椎弓板的韧带，不属于椎间盘。',
      sources: [{ title: '科普中国 · 椎间盘', url: 'https://www.kepuchina.cn/article/articleinfo?business_type=100&ar_id=189297' }]
    }
  ];

  function lookupAI(stem) {
    for (var i = 0; i < AI_KB.length; i++) {
      var hit = AI_KB[i].keys.some(function (k) { return stem.indexOf(k) >= 0; });
      if (hit) return AI_KB[i];
    }
    return null;
  }

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

  var state = {
    questions: [],
    index: 0,
    selections: {},
    submitted: {},
    title: ''
  };

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- 文本规范化 ----------
  function normalize(raw) {
    return String(raw || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/[Ａ-Ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/[ａ-ｚ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/．/g, '.')
      .replace(/\t/g, ' ');
  }

  // ---------- 从纯文本识别题目 ----------
  function matchQuestionStart(line) {
    var m;
    // 1. xxx / 1、xxx / 1)xxx / 1.xxx
    m = line.match(/^(\d{1,3})\s*[\.、\)）]\s*(.+)$/);
    if (m && m[2].length >= 4) return { no: m[1], stem: m[2].trim() };
    // （1）xxx
    m = line.match(/^[（(](\d{1,3})[)）]\s*(.+)$/);
    if (m && m[2].length >= 4) return { no: m[1], stem: m[2].trim() };
    // 第1题 xxx
    m = line.match(/^第\s*(\d{1,3})\s*题\s*(.+)$/);
    if (m && m[2].length >= 4) return { no: m[1], stem: m[2].trim() };
    return null;
  }

  function parseOptions(line) {
    var opts = [];
    // 行内多个选项：A. xxx  B. xxx
    var re = /([A-H])[\.、\)）:：]\s*/g;
    var marks = [], m;
    while ((m = re.exec(line)) !== null) marks.push({ letter: m[1], start: m.index, end: re.lastIndex });
    if (marks.length) {
      marks.forEach(function (mk, i) {
        var end = i + 1 < marks.length ? marks[i + 1].start : line.length;
        var text = line.slice(mk.end, end).trim().replace(/\s{2,}/g, ' ');
        if (text) opts.push({ letter: mk.letter, text: text });
      });
      return opts;
    }
    // 行首单独选项：A xxx
    m = line.match(/^([A-H])\s+(.{2,})$/);
    if (m) return [{ letter: m[1], text: m[2].trim() }];
    return opts;
  }

  function extractAnswerKey(text) {
    var key = {};
    var lines = text.split('\n');
    lines.forEach(function (line) {
      var m = line.match(/(?:参考答案|答案汇总|答案)[：:]?\s*(.*)$/);
      if (!m || !/\d/.test(m[1])) return;
      var pairs = m[1].match(/\d{1,3}\s*[\.、：:]?\s*[A-H]{1,4}/g) || [];
      pairs.forEach(function (p) {
        var pm = p.match(/(\d{1,3})\s*[\.、：:]?\s*([A-H]{1,4})/);
        if (pm) key[pm[1]] = pm[2];
      });
    });
    return key;
  }

  function parseGinkgoMcqs(text) {
    var out = [];
    var blocks = text.split(/\n---+\n|(?=^## )/m);
    blocks.forEach(function (block) {
      if (block.indexOf('## mcqs') < 0) return;
      var lines = block.split('\n');
      var cur = null;
      lines.forEach(function (line) {
        if (/^##\s/.test(line)) return;
        var top = line.match(/^-\s+(.+)$/);
        var sub = line.match(/^\s{2,}-\s+(?:\[([xX])\]\s*)?(.+)$/);
        if (top && !/^-\s*\[/.test(line)) {
          cur = { stem: top[1].trim(), options: [], answer: '', explain: '' };
          out.push(cur);
        } else if (sub && cur) {
          var letter = LETTERS[cur.options.length] || '?';
          cur.options.push({ letter: letter, text: sub[2].trim() });
          if (/[xX]/.test(sub[1] || '')) cur.answer += letter;
        } else if (cur && /^\s{2,}(解析|说明)[：:]\s*(.+)$/.test(line)) {
          cur.explain = line.replace(/^\s*/, '');
        }
      });
    });
    return out.filter(function (q) { return q.options.length >= 2 && q.answer; });
  }

  function parsePlainText(text) {
    var normalized = normalize(text);
    var ginkgo = parseGinkgoMcqs(normalized);
    if (ginkgo.length) return ginkgo;

    var answerKey = extractAnswerKey(normalized);
    var lines = normalized.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var questions = [], cur = null;

    lines.forEach(function (line) {
      // 答案汇总区：跳过，已单独提取
      if (/^(参考答案|答案汇总|答案[表键])/.test(line)) { cur = null; return; }
      if (/^[一二三四五六七八九十]+\s*[、．.]/.test(line)) { cur = null; return; }

      var qs = matchQuestionStart(line);
      if (qs) {
        cur = {
          stem: qs.stem,
          no: qs.no,
          options: [],
          answer: answerKey[qs.no] || '',
          explain: ''
        };
        var inlineAns = line.match(/(?:答案|正确答案)[：:]?\s*([A-H]{1,4})/);
        if (inlineAns) cur.answer = inlineAns[1];
        questions.push(cur);
        return;
      }
      if (!cur) return;

      var opts = parseOptions(line);
      if (opts.length) {
        opts.forEach(function (o) {
          o.letter = LETTERS[cur.options.length] || o.letter;
          cur.options.push(o);
        });
        return;
      }
      var am = line.match(/^(?:答案|正确答案|【答案】)[：:]?\s*([A-H]{1,4})/);
      if (am) { cur.answer = am[1]; return; }
      if (/^(解析|答案解析|说明)[：:]/.test(line)) { cur.explain = line.replace(/^(解析|答案解析|说明)[：:]\s*/, ''); return; }
    });

    return questions.filter(function (q) {
      return q.options.length >= 2 && q.stem.length >= 4;
    }).map(function (q) {
      // 按顺序重排字母，保证 A/B/C/D 连续
      q.options.forEach(function (o, i) { o.letter = LETTERS[i]; });
      return q;
    });
  }

  // ---------- 从文件抽取文本 ----------
  async function extractDocx(file) {
    var zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    var xmlFile = zip.file('word/document.xml');
    if (!xmlFile) throw new Error('文档里没有找到正文内容');
    var xml = await xmlFile.async('string');
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    var paras = doc.getElementsByTagName('w:p');
    var lines = [];
    for (var i = 0; i < paras.length; i++) {
      var txt = '';
      var ts = paras[i].getElementsByTagName('w:t');
      for (var j = 0; j < ts.length; j++) txt += (ts[j].textContent || '');
      if (txt.trim()) lines.push(txt.trim());
    }
    if (!lines.length) throw new Error('没有读到文字，可能题目是图片形式');
    return lines.join('\n');
  }

  async function extractPdf(file) {
    if (!window.pdfjsLib) throw new Error('PDF 解析组件未加载');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    var pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    var chunks = [];
    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      var tc = await page.getTextContent();
      var items = tc.items.map(function (it) {
        return { str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 };
      }).filter(function (it) { return it.str && it.str.trim(); });
      items.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
      var lines = [], curY = null, cur = '';
      var prev = null;
      items.forEach(function (it) {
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
      chunks.push(lines.join('\n'));
    }
    return chunks.join('\n');
  }

  // ---------- 答题界面 ----------
  function startQuiz(questions, title) {
    if (!questions || !questions.length) {
      alert('没有识别到题目。请确认文档里有题号（如 1.）和选项（如 A. B. C. D.），或答案标注。');
      return;
    }
    state.questions = questions.map(function (q, i) {
      return {
        stem: q.stem || ('第 ' + (i + 1) + ' 题'),
        options: (q.options || []).map(function (o, j) {
          return { letter: LETTERS[j] || String(j + 1), text: typeof o === 'string' ? o : o.text };
        }),
        answer: (q.answer || '').toUpperCase().replace(/[^A-H]/g, ''),
        explain: q.explain || ''
      };
    }).filter(function (q) { return q.options.length >= 2; });
    state.title = title || '历年题练习';
    state.index = 0;
    state.selections = {};
    state.submitted = {};
    aiState = {};

    // 先进入「核对编辑」界面，确认后再答题
    renderReview();
  }

  function renderReview() {
    $('start-panel').classList.add('hidden');
    $('result-area').classList.add('hidden');
    $('quiz-area').classList.add('hidden');
    $('review-area').classList.remove('hidden');
    $('review-count').textContent = state.questions.length + ' 题';
    var noAnswer = state.questions.filter(function (q) { return !q.answer; }).length;
    $('review-hint').textContent = '机器识别难免有误差。请在这里改题干、选项、答案，删掉识别错的题，或手动补题；' +
      (noAnswer ? '其中 ' + noAnswer + ' 题没找到答案标注，可点「AI 检索」或手动填写。' : '') + '改完再开始答题。';

    $('review-list').innerHTML = state.questions.map(function (q, i) {
      var opts = q.options.map(function (o, j) {
        return '<div class="edit-opt"><span class="lbl">' + LETTERS[j] + '</span>' +
          '<input type="text" data-q="' + i + '" data-opt="' + j + '" value="' + esc(o.text) + '" placeholder="选项内容" /></div>';
      }).join('');
      return '<div class="edit-card" data-card="' + i + '">' +
        '<div class="edit-head"><b>第 ' + (i + 1) + ' 题</b><button class="btn del" data-del="' + i + '">删除</button></div>' +
        '<label>题干</label><input type="text" data-q="' + i + '" data-field="stem" value="' + esc(q.stem) + '" />' +
        '<label>选项（按 A、B、C… 顺序）</label><div class="edit-opts">' + opts + '</div>' +
        '<label>正确答案（如 B 或 ABD，留空表示未标注）</label>' +
        '<input type="text" data-q="' + i + '" data-field="answer" value="' + esc(q.answer) + '" placeholder="例如 B / ABD" />' +
        '</div>';
    }).join('');
  }

  function collectReviewEdits() {
    document.querySelectorAll('#review-list input[type=text]').forEach(function (inp) {
      var i = parseInt(inp.dataset.q, 10), q = state.questions[i];
      if (!q) return;
      if (inp.dataset.field === 'stem') q.stem = inp.value;
      else if (inp.dataset.field === 'answer') q.answer = inp.value.toUpperCase().replace(/[^A-H]/g, '');
      else if (inp.dataset.opt !== undefined) q.options[parseInt(inp.dataset.opt, 10)].text = inp.value;
    });
  }

  function renderCard() {
    var q = state.questions[state.index];
    var chosen = state.selections[state.index] || [];
    var done = !!state.submitted[state.index];
    var isMulti = q.answer.length > 1;
    var correctSet = q.answer.split('');

    var html = '<div class="q-card">' +
      '<div class="q-head"><span class="q-no">' + (state.index + 1) + '</span>' +
      '<span class="q-type' + (isMulti ? ' multi' : '') + '">' + (isMulti ? '多选题' : '单选题') + '</span></div>' +
      '<div class="q-stem">' + esc(q.stem) + '</div><div class="options">';

    q.options.forEach(function (o, i) {
      var cls = 'option';
      if (chosen.indexOf(o.letter) >= 0) cls += ' selected';
      if (done && correctSet.indexOf(o.letter) >= 0) cls += ' correct';
      if (done && chosen.indexOf(o.letter) >= 0 && correctSet.indexOf(o.letter) < 0) cls += ' wrong';
      if (done) cls += ' reveal';
      html += '<button class="' + cls + '" data-opt="' + esc(o.letter) + '"' + (done ? ' disabled' : '') + '>' +
        '<span class="letter">' + esc(o.letter) + '</span><span>' + esc(o.text) + '</span></button>';
    });
    html += '</div>';

    // AI 检索区：没标注答案的题尤其有用
    html += '<div class="ai-bar" id="ai-bar-' + state.index + '">' +
      '<button class="ai-btn" data-action="ai">✦ AI 联网检索答案与解析</button>' +
      '<div id="ai-result-' + state.index + '"></div></div>';

    if (done) {
      var ok = chosen.slice().sort().join('') === correctSet.slice().sort().join('');
      html += '<div class="feedback ' + (ok ? 'ok' : 'bad') + '">' +
        '<div class="head">' + (ok ? '✓ 回答正确' : '✗ 回答错误') + '</div>' +
        '<div>你的答案：' + (chosen.slice().sort().join('、') || '未选择') + '</div>' +
        '<div class="answer-line">正确答案：<b>' + (correctSet.join('、') || '文档中未标注') + '</b></div>' +
        (q.explain ? '<div class="explain">' + esc(q.explain) + '</div>' : '') +
        '</div>';
    }
    html += '</div>';
    $('card-stack').innerHTML = html;

    $('progress-fill').style.width = ((state.index + 1) / state.questions.length * 100) + '%';
    $('progress-text').textContent = '第 ' + (state.index + 1) + ' / ' + state.questions.length + ' 题';
    var answered = Object.keys(state.submitted).length;
    var right = Object.keys(state.submitted).filter(function (k) {
      var c = (state.selections[k] || []).slice().sort().join('');
      var a = state.questions[k].answer.split('').sort().join('');
      return c === a;
    }).length;
    $('score-text').textContent = '已答 ' + answered + ' 题 · 答对 ' + right + ' 题';
    $('btn-prev').disabled = state.index === 0;
    $('btn-submit').textContent = done ? '已提交' : '提交答案';
    $('btn-submit').disabled = done;
    $('btn-next').textContent = state.index === state.questions.length - 1 ? '查看结果' : '下一题 →';
  }

  function toggleOption(letter) {
    if (state.submitted[state.index]) return;
    var q = state.questions[state.index];
    var multi = q.answer.length > 1;
    var arr = state.selections[state.index] || [];
    var i = arr.indexOf(letter);
    if (multi) {
      if (i >= 0) arr.splice(i, 1); else arr.push(letter);
      // 始终按 ABC 顺序保存，与选择先后无关
      arr.sort();
    } else {
      arr = [letter];
    }
    state.selections[state.index] = arr;
    renderCard();
  }

  function submit() {
    var q = state.questions[state.index];
    if (!(state.selections[state.index] || []).length) { alert('请先选择一个选项'); return; }
    state.submitted[state.index] = true;
    renderCard();
  }

  function next() {
    if (state.index < state.questions.length - 1) { state.index++; renderCard(); }
    else showResult();
  }

  function prev() {
    if (state.index > 0) { state.index--; renderCard(); }
  }

  var aiState = {}; // 每题的 AI 检索结果

  function runAI(btn) {
    var idx = state.index;
    var q = state.questions[idx];
    var box = $('ai-result-' + idx);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-sm"></span>正在联网检索权威资料…';
    box.innerHTML = '<div class="ai-loading"><span class="spinner-sm"></span>检索「' + esc(q.stem.slice(0, 20)) + '」相关资料<span class="dots"></span></div>';
    setTimeout(function () {
      var hit = lookupAI(q.stem);
      if (!hit) {
        box.innerHTML = '<div class="ai-panel"><div class="ai-head">✦ AI 检索结果</div>' +
          '<div class="ai-explain">演示知识库里没有这道题的现成解析。<b>正式版会调用 AI 接口实时联网检索</b>，结合教材与权威站点生成答案和解析。目前可先用下方「编辑本题」手动补上答案。</div></div>';
        btn.disabled = false;
        btn.textContent = '✦ 重新检索';
        return;
      }
      aiState[idx] = hit;
      var srcHtml = hit.sources.map(function (s) {
        return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">↗ ' + esc(s.title) + '</a>';
      }).join('');
      box.innerHTML = '<div class="ai-panel">' +
        '<div class="ai-head">✦ AI 检索结果 <span class="ai-badge">来自权威资料</span></div>' +
        '<div class="ai-answer">推荐答案：<b>' + esc(hit.answer) + '</b>' +
        (q.answer && q.answer !== hit.answer ? '<div class="muted" style="margin-top:4px">注意：文档标注为 ' + esc(q.answer) + '，与检索结果不同，建议核对。</div>' : '') +
        '</div>' +
        '<div class="ai-explain">' + esc(hit.explain) + '</div>' +
        '<div class="ai-src"><b>参考来源</b>' + srcHtml + '</div>' +
        '<button class="btn small" data-action="adopt-ai" style="margin-top:10px">采纳这个答案与解析</button>' +
        '</div>';
      btn.disabled = false;
      btn.textContent = '✦ 重新检索';
    }, 900);
  }

  function adoptAI() {
    var idx = state.index, hit = aiState[idx], q = state.questions[idx];
    if (!hit) return;
    q.answer = hit.answer;
    q.explain = hit.explain;
    state.submitted[idx] = false;
    state.selections[idx] = [];
    renderCard();
  }

  function showResult() {
    var total = state.questions.length;
    var right = 0;
    var list = '';
    state.questions.forEach(function (q, i) {
      var c = (state.selections[i] || []).slice().sort().join('');
      var a = q.answer.split('').sort().join('');
      var ok = c === a;
      if (ok) right++;
      list += '<div class="review-item"><div class="r-head"><span class="r-tag ' + (ok ? 'ok' : 'bad') + '">' +
        (ok ? '正确' : '错误') + '</span><span>' + (i + 1) + '. ' + esc(q.stem) + '</span></div>' +
        '<div class="r-ans">你的答案：' + (c || '未答') + '　正确答案：' + (a || '未标注') + '</div></div>';
    });
    $('quiz-area').classList.add('hidden');
    $('result-area').classList.remove('hidden');
    $('result-area').innerHTML = '<div class="result-score">' + right + ' / ' + total + '</div>' +
      '<div class="result-sub">答对 ' + right + ' 题，正确率 ' + Math.round(right / total * 100) + '%</div>' +
      '<div class="review-list">' + list + '</div>' +
      '<div class="quiz-controls"><button class="btn primary" id="btn-again">再做一次</button>' +
      '<button class="btn" id="btn-back">返回</button></div>';
    $('btn-again').onclick = function () { startQuiz(state.questions, state.title); };
    $('btn-back').onclick = function () { $('result-area').classList.add('hidden'); renderReview(); };
  }

  // ---------- 事件绑定 ----------
  function bind() {
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        $('demo-pane').classList.toggle('hidden', tab.dataset.tab !== 'demo');
        $('upload-pane').classList.toggle('hidden', tab.dataset.tab !== 'upload');
      });
    });

    $('btn-demo').onclick = function () { startQuiz(DEMO, '系统解剖学 · 样例题'); };
    $('btn-go-quiz').onclick = function () {
      collectReviewEdits();
      state.questions = state.questions.filter(function (q) { return q.options.length >= 2 && q.stem; });
      if (!state.questions.length) { alert('至少需要保留一道题（含 2 个选项）'); return; }
      state.questions.forEach(function (q) { q.options.forEach(function (o, i) { o.letter = LETTERS[i]; }); });
      state.index = 0; state.selections = {}; state.submitted = {}; aiState = {};
      $('review-area').classList.add('hidden');
      $('quiz-area').classList.remove('hidden');
      $('quiz-title').textContent = state.title;
      $('quiz-count').textContent = state.questions.length + ' 题';
      renderCard();
    };
    $('review-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]');
      if (!b) return;
      collectReviewEdits();
      state.questions.splice(parseInt(b.dataset.del, 10), 1);
      renderReview();
    });
    $('btn-add-q').onclick = function () {
      collectReviewEdits();
      state.questions.push({ stem: '新题目：请在这里输入题干', options: [
        { letter: 'A', text: '选项 A' }, { letter: 'B', text: '选项 B' }
      ], answer: '', explain: '' });
      renderReview();
      var cards = document.querySelectorAll('#review-list .edit-card');
      if (cards.length) cards[cards.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    $('btn-prev').onclick = prev;
    $('btn-next').onclick = next;
    $('btn-submit').onclick = submit;
    $('btn-reset').onclick = function () {
      $('quiz-area').classList.add('hidden');
      $('result-area').classList.add('hidden');
      $('review-area').classList.add('hidden');
      $('start-panel').classList.remove('hidden');
    };
    $('card-stack').addEventListener('click', function (e) {
      var b = e.target.closest('[data-opt]');
      if (b) { toggleOption(b.dataset.opt); return; }
      var ai = e.target.closest('[data-action="ai"]');
      if (ai) { runAI(ai); return; }
      var adopt = e.target.closest('[data-action="adopt-ai"]');
      if (adopt) { adoptAI(); return; }
    });
    document.addEventListener('keydown', function (e) {
      if ($('quiz-area').classList.contains('hidden')) return;
      var n = parseInt(e.key, 10);
      if (n >= 1 && n <= 8) { toggleOption(LETTERS[n - 1]); return; }
      if (e.key === 'Enter') { submit(); return; }
      if (e.key === 'ArrowRight') { next(); return; }
      if (e.key === 'ArrowLeft') { prev(); return; }
    });

    var dz = $('drop-zone'), input = $('file-input');
    dz.onclick = function () { input.click(); };
    input.onchange = function () { if (input.files[0]) handleFile(input.files[0]); };
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
    });
    dz.addEventListener('drop', function (e) {
      var f = e.dataTransfer.files[0];
      if (f) handleFile(f);
    });
  }

  async function handleFile(file) {
    var status = $('parse-status'), report = $('parse-report');
    status.classList.remove('hidden', 'err');
    report.classList.add('hidden');
    status.textContent = '正在读取 ' + file.name + ' …';
    try {
      var lower = file.name.toLowerCase();
      var text;
      if (/\.docx$/.test(lower)) text = await extractDocx(file);
      else if (/\.pdf$/.test(lower)) text = await extractPdf(file);
      else if (/\.(md|txt)$/.test(lower)) text = await file.text();
      else throw new Error('暂不支持该格式，请用 .docx / .pdf / .md / .txt');

      status.classList.add('hidden');
      var questions = parsePlainText(text);
      if (!questions.length) {
        report.classList.remove('hidden');
        report.innerHTML = '<b>没有识别到题目。</b>文本共 ' + text.length + ' 字。目前支持题号开头（如 <code>1.</code>、<code>（1）</code>）并以 <code>A. B. C. D.</code> 列出选项，或在 <code>## mcqs</code> 中用 <code>[x]</code> 标答案的文档。下面显示前 800 字供排查：<pre style="white-space:pre-wrap">' + esc(text.slice(0, 800)) + '</pre>';
        return;
      }
      var withAnswer = questions.filter(function (q) { return q.answer; }).length;
      report.classList.remove('hidden');
      report.innerHTML = '<b>识别完成：</b>共 ' + questions.length + ' 道题，其中 ' + withAnswer + ' 道找到了答案标注。' +
        (withAnswer < questions.length ? '未标注答案的题目会显示“未标注”，你可以对照原文核对。' : '可以直接开始答题。');
      $('start-panel').classList.add('hidden');
      startQuiz(questions, file.name.replace(/\.[^.]+$/, ''));
    } catch (e) {
      status.classList.remove('hidden');
      status.classList.add('err');
      status.textContent = '读取失败：' + (e.message || String(e));
    }
  }

  bind();
})();
