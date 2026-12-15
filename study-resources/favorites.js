/*
 * 收藏夹页面：收藏单题 + 一层分组（不嵌套）
 * 数据全部在云端 favorites / favorite_groups，RLS 保证只看得到自己的。
 */
(function () {
  'use strict';

  var appRoot = document.getElementById('fav-app');
  var userArea = document.getElementById('user-area');
  var modalRoot = document.getElementById('modal-root');
  var toastRoot = document.getElementById('toast-root');
  var TYPE_LABEL = { single: '单选题', multi: '多选题', tf: '判断题', short: '问答题' };

  var state = { cloud: null, session: null, groups: [], items: [], group: 'default' };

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
    setTimeout(function () { el.remove(); }, 3500);
  }
  function err(e, fallback) { return (e && (e.message || e.detail)) || fallback || '操作失败'; }
  function shareHref(path) {
    var sc = (window.APP_PUBLIC_CONFIG || {}).shareCode || '';
    return path + (sc ? (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(sc) : '');
  }
  function uid() { return state.session ? String(state.session.user.id) : ''; }

  function showModal(html) {
    if (modalRoot) modalRoot.innerHTML = '<div class="modal-backdrop" data-faction="backdrop"><div class="modal">' + html + '</div></div>';
  }
  function closeModal() { if (modalRoot) modalRoot.innerHTML = ''; }
  function modalHead(t) {
    return '<div class="modal-head"><h2>' + esc(t) + '</h2><button class="modal-close" data-faction="close" aria-label="关闭">×</button></div>';
  }

  async function loadAll() {
    state.groups = []; state.items = [];
    if (!state.session) return;
    var g = await state.cloud.database.from('favorite_groups').select('*').eq('user_id', uid()).order('created_at', { ascending: true });
    if (!g.error && Array.isArray(g.data)) state.groups = g.data;
    var f = await state.cloud.database.from('favorites').select('*').eq('user_id', uid()).order('created_at', { ascending: false });
    if (!f.error && Array.isArray(f.data)) state.items = f.data;
  }

  function groupName(id) {
    if (id == null || id === '') return '默认收藏';
    var g = state.groups.filter(function (x) { return String(x.id) === String(id); })[0];
    return g ? g.name : '已删除分组';
  }

  function qOf(item) {
    try {
      var q = item.question_json;
      if (typeof q === 'string') q = JSON.parse(q);
      return q || {};
    } catch (e) { return {}; }
  }

  function itemHtml(f) {
    var q = qOf(f);
    var t = q.type || (q.options && q.options.length >= 2 ? 'single' : 'short');
    var stem = String(q.stem || '（无题干）');
    var opts = (q.options || []).map(function (o) {
      return '<div class="small">' + esc(o.letter || '') + '. ' + esc(o.text || '') + '</div>';
    }).join('');
    var ans = q.refAnswer || q.answer || '';
    var optsSel = '<option value="">默认收藏</option>' + state.groups.map(function (g) {
      return '<option value="' + esc(g.id) + '"' + (String(f.group_id || '') === String(g.id) ? ' selected' : '') + '>' + esc(g.name) + '</option>';
    }).join('');
    var link = f.bank_id ? '<a class="btn btn-ghost btn-sm" href="' +
      esc(shareHref('quiz.html?id=' + encodeURIComponent(f.bank_id))) + '" style="text-decoration:none">打开原题</a>' : '';
    return '<article class="fav-card">' +
      '<div class="fav-head"><span class="qz-badge ' + esc(t) + '">' + esc(TYPE_LABEL[t] || '题目') + '</span>' +
        '<span class="small muted">' + esc(groupName(f.group_id)) + '　·　' + esc(String(f.created_at || '').slice(0, 10)) + '</span></div>' +
      '<div class="qz-stem">' + esc(stem) + '</div>' +
      (opts ? '<div class="fav-opts">' + opts + '</div>' : '') +
      (ans ? '<div class="small muted">答案：' + esc(String(ans).slice(0, 160)) + '</div>' : '') +
      (f.note ? '<div class="small">备注：' + esc(f.note) + '</div>' : '') +
      '<div class="fav-acts">' + link +
        '<label class="small">移动到 <select data-fav-move="' + esc(f.id) + '">' + optsSel + '</select></label>' +
        '<button class="btn btn-sm btn-danger" data-faction="del-fav" data-id="' + esc(f.id) + '">删除</button>' +
      '</div></article>';
  }

  function render() {
    if (!userArea) return;
    if (state.session) {
      if (window.AppAuth) window.AppAuth.renderUserArea(userArea, {});
    } else {
      userArea.innerHTML = '<span class="wb-guest">登录后可同步收藏</span>' +
        '<button class="btn btn-primary btn-sm" data-auth-action="login">登录</button>';
    }
    if (!state.session) {
      appRoot.innerHTML = '<div class="card panel"><h2>收藏夹</h2>' +
        '<p class="muted">登录后可以在答题页点「☆ 收藏」把题目存到这里，支持一层自定义分组。</p>' +
        '<button class="btn btn-primary" data-auth-action="login">登录查看收藏</button></div>';
      return;
    }
    var chips = '<button class="btn btn-sm' + (state.group === 'default' ? ' btn-primary' : '') +
      '" data-faction="group" data-id="default">默认收藏 (' + state.items.filter(function (f) { return !f.group_id; }).length + ')</button>';
    state.groups.forEach(function (g) {
      var n = state.items.filter(function (f) { return String(f.group_id || '') === String(g.id); }).length;
      chips += '<button class="btn btn-sm' + (state.group === String(g.id) ? ' btn-primary' : '') +
        '" data-faction="group" data-id="' + esc(g.id) + '">' + esc(g.name) + ' (' + n + ')</button>' +
        '<button class="btn btn-sm btn-ghost" data-faction="del-group" data-id="' + esc(g.id) + '" title="删除分组">×</button>';
    });
    var list = state.items.filter(function (f) {
      return state.group === 'default' ? !f.group_id : String(f.group_id || '') === state.group;
    });
    appRoot.innerHTML = '<div class="page-head"><div><h1>收藏夹</h1>' +
      '<p>只保存你自己的题目快照；即使原题库被改或删除，收藏内容仍在。分组只有一层，不嵌套。</p></div>' +
      '<div class="head-actions"><button class="btn" data-faction="new-group">＋ 新建分组</button></div></div>' +
      '<div class="filter-chips" style="margin-bottom:14px">' + chips + '</div>' +
      (list.length ? list.map(itemHtml).join('') :
        '<div class="card empty"><div class="big">☆</div><h3>这里还没有收藏</h3>' +
        '<p>到答题页点题目右上角的「☆ 收藏」，题目就会出现在这里。</p>' +
        '<a class="btn btn-primary" href="' + esc(shareHref('./#papers')) + '" style="text-decoration:none">去找题</a></div>');
  }

  async function init() {
    try {
      if (window.AppAuth) {
        state.cloud = window.AppAuth.cloud;
        state.session = await window.AppAuth.init();
      } else if (window.WorkBuddyCloud && window.APP_PUBLIC_CONFIG) {
        var cfg = window.APP_PUBLIC_CONFIG;
        state.cloud = WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: cfg.endpoint, oauthRelayBaseUrl: cfg.oauthRelayBaseUrl, publishableKey: cfg.publishableKey
        });
        var s = await state.cloud.auth.getSession();
        state.session = s && s.data ? s.data : null;
      }
      if (window.AppAuth) window.AppAuth.applyShareLinks(document);
      await loadAll();
      render();
    } catch (e) {
      appRoot.innerHTML = '<div class="state-block"><div class="big">!</div><h3>收藏夹加载失败</h3><p>' + esc(err(e, '请刷新重试')) + '</p></div>';
    }
  }

  document.addEventListener('click', async function (e) {
    var auth = e.target.closest && e.target.closest('[data-auth-action]');
    if (auth && auth.dataset.authAction === 'login') return; // 交给 auth.js 统一弹窗
    var el = e.target.closest && e.target.closest('[data-faction]');
    if (!el) return;
    var a = el.dataset.faction;
    if (a === 'backdrop') { if (e.target === el) closeModal(); return; }
    if (a === 'close') { closeModal(); return; }
    if (a === 'group') { state.group = el.dataset.id; render(); return; }
    if (a === 'new-group') {
      showModal(modalHead('新建分组') + '<div class="modal-body">' +
        '<div class="form-field"><label>分组名称</label><input id="fav-group-name" maxlength="40" placeholder="例如：重点题" /></div>' +
        '<div class="small" id="fav-group-error" style="color:var(--danger,#c0392b)"></div></div>' +
        '<div class="modal-foot"><button class="btn" data-faction="close">取消</button>' +
        '<button class="btn btn-primary" data-faction="save-group">保存</button></div>');
      return;
    }
    if (a === 'save-group') {
      var input = document.getElementById('fav-group-name');
      var name = input ? input.value.trim() : '';
      if (!name) { var er = document.getElementById('fav-group-error'); if (er) er.textContent = '请输入分组名称'; return; }
      var r = await state.cloud.database.from('favorite_groups')
        .insert({ user_id: uid(), name: name }).select();
      if (r.error || !r.data || !r.data.length) { toast('创建失败：' + err(r.error), 'err'); return; }
      closeModal(); state.group = String(r.data[0].id);
      await loadAll(); render(); toast('分组已创建', 'ok'); return;
    }
    if (a === 'del-group') {
      if (!confirm('删除分组后，组内题目会回到「默认收藏」，题目本身不会删除。确定继续？')) return;
      var d = await state.cloud.database.from('favorite_groups').delete()
        .eq('id', el.dataset.id).eq('user_id', uid());
      if (d.error) { toast('删除失败：' + err(d.error), 'err'); return; }
      state.group = 'default'; await loadAll(); render(); toast('分组已删除', 'ok'); return;
    }
    if (a === 'del-fav') {
      var x = await state.cloud.database.from('favorites').delete()
        .eq('id', el.dataset.id).eq('user_id', uid());
      if (x.error) { toast('删除失败：' + err(x.error), 'err'); return; }
      await loadAll(); render(); toast('已取消收藏', 'ok'); return;
    }
  });

  document.addEventListener('change', async function (e) {
    var sel = e.target.closest && e.target.closest('[data-fav-move]');
    if (!sel) return;
    var gid = sel.value || null;
    var r = await state.cloud.database.from('favorites')
      .update({ group_id: gid }).eq('id', sel.dataset.favMove).eq('user_id', uid()).select();
    if (r.error) { toast('移动失败：' + err(r.error), 'err'); return; }
    await loadAll(); render(); toast('已移动到「' + groupName(gid) + '」', 'ok');
  });

  if (window.AppAuth) {
    // 登录/退出后重新拉取自己的收藏（auth.js 在登录成功时回调 _onLogin，退出时回调 _onChange）
    window.AppAuth._onLogin = async function () {
      state.session = window.AppAuth.session;
      await loadAll(); render();
    };
    window.AppAuth._onChange = function () {
      state.session = null; loadAll().then(render);
    };
  }

  init();
})();
