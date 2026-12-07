(function () {
  'use strict';

  var appRoot = document.getElementById('app');
  var modalRoot = document.getElementById('modal-root');
  var toastRoot = document.getElementById('toast-root');

  if (!window.WorkBuddyCloud || !window.APP_PUBLIC_CONFIG) {
    appRoot.innerHTML = '<div class="empty"><div class="big">!</div><h3>组件加载失败</h3><p>请检查网络后刷新页面。</p></div>';
    return;
  }

  var cfg = window.APP_PUBLIC_CONFIG;
  var cloud = WorkBuddyCloud.createWorkBuddyCloud({
    endpoint: cfg.endpoint,
    oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
    publishableKey: cfg.publishableKey
  });

  var GRADES = ['大一', '大二', '大三', '通用'];
  var DOC_TYPES = ['历年题', '学习笔记', '其他资料'];
  var MAX_UPLOAD_MB = 50;
  var MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

  var state = {
    session: null,
    isAdmin: false,
    view: 'home',
    adminTab: 'resources',
    helpTab: 'guide',
    viewMode: readViewMode(),
    resources: [],
    folders: [],
    links: [],
    linksOpen: false,
    feedbacks: [],
    folderId: null,
    subjects: [],
    announcements: [],
    admins: [],
    adminUsers: [],
    visits: [],
    visitStats: null,
    grade: '大一',
    subject: '全部',
    keyword: '',
    quiz: null,
    previewText: '',
    previewId: '',
    select: false,
    picked: {},
    visibleIds: []
  };

  var EXTS = {
    pdf: ['pdf'], word: ['doc', 'docx'], excel: ['xls', 'xlsx', 'csv'],
    ppt: ['ppt', 'pptx'], zip: ['zip', 'rar', '7z'], image: ['jpg', 'jpeg', 'png', 'gif', 'webp']
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- 卡片 / 列表视图偏好（记住上次选择） ----------
  var VIEW_MODE_KEY = 'sloffde_view_mode';

  function readViewMode() {
    try {
      var v = localStorage.getItem(VIEW_MODE_KEY);
      return v === 'list' ? 'list' : 'grid';
    } catch (e) { return 'grid'; }
  }

  function saveViewMode(mode) {
    try { localStorage.setItem(VIEW_MODE_KEY, mode === 'list' ? 'list' : 'grid'); } catch (e) {}
  }

  function getExt(name) {
    var parts = String(name || '').split('.');
    return parts.length > 1 ? parts.pop().toLowerCase() : '';
  }

  function kindOf(name) {
    var e = getExt(name);
    for (var k in EXTS) if (EXTS[k].indexOf(e) >= 0) return k;
    return 'other';
  }

  function badgeHtml(name) {
    var kind = kindOf(name);
    var label = { pdf: 'PDF', word: 'WORD', excel: 'EXCEL', ppt: 'PPT', zip: 'ZIP', image: 'IMG', other: (getExt(name) || 'FILE').toUpperCase() }[kind];
    return '<div class="file-badge badge-' + kind + '">' + esc(label.slice(0, 6)) + '</div>';
  }

  function formatSize(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function formatDate(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value).slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function formatDateTime(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value).slice(0, 16).replace('T', ' ');
    function p(n) { return String(n).padStart(2, '0'); }
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // 访客标识：同一浏览器保持稳定，用于统计独立访客（UV）
  function visitorId() {
    var key = 'sloffde_visitor_id', v = '';
    try { v = localStorage.getItem(key) || ''; } catch (e) {}
    if (!v) {
      v = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem(key, v); } catch (e) {}
    }
    return v;
  }

  function currentUserId() {
    return state.session && state.session.user ? String(state.session.user.id) : '';
  }

  // 管理员可管理全部资料；历史资料的本人所有者仍可编辑/删除（只读历史数据不受影响）
  // 注意：新上传已被 RLS 与表单双重限制为管理员专属
  function canManage(r) {
    if (!r) return false;
    if (state.isAdmin) return true;
    var uid = currentUserId();
    return !!uid && String(r.owner_id) === uid;
  }

  function shortUA(ua) {
    var s = String(ua || '');
    if (!s) return '未知设备';
    var os = /iPhone|iPad|iPod/i.test(s) ? 'iOS' : /Android/i.test(s) ? 'Android' :
      /Windows/i.test(s) ? 'Windows' : /Mac OS X/i.test(s) ? 'macOS' : /Linux/i.test(s) ? 'Linux' : '其他';
    var br = /MicroMessenger/i.test(s) ? '微信' : /Edg\//i.test(s) ? 'Edge' : /Chrome\//i.test(s) ? 'Chrome' :
      /Safari\//i.test(s) ? 'Safari' : /Firefox\//i.test(s) ? 'Firefox' : '其他';
    return os + ' · ' + br;
  }

  function guessMime(name) {
    var e = getExt(name);
    return ({
      pdf: 'application/pdf', doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv', ppt: 'application/vnd.ms-powerpoint',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      zip: 'application/zip', txt: 'text/plain', md: 'text/markdown'
    })[e] || 'application/octet-stream';
  }

  function toast(message, type) {
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(function () { el.remove(); }, 4000);
  }

  function showModal(html, wide, extraClass) {
    modalRoot.innerHTML = '<div class="modal-backdrop" data-action="backdrop"><div class="modal' +
      (wide ? ' modal-wide' : '') + (extraClass ? ' ' + extraClass : '') + '">' + html + '</div></div>';
  }

  function closeModal() {
    state.objectUrls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    state.objectUrls = [];
    state.quiz = null;
    modalRoot.innerHTML = '';
  }

  state.objectUrls = [];

  function modalHead(title) {
    return '<div class="modal-head"><h2>' + esc(title) + '</h2><button class="modal-close" data-action="close-modal" aria-label="关闭">×</button></div>';
  }

  function errMessage(error, fallback) {
    return (error && (error.message || error.detail)) || fallback || '操作失败，请重试';
  }

  // ---------- 数据加载 ----------

  async function loadSubjects() {
    var r = await cloud.database.from('subjects').select('id, grade, name, sort_order').order('grade', { ascending: true }).order('sort_order', { ascending: true });
    if (r.error) { toast('科目加载失败：' + errMessage(r.error), 'err'); state.subjects = []; }
    else state.subjects = r.data || [];
  }

  async function loadResources() {
    var r = await cloud.database.from('resources').select('*').order('created_at', { ascending: false });
    if (r.error) { toast('资料加载失败：' + errMessage(r.error), 'err'); state.resources = []; }
    else state.resources = r.data || [];
  }

  async function loadFolders() {
    var r = await cloud.database.from('folders').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true });
    if (r.error) { toast('文件夹加载失败：' + errMessage(r.error), 'err'); state.folders = []; }
    else state.folders = r.data || [];
  }

  async function loadAnnouncements() {
    var r = await cloud.database.from('announcements').select('*').order('created_at', { ascending: false });
    if (r.error) state.announcements = [];
    else state.announcements = r.data || [];
  }

  async function loadLinks() {
    var r = await cloud.database.from('friend_links').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true });
    // 表还没建 / 网络异常时当作空列表，不影响其它内容
    if (r.error) state.links = [];
    else state.links = r.data || [];
  }

  async function loadFeedbacks() {
    // 反馈表仅管理员可读（RLS），非管理员直接置空
    if (!state.isAdmin) { state.feedbacks = []; return; }
    var r = await cloud.database.from('feedbacks').select('*').order('created_at', { ascending: false });
    state.feedbacks = r.error ? [] : (r.data || []);
  }

  async function resolveAdmin() {
    state.isAdmin = false;
    if (!state.session) return;
    var r = await cloud.database.from('admins').select('user_id');
    if (r.error) { toast('权限检查失败：' + errMessage(r.error), 'err'); return; }
    var rows = r.data || [];
    if (rows.length === 0) {
      // user_id 由数据库 DEFAULT auth.uid() 写入，策略要求表为空才允许插入；
      // 插入后回读确认，不在本地伪造管理员身份
      var ins = await cloud.database.from('admins').insert({ email: state.session.user.email || null }).select();
      if (!ins.error && ins.data && ins.data.length) rows = ins.data;
      else toast('管理员初始化失败：' + errMessage(ins.error, '未写入管理员记录'), 'err');
    }
    state.isAdmin = rows.some(function (x) { return x.user_id === state.session.user.id; });
  }

  async function reloadAll() {
    await loadSubjects();
    await loadResources();
    await loadFolders();
    await loadAnnouncements();
    await loadLinks();
    await resolveAdmin();
    await loadFeedbacks();
    await loadAdminInsights();
    render();
  }

  // 管理员专用数据：访问统计、最近访问、用户列表、管理员名单
  async function loadAdminInsights() {
    if (!state.isAdmin) {
      state.visits = []; state.visitStats = null; state.adminUsers = []; state.admins = [];
      return;
    }
    var st = await cloud.database.rpc('visit_stats');
    var stats = st.error ? null : st.data;
    if (Array.isArray(stats)) stats = stats[0] || null;
    state.visitStats = stats || null;

    var rv = await cloud.database.rpc('recent_visits', { max_rows: 200 });
    state.visits = (!rv.error && Array.isArray(rv.data)) ? rv.data : [];

    var ad = await cloud.database.from('admins').select('*');
    state.admins = ad.error ? [] : (ad.data || []);

    var pf = await cloud.database.from('profiles').select('*').order('last_seen_at', { ascending: false });
    state.adminUsers = pf.error ? [] : (pf.data || []);
  }

  // 记录一次访问；登录用户顺便更新自己的资料行（首次自动建档）
  async function trackPresence() {
    var u = state.session && state.session.user;
    try {
      await cloud.database.from('site_visits').insert({
        visitor_id: visitorId(),
        user_id: u ? String(u.id) : null,
        email: u ? (u.email || null) : null,
        path: (location.hash || '').replace(/^#/, '') || 'home',
        referrer: String(document.referrer || '').slice(0, 300),
        user_agent: String(navigator.userAgent || '').slice(0, 300)
      });
    } catch (e) {}
    if (!u) return;
    var nowIso = new Date().toISOString();
    try {
      var up = await cloud.database.from('profiles')
        .update({ email: u.email || null, display_name: u.name || null, last_seen_at: nowIso })
        .eq('user_id', String(u.id)).select();
      if (!up.error && up.data && up.data.length) return;
      await cloud.database.from('profiles').insert({
        user_id: String(u.id), email: u.email || null, display_name: u.name || null
      });
    } catch (e) {}
  }

  // ---------- 登录 / 注册（账号密码体系） ----------
  var authTab = 'login'; // login | register | otp

  function authError(msg) { var el = document.getElementById('auth-error'); if (el) el.textContent = msg || ''; }

  function openLogin() {
    authTab = 'login';
    renderLoginModal();
  }

  function renderLoginModal() {
    var tabs = '<div class="auth-tabs">' +
      '<button type="button" class="auth-tab' + (authTab === 'login' ? ' active' : '') + '" data-action="auth-tab" data-tab="login">密码登录</button>' +
      '<button type="button" class="auth-tab' + (authTab === 'register' ? ' active' : '') + '" data-action="auth-tab" data-tab="register">注册账号</button>' +
      '<button type="button" class="auth-tab' + (authTab === 'otp' ? ' active' : '') + '" data-action="auth-tab" data-tab="otp">验证码登录</button>' +
      '</div>';
    var body = '';
    if (authTab === 'login') {
      body = '<p class="small muted" style="margin-top:0">用注册的邮箱和密码登录。忘记密码可用「验证码登录」进入。</p>' +
        '<div class="form-field"><label for="pw-email">邮箱地址</label><input id="pw-email" type="email" placeholder="例如：name@example.com" autocomplete="username" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="pw-pass">密码</label><input id="pw-pass" type="password" placeholder="请输入密码" autocomplete="current-password" /></div>';
    } else if (authTab === 'register') {
      body = '<p class="small muted" style="margin-top:0">注册后即可用邮箱+密码登录。需邮箱验证码验证；第一个注册的人自动成为管理员。</p>' +
        '<div class="form-field"><label for="reg-email">邮箱地址</label><input id="reg-email" type="email" placeholder="例如：name@example.com" autocomplete="username" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="reg-pass">设置密码（至少 6 位）</label><input id="reg-pass" type="password" placeholder="至少 6 位" autocomplete="new-password" /></div>' +
        '<div class="form-field" style="margin-top:10px"><label for="reg-pass2">确认密码</label><input id="reg-pass2" type="password" placeholder="再次输入密码" autocomplete="new-password" /></div>' +
        '<div style="margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn" data-action="send-otp" id="send-otp-btn">获取验证码</button>' +
          '<input id="otp-code" inputmode="numeric" placeholder="邮件中的验证码" autocomplete="one-time-code" style="max-width:200px" />' +
        '</div>';
    } else {
      body = '<p class="small muted" style="margin-top:0">免密码登录，适合老账号或忘记密码时使用。输入邮箱获取验证码即可。</p>' +
        '<div class="form-field"><label for="otp-email">邮箱地址</label><input id="otp-email" type="email" placeholder="例如：name@example.com" autocomplete="email" /></div>' +
        '<div style="margin:12px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn" data-action="send-otp" id="send-otp-btn">获取验证码</button>' +
          '<input id="otp-code" inputmode="numeric" placeholder="邮件中的验证码" autocomplete="one-time-code" style="max-width:200px" />' +
        '</div>';
    }
    var footLabel = authTab === 'login' ? '登录' : authTab === 'register' ? '注册并登录' : '登录';
    showModal(
      modalHead('账号登录') + '<div class="modal-body">' + tabs + body +
      '<div class="error-text" id="auth-error"></div>' +
      '<div class="small muted" id="otp-hint"></div></div>' +
      '<div class="modal-foot"><button class="btn btn-primary" data-action="do-auth">' + footLabel + '</button></div>'
    );
  }

  function switchAuthTab(tab) {
    authTab = tab;
    renderLoginModal();
  }

  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim()); }

  async function sendOtp() {
    var emailField = authTab === 'register' ? 'reg-email' : 'otp-email';
    var email = ((document.getElementById(emailField) || {}).value || '').trim();
    authError('');
    if (!validEmail(email)) { authError('请先填写正确的邮箱地址'); return; }
    if (authTab === 'register') {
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

  async function doAuth() {
    authError('');
    if (authTab === 'login') {
      var email = ((document.getElementById('pw-email') || {}).value || '').trim();
      var pass = ((document.getElementById('pw-pass') || {}).value || '');
      if (!validEmail(email)) { authError('请填写正确的邮箱地址'); return; }
      if (!pass) { authError('请填写密码'); return; }
      var r = await cloud.auth.signInWithPassword({ email: email, password: pass });
      if (r.error || !r.data) { authError(errMessage(r.error, '邮箱或密码不正确')); return; }
      state.session = r.data;
      closeModal();
      await trackPresence();
      await reloadAll();
      toast('登录成功', 'ok');
      return;
    }
    // 注册 / 验证码登录：都需要验证码
    var code = ((document.getElementById('otp-code') || {}).value || '').trim();
    if (!state.pendingOtp) { authError('请先点击“获取验证码”'); return; }
    if (!code) { authError('请填写验证码'); return; }
    var payload = {
      email: state.pendingOtp.email,
      verificationId: state.pendingOtp.verificationId,
      isExistingUser: state.pendingOtp.isExistingUser,
      token: code
    };
    if (authTab === 'register') {
      var pw = ((document.getElementById('reg-pass') || {}).value || '');
      if (pw.length < 6) { authError('密码至少需要 6 位'); return; }
      payload.password = pw; // 新用户 verifyOtp 会用该密码调用 signUp 保存
    }
    var res = await cloud.auth.verifyOtp(payload);
    if (res.error || !res.data) { authError(errMessage(res.error, '验证码错误或已过期')); return; }
    state.session = res.data;
    state.pendingOtp = null;
    closeModal();
    await trackPresence();
    await reloadAll();
    toast(authTab === 'register' ? '注册成功，已自动登录' : '登录成功', 'ok');
  }

  async function signOut() {
    try { await cloud.auth.signOut(); } catch (e) {}
    state.session = null;
    state.isAdmin = false;
    state.folderId = null;
    state.linksOpen = false;
    if (state.view === 'admin') state.view = 'home';
    await loadResources();
    await loadFolders();
    await loadAnnouncements();
    await loadLinks();
    await loadAdminInsights();
    render();
    toast('已退出登录');
  }

  // ---------- 页面渲染 ----------

  function renderUserArea() {
    var u = state.session && state.session.user;
    if (!u) return '<button class="btn btn-primary btn-sm" data-action="login">登录 / 注册</button>';
    var label = u.name || u.email || u.phone || '已登录用户';
    return '<span class="user-chip' + (state.isAdmin ? ' badge-admin' : '') + '">' + esc(state.isAdmin ? '管理员 · ' + label : label) + '</span>' +
      '<button class="btn btn-sm" data-action="signout">退出</button>';
  }

  // ---------- 友情链接（顶栏面板 + 管理员维护） ----------

  function linkList() {
    return state.links.slice().sort(function (a, b) {
      var d = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
      if (d) return d;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
  }

  function findLink(id) {
    return state.links.find(function (l) { return String(l.id) === String(id); });
  }

  // 只允许 http/https，顺手补全协议，挡掉 javascript: 之类的伪协议
  function normalizeLinkUrl(raw) {
    var v = String(raw || '').replace(/\s+/g, '');
    if (!v) return '';
    if (/^\/\//.test(v)) v = 'https:' + v;
    if (!/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(v)) v = 'https://' + v;
    if (!/^https?:\/\/[^/?#]+/i.test(v)) return '';
    return v;
  }

  function linkHost(url) {
    var m = String(url || '').match(/^https?:\/\/([^/?#]+)/i);
    return m ? m[1].replace(/^www\./i, '') : '';
  }

  function linkInitial(name) {
    var s = String(name || '').trim();
    if (!s) return '🔗';
    var c = s.charAt(0);
    return /[a-zA-Z0-9]/.test(c) ? c.toUpperCase() : c;
  }

  function linkHue(name) {
    var s = String(name || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }

  function linkAvaHtml(name, small) {
    var h = linkHue(name);
    return '<span class="link-ava' + (small ? ' sm' : '') + '" style="background:hsl(' + h + ',72%,94%);color:hsl(' + h + ',45%,30%)">' +
      esc(linkInitial(name)) + '</span>';
  }

  function nextLinkOrder() {
    var max = 0;
    state.links.forEach(function (l) { var n = Number(l.sort_order) || 0; if (n > max) max = n; });
    return max + 10;
  }

  function linkCardHtml(l) {
    var url = normalizeLinkUrl(l.url);
    var host = linkHost(l.url);
    var note = String(l.note || '').trim();
    return '<div class="link-card">' +
      '<a class="link-main" href="' + esc(url || '#') + '" target="_blank" rel="noopener noreferrer" title="' + esc(l.name + (host ? ' · ' + host : '')) + '">' +
        linkAvaHtml(l.name) +
        '<span class="link-body"><b>' + esc(l.name) + '</b>' +
          '<span class="link-host">' + esc(host || l.url || '') + '</span>' +
          (note ? '<span class="link-note">' + esc(note) + '</span>' : '') +
        '</span>' +
        '<span class="link-go" aria-hidden="true">↗</span>' +
      '</a>' +
      (state.isAdmin ? '<div class="link-tools">' +
        '<button type="button" data-action="link-edit" data-id="' + esc(l.id) + '" title="编辑" aria-label="编辑友链">✎</button>' +
        '<button type="button" data-action="link-delete" data-id="' + esc(l.id) + '" title="删除" aria-label="删除友链">×</button>' +
      '</div>' : '') +
    '</div>';
  }

  function linksPanelHtml() {
    var list = linkList();
    var body = list.length
      ? '<div class="links-grid">' + list.map(linkCardHtml).join('') + '</div>'
      : '<div class="links-empty">' + (state.isAdmin
          ? '还没有友情链接。在下面填名字和网址就能加，网址里的 https:// 可以省略。'
          : '还没有添加友情链接。') + '</div>';
    var add = state.isAdmin
      ? '<form class="link-add" data-form="link-add" autocomplete="off">' +
          '<input name="name" type="text" maxlength="24" placeholder="网站名称，例如：学校图书馆（可留空）" />' +
          '<input name="url" type="text" maxlength="300" placeholder="网址，例如 lib.pumc.edu.cn（可省略 https://）" required />' +
          '<input name="note" type="text" maxlength="40" placeholder="一句话说明（可选）" />' +
          '<button class="btn btn-primary btn-sm" type="submit">＋ 添加</button>' +
          '<div class="link-add-err" id="link-add-err"></div>' +
        '</form>'
      : '';
    return '<div class="links-panel" id="links-panel" role="dialog" aria-label="友情链接">' +
      '<div class="links-panel-inner">' +
        '<div class="links-head">' +
          '<div class="links-title">友情链接' + (list.length ? '<span class="links-count">' + list.length + '</span>' : '') + '</div>' +
          '<div class="links-head-sub">点击任意一项，在新标签页打开。' +
            (state.isAdmin ? '管理员可直接在下方添加，或到「管理后台 → 友情链接」批量整理。' : '') + '</div>' +
          '<button type="button" class="links-close" data-action="toggle-links">收起 ✕</button>' +
        '</div>' + body + add +
      '</div></div>';
  }

  function renderLinksPanel() {
    var root = document.getElementById('links-panel-root');
    var navBtn = document.getElementById('nav-links');
    var hasAny = state.isAdmin || state.links.length > 0;
    if (navBtn) {
      navBtn.style.display = hasAny ? '' : 'none';
      navBtn.classList.toggle('open', !!state.linksOpen);
      navBtn.setAttribute('aria-expanded', state.linksOpen ? 'true' : 'false');
    }
    if (!root) return;
    if (!state.linksOpen) { root.innerHTML = ''; return; }
    root.innerHTML = linksPanelHtml();
  }

  function closeLinks() {
    if (!state.linksOpen) return;
    state.linksOpen = false;
    renderLinksPanel();
  }

  // 旧的三个独立页（贡献指南 / 免责声明 / 操作手册）已合并进「帮助中心」，
  // 老链接和首页的「免责声明 →」仍然可用，自动落到对应 tab。
  function normalizeView() {
    if (state.view === 'guide' || state.view === 'disclaimer' || state.view === 'manual') {
      state.helpTab = state.view;
      state.view = 'help';
    }
  }

  function render() {
    normalizeView();
    if (state.view === 'admin' && !state.isAdmin) state.view = 'home';
    document.getElementById('user-area').innerHTML = renderUserArea();
    renderLinksPanel();
    var searching = !!state.keyword.trim();
    document.querySelectorAll('.nav-link').forEach(function (el) {
      el.classList.toggle('active', !searching && el.dataset.view === state.view);
    });
    var moreBtn = document.getElementById('nav-more');
    if (moreBtn) moreBtn.classList.toggle('active', !searching && state.view === 'help');
    var wbEl = document.getElementById('nav-wrongbook');
    if (wbEl) {
      var wn = 0;
      try { wn = window.WrongBook ? WrongBook.stats(WrongBook.uidOf(state.session)).active : 0; } catch (e) { wn = 0; }
      wbEl.innerHTML = '错题本' + (wn ? '<span class="pop-num">' + wn + '</span>' : '');
    }
    document.querySelectorAll('.admin-only').forEach(function (el) {
      el.style.display = state.isAdmin ? '' : 'none';
    });
    var html = '';
    if (state.keyword.trim()) html = renderSearch();
    else if (state.view === 'home') html = renderHome();
    else if (state.view === 'papers') html = renderCollection('历年题', '历年题', '按年级与科目查找试卷，支持交互式刷题。');
    else if (state.view === 'notes') html = renderCollection('学习笔记', '学习笔记', '按年级与科目浏览笔记，支持 Markdown 全文呈现。');
    else if (state.view === 'library') html = renderCollection(null, '资料库', '查看平台收录的全部学习资料。');
    else if (state.view === 'help') html = renderHelp();
    else if (state.view === 'admin') html = renderAdmin();
    appRoot.innerHTML = html;
  }

  function renderHome() {
    var nPapers = state.resources.filter(function (r) { return r.doc_type === '历年题'; }).length;
    var nNotes = state.resources.filter(function (r) { return r.doc_type === '学习笔记'; }).length;
    var nSub = state.subjects.length;
    return '<div class="home-stage">' +
      '<section class="hero">' +
      '<div class="hero-left">' +
        '<div class="hero-logo">SLO<span>FFDE</span></div>' +
        '<div class="hero-sub">本科医学生学习资料共享平台</div>' +
        '<div class="hero-org">医学院学生会学术实践部</div>' +
        '<div class="hero-stats">' +
          '<span><b>' + state.resources.length + '</b>份资料</span>' +
          '<span><b>' + nSub + '</b>门科目</span>' +
          '<span><b>' + state.folders.length + '</b>个归档文件夹</span>' +
        '</div>' +
      '</div>' +
      '<div class="hero-cards">' +
        '<button class="hero-card" data-action="go" data-view="papers"><div class="t">历年题</div><div class="d">交互式选择题 / 问答卡刷题</div><span class="go">' + (nPapers ? nPapers + ' 份 · ' : '') + '开始刷题 →</span></button>' +
        '<button class="hero-card" data-action="go" data-view="notes"><div class="t">学习笔记</div><div class="d">按年级 / 科目 / 章节浏览</div><span class="go">' + (nNotes ? nNotes + ' 份 · ' : '') + '去翻笔记 →</span></button>' +
      '</div>' +
      '<div class="hero-note">' +
        '<span>⚠️ 资料由本科生整理，仅供学习交流，<b>不作为临床诊疗依据</b>。</span>' +
        '<button data-action="go" data-view="disclaimer">免责声明 →</button>' +
      '</div>' +
      '</section>' +
      '<div class="site-foot">SLOFFDE · 独立项目 · v1.3 · 内容格式兼容 Ginkgo / MkDocs（MIT）</div>' +
      '</div>';
  }

  function filteredResources(docType) {
    var kw = state.keyword.trim().toLowerCase();
    var subjectsForGrade = state.grade === '全部' ? state.subjects : state.subjects.filter(function (s) { return s.grade === state.grade; });
    if (state.subject !== '全部' && !subjectsForGrade.some(function (s) { return s.name === state.subject; })) state.subject = '全部';
    // 进入某个文件夹时，只看该文件夹里的资料；在根目录时只显示未归档的资料
    var inFolder = state.folderId ? String(state.folderId) : '';
    return state.resources.filter(function (r) {
      var rFolder = String(r.folder_id || '');
      if (inFolder) {
        // 文件夹内部不再叠加类型/年级/科目筛选，避免“明明放进去了却看不到”
        if (rFolder !== inFolder) return false;
        if (!kw) return true;
        return [r.title, r.description, r.tags, r.file_name, r.chapter]
          .some(function (v) { return String(v || '').toLowerCase().indexOf(kw) >= 0; });
      }
      if (rFolder) return false;
      if (docType && r.doc_type !== docType) return false;
      if (state.grade !== '全部' && r.grade !== state.grade) return false;
      if (state.subject !== '全部' && r.subject !== state.subject) return false;
      if (!kw) return true;
      return [r.title, r.description, r.tags, r.subject, r.author, r.file_name, r.chapter]
        .some(function (v) { return String(v || '').toLowerCase().indexOf(kw) >= 0; });
    });
  }

  // 卡片右上/行尾的「⋯」菜单：把低频操作收起来，避免一排按钮
  function cardMenuHtml(id, items) {
    if (!items || !items.length) return '';
    return '<div class="card-more">' +
      '<button type="button" class="btn btn-sm btn-icon" data-action="card-menu" data-id="' + esc(id) + '" aria-label="更多操作" aria-expanded="false">⋯</button>' +
      '<div class="card-menu">' +
        items.map(function (it) {
          return '<button type="button" class="' + (it.danger ? 'danger' : '') + '" data-action="' + esc(it.action) + '" data-id="' + esc(id) + '">' + esc(it.label) + '</button>';
        }).join('') +
      '</div></div>';
  }

  function closeCardMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('.card-menu.open'), function (m) {
      m.classList.remove('open');
      var b = m.parentNode.querySelector('[data-action="card-menu"]');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }

  // ---------- 通用下拉浮层（顶栏「更多」、后台表格行操作） ----------
  function closePops() {
    Array.prototype.forEach.call(document.querySelectorAll('.pop-menu.open'), function (m) { m.classList.remove('open'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-action="pop"][aria-expanded="true"]'), function (b) {
      b.setAttribute('aria-expanded', 'false');
      b.classList.remove('open');
    });
  }

  function openPop(btn, menu) {
    menu.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    if (btn.id === 'nav-more') btn.classList.add('open');
    var r = btn.getBoundingClientRect();
    var mw = menu.offsetWidth || 160;
    var mh = menu.offsetHeight || 130;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - mw - 8);
    var top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
  }

  // 浮层是按视口定位的，页面一滚就会跟按钮错开，索性直接收起
  window.addEventListener('scroll', function (e) {
    if (e.target && e.target.closest && e.target.closest('.pop-menu')) return;
    if (document.querySelector('.pop-menu.open')) closePops();
  }, true);

  function resourceCardHtml(r, type) {
    var tags = String(r.tags || '').split(/[,，\s]+/).filter(Boolean).slice(0, 3);
    var meta = [r.grade, r.subject, r.academic_year, r.semester].filter(Boolean).join(' · ');
    var folder = folderById(r.folder_id);
    var who = r.owner_name || '佚名';
    // 已经在文件夹内浏览时不再重复标注归属；检索结果里也省略，避免挤掉文件大小
    if (folder && !state.keyword.trim() && String(state.folderId || '') !== String(r.folder_id)) who = '📁 ' + folder.name + ' · ' + who;
    var shortDate = String(r.created_at || '').slice(5, 10);
    var tail = [formatSize(r.file_size), shortDate].filter(Boolean).join(' · ');
    var mine = canManage(r);
    var menu = mine ? cardMenuHtml(r.id, [
      { action: 'download', label: '下载文件' },
      { action: 'move-resource', label: '移入文件夹' },
      { action: 'edit-resource', label: '编辑资料' },
      { action: 'delete-resource', label: '删除资料', danger: true }
    ]) : '';
    var picking = !!state.select && mine;
    var checked = !!state.picked[String(r.id)];
    var cls = 'card resource-card' + (picking ? ' selectable' : '') + (checked ? ' picked' : '');
    var attrs = ' data-rid="' + esc(r.id) + '"' + (mine && !state.select ? ' draggable="true" data-drag-id="' + esc(r.id) + '"' : '');
    return '<article class="' + cls + '"' + attrs + '>' +
      (picking ? '<label class="pick-box" title="选择这份资料"><input type="checkbox" data-pick="' + esc(r.id) + '"' + (checked ? ' checked' : '') + ' /><span class="pick-mark"></span></label>' : '') +
      '<div class="card-top">' + badgeHtml(r.file_name) +
        '<div style="min-width:0;flex:1">' +
        '<h3 class="resource-title">' + esc(r.title) + '</h3>' +
        '<div class="resource-meta">' + esc(meta || r.doc_type || '未分类') + '</div>' +
        '<div class="resource-sub">' +
          '<span>' + esc(who) + (r.status === 'draft' ? ' · 草稿' : '') + '</span>' +
          '<em>' + esc(tail) + '</em>' +
        '</div></div></div>' +
      (r.description ? '<p class="resource-desc">' + esc(r.description) + '</p>' : '') +
      (tags.length ? '<div class="tag-row">' + tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="card-actions">' +
        '<button class="btn btn-primary btn-sm" data-action="preview" data-id="' + esc(r.id) + '">在线预览</button>' +
        (type === '历年题' ? '<a class="btn btn-amber btn-sm" href="quiz.html?id=' + esc(r.id) + '&sharecode=IRVZDGUFPK" target="_blank" rel="noopener">答题 →</a>' : '') +
        (mine ? '' : '<button class="btn btn-sm" data-action="download" data-id="' + esc(r.id) + '">下载</button>') +
        menu +
      '</div>' +
      '</article>';
  }

  // ---------- 列表视图（一行一份资料，信息更密） ----------
  function resourceRowHtml(r, type) {
    var tags = String(r.tags || '').split(/[,，\s]+/).filter(Boolean).slice(0, 2);
    var meta = [r.grade, r.subject, r.academic_year, r.semester].filter(Boolean).join(' · ');
    var folder = folderById(r.folder_id);
    var who = r.owner_name || '佚名';
    if (folder && !state.keyword.trim() && String(state.folderId || '') !== String(r.folder_id)) who = '📁 ' + folder.name + ' · ' + who;
    var mine = canManage(r);
    var menu = mine ? cardMenuHtml(r.id, [
      { action: 'download', label: '下载文件' },
      { action: 'move-resource', label: '移入文件夹' },
      { action: 'edit-resource', label: '编辑资料' },
      { action: 'delete-resource', label: '删除资料', danger: true }
    ]) : '';
    var picking = !!state.select && mine;
    var checked = !!state.picked[String(r.id)];
    var cls = 'card res-row' + (picking ? ' selectable' : '') + (checked ? ' picked' : '');
    var attrs = ' data-rid="' + esc(r.id) + '"' + (mine && !state.select ? ' draggable="true" data-drag-id="' + esc(r.id) + '"' : '');
    var metaLine = [meta || r.doc_type || '未分类', who].filter(Boolean).join(' · ');
    return '<article class="' + cls + '"' + attrs + '>' +
      (picking ? '<label class="pick-box" title="选择这份资料"><input type="checkbox" data-pick="' + esc(r.id) + '"' + (checked ? ' checked' : '') + ' /><span class="pick-mark"></span></label>' : '') +
      badgeHtml(r.file_name) +
      '<div class="rr-main">' +
        '<div class="rr-title">' + esc(r.title) + (r.status === 'draft' ? ' <span class="muted">· 草稿</span>' : '') + '</div>' +
        '<div class="rr-meta">' + esc(metaLine) +
          tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
      '</div>' +
      '<div class="rr-side"><span>' + esc(formatSize(r.file_size)) + '</span><span>' + esc(formatDate(r.created_at)) + '</span></div>' +
      '<div class="rr-act">' +
        '<button class="btn btn-primary btn-sm" data-action="preview" data-id="' + esc(r.id) + '">预览</button>' +
        (type === '历年题' ? '<a class="btn btn-amber btn-sm" href="quiz.html?id=' + esc(r.id) + '&sharecode=IRVZDGUFPK" target="_blank" rel="noopener">答题 →</a>' : '') +
        (mine ? '' : '<button class="btn btn-sm" data-action="download" data-id="' + esc(r.id) + '">下载</button>') +
        menu +
      '</div>' +
      '</article>';
  }

  function resWrapHtml(items, type) {
    if (!items.length) return '';
    if (state.viewMode === 'list') {
      return '<div class="res-list">' + items.map(function (r) { return resourceRowHtml(r, type); }).join('') + '</div>';
    }
    return '<div class="grid">' + items.map(function (r) { return resourceCardHtml(r, type); }).join('') + '</div>';
  }

  function viewSwitchHtml() {
    var m = state.viewMode;
    function btn(mode, icon, label) {
      var on = m === mode;
      return '<button type="button" data-action="view-mode" data-mode="' + mode + '" class="' + (on ? 'active' : '') +
        '" title="' + label + '" aria-label="' + label + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + icon + '</button>';
    }
    return '<div class="view-switch" role="group" aria-label="切换显示方式">' +
      btn('grid', '▦', '卡片视图') + btn('list', '≡', '列表视图') + '</div>';
  }

  // ---------- 全站检索（不分年级，结果按 年级 · 科目 分组） ----------
  function searchResults() {
    var kw = state.keyword.trim().toLowerCase();
    if (!kw) return [];
    return state.resources.filter(function (r) {
      return [r.title, r.description, r.tags, r.subject, r.author, r.file_name, r.chapter,
        r.academic_year, r.grade, r.doc_type, r.semester, r.owner_name]
        .some(function (v) { return String(v || '').toLowerCase().indexOf(kw) >= 0; });
    });
  }

  function renderSearch() {
    var kw = state.keyword.trim();
    var list = searchResults();
    var groups = {}, grades = {}, subjects = {};
    list.forEach(function (r) {
      var g = r.grade || '通用';
      var sub = r.subject || '未分科目';
      var k = g + '\u0000' + sub;
      (groups[k] = groups[k] || []).push(r);
      grades[g] = 1; subjects[sub] = 1;
    });
    var keys = Object.keys(groups).sort(function (a, b) {
      var A = a.split('\u0000'), B = b.split('\u0000');
      var ia = GRADES.indexOf(A[0]), ib = GRADES.indexOf(B[0]);
      if (ia < 0) ia = 99;
      if (ib < 0) ib = 99;
      if (ia !== ib) return ia - ib;
      return A[1].localeCompare(B[1], 'zh-Hans-CN');
    });
    var body = keys.map(function (k) {
      var p = k.split('\u0000');
      var items = groups[k];
      return '<div class="search-group">' +
        '<div class="search-group-head">' +
          '<span class="sg-grade">' + esc(p[0]) + '</span>' +
          '<span class="sg-subject">' + esc(p[1]) + '</span>' +
          '<span class="sg-count">' + items.length + ' 份</span>' +
        '</div>' +
        resWrapHtml(items, items[0] ? items[0].doc_type : '') +
      '</div>';
    }).join('');
    return '<div class="page-head"><div><h1>检索「' + esc(kw) + '」</h1><p>' +
      (list.length
        ? '全站检索到 <b>' + list.length + '</b> 份资料，分布在 ' + Object.keys(grades).length + ' 个年级 / ' + Object.keys(subjects).length + ' 个科目。'
        : '全站没有匹配的资料。') +
      '</p></div><div class="head-actions">' + (list.length ? viewSwitchHtml() : '') +
        '<button class="btn" data-action="clear-search">清除检索</button></div></div>' +
      (list.length ? body :
        '<div class="card empty"><div class="big">🔍</div><h3>没有找到「' + esc(kw) + '」</h3>' +
        '<p>试试更短的关键词，或检索科目名（如「系统解剖学」）、章节（如「运动系统」）、上传者昵称。</p></div>');
  }

  // ---------- 文件夹 ----------

  function folderById(id) {
    if (id === null || id === undefined || id === '') return null;
    return state.folders.find(function (f) { return String(f.id) === String(id); }) || null;
  }

  function currentFolder() { return folderById(state.folderId); }

  function folderChildren(parentId) {
    var p = parentId === null || parentId === undefined ? '' : String(parentId);
    return state.folders.filter(function (f) { return String(f.parent_id || '') === p; });
  }

  // 同层文件夹的展示顺序（sort_order 小的在前，相同则按创建时间）
  function sortedChildren(parentId) {
    return folderChildren(parentId).slice().sort(function (a, b) {
      return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) ||
        String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
  }

  // 从根到当前文件夹的链路，用于面包屑
  function folderPath(id) {
    var arr = [], f = folderById(id), guard = 0;
    while (f && guard++ < 30) { arr.unshift(f); f = f.parent_id ? folderById(f.parent_id) : null; }
    return arr;
  }

  function descendantFolderIds(id) {
    var out = [], stack = [String(id)], guard = 0;
    while (stack.length && guard++ < 500) {
      var cur = stack.pop();
      folderChildren(cur).forEach(function (f) { out.push(String(f.id)); stack.push(String(f.id)); });
    }
    return out;
  }

  function folderResourceCount(id) {
    var k = String(id);
    return state.resources.filter(function (r) { return String(r.folder_id || '') === k; }).length;
  }

  function canManageFolder(f) {
    if (!f) return false;
    if (state.isAdmin) return true;
    var uid = currentUserId();
    return !!uid && String(f.owner_id) === uid;
  }

  // 当前浏览位置应显示的子文件夹
  function visibleFolders(docType) {
    var parent = state.folderId ? String(state.folderId) : '';
    return sortedChildren(parent).filter(function (f) {
      if (parent) return true; // 子文件夹继承上级作用域，不再按条件过滤
      // 「不限类型」文件夹在任何栏目都显示；资料库显示全部类型的文件夹
      if (docType && f.doc_type && f.doc_type !== docType) return false;
      if (state.grade !== '全部' && f.grade && f.grade !== state.grade) return false;
      if (state.subject !== '全部' && f.subject && f.subject !== state.subject) return false;
      return true;
    });
  }

  // 树形下拉选项（indent 用全角空格，保证 option 内能显示层级）
  function folderOptionRows(match) {
    var rows = [];
    (function walk(parentId, depth) {
      folderChildren(parentId).forEach(function (f) {
        if (match && !match(f)) return;
        rows.push({ folder: f, depth: depth });
        walk(String(f.id), depth + 1);
      });
    })('', 0);
    return rows;
  }

  function folderSelectHtml(selectedId, match, rootLabel) {
    var rows = folderOptionRows(match);
    var sel = String(selectedId || '');
    return '<option value=""' + (sel ? '' : ' selected') + '>' + esc(rootLabel || '根目录（不放入文件夹）') + '</option>' +
      rows.map(function (row) {
        var f = row.folder;
        var pad = new Array(row.depth + 1).join('　');
        var extra = [f.grade, f.subject].filter(Boolean).join(' · ');
        return '<option value="' + esc(f.id) + '"' + (String(f.id) === sel ? ' selected' : '') + '>' +
          esc(pad + (row.depth ? '└ ' : '') + f.name + (extra ? '（' + extra + '）' : '')) + '</option>';
      }).join('');
  }

  function viewDocType() {
    if (state.view === 'papers') return '历年题';
    if (state.view === 'notes') return '学习笔记';
    return '';
  }

  function folderCardHtml(f) {
    var kids = folderChildren(f.id).length;
    var n = folderResourceCount(f.id);
    var mine = canManageFolder(f);
    var stat = n + ' 份资料' + (kids ? ' · ' + kids + ' 个子文件夹' : '');
    var scope = [f.grade, f.subject].filter(Boolean).join(' · ');
    return '<article class="card folder-card" data-action="open-folder" data-id="' + esc(f.id) + '" data-drop-folder="' + esc(f.id) + '" title="点开进入，也可以把资料卡片拖到这里">' +
      '<div class="folder-ico">📁</div>' +
      '<div class="folder-main">' +
        '<h3 class="folder-title">' + esc(f.name) + '</h3>' +
        '<div class="folder-stat">' + esc(stat) + '</div>' +
        '<div class="folder-scope">' + (scope ? '<span>' + esc(scope) + '</span>' : '') +
          (f.doc_type ? '<span class="tag">' + esc(f.doc_type) + '</span>' : '<span class="tag">不限类型</span>') +
        '</div>' +
      '</div>' +
      (mine ? cardMenuHtml(f.id, [
        { action: 'pin-folder', label: '置顶' },
        { action: 'up-folder', label: '上移' },
        { action: 'down-folder', label: '下移' },
        { action: 'rename-folder', label: '重命名' },
        { action: 'delete-folder', label: '删除文件夹', danger: true }
      ]) : '') +
      '</article>';
  }

  function renderCollection(docType, title, subtitle) {
    var cur = currentFolder();
    if (state.folderId && !cur) state.folderId = null; // 文件夹已被删除
    cur = currentFolder();
    // 文件夹内继承自己的类型/年级/科目，避免和外部筛选打架
    var dt = cur ? (cur.doc_type || null) : docType;
    var folders = visibleFolders(docType);
    var list = filteredResources(docType);

    var gradeChips = ['全部'].concat(GRADES).map(function (g) {
      return '<button class="chip' + (state.grade === g ? ' active' : '') + '" data-action="grade" data-name="' + esc(g) + '">' + esc(g) + '</button>';
    }).join('');
    var pool = state.grade === '全部' ? state.subjects : state.subjects.filter(function (s) { return s.grade === state.grade; });
    var subjectChips = (pool.length ? ['全部'] : []).concat(pool.map(function (s) { return s.name; })).map(function (name) {
      return '<button class="chip' + (state.subject === name ? ' active' : '') + '" data-action="subject" data-name="' + esc(name) + '">' + esc(name) + '</button>';
    }).join('') || '<span class="empty-hint">这个年级还没有科目</span>';

    var crumb = '';
    if (cur) {
      var path = folderPath(cur.id);
      crumb = '<nav class="crumb" aria-label="文件夹路径"><button data-action="folder-root" data-drop-root="1" title="把它拖到这里可以移出文件夹">' +
        esc(title) + '</button>' +
        path.map(function (f, i) {
          var last = i === path.length - 1;
          return '<span class="crumb-sep">/</span>' +
            (last ? '<b>' + esc(f.name) + '</b>' :
              '<button data-action="open-folder" data-id="' + esc(f.id) + '" data-drop-folder="' + esc(f.id) + '">' + esc(f.name) + '</button>');
        }).join('') + '</nav>';
    }

    var headBtn = '';
    // 资料统一由管理员上传维护；其他用户只保留「反馈建议」入口
    if (state.isAdmin) {
      headBtn = '<button class="btn btn-primary" data-action="new-resource">＋ 上传资料</button>' +
        '<button class="btn" data-action="new-folder">' + (cur ? '新建子文件夹' : '新建文件夹') + '</button>' +
        (list.length ? '<button class="btn' + (state.select ? ' btn-ghost active' : '') + '" data-action="batch-toggle">' + (state.select ? '退出整理' : '批量整理') + '</button>' : '');
    }
    headBtn += '<button class="btn" data-action="feedback">反馈建议</button>';
    if (list.length) headBtn += viewSwitchHtml();

    var sub = cur
      ? (list.length + ' 份资料' + (folders.length ? ' · ' + folders.length + ' 个子文件夹' : ''))
      : subtitle;

    // 批量整理时可勾选的范围：当前列表里自己能管的资料
    state.visibleIds = list.filter(canManage).map(function (r) { return String(r.id); });
    if (state.select) {
      var keep = {};
      state.visibleIds.forEach(function (id) { if (state.picked[id]) keep[id] = true; });
      state.picked = keep;
    }

    var folderBlock = folders.length ? '<div class="grid folder-grid">' +
      folders.map(folderCardHtml).join('') + '</div>' : '';
    var listBlock = list.length ? resWrapHtml(list, dt) :
      (folders.length ? '' :
        '<div class="card empty"><div class="big">📚</div><h3>' + (cur ? '这个文件夹还是空的' : '没有找到资料') + '</h3>' +
        '<p>' + (cur && state.isAdmin ? '点右上角「＋ 上传资料」把文件放进这个文件夹，或把已有资料「移入文件夹」。' : '试试切换年级/科目，或点右上角「反馈建议」联系管理员补充资料。') + '</p></div>');
    var dragTip = (state.session && folders.length && list.length && !state.select)
      ? '<p class="drag-tip">提示：拖动资料卡片到文件夹即可归档；手机端用卡片「⋯」。</p>' : '';

    return '<div class="page-head"><div><h1>' + esc(cur ? cur.name : title) + '</h1><p>' + esc(sub) + '</p></div>' +
        '<div class="head-actions">' + headBtn + '</div></div>' +
      crumb +
      (cur ? '' : '<div class="filter-bar">' +
        '<div class="filter-row"><span class="filter-label">年级</span><div class="filter-chips">' + gradeChips + '</div></div>' +
        '<div class="filter-row"><span class="filter-label">科目</span><div class="filter-chips">' + subjectChips + '</div></div>' +
      '</div>') +
      folderBlock + dragTip + listBlock +
      (state.select ? batchBarHtml() + '<div class="batch-gap" aria-hidden="true"></div>' : '');
  }

  var HELP_TABS = [['guide', '贡献指南'], ['disclaimer', '免责声明'], ['manual', '操作手册']];

  function helpGuideBody() {
    return '<div class="card doc-page">' +
      '<h2>三种贡献方式</h2>' +
      '<ol><li><b>提交反馈建议（所有人可用）</b>：顶栏「更多 ▾ → 反馈建议」，或资料页右上角「反馈建议」，告诉我们你想补充哪份资料、发现什么问题。</li>' +
      '<li><b>管理员上传资料</b>：为保证内容质量与脱敏合规，资料统一由管理员上传。管理员进入「历年题 / 学习笔记 / 资料库」，点右上角「＋ 上传资料」填写信息并上传，上传后立即公开。</li>' +
      '<li><b>按规范整理成标准格式</b>：把资料按下面的规范转成 Markdown并提交反馈，管理员代传后其他人可直接在线预览、答题。</li></ol>' +
      '<h2>历年题格式（Ginkgo Markdown）</h2>' +
      '<pre>---\ntitle: 2023-2024学年 系统解剖学期末\nauthor: 脱敏署名\ndescription: 大一 系统解剖学 2023-2024 学年期末\n---\n\n## mcqs\n\n- 下列哪块骨属于脑颅骨？\n  - 上颌骨\n  - [x] 蝶骨\n\n---\n\n## flashcards\n\n- 简述骨的构造。\n  - 骨由骨质、骨膜、骨髓构成。</pre>' +
      '<ul><li><code>## mcqs</code> 选择题，正确选项前加 <code>[x]</code>，自动识别单/多选。</li>' +
      '<li><code>## flashcards</code> 问答卡，一级列表为题干，二级列表为答案。</li>' +
      '<li>题目之间用 <code>---</code> 分隔；排版报错就“大胆加缩进”。</li></ul>' +
      '<h2>学习笔记格式（MkDocs 风格）</h2>' +
      '<p>顶部 front matter 字段：<code>title / grade / subject / chapter / knowledge_points / author / contributor / date / tags / source / license / review_status</code>。</p>' +
      '<ul><li>正文用标准 Markdown，章节图片放同目录 <code>_images/</code>，引用 <code>![说明](./_images/xxx.png)</code>。</li>' +
      '<li>笔记默认授权 <b>CC BY-SA 4.0</b>，转载需注明作者并保持同样授权。</li></ul>' +
      '<div class="note-box"><strong>⚠️ 脱敏要求（必须遵守）</strong>' +
      '试卷上的出题老师姓名、医院名、考生姓名 / 学号 / 班级一律抹除；笔记原作者真实姓名改为脱敏署名，如「2022 级 学长 A」。</div>' +
      '<h2>命名规范</h2>' +
      '<p>历年题：<code>年级/科目/学年-学期-类型.md</code>，例如 <code>大一/系统解剖学/2023-2024-期末.md</code>。</p>' +
      '<p>学习笔记：<code>年级/科目/章节.md</code>，例如 <code>大一/系统解剖学/运动系统-骨学总论.md</code>。</p>' +
      '<p>完整说明见「操作手册」标签页。</p>' +
      '</div>';
  }

  function helpDisclaimerBody() {
    return '<div class="card doc-page">' +
      '<div class="note-box"><strong>⚠️ 免责声明</strong>本站资料由本科生整理，仅供学习交流，不作为临床诊疗依据。内容可能存在错误或过时，请以最新版统编教材与授课为准。使用本站资料产生的任何后果由使用者自负。</div>' +
      '<h2>版权与授权</h2>' +
      '<ul><li>历年题版权归原作者与所在学校，本站仅作学习传承整理。</li>' +
      '<li>学习笔记默认采用 <b>CC BY-SA 4.0</b>（署名-相同方式共享）授权，转载需注明作者并保持同样授权。</li>' +
      '<li>转载任何第三方资料前须获得授权。</li></ul>' +
      '<h2>隐私脱敏要求</h2>' +
      '<ul><li>试卷上的出题老师姓名、医院名、考生姓名 / 学号 / 班级一律抹除。</li>' +
      '<li>笔记原作者真实姓名改为脱敏署名（如「2022 级 学长 A」）。</li></ul>' +
      '<h2>工具致谢</h2>' +
      '<p>本项目内容格式兼容 Ginkgo（MIT License）与 MkDocs Material（MIT License）。SLOFFDE 为独立项目，不复用上述项目的品牌、文案或设计资产。</p>' +
      '</div>';
  }

  function helpManualBody() {
    return '<div class="card doc-page"><h2>从零开始使用 SLOFFDE</h2>' +
      '<p>手册涵盖登录、按年级/科目找资料、在线预览 PDF/Word/Excel、Ginkgo 刷题、上传历年题与笔记、脱敏规范和常见问题排查。</p>' +
      '<p><a class="btn btn-primary" href="manual.html?v=20261204v16" target="_blank" rel="noopener">打开完整手册</a></p>' +
      '<ul><li>第一次使用：先登录，首位注册者自动成为管理员。</li>' +
      '<li>所有人：顶栏「更多 ▾ → 反馈建议」提交建议、bug 与资料纠错，仅管理员可见。</li>' +
      '<li>管理员：上传/编辑/删除资料，在管理后台维护文件夹/科目/公告/友情链接/反馈建议，查看访问统计与用户，授予或取消管理员身份。</li>' +
      '<li>登录用户：提问答题、使用 AI 生成解析。</li>' +
      '<li>未登录访客：浏览、预览、下载、答题与提交反馈。</li>' +
      '<li>资料太多看不过来时，右上角可切换「卡片 / 列表」两种视图，列表一行一份、信息更密。</li></ul>' +
      '</div>';
  }

  // 帮助中心：把原来三个独立页（贡献指南 / 免责声明 / 操作手册）并成一页，用页内标签切换
  function renderHelp() {
    var tab = state.helpTab;
    if (['guide', 'disclaimer', 'manual'].indexOf(tab) < 0) tab = 'guide';
    var tabs = HELP_TABS.map(function (t) {
      var on = tab === t[0];
      return '<button class="tab' + (on ? ' active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') +
        '" data-action="help-tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('');
    var sub = tab === 'disclaimer' ? '使用本站资料前请务必阅读。'
      : tab === 'manual' ? '面向零基础用户的完整使用说明。'
      : '欢迎为 SLOFFDE 补充历年题与学习笔记。';
    var body = tab === 'disclaimer' ? helpDisclaimerBody() : tab === 'manual' ? helpManualBody() : helpGuideBody();
    return '<div class="page-head"><div><h1>帮助中心</h1><p>' + sub + '</p></div></div>' +
      '<div class="tabs help-tabs" role="tablist">' + tabs + '</div>' + body;
  }

  var ADMIN_TABS = [['resources', '资料管理'], ['folders', '文件夹管理'], ['subjects', '科目管理'], ['announcements', '公告管理'], ['links', '友情链接'], ['feedback', '反馈建议'], ['visits', '访问监控'], ['users', '用户管理']];

  function statHtml(num, label, sub) {
    return '<div class="card stat"><div class="num">' + num + '</div><div class="label">' + label + '</div>' +
      (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>';
  }

  function renderAdmin() {
    var counts = { papers: 0, notes: 0, other: 0 };
    state.resources.forEach(function (r) {
      if (r.doc_type === '历年题') counts.papers++;
      else if (r.doc_type === '学习笔记') counts.notes++;
      else counts.other++;
    });
    var tabN = { resources: state.resources.length, folders: state.folders.length, links: state.links.length,
      feedback: state.feedbacks.filter(function (f) { return f.status === '待处理'; }).length };
    var tabs = ADMIN_TABS.map(function (t) {
      var n = tabN[t[0]];
      return '<button class="tab' + (state.adminTab === t[0] ? ' active' : '') + '" data-action="admin-tab" data-tab="' + t[0] + '">' + t[1] +
        (n ? '<span class="tab-n">' + n + '</span>' : '') + '</button>';
    }).join('');
    var vs = state.visitStats || {};
    var body = state.adminTab === 'resources' ? renderAdminResources() :
      state.adminTab === 'folders' ? renderAdminFolders() :
      state.adminTab === 'subjects' ? renderAdminSubjects() :
      state.adminTab === 'announcements' ? renderAdminAnnouncements() :
      state.adminTab === 'links' ? renderAdminLinks() :
      state.adminTab === 'feedback' ? renderAdminFeedback() :
      state.adminTab === 'visits' ? renderAdminVisits() : renderAdminUsers();
    return '<div class="page-head"><div><h1>管理后台</h1><p>维护资料、文件夹、科目、公告与友情链接，查看访问情况和用户权限。</p></div></div>' +
      '<div class="stat-grid">' +
        statHtml(state.resources.length, '资料总数', '历年题 ' + counts.papers + ' · 笔记 ' + counts.notes + ' · 其他 ' + counts.other) +
        statHtml(state.subjects.length, '科目总数', '文件夹 ' + state.folders.length + ' 个') +
        statHtml(state.adminUsers.length || 0, '注册用户', '管理员 ' + state.admins.length + ' 位') +
        statHtml(vs.pvToday || 0, '今日访问', '累计 ' + (vs.pvTotal || 0) + ' 次浏览') +
      '</div><div class="tabs">' + tabs + '</div>' + body;
  }

  // 表格行尾的「⋯」：把低频操作收进浮层，避免一行 5 个按钮
  function popMenuHtml(uid, id, items) {
    return '<button type="button" class="btn btn-sm btn-icon" data-action="pop" data-pop="' + esc(uid) + '" aria-expanded="false" aria-label="更多操作">⋯</button>' +
      '<div class="pop-menu" id="' + esc(uid) + '">' + items.map(function (it) {
        return '<button type="button" class="' + (it.danger ? 'danger' : '') + '" data-action="' + esc(it.action) + '" data-id="' + esc(id) + '">' + esc(it.label) + '</button>';
      }).join('') + '</div>';
  }

  function renderAdminFolders() {
    var rows = folderOptionRows().map(function (row) {
      var f = row.folder;
      var n = folderResourceCount(f.id);
      var kids = folderChildren(f.id).length;
      var scope = [f.grade, f.subject].filter(Boolean).join(' · ');
      return '<tr>' +
        '<td><div class="af-name" style="padding-left:' + (row.depth * 16) + 'px">' +
          (row.depth ? '<span class="af-branch">└</span>' : '') +
          '<strong>' + esc(f.name) + '</strong></div>' +
          '<div class="small muted" style="padding-left:' + (row.depth * 16 + (row.depth ? 12 : 0)) + 'px">' +
            esc(scope || '不限年级 / 科目') + '</div></td>' +
        '<td>' + (f.doc_type ? esc(f.doc_type) : '<span class="muted">不限类型</span>') + '</td>' +
        '<td>' + n + (kids ? '<div class="small muted">' + kids + ' 个子文件夹</div>' : '') + '</td>' +
        '<td>' + esc(f.owner_name || '—') + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn btn-sm btn-icon" data-action="up-folder" data-id="' + esc(f.id) + '" title="上移">↑</button>' +
          '<button class="btn btn-sm btn-icon" data-action="down-folder" data-id="' + esc(f.id) + '" title="下移">↓</button>' +
          popMenuHtml('pm-f-' + f.id, f.id, [
            { action: 'pin-folder', label: '置顶' },
            { action: 'rename-folder', label: '重命名' },
            { action: 'delete-folder', label: '删除文件夹', danger: true }
          ]) +
        '</div></td></tr>';
    }).join('');

    var emptyCount = state.folders.filter(function (f) {
      return folderResourceCount(f.id) === 0 && folderChildren(f.id).length === 0;
    }).length;
    var filedCount = state.resources.filter(function (r) { return !!r.folder_id; }).length;

    return '<div class="card panel" style="margin-bottom:16px">' +
        '<div class="page-head" style="margin-bottom:12px"><div class="small muted">按「资料类型 / 年级 / 科目」归档资料；删除文件夹不会删资料。</div>' +
        '<div class="head-actions"><button class="btn" data-action="clean-empty-folders">清理空文件夹' + (emptyCount ? '（' + emptyCount + '）' : '') + '</button>' +
        '<button class="btn btn-primary" data-action="new-folder">+ 新建文件夹</button></div></div>' +
        '<div class="admin-sum" style="margin-bottom:0">' +
          '<span>共 <b>' + state.folders.length + '</b> 个文件夹</span>' +
          '<span>已归档 <b>' + filedCount + '</b> 份</span>' +
          '<span>根目录 <b>' + (state.resources.length - filedCount) + '</b> 份</span>' +
          '<span>空文件夹 <b>' + emptyCount + '</b> 个</span>' +
        '</div></div>' +
      '<div class="card panel">' +
        (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>名称</th><th>类型</th><th>资料</th><th>创建者</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<div class="empty"><div class="big">📁</div><h3>还没有文件夹</h3><p>点右上角「+ 新建文件夹」按科目或章节整理资料。</p></div>') +
      '</div>';
  }

  async function cleanEmptyFolders() {
    var empties = state.folders.filter(function (f) {
      return folderResourceCount(f.id) === 0 && folderChildren(f.id).length === 0;
    });
    if (!empties.length) { toast('没有空文件夹，很干净', 'ok'); return; }
    var names = empties.slice(0, 10).map(function (f) { return '· ' + f.name; }).join('\n');
    if (!confirm('发现 ' + empties.length + ' 个空文件夹（既没有资料也没有子文件夹），确定全部删除？\n\n' + names + (empties.length > 10 ? '\n…' : ''))) return;
    var ok = 0, fail = 0;
    for (var i = 0; i < empties.length; i++) {
      var r = await cloud.database.from('folders').delete().eq('id', Number(empties[i].id)).select();
      if (r.error || !r.data || !r.data.length) fail++; else ok++;
    }
    if (state.folderId && !folderById(state.folderId)) state.folderId = null;
    await loadFolders();
    render();
    toast('已清理 ' + ok + ' 个空文件夹' + (fail ? '，' + fail + ' 个删除失败（可能不是你的文件夹）' : ''), fail ? 'err' : 'ok');
  }

  function renderAdminLinks() {
    var list = linkList();
    var noted = list.filter(function (l) { return !!String(l.note || '').trim(); }).length;
    var rows = list.map(function (l) {
      return '<tr>' +
        '<td><div class="af-name">' + linkAvaHtml(l.name, true) +
          '<div><strong>' + esc(l.name) + '</strong>' +
          (l.note ? '<div class="small muted">' + esc(l.note) + '</div>' : '') + '</div></div></td>' +
        '<td><a href="' + esc(normalizeLinkUrl(l.url) || '#') + '" target="_blank" rel="noopener noreferrer">' + esc(linkHost(l.url) || l.url) + '</a></td>' +
        '<td class="small muted">' + esc(l.owner_name || '—') + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn btn-sm btn-icon" data-action="link-up" data-id="' + esc(l.id) + '" title="上移">↑</button>' +
          '<button class="btn btn-sm btn-icon" data-action="link-down" data-id="' + esc(l.id) + '" title="下移">↓</button>' +
          popMenuHtml('pm-l-' + l.id, l.id, [
            { action: 'link-top', label: '置顶' },
            { action: 'link-edit', label: '编辑' },
            { action: 'link-delete', label: '删除', danger: true }
          ]) +
        '</div></td></tr>';
    }).join('');
    return '<div class="card panel" style="margin-bottom:16px">' +
        '<div class="page-head" style="margin-bottom:12px">' +
          '<div class="small muted">显示在顶栏「友情链接」面板里，按排序值从小到大排列。点网址可先打开确认能访问。</div>' +
          '<div class="head-actions">' +
            '<button class="btn" data-action="open-links-panel">前台预览</button>' +
            '<button class="btn btn-primary" data-action="link-new">+ 添加友链</button>' +
          '</div>' +
        '</div>' +
        '<div class="admin-sum" style="margin-bottom:0">' +
          '<span>共 <b>' + list.length + '</b> 条友链</span>' +
          '<span>带说明 <b>' + noted + '</b> 条</span>' +
        '</div>' +
      '</div>' +
      '<div class="card panel">' +
        (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>名称</th><th>网址</th><th>添加者</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<div class="empty"><div class="big">🔗</div><h3>还没有友情链接</h3><p>点右上角「+ 添加友链」，填个名字和网址就能加。</p></div>') +
      '</div>';
  }

  var FEEDBACK_CATS = ['建议', '问题反馈', '资料纠错', '其他'];
  var FEEDBACK_STATUS = ['待处理', '已处理', '已忽略'];

  function renderAdminFeedback() {
    var list = state.feedbacks || [];
    var pending = list.filter(function (f) { return f.status === '待处理'; }).length;
    var rows = list.map(function (f) {
      var opt = FEEDBACK_STATUS.map(function (s) {
        return '<option value="' + esc(s) + '"' + (f.status === s ? ' selected' : '') + '>' + esc(s) + '</option>';
      }).join('');
      return '<tr>' +
        '<td><div class="fb-cell"><strong>' + esc(f.title) + '</strong>' +
          '<div class="small muted">' + esc(f.category || '建议') + ' · ' + esc(f.user_name || '访客') +
          ' · ' + esc(formatDateTime(f.created_at)) + '</div></div></td>' +
        '<td><div class="fb-content">' + esc(f.content) + '</div>' +
          (f.contact ? '<div class="small muted">联系方式：' + esc(f.contact) + '</div>' : '') +
          (f.reply ? '<div class="small fb-reply">回复：' + esc(f.reply) + '</div>' : '') + '</td>' +
        '<td><select class="fb-status" data-fb-status="' + esc(f.id) + '" aria-label="处理状态">' + opt + '</select></td>' +
        '<td><div class="row-actions">' +
          '<button class="btn btn-sm" data-action="feedback-reply" data-id="' + esc(f.id) + '">回复</button>' +
          '<button class="btn btn-sm btn-danger" data-action="feedback-delete" data-id="' + esc(f.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('');
    return '<div class="card panel" style="margin-bottom:16px"><div class="admin-sum" style="margin-bottom:0">' +
        '<span>共 <b>' + list.length + '</b> 条反馈</span>' +
        '<span>待处理 <b>' + pending + '</b> 条</span>' +
        '<span class="small muted">反馈内容仅管理员可见，提交者匿名浏览</span>' +
      '</div></div>' +
      '<div class="card panel">' +
        (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>标题 / 来源</th><th>内容</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<div class="empty"><div class="big">💬</div><h3>暂无反馈</h3><p>用户通过「反馈建议」提交的内容会显示在这里。</p></div>') +
      '</div>';
  }

  function renderAdminVisits() {
    var s = state.visitStats;
    if (!s) {
      return '<div class="card panel"><h3>访问数据加载失败</h3><p class="muted">请刷新页面重试；若持续失败，可能是云服务暂时不可用。</p></div>';
    }
    var days = s.days || [];
    var max = 1;
    days.forEach(function (d) { if (d.pv > max) max = d.pv; });
    var bars = days.map(function (d) {
      var h = Math.round(d.pv / max * 90);
      return '<div class="visit-bar"><span class="pv">' + d.pv + '</span>' +
        '<div class="bar" style="height:' + (h < 3 ? 3 : h) + 'px"></div>' +
        '<span class="day">' + esc(String(d.day).slice(-2)) + '日</span></div>';
    }).join('');
    var rows = state.visits.slice(0, 80).map(function (v) {
      return '<tr><td>' + esc(formatDateTime(v.created_at)) + '</td>' +
        '<td>' + (v.email ? esc(v.email) : '<span class="muted">未登录访客</span>') + '</td>' +
        '<td>' + esc(v.path || 'home') + '</td>' +
        '<td class="small muted">' + esc(shortUA(v.user_agent)) + '</td></tr>';
    }).join('');
    return '<div class="stat-grid">' +
        statHtml(s.pvToday || 0, '今日浏览', '独立访客 ' + (s.uvToday || 0) + ' 人') +
        statHtml(s.pvTotal || 0, '累计浏览', '累计独立访客 ' + (s.uvTotal || 0) + ' 人') +
        statHtml(s.userToday || 0, '今日登录用户', '同一人多端登录只算一次') +
      '</div>' +
      '<div class="card panel" style="margin-bottom:16px"><h3 style="margin-top:0">近 7 天浏览趋势</h3>' +
        '<div class="visit-bars">' + bars + '</div></div>' +
      '<div class="card panel"><h3 style="margin-top:0">最近访问</h3>' +
        (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>时间</th><th>访客</th><th>页面</th><th>设备</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<p class="muted">还没有访问记录。刷新页面或让同学打开链接后，这里就会出现数据。</p>') +
      '</div>';
  }

  function adminUserRows() {
    var map = {};
    state.adminUsers.forEach(function (p) {
      map[p.user_id] = {
        user_id: p.user_id, email: p.email || '', name: p.display_name || '',
        first: p.first_seen_at, last: p.last_seen_at, isAdmin: false
      };
    });
    state.admins.forEach(function (a) {
      var k = a.user_id;
      if (!map[k]) map[k] = { user_id: k, email: a.email || '', name: '', first: '', last: '', isAdmin: true };
      map[k].isAdmin = true;
      if (!map[k].email && a.email) map[k].email = a.email;
    });
    var list = Object.keys(map).map(function (k) { return map[k]; });
    list.sort(function (a, b) {
      if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
      return String(b.last || '').localeCompare(String(a.last || ''));
    });
    return list;
  }

  function renderAdminUsers() {
    var me = currentUserId();
    var rows = adminUserRows().map(function (u) {
      var isMe = u.user_id === me;
      var identity = u.isAdmin
        ? '<span class="pill-admin">管理员</span>'
        : '<span class="pill-user">普通用户</span>';
      var action = isMe
        ? '<span class="small muted">当前登录账号</span>'
        : u.isAdmin
          ? '<button class="btn btn-sm btn-danger" data-action="unset-admin" data-id="' + esc(u.user_id) + '" data-email="' + esc(u.email) + '">取消管理员</button>'
          : '<button class="btn btn-sm" data-action="set-admin" data-id="' + esc(u.user_id) + '" data-email="' + esc(u.email) + '">设为管理员</button>';
      return '<tr><td><strong>' + esc(u.email || '（无邮箱）') + '</strong>' + (u.name ? '<div class="small muted">' + esc(u.name) + '</div>' : '') + '</td>' +
        '<td>' + esc(formatDate(u.first)) + '</td>' +
        '<td>' + esc(formatDateTime(u.last)) + '</td>' +
        '<td>' + identity + '</td>' +
        '<td><div class="row-actions">' + action + '</div></td></tr>';
    }).join('');
    return '<div class="card panel" style="margin-bottom:16px">' +
        '<h3 style="margin-top:0">按邮箱添加管理员</h3>' +
        '<p class="small muted" style="margin-top:0">对方必须已经在本站登录过至少一次，否则系统里没有他的账号记录。也可以直接在下方用户列表点「设为管理员」。</p>' +
        '<form data-form="admin-add" class="toolbar">' +
          '<input type="email" name="email" placeholder="例如：name@example.com" required style="max-width:280px" />' +
          '<button class="btn btn-primary" type="submit">添加为管理员</button>' +
        '</form></div>' +
      '<div class="card panel"><h3 style="margin-top:0">用户与权限 <span class="small muted">（共 ' + state.adminUsers.length + ' 位注册用户）</span></h3>' +
        (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>账号</th><th>首次访问</th><th>最近活跃</th><th>身份</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<p class="muted">暂无用户记录。登录用户第一次打开本站时会自动建档。</p>') +
      '</div>';
  }

  function renderAdminResources() {
    var rows = state.resources.map(function (r) {
      var f = folderById(r.folder_id);
      return '<tr>' +
        '<td>' + badgeHtml(r.file_name) + '</td>' +
        '<td><strong>' + esc(r.title) + '</strong><div class="small muted">' + esc(r.grade || '') + ' ' + esc(r.subject || '') +
          (f ? ' · 📁 ' + esc(f.name) : '') + '</div></td>' +
        '<td>' + esc(r.doc_type || '其他资料') + '</td>' +
        '<td>' + esc(r.owner_name || '—') + '</td>' +
        '<td>' + esc(r.file_name) + '<div class="small muted">' + esc(formatSize(r.file_size)) + '</div></td>' +
        '<td>' + esc(r.status === 'draft' ? '草稿' : '公开') + (r.review_status === '待审核' ? '<div class="small muted">待审核</div>' : '') + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn btn-sm" data-action="preview" data-id="' + esc(r.id) + '">预览</button>' +
          '<button class="btn btn-sm" data-action="edit-resource" data-id="' + esc(r.id) + '">编辑</button>' +
          '<button class="btn btn-sm btn-danger" data-action="delete-resource" data-id="' + esc(r.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('');
    return '<div class="card panel"><div class="page-head" style="margin-bottom:14px"><div class="small muted">资料由管理员统一上传维护，上传后立即公开；这里可以编辑和清理。</div><button class="btn btn-primary" data-action="new-resource">+ 新增资料</button></div>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>类型</th><th>标题</th><th>资料类型</th><th>上传者</th><th>文件</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' :
        '<div class="empty"><div class="big">📁</div><h3>还没有资料</h3><p>点击“新增资料”上传第一份文件。</p></div>') + '</div>';
  }

  function renderAdminSubjects() {
    var rows = state.subjects.map(function (s) {
      return '<tr><td>' + esc(s.grade) + '</td><td>' + esc(s.name) + '</td><td>' + s.sort_order + '</td><td>' +
        '<button class="btn btn-sm btn-danger" data-action="delete-subject" data-id="' + esc(s.id) + '" data-name="' + esc(s.name) + '" data-grade="' + esc(s.grade) + '">删除</button>' +
        '</td></tr>';
    }).join('');
    return '<div class="card panel">' +
      '<form data-form="subject-add" class="toolbar" style="margin-bottom:16px">' +
        '<select name="grade" style="max-width:120px">' + GRADES.map(function (g) { return '<option value="' + g + '">' + g + '</option>'; }).join('') + '</select>' +
        '<input type="text" name="name" placeholder="输入科目名称，例如：生物化学" required style="max-width:260px" />' +
        '<button class="btn btn-primary" type="submit">添加科目</button>' +
      '</form>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>年级</th><th>科目名称</th><th>排序</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">暂无科目。</p>') +
      '</div>';
  }

  function renderAdminAnnouncements() {
    var rows = state.announcements.map(function (a) {
      return '<tr><td>' + esc(a.title) + '</td><td>' + esc(formatDate(a.created_at)) + '</td><td><div class="row-actions">' +
        '<button class="btn btn-sm" data-action="edit-announcement" data-id="' + esc(a.id) + '">编辑</button>' +
        '<button class="btn btn-sm btn-danger" data-action="delete-announcement" data-id="' + esc(a.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('');
    return '<div class="card panel"><div class="page-head" style="margin-bottom:14px"><div></div><button class="btn btn-primary" data-action="new-announcement">+ 发布公告</button></div>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>标题</th><th>发布时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">暂无公告。</p>') + '</div>';
  }

  // ---------- 表单 ----------

  function openResourceForm(id) {
    var item = id ? state.resources.find(function (r) { return String(r.id) === String(id); }) : null;
    function opts(values, current) {
      return values.map(function (v) { return '<option value="' + esc(v) + '"' + (current === v ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
    }
    var curFolder = currentFolder();
    // 默认值跟随当前栏目 / 当前文件夹，避免在「学习笔记」里上传却存成「历年题」
    var defDocType = item ? item.doc_type : ((curFolder && curFolder.doc_type) || viewDocType() || '历年题');
    var defGrade = item ? item.grade : ((curFolder && curFolder.grade) || (state.grade === '全部' ? '通用' : state.grade) || '大一');
    var defSubject = item ? item.subject : ((curFolder && curFolder.subject) || (state.subject === '全部' ? '' : state.subject) || '');
    var subjectOpts = state.subjects.map(function (s) {
      return '<option value="' + esc(s.name) + '"' + (defSubject === s.name ? ' selected' : '') + '>' + esc(s.grade + ' · ' + s.name) + '</option>';
    }).join('');
    var defFolder = item ? item.folder_id : (state.folderId || '');
    var folderOpts = folderSelectHtml(defFolder, function (f) {
      return !f.doc_type || f.doc_type === defDocType || String(f.id) === String(defFolder || '');
    }, '根目录（不放入文件夹）');
    // 已有可选字段值时默认展开，否则收起，避免表单一眼看不到底
    var extraFilled = !!item && ['academic_year', 'semester', 'chapter', 'author', 'source'].some(function (k) { return !!item[k]; });
    showModal(
      modalHead(item ? '编辑资料' : '新增资料') +
      '<form data-form="resource" data-id="' + esc(item ? item.id : '') + '">' +
        '<div class="modal-body"><div class="form-grid">' +
          '<div class="form-field full"><label>资料标题 *</label><input type="text" name="title" required value="' + esc(item ? item.title : '') + '" placeholder="例如：2023-2024学年 系统解剖学期末" /></div>' +
          '<div class="form-field"><label>资料类型</label><select name="doc_type">' + opts(DOC_TYPES, defDocType) + '</select></div>' +
          '<div class="form-field"><label>年级</label><select name="grade">' + opts(GRADES, defGrade) + '</select></div>' +
          '<div class="form-field"><label>科目</label><select name="subject"><option value="">未指定</option>' + subjectOpts + '</select></div>' +
          '<div class="form-field"><label>所属文件夹</label><select name="folder_id">' + folderOpts + '</select></div>' +
          '<div class="form-field full"><label>简介</label><textarea name="description" placeholder="简单介绍资料内容">' + esc(item ? item.description : '') + '</textarea></div>' +
          '<div class="form-field full"><label>标签 / 知识点</label><input type="text" name="tags" value="' + esc(item ? item.tags : '') + '" placeholder="用逗号分隔，例如：骨学,运动系统,期末" /></div>' +
          '<div class="form-field full"><label>文件 ' + (item ? '（不选则保留原文件）' : '*') + '</label>' +
            '<input class="file-input" type="file" name="file" ' + (item ? '' : 'required') + ' accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.zip,.rar,.7z,.txt,.md,.jpg,.jpeg,.png,.gif,.webp" />' +
            '<div class="hint">单个文件最大 <b>' + MAX_UPLOAD_MB + ' MB</b>（' +
              (item ? '当前文件：' + esc(item.file_name) : '支持 PDF / Word / Excel / Markdown / 压缩包 / 图片等') + '）</div>' +
            '<div class="file-size-warn" id="file-size-warn"></div></div>' +
        '</div>' +
        '<details class="form-extra"' + (extraFilled ? ' open' : '') + '><summary>更多信息（可选）：学年 / 学期 / 章节 / 作者 / 来源 / 授权</summary>' +
          '<div class="form-grid form-extra-grid">' +
            '<div class="form-field"><label>学年</label><input type="text" name="academic_year" value="' + esc(item ? item.academic_year : '') + '" placeholder="例如：2023-2024" /></div>' +
            '<div class="form-field"><label>学期 / 类型</label><input type="text" name="semester" value="' + esc(item ? item.semester : '') + '" placeholder="例如：期末 / 秋 / 春" /></div>' +
            '<div class="form-field"><label>章节</label><input type="text" name="chapter" value="' + esc(item ? item.chapter : '') + '" placeholder="例如：运动系统" /></div>' +
            '<div class="form-field"><label>作者（脱敏署名）</label><input type="text" name="author" value="' + esc(item ? item.author : '') + '" placeholder="例如：2022级 学长A" /></div>' +
            '<div class="form-field"><label>来源</label><input type="text" name="source" value="' + esc(item ? item.source : '') + '" placeholder="资料来源说明" /></div>' +
            '<div class="form-field"><label>授权</label><select name="license">' + opts(['CC BY-SA 4.0', '版权归原作者', '其他'], item ? item.license : 'CC BY-SA 4.0') + '</select></div>' +
            (state.isAdmin
              ? '<div class="form-field"><label>可见状态</label><select name="status"><option value="published"' + (!item || item.status === 'published' ? ' selected' : '') + '>公开可见</option><option value="draft"' + (item && item.status === 'draft' ? ' selected' : '') + '>草稿（仅自己与管理员可见）</option></select></div>' +
                '<div class="form-field"><label>审核状态</label><select name="review_status">' + opts(['草稿', '待审核', '已审核'], item ? item.review_status : '草稿') + '</select></div>'
              : '<div class="form-field full"><label>可见性</label><div class="hint">上传后立即公开给所有访问者，管理员会在后台复核。之后你可以在卡片「⋯」菜单里编辑或删除自己上传的资料。</div></div>') +
          '</div>' +
        '</details>' +
        '<div class="error-text" id="form-error"></div></div>' +
        '<div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存</button></div>' +
      '</form>'
    );
  }

  // ---------- 文件夹表单 ----------

  function openFolderForm(id) {
    if (!state.session) { toast('请先登录后再创建文件夹', 'err'); openLogin(); return; }
    var item = id ? folderById(id) : null;
    var parent = item ? (item.parent_id ? folderById(item.parent_id) : null) : currentFolder();
    var vdt = viewDocType();
    var defType = item ? (item.doc_type || '') : (parent ? (parent.doc_type || '') : (vdt || ''));
    var defGrade = item ? (item.grade || '通用') : (parent ? (parent.grade || '通用') : (state.grade === '全部' ? '通用' : state.grade));
    var defSubject = item ? (item.subject || '') : (parent ? (parent.subject || '') : (state.subject === '全部' ? '' : state.subject));
    function opts(values, current) {
      return values.map(function (v) { return '<option value="' + esc(v) + '"' + (current === v ? ' selected' : '') + '>' + esc(v || '不限类型') + '</option>'; }).join('');
    }
    var subjectOpts = state.subjects.map(function (s) {
      return '<option value="' + esc(s.name) + '"' + (defSubject === s.name ? ' selected' : '') + '>' + esc(s.grade + ' · ' + s.name) + '</option>';
    }).join('');

    var body = '<div class="form-field full"><label>文件夹名称 *</label>' +
      '<input type="text" name="name" required maxlength="30" value="' + esc(item ? item.name : '') + '" placeholder="例如：运动系统 / 2023期末卷 / 复习提纲" /></div>';

    if (item) {
      body += '<div class="small muted" style="margin-top:10px">重命名只改显示名称，里面的资料和子文件夹不受影响。</div>';
    } else if (parent) {
      body += '<div class="small muted" style="margin-top:10px">将创建在 <b>' + esc(parent.name) + '</b> 里（年级 / 科目 / 类型跟随上级文件夹）。</div>';
    } else if (vdt) {
      body += '<div class="small muted" style="margin-top:10px">所属栏目：<b>' + esc(vdt) + '</b>。文件夹只在该栏目的当前年级 / 科目下显示。</div>' +
        '<div class="form-grid" style="margin-top:10px">' +
          '<div class="form-field"><label>年级</label><select name="grade">' + opts(GRADES, defGrade) + '</select></div>' +
          '<div class="form-field"><label>科目</label><select name="subject"><option value=""' + (defSubject ? '' : ' selected') + '>不限科目</option>' + subjectOpts + '</select></div>' +
        '</div>';
    } else {
      body += '<div class="form-grid" style="margin-top:10px">' +
          '<div class="form-field"><label>资料类型</label><select name="doc_type">' + opts(['', '历年题', '学习笔记', '其他资料'], defType) + '</select></div>' +
          '<div class="form-field"><label>年级</label><select name="grade">' + opts(GRADES, defGrade) + '</select></div>' +
          '<div class="form-field full"><label>科目</label><select name="subject"><option value=""' + (defSubject ? '' : ' selected') + '>不限科目</option>' + subjectOpts + '</select></div>' +
        '</div>';
    }

    showModal(modalHead(item ? '重命名文件夹' : '新建文件夹') +
      '<form data-form="folder" data-id="' + esc(item ? item.id : '') + '" data-parent="' + esc(parent ? parent.id : '') + '">' +
        '<div class="modal-body">' + body +
          '<div class="error-text" id="form-error"></div>' +
        '</div>' +
        '<div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + (item ? '保存' : '创建') + '</button></div>' +
      '</form>');
  }

  async function submitFolderForm(form) {
    if (!state.session) { toast('请先登录后再创建文件夹', 'err'); openLogin(); return; }
    var fd = new FormData(form);
    var errEl = document.getElementById('form-error');
    var id = form.dataset.id || '';
    var parentId = form.dataset.parent || '';
    var name = String(fd.get('name') || '').trim();
    if (!name) { if (errEl) errEl.textContent = '请填写文件夹名称'; return; }
    if (name.length > 30) { if (errEl) errEl.textContent = '文件夹名称最多 30 个字'; return; }
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      if (id) {
        var up = await cloud.database.from('folders').update({ name: name }).eq('id', Number(id)).select();
        if (up.error || !up.data || !up.data.length) throw new Error(errMessage(up.error, '保存失败：没有权限'));
        closeModal();
        await loadFolders();
        render();
        toast('文件夹已重命名', 'ok');
        return;
      }
      var parent = parentId ? folderById(parentId) : null;
      var payload = {
        name: name,
        parent_id: parent ? Number(parent.id) : null,
        doc_type: parent ? (parent.doc_type || '') : String(fd.get('doc_type') || viewDocType() || ''),
        grade: parent ? (parent.grade || '') : String(fd.get('grade') || '通用'),
        subject: parent ? (parent.subject || '') : String(fd.get('subject') || ''),
        owner_name: (state.session.user && (state.session.user.name || state.session.user.email)) || '用户'
      };
      var siblings = folderChildren(parent ? parent.id : '');
      var dup = siblings.some(function (f) {
        return f.name === name && String(f.doc_type || '') === String(payload.doc_type || '') &&
          String(f.grade || '') === String(payload.grade || '') &&
          String(f.subject || '') === String(payload.subject || '');
      });
      if (dup) throw new Error('这一层已经有同名文件夹了，换个名字吧');
      var r = await cloud.database.from('folders').insert(payload).select();
      if (r.error || !r.data || !r.data.length) throw new Error(errMessage(r.error, '创建失败：没有权限'));
      closeModal();
      await loadFolders();
      render();
      toast('文件夹已创建', 'ok');
    } catch (e) {
      if (errEl) errEl.textContent = e.message || '保存失败';
      if (btn) btn.disabled = false;
    }
  }

  function openMoveModal(id) {
    var r = findResource(id);
    if (!r) return;
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    if (!canManage(r)) { toast('你只能移动自己上传的资料', 'err'); return; }
    if (!state.folders.length) { toast('还没有文件夹，先点「＋ 新建文件夹」创建一个', 'err'); return; }
    var rows = folderOptionRows(function (f) {
      return (!r.doc_type || !f.doc_type || f.doc_type === r.doc_type) &&
        (!r.grade || !f.grade || f.grade === r.grade);
    });
    if (!rows.length) {
      toast('还没有与这份资料类型 / 年级匹配的文件夹，先建一个再来', 'err');
      return;
    }
    var opts = folderSelectHtml(r.folder_id, function (f) {
      return (!r.doc_type || !f.doc_type || f.doc_type === r.doc_type) &&
        (!r.grade || !f.grade || f.grade === r.grade);
    });
    showModal(modalHead('移入文件夹') +
      '<form data-form="move" data-id="' + esc(r.id) + '"><div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">把「<b>' + esc(r.title) + '</b>」放进哪个文件夹？移进去后它就不再出现在根目录。</p>' +
        '<div class="form-field"><label>目标文件夹</label><select name="folder_id">' + opts + '</select></div>' +
        '<div class="error-text" id="form-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">确定移动</button></div></form>');
  }

  async function submitMoveForm(form) {
    var fd = new FormData(form);
    var errEl = document.getElementById('form-error');
    var target = String(fd.get('folder_id') || '');
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    var r = await cloud.database.from('resources')
      .update({ folder_id: target ? Number(target) : null, updated_at: new Date().toISOString() })
      .eq('id', form.dataset.id).select();
    if (r.error || !r.data || !r.data.length) {
      if (errEl) errEl.textContent = errMessage(r.error, '移动失败：没有权限');
      if (btn) btn.disabled = false;
      return;
    }
    closeModal();
    await loadResources();
    render();
    toast(target ? '已移入文件夹' : '已移回根目录', 'ok');
  }

  async function deleteFolder(id) {
    var f = folderById(id);
    if (!f) return;
    if (!canManageFolder(f)) { toast('你只能删除自己创建的文件夹', 'err'); return; }
    var kids = descendantFolderIds(id);
    var affected = [String(id)].concat(kids);
    var count = 0;
    affected.forEach(function (fid) { count += folderResourceCount(fid); });
    var target = f.parent_id ? Number(f.parent_id) : null;
    var up = f.parent_id ? folderById(f.parent_id) : null;
    var msg = '确定删除文件夹「' + f.name + '」吗？';
    if (kids.length) msg += '\n其中的 ' + kids.length + ' 个子文件夹会一起删除。';
    if (count) msg += '\n里面的 ' + count + ' 份资料不会被删除，会移动到' + (up ? '「' + up.name + '」' : '根目录') + '。';
    if (!confirm(msg)) return;
    for (var i = 0; i < affected.length; i++) {
      // 别人的资料改不动（RLS），删除文件夹时外键会自动把它们的 folder_id 置空为根目录
      await cloud.database.from('resources').update({ folder_id: target }).eq('folder_id', Number(affected[i]));
    }
    var del = await cloud.database.from('folders').delete().eq('id', Number(id)).select();
    if (del.error || !del.data || !del.data.length) { toast('删除失败：' + errMessage(del.error, '没有权限'), 'err'); return; }
    if (state.folderId && affected.indexOf(String(state.folderId)) >= 0) state.folderId = f.parent_id ? String(f.parent_id) : null;
    await loadResources();
    await loadFolders();
    render();
    toast('文件夹已删除' + (count ? '，' + count + ' 份资料已移出' : ''), 'ok');
  }

  // ---------- 批量整理 ----------

  function pickedIds() {
    return Object.keys(state.picked || {}).filter(function (k) { return state.picked[k]; });
  }

  function pickedResources() {
    return state.resources.filter(function (r) { return state.picked[String(r.id)]; });
  }

  function setSelectMode(on) {
    state.select = !!on;
    state.picked = {};
    closeCardMenus();
    render();
  }

  function togglePick(id) {
    var k = String(id || '');
    if (!k) return;
    if (state.picked[k]) delete state.picked[k];
    else if (canManage(findResource(k))) state.picked[k] = true;
    else return;
    render();
  }

  function batchBarHtml() {
    var n = pickedIds().length;
    var all = (state.visibleIds || []).length;
    var allPicked = all > 0 && n === all;
    return '<div class="batch-bar" role="region" aria-label="批量整理">' +
      '<span class="batch-count">已选 <b>' + n + '</b> 份' + (all ? '（可整理 ' + all + ' 份）' : '') + '</span>' +
      '<div class="batch-acts">' +
        (all ? '<button class="btn btn-sm" data-action="pick-all">' + (allPicked ? '取消全选' : '全选本页') + '</button>' : '') +
        '<button class="btn btn-sm btn-primary" data-action="batch-move"' + (n ? '' : ' disabled') + '>移入文件夹</button>' +
        '<button class="btn btn-sm" data-action="batch-root"' + (n ? '' : ' disabled') + '>移出到根目录</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="batch-exit">完成</button>' +
      '</div></div>';
  }

  // 把若干份资料移动到目标文件夹（target 为空表示移回根目录）
  async function moveResourcesTo(ids, target) {
    var ok = 0, fail = 0;
    for (var i = 0; i < ids.length; i++) {
      var r = await cloud.database.from('resources')
        .update({ folder_id: target ? Number(target) : null, updated_at: new Date().toISOString() })
        .eq('id', Number(ids[i])).select();
      if (r.error || !r.data || !r.data.length) fail++; else ok++;
    }
    await loadResources();
    return { ok: ok, fail: fail };
  }

  function openBatchMoveModal() {
    var items = pickedResources();
    if (!items.length) { toast('先勾选要整理的资料', 'err'); return; }
    if (!state.folders.length) { toast('还没有文件夹，先点「📁 新建文件夹」创建一个', 'err'); return; }
    var rows = folderOptionRows(function (f) {
      return items.every(function (r) {
        return (!r.doc_type || !f.doc_type || f.doc_type === r.doc_type) &&
          (!r.grade || !f.grade || f.grade === r.grade);
      });
    });
    if (!rows.length) {
      toast('没有同时适配这些资料（类型 / 年级）的文件夹，先建一个再来', 'err');
      return;
    }
    var opts = folderSelectHtml('', function (f) {
      return items.every(function (r) {
        return (!r.doc_type || !f.doc_type || f.doc_type === r.doc_type) &&
          (!r.grade || !f.grade || f.grade === r.grade);
      });
    }, '根目录（移出文件夹）');
    var preview = items.slice(0, 6).map(function (r) { return '· ' + esc(r.title); }).join('<br>') +
      (items.length > 6 ? '<br>… 等 ' + items.length + ' 份' : '');
    showModal(modalHead('批量移入文件夹') +
      '<form data-form="batch-move"><div class="modal-body">' +
        '<p class="small muted" style="margin:0 0 8px">已选 <b>' + items.length + '</b> 份资料：</p>' +
        '<div class="batch-list small muted">' + preview + '</div>' +
        '<div class="form-field" style="margin-top:14px"><label>目标文件夹</label><select name="folder_id">' + opts + '</select></div>' +
        '<div class="error-text" id="form-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">移动这 ' + items.length + ' 份</button></div></form>');
  }

  async function submitBatchMove(form) {
    var fd = new FormData(form);
    var errEl = document.getElementById('form-error');
    var target = String(fd.get('folder_id') || '');
    var ids = pickedIds();
    if (!ids.length) { closeModal(); return; }
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    var res = await moveResourcesTo(ids, target);
    closeModal();
    state.picked = {};
    render();
    if (!res.fail) toast('已把 ' + res.ok + ' 份资料移入' + (target ? '文件夹' : '根目录'), 'ok');
    else toast('移动了 ' + res.ok + ' 份，' + res.fail + ' 份没有权限（只能整理自己上传的资料）', 'err');
  }

  async function batchToRoot() {
    var ids = pickedIds();
    if (!ids.length) return;
    if (!confirm('把选中的 ' + ids.length + ' 份资料移出文件夹、回到根目录？')) return;
    var res = await moveResourcesTo(ids, '');
    state.picked = {};
    render();
    toast('已移出 ' + res.ok + ' 份' + (res.fail ? '，' + res.fail + ' 份没有权限' : ''), res.fail ? 'err' : 'ok');
  }

  // ---------- 文件夹排序 / 置顶 ----------

  async function reorderFolder(id, mode) {
    var f = folderById(id);
    if (!f) return;
    if (!canManageFolder(f)) { toast('只能调整自己创建的文件夹顺序', 'err'); return; }
    var sibs = sortedChildren(f.parent_id);
    if (sibs.length < 2) { toast('这一层只有一个文件夹，不用排序', 'err'); return; }
    var idx = -1;
    for (var i = 0; i < sibs.length; i++) if (String(sibs[i].id) === String(id)) { idx = i; break; }
    if (idx < 0) return;
    var target = mode === 'top' ? 0 : idx + (mode === 'up' ? -1 : 1);
    if (target < 0) target = 0;
    if (target > sibs.length - 1) target = sibs.length - 1;
    if (target === idx) { toast(mode === 'down' ? '它已经在最后了' : '它已经在最前面了', 'err'); return; }
    var arr = sibs.slice();
    arr.splice(idx, 1);
    arr.splice(target, 0, f);
    // 按新顺序重排 sort_order（间隔 10，方便以后插入）
    var failed = 0;
    for (var j = 0; j < arr.length; j++) {
      var want = (j + 1) * 10;
      if (Number(arr[j].sort_order) === want) continue;
      var up = await cloud.database.from('folders').update({ sort_order: want }).eq('id', Number(arr[j].id)).select();
      if (up.error || !up.data || !up.data.length) failed++;
    }
    await loadFolders();
    render();
    if (failed) toast('已调整顺序，但有 ' + failed + ' 个文件夹属于其他同学、改不动（管理员可以全部调整）', 'err');
    else toast(mode === 'top' ? '已置顶' : '顺序已调整', 'ok');
  }

  function openAnnouncementForm(id) {
    var item = id ? state.announcements.find(function (a) { return String(a.id) === String(id); }) : null;
    showModal(
      modalHead(item ? '编辑公告' : '发布公告') +
      '<form data-form="announcement" data-id="' + esc(item ? item.id : '') + '"><div class="modal-body">' +
        '<div class="form-field" style="margin-bottom:14px"><label>标题 *</label><input type="text" name="title" required value="' + esc(item ? item.title : '') + '" /></div>' +
        '<div class="form-field" style="margin-bottom:14px"><label>内容 *</label><textarea name="content" required style="min-height:140px">' + esc(item ? item.content : '') + '</textarea></div>' +
        '<div class="form-field"><label>相关链接（可选）</label><input type="text" name="link" value="' + esc(item ? item.link : '') + '" placeholder="https://…" /></div>' +
        '<div class="error-text" id="form-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存</button></div></form>'
    );
  }

  async function submitResourceForm(form) {
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    // 上传/替换文件是管理员专属：数据库 RLS 已挡死，这里再拦一层，避免徒劳上传
    if (!state.isAdmin) { toast('资料由管理员统一上传维护，如需补充请提交「反馈建议」', 'err'); return; }
    var fd = new FormData(form);
    var errorEl = document.getElementById('form-error');
    var id = form.dataset.id;
    var item = id ? state.resources.find(function (r) { return String(r.id) === String(id); }) : null;
    var title = String(fd.get('title') || '').trim();
    if (!title) { errorEl.textContent = '请填写标题'; return; }
    var fileInput = form.querySelector('input[type="file"]');
    var file = fileInput && fileInput.files && fileInput.files[0];
    if (!item && !file) { errorEl.textContent = '请选择要上传的文件'; return; }
    // 单文件大小上限：前端先拦，避免上传到一半才失败
    if (file && file.size > MAX_UPLOAD_BYTES) {
      var msg = '文件 ' + formatSize(file.size) + ' 超过单个文件上限 ' + MAX_UPLOAD_MB + ' MB，请压缩或拆分后再上传';
      if (errorEl) errorEl.textContent = msg;
      toast(msg, 'err');
      return;
    }
    if (file && !file.size) { errorEl.textContent = '这个文件是空的，请重新选择'; return; }
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      // 文件夹与资料类型一致性校验：放在上传之前，避免白传一个文件
      var targetFolderId = String(fd.get('folder_id') || '');
      var targetFolder = targetFolderId ? folderById(targetFolderId) : null;
      var wantType = String(fd.get('doc_type') || '其他资料');
      if (targetFolder && targetFolder.doc_type && targetFolder.doc_type !== wantType) {
        throw new Error('文件夹「' + targetFolder.name + '」属于「' + targetFolder.doc_type + '」栏目，与资料类型「' + wantType + '」不一致，请改选文件夹或调整类型');
      }
      var path = item ? item.file_path : null;
      var fileName = item ? item.file_name : file.name;
      var fileSize = item ? item.file_size : file.size;
      if (file) {
        // CloudBase 对象 key 只允许 [0-9a-zA-Z] / ! - _ . , * 和中文。
        // 为彻底避开空格、全角括号、emoji 等非法字符，存储 key 使用
        // 「时间戳 + 随机串 + 原扩展名」的纯 ASCII 命名；
        // 原始文件名仍保存在 file_name 字段，用于列表显示和下载时的文件名。
        var extMatch = String(file.name).match(/\.([a-zA-Z0-9]{1,12})$/);
        var ext = extMatch ? '.' + extMatch[1].toLowerCase() : '';
        var safeName = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + ext;
        path = cloud.storage.sharedPath(state.session.user.id, 'resources/' + safeName);
        // 安全：contentType 必须从已校验的扩展名推导，不能用客户端伪造的 file.type
        // （否则 .pdf 可带 text/html 头被当网页打开形成 XSS）
        var up = await cloud.storage.upload(path, file, { contentType: guessMime(safeName), upsert: false });
        if (up.error) throw new Error(errMessage(up.error, '文件上传失败'));
      }
      var payload = {
        title: title,
        doc_type: String(fd.get('doc_type') || '其他资料'),
        grade: String(fd.get('grade') || '通用'),
        subject: String(fd.get('subject') || ''),
        folder_id: String(fd.get('folder_id') || '') ? Number(fd.get('folder_id')) : null,
        academic_year: String(fd.get('academic_year') || ''),
        semester: String(fd.get('semester') || ''),
        chapter: String(fd.get('chapter') || ''),
        author: String(fd.get('author') || ''),
        source: String(fd.get('source') || ''),
        license: String(fd.get('license') || ''),
        review_status: state.isAdmin ? String(fd.get('review_status') || '草稿') : '待审核',
        status: state.isAdmin ? String(fd.get('status') || 'published') : 'published',
        description: String(fd.get('description') || ''),
        tags: String(fd.get('tags') || ''),
        file_name: fileName, file_path: path, file_size: fileSize,
        file_ext: getExt(fileName), mime_type: guessMime(fileName),
        updated_at: new Date().toISOString()
      };
      var r = item ?
        await cloud.database.from('resources').update(payload).eq('id', item.id).select() :
        await cloud.database.from('resources').insert(Object.assign(payload, { owner_name: state.session.user.name || state.session.user.email || '用户' })).select();
      if (r.error) throw new Error(errMessage(r.error, '保存失败'));
      if (!r.data || !r.data.length) throw new Error('保存失败：没有权限或记录不存在');
      closeModal();
      await loadResources();
      render();
      toast(item ? '资料已更新' : '资料已添加', 'ok');
    } catch (e) {
      if (errorEl) errorEl.textContent = e.message || '保存失败';
      if (btn) btn.disabled = false;
    }
  }

  function openFeedbackForm() {
    var name = state.session && state.session.user
      ? (state.session.user.name || state.session.user.email || '') : '';
    var catOpts = FEEDBACK_CATS.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    showModal(
      modalHead('反馈建议') +
      '<form data-form="feedback"><div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">发现 bug、想提功能建议，或指出资料里的错误？欢迎告诉我们。所有人均可提交，仅管理员可见。</p>' +
        '<div class="form-field" style="margin-bottom:12px"><label>类型</label><select name="category">' + catOpts + '</select></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>标题 *</label><input type="text" name="title" required maxlength="120" placeholder="一句话概括" /></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>详细内容 *</label><textarea name="content" required maxlength="2000" style="min-height:130px" placeholder="尽量描述具体页面、操作步骤和期望结果"></textarea></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>称呼（可选）</label><input type="text" name="user_name" maxlength="40" value="' + esc(name) + '" placeholder="不填则记为访客" /></div>' +
        '<div class="form-field"><label>联系方式（可选）</label><input type="text" name="contact" maxlength="80" placeholder="邮箱 / 微信，方便我们回复" /></div>' +
        '<div class="error-text" id="form-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">提交反馈</button></div></form>'
    );
  }

  async function submitFeedbackForm(form) {
    var fd = new FormData(form);
    var errorEl = document.getElementById('form-error');
    var title = String(fd.get('title') || '').trim();
    var content = String(fd.get('content') || '').trim();
    if (!title || !content) { if (errorEl) errorEl.textContent = '请填写标题和内容'; return; }
    var category = String(fd.get('category') || '建议');
    if (FEEDBACK_CATS.indexOf(category) < 0) category = '建议';
    var payload = {
      category: category,
      title: title.slice(0, 120),
      content: content.slice(0, 2000),
      user_name: String(fd.get('user_name') || '').trim().slice(0, 40) || '访客',
      contact: String(fd.get('contact') || '').trim().slice(0, 80)
    };
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      // user_id 由数据库 DEFAULT auth.uid() 自动写入，客户端不传，无法伪造归属。
      // 注意：不能加 .select()——反馈表 SELECT 仅管理员可读（RLS），
      // 匿名/普通用户插入后 RETURNING 会被 RLS 拒绝（42501），导致误报失败。
      var r = await cloud.database.from('feedbacks').insert(payload);
      if (r.error) throw new Error(errMessage(r.error, '提交失败'));
      closeModal();
      toast('感谢反馈，我们已经收到', 'ok');
    } catch (e) {
      if (errorEl) errorEl.textContent = e.message || '提交失败，请稍后再试';
      if (btn) btn.disabled = false;
    }
  }

  async function submitAnnouncementForm(form) {
    var fd = new FormData(form);
    var errorEl = document.getElementById('form-error');
    var id = form.dataset.id;
    var payload = {
      title: String(fd.get('title') || '').trim(),
      content: String(fd.get('content') || '').trim(),
      link: String(fd.get('link') || '').trim()
    };
    if (!payload.title || !payload.content) { errorEl.textContent = '请填写标题和内容'; return; }
    var r = id ? await cloud.database.from('announcements').update(payload).eq('id', id).select() :
      await cloud.database.from('announcements').insert(Object.assign(payload, { owner_name: state.session.user.name || state.session.user.email || '管理员' })).select();
    if (r.error || !r.data || !r.data.length) { errorEl.textContent = errMessage(r.error, '保存失败：没有权限或记录不存在'); return; }
    closeModal();
    await loadAnnouncements();
    render();
    toast('公告已保存', 'ok');
  }

  // ---------- 友情链接表单 / 维护 ----------

  function openLinkForm(id) {
    if (!state.isAdmin) { toast('只有管理员可以维护友链', 'err'); return; }
    var item = id ? findLink(id) : null;
    showModal(
      modalHead(item ? '编辑友情链接' : '添加友情链接') +
      '<form data-form="link" data-id="' + esc(item ? item.id : '') + '">' +
        '<div class="modal-body">' +
          '<div class="form-field" style="margin-bottom:12px"><label>网站名称</label>' +
            '<input type="text" name="name" maxlength="24" value="' + esc(item ? item.name : '') + '" placeholder="例如：学校图书馆（留空则用网址显示）" /></div>' +
          '<div class="form-field" style="margin-bottom:12px"><label>网址 *</label>' +
            '<input type="text" name="url" required value="' + esc(item ? item.url : '') + '" placeholder="例如：lib.pumc.edu.cn（https:// 可省略）" />' +
            '<div class="hint">只支持 http / https 链接，只填域名会自动补上 https://。</div></div>' +
          '<div class="form-field"><label>一句话说明（可选）</label>' +
            '<input type="text" name="note" maxlength="40" value="' + esc(item ? item.note : '') + '" placeholder="例如：查文献、借阅图书" /></div>' +
          '<div class="error-text" id="form-error"></div>' +
        '</div>' +
        '<div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存</button></div>' +
      '</form>'
    );
  }

  function linkPayload(fd) {
    var url = normalizeLinkUrl(fd.get('url'));
    return {
      url: url,
      name: (String(fd.get('name') || '').trim() || linkHost(url)).slice(0, 24),
      note: String(fd.get('note') || '').trim().slice(0, 40)
    };
  }

  function linkOwnerName() {
    var u = state.session && state.session.user;
    return (u && (u.name || u.email)) || '管理员';
  }

  async function submitLinkForm(form) {
    var errorEl = document.getElementById('form-error');
    if (!state.isAdmin) { if (errorEl) errorEl.textContent = '只有管理员可以维护友链'; return; }
    var p = linkPayload(new FormData(form));
    if (!p.url) { if (errorEl) errorEl.textContent = '网址格式不对，请填以 http(s):// 开头的地址'; return; }
    if (!p.name) { if (errorEl) errorEl.textContent = '请填写网站名称'; return; }
    var id = form.dataset.id;
    var r = id
      ? await cloud.database.from('friend_links').update(p).eq('id', Number(id)).select()
      : await cloud.database.from('friend_links').insert(Object.assign(p, { sort_order: nextLinkOrder(), owner_name: linkOwnerName() })).select();
    if (r.error || !r.data || !r.data.length) { if (errorEl) errorEl.textContent = errMessage(r.error, '保存失败：没有权限或记录不存在'); return; }
    closeModal();
    await loadLinks();
    render();
    toast(id ? '友链已更新' : '友链已添加', 'ok');
  }

  async function submitLinkQuickAdd(form) {
    var err = document.getElementById('link-add-err');
    if (!state.isAdmin) { if (err) err.textContent = '只有管理员可以添加友链'; return; }
    var p = linkPayload(new FormData(form));
    if (!p.url) { if (err) err.textContent = '网址格式不对，填域名或完整网址都可以（例如 lib.pumc.edu.cn）'; return; }
    if (!p.name) { if (err) err.textContent = '请填写网站名称'; return; }
    var r = await cloud.database.from('friend_links').insert(Object.assign(p, { sort_order: nextLinkOrder(), owner_name: linkOwnerName() })).select();
    if (r.error || !r.data || !r.data.length) { if (err) err.textContent = errMessage(r.error, '添加失败：只有管理员可以添加'); return; }
    form.reset();
    await loadLinks();
    render();
    var input = document.querySelector('.link-add input[name="name"]');
    if (input) input.focus();
    toast('已添加「' + p.name + '」', 'ok');
  }

  async function deleteLink(id) {
    if (!state.isAdmin) { toast('只有管理员可以删除友链', 'err'); return; }
    var l = findLink(id);
    if (!confirm('确定删除友情链接「' + (l ? l.name : '') + '」吗？')) return;
    var r = await cloud.database.from('friend_links').delete().eq('id', Number(id)).select();
    if (r.error || !r.data || !r.data.length) { toast('删除失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    await loadLinks();
    render();
    toast('友链已删除', 'ok');
  }

  async function moveLink(id, mode) {
    if (!state.isAdmin) { toast('只有管理员可以调整友链顺序', 'err'); return; }
    var list = linkList();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) { idx = i; break; }
    if (idx < 0) return;
    var target = mode === 'top' ? 0 : idx + (mode === 'up' ? -1 : 1);
    if (target < 0) target = 0;
    if (target > list.length - 1) target = list.length - 1;
    if (target === idx) { toast(mode === 'down' ? '它已经在最后了' : '它已经在最前面了', 'err'); return; }
    var arr = list.slice();
    arr.splice(idx, 1);
    arr.splice(target, 0, list[idx]);
    // 重排 sort_order（间隔 10，方便以后插入）
    var failed = 0;
    for (var j = 0; j < arr.length; j++) {
      var want = (j + 1) * 10;
      if (Number(arr[j].sort_order) === want) continue;
      var up = await cloud.database.from('friend_links').update({ sort_order: want }).eq('id', Number(arr[j].id)).select();
      if (up.error || !up.data || !up.data.length) failed++;
    }
    await loadLinks();
    render();
    if (failed) toast('顺序已调整，但有 ' + failed + ' 条改不动', 'err');
    else toast(mode === 'top' ? '已置顶' : '顺序已调整', 'ok');
  }

  // ---------- 预览 / 刷题 / 下载 ----------

  function findResource(id) {
    return state.resources.find(function (r) { return String(r.id) === String(id); });
  }

  function stripFrontMatter(text) {
    return String(text || '').replace(/^\s*---\s*\n[\s\S]*?\n---\s*/, '');
  }

  function parseQuiz(text) {
    var lines = stripFrontMatter(text).split(/\r?\n/);
    var section = '', items = [], cur = null;
    function flush() {
      if (cur && cur.q && (cur.type === 'flash' ? cur.answer : cur.options.length)) items.push(cur);
      cur = null;
    }
    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (/^##\s+mcqs/i.test(trimmed)) { flush(); section = 'mcq'; return; }
      if (/^##\s+flashcards/i.test(trimmed)) { flush(); section = 'flash'; return; }
      if (/^##\s+/.test(trimmed)) { flush(); section = ''; return; }
      if (trimmed === '---') { flush(); return; }
      if (!section) return;
      var indent = line.length - line.replace(/^\s*/, '').length;
      var m = trimmed.match(/^[-*]\s+([\s\S]*)$/);
      if (!m) return;
      var content = m[1];
      if (section === 'mcq') {
        if (indent <= 1) {
          flush();
          cur = { type: 'mcq', q: content.replace(/^\[[xX ]\]\s*/, ''), options: [], correct: [] };
        } else {
          if (!cur) cur = { type: 'mcq', q: '', options: [], correct: [] };
          var correct = /^\[[xX]\]/.test(content);
          cur.options.push(content.replace(/^\[[xX]\]\s*/, ''));
          if (correct) cur.correct.push(cur.options.length - 1);
        }
      } else {
        if (indent <= 1) { flush(); cur = { type: 'flash', q: content, answer: '' }; }
        else if (cur) cur.answer += (cur.answer ? '\n' : '') + content;
      }
    });
    flush();
    return items;
  }

  // 把内嵌刷题的选项索引格式转成错题本用的题目格式（指纹要和独立答题页一致，才能共享进度）
  function inlineToWbQuestion(item) {
    var letters = item.options.map(function (_, i) { return String.fromCharCode(65 + i); });
    return {
      stem: item.q,
      options: item.options.map(function (t, i) { return { letter: letters[i], text: String(t) }; }),
      answer: (item.correct || []).slice().sort(function (a, b) { return a - b; }).map(function (i) { return letters[i]; }).join(''),
      explain: '',
      type: (item.correct || []).length > 1 ? 'multi' : 'single'
    };
  }

  function wrongUid() {
    return window.WrongBook ? WrongBook.uidOf(state.session) : 'guest';
  }

  // 内嵌刷题提交后记入错题本（游客/账号分区规则与独立答题页完全一致）
  function recordInlineAnswer(item, selected, right) {
    if (!window.WrongBook || !item || item.type !== 'mcq') return null;
    try {
      var uid = wrongUid();
      var letters = selected.slice().sort(function (a, b) { return a - b; }).map(function (i) { return String.fromCharCode(65 + i); }).join('');
      var q = inlineToWbQuestion(item);
      if (right) return WrongBook.markRight(uid, WrongBook.fpOf(q));
      var r = state.quiz && findResource(state.quiz.resourceId);
      return WrongBook.add(uid, q, letters, {
        resourceId: state.quiz && state.quiz.resourceId,
        resourceTitle: r ? r.title : (state.quiz ? state.quiz.title : ''),
        url: location.href
      });
    } catch (e) { return null; }
  }

  async function loadBlob(id) {
    var r = findResource(id);
    if (!r) throw new Error('资料不存在');
    var res = await cloud.storage.download(r.file_path);
    if (res.error || !res.data) throw new Error(errMessage(res.error, '文件读取失败'));
    return { resource: r, blob: res.data };
  }

  async function openPreview(id) {
    if (!state.session) { toast('请先登录后再预览资料', 'err'); openLogin(); return; }
    showModal(modalHead('在线预览') + '<div class="modal-body"><div class="loading-block"><div class="spinner"></div><p>正在读取文件…</p></div></div>', true, 'modal-preview');
    try {
      var loaded = await loadBlob(id);
      var r = loaded.resource, blob = loaded.blob;
      var ext = getExt(r.file_name);
      var body = '';
      var newTab = ''; // 手机端内嵌预览受限时的兜底入口
      if (ext === 'pdf') {
        var url = URL.createObjectURL(blob);
        state.objectUrls.push(url);
        body = '<iframe class="pdf-frame" src="' + url + '#toolbar=1&view=FitH"></iframe>';
        newTab = url;
      } else if (ext === 'docx') {
        body = '<div id="docx-view" class="preview-scroll"></div>';
      } else if (['xls', 'xlsx', 'csv'].indexOf(ext) >= 0) {
        body = '<div id="sheet-view" class="preview-scroll"></div>';
      } else if (ext === 'md') {
        state.previewText = await blob.text();
        state.previewId = r.id;
        body = '<div id="md-view" class="preview-scroll md-body"></div>';
      } else if (['txt'].indexOf(ext) >= 0) {
        body = '<pre id="text-view" class="preview-scroll"></pre>';
      } else if (EXTS.image.indexOf(ext) >= 0) {
        var imgUrl = URL.createObjectURL(blob);
        state.objectUrls.push(imgUrl);
        body = '<div class="preview-scroll"><img src="' + imgUrl + '" alt="' + esc(r.title) + '" /></div>';
        newTab = imgUrl;
      } else if (EXTS.zip.indexOf(ext) >= 0) {
        body = '<div id="zip-view" class="preview-scroll"></div>';
      } else {
        body = '<div class="empty"><div class="big">📄</div><h3>该格式暂不支持在线预览</h3><p>请点击右下角“下载文件”后用本地软件打开。</p></div>';
      }
      var quizBtn = (ext === 'md' && parseQuiz(state.previewText).length) ?
        '<button class="btn btn-amber" data-action="quiz-from-preview">开始刷题</button>' : '';
      showModal(modalHead('在线预览 · ' + r.title) +
        '<div class="modal-body"><p class="preview-title">' + esc(r.file_name) + ' <span class="muted small">(' + esc(formatSize(r.file_size)) + ')</span>' +
        (newTab ? ' <a class="preview-open-new" href="' + newTab + '" target="_blank" rel="noopener">新窗口打开 ↗</a>' : '') + '</p>' + body + '</div>' +
        '<div class="modal-foot">' + quizBtn + '<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="download" data-id="' + esc(r.id) + '">下载文件</button></div>', true, 'modal-preview');

      var arrayBuffer = null;
      if (['docx', 'xlsx', 'xls', 'csv'].indexOf(ext) >= 0 || EXTS.zip.indexOf(ext) >= 0) arrayBuffer = await blob.arrayBuffer();
      if (ext === 'docx') {
        if (!window.JSZip || !window.JSZip.loadAsync) throw new Error('Word 预览所需的解压组件未加载，请强制刷新页面（Ctrl+F5）后重试');
        if (!window.docx || !window.docx.renderAsync) throw new Error('Word 预览组件未加载，请强制刷新页面（Ctrl+F5）后重试');
        await window.docx.renderAsync(arrayBuffer, document.getElementById('docx-view'), null, {});
      } else if (['xls', 'xlsx', 'csv'].indexOf(ext) >= 0) {
        if (!window.XLSX) throw new Error('表格预览组件未加载，请检查网络');
        var wb = window.XLSX.read(new Uint8Array(arrayBuffer), { type: 'array' });
        var html = window.XLSX.utils.sheet_to_html(wb.Sheets[wb.SheetNames[0]]);
        var m = html.match(/<table[\s\S]*<\/table>/i);
        // 安全：sheet_to_html 会把单元格原值写进 data-v 等属性，攻击者可塞
        // "><img src=x onerror=...><!-- 安全提示：此处存在安全风险，已用占位符替代；实际使用时请替换为你自己的内容 --> 做存储型 XSS。必须过 DOMPurify。
        var tableHtml = m ? m[0] : html;
        if (window.DOMPurify) tableHtml = window.DOMPurify.sanitize(tableHtml, { USE_PROFILES: { html: true } });
        else tableHtml = esc(tableHtml);
        document.getElementById('sheet-view').innerHTML = '<p class="small muted">工作表：' + esc(wb.SheetNames[0]) + '</p>' + tableHtml;
      } else if (ext === 'md') {
        var raw = stripFrontMatter(state.previewText);
        var clean = window.DOMPurify ? window.DOMPurify.sanitize(window.marked ? window.marked.parse(raw) : '<pre>' + esc(raw) + '</pre>') : esc(raw);
        document.getElementById('md-view').innerHTML = clean;
      } else if (ext === 'txt') {
        document.getElementById('text-view').textContent = await blob.text();
      } else if (EXTS.zip.indexOf(ext) >= 0) {
        if (!window.JSZip) throw new Error('压缩包预览组件未加载，请检查网络');
        var zip = await window.JSZip.loadAsync(arrayBuffer);
        var names = Object.keys(zip.files).filter(function (n) { return !zip.files[n].dir; });
        document.getElementById('zip-view').innerHTML = '<p class="small muted">压缩包内共 ' + names.length + ' 个文件：</p><ul class="doc-file-list">' +
          names.slice(0, 300).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
      }
    } catch (e) {
      showModal(modalHead('预览失败') + '<div class="modal-body"><div class="empty"><div class="big">!</div><h3>无法预览该文件</h3><p>' + esc(e.message || '未知错误') + '</p></div></div>' +
        '<div class="modal-foot"><button class="btn" data-action="close-modal">关闭</button></div>', true);
    }
  }

  async function openQuiz(id) {
    if (!state.session) { toast('请先登录后再刷题', 'err'); openLogin(); return; }
    try {
      var loaded = await loadBlob(id);
      if (getExt(loaded.resource.file_name) !== 'md') { toast('该文件不是 Markdown 格式，无法刷题', 'err'); return; }
      var text = await loaded.blob.text();
      var items = parseQuiz(text);
      if (!items.length) { toast('未检测到题目（需包含 ## mcqs 或 ## flashcards）', 'err'); openPreview(id); return; }
      state.quiz = { title: loaded.resource.title, items: items, index: 0, selected: [], revealed: false, correctCount: 0 };
      renderQuiz();
    } catch (e) { toast('刷题加载失败：' + (e.message || '请重试'), 'err'); }
  }

  function renderQuiz() {
    var q = state.quiz;
    if (!q) return;
    if (q.index >= q.items.length) {
      showModal(modalHead('刷题完成 · ' + q.title) +
        '<div class="modal-body"><div class="empty"><div class="big">🎉</div><h3>已完成 ' + q.items.length + ' 题</h3>' +
        '<p>选择题答对 ' + q.correctCount + ' 题 · 问答卡 ' + (q.items.length - q.items.filter(function (i) { return i.type === 'mcq'; }).length) + ' 张</p></div></div>' +
        '<div class="modal-foot"><button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="quiz-restart">再练一次</button></div>', true);
      return;
    }
    var item = q.items[q.index];
    var html = '<div class="quiz-head"><span class="quiz-type">' + (item.type === 'mcq' ? '选择题' : '问答卡') + '</span>' +
      '<span class="muted small">第 ' + (q.index + 1) + ' / ' + q.items.length + ' 题 · 已答对 ' + q.correctCount + '</span></div>' +
      '<div class="quiz-q">' + esc(item.q) + '</div>';
    if (item.type === 'mcq') {
      html += '<div class="quiz-options">' + item.options.map(function (opt, i) {
        var cls = 'quiz-opt' + (q.selected.indexOf(i) >= 0 ? ' selected' : '');
        if (q.revealed) {
          if (item.correct.indexOf(i) >= 0) cls += ' correct';
          else if (q.selected.indexOf(i) >= 0) cls += ' wrong';
        }
        return '<button class="' + cls + '" data-action="quiz-option" data-i="' + i + '">' + String.fromCharCode(65 + i) + '. ' + esc(opt) + '</button>';
      }).join('') + '</div>';
      if (q.revealed) {
        var right = q.selected.length === item.correct.length && q.selected.every(function (i) { return item.correct.indexOf(i) >= 0; });
        html += '<div class="quiz-feedback ' + (right ? 'ok' : 'no') + '">' + (right ? '✓ 回答正确' : '✗ 回答错误，正确答案已标绿') + '</div>';
        var wb = q.wbItems && q.wbItems[q.index];
        if (wb) {
          var need = window.WrongBook ? (window.WrongBook.MASTER_STREAK || 2) : 2;
          var streak = Number(wb.streak) || 0;
          if (right) {
            html += '<div class="quiz-wb-note">' + (wb.mastered
              ? '已连续答对 ' + streak + ' 次，这题已移出错题本。'
              : '已连续答对 ' + streak + '/' + need + ' 次，再连对 ' + (need - streak) + ' 次就会移出错题本。') + '</div>';
          } else {
            html += '<div class="quiz-wb-note">已收进错题本（累计错 ' + (Number(wb.wrong) || 1) + ' 次）· <a href="wrong.html">去错题本看看</a></div>';
          }
        }
      }
    } else {
      html += q.revealed ? '<div class="quiz-answer">' + esc(item.answer) + '</div>' : '<p class="muted">先自己想一想，再点“显示答案”。</p>';
    }
    var buttons = item.type === 'mcq' ?
      (q.revealed ? '' : '<button class="btn btn-primary" data-action="quiz-submit">提交答案</button>') :
      (q.revealed ? '' : '<button class="btn btn-primary" data-action="quiz-reveal">显示答案</button>');
    buttons += '<button class="btn" data-action="quiz-next">' + (q.revealed ? '下一题' : '跳过') + '</button>' +
      '<button class="btn" data-action="close-modal">关闭</button>';
    showModal(modalHead('刷题 · ' + q.title) + '<div class="modal-body">' + html + '</div><div class="modal-foot">' + buttons + '</div>', true);
  }

  async function downloadFile(id) {
    // 下载与答题对所有访问者开放，不需要登录
    toast('正在准备下载…');
    try {
      var loaded = await loadBlob(id);
      var url = URL.createObjectURL(loaded.blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = loaded.resource.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    } catch (e) {
      var msg = e.message || '请稍后重试';
      if (!state.session && /Bucket not found|Credentials missing|STORAGE_/i.test(msg)) {
        msg = '当前云服务暂不支持匿名下载，请登录后重试';
      }
      toast('下载失败：' + msg, 'err');
    }
  }

  async function deleteResource(id) {
    var r = findResource(id);
    if (!r) return;
    if (!canManage(r)) { toast('你只能删除自己上传的资料', 'err'); return; }
    if (!confirm('确定删除资料「' + r.title + '」吗？此操作不可恢复。')) return;
    var d = await cloud.database.from('resources').delete().eq('id', id).select();
    if (d.error || !d.data || !d.data.length) { toast('删除失败：' + errMessage(d.error, '没有权限'), 'err'); return; }
    var rem = await cloud.storage.remove([r.file_path]);
    if (rem.error) toast('记录已删除，但文件清理失败：' + errMessage(rem.error), 'err');
    else toast('资料已删除', 'ok');
    await loadResources();
    render();
  }

  // ---------- 管理员授权 ----------

  async function setAdmin(userId, email) {
    if (!state.isAdmin) { toast('只有管理员可以进行授权', 'err'); return; }
    if (!userId) { toast('缺少用户标识，请让对方先登录一次本站', 'err'); return; }
    var r = await cloud.database.from('admins').insert({ user_id: String(userId), email: email || null }).select();
    if (r.error) {
      var code = (r.error && (r.error.code || r.error.detail)) || '';
      toast(/23505|duplicate/i.test(String(code)) ? '该账号已经是管理员了' : '设置失败：' + errMessage(r.error), 'err');
      return;
    }
    toast('已设为管理员', 'ok');
    await resolveAdmin();
    await loadAdminInsights();
    render();
  }

  async function unsetAdmin(userId, email) {
    if (!state.isAdmin) { toast('只有管理员可以进行授权', 'err'); return; }
    if (String(userId) === currentUserId()) { toast('不能取消自己的管理员身份', 'err'); return; }
    if ((state.admins || []).length <= 1) { toast('至少要保留一位管理员', 'err'); return; }
    if (!confirm('确定取消「' + (email || userId) + '」的管理员身份吗？')) return;
    var r = await cloud.database.from('admins').delete().eq('user_id', String(userId)).select();
    if (r.error || !r.data || !r.data.length) { toast('取消失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    toast('已取消管理员身份', 'ok');
    await resolveAdmin();
    await loadAdminInsights();
    render();
  }

  async function addAdminByEmail(email) {
    var v = String(email || '').trim();
    if (!v) { toast('请填写邮箱', 'err'); return; }
    var target = (state.adminUsers || []).filter(function (p) {
      return String(p.email || '').toLowerCase() === v.toLowerCase();
    })[0];
    if (!target) {
      toast('站内没有该邮箱的账号记录，请让对方先登录一次本站', 'err');
      return;
    }
    if (target.user_id === currentUserId()) { toast('你自己已经是管理员了', 'err'); return; }
    await setAdmin(target.user_id, target.email || v);
  }

  // ---------- 移动端导航折叠 ----------
  function setNavOpen(open) {
    var nav = document.getElementById('main-nav');
    var btn = document.getElementById('nav-toggle');
    if (!nav || !btn) return;
    nav.classList.toggle('open', !!open);
    btn.classList.toggle('open', !!open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '✕' : '☰';
    btn.setAttribute('aria-label', open ? '收起导航菜单' : '展开导航菜单');
  }
  function closeNav() { setNavOpen(false); }

  // 桌面端不需要折叠状态；从小屏放大回桌面时清掉
  window.addEventListener('resize', function () {
    if (window.innerWidth > 760) setNavOpen(false);
  });

  // ---------- 事件 ----------

  // 点击菜单外的空白处收起（仅小屏生效，桌面端 nav 常显无所谓）
  document.addEventListener('click', function (e) {
    var nav = document.getElementById('main-nav');
    if (!nav || !nav.classList.contains('open')) return;
    if (nav.contains(e.target) || (e.target.closest && e.target.closest('#nav-toggle'))) return;
    setNavOpen(false);
  });

  // 改「资料类型」时联动刷新可选文件夹，避免把资料放进不匹配的栏目
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || t.name !== 'doc_type') return;
    var form = t.closest ? t.closest('form[data-form="resource"]') : null;
    if (!form) return;
    var sel = form.querySelector('select[name="folder_id"]');
    if (!sel) return;
    var keep = sel.value;
    sel.innerHTML = folderSelectHtml(keep, function (f) {
      return !f.doc_type || f.doc_type === t.value;
    }, '根目录（不放入文件夹）');
  });

  document.addEventListener('click', async function (e) {
    // 批量整理模式下，点卡片空白处即可勾选 / 取消
    if (state.select) {
      var pc = e.target.closest && e.target.closest('[data-rid]');
      if (pc && !e.target.closest('button, a, input, label')) { togglePick(pc.dataset.rid); return; }
    }
    // 点面板外面就收起友情链接
    if (state.linksOpen && e.target.closest &&
        !e.target.closest('#links-panel-root') && !e.target.closest('[data-action="toggle-links"]')) {
      closeLinks();
    }
    // 点了某个友链：新标签页打开的同时把面板收起
    if (state.linksOpen && e.target.closest && e.target.closest('.link-main')) {
      state.linksOpen = false;
      renderLinksPanel();
      return;
    }
    var el = e.target.closest('[data-action]');
    if (!el) { closeCardMenus(); closePops(); return; }
    var action = el.dataset.action;
    if (action === 'pop') {
      var pid = el.dataset.pop;
      var pmenu = pid ? document.getElementById(pid) : null;
      var wasOpen = !!pmenu && pmenu.classList.contains('open');
      closePops();
      if (pmenu && !wasOpen) openPop(el, pmenu);
      return;
    }
    if (action === 'card-menu') {
      var menu = el.parentNode.querySelector('.card-menu');
      var willOpen = !!menu && !menu.classList.contains('open');
      closeCardMenus();
      if (willOpen) { menu.classList.add('open'); el.setAttribute('aria-expanded', 'true'); }
      return;
    }
    closeCardMenus();
    closePops();
    if (action !== 'toggle-nav' && el.closest('#main-nav')) closeNav();
    if (action === 'backdrop') { if (e.target === el) closeModal(); return; }
    if (action === 'close-modal') { closeModal(); return; }
    if (action === 'toggle-nav') { var nv = document.getElementById('main-nav'); setNavOpen(!(nv && nv.classList.contains('open'))); return; }
    if (action === 'toggle-links') {
      state.linksOpen = !state.linksOpen;
      if (state.linksOpen) closeNav();
      renderLinksPanel();
      return;
    }
    if (action === 'open-links-panel') { state.linksOpen = true; render(); return; }
    if (action === 'link-new') { openLinkForm(null); return; }
    if (action === 'link-edit') { openLinkForm(el.dataset.id); return; }
    if (action === 'link-delete') { await deleteLink(el.dataset.id); return; }
    if (action === 'link-top') { await moveLink(el.dataset.id, 'top'); return; }
    if (action === 'link-up') { await moveLink(el.dataset.id, 'up'); return; }
    if (action === 'link-down') { await moveLink(el.dataset.id, 'down'); return; }
    if (action === 'go') { state.view = el.dataset.view; state.keyword = ''; state.grade = '大一'; state.subject = '全部'; state.folderId = null; state.select = false; state.picked = {}; closeNav(); syncSearchInput(); render(); return; }
    if (action === 'clear-search') { state.keyword = ''; state.select = false; state.picked = {}; syncSearchInput(); render(); return; }
    if (action === 'batch-toggle') { setSelectMode(!state.select); return; }
    if (action === 'batch-exit') { setSelectMode(false); return; }
    if (action === 'pick-all') {
      var vids = state.visibleIds || [];
      if (vids.length && pickedIds().length === vids.length) state.picked = {};
      else { var pm = {}; vids.forEach(function (i) { pm[i] = true; }); state.picked = pm; }
      render();
      return;
    }
    if (action === 'batch-move') { openBatchMoveModal(); return; }
    if (action === 'batch-root') { await batchToRoot(); return; }
    if (action === 'pin-folder') { await reorderFolder(el.dataset.id, 'top'); return; }
    if (action === 'up-folder') { await reorderFolder(el.dataset.id, 'up'); return; }
    if (action === 'down-folder') { await reorderFolder(el.dataset.id, 'down'); return; }
    if (action === 'clean-empty-folders') { await cleanEmptyFolders(); return; }
    if (action === 'login') { openLogin(); return; }
    if (action === 'auth-tab') { switchAuthTab(el.dataset.tab); return; }
    if (action === 'send-otp') { await sendOtp(); return; }
    if (action === 'do-auth') { await doAuth(); return; }
    if (action === 'do-login') { await doAuth(); return; }
    if (action === 'signout') { await signOut(); return; }
    if (action === 'grade') { state.grade = el.dataset.name; state.subject = '全部'; state.folderId = null; render(); return; }
    if (action === 'subject') { state.subject = el.dataset.name; state.folderId = null; render(); return; }
    if (action === 'new-folder') { openFolderForm(null); return; }
    if (action === 'open-folder') { state.folderId = el.dataset.id; render(); return; }
    if (action === 'folder-root') { state.folderId = null; render(); return; }
    if (action === 'rename-folder') { openFolderForm(el.dataset.id); return; }
    if (action === 'delete-folder') { await deleteFolder(el.dataset.id); return; }
    if (action === 'move-resource') { openMoveModal(el.dataset.id); return; }
    if (action === 'preview') { await openPreview(el.dataset.id); return; }
    if (action === 'download') { await downloadFile(el.dataset.id); return; }
    if (action === 'quiz') { await openQuiz(el.dataset.id); return; }
    if (action === 'quiz-from-preview') {
      if (state.previewText) {
        var items = parseQuiz(state.previewText);
        if (items.length) {
          var srcRes = findResource(state.previewId);
          state.quiz = {
            title: '刷题练习', items: items, index: 0, selected: [], revealed: false, correctCount: 0,
            resourceId: srcRes ? srcRes.id : '', wbItems: {}
          };
          renderQuiz();
        }
      }
      return;
    }
    if (action === 'quiz-option') {
      var q = state.quiz;
      if (!q || q.revealed || q.items[q.index].type !== 'mcq') return;
      var i = Number(el.dataset.i);
      var pos = q.selected.indexOf(i);
      if (pos >= 0) q.selected.splice(pos, 1); else q.selected.push(i);
      renderQuiz();
      return;
    }
    if (action === 'quiz-submit') {
      var q2 = state.quiz;
      if (!q2) return;
      var it = q2.items[q2.index];
      var right = q2.selected.length === it.correct.length && q2.selected.every(function (i) { return it.correct.indexOf(i) >= 0; });
      if (right) q2.correctCount++;
      q2.wbItems = q2.wbItems || {};
      q2.wbItems[q2.index] = recordInlineAnswer(it, q2.selected, right);
      q2.revealed = true;
      renderQuiz();
      return;
    }
    if (action === 'quiz-reveal') { if (state.quiz) { state.quiz.revealed = true; renderQuiz(); } return; }
    if (action === 'quiz-next') {
      if (state.quiz) {
        if (!state.quiz.revealed && state.quiz.items[state.quiz.index].type === 'mcq') {
          var cur = state.quiz.items[state.quiz.index];
          var ok = state.quiz.selected.length === cur.correct.length && state.quiz.selected.every(function (i) { return cur.correct.indexOf(i) >= 0; });
          if (ok) state.quiz.correctCount++;
        }
        state.quiz.index++;
        state.quiz.selected = [];
        state.quiz.revealed = false;
        renderQuiz();
      }
      return;
    }
    if (action === 'quiz-restart') {
      if (state.quiz) {
        state.quiz.index = 0; state.quiz.selected = []; state.quiz.revealed = false; state.quiz.correctCount = 0;
        renderQuiz();
      }
      return;
    }
    if (action === 'admin-tab') {
      state.adminTab = el.dataset.tab;
      if (state.adminTab === 'visits' || state.adminTab === 'users') await loadAdminInsights();
      render();
      return;
    }
    if (action === 'help-tab') {
      state.helpTab = el.dataset.tab;
      state.view = 'help';
      render();
      var tabsEl = document.querySelector('.help-tabs');
      if (tabsEl && tabsEl.getBoundingClientRect().top < 0) tabsEl.scrollIntoView({ block: 'start' });
      return;
    }
    if (action === 'view-mode') {
      state.viewMode = el.dataset.mode === 'list' ? 'list' : 'grid';
      saveViewMode(state.viewMode);
      render();
      return;
    }
    if (action === 'set-admin') { await setAdmin(el.dataset.id, el.dataset.email); return; }
    if (action === 'unset-admin') { await unsetAdmin(el.dataset.id, el.dataset.email); return; }
    if (action === 'feedback') { openFeedbackForm(); return; }
    if (action === 'feedback-delete') {
      if (!state.isAdmin) { toast('只有管理员可以删除反馈', 'err'); return; }
      if (!confirm('确定删除这条反馈吗？')) return;
      var dfd = await cloud.database.from('feedbacks').delete().eq('id', el.dataset.id).select();
      if (dfd.error || !dfd.data || !dfd.data.length) toast('删除失败：' + errMessage(dfd.error, '没有权限'), 'err');
      else { toast('反馈已删除', 'ok'); await loadFeedbacks(); render(); }
      return;
    }
    if (action === 'feedback-reply') {
      if (!state.isAdmin) { toast('只有管理员可以回复反馈', 'err'); return; }
      var rf = state.feedbacks.find(function (f) { return String(f.id) === String(el.dataset.id); });
      var reply = window.prompt('回复内容（会记录在这条反馈里）：', rf && rf.reply ? rf.reply : '');
      if (reply === null) return;
      var ur = await cloud.database.from('feedbacks').update({
        reply: reply.trim().slice(0, 1000), status: reply.trim() ? '已处理' : '待处理', updated_at: new Date().toISOString()
      }).eq('id', el.dataset.id).select();
      if (ur.error || !ur.data || !ur.data.length) toast('保存失败：' + errMessage(ur.error, '没有权限'), 'err');
      else { toast('回复已保存', 'ok'); await loadFeedbacks(); render(); }
      return;
    }
    if (action === 'new-resource') {
      if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
      if (!state.isAdmin) { toast('资料由管理员统一上传维护，如需补充请提交「反馈建议」', 'err'); return; }
      openResourceForm(null);
      return;
    }
    if (action === 'edit-resource') {
      var toEdit = findResource(el.dataset.id);
      if (!canManage(toEdit)) { toast('你只能编辑自己上传的资料', 'err'); return; }
      openResourceForm(el.dataset.id);
      return;
    }
    if (action === 'delete-resource') { await deleteResource(el.dataset.id); return; }
    if (action === 'new-announcement') {
      if (!state.isAdmin) { toast('只有管理员可以发布公告', 'err'); return; }
      openAnnouncementForm(null); return;
    }
    if (action === 'edit-announcement') {
      if (!state.isAdmin) { toast('只有管理员可以编辑公告', 'err'); return; }
      openAnnouncementForm(el.dataset.id); return;
    }
    if (action === 'delete-announcement') {
      if (!state.isAdmin) { toast('只有管理员可以删除公告', 'err'); return; }
      if (!confirm('确定删除这条公告吗？')) return;
      var da = await cloud.database.from('announcements').delete().eq('id', el.dataset.id).select();
      if (da.error || !da.data || !da.data.length) toast('删除失败：' + errMessage(da.error, '没有权限'), 'err');
      else { toast('公告已删除', 'ok'); await loadAnnouncements(); render(); }
      return;
    }
    if (action === 'delete-subject') {
      if (!state.isAdmin) { toast('只有管理员可以维护科目', 'err'); return; }
      var used = state.resources.some(function (r) { return r.subject === el.dataset.name && r.grade === el.dataset.grade; });
      if (used) { toast('该科目下还有资料，请先修改这些资料的科目', 'err'); return; }
      if (!confirm('确定删除科目「' + el.dataset.name + '」吗？')) return;
      var ds = await cloud.database.from('subjects').delete().eq('id', el.dataset.id).select();
      if (ds.error || !ds.data || !ds.data.length) toast('删除失败：' + errMessage(ds.error, '没有权限'), 'err');
      else { toast('科目已删除', 'ok'); await loadSubjects(); render(); }
      return;
    }
  });

  // 批量整理的勾选框
  document.addEventListener('change', async function (e) {
    var t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.pick !== undefined) { togglePick(t.dataset.pick); return; }
    if (t.dataset.fbStatus !== undefined) {
      if (!state.isAdmin) { toast('只有管理员可以处理反馈', 'err'); return; }
      var status = String(t.value || '');
      if (FEEDBACK_STATUS.indexOf(status) < 0) return;
      var ru = await cloud.database.from('feedbacks').update({
        status: status, updated_at: new Date().toISOString()
      }).eq('id', t.dataset.fbStatus).select();
      if (ru.error || !ru.data || !ru.data.length) toast('更新失败：' + errMessage(ru.error, '没有权限'), 'err');
      else { toast('状态已更新', 'ok'); await loadFeedbacks(); render(); }
    }
  });

  // ---------- 拖拽归档 ----------
  var dragId = null;

  function clearDropHover() {
    Array.prototype.forEach.call(document.querySelectorAll('.drop-hover'), function (el) {
      el.classList.remove('drop-hover');
    });
  }

  function dropTargetOf(node) {
    if (!node || !node.closest) return null;
    return node.closest('[data-drop-folder], [data-drop-root]');
  }

  function resetDragState() {
    dragId = null;
    document.body.classList.remove('is-dragging');
    clearDropHover();
    Array.prototype.forEach.call(document.querySelectorAll('.dragging'), function (el) { el.classList.remove('dragging'); });
  }

  document.addEventListener('dragstart', function (e) {
    if (state.select) return;
    if (e.target.closest && e.target.closest('a, button, input')) return;
    var card = e.target.closest && e.target.closest('[data-drag-id]');
    if (!card) return;
    dragId = card.dataset.dragId;
    card.classList.add('dragging');
    document.body.classList.add('is-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragId); } catch (err) { }
    }
  });

  document.addEventListener('dragend', function () {
    if (dragId) resetDragState();
  });

  document.addEventListener('dragover', function (e) {
    if (!dragId) return;
    var t = dropTargetOf(e.target);
    if (!t) { clearDropHover(); return; }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (!t.classList.contains('drop-hover')) { clearDropHover(); t.classList.add('drop-hover'); }
  });

  document.addEventListener('dragleave', function (e) {
    if (!dragId) return;
    var t = dropTargetOf(e.target);
    if (t && !t.contains(e.relatedTarget)) t.classList.remove('drop-hover');
  });

  document.addEventListener('drop', async function (e) {
    if (!dragId) return;
    var t = dropTargetOf(e.target);
    if (!t) return;
    e.preventDefault();
    var id = dragId;
    resetDragState();
    var r = findResource(id);
    if (!r) return;
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    if (!canManage(r)) { toast('只能整理自己上传的资料', 'err'); return; }
    var target = t.dataset.dropFolder ? String(t.dataset.dropFolder) : '';
    if (String(r.folder_id || '') === target) { toast('它已经在这里了', 'err'); return; }
    var res = await moveResourcesTo([id], target);
    render();
    if (res.ok) {
      var f = folderById(target);
      toast(target ? '已归档到「' + f.name + '」' : '已移出文件夹，回到根目录', 'ok');
    } else {
      toast('归档失败：没有权限', 'err');
    }
  });

  document.addEventListener('submit', async function (e) {
    var form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    if (form.dataset.form === 'feedback') await submitFeedbackForm(form);
    else if (form.dataset.form === 'resource') await submitResourceForm(form);
    else if (form.dataset.form === 'folder') await submitFolderForm(form);
    else if (form.dataset.form === 'move') await submitMoveForm(form);
    else if (form.dataset.form === 'batch-move') await submitBatchMove(form);
    else if (form.dataset.form === 'announcement') {
      if (!state.isAdmin) { toast('只有管理员可以发布公告', 'err'); return; }
      await submitAnnouncementForm(form);
    }
    else if (form.dataset.form === 'link') await submitLinkForm(form);
    else if (form.dataset.form === 'link-add') await submitLinkQuickAdd(form);
    else if (form.dataset.form === 'admin-add') {
      if (!state.isAdmin) { toast('只有管理员可以授权', 'err'); return; }
      var emInput = form.querySelector('[name="email"]');
      var em = emInput ? emInput.value : '';
      await addAdminByEmail(em);
      if (emInput) emInput.value = '';
    }
    else if (form.dataset.form === 'subject-add') {
      if (!state.isAdmin) { toast('只有管理员可以维护科目', 'err'); return; }
      var grade = form.querySelector('[name="grade"]').value;
      var input = form.querySelector('[name="name"]');
      var name = input.value.trim();
      if (!name) return;
      var r = await cloud.database.from('subjects').insert({ grade: grade, name: name, sort_order: 90 }).select();
      if (r.error) { toast('添加失败：' + errMessage(r.error), 'err'); return; }
      input.value = '';
      toast('科目已添加', 'ok');
      await loadSubjects();
      render();
    }
  });

  var searchTimer = null;
  function syncSearchInput() {
    var el = document.getElementById('global-search');
    if (el && el.value !== state.keyword) el.value = state.keyword;
    var clearBtn = document.getElementById('global-search-clear');
    if (clearBtn) clearBtn.style.display = state.keyword ? '' : 'none';
  }

  document.addEventListener('change', function (e) {
    if (e.target && e.target.type === 'file') {
      var f = e.target.files && e.target.files[0];
      var warn = document.getElementById('file-size-warn');
      if (!warn) return;
      if (f && f.size > MAX_UPLOAD_BYTES) {
        warn.textContent = '⚠ ' + f.name + ' 为 ' + formatSize(f.size) + '，超过上限 ' + MAX_UPLOAD_MB + ' MB，无法上传';
        warn.classList.add('show');
      } else {
        warn.textContent = f ? '已选择：' + f.name + '（' + formatSize(f.size) + '）' : '';
        warn.classList.remove('show');
      }
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'global-search') {
      state.keyword = e.target.value;
      // 检索会切到结果页，退出批量整理模式，避免出现勾选框却没有操作栏
      state.select = false;
      state.picked = {};
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { syncSearchInput(); render(); }, 180);
      return;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (state.linksOpen) { closeLinks(); return; }
    if (document.querySelector('.pop-menu.open')) { closePops(); return; }
    if (document.querySelector('.card-menu.open')) { closeCardMenus(); return; }
    var nav = document.getElementById('main-nav');
    if (nav && nav.classList.contains('open')) { setNavOpen(false); return; }
    if (document.activeElement && document.activeElement.id === 'global-search') {
      state.keyword = '';
      syncSearchInput();
      render();
    }
  });

  (function bindSearchClear() {
    var btn = document.getElementById('global-search-clear');
    if (btn) btn.style.display = 'none';
  })();

  (async function init() {
    try {
      var r = await cloud.auth.getSession();
      state.session = r.data || null;
      var hash = (location.hash || '').replace(/^#/, '');
      if (['papers', 'notes', 'library', 'help', 'guide', 'disclaimer', 'manual', 'admin'].indexOf(hash) >= 0) state.view = hash;
      await reloadAll();
      trackPresence();
    } catch (e) {
      appRoot.innerHTML = '<div class="empty"><div class="big">!</div><h3>初始化失败</h3><p>' + esc(e.message || '请刷新页面重试') + '</p></div>';
    }
  })();
})();
