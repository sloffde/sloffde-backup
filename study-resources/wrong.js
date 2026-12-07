/*
 * 错题本页面：列表 + 重做
 * 数据全部来自 wrong-store.js（localStorage），不读写云端业务表。
 * 只读取登录态用于「按账号分区」。
 */
(function () {
  'use strict';

  var appRoot = document.getElementById('wrong-app');
  var userArea = document.getElementById('user-area');
  var toastRoot = document.getElementById('toast-root');
  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var TYPE_LABEL = { single: '单选题', multi: '多选题', tf: '判断题', short: '问答题' };

  if (!window.WrongBook) {
    appRoot.innerHTML = '<div class="state-block"><div class="big">!</div><h3>错题本组件未加载</h3><p>请刷新页面重试。</p></div>';
    return;
  }

  var state = {
    cloud: null,
    session: null,
    uid: 'guest',
    filter: 'all',
    onlyActive: true,
    view: 'list',   // list | drill | done
    drill: null
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg, type) {
    if (!toastRoot) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(function () { el.remove(); }, 3200);
  }

  function typeOfItem(it) {
    var t = it.type;
    if (t && TYPE_LABEL[t]) return t;
    if (!it.options || it.options.length < 2) return 'short';
    return String(it.answer || '').length > 1 ? 'multi' : 'single';
  }

  function quizLink(resourceId) {
    if (!resourceId) return '';
    var base = 'quiz.html?id=' + encodeURIComponent(resourceId);
    return window.AppAuth ? window.AppAuth.link(base) : base;
  }

  function masterNeed() { return window.WrongBook.MASTER_STREAK || 2; }

  // 重做时 d.list 里是旧快照，判分后要从 store 读最新的连对次数
  function freshItem(it) {
    try { return WrongBook.read(state.uid).items[it.fp] || it; } catch (e) { return it; }
  }

  // ---------- 初始化 ----------
  async function loadSession() {
    try {
      if (window.AppAuth) {
        state.cloud = window.AppAuth.cloud;
        if (window.WrongBook && window.WrongBook.attachCloud) window.WrongBook.attachCloud(state.cloud);
        return await window.AppAuth.init();
      }
      if (!window.WorkBuddyCloud || !window.APP_PUBLIC_CONFIG) return null;
      var cfg = window.APP_PUBLIC_CONFIG;
      state.cloud = WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: cfg.endpoint, oauthRelayBaseUrl: cfg.oauthRelayBaseUrl, publishableKey: cfg.publishableKey
      });
      if (window.WrongBook && window.WrongBook.attachCloud) window.WrongBook.attachCloud(state.cloud);
      var s = await state.cloud.auth.getSession();
      return s && s.data ? s.data : null;
    } catch (e) {
      return null;
    }
  }

  function renderUserArea() {
    if (!userArea) return;
    if (state.session) {
      if (window.AppAuth) {
        window.AppAuth.renderUserArea(userArea, {});
        return;
      }
      var email = state.session.user.email || state.session.user.name || '已登录';
      userArea.innerHTML = '<span class="user-chip" title="' + esc(email) + '">' + esc(email.slice(0, 22)) + '</span>' +
        '<button class="btn btn-ghost btn-sm" data-waction="signout">退出</button>';
    } else {
      userArea.innerHTML = '<span class="wb-guest" title="未登录时错题只存这台设备，登录后会自动并入你的账号并同步到云端">游客存档</span>' +
        '<button class="btn btn-primary btn-sm" data-auth-action="login">登录同步</button>';
    }
  }

  async function signout() {
    try { if (window.AppAuth) await window.AppAuth.signOut(); else if (state.cloud) await state.cloud.auth.signOut(); } catch (e) {}
    state.session = null;
    state.uid = WrongBook.uidOf(null);
    renderUserArea();
    state.view = 'list';
    renderList();
    toast('已退出，当前显示游客档错题', 'ok');
  }

  async function boot() {
    state.session = await loadSession();
    state.uid = WrongBook.uidOf(state.session);
    if (state.uid !== WrongBook.GUEST) {
      try { WrongBook.mergeGuest(state.uid); } catch (e) {}
      // 与云端合并（失败静默降级，本地记录不受影响）
      try { await WrongBook.syncDown(state.uid); } catch (e) {}
      // 登录状态变化时（顶部用户区登录/退出）刷新本页
      if (window.AppAuth) {
        window.AppAuth._onChange = async function (sess) {
          state.session = sess || null;
          state.uid = WrongBook.uidOf(state.session);
          if (state.uid !== WrongBook.GUEST) { try { WrongBook.mergeGuest(state.uid); await WrongBook.syncDown(state.uid); } catch (e) {} }
          renderUserArea(); renderList();
        };
      }
    }
    renderUserArea();
    if ((location.hash || '').replace('#', '') === 'drill') startDrill();
    else renderList();
  }

  // ---------- 列表 ----------
  function allItems() { return WrongBook.list(state.uid); }

  function filteredItems() {
    var arr = allItems();
    if (state.onlyActive) arr = arr.filter(function (it) { return !it.mastered; });
    if (state.filter !== 'all') {
      arr = arr.filter(function (it) { return String(it.resourceId || '') === String(state.filter); });
    }
    return arr;
  }

  function sourceOptions(items) {
    var map = {};
    items.forEach(function (it) {
      if (!it.resourceId) return;
      var k = String(it.resourceId);
      if (!map[k]) map[k] = it.resourceTitle || ('资料 ' + k);
    });
    return Object.keys(map).map(function (k) { return { id: k, name: map[k] }; });
  }

  function cardHtml(it) {
    var type = typeOfItem(it);
    var picked = String(it.picked || '').split('').filter(Boolean);
    var ans = String(it.answer || '').split('').filter(Boolean);
    var opts = (it.options || []).map(function (o) {
      var isRight = ans.indexOf(o.letter) >= 0;
      var isPicked = picked.indexOf(o.letter) >= 0;
      var cls = 'wb-opt' + (isRight ? ' right' : '') + (isPicked && !isRight ? ' wrong' : '');
      return '<div class="' + cls + '"><span class="lt">' + esc(o.letter) + '</span><span>' + esc(o.text) + '</span>' +
        (isRight ? '<span class="mk">✓</span>' : (isPicked ? '<span class="mk bad">✗</span>' : '')) + '</div>';
    }).join('');

    var src = it.resourceTitle
      ? (it.resourceId
        ? '<a class="wb-src" href="' + esc(quizLink(it.resourceId)) + '" title="回到这份资料的答题页">来自《' + esc(it.resourceTitle) + '》</a>'
        : '<span class="wb-src">来自《' + esc(it.resourceTitle) + '》</span>')
      : '<span class="wb-src">来源未记录</span>';

    var need = masterNeed();
    var streakTag = (!it.mastered && Number(it.streak) > 0)
      ? '<span class="wb-streak">连对 ' + it.streak + '/' + need + '</span>' : '';

    return '<article class="wb-card' + (it.mastered ? ' mastered' : '') + '" data-fp="' + esc(it.fp) + '">' +
      '<div class="wb-top">' +
        '<span class="qz-badge ' + type + '">' + (TYPE_LABEL[type] || '单选题') + '</span>' +
        src +
        (it.mastered ? '<span class="wb-flag ok">已掌握</span>' : '<span class="wb-flag">待复习</span>') +
        streakTag +
        '<span class="wb-times">错 ' + (Number(it.wrong) || 1) + ' 次</span>' +
      '</div>' +
      '<div class="wb-stem">' + esc(it.stem) + '</div>' +
      '<div class="wb-ansline"><span class="wb-pick">你选：<b>' + (picked.join('') || '未作答') + '</b></span>' +
        '<span class="wb-right">正确：<b>' + (ans.join('') || '未标注') + '</b></span></div>' +
      '<details class="wb-more"><summary>看选项与解析</summary>' +
        '<div class="wb-opts">' + opts + '</div>' +
        (it.explain ? '<div class="wb-explain">' + esc(it.explain) + '</div>' : '<div class="wb-explain muted">这道题没有解析。</div>') +
      '</details>' +
      '<div class="wb-foot">' +
        '<button class="btn btn-sm btn-primary" data-waction="redo" data-fp="' + esc(it.fp) + '">重做这道</button>' +
        '<button class="btn btn-sm" data-waction="toggle" data-fp="' + esc(it.fp) + '">' + (it.mastered ? '回到待复习' : '标记已掌握') + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-waction="remove" data-fp="' + esc(it.fp) + '">移除</button>' +
      '</div></article>';
  }

  function renderList() {
    state.view = 'list';
    var items = allItems();
    var st = WrongBook.stats(state.uid);

    if (!items.length) {
      appRoot.innerHTML =
        '<div class="wb-head"><div><h1>错题本</h1>' +
        '<p class="wb-sub">答错的题会自动收进这里。未登录时只存在这台设备；登录后按账号分开存，并自动同步到云端。</p></div></div>' +
        '<div class="wb-panel wb-empty"><div class="big">🗂️</div><h3>还没有错题</h3>' +
        '<p>去「历年题」点开一份资料开始答题，提交后答错的题就会出现在这里。想练手也可以先把一整套题刷一遍。</p>' +
        '<a class="btn btn-primary" href="' + (window.AppAuth ? window.AppAuth.link('./#papers') : './#papers') + '">去刷题 →</a></div>';
      return;
    }

    var srcs = sourceOptions(items);
    if (state.filter !== 'all' && !srcs.some(function (s) { return s.id === state.filter; })) state.filter = 'all';
    var shown = filteredItems();

    var srcSel = '<select class="wb-select" data-waction="filter" aria-label="按资料筛选">' +
      '<option value="all"' + (state.filter === 'all' ? ' selected' : '') + '>全部资料（' + items.length + '）</option>' +
      srcs.map(function (s) {
        var n = items.filter(function (it) { return String(it.resourceId) === s.id; }).length;
        return '<option value="' + esc(s.id) + '"' + (state.filter === s.id ? ' selected' : '') + '>' +
          esc(s.name) + '（' + n + '）</option>';
      }).join('') + '</select>';

    appRoot.innerHTML =
      '<div class="wb-head"><div><h1>错题本</h1>' +
      '<p class="wb-sub">答错的题会自动收进这里，只保存在这台设备上' +
      (state.uid === WrongBook.GUEST ? '（当前是游客存档，只存本机，登录后会并入你的账号并同步云端）' : '（已按账号分开存，并同步到云端）') +
      '。</p></div></div>' +
      '<div class="wb-stats">' +
        '<div class="wb-stat"><b>' + st.active + '</b><span>待复习</span></div>' +
        '<div class="wb-stat"><b>' + st.mastered + '</b><span>已掌握</span></div>' +
        '<div class="wb-stat"><b>' + st.resources + '</b><span>涉及资料</span></div>' +
        '<div class="wb-stat"><b>' + st.wrongSum + '</b><span>累计答错</span></div>' +
      '</div>' +
      '<div class="wb-sync-line">' + syncLineHtml() + '</div>' +
      '<div class="wb-toolbar">' +
        '<button class="btn btn-primary" data-waction="drill"' + (shown.length ? '' : ' disabled') + '>' +
          (shown.length ? '开始重做（' + shown.length + ' 题）' : '没有待复习的题') + '</button>' +
        srcSel +
        '<label class="wb-switch"><input type="checkbox" data-waction="only-active"' + (state.onlyActive ? ' checked' : '') + ' />只看待复习</label>' +
        '<button class="btn btn-ghost wb-clear" data-waction="clear">清空错题本</button>' +
      '</div>' +
      (shown.length
        ? '<div class="wb-list">' + shown.map(cardHtml).join('') + '</div>'
        : '<div class="wb-panel wb-empty"><div class="big">✅</div><h3>这个范围的错题都掌握了</h3>' +
          '<p>取消「只看待复习」可以看到已经掌握的题，也可以从头再练一遍。</p></div>');
  }

  function syncLineHtml() {
    if (state.uid === WrongBook.GUEST) return '未登录：错题只保存在这台设备，登录后自动并入账号并同步云端。';
    var st = WrongBook.syncStatus ? WrongBook.syncStatus() : { enabled: false, lastError: '' };
    if (st.lastError) return '⚠️ 云端同步暂时失败（' + esc(st.lastError) + '），本地记录不受影响，稍后会自动重试。';
    return '☁️ 已同步到云端' + (st.lastSync ? '（' + esc(formatClock(st.lastSync)) + '）' : '');
  }

  function formatClock(iso) {
    try {
      var d = new Date(iso);
      return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    } catch (e) { return ''; }
  }

  // ---------- 重做 ----------
  function startDrill(fp) {
    var items = fp ? allItems().filter(function (it) { return it.fp === fp; }) : filteredItems();
    if (!items.length) { toast('没有可重做的题'); return; }
    state.drill = { list: items, i: 0, picked: [], done: false, lastOk: false, right: 0, wrong: 0, single: !!fp };
    state.view = 'drill';
    renderDrill();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderDrill() {
    var d = state.drill;
    if (!d) { renderList(); return; }
    if (d.i >= d.list.length) { renderDone(); return; }
    var it = d.list[d.i];
    var ans = String(it.answer || '').split('').filter(Boolean);
    var multi = ans.length > 1;
    var pct = Math.round((d.i + 1) / d.list.length * 100);

    var opts = (it.options || []).map(function (o) {
      var cls = 'qz-opt';
      var isPicked = d.picked.indexOf(o.letter) >= 0;
      var isRight = ans.indexOf(o.letter) >= 0;
      if (isPicked) cls += ' selected';
      if (d.done && isRight) cls += ' correct' + (isPicked ? '' : ' missed');
      if (d.done && isPicked && !isRight) cls += ' wrong';
      return '<button class="' + cls + '" data-waction="opt" data-l="' + esc(o.letter) + '"' + (d.done ? ' disabled' : '') + '>' +
        '<span class="lt">' + esc(o.letter) + '</span><span>' + esc(o.text) + '</span></button>';
    }).join('');

    var feedback = '';
    if (d.done) {
      var fresh = freshItem(it);
      var need = masterNeed();
      var streak = Number(fresh.streak) || 0;
      var hint = d.lastOk
        ? (fresh.mastered
          ? '已连续答对 ' + streak + ' 次，这题已从「待复习」移出。'
          : '已连续答对 ' + streak + '/' + need + ' 次，再连对 ' + (need - streak) + ' 次才会移出待复习。')
        : '连续答对已清零，错误次数加 1，仍留在待复习。';
      feedback = '<div class="qz-feedback ' + (d.lastOk ? 'ok' : 'no') + '"><div class="h">' +
        (d.lastOk ? '✓ 答对了' : '✗ 又错了') + '</div>' +
        '<div>正确答案：<b>' + (ans.join('、') || '未标注') + '</b></div>' +
        (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : '') +
        '<div class="wb-drill-hint">' + hint + '</div></div>';
    }

    appRoot.innerHTML =
      '<div class="wb-drill-head">' +
        '<button class="btn btn-sm btn-ghost" data-waction="exit">← 退出重做</button>' +
        '<span class="wb-drill-title">错题重做' + (d.single ? '' : ' · ' + d.list.length + ' 题') + '</span>' +
      '</div>' +
      '<div class="qz-panel"><div class="qz-progress-row"><div class="qz-progress"><i style="width:' + pct + '%"></i></div>' +
        '<span class="qz-progress-label">第 ' + (d.i + 1) + ' / ' + d.list.length + ' 题</span></div>' +
        '<div class="qz-card"><div class="qz-card-head"><span class="qz-no">' + (d.i + 1) + '</span>' +
          '<span class="qz-badge ' + typeOfItem(it) + '">' + (TYPE_LABEL[typeOfItem(it)] || '单选题') + '</span>' +
          '<span class="wb-drill-src">' + (it.resourceTitle ? '来自《' + esc(it.resourceTitle) + '》' : '') +
            ' · 错过 ' + (Number(it.wrong) || 1) + ' 次</span></div>' +
          '<div class="qz-stem">' + esc(it.stem) + '</div>' +
          '<div class="qz-options">' + opts + '</div>' +
          feedback +
        '</div>' +
        '<div class="qz-controls">' +
          '<button class="btn btn-primary" data-waction="submit"' + (d.done ? ' disabled' : '') + '>提交答案</button>' +
          '<button class="btn" data-waction="next">' + (d.i === d.list.length - 1 ? '看结果' : '下一题 →') + '</button>' +
        '</div>' +
        '<div class="qz-key-tip">按 <kbd>1</kbd>–<kbd>8</kbd> 选项，<kbd>Enter</kbd> 提交，<kbd>→</kbd> 下一题' +
        (multi ? '；这题是多选，选完再提交' : '') + '</div>' +
      '</div>';
  }

  function togglePick(letter) {
    var d = state.drill;
    if (!d || d.done) return;
    var it = d.list[d.i];
    var multi = String(it.answer || '').length > 1;
    if (multi) {
      var i = d.picked.indexOf(letter);
      if (i >= 0) d.picked.splice(i, 1); else d.picked.push(letter);
      d.picked.sort();
    } else {
      d.picked = [letter];
    }
    renderDrill();
  }

  function drillSubmit() {
    var d = state.drill;
    if (!d || d.done) return;
    if (!d.picked.length) { toast('请先选择答案'); return; }
    var it = d.list[d.i];
    var correct = String(it.answer || '').split('').sort().join('');
    var picked = d.picked.slice().sort().join('');
    var ok = picked === correct;
    try {
      if (ok) {
        WrongBook.markRight(state.uid, it.fp);
        d.right++;
      } else {
        WrongBook.add(state.uid, it, picked, {
          resourceId: it.resourceId, resourceTitle: it.resourceTitle, url: it.url
        });
        d.wrong++;
      }
    } catch (e) {}
    d.done = true;
    d.lastOk = ok;
    renderDrill();
  }

  function drillNext() {
    var d = state.drill;
    if (!d) return;
    d.i++;
    d.picked = [];
    d.done = false;
    d.lastOk = false;
    if (d.i >= d.list.length) renderDone();
    else renderDrill();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderDone() {
    var d = state.drill;
    state.view = 'done';
    var total = d.list.length;
    var rate = total ? Math.round(d.right / total * 100) : 0;
    appRoot.innerHTML =
      '<div class="wb-head"><div><h1>重做完成</h1><p class="wb-sub">这次练了 ' + total + ' 道错题。</p></div></div>' +
      '<div class="qz-panel" style="text-align:center">' +
        '<div class="qz-score">' + d.right + ' / ' + total + '</div>' +
        '<div class="qz-score-sub">答对 ' + d.right + ' 题，正确率 ' + rate + '%' +
          (d.wrong ? '，还有 ' + d.wrong + ' 题仍在待复习' : '，全部答对') + '</div>' +
        '<div class="qz-controls">' +
          '<button class="btn btn-primary" data-waction="retry">再练一轮</button>' +
          '<button class="btn" data-waction="exit">回到错题本</button>' +
        '</div>' +
      '</div>';
  }

  // ---------- 事件 ----------
  function onClick(e) {
    var el = e.target.closest('[data-waction]');
    if (!el) return;
    var a = el.dataset.waction;
    if (a === 'filter') return; // select 由 change 处理
    if (a === 'only-active') return;

    if (a === 'signout') { signout(); return; }
    if (a === 'drill') { startDrill(); return; }
    if (a === 'retry') { startDrill(); return; }
    if (a === 'exit') { state.drill = null; renderList(); return; }
    if (a === 'redo') { startDrill(el.dataset.fp); return; }
    if (a === 'opt') { togglePick(el.dataset.l); return; }
    if (a === 'submit') { drillSubmit(); return; }
    if (a === 'next') { drillNext(); return; }
    if (a === 'toggle') {
      var it = allItems().filter(function (x) { return x.fp === el.dataset.fp; })[0];
      if (!it) return;
      WrongBook.setMastered(state.uid, it.fp, !it.mastered);
      toast(it.mastered ? '已放回待复习' : '已标记为掌握', 'ok');
      renderList();
      return;
    }
    if (a === 'remove') {
      if (!window.confirm('从错题本里移除这道题？（不影响题库里的题目）')) return;
      WrongBook.remove(state.uid, el.dataset.fp);
      toast('已移除', 'ok');
      renderList();
      return;
    }
    if (a === 'clear') {
      if (!window.confirm('清空本机这个账号下的全部错题？清空后无法恢复。')) return;
      WrongBook.clear(state.uid);
      toast('已清空', 'ok');
      renderList();
      return;
    }
  }

  function onChange(e) {
    var el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.waction === 'filter') {
      state.filter = el.value;
      renderList();
      return;
    }
    if (el.dataset.waction === 'only-active') {
      state.onlyActive = !!el.checked;
      renderList();
    }
  }

  function onKey(e) {
    if (state.view !== 'drill' || !state.drill) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= 8) {
      var it = state.drill.list[state.drill.i];
      if (it && it.options && it.options[n - 1]) togglePick(it.options[n - 1].letter);
      return;
    }
    if (e.key === 'Enter') { drillSubmit(); return; }
    if (e.key === 'ArrowRight') { drillNext(); return; }
  }

  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);

  boot();
})();
