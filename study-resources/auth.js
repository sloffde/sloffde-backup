/*
 * 公共认证模块（auth.js）
 * 三个页面（index / quiz / wrong）共用：登录注册弹窗、用户区渲染、会话与角色获取。
 * 角色真相在数据库 roles 表 + RLS，前端只做体验层判断。
 */
(function () {
  'use strict';

  var cfg = window.APP_PUBLIC_CONFIG || {};
  var cloud = null;
  if (window.WorkBuddyCloud && cfg.endpoint && cfg.publishableKey) {
    try {
      cloud = WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey
      });
    } catch (e) { cloud = null; }
  }

  var state = {
    session: null,
    role: '',        // '' | 'manager' | 'admin'
    roleUserId: '',  // 角色对应的用户，避免串号
    profileName: '', // profiles.display_name（用户自设昵称，优先于账号名显示）
    unreadNotices: 0, // 顶栏通知角标（子页面没有 app.js，用 RPC 取）
    pendingOtp: null,
    tab: 'login',
    loading: false
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg, type) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { el.remove(); }, 3600);
  }

  function errMessage(error, fallback) {
    return (error && (error.message || error.detail)) || fallback || '操作失败，请重试';
  }

  function ensureModalRoot() {
    var root = document.getElementById('modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'modal-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function showModal(html) {
    ensureModalRoot().innerHTML = '<div class="modal-backdrop" data-auth-action="backdrop"><div class="modal">' + html + '</div></div>';
  }

  function closeModal() {
    var root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  }

  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim()); }

  function userId() {
    return state.session && state.session.user ? String(state.session.user.id) : '';
  }

  // 从 session 里尽力取邮箱：优先 user.email，其次解析 accessToken(JWT) 的 email claim。
  // 部分登录方式（验证码/手机号）user 对象不带 email，但 JWT 里带。
  function emailOf(session) {
    var s = session || state.session;
    if (!s) return '';
    var u = s.user || {};
    var direct = String(u.email || '').trim();
    if (validEmail(direct)) return direct;
    var tok = String(s.accessToken || '');
    if (!tok || tok.split('.').length < 3) return '';
    try {
      var payload = JSON.parse(decodeURIComponent(Array.prototype.map.call(atob(tok.split('.')[1]), function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join('')));
      var fromJwt = String(payload.email || '').trim();
      if (validEmail(fromJwt)) return fromJwt;
    } catch (e) {}
    return '';
  }

  function canEdit() { return state.role === 'admin' || state.role === 'manager'; }
  function isAdmin() { return state.role === 'admin'; }
  function roleLabel() {
    if (state.role === 'admin') return '管理员';
    if (state.role === 'manager') return '学生会';
    return '';
  }

  // ---------- 角色 ----------
  function resetRole() {
    state.role = '';
    state.roleUserId = '';
  }

  async function fetchRole(session) {
    if (!cloud || !session || !session.user) { resetRole(); return ''; }
    var uid = String(session.user.id);
    try {
      var r = await cloud.database.from('roles').select('role').eq('user_id', uid);
      if (!r.error && r.data && r.data.length) {
        state.role = r.data[0].role === 'admin' ? 'admin' : (r.data[0].role === 'manager' ? 'manager' : '');
        state.roleUserId = uid;
        return state.role;
      }
    } catch (e) { /* 忽略，走引导逻辑 */ }

    // 没有任何角色行：只有指定邮箱能认领初始管理员（数据库策略二次校验邮箱）
    var email = String((session.user && session.user.email) || '').toLowerCase();
    if (cfg.initialAdminEmail && email === String(cfg.initialAdminEmail).toLowerCase()) {
      try {
        var claim = await cloud.database.rpc('claim_initial_admin');
        if (!claim.error) {
          var r2 = await cloud.database.from('roles').select('role').eq('user_id', uid);
          if (!r2.error && r2.data && r2.data.length) {
            state.role = r2.data[0].role === 'admin' ? 'admin' : '';
            state.roleUserId = uid;
            return state.role;
          }
        }
      } catch (e) { /* 静默 */ }
    }
    resetRole();
    return '';
  }

  async function init() {
    if (!cloud) return null;
    try {
      var s = await cloud.auth.getSession();
      state.session = s && s.data ? s.data : null;
    } catch (e) { state.session = null; }
    await fetchRole(state.session);
    await loadProfileName();
    await loadUnreadNotices();
    return state.session;
  }

  // 未读通知数（通知中心增量 SQL 提供 RPC；未执行时静默为 0）
  async function loadUnreadNotices() {
    state.unreadNotices = 0;
    if (!state.session || !cloud) return;
    try {
      var r = await cloud.database.rpc('notification_unread_count');
      var n = r && !r.error ? r.data : 0;
      if (Array.isArray(n)) n = n[0] != null ? n[0] : 0;
      state.unreadNotices = Number(n) || 0;
    } catch (e) { state.unreadNotices = 0; }
  }

  // 读取用户自设昵称（个人资料里的 display_name）；失败时回退到账号名
  async function loadProfileName() {
    state.profileName = '';
    var u = state.session && state.session.user;
    if (!u || !cloud) return;
    try {
      var r = await cloud.database.from('profiles').select('display_name').eq('user_id', String(u.id));
      if (!r.error && r.data && r.data[0]) state.profileName = String(r.data[0].display_name || '');
    } catch (e) {}
  }

  async function refresh() {
    await init();
    return { session: state.session, role: state.role };
  }

  // ---------- 登录弹窗 ----------
  function authError(msg) {
    var el = document.getElementById('auth-error');
    if (el) el.textContent = msg || '';
  }

  function modalHead(title) {
    return '<div class="modal-head"><h2>' + esc(title) + '</h2>' +
      '<button class="modal-close" data-auth-action="close" aria-label="关闭">×</button></div>';
  }

  function renderModal() {
    var tabs = '<div class="auth-tabs">' +
      '<button type="button" class="auth-tab' + (state.tab === 'login' ? ' active' : '') + '" data-auth-action="tab" data-tab="login">密码登录</button>' +
      '<button type="button" class="auth-tab' + (state.tab === 'register' ? ' active' : '') + '" data-auth-action="tab" data-tab="register">注册账号</button>' +
      '<button type="button" class="auth-tab' + (state.tab === 'otp' ? ' active' : '') + '" data-auth-action="tab" data-tab="otp">验证码登录</button>' +
      '</div>';
    var body = '';
    if (state.tab === 'login') {
      body = '<p class="small muted" style="margin-top:0">用注册的邮箱和密码登录。忘记密码可用「验证码登录」进入。</p>' +
        '<div class="form-field"><label for="pw-email">邮箱地址</label><input id="pw-email" type="email" placeholder="例如：name@example.com" autocomplete="username" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="pw-pass">密码</label><input id="pw-pass" type="password" placeholder="请输入密码" autocomplete="current-password" /></div>';
    } else if (state.tab === 'register') {
      body = '<p class="small muted" style="margin-top:0">注册后即可用邮箱+密码登录，需邮箱验证码验证。上传资料请使用「我的文件」。</p>' +
        '<div class="form-field"><label for="reg-email">邮箱地址</label><input id="reg-email" type="email" placeholder="例如：name@example.com" autocomplete="username" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="reg-pass">设置密码（至少 6 位）</label><input id="reg-pass" type="password" placeholder="至少 6 位" autocomplete="new-password" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="reg-pass2">确认密码</label><input id="reg-pass2" type="password" placeholder="再次输入密码" autocomplete="new-password" /></div>' +
        '<div style="margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn" data-auth-action="send-otp" id="send-otp-btn">获取验证码</button>' +
          '<input id="otp-code" inputmode="numeric" placeholder="邮件中的验证码" autocomplete="one-time-code" style="max-width:200px" />' +
        '</div>';
    } else {
      body = '<p class="small muted" style="margin-top:0">免密码登录，适合老账号或忘记密码时使用。输入邮箱获取验证码即可。</p>' +
        '<div class="form-field"><label for="otp-email">邮箱地址</label><input id="otp-email" type="email" placeholder="例如：name@example.com" autocomplete="email" /></div>' +
        '<div style="margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn" data-auth-action="send-otp" id="send-otp-btn">获取验证码</button>' +
          '<input id="otp-code" inputmode="numeric" placeholder="邮件中的验证码" autocomplete="one-time-code" style="max-width:200px" />' +
        '</div>';
    }
    var footLabel = state.tab === 'login' ? '登录' : state.tab === 'register' ? '注册并登录' : '登录';
    showModal(
      modalHead('账号登录') + '<div class="modal-body">' + tabs + body +
      '<div class="error-text" id="auth-error"></div>' +
      '<div class="small muted" id="otp-hint"></div></div>' +
      '<div class="modal-foot"><button class="btn btn-primary" data-auth-action="do-auth">' + footLabel + '</button></div>'
    );
  }

  async function sendOtp() {
    var emailField = state.tab === 'register' ? 'reg-email' : 'otp-email';
    var email = ((document.getElementById(emailField) || {}).value || '').trim();
    authError('');
    if (!validEmail(email)) { authError('请先填写正确的邮箱地址'); return; }
    if (state.tab === 'register') {
      var pw = ((document.getElementById('reg-pass') || {}).value || '');
      var pw2 = ((document.getElementById('reg-pass2') || {}).value || '');
      if (pw.length < 6) { authError('密码至少需要 6 位'); return; }
      if (pw !== pw2) { authError('两次输入的密码不一致'); return; }
    }
    var btn = document.getElementById('send-otp-btn');
    if (btn) btn.disabled = true;
    var r = await cloud.auth.sendOtp({ email: email });
    if (r.error) {
      authError(errMessage(r.error, '验证码发送失败'));
      if (btn) btn.disabled = false;
      return;
    }
    state.pendingOtp = { email: email, verificationId: r.data.verificationId, isExistingUser: !!r.data.isExistingUser };
    if (btn) btn.textContent = '重新获取（60秒）';
    var hint = document.getElementById('otp-hint');
    if (hint) hint.textContent = '验证码已发送到 ' + email + '，请查收邮件后填写。';
    var left = 60;
    var timer = setInterval(function () {
      left -= 1;
      if (!btn || !document.body.contains(btn)) { clearInterval(timer); return; }
      if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = '重新获取'; }
      else btn.textContent = '重新获取（' + left + '秒）';
    }, 1000);
    toast('验证码已发送', 'ok');
  }

  var onSuccess = null;

  async function doAuth() {
    authError('');
    if (state.loading) return;
    state.loading = true;
    try {
      if (state.tab === 'login') {
        var email = ((document.getElementById('pw-email') || {}).value || '').trim();
        var pass = ((document.getElementById('pw-pass') || {}).value || '');
        if (!validEmail(email)) { authError('请填写正确的邮箱地址'); return; }
        if (!pass) { authError('请填写密码'); return; }
        var r = await cloud.auth.signInWithPassword({ email: email, password: pass });
        if (r.error || !r.data) { authError(errMessage(r.error, '邮箱或密码不正确')); return; }
        state.session = r.data;
      } else {
        var code = ((document.getElementById('otp-code') || {}).value || '').trim();
        if (!state.pendingOtp) { authError('请先点击“获取验证码”'); return; }
        if (!code) { authError('请填写验证码'); return; }
        var payload = {
          email: state.pendingOtp.email,
          verificationId: state.pendingOtp.verificationId,
          isExistingUser: state.pendingOtp.isExistingUser,
          token: code
        };
        if (state.tab === 'register') {
          var pw = ((document.getElementById('reg-pass') || {}).value || '');
          if (pw.length < 6) { authError('密码至少需要 6 位'); return; }
          payload.password = pw;
        }
        var res = await cloud.auth.verifyOtp(payload);
        if (res.error || !res.data) { authError(errMessage(res.error, '验证码错误或已过期')); return; }
        state.session = res.data;
        state.pendingOtp = null;
      }
      await fetchRole(state.session);
      await loadProfileName();
      await loadUnreadNotices();
      closeModal();
      toast(state.tab === 'register' ? '注册成功，已自动登录' : '登录成功', 'ok');
      var cb = onSuccess;
      onSuccess = null;
      if (cb) await cb(state.session, state.role);
    } finally {
      state.loading = false;
    }
  }

  function openLogin(cb) {
    if (!cloud) { toast('云服务未就绪，请刷新页面', 'err'); return; }
    state.tab = 'login';
    state.pendingOtp = null;
    onSuccess = typeof cb === 'function' ? cb : null;
    renderModal();
  }

  async function signOut() {
    try { if (cloud) await cloud.auth.signOut(); } catch (e) {}
    state.session = null;
    state.profileName = '';
    state.unreadNotices = 0;
    resetRole();
  }

  function userLabel() {
    var u = state.session && state.session.user;
    if (!u) return '';
    return state.profileName || u.name || u.email || u.phone || '已登录用户';
  }

  // 用户区：登录/注册按钮，或「角色 · 昵称 + 退出」
  function renderUserArea(el, opts) {
    if (!el) return;
    opts = opts || {};
    if (!state.session) {
      el.innerHTML = opts.guestHtml || '<button class="btn btn-primary btn-sm" data-auth-action="login">登录 / 注册</button>';
      return;
    }
    var label = userLabel();
    var role = roleLabel();
    var home = link('./');
    var unread = state.unreadNotices || 0;
    el.innerHTML = '<span class="user-chip' + (role ? ' badge-admin' : '') + '" title="' + esc(label) + '">' +
      esc((role ? role + ' · ' : '') + label) + '</span>' +
      '<a class="btn btn-sm" href="' + esc(home + '#notices') + '" title="我的通知" style="text-decoration:none">通知' +
        (unread ? '<span class="pop-num">' + unread + '</span>' : '') + '</a>' +
      '<a class="btn btn-sm" href="' + esc(home + '#profile') + '" title="个人中心" style="text-decoration:none">个人中心</a>' +
      '<button class="btn btn-sm" data-auth-action="signout">退出</button>';
  }

  // 链接补分享码
  function link(path) {
    var sc = cfg.shareCode || '';
    if (!sc) return path;
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(sc);
  }

  // 把页面里 data-share-link 指向的地址补上分享码
  function applyShareLinks(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll('[data-share-link]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var base = el.getAttribute('data-share-link');
      if (!base) continue;
      el.setAttribute(el.tagName === 'A' ? 'href' : 'data-href', link(base));
    }
  }

  // 统一接管登录相关点击
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-auth-action]');
    if (!el) return;
    var a = el.dataset.authAction;
    if (a === 'login') { e.preventDefault(); openLogin(window.AppAuth && window.AppAuth._onLogin); return; }
    if (a === 'signout') { e.preventDefault(); signOut().then(function () { if (window.AppAuth._onChange) window.AppAuth._onChange(null, ''); }); return; }
    // 只有真正点到遮罩本身才关闭；点弹窗内部（输入框/p/label 等无 action 元素）
    // 时 closest 会冒泡到 backdrop，必须排除，否则弹窗会"一点击就消失"
    if (a === 'backdrop') { if (e.target === el) { e.preventDefault(); closeModal(); onSuccess = null; } return; }
    if (a === 'close') { e.preventDefault(); closeModal(); onSuccess = null; return; }
    if (a === 'tab') { e.preventDefault(); state.tab = el.dataset.tab; renderModal(); return; }
    if (a === 'send-otp') { e.preventDefault(); sendOtp(); return; }
    if (a === 'do-auth') { e.preventDefault(); doAuth(); return; }
  });

  window.AppAuth = {
    cloud: cloud,
    get session() { return state.session; },
    get role() { return state.role; },
    emailOf: emailOf,
    init: init,
    refresh: refresh,
    openLogin: openLogin,
    signOut: signOut,
    canEdit: canEdit,
    isAdmin: isAdmin,
    roleLabel: roleLabel,
    renderUserArea: renderUserArea,
    link: link,
    applyShareLinks: applyShareLinks,
    loadUnreadNotices: loadUnreadNotices,
    toast: toast,
    esc: esc,
    errMessage: errMessage,
    _onLogin: null,
    _onChange: null
  };

  // ---------- 子页面顶栏（错题本 / 答题页） ----------
  // index.html 由 app.js 处理导航；这里只在没有 #app 的两个子页面生效，
  // 保证三页使用同一套导航项、同一个搜索框，避免「进错题本后半段菜单消失」。
  (function initSubpageNav() {
    function setup() {
      // 必须等 DOM 就绪后再判断：auth.js 在 <head> 加载时 #app 尚未解析，
      // 提前判断会让首页也注册这套监听，与 app.js 的「更多」菜单开关互相抵消。
      if (document.getElementById('app')) return;
      function homeHref() { return link('./'); }
      function applyHashLinks() {
        document.querySelectorAll('[data-nav-hash]').forEach(function (el) {
          var h = el.getAttribute('data-nav-hash');
          el.setAttribute('href', h && h !== 'home' ? homeHref() + '#' + h : homeHref());
        });
        document.querySelectorAll('[data-share-link]').forEach(function (el) {
          var p = el.getAttribute('data-share-link');
          if (p && p.indexOf('#') < 0) el.setAttribute('href', link(p));
        });
      }
      function closePops() {
        document.querySelectorAll('.pop-menu.open').forEach(function (m) { m.classList.remove('open'); });
        document.querySelectorAll('[data-action="pop"]').forEach(function (b) {
          b.setAttribute('aria-expanded', 'false');
          b.classList.remove('open');
        });
      }
      function applyRole() {
        var ok = !!(window.AppAuth && window.AppAuth.canEdit && window.AppAuth.canEdit());
        document.querySelectorAll('.staff-only').forEach(function (el) { el.style.display = ok ? '' : 'none'; });
      }
      function goSearch(v) {
        var base = homeHref();
        var sep = base.indexOf('?') >= 0 ? '&' : '?';
        location.href = base + sep + 'q=' + encodeURIComponent(v) + '#library';
      }
      applyHashLinks();
      applyRole();
      document.addEventListener('click', function (e) {
        var el = e.target.closest && e.target.closest('[data-action]');
        if (el) {
          var a = el.getAttribute('data-action');
          if (a === 'toggle-nav') {
            var nav = document.getElementById('main-nav');
            if (nav) {
              var open = !nav.classList.contains('open');
              nav.classList.toggle('open', open);
              var t = document.getElementById('nav-toggle');
              if (t) t.setAttribute('aria-expanded', open ? 'true' : 'false');
            }
            return;
          }
          if (a === 'pop') {
            var menu = document.getElementById(el.getAttribute('data-pop'));
            var willOpen = menu && !menu.classList.contains('open');
            closePops();
            if (willOpen && menu) {
              menu.classList.add('open');
              el.setAttribute('aria-expanded', 'true');
              if (el.id === 'nav-more') el.classList.add('open');
              var r = el.getBoundingClientRect();
              var mw = menu.offsetWidth || 160;
              var mh = menu.offsetHeight || 130;
              var left = Math.min(Math.max(8, r.left), window.innerWidth - mw - 8);
              var top = r.bottom + 6;
              if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
              menu.style.left = Math.round(left) + 'px';
              menu.style.top = Math.round(top) + 'px';
            }
            return;
          }
        }
        if (!el || !e.target.closest('.pop-menu')) closePops();
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closePops();
        if (e.key === 'Enter' && e.target && e.target.id === 'global-search') {
          e.preventDefault();
          goSearch(String(e.target.value || '').trim());
        }
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
    else setup();
  })();
})();
