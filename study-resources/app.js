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
  var cloud = window.AppAuth && window.AppAuth.cloud ? window.AppAuth.cloud : WorkBuddyCloud.createWorkBuddyCloud({
    endpoint: cfg.endpoint,
    oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
    publishableKey: cfg.publishableKey
  });
  if (window.WrongBook && window.WrongBook.attachCloud) window.WrongBook.attachCloud(cloud);
  var APP_VERSION = cfg.version || '1';
  var SHARE_CODE = cfg.shareCode || '';
  var PRIVATE_QUOTA = Number(cfg.privateFileQuota) || 20;

  var GRADES = ['大一', '大二', '大三', '通用'];
  var DOC_TYPES = ['历年题', '学习笔记', '其他资料'];
  var MAX_UPLOAD_MB = 50;
  var MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

  var state = {
    session: null,
    role: '',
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
    roles: [],
    privateFiles: [],
    myFileFilter: 'all',
    reviewFiles: [],
    visits: [],
    visitStats: null,
    grade: '全部',
    subject: '全部',
    keyword: '',
    quiz: null,
    previewText: '',
    previewId: '',
    select: false,
    picked: {},
    visibleIds: [],
    profileQuota: 0,
    myAvatar: '',
    myName: '',
    avatarUrls: {},
    uploadLogs: [],
    quotaRequests: [],
    proposals: [],
    myFavs: [],
    favGroups: [],
    favFilter: 'all',
    myBirthday: '',
    myGrade: '',
    myMajor: '',
    notifications: [],
    notifyFilter: 'all',
    notifyRecipients: [],
    notifySent: [],
    notifyScope: 'all'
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

  // 权限统一按角色判断：admin / manager 可编辑内容，普通用户只读
  // （不再保留「资料所有者可编辑自己的内容」这一特例）
  function canEdit() { return state.role === 'admin' || state.role === 'manager'; }
  function isAdmin() { return state.role === 'admin'; }
  function roleLabel() {
    if (state.role === 'admin') return '管理员';
    if (state.role === 'manager') return '学生会';
    return '';
  }
  function canManage() { return canEdit(); }

  // 站内链接统一补分享码
  function shareLink(path) {
    if (!SHARE_CODE) return path;
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(SHARE_CODE);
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
    // 反馈表仅 admin / manager 可读（RLS），普通用户直接置空
    if (!canEdit()) { state.feedbacks = []; return; }
    var r = await cloud.database.from('feedbacks').select('*').order('created_at', { ascending: false });
    state.feedbacks = r.error ? [] : (r.data || []);
  }

  // 角色真相在数据库 roles 表：这里只读取，不做任何本地推断
  async function resolveRole() {
    state.role = '';
    if (!state.session || !window.AppAuth) return;
    var r = await window.AppAuth.refresh();
    state.role = (r && r.role) || '';
    if (r && r.session) state.session = r.session;
  }

  async function reloadAll() {
    await loadSubjects();
    await loadResources();
    await loadFolders();
    await loadAnnouncements();
    await loadLinks();
    await resolveRole();
    await loadFeedbacks();
    await loadMyFiles();
    await loadReviewQueue();
    await loadMyProfile();
    await loadMyFavorites();
    await loadAdminInsights();
    await loadStaffInsights();
    await loadMyNotifications();
    await loadNotifyRecipients();
    await loadNotifySent();
    await loadAvatarUrls();
    render();
  }

  // 我的私密文件（仅本人可见；RLS 保证别人读不到）
  async function loadMyFiles() {
    if (!state.session) { state.privateFiles = []; return; }
    try {
      var r = await cloud.database.from('private_files').select('*')
        .eq('owner_id', String(state.session.user.id)).order('created_at', { ascending: false });
      state.privateFiles = r.error ? [] : (r.data || []);
    } catch (e) { state.privateFiles = []; }
  }

  // 待审核贡献（仅 admin / manager；RLS 允许维护者读全部私密文件行）
  async function loadReviewQueue() {
    if (!canEdit()) { state.reviewFiles = []; return; }
    try {
      var r = await cloud.database.from('private_files').select('*')
        .order('updated_at', { ascending: false });
      var rows = r.error ? [] : (r.data || []);
      // 不用 .in()：老版本 SDK 未实现该过滤器，本地筛更稳
      state.reviewFiles = rows.filter(function (f) {
        return f.share_status === 'pending' || f.share_status === 'rejected';
      });
    } catch (e) { state.reviewFiles = []; }
  }

  // 仅管理员可见的数据：访问统计、最近访问、用户与角色
  async function loadAdminInsights() {
    if (!isAdmin()) {
      state.visits = []; state.visitStats = null; state.adminUsers = []; state.roles = [];
      return;
    }
    var st = await cloud.database.rpc('visit_stats');
    var stats = st.error ? null : st.data;
    if (Array.isArray(stats)) stats = stats[0] || null;
    state.visitStats = stats || null;

    var rv = await cloud.database.rpc('recent_visits', { max_rows: 200 });
    state.visits = (!rv.error && Array.isArray(rv.data)) ? rv.data : [];

    var ro = await cloud.database.from('roles').select('*');
    state.roles = ro.error ? [] : (ro.data || []);

    var pf = await cloud.database.from('profiles').select('*').order('last_seen_at', { ascending: false });
    state.adminUsers = pf.error ? [] : (pf.data || []);
  }

  // 读取当前用户资料：配额、昵称与头像路径
  async function loadMyProfile() {
    if (!state.session) return;
    var r = await cloud.database.from('profiles').select('*').eq('user_id', String(state.session.user.id));
    var p = (!r.error && r.data && r.data[0]) || null;
    state.profileQuota = p ? Number(p.private_quota || 0) : 0;
    state.myAvatar = p ? String(p.avatar_url || '') : '';
    state.myName = p ? String(p.display_name || '') : '';
    state.myBirthday = p ? String(p.birthday || '').slice(0, 10) : '';
    state.myGrade = p ? String(p.grade || '') : '';
    state.myMajor = p ? String(p.major || '') : '';
  }

  // ---------- 通知中心 ----------
  // 我的通知（仅本人可读；已读状态存云端，跨设备一致）
  async function loadMyNotifications() {
    if (!state.session) { state.notifications = []; return; }
    try {
      var r = await cloud.database.from('notifications').select('*')
        .eq('user_id', String(state.session.user.id)).order('created_at', { ascending: false });
      state.notifications = (!r.error && Array.isArray(r.data)) ? r.data : [];
    } catch (e) { state.notifications = []; }
  }

  function unreadNoticeCount() {
    return (state.notifications || []).filter(function (n) { return !n.read_at; }).length;
  }

  // 私发收件人候选（只有 admin / manager 能拿到）
  async function loadNotifyRecipients() {
    if (!canEdit()) { state.notifyRecipients = []; return; }
    try {
      var r = await cloud.database.rpc('notify_recipients');
      state.notifyRecipients = (!r.error && Array.isArray(r.data)) ? r.data : [];
    } catch (e) { state.notifyRecipients = []; }
  }

  // 统一走 RPC：客户端没有 notifications 的 INSERT/UPDATE 权限，不能伪造通知或已读
  async function notifyRpc(name, args) {
    try {
      var r = await cloud.database.rpc(name, args || {});
      return (!r.error && r.data != null) ? r.data : 0;
    } catch (e) { return 0; }
  }

  // 审核界面直接反馈：审核动作成功后调用，失败不影响审核主流程
  async function sendReviewNotice(uid, title, body, kind, refType, refId) {
    if (!uid) return;
    await notifyRpc('notify_send', {
      p_title: title, p_body: body || '', p_kind: kind || 'review',
      p_user_ids: [String(uid)], p_ref_type: refType || null, p_ref_id: refId == null ? null : String(refId)
    });
  }

  // 我的收藏夹（仅本人可见）：收藏 + 单层分组
  async function loadMyFavorites() {
    if (!state.session) { state.myFavs = []; state.favGroups = []; return; }
    try {
      var uid = String(state.session.user.id);
      var f = await cloud.database.from('favorites').select('*')
        .eq('user_id', uid).order('created_at', { ascending: false });
      state.myFavs = (!f.error && Array.isArray(f.data)) ? f.data : [];
      var g = await cloud.database.from('favorite_groups').select('*')
        .eq('user_id', uid).order('created_at', { ascending: true });
      state.favGroups = (!g.error && Array.isArray(g.data)) ? g.data : [];
    } catch (e) { state.myFavs = []; state.favGroups = []; }
  }

  // 私密文件上限：优先读 profiles.private_quota（配额审核通过后自动更新），缺省回落全局常量
  function currentQuota() {
    var q = Number(state.profileQuota);
    return q > 0 ? q : PRIVATE_QUOTA;
  }

  // 上传记录：只追加；写日志失败不影响上传主流程
  async function logUpload(file, isPublic, resourceId, folderId, title) {
    if (!state.session) return;
    try {
      await cloud.database.from('upload_logs').insert({
        user_id: String(state.session.user.id),
        user_role: state.role || 'user',
        file_title: String(title || '').slice(0, 300),
        file_name: String((file && file.name) || '').slice(0, 500),
        file_size: Number((file && file.size) || 0),
        is_public: !!isPublic,
        resource_id: resourceId == null || resourceId === '' ? null : String(resourceId),
        folder_id: folderId == null || folderId === '' ? null : String(folderId)
      });
    } catch (e) {}
  }

  // 学生会/管理员共享的后台数据：上传记录、配额申请、识别提案
  async function loadStaffInsights() {
    if (!window.AppAuth || !AppAuth.canEdit()) {
      state.uploadLogs = []; state.quotaRequests = []; state.proposals = [];
      return;
    }
    var a = await cloud.database.from('upload_logs').select('*').order('created_at', { ascending: false });
    state.uploadLogs = a.error ? [] : (a.data || []);
    var q = await cloud.database.from('quota_requests').select('*').order('created_at', { ascending: false });
    state.quotaRequests = q.error ? [] : (q.data || []);
    var p = await cloud.database.from('quiz_proposals').select('*').order('created_at', { ascending: false });
    state.proposals = p.error ? [] : (p.data || []);
  }

  // 批量换头像签名链接（签名 10 分钟有效，只放内存不落盘）
  async function loadAvatarUrls() {
    state.avatarUrls = {};
    var paths = [];
    (state.adminUsers || []).forEach(function (u) { if (u.avatar_url) paths.push(String(u.avatar_url)); });
    if (state.myAvatar) paths.push(String(state.myAvatar));
    paths = paths.filter(function (p, i) { return paths.indexOf(p) === i; });
    if (!paths.length) return;
    try {
      var r = await cloud.storage.createSignedUrls(paths, 600);
      if (!r.error && r.data && Array.isArray(r.data)) {
        r.data.forEach(function (item, i) {
          var u = (item && (item.path || item.key || item.object_key)) || paths[i];
          var url = item && (item.signedUrl || item.url || item.signed_url);
          if (u && url) state.avatarUrls[String(u)] = String(url);
        });
      }
    } catch (e) {}
  }

  // 记录一次访问；登录用户顺便更新自己的资料行（首次自动建档）
  async function trackPresence() {
    var u = state.session && state.session.user;
    try {
      // 按 visitor_id + 日期去重，同一访客同一天只记一条（数据库唯一索引兜底）
      await cloud.database.rpc('track_visit', {
        p_visitor: visitorId(),
        p_path: (location.hash || '').replace(/^#/, '') || 'home',
        p_referrer: String(document.referrer || '').slice(0, 300),
        p_user_agent: String(navigator.userAgent || '').slice(0, 300)
      });
    } catch (e) {}
    if (!u) return;
    var nowIso = new Date().toISOString();
    // 邮箱可能不在 user 对象里（验证码/手机号登录），从 JWT claim 兜底取，供管理员在后台看到账号邮箱
    var email = (window.AppAuth && AppAuth.emailOf) ? AppAuth.emailOf(state.session) : (u.email || '');
    var name = u.name || '';
    try {
      // 昵称以用户自己设置的 display_name 为准：已有昵称不覆盖，只在缺失时用登录账号名补默认
      var cur = await cloud.database.from('profiles').select('display_name').eq('user_id', String(u.id));
      var row = (!cur.error && cur.data && cur.data[0]) || null;
      if (!row) {
        await cloud.database.from('profiles').insert({
          user_id: String(u.id), email: email || null, display_name: name || null, last_seen_at: nowIso
        });
      } else {
        var patch = { email: email || null, last_seen_at: nowIso };
        if (!row.display_name && name) patch.display_name = name;
        await cloud.database.from('profiles').update(patch).eq('user_id', String(u.id)).select();
      }
      await loadMyProfile();
    } catch (e) {}
  }

  // ---------- 登录 / 注册（统一由 auth.js 提供，三个页面共用） ----------
  function openLogin() {
    if (!window.AppAuth) { toast("认证组件未加载，请刷新页面", "err"); return; }
    window.AppAuth.openLogin(async function (session, role) {
      state.session = session;
      state.role = role || "";
      try { if (window.WrongBook && session) { WrongBook.mergeGuest(WrongBook.uidOf(session)); await WrongBook.syncDown(WrongBook.uidOf(session)); } } catch (e) {}
      await trackPresence();
      await reloadAll();
      render();
    });
  }

  async function signOut() {
    if (window.AppAuth) await window.AppAuth.signOut();
    state.session = null;
    state.role = "";
    state.folderId = null;
    state.linksOpen = false;
    state.privateFiles = [];
    state.reviewFiles = [];
    state.myFavs = [];
    state.favGroups = [];
    state.myAvatar = '';
    state.myName = '';
    state.myBirthday = '';
    state.myGrade = '';
    state.myMajor = '';
    state.notifications = [];
    state.notifyRecipients = [];
    state.notifySent = [];
    if (state.view === "admin" || state.view === "myfiles" || state.view === "profile" || state.view === "notices") state.view = "home";
    await loadResources();
    await loadFolders();
    await loadAnnouncements();
    await loadLinks();
    await loadAdminInsights();
    render();
    toast("已退出登录");
  }

  // ---------- 页面渲染 ----------

  function renderUserArea() {
    var u = state.session && state.session.user;
    if (!u) return '<button class="btn btn-primary btn-sm" data-action="login">登录 / 注册</button>';
    var label = state.myName || u.name || u.email || u.phone || '已登录用户';
    var role = roleLabel();
    var av = state.myAvatar ? (state.avatarUrls[String(state.myAvatar)] || '') : '';
    return (av ? '<img class="pf-avatar" src="' + esc(av) + '" alt="" />' : '') +
      '<span class="user-chip' + (role ? ' badge-admin' : '') + '" title="' + esc(label) + '">' +
      esc((role ? role + ' · ' : '') + label) + '</span>' +
      '<button class="btn btn-sm" data-action="go" data-view="notices" title="我的通知">通知' +
        (unreadNoticeCount() ? '<span class="pop-num">' + unreadNoticeCount() + '</span>' : '') + '</button>' +
      '<button class="btn btn-sm" data-action="go" data-view="profile" title="个人中心（头像 / 昵称 / 生日 / 年级 / 专业）">个人中心</button>' +
      '<button class="btn btn-sm" data-action="signout">退出</button>';
  }

  // 调整同一年级内科目的显示顺序（间隔 10，和新增科目默认 90 一致）
  async function moveSubject(id, dir) {
    if (!canEdit()) { toast('只有管理员或学生会可以调整科目顺序', 'err'); return; }
    var cur = state.subjects.find(function (s) { return String(s.id) === String(id); });
    if (!cur) return;
    var grade = String(cur.grade || '');
    var sibs = state.subjects.filter(function (s) { return String(s.grade || '') === grade; });
    var idx = sibs.findIndex(function (s) { return String(s.id) === String(id); });
    var target = idx + (dir === 'up' ? -1 : 1);
    if (idx < 0 || target < 0 || target >= sibs.length) return;
    var arr = sibs.slice();
    arr.splice(idx, 1);
    arr.splice(target, 0, cur);
    var failed = 0;
    for (var j = 0; j < arr.length; j++) {
      var want = (j + 1) * 10;
      if (Number(arr[j].sort_order) === want) continue;
      var r = await cloud.database.from('subjects').update({ sort_order: want }).eq('id', arr[j].id).select();
      if (r.error || !r.data || !r.data.length) failed++;
    }
    await loadSubjects();
    render();
    if (failed) toast('顺序已调整，但有 ' + failed + ' 项未能保存', 'err');
    else toast(dir === 'up' ? '已上移' : '已下移', 'ok');
  }

  // 科目重命名：级联更新引用该科目名的资料与文件夹，文件内容不变
  async function renameSubject(id, oldName, grade) {
    if (!canEdit()) { toast('只有管理员或学生会可以维护科目', 'err'); return; }
    var newName = window.prompt('把科目「' + oldName + '」（' + grade + '）重命名为：', oldName);
    if (newName === null) return;
    newName = newName.trim();
    if (!newName) { toast('名称不能为空', 'err'); return; }
    if (newName === oldName) return;
    var dup = state.subjects.some(function (s) {
      return String(s.grade) === String(grade) && s.name === newName && String(s.id) !== String(id);
    });
    if (dup) { toast('该年级下已存在同名科目「' + newName + '」', 'err'); return; }
    if (!confirm('重命名会把「' + grade + ' · ' + oldName + '」下所有资料和文件夹的科目一并改为「' + newName + '」。\n文件内容不受影响，确定继续？')) return;
    var rs = await cloud.database.from('subjects').update({ name: newName }).eq('id', id).select();
    if (rs.error || !rs.data || !rs.data.length) { toast('重命名失败：' + errMessage(rs.error, '没有权限'), 'err'); return; }
    // 级联：资料与文件夹里以「科目名 + 年级」关联的引用一并更新
    await cloud.database.from('resources').update({ subject: newName }).eq('subject', oldName).eq('grade', grade).select();
    await cloud.database.from('folders').update({ subject: newName }).eq('subject', oldName).eq('grade', grade).select();
    await loadSubjects(); await loadResources(); await loadFolders();
    if (state.subject === oldName) state.subject = newName;
    render();
    toast('已重命名为「' + newName + '」，引用已同步更新', 'ok');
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
      (canEdit() ? '<div class="link-tools">' +
        '<button type="button" data-action="link-edit" data-id="' + esc(l.id) + '" title="编辑" aria-label="编辑友链">✎</button>' +
        '<button type="button" data-action="link-delete" data-id="' + esc(l.id) + '" title="删除" aria-label="删除友链">×</button>' +
      '</div>' : '') +
    '</div>';
  }

  function linksPanelHtml() {
    var list = linkList();
    var body = list.length
      ? '<div class="links-grid">' + list.map(linkCardHtml).join('') + '</div>'
      : '<div class="links-empty">' + (canEdit()
          ? '还没有友情链接。在下面填名字和网址就能加，网址里的 https:// 可以省略。'
          : '还没有添加友情链接。') + '</div>';
    var add = canEdit()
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
            (canEdit() ? '管理员可直接在下方添加，或到「管理后台 → 友情链接」批量整理。' : '') + '</div>' +
          '<button type="button" class="links-close" data-action="toggle-links">收起 ✕</button>' +
        '</div>' + body + add +
      '</div></div>';
  }

  function renderLinksPanel() {
    var root = document.getElementById('links-panel-root');
    var navBtn = document.getElementById('nav-links');
    var hasAny = canEdit() || state.links.length > 0;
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

  // ---------- 全局返回（浏览栈 + 文件夹返回上级） ----------
  function pushNav() {
    if (!state.navStack) state.navStack = [];
    state.navStack.push({ view: state.view, folderId: state.folderId, grade: state.grade, subject: state.subject, keyword: state.keyword });
    if (state.navStack.length > 30) state.navStack.shift();
  }
  function navBack() {
    if (state.navStack && state.navStack.length) {
      var s = state.navStack.pop();
      state.view = s.view; state.folderId = s.folderId; state.grade = s.grade; state.subject = s.subject; state.keyword = s.keyword || '';
    } else if (state.folderId) {
      var cur = currentFolder();
      state.folderId = cur && cur.parent_id ? String(cur.parent_id) : null;
    } else {
      state.view = 'home'; state.folderId = null;
    }
    state.select = false; state.picked = {};
    closeNav(); syncSearchInput(); render();
  }
  function backBarHtml() {
    var show = state.folderId || (state.view && state.view !== 'home') || state.keyword.trim();
    if (!show) return '';
    var label = '返回';
    if (state.folderId) {
      var cur = currentFolder();
      label = cur && cur.parent_id ? '返回上级文件夹' : '返回资料列表';
    }
    return '<div class="back-bar"><button class="btn btn-sm back-btn" data-action="nav-back">← ' + label + '</button></div>';
  }

  // 「更多」菜单里的收藏夹入口：index.html 不在同步清单里，这里用 JS 动态补一项
  function ensureMoreMenu() {
    var menu = document.getElementById('nav-more-menu');
    if (!menu) return;
    // index.html 不在资料库同步清单里，新增入口统一由 JS 注入
    [['profile', '个人中心'], ['notices', '我的通知'], ['favs', '我的收藏夹']].forEach(function (it) {
      if (menu.querySelector('[data-view="' + it[0] + '"]')) return;
      var btn = document.createElement('button');
      btn.setAttribute('data-action', 'go');
      btn.setAttribute('data-view', it[0]);
      btn.setAttribute('role', 'menuitem');
      btn.textContent = it[1];
      menu.insertBefore(btn, menu.firstChild);
    });
  }

  function render() {
    normalizeView();
    ensureMoreMenu();
    // 首页搜索门户：只有「纯首页」隐藏顶栏导航；检索结果、栏目页、子页面都显示
    var homeOnly = !state.keyword.trim() && state.view === 'home' && !state.folderId && !state.linksOpen;
    document.body.classList.toggle('home-mode', homeOnly);
    // 后台仅 admin / manager 可进；普通用户被踢回首页
    if (state.view === 'admin' && !canEdit()) state.view = 'home';
    if (state.view === 'myfiles' && !state.session) state.view = 'home';
    if (state.view === 'favs' && !state.session) state.view = 'home';
    if ((state.view === 'profile' || state.view === 'notices') && !state.session) state.view = 'home';
    if (window.AppAuth) window.AppAuth.applyShareLinks();
    document.getElementById('user-area').innerHTML = renderUserArea();
    renderLinksPanel();
    var searching = !!state.keyword.trim();
    document.querySelectorAll('.nav-link').forEach(function (el) {
      el.classList.toggle('active', !searching && el.dataset.view === state.view);
    });
    var moreBtn = document.getElementById('nav-more');
    if (moreBtn) moreBtn.classList.toggle('active', !searching && ['help', 'myfiles', 'favs', 'profile', 'notices'].indexOf(state.view) >= 0);
    var wbEl = document.getElementById('nav-wrongbook');
    if (wbEl) {
      var wn = 0;
      try { wn = window.WrongBook ? WrongBook.stats(WrongBook.uidOf(state.session)).active : 0; } catch (e) { wn = 0; }
      wbEl.innerHTML = '错题本' + (wn ? '<span class="pop-num">' + wn + '</span>' : '');
    }
    document.querySelectorAll('.staff-only').forEach(function (el) {
      el.style.display = canEdit() ? '' : 'none';
    });
    var html = '';
    if (state.keyword.trim()) html = renderSearch();
    else if (state.view === 'home') html = renderHome();
    else if (state.view === 'papers') html = renderCollection('历年题', '历年题', '按年级与科目查找试卷，支持交互式刷题。');
    else if (state.view === 'notes') html = renderCollection('学习笔记', '学习笔记', '按年级与科目浏览笔记，支持 Markdown 全文呈现。');
    else if (state.view === 'library') html = renderCollection(null, '资料库', '查看平台收录的全部学习资料。');
    else if (state.view === 'myfiles') html = renderMyFiles();
    else if (state.view === 'favs') html = renderFavs();
    else if (state.view === 'profile') html = renderProfile();
    else if (state.view === 'notices') html = renderNotices();
    else if (state.view === 'help') html = renderHelp();
    else if (state.view === 'admin') html = renderAdmin();
    appRoot.innerHTML = backBarHtml() + html;
  }

  function renderHome() {
    var nPapers = state.resources.filter(function (r) { return r.doc_type === '历年题'; }).length;
    var nNotes = state.resources.filter(function (r) { return r.doc_type === '学习笔记'; }).length;
    var nSub = state.subjects.length;
    // 极简搜索门户：文字沿用站点原文，搜索框居中且比参考示例更窄更矮，
    // 下方保留「历年题 / 学习笔记」两个入口；此视图下顶栏导航不显示。
    return '<div class="g-home">' +
      '<div class="g-badge"><span class="g-dot"></span>SLOFFDE · 本科医学生学习资料共享平台</div>' +
      '<div class="g-eyebrow">Medical Learning Hub</div>' +
      '<h1 class="g-title">SLOFFDE</h1>' +
      '<div class="g-sub">本科医学生学习资料共享平台</div>' +
      '<div class="g-org">医学院学生会学术实践部</div>' +
      '<div class="g-search">' +
        '<span class="g-sic" aria-hidden="true">⌕</span>' +
        '<input id="home-search" type="search" autocomplete="off" aria-label="检索资料" ' +
               'placeholder="搜索资料：标题 / 科目 / 章节 / 知识点…" />' +
        '<button class="g-search-go" type="button" data-action="home-search" aria-label="搜索" title="搜索">➤</button>' +
      '</div>' +
      '<div class="g-opts">' +
        '<button class="g-opt" data-action="go" data-view="papers"><span class="g-ico">📝</span><span>历年题<small>' + (nPapers ? nPapers + ' 份 · ' : '') + '交互式刷题</small></span></button>' +
        '<button class="g-opt" data-action="go" data-view="notes"><span class="g-ico">📚</span><span>学习笔记<small>' + (nNotes ? nNotes + ' 份 · ' : '') + '按科目浏览</small></span></button>' +
      '</div>' +
      '<div class="g-stats">' +
        '<span><b>' + state.resources.length + '</b>份资料</span>' +
        '<span><b>' + nSub + '</b>门科目</span>' +
        '<span><b>' + state.folders.length + '</b>个归档文件夹</span>' +
      '</div>' +
      '<div class="g-note">⚠️ 资料由本科生整理，仅供学习交流，<b>不作为临床诊疗依据</b>。 ' +
        '<button data-action="go" data-view="disclaimer">免责声明 →</button></div>' +
      '<div class="g-foot">SLOFFDE · 独立项目 · v' + APP_VERSION + ' · 内容格式兼容 Ginkgo / MkDocs（MIT）</div>' +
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
    // 更多信息：学年/学期/章节/作者/来源/授权，仅显示已填写的项，悬停或聚焦弹出
    var extraPairs = [
      ['学年', r.academic_year], ['学期', r.semester], ['章节', r.chapter],
      ['作者', r.author], ['来源', r.source], ['授权', r.license]
    ].filter(function (x) { return x[1] && String(x[1]).trim(); });
    var extraHtml = extraPairs.length
      ? '<div class="res-info"><span class="res-info-toggle" tabindex="0" role="button" aria-label="查看更多信息">ⓘ 更多信息</span>' +
        '<div class="res-info-pop" role="tooltip">' + extraPairs.map(function (x) {
          return '<div class="res-info-line"><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b></div>';
        }).join('') + '</div></div>'
      : '';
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
      extraHtml +
      (r.description ? '<p class="resource-desc">' + esc(r.description) + '</p>' : '') +
      (tags.length ? '<div class="tag-row">' + tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="card-actions">' +
        '<button class="btn btn-primary btn-sm" data-action="preview" data-id="' + esc(r.id) + '">在线预览</button>' +
        ((r.doc_type === '历年题' || type === '历年题') ? '<a class="btn btn-amber btn-sm" href="' + shareLink('quiz.html?id=' + encodeURIComponent(r.id)) + '" target="_blank" rel="noopener">答题 →</a>' : '') +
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
    var extraPairs = [
      ['学年', r.academic_year], ['学期', r.semester], ['章节', r.chapter],
      ['作者', r.author], ['来源', r.source], ['授权', r.license]
    ].filter(function (x) { return x[1] && String(x[1]).trim(); });
    var extraHtml = extraPairs.length
      ? '<span class="res-info"><span class="res-info-toggle" tabindex="0" role="button" aria-label="查看更多信息">ⓘ</span>' +
        '<span class="res-info-pop" role="tooltip">' + extraPairs.map(function (x) {
          return '<span class="res-info-line"><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b></span>';
        }).join('') + '</span></span>'
      : '';
    return '<article class="' + cls + '"' + attrs + '>' +
      (picking ? '<label class="pick-box" title="选择这份资料"><input type="checkbox" data-pick="' + esc(r.id) + '"' + (checked ? ' checked' : '') + ' /><span class="pick-mark"></span></label>' : '') +
      badgeHtml(r.file_name) +
      '<div class="rr-main">' +
        '<div class="rr-title">' + esc(r.title) + (r.status === 'draft' ? ' <span class="muted">· 草稿</span>' : '') + '</div>' +
        '<div class="rr-meta">' + esc(metaLine) +
          tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        extraHtml +
      '</div>' +
      '<div class="rr-side"><span>' + esc(formatSize(r.file_size)) + '</span><span>' + esc(formatDate(r.created_at)) + '</span></div>' +
      '<div class="rr-act">' +
        '<button class="btn btn-primary btn-sm" data-action="preview" data-id="' + esc(r.id) + '">预览</button>' +
        ((r.doc_type === '历年题' || type === '历年题') ? '<a class="btn btn-amber btn-sm" href="' + shareLink('quiz.html?id=' + encodeURIComponent(r.id)) + '" target="_blank" rel="noopener">答题 →</a>' : '') +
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
    if (canEdit()) return true;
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
      // 选中具体年级/科目时，作用域为空（未指定）的文件夹也要隐藏，
      // 否则它没有科目字段就会在任何科目筛选下都出现
      if (state.grade !== '全部' && String(f.grade || '') !== state.grade) return false;
      if (state.subject !== '全部' && String(f.subject || '') !== state.subject) return false;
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
    if (canEdit()) {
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
        '<p>' + (cur && canEdit() ? '点右上角「＋ 上传资料」把文件放进这个文件夹，或把已有资料「移入文件夹」。' : '试试切换年级/科目，或点右上角「反馈建议」联系管理员补充资料。') + '</p></div>');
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
      '<h2>怎么把资料传上来？</h2>' +
      '<p class="muted" style="margin-top:0">流程很简单：先传到「我的文件」（只有你自己能看到）→ 想分享时点「贡献给所有人」→ 管理员或学生会审核 → 通过后全站同学都能看到。</p>' +
      '<h3>第一步：自己用（不公开）</h3>' +
      '<ol>' +
        '<li>登录后点顶栏「更多 ▾ → 我的文件」。</li>' +
        '<li>点「＋ 上传文件」，选好文件、填个标题就行。上传后<b>只有你自己能看到</b>，别人搜不到、打不开。</li>' +
        '<li>可以直接在线预览、下载。点「AI 识题」还能把它变成能刷的题目——题目同样只有你能看到，答错的题会自动进你的错题本。</li>' +
      '</ol>' +
      '<h3>第二步：分享给同学</h3>' +
      '<ol>' +
        '<li>在「我的文件」里找到这份资料，点「贡献给所有人」。</li>' +
        '<li>状态会变成「审核中」，一般 1–3 天出结果。审核期间文件你照样能用。</li>' +
        '<li>通过后：资料进入「资料库」，你已经生成的题目也会一起公开，所有同学都能刷。</li>' +
        '<li>没通过：会显示原因（比如「文件里有老师姓名」），改一改点「重新提交」就行。</li>' +
      '</ol>' +
      '<h3>贡献前请确认</h3>' +
      '<ul>' +
        '<li>文件里不要出现老师姓名、医院名称、同学姓名 / 学号 / 班级等个人信息。</li>' +
        '<li>历年题最好在标题里写清学年和科目（例如「2024 秋 系统解剖学 期末」），方便审核归类和同学检索。</li>' +
        '<li>只传自己有权分享的内容；转载别人的资料要先取得授权。</li>' +
      '</ul>' +
      '<h3>想让它能刷题？用 Ginkgo Markdown</h3>' +
      '<pre>---\ntitle: 2023-2024学年 系统解剖学期末\ngrade: 大一\nsubject: 系统解剖学\n---\n\n## mcqs\n\n- 下列哪块骨属于脑颅骨？\n  - 上颌骨\n  - [x] 蝶骨\n\n---\n\n## flashcards\n\n- 简述骨的构造。\n  - 骨由骨质、骨膜、骨髓构成。</pre>' +
      '<ul><li><code>## mcqs</code> 选择题，正确选项前加 <code>[x]</code>，自动识别单/多选。</li>' +
      '<li><code>## flashcards</code> 问答卡，一级列表为题干，二级列表为答案。</li>' +
      '<li>题目之间用 <code>---</code> 分隔；排版报错就“大胆加缩进”。</li></ul>' +
      '<h3>还有别的办法吗</h3>' +
      '<ul>' +
        '<li><b>反馈建议</b>：顶栏「更多 ▾ → 反馈建议」，告诉我们想补充哪份资料、发现什么错误，管理员或学生会会处理。</li>' +
        '<li><b>交给管理员</b>：不方便自己上传时，把文件发给管理员或学生会成员代传。</li>' +
      '</ul>' +
      '<p class="small muted">学习笔记建议用标准 Markdown，章节图片放同目录 <code>_images/</code>，引用写法 <code>![说明](./_images/xxx.png)</code>。</p>' +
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
      '<p><a class="btn btn-primary" href="manual.html?v=' + APP_VERSION + '" target="_blank" rel="noopener">打开完整手册</a></p>' +
      '<ul><li>所有人：浏览、搜索、答题、记错题、提交反馈建议，免登录可用（错题只存本机）。</li>' +
      '<li>登录用户：额外拥有「我的文件」私密空间，可上传自己的资料、AI 识题、申请贡献给所有人；错题自动云端同步。</li>' +
      '<li>学生会（manager）：维护资料 / 文件夹 / 科目 / 公告 / 友链，处理反馈，审核贡献。</li>' +
      '<li>管理员（admin，全站仅一人）：在学生会权限之上，管理用户角色、转让管理员、查看访问统计。</li>' +
      '<li><b>AI 功能（生成答案与解析、AI 补全、图片识题）：</b>用你自己填的接口，消耗你自己的额度。点「更多 ▾ → AI 接口设置」或答题页右上角「⚙ AI 接口」配置；设置窗里能看到本次会话已用 token 数。</li>' +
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

  // 后台标签：admin 看到全部，manager 看不到「贡献审核」以外的审核权？不——审核两者都可见，
  // 只有「用户与权限」「访问监控」是 admin 专属
  var ADMIN_TABS = [
    ['resources', '资料管理'], ['folders', '文件夹管理'], ['subjects', '科目管理'],
    ['announcements', '公告管理'], ['links', '友情链接'], ['feedback', '反馈建议'],
    ['review', '贡献审核'], ['uploads', '上传记录'], ['quota', '配额审核'],
    ['proposals', '识别提案'], ['notices', '通知管理'],
    ['visits', '访问监控', 'admin'], ['users', '用户与权限', 'admin']
  ];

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
      feedback: state.feedbacks.filter(function (f) { return f.status === '待处理'; }).length,
      review: state.reviewFiles.filter(function (f) { return f.share_status === 'pending'; }).length };
    var tabs = ADMIN_TABS.filter(function (t) {
      return t[2] !== 'admin' || isAdmin();
    }).map(function (t) {
      var n = tabN[t[0]];
      return '<button class="tab' + (state.adminTab === t[0] ? ' active' : '') + '" data-action="admin-tab" data-tab="' + t[0] + '">' + t[1] +
        (n ? '<span class="tab-n">' + n + '</span>' : '') + '</button>';
    }).join('');
    var allowed = ADMIN_TABS.filter(function (t) { return t[2] !== 'admin' || isAdmin(); })
      .map(function (t) { return t[0]; });
    if (allowed.indexOf(state.adminTab) < 0) state.adminTab = 'resources';
    var vs = state.visitStats || {};
    var body = state.adminTab === 'resources' ? renderAdminResources() :
      state.adminTab === 'folders' ? renderAdminFolders() :
      state.adminTab === 'subjects' ? renderAdminSubjects() :
      state.adminTab === 'announcements' ? renderAdminAnnouncements() :
      state.adminTab === 'links' ? renderAdminLinks() :
      state.adminTab === 'feedback' ? renderAdminFeedback() :
      state.adminTab === 'review' ? renderAdminReview() :
      state.adminTab === 'uploads' ? renderAdminUploads() :
      state.adminTab === 'quota' ? renderAdminQuota() :
      state.adminTab === 'proposals' ? renderAdminProposals() :
      state.adminTab === 'notices' ? renderAdminNotices() :
      state.adminTab === 'visits' ? renderAdminVisits() : renderAdminUsers();
    var roleTip = state.role === 'manager'
      ? '你是学生会成员：可以维护资料与处理审核，用户与访问统计仅管理员可见。'
      : '维护资料、文件夹、科目、公告与友情链接，审核贡献并管理用户权限。';
    return '<div class="page-head"><div><h1>管理后台</h1><p>' + esc(roleTip) + '</p></div></div>' +
      '<div class="stat-grid">' +
        statHtml(state.resources.length, '资料总数', '历年题 ' + counts.papers + ' · 笔记 ' + counts.notes + ' · 其他 ' + counts.other) +
        statHtml(state.subjects.length, '科目总数', '文件夹 ' + state.folders.length + ' 个') +
        statHtml(state.reviewFiles.filter(function (f) { return f.share_status === 'pending'; }).length, '待审核贡献',
          '共 ' + state.reviewFiles.length + ' 条申请') +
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
    if (!state.afExpanded) state.afExpanded = {};
    var rows = folderOptionRows().map(function (row) {
      var f = row.folder;
      var n = folderResourceCount(f.id);
      var kids = folderChildren(f.id).length;
      var scope = [f.grade, f.subject].filter(Boolean).join(' · ');
      var expanded = !!state.afExpanded[f.id];
      var toggle = '<button class="btn btn-sm btn-icon af-toggle" data-action="af-toggle" data-id="' + esc(f.id) + '" title="展开 / 收起该文件夹的文件">' + (expanded ? '▾' : '▸') + '</button>';
      var main = '<tr>' +
        '<td><div class="af-name" style="padding-left:' + (row.depth * 16) + 'px">' +
          (row.depth ? '<span class="af-branch">└</span>' : '') +
          toggle + '<strong>' + esc(f.name) + '</strong></div>' +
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
      if (!expanded) return main;
      // 展开：列出该文件夹内的文件（标题 / 上传者 / 大小 / 时间）
      var files = state.resources.filter(function (r) { return String(r.folder_id) === String(f.id); });
      if (!files.length) {
        return main + '<tr class="af-file-row-empty"><td></td><td colspan="4"><div class="small muted" style="padding:6px 0 6px 8px">（空文件夹）</div></td></tr>';
      }
      var fileRows = files.map(function (r) {
        return '<tr class="af-file-row"><td></td><td colspan="4">' +
          '<div class="af-file-line">' +
            '<span class="af-file-title">' + esc(r.title) + '</span>' +
            '<span class="small muted af-file-meta">' + esc(r.owner_name || '—') + ' · ' + esc(formatSize(r.file_size)) + ' · ' + esc(formatDate(r.created_at)) + '</span>' +
            '<span class="af-file-acts">' +
              '<button class="btn btn-sm" data-action="preview" data-id="' + esc(r.id) + '">预览</button>' +
              '<button class="btn btn-sm" data-action="edit-resource" data-id="' + esc(r.id) + '">编辑</button>' +
            '</span>' +
          '</div></td></tr>';
      }).join('');
      return main + fileRows;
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
        '<span class="small muted">反馈内容仅学生会与管理员可见，提交者匿名浏览</span>' +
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
        '<td>' + (function () {
          if (!v.email) return '<span class="muted">未登录访客</span>';
          var m = (state.adminUsers || []).filter(function (u) { return u.email === v.email; })[0];
          return avatarHtml(m ? m.user_id : '', m ? m.avatar_url : '', v.email) + esc(v.email) +
            (m && m.display_name ? '<div class="small muted">' + esc(m.display_name) + '</div>' : '');
        })() + '</td>' +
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

  function avatarHtml(userId, avatarUrl, label) {
    var url = avatarUrl ? (state.avatarUrls[String(avatarUrl)] || '') : '';
    if (!url) return '<span class="pf-avatar-ph">' + esc(String(label || '?').slice(0, 1)) + '</span>';
    return '<img class="pf-avatar" src="' + esc(url) + '" alt="" />';
  }

  function roleBadge(role) {
    return role === 'admin' ? '<span class="pill-admin">管理员</span>' :
      role === 'manager' ? '<span class="pill-manager">学生会</span>' :
        '<span class="pill-user">普通用户</span>';
  }

  function userLabelById(id) {
    var uid = String(id || '');
    var p = (state.adminUsers || []).filter(function (u) { return String(u.user_id) === uid; })[0];
    return p ? { name: p.display_name || '', email: p.email || '', avatar: p.avatar_url || '' } :
      { name: '', email: '', avatar: '' };
  }

  function renderAdminUploads() {
    if (!window.AppAuth || !AppAuth.canEdit()) return '';
    var rows = state.uploadLogs.slice(0, 200).map(function (l) {
      var u = userLabelById(l.user_id);
      var label = u.name || u.email || String(l.user_id).slice(0, 8);
      return '<tr><td>' + esc(formatDateTime(l.created_at)) + '</td>' +
        '<td>' + avatarHtml(l.user_id, u.avatar, label) + '<span>' + esc(label) + '</span>' +
          (u.email && u.name ? '<div class="small muted">' + esc(u.email) + '</div>' : '') + '</td>' +
        '<td>' + roleBadge(l.user_role) + '</td>' +
        '<td>' + (l.is_public ? '<span class="st-ok">公开资料</span>' : '<span class="st-private">私密文件</span>') + '</td>' +
        '<td>' + esc(l.file_title || '') + (l.file_name ? '<div class="small muted">' + esc(l.file_name) + '</div>' : '') + '</td>' +
        '<td>' + esc(formatSize(l.file_size)) + '</td></tr>';
    }).join('');
    return '<div class="card panel"><h3 style="margin-top:0">上传记录 <span class="small muted">（谁 / 何时 / 上传了什么，只追加不可篡改）</span></h3>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>时间</th><th>上传者</th><th>身份</th><th>类型</th><th>资料</th><th>大小</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">还没有上传记录。新上传成功后会自动记在这里。</p>') + '</div>';
  }

  function renderAdminQuota() {
    if (!window.AppAuth || !AppAuth.canEdit()) return '';
    var rows = state.quotaRequests.map(function (q) {
      var u = userLabelById(q.user_id);
      var label = u.name || u.email || String(q.user_id).slice(0, 8);
      var st = q.status === 'approved' ? '<span class="st-ok">已通过</span>' :
        q.status === 'rejected' ? '<span class="st-bad">已驳回</span>' : '<span class="st-pending">待审核</span>';
      var acts = q.status === 'pending'
        ? '<button class="btn btn-sm btn-primary" data-action="quota-review" data-id="' + esc(q.id) + '" data-status="approved">通过</button>' +
          '<button class="btn btn-sm btn-danger" data-action="quota-review" data-id="' + esc(q.id) + '" data-status="rejected">驳回</button>'
        : '<span class="small muted">' + (q.reviewed_at ? esc(formatDateTime(q.reviewed_at)) : '') + '</span>';
      return '<tr><td>' + avatarHtml(q.user_id, u.avatar, label) + '<span>' + esc(label) + '</span>' +
          (u.email ? '<div class="small muted">' + esc(u.email) + '</div>' : '') + '</td>' +
        '<td>' + esc(q.current_quota) + ' → <strong>' + esc(q.requested_quota) + '</strong></td>' +
        '<td>' + esc(q.reason || '') + '</td><td>' + st + '</td>' +
        '<td>' + esc(formatDateTime(q.created_at)) + '</td><td><div class="row-actions">' + acts + '</div></td></tr>';
    }).join('');
    return '<div class="card panel"><h3 style="margin-top:0">配额审核 <span class="small muted">（通过后自动写回该用户的私密文件上限）</span></h3>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>申请人</th><th>申请额度</th><th>理由</th><th>状态</th><th>申请时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">还没有扩容申请。</p>') + '</div>';
  }

  function renderAdminProposals() {
    if (!window.AppAuth || !AppAuth.canEdit()) return '';
    var rows = state.proposals.map(function (p) {
      var u = userLabelById(p.proposer_id);
      var label = u.name || p.proposer_name || u.email || String(p.proposer_id).slice(0, 8);
      var qs = [];
      try { qs = Array.isArray(p.questions) ? p.questions : JSON.parse(p.questions || '[]'); } catch (e) {}
      var first = qs.length && qs[0] ? String(qs[0].stem || '').slice(0, 60) : '';
      var st = p.status === 'approved' ? '<span class="st-ok">已通过</span>' :
        p.status === 'rejected' ? '<span class="st-bad">已驳回</span>' : '<span class="st-pending">待审核</span>';
      var acts = p.status === 'pending'
        ? '<button class="btn btn-sm btn-primary" data-action="proposal-review" data-id="' + esc(p.id) + '" data-status="approved">通过并覆盖题库</button>' +
          '<button class="btn btn-sm btn-danger" data-action="proposal-review" data-id="' + esc(p.id) + '" data-status="rejected">驳回</button>'
        : '<span class="small muted">' + (p.reviewed_at ? esc(formatDateTime(p.reviewed_at)) : '') + '</span>';
      return '<tr><td>' + esc(label) + (u.email ? '<div class="small muted">' + esc(u.email) + '</div>' : '') + '</td>' +
        '<td>' + esc(p.resource_id) + '</td><td>' + (first ? esc(first) : '<span class="muted">' + qs.length + ' 题</span>') + '</td>' +
        '<td>' + esc(qs.length) + ' 题</td><td>' + st + '</td><td>' + esc(formatDateTime(p.created_at)) + '</td>' +
        '<td><div class="row-actions">' + acts + '</div></td></tr>';
    }).join('');
    return '<div class="card panel"><h3 style="margin-top:0">识别提案 <span class="small muted">（用户申请共享的重新识别结果；通过后覆盖该资料的云端题库）</span></h3>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>提交人</th><th>资料 ID</th><th>首题预览</th><th>题数</th><th>状态</th><th>提交时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">还没有识别提案。</p>') + '</div>';
  }

  function adminUserRows() {
    var map = {};
    state.adminUsers.forEach(function (p) {
      map[String(p.user_id)] = {
        user_id: String(p.user_id), email: p.email || "", name: p.display_name || "",
        first: p.first_seen_at, last: p.last_seen_at, role: "", avatar: p.avatar_url || ""
      };
    });
    (state.roles || []).forEach(function (r) {
      var k = String(r.user_id);
      if (!map[k]) map[k] = { user_id: k, email: r.email || "", name: "", first: "", last: "", role: "" };
      map[k].role = r.role || "";
      if (!map[k].email && r.email) map[k].email = r.email;
    });
    var order = { admin: 0, manager: 1, "": 2 };
    var list = Object.keys(map).map(function (k) { return map[k]; });
    list.sort(function (a, b) {
      var d = (order[a.role] == null ? 2 : order[a.role]) - (order[b.role] == null ? 2 : order[b.role]);
      if (d) return d;
      return String(b.last || "").localeCompare(String(a.last || ""));
    });
    return list;
  }

  function renderAdminUsers() {
    if (!isAdmin()) return "";
    var me = currentUserId();
    var rows = adminUserRows().map(function (u) {
      var isMe = u.user_id === me;
      var identity = u.role === "admin"
        ? "<span class=\"pill-admin\">管理员</span>"
        : u.role === "manager"
          ? "<span class=\"pill-manager\">学生会</span>"
          : "<span class=\"pill-user\">普通用户</span>";
      var action = "";
      if (isMe) action = "<span class=\"small muted\">当前登录账号</span>";
      else if (u.role === "admin") action = "<span class=\"small muted\">唯一管理员，需转让才能变更</span>";
      else if (u.role === "manager") {
        action = "<button class=\"btn btn-sm\" data-action=\"transfer-admin\" data-id=\"" + esc(u.user_id) + "\" data-email=\"" + esc(u.email) + "\">转让管理员</button>" +
          "<button class=\"btn btn-sm btn-danger\" data-action=\"demote-manager\" data-id=\"" + esc(u.user_id) + "\" data-email=\"" + esc(u.email) + "\">取消学生会</button>";
      } else {
        action = "<button class=\"btn btn-sm\" data-action=\"promote-manager\" data-id=\"" + esc(u.user_id) + "\" data-email=\"" + esc(u.email) + "\">设为学生会</button>" +
          "<button class=\"btn btn-sm\" data-action=\"transfer-admin\" data-id=\"" + esc(u.user_id) + "\" data-email=\"" + esc(u.email) + "\">转让管理员</button>";
      }
      return "<tr><td>" + avatarHtml(u.user_id, u.avatar_url, u.name || u.email || '?') +
        "<strong>" + esc(u.email || "（无邮箱）") + "</strong>" + (u.name ? "<div class=\"small muted\">昵称：" + esc(u.name) + "</div>" : "") + "</td>" +
        "<td>" + esc(formatDate(u.first)) + "</td>" +
        "<td>" + esc(formatDateTime(u.last)) + "</td>" +
        "<td>" + identity + "</td>" +
        "<td><div class=\"row-actions\">" + action + "</div></td></tr>";
    }).join("");
    return "<div class=\"card panel\" style=\"margin-bottom:16px\">" +
        "<h3 style=\"margin-top:0\">按邮箱添加学生会成员</h3>" +
        "<p class=\"small muted\" style=\"margin-top:0\">对方必须已经在本站登录过至少一次。学生会可以维护资料与审核贡献，但不能管理用户和查看访问统计。</p>" +
        "<form data-form=\"staff-add\" class=\"toolbar\">" +
          "<input type=\"email\" name=\"email\" placeholder=\"例如：name@example.com\" required style=\"max-width:280px\" />" +
          "<button class=\"btn btn-primary\" type=\"submit\">添加为学生会</button>" +
        "</form></div>" +
      "<div class=\"card panel\"><h3 style=\"margin-top:0\">用户与权限 <span class=\"small muted\">（共 " + state.adminUsers.length + " 位注册用户，全站仅 1 位管理员）</span></h3>" +
        (rows ? "<div class=\"table-wrap\"><table class=\"data\"><thead><tr><th>账号</th><th>首次访问</th><th>最近活跃</th><th>身份</th><th>操作</th></tr></thead><tbody>" + rows + "</tbody></table></div>"
          : "<p class=\"muted\">暂无用户记录。登录用户第一次打开本站时会自动建档。</p>") +
      "</div>";
  }

  // ---------- 我的文件（私密文件库 + 贡献申请） ----------

  var SHARE_STATUS = {
    private: ['私密', 'st-private'],
    pending: ['审核中', 'st-pending'],
    approved: ['已公开', 'st-ok'],
    rejected: ['未通过', 'st-bad']
  };

  function privateStatusBadge(s) {
    var m = SHARE_STATUS[s] || SHARE_STATUS.private;
    return '<span class="share-badge ' + m[1] + '">' + m[0] + '</span>';
  }

  function myFilesFiltered() {
    var list = state.privateFiles || [];
    if (state.myFileFilter === 'all') return list;
    return list.filter(function (f) { return f.share_status === state.myFileFilter; });
  }

  function subjectOptionsHtml(selected) {
    var names = {};
    (state.subjects || []).forEach(function (s) { if (s.name) names[s.name] = 1; });
    return Object.keys(names).map(function (n) {
      return '<option value="' + esc(n) + '"' + (n === selected ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('');
  }

  // ---------- 我的收藏夹（收藏的题目 + 单层自定义分组） ----------
  function favGroupById(id) {
    return (state.favGroups || []).filter(function (g) { return String(g.id) === String(id); })[0] || null;
  }

  function favSourceTitle(bankId) {
    if (bankId == null || bankId === '') return '';
    var r = (state.resources || []).filter(function (x) { return String(x.id) === String(bankId); })[0];
    return r ? String(r.title || '') : ('资料 #' + bankId);
  }

  function renderFavCard(f) {
    var q = f.question_json;
    if (typeof q === 'string') { try { q = JSON.parse(q); } catch (e) { q = null; } }
    q = q || {};
    var stem = String(q.stem || '（无题干）');
    var opts = Array.isArray(q.options) ? q.options : [];
    var optsHtml = opts.length ? '<div class="fav-opts">' + opts.map(function (o, i) {
      var t = (o && typeof o === 'object') ? o.text : o;
      return '<div>' + esc(String.fromCharCode(65 + i)) + '. ' + esc(String(t == null ? '' : t)) + '</div>';
    }).join('') + '</div>' : '';
    var ans = q.answer == null ? '' : String(q.answer);
    var ansHtml = ans ? '<div class="fav-ans"><b>答案：</b>' + esc(ans) + '</div>' : '';
    var gid = f.group_id == null ? '' : String(f.group_id);
    var sel = '<select class="fav-move-sel" data-fav-move="' + esc(f.id) + '" title="移动到分组">' +
      '<option value=""' + (gid === '' ? ' selected' : '') + '>未分组</option>' +
      (state.favGroups || []).map(function (g) {
        return '<option value="' + esc(g.id) + '"' + (gid === String(g.id) ? ' selected' : '') + '>' + esc(g.name) + '</option>';
      }).join('') + '</select>';
    var src = favSourceTitle(f.bank_id);
    return '<article class="fav-card">' +
      '<div class="fav-stem">' + esc(stem.length > 300 ? stem.slice(0, 300) + '…' : stem) + '</div>' +
      optsHtml + ansHtml +
      '<div class="fav-foot"><span class="small muted">' + (src ? '来自《' + esc(src) + '》 · ' : '') +
        '收藏于 ' + esc(formatDateTime(f.created_at)) + '</span>' +
      '<span class="fav-acts">' + sel +
        '<button class="btn btn-sm btn-danger" data-action="fav-remove" data-id="' + esc(f.id) + '">取消收藏</button>' +
      '</span></div></article>';
  }

  function renderFavs() {
    if (!state.session) {
      return '<div class="empty"><div class="big">☆</div><h3>请先登录</h3><p>收藏夹仅自己可见，登录后可把答题时收藏的好题按分组整理。</p>' +
        '<button class="btn btn-primary" data-action="login">登录 / 注册</button></div>';
    }
    var favs = state.myFavs || [];
    var groups = state.favGroups || [];
    var filter = state.favFilter || 'all';
    if (filter.indexOf('g:') === 0 && !favGroupById(filter.slice(2))) filter = state.favFilter = 'all';
    function countWith(fn) { return favs.filter(fn).length; }
    var tabs = '<button class="tab' + (filter === 'all' ? ' active' : '') + '" data-action="fav-filter" data-filter="all">全部<span class="tab-n">' + favs.length + '</span></button>' +
      '<button class="tab' + (filter === 'none' ? ' active' : '') + '" data-action="fav-filter" data-filter="none">未分组<span class="tab-n">' + countWith(function (f) { return f.group_id == null; }) + '</span></button>' +
      groups.map(function (g) {
        var key = 'g:' + g.id;
        var n = countWith(function (f) { return 'g:' + String(f.group_id) === key; });
        return '<button class="tab' + (filter === key ? ' active' : '') + '" data-action="fav-filter" data-filter="' + esc(key) + '">' + esc(g.name) +
          '<span class="tab-n">' + n + '</span>' +
          '<span class="fav-tab-edit" data-action="fav-group-edit" data-id="' + esc(g.id) + '" title="重命名 / 删除分组">✎</span></button>';
      }).join('');
    var shown = favs.filter(function (f) {
      if (filter === 'all') return true;
      if (filter === 'none') return f.group_id == null;
      return 'g:' + String(f.group_id) === filter;
    });
    var body = shown.length
      ? '<div class="fav-list">' + shown.map(renderFavCard).join('') + '</div>'
      : '<div class="card panel"><p class="muted" style="margin:0">' +
        (favs.length ? '这个分组还没有收藏。' : '还没有收藏。答题时点题目右上角的「☆ 收藏」，就能把好题存到这里。') + '</p></div>';
    return '<div class="fav-page-head"><h2 style="margin:0">我的收藏夹</h2>' +
      '<p class="small muted" style="margin:4px 0 0">收藏的题目仅自己可见。分组只有一层，不能分组套分组；删除分组不会删掉题目，只会回到「未分组」。</p></div>' +
      '<div class="tabs fav-tabs" role="tablist">' + tabs +
        '<button class="btn btn-sm fav-new-btn" data-action="fav-group-new">＋ 新建分组</button></div>' + body;
  }

  // ---------- 个人中心（头像 → 昵称 → 生日 → 年级 → 专业） ----------
  var PROFILE_GRADES = ['大一', '大二', '大三', '大四', '大五', '其他'];
  var MAJOR_HINTS = ['临床医学', '口腔医学', '基础医学', '预防医学', '药学', '护理学', '医学影像学', '麻醉学', '中医学'];

  function renderProfile() {
    if (!state.session) {
      return '<div class="empty"><div class="big">👤</div><h3>请先登录</h3><p>登录后可以设置头像与个人资料。</p>' +
        '<button class="btn btn-primary" data-action="login">登录 / 注册</button></div>';
    }
    var u = state.session.user || {};
    var av = state.myAvatar ? (state.avatarUrls[String(state.myAvatar)] || '') : '';
    var account = u.email || u.name || u.phone || '当前账号';
    var avatarHtml = av
      ? '<img class="pf-avatar big" src="' + esc(av) + '" alt="我的头像" />'
      : '<span class="pf-avatar-ph big" aria-hidden="true">头</span>';
    var gradeOpts = '<option value="">不填写</option>' + PROFILE_GRADES.map(function (g) {
      return '<option value="' + g + '"' + (state.myGrade === g ? ' selected' : '') + '>' + g + '</option>';
    }).join('');
    var majorOpts = MAJOR_HINTS.map(function (m) { return '<option value="' + m + '"></option>'; }).join('');
    return '<div class="page-head"><div><h1>个人中心</h1>' +
        '<p>' + esc(account) + '　·　头像只在你自己的页面和管理后台显示，不会出现在公开资料卡片上。</p></div></div>' +
      '<div class="card panel profile-panel"><form data-form="profile-save">' +
        '<div class="profile-avatar-row">' + avatarHtml +
          '<div class="profile-avatar-main"><h3 style="margin:0 0 4px">上传头像</h3>' +
          '<p class="small muted" style="margin:0 0 10px">JPG / PNG / WEBP，最大 2 MB。留空则保持原头像。</p>' +
          '<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" /></div></div>' +
        '<div class="profile-fields">' +
          '<div class="form-field"><label>昵称（最多 20 字）</label>' +
            '<input type="text" name="display_name" maxlength="20" required value="' + esc(state.myName || u.name || '') + '" placeholder="在个人中心与后台记录里显示的名字" /></div>' +
          '<div class="form-field"><label>生日</label>' +
            '<input type="date" name="birthday" value="' + esc(state.myBirthday) + '" /></div>' +
          '<div class="form-field"><label>年级</label>' +
            '<select name="grade">' + gradeOpts + '</select>' +
            '<div class="small muted" style="margin-top:4px">仅作为个人信息，与资料筛选的年级无关。</div></div>' +
          '<div class="form-field"><label>专业</label>' +
            '<input type="text" name="major" maxlength="40" list="major-hints" value="' + esc(state.myMajor) + '" placeholder="例如：临床医学" />' +
            '<datalist id="major-hints">' + majorOpts + '</datalist></div>' +
        '</div>' +
        '<div class="small" id="profile-error" style="color:var(--danger,#c0392b)"></div>' +
        '<div class="profile-foot"><button type="submit" class="btn btn-primary">保存个人资料</button>' +
          '<button type="button" class="btn" data-action="go" data-view="notices">查看我的通知</button></div>' +
      '</form></div>';
  }

  // ---------- 我的通知 ----------
  var NOTICE_KINDS = {
    system: ['平台通知', 'nt-system'], review: ['贡献审核', 'nt-review'],
    quota: ['配额审核', 'nt-quota'], proposal: ['识别提案', 'nt-proposal']
  };

  function noticeKindHtml(k) {
    var m = NOTICE_KINDS[k] || NOTICE_KINDS.system;
    return '<span class="nt-kind ' + m[1] + '">' + m[0] + '</span>';
  }

  function noticeTarget(n) {
    if (!n.ref_type) return '';
    if (n.ref_type === 'resource' || n.ref_type === 'proposal') return 'library';
    return 'myfiles';
  }

  function renderNotices() {
    if (!state.session) {
      return '<div class="empty"><div class="big">🔔</div><h3>请先登录</h3><p>通知中心只显示发给你的消息。</p>' +
        '<button class="btn btn-primary" data-action="login">登录 / 注册</button></div>';
    }
    var list = state.notifications || [];
    var filter = state.notifyFilter || 'all';
    var unread = list.filter(function (n) { return !n.read_at; }).length;
    var chips = [['all', '全部', list.length], ['unread', '未读', unread],
      ['review', '审核结果', list.filter(function (n) { return n.kind !== 'system'; }).length]]
      .map(function (c) {
        return '<button class="chip' + (filter === c[0] ? ' active' : '') + '" data-action="notify-filter" data-filter="' + c[0] + '">' +
          c[1] + '（' + c[2] + '）</button>';
      }).join('');
    var shown = list.filter(function (n) {
      if (filter === 'unread') return !n.read_at;
      if (filter === 'review') return n.kind !== 'system';
      return true;
    });
    var body = shown.length ? '<div class="nt-list">' + shown.map(function (n) {
      return '<article class="nt-card' + (n.read_at ? '' : ' unread') + '">' +
        '<div class="nt-head"><strong>' + esc(n.title) + '</strong>' + noticeKindHtml(n.kind) +
          (n.read_at ? '' : '<span class="nt-dot" title="未读"></span>') + '</div>' +
        (n.body ? '<div class="nt-body">' + esc(n.body) + '</div>' : '') +
        '<div class="nt-foot"><span class="small muted">' + esc(formatDateTime(n.created_at)) + '</span>' +
          '<span class="nt-acts">' +
            (noticeTarget(n) ? '<button class="btn btn-sm" data-action="notice-open" data-id="' + esc(n.id) + '">去看看</button>' : '') +
            (n.read_at ? '' : '<button class="btn btn-sm" data-action="notice-read" data-id="' + esc(n.id) + '">标为已读</button>') +
          '</span></div></article>';
    }).join('') + '</div>' : '<div class="card panel"><p class="muted" style="margin:0">' +
      (list.length ? '这个分类下没有通知。' : '还没有通知。审核结果和管理员发的消息会出现在这里。') + '</p></div>';
    return '<div class="page-head"><div><h1>我的通知</h1>' +
        '<p>审核结果、管理员通知都会发到这里；已读状态云端保存，换设备也一致。</p></div>' +
        '<div class="head-actions">' + (unread ? '<button class="btn" data-action="notice-read-all">全部标为已读</button>' : '') +
        '<button class="btn" data-action="go" data-view="profile">个人中心</button></div></div>' +
      '<div class="filter-bar" style="margin-bottom:14px"><div class="filter-row"><span class="filter-label">分类</span>' +
        '<div class="filter-chips">' + chips + '</div></div></div>' + body;
  }

  // ---------- 后台：通知管理（普发 / 私发 / 发送历史） ----------
  async function loadNotifySent() {
    if (!canEdit()) { state.notifySent = []; return; }
    try {
      var r = await cloud.database.from('notifications').select('*').order('created_at', { ascending: false }).limit(200);
      state.notifySent = (!r.error && Array.isArray(r.data)) ? r.data : [];
    } catch (e) { state.notifySent = []; }
  }

  function renderAdminNotices() {
    if (!canEdit()) return '';
    var users = state.notifyRecipients || [];
    var opts = users.map(function (u) {
      return '<option value="' + esc(u.user_id) + '">' + esc(u.display_name || u.email || u.user_id) +
        (u.email && u.display_name ? '（' + esc(u.email) + '）' : '') + '</option>';
    }).join('');
    var history = (state.notifySent || []).map(function (n) {
      var who = users.filter(function (u) { return String(u.user_id) === String(n.user_id); })[0];
      return '<tr><td>' + esc(formatDateTime(n.created_at)) + '</td>' +
        '<td>' + esc(n.title) + (n.body ? '<div class="small muted">' + esc(String(n.body).slice(0, 80)) + '</div>' : '') + '</td>' +
        '<td>' + noticeKindHtml(n.kind) + '</td>' +
        '<td>' + esc(who ? (who.display_name || who.email || who.user_id) : String(n.user_id || '—')) + '</td>' +
        '<td>' + (n.read_at ? '<span class="st-ok">已读</span>' : '<span class="st-pending">未读</span>') + '</td></tr>';
    }).join('');
    return '<div class="card panel" style="margin-bottom:16px"><h3 style="margin-top:0">发送通知</h3>' +
        '<form data-form="notify-send">' +
        '<div class="grid-2">' +
          '<div class="form-field"><label>发送范围</label><select name="scope" id="notify-scope">' +
            '<option value="all"' + (state.notifyScope === 'all' ? ' selected' : '') + '>普发（全部注册用户）</option>' +
            '<option value="some"' + (state.notifyScope === 'some' ? ' selected' : '') + '>私发（指定用户，可多选）</option>' +
          '</select></div>' +
          '<div class="form-field" id="notify-recipients-field"' + (state.notifyScope === 'some' ? '' : ' style="display:none"') + '>' +
            '<label>收件人（按住 Ctrl / Cmd 可多选）</label>' +
            '<select name="user_ids" multiple size="5">' + opts + '</select>' +
            '<div class="small muted" style="margin-top:4px">共 ' + users.length + ' 位注册用户</div></div>' +
        '</div>' +
        '<div class="form-field"><label>标题 *</label><input type="text" name="title" maxlength="80" required placeholder="例如：关于资料脱敏的说明" /></div>' +
        '<div class="form-field"><label>内容</label><textarea name="body" maxlength="1000" style="min-height:90px" placeholder="写清楚原因或需要同学做什么"></textarea></div>' +
        '<div class="small" id="notify-error" style="color:var(--danger,#c0392b)"></div>' +
        '<div style="margin-top:10px"><button type="submit" class="btn btn-primary">发送</button></div>' +
      '</form></div>' +
      '<div class="card panel"><h3 style="margin-top:0">发送历史 <span class="small muted">（最近 200 条）</span></h3>' +
        (history ? '<div class="table-wrap"><table class="data"><thead><tr><th>时间</th><th>标题</th><th>类型</th><th>收件人</th><th>状态</th></tr></thead><tbody>' +
          history + '</tbody></table></div>'
          : '<div class="empty"><div class="big">🔔</div><h3>还没有发送过通知</h3></div>') +
      '</div>';
  }

  async function submitNotifySend(form) {
    if (!canEdit()) return;
    var fd = new FormData(form);
    var errEl = document.getElementById('notify-error');
    function fail(m) { if (errEl) errEl.textContent = m; toast(m, 'err'); }
    var scope = String(fd.get('scope') || 'all');
    var title = String(fd.get('title') || '').trim();
    var body = String(fd.get('body') || '').trim();
    if (!title) return fail('请填写标题');
    var ids = scope === 'some' ? (fd.getAll('user_ids') || []).map(String).filter(Boolean) : null;
    if (scope === 'some' && !ids.length) return fail('请选择至少一位收件人');
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    var n = await notifyRpc('notify_send', {
      p_title: title, p_body: body, p_kind: 'system', p_user_ids: ids
    });
    if (!Number(n)) {
      fail('发送失败：请确认已执行通知中心增量 SQL，且你有管理员/学生会权限');
      if (btn) btn.disabled = false;
      return;
    }
    form.reset();
    if (errEl) errEl.textContent = '';
    if (btn) btn.disabled = false;
    await loadMyNotifications();
    await loadNotifySent();
    toast(scope === 'some' ? '已私发给 ' + n + ' 位用户' : '已普发给 ' + n + ' 位用户', 'ok');
    render();
  }

  function openFavGroupForm(groupId) {
    var g = groupId ? favGroupById(groupId) : null;
    if (groupId && !g) { toast('分组不存在', 'err'); return; }
    showModal(modalHead(g ? '编辑分组' : '新建收藏分组') +
      '<form data-form="fav-group-save">' +
      '<input type="hidden" name="id" value="' + (g ? esc(g.id) : '') + '" />' +
      '<div class="modal-body"><div class="form-field"><label>分组名称（最多 30 字）</label>' +
        '<input type="text" name="name" maxlength="30" required value="' + (g ? esc(g.name) : '') + '" placeholder="例如：生理学易错题" /></div>' +
        '<p class="small muted" style="margin-bottom:0">分组只有一层，不能把分组放进分组里。</p></div>' +
      '<div class="modal-foot">' +
        (g ? '<button type="button" class="btn btn-danger" data-action="fav-group-del" data-id="' + esc(g.id) + '">删除分组</button>' : '') +
        '<button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">' + (g ? '保存' : '创建') + '</button>' +
      '</div></form>');
  }

  async function submitFavGroupForm(form) {
    if (!state.session) { openLogin(); return; }
    var idEl = form.querySelector('[name="id"]');
    var id = idEl ? String(idEl.value || '') : '';
    var nameEl = form.querySelector('[name="name"]');
    var name = nameEl ? String(nameEl.value || '').trim() : '';
    if (!name) { toast('请输入分组名称', 'err'); return; }
    var uid = String(state.session.user.id);
    var dup = (state.favGroups || []).some(function (g) {
      return String(g.name) === name && String(g.id) !== id;
    });
    if (dup) { toast('已有同名分组，换一个名字吧', 'err'); return; }
    var r;
    if (id) {
      r = await cloud.database.from('favorite_groups').update({ name: name })
        .eq('id', id).eq('user_id', uid).select();
    } else {
      r = await cloud.database.from('favorite_groups').insert({ user_id: uid, name: name }).select();
    }
    if (r.error || !r.data || !r.data.length) {
      toast((id ? '保存' : '创建') + '失败：' + errMessage(r.error, '请重试'), 'err'); return;
    }
    closeModal();
    toast(id ? '分组已重命名' : '分组已创建', 'ok');
    if (!id && r.data[0]) state.favFilter = 'g:' + r.data[0].id;
    await loadMyFavorites();
    render();
  }

  async function deleteFavGroup(id) {
    if (!state.session) { openLogin(); return; }
    var g = favGroupById(id);
    if (!g) return;
    var n = (state.myFavs || []).filter(function (f) { return String(f.group_id) === String(id); }).length;
    if (!confirm('删除分组「' + g.name + '」？' + (n ? '里面的 ' + n + ' 条收藏会变成「未分组」，题目不会丢。' : '该分组目前没有收藏。'))) return;
    var r = await cloud.database.from('favorite_groups').delete()
      .eq('id', id).eq('user_id', String(state.session.user.id));
    if (r.error) { toast('删除失败：' + errMessage(r.error, '请重试'), 'err'); return; }
    closeModal();
    toast('分组已删除', 'ok');
    await loadMyFavorites();
    render();
  }

  async function removeFavorite(id) {
    if (!state.session) { openLogin(); return; }
    if (!confirm('取消收藏这道题？')) return;
    var r = await cloud.database.from('favorites').delete()
      .eq('id', id).eq('user_id', String(state.session.user.id));
    if (r.error) { toast('取消收藏失败：' + errMessage(r.error, '请重试'), 'err'); return; }
    toast('已取消收藏', 'ok');
    await loadMyFavorites();
    render();
  }

  async function moveFavorite(id, groupId) {
    if (!state.session) return;
    var gid = groupId === '' || groupId == null ? null : Number(groupId);
    var r = await cloud.database.from('favorites').update({ group_id: gid })
      .eq('id', id).eq('user_id', String(state.session.user.id)).select();
    if (r.error) { toast('移动失败：' + errMessage(r.error, '请重试'), 'err'); await loadMyFavorites(); render(); return; }
    var g = gid == null ? null : favGroupById(gid);
    toast('已移到「' + (g ? g.name : '未分组') + '」', 'ok');
    await loadMyFavorites();
    render();
  }

  function renderMyFiles() {
    if (!state.session) {
      return '<div class="empty"><div class="big">🔒</div><h3>请先登录</h3><p>「我的文件」是登录用户专属的私密空间。</p>' +
        '<button class="btn btn-primary" data-action="login">登录 / 注册</button></div>';
    }
    var all = state.privateFiles || [];
    var shown = myFilesFiltered();
    var counts = { all: all.length, private: 0, pending: 0, approved: 0, rejected: 0 };
    all.forEach(function (f) { if (counts[f.share_status] != null) counts[f.share_status]++; });

    var chips = [['all', '全部'], ['private', '私密'], ['pending', '审核中'], ['approved', '已公开'], ['rejected', '未通过']]
      .map(function (c) {
        return '<button class="chip' + (state.myFileFilter === c[0] ? ' active' : '') + '" data-action="myfiles-filter" data-filter="' + c[0] + '">' +
          c[1] + '（' + counts[c[0]] + '）</button>';
      }).join('');

    var cards = shown.map(function (f) {
      var st = f.share_status || 'private';
      var meta = [f.grade, f.subject, f.doc_type].filter(Boolean).join(' · ');
      var acts = '<button class="btn btn-sm" data-action="pf-preview" data-id="' + esc(f.id) + '">预览</button>' +
        '<button class="btn btn-sm" data-action="pf-download" data-id="' + esc(f.id) + '">下载</button>' +
        '<button class="btn btn-sm" data-action="pf-quiz" data-id="' + esc(f.id) + '">AI 识题</button>' +
        '<button class="btn btn-sm" data-action="pf-rename" data-id="' + esc(f.id) + '">重命名</button>';
      if (st === 'private' || st === 'rejected') {
        acts += '<button class="btn btn-sm btn-primary" data-action="pf-contribute" data-id="' + esc(f.id) + '">' +
          (st === 'rejected' ? '重新提交' : '贡献给所有人') + '</button>';
      }
      acts += '<button class="btn btn-sm btn-ghost" data-action="pf-delete" data-id="' + esc(f.id) + '">删除</button>';

      var note = '';
      if (st === 'rejected' && f.review_note) {
        note = '<div class="pf-note bad">未通过原因：' + esc(f.review_note) + '　修改后可重新提交。</div>';
      } else if (st === 'pending') {
        note = '<div class="pf-note">已提交审核，一般 1–3 天出结果，审核期间你仍然可以正常使用。</div>';
      } else if (st === 'approved') {
        note = '<div class="pf-note ok">已公开到资料库' +
          (f.resource_id ? '（<button class="pf-link" data-action="pf-open-public" data-id="' + esc(f.resource_id) + '">去看看</button>）' : '') + '。</div>';
      }

      return '<article class="pf-card">' +
        '<div class="pf-top"><strong>' + esc(f.title) + '</strong>' + privateStatusBadge(st) + '</div>' +
        '<div class="pf-meta">' + esc(meta || '未分类') + '　·　' + esc(formatSize(f.file_size)) +
          '　·　' + esc(formatDate(f.created_at)) + '</div>' +
        (f.description ? '<div class="pf-desc">' + esc(f.description) + '</div>' : '') +
        note +
        '<div class="pf-acts">' + acts + '</div></article>';
    }).join('');

    return '<div class="page-head"><div><h1>我的文件</h1><p>这里的文件默认只有你自己能看到；点「贡献给所有人」才会进入审核，通过后才会出现在资料库。</p></div>' +
        '<div class="head-actions"><button class="btn" data-action="quota-apply">申请扩容</button>' +
        '<button class="btn" data-action="pf-batch-upload">批量上传</button>' +
        '<button class="btn btn-primary" data-action="pf-upload">＋ 上传文件</button></div></div>' +
      '<div class="notice-bar">🔒 仅自己可见 · 当前上限 ' + currentQuota() + ' 个文件 · 单个文件不超过 ' + MAX_UPLOAD_MB + ' MB。' +
        '想把资料分享给同学？上传后点「贡献给所有人」，管理员或学生会审核通过后全站可见。</div>' +
      '<div class="filter-bar" style="margin-top:14px"><div class="filter-row"><span class="filter-label">状态</span>' +
        '<div class="filter-chips">' + chips + '</div></div></div>' +
      (cards ? '<div class="pf-list">' + cards + '</div>'
        : '<div class="card empty"><div class="big">📁</div><h3>' + (all.length ? '这个状态下没有文件' : '还没有上传任何文件') + '</h3>' +
          '<p>上传后只有你能看到，可以预览、下载，也可以让 AI 把它变成可以刷的题目。</p>' +
          '<button class="btn btn-primary" data-action="pf-upload">上传第一个文件</button></div>');
  }

  function openQuotaForm() {
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    var cur = currentQuota();
    showModal(modalHead('申请扩容') +
      '<form data-form="quota-request"><div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">当前私密文件上限 <strong>' + cur + '</strong> 个。提交理由后由管理员或学生会审核，通过后上限会自动更新。</p>' +
        '<div class="form-field" style="margin-bottom:12px"><label>申请上限</label><select name="requested_quota">' +
          [40, 60, 100, 200].filter(function (n) { return n > cur; }).map(function (n) {
            return '<option value="' + n + '">' + n + ' 个</option>';
          }).join('') + '</select></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>申请理由（必填）</label>' +
          '<textarea name="reason" rows="3" maxlength="500" required placeholder="例如：课程资料较多，需要保存更多扫描件"></textarea></div>' +
        '<div class="small" id="quota-error" style="color:var(--danger,#c0392b)"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">提交申请</button></div></form>');
  }

  async function submitQuotaForm(form) {
    if (!state.session) { openLogin(); return; }
    var fd = new FormData(form);
    var reason = String(fd.get('reason') || '').trim();
    var errEl = document.getElementById('quota-error');
    if (!reason) { if (errEl) errEl.textContent = '请填写申请理由'; return; }
    var r = await cloud.database.from('quota_requests').insert({
      user_id: String(state.session.user.id),
      current_quota: currentQuota(),
      requested_quota: Number(fd.get('requested_quota')) || 40,
      reason: reason,
      status: 'pending'
    }).select();
    if (r.error || !r.data || !r.data.length) {
      toast('提交失败：' + errMessage(r.error, '没有权限'), 'err');
      if (errEl) errEl.textContent = '提交失败，请稍后重试';
      return;
    }
    closeModal();
    toast('申请已提交，等待审核', 'ok');
  }

  function openProfileForm() {
    // 「资料」已升级为「个人中心」页面，保留旧入口以免外部链接失效
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    pushNav();
    state.view = 'profile';
    state.keyword = '';
    closeNav(); syncSearchInput(); render();
  }

  async function submitProfileForm(form) {
    if (!state.session) { openLogin(); return; }
    var errEl = document.getElementById('profile-error');
    function fail(m) { if (errEl) errEl.textContent = m; toast(m, 'err'); }
    var uid = String(state.session.user.id);
    var nameEl = form.querySelector('[name="display_name"]');
    var nick = nameEl ? String(nameEl.value || '').trim() : '';
    if (!nick) return fail('请填写昵称');
    if (nick.length > 20) return fail('昵称最多 20 个字');
    var input = form.querySelector('input[type="file"]');
    var file = input && input.files && input.files[0];
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      var patch = { display_name: nick };
      var bdEl = form.querySelector('[name="birthday"]');
      var grEl = form.querySelector('[name="grade"]');
      var mjEl = form.querySelector('[name="major"]');
      patch.birthday = bdEl && bdEl.value ? String(bdEl.value).slice(0, 10) : null;
      patch.grade = grEl ? String(grEl.value || '') : '';
      patch.major = mjEl ? String(mjEl.value || '').trim().slice(0, 40) : '';
      if (file) {
        if (file.size > 2 * 1024 * 1024) throw new Error('图片超过 2 MB');
        if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('只支持 JPG / PNG / WEBP 图片');
        var ext = /png/i.test(file.type) ? '.png' : /webp/i.test(file.type) ? '.webp' : '.jpg';
        var safeName = 'avatar_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) + ext;
        var path = cloud.storage.sharedPath(uid, 'avatar/' + safeName);
        var up = await cloud.storage.upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) throw new Error(errMessage(up.error, '头像上传失败'));
        patch.avatar_url = path;
      }
      var r = await cloud.database.from('profiles').update(patch).eq('user_id', uid).select();
      if (r.error) throw new Error(errMessage(r.error, '保存失败'));
      if (!r.data || !r.data.length) {
        var email = (window.AppAuth && AppAuth.emailOf) ? AppAuth.emailOf(state.session) : (state.session.user.email || null);
        var ins = await cloud.database.from('profiles').insert({
          user_id: uid, display_name: nick, email: email || null, avatar_url: patch.avatar_url || null,
          birthday: patch.birthday, grade: patch.grade, major: patch.major
        });
        if (ins.error) throw new Error(errMessage(ins.error, '保存失败'));
      }
      state.myName = nick;
      state.myBirthday = patch.birthday || '';
      state.myGrade = patch.grade || '';
      state.myMajor = patch.major || '';
      if (patch.avatar_url) state.myAvatar = patch.avatar_url;
      await loadAvatarUrls();
      if (modalRoot.innerHTML) closeModal();
      if (window.AppAuth && AppAuth.refresh) { try { await AppAuth.refresh(); } catch (e) {} }
      toast('个人资料已保存', 'ok');
      render();
    } catch (e) {
      fail(e.message || '保存失败');
      if (btn) btn.disabled = false;
    }
  }

  function openPrivateUploadForm() {
    if (!state.session) { toast('请先登录后再上传', 'err'); openLogin(); return; }
    if ((state.privateFiles || []).length >= currentQuota()) {
      toast('私密文件已达上限（' + currentQuota() + ' 个），可以先删除一些，或把资料贡献出去', 'err');
      return;
    }
    showModal(
      modalHead('上传到我的文件') +
      '<form data-form="private-upload"><div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">上传后只有你自己能看到。想分享给同学，上传后在列表里点「贡献给所有人」。</p>' +
        '<div class="form-field" style="margin-bottom:12px"><label>选择文件 *</label>' +
          '<input type="file" name="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.md,.txt,.zip,.rar,.7z,.jpg,.jpeg,.png,.gif,.webp" />' +
          '<div class="small muted" id="pf-file-hint">单个文件最大 ' + MAX_UPLOAD_MB + ' MB</div></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>标题（可留空，默认用文件名）</label><input type="text" name="title" maxlength="120" /></div>' +
        '<div class="grid-2">' +
          '<div class="form-field"><label>资料类型</label><select name="doc_type">' +
            DOC_TYPES.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('') + '</select></div>' +
          '<div class="form-field"><label>年级</label><select name="grade">' +
            GRADES.map(function (g) { return '<option value="' + esc(g) + '"' + (g === state.grade ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>科目</label><select name="subject"><option value="">未指定</option>' + subjectOptionsHtml(state.subject) + '</select></div>' +
        '<div class="form-field"><label>备注（可选）</label><textarea name="description" maxlength="300" style="min-height:70px" placeholder="例如：2024 秋 系统解剖学 期末真题"></textarea></div>' +
        '<div class="error-text" id="pf-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">上传</button></div></form>'
    );
  }

  async function submitPrivateUpload(form) {
    if (!state.session) { openLogin(); return; }
    var errEl = document.getElementById('pf-error');
    function fail(msg) { if (errEl) errEl.textContent = msg; toast(msg, 'err'); }
    var fd = new FormData(form);
    var input = form.querySelector('input[type="file"]');
    var file = input && input.files && input.files[0];
    if (!file) return fail('请选择要上传的文件');
    if (!file.size) return fail('这个文件是空的，请重新选择');
    if (file.size > MAX_UPLOAD_BYTES) return fail('文件 ' + formatSize(file.size) + ' 超过单个文件上限 ' + MAX_UPLOAD_MB + ' MB');
    if ((state.privateFiles || []).length >= currentQuota()) return fail('私密文件已达上限（' + currentQuota() + ' 个）');

    var title = String(fd.get('title') || '').trim() || String(file.name).replace(/\.[^.]+$/, '');
    var extMatch = String(file.name).match(/\.([a-zA-Z0-9]{1,12})$/);
    var ext = extMatch ? '.' + extMatch[1].toLowerCase() : '';
    var safeName = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + ext;
    var path = cloud.storage.sharedPath(state.session.user.id, 'private/' + safeName);
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      var up = await cloud.storage.upload(path, file, { contentType: guessMime(safeName), upsert: false });
      if (up.error) throw new Error(errMessage(up.error, '文件上传失败'));
      var ins = await cloud.database.from('private_files').insert({
        title: title,
        file_name: file.name,
        file_path: path,
        file_size: file.size,
        file_ext: getExt(file.name),
        doc_type: String(fd.get('doc_type') || '其他资料'),
        grade: String(fd.get('grade') || '通用'),
        subject: String(fd.get('subject') || ''),
        description: String(fd.get('description') || ''),
        owner_name: state.session.user.email || state.session.user.name || '',
        share_status: 'private'
      });
      if (ins.error) {
        // 入库失败时清掉刚上传的文件，避免占用存储
        try { await cloud.storage.remove([path]); } catch (e2) {}
        throw new Error(errMessage(ins.error, '保存记录失败'));
      }
      await logUpload(file, false, (ins.data && ins.data[0] && ins.data[0].id) || '', '', title);
      closeModal();
      toast('已上传，只有你自己能看到', 'ok');
      await loadMyFiles();
      state.view = 'myfiles';
      render();
    } catch (e) {
      fail(e.message || '上传失败');
      if (btn) btn.disabled = false;
    }
  }

  // ---------- 批量 / 整个文件夹上传 ----------
  function openBatchUpload(mode) {
    if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
    if (mode === 'private' && (state.privateFiles || []).length >= currentQuota()) {
      toast('私密文件已达上限（' + currentQuota() + ' 个）', 'err'); return;
    }
    var isPublic = mode === 'public';
    if (isPublic && !canEdit()) { toast('仅管理员或学生会可批量上传公开资料', 'err'); return; }
    var defGrade = state.grade === '全部' ? '通用' : state.grade;
    var defSubject = state.subject === '全部' ? '' : state.subject;
    var folderOpts = isPublic
      ? folderSelectHtml(state.folderId || '', null, '根目录（不放入文件夹）')
      : '';
    showModal(
      modalHead(isPublic ? '批量上传资料' : '批量上传到我的文件') +
      '<form data-form="batch-upload" data-mode="' + (isPublic ? 'public' : 'private') + '"><div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">' +
          (isPublic ? '可一次选择多个文件，或选择整个文件夹上传。每个文件会成为一份资料，标题默认取文件名（不含扩展名）。'
                    : '可一次选择多个文件或整个文件夹。上传后只有你自己可见，每个文件占一个私密名额。') +
        '</p>' +
        '<div class="form-field" style="margin-bottom:12px"><label>选择多个文件</label>' +
          '<input type="file" name="files_multi" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.md,.txt,.zip,.rar,.7z,.jpg,.jpeg,.png,.gif,.webp" />' +
          '<div class="small muted">按住 Ctrl / Shift 可多选；单个文件最大 ' + MAX_UPLOAD_MB + ' MB</div></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>或选择整个文件夹</label>' +
          '<input type="file" name="files_dir" webkitdirectory directory multiple />' +
          '<div class="small muted">选择文件夹后会自动上传其中所有支持的文件（含子目录）</div></div>' +
        '<div class="grid-2">' +
          '<div class="form-field"><label>资料类型</label><select name="doc_type">' +
            DOC_TYPES.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('') + '</select></div>' +
          '<div class="form-field"><label>年级</label><select name="grade">' +
            GRADES.map(function (g) { return '<option value="' + esc(g) + '"' + (g === defGrade ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>科目</label><select name="subject"><option value="">未指定</option>' + subjectOptionsHtml(defSubject) + '</select></div>' +
        (isPublic ? '<div class="form-field" style="margin-bottom:12px"><label>放入文件夹</label>' + folderOpts + '</div>' : '') +
        '<div class="form-field"><label>统一备注（可选，会写进每份资料）</label><textarea name="description" maxlength="300" style="min-height:60px" placeholder="例如：2024 秋 期末复习资料"></textarea></div>' +
        '<div class="progress-wrap" id="batch-progress" style="display:none;margin-top:12px">' +
          '<div class="small" id="batch-status">准备上传…</div>' +
          '<div class="progress-track"><div class="progress-bar" id="batch-bar" style="width:0%"></div></div>' +
        '</div>' +
        '<div class="error-text" id="batch-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">开始上传</button></div></form>'
    );
  }

  var SUPPORTED_BATCH_EXT = /\.(pdf|docx?|xlsx?|csv|pptx?|md|txt|zip|rar|7z|jpe?g|png|gif|webp)$/i;

  async function submitBatchUpload(form) {
    if (!state.session) { openLogin(); return; }
    var isPublic = form.dataset.mode === 'public';
    if (isPublic && !canEdit()) { toast('没有权限', 'err'); return; }
    var errEl = document.getElementById('batch-error');
    var statusEl = document.getElementById('batch-status');
    var barEl = document.getElementById('batch-bar');
    var progEl = document.getElementById('batch-progress');
    function fail(msg) { if (errEl) errEl.textContent = msg; toast(msg, 'err'); }

    var fd = new FormData(form);
    var multi = form.querySelector('input[name="files_multi"]');
    var dir = form.querySelector('input[name="files_dir"]');
    var files = [];
    if (multi && multi.files) files = files.concat(Array.prototype.slice.call(multi.files));
    if (dir && dir.files) files = files.concat(Array.prototype.slice.call(dir.files));
    // 同一文件可能被两个 input 选中，按 name+size+lastModified 去重
    var seen = {};
    files = files.filter(function (f) {
      var k = f.name + '|' + f.size + '|' + f.lastModified;
      if (seen[k]) return false; seen[k] = 1; return true;
    });
    files = files.filter(function (f) { return SUPPORTED_BATCH_EXT.test(f.name); });
    if (!files.length) return fail('没有找到支持格式的文件');

    var over = files.filter(function (f) { return f.size > MAX_UPLOAD_BYTES; });
    if (over.length) return fail(over.length + ' 个文件超过 ' + MAX_UPLOAD_MB + ' MB（如 ' + over[0].name + '），请先压缩或单独上传');
    if (!isPublic && (state.privateFiles || []).length + files.length > currentQuota()) {
      return fail('私密文件将超过上限（' + currentQuota() + ' 个），本次 ' + files.length + ' 个请分批上传或先删除一些');
    }

    var docType = String(fd.get('doc_type') || '其他资料');
    var grade = String(fd.get('grade') || '通用');
    var subject = String(fd.get('subject') || '');
    var description = String(fd.get('description') || '');
    var folderId = isPublic ? String(fd.get('folder_id') || '') : '';
    var folder = folderId ? folderById(folderId) : null;
    if (folder && folder.doc_type && folder.doc_type !== docType) {
      return fail('文件夹「' + folder.name + '」属于「' + folder.doc_type + '」，与资料类型「' + docType + '」不一致');
    }

    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    if (progEl) progEl.style.display = '';
    var ok = 0, failedNames = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (statusEl) statusEl.textContent = '正在上传 ' + (i + 1) + ' / ' + files.length + '：' + f.name;
      if (barEl) barEl.style.width = Math.round(i / files.length * 100) + '%';
      try {
        var extMatch = String(f.name).match(/\.([a-zA-Z0-9]{1,12})$/);
        var ext = extMatch ? '.' + extMatch[1].toLowerCase() : '';
        var safeName = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + ext;
        var path = cloud.storage.sharedPath(state.session.user.id, (isPublic ? 'resources/' : 'private/') + safeName);
        var up = await cloud.storage.upload(path, f, { contentType: guessMime(safeName), upsert: false });
        if (up.error) throw new Error(errMessage(up.error, '上传失败'));
        var title = String(f.name).replace(/\.[^.]+$/, '');
        if (isPublic) {
          var payload = {
            title: title, doc_type: docType, grade: grade, subject: subject,
            folder_id: folderId ? Number(folderId) : null, description: description,
            file_name: f.name, file_path: path, file_size: f.size,
            file_ext: getExt(f.name), mime_type: guessMime(f.name),
            review_status: canEdit() ? '草稿' : '待审核',
            status: 'published', updated_at: new Date().toISOString()
          };
          var ins = await cloud.database.from('resources').insert(Object.assign(payload, {
            owner_name: state.session.user.name || (AppAuth && AppAuth.emailOf ? AppAuth.emailOf(state.session) : '') || '用户'
          })).select();
          if (ins.error || !ins.data || !ins.data.length) {
            try { await cloud.storage.remove([path]); } catch (e2) {}
            throw new Error(errMessage(ins.error, '保存失败'));
          }
          await logUpload(f, true, ins.data[0].id, folderId, title);
        } else {
          var ins2 = await cloud.database.from('private_files').insert({
            title: title, file_name: f.name, file_path: path, file_size: f.size,
            file_ext: getExt(f.name), doc_type: docType, grade: grade, subject: subject,
            description: description,
            owner_name: (AppAuth && AppAuth.emailOf ? AppAuth.emailOf(state.session) : '') || state.session.user.name || '',
            share_status: 'private'
          });
          if (ins2.error) {
            try { await cloud.storage.remove([path]); } catch (e2) {}
            throw new Error(errMessage(ins2.error, '保存失败'));
          }
          await logUpload(f, false, (ins2.data && ins2.data[0] && ins2.data[0].id) || '', '', title);
        }
        ok++;
      } catch (e) { failedNames.push(f.name + '（' + (e.message || '失败') + '）'); }
    }
    if (barEl) barEl.style.width = '100%';
    if (statusEl) statusEl.textContent = '完成：成功 ' + ok + ' 个，失败 ' + failedNames.length + ' 个';
    if (btn) btn.disabled = false;
    if (ok) {
      if (isPublic) await loadResources(); else await loadMyFiles();
      render();
    }
    if (failedNames.length) {
      if (errEl) errEl.textContent = '失败：' + failedNames.slice(0, 5).join('；') + (failedNames.length > 5 ? ' 等' : '');
      toast('已上传 ' + ok + ' 个，失败 ' + failedNames.length + ' 个', 'err');
    } else {
      toast('已上传 ' + ok + ' 个文件', 'ok');
      closeModal();
    }
  }

  function findPrivateFile(id) {
    return (state.privateFiles || []).filter(function (f) { return String(f.id) === String(id); })[0] || null;
  }

  async function openPrivatePreview(id) {
    // 审核时预览的是别人的文件，state.privateFiles 里没有，回落到审核列表
    var f = findPrivateFile(id) || findReviewFile(id);
    if (!f) { toast('文件不存在', 'err'); return; }
    showModal(modalHead('预览 · ' + f.title) + '<div class="modal-body"><div class="loading-block"><div class="spinner"></div><p>正在读取文件…</p></div></div>', true, 'modal-preview');
    try {
      var dl = await cloud.storage.download(f.file_path);
      if (dl.error || !dl.data) throw new Error(errMessage(dl.error, '文件读取失败'));
      var blob = dl.data;
      var ext = getExt(f.file_name);
      var body = '';
      if (ext === 'pdf') {
        var url = URL.createObjectURL(blob);
        state.objectUrls.push(url);
        body = '<iframe class="pdf-frame" src="' + url + '#toolbar=1&view=FitH"></iframe>';
      } else if (['md', 'txt'].indexOf(ext) >= 0) {
        var text = await blob.text();
        body = ext === 'md'
          ? '<div class="preview-scroll md-body">' + (window.DOMPurify ? window.DOMPurify.sanitize(window.marked ? window.marked.parse(stripFrontMatter(text)) : esc(text)) : esc(text)) + '</div>'
          : '<pre class="preview-scroll">' + esc(text) + '</pre>';
      } else if (EXTS.image.indexOf(ext) >= 0) {
        var imgUrl = URL.createObjectURL(blob);
        state.objectUrls.push(imgUrl);
        body = '<div class="preview-scroll"><img src="' + imgUrl + '" alt="' + esc(f.title) + '" /></div>';
      } else {
        body = '<div class="empty"><div class="big">📄</div><h3>该格式建议下载后查看</h3><p>Word / Excel / PPT 等文件请下载后用本地软件打开。</p></div>';
      }
      showModal(modalHead('预览 · ' + f.title) + '<div class="modal-body"><p class="preview-title">' + esc(f.file_name) +
        ' <span class="muted small">(' + esc(formatSize(f.file_size)) + ')</span></p>' + body + '</div>' +
        '<div class="modal-foot"><button class="btn" data-action="close-modal">关闭</button>' +
        '<button class="btn btn-primary" data-action="pf-download" data-id="' + esc(f.id) + '">下载文件</button></div>', true, 'modal-preview');
    } catch (e) {
      showModal(modalHead('预览失败') + '<div class="modal-body"><div class="empty"><div class="big">!</div><h3>无法预览</h3><p>' + esc(e.message || '未知错误') + '</p></div></div>' +
        '<div class="modal-foot"><button class="btn" data-action="close-modal">关闭</button></div>', true);
    }
  }

  async function downloadPrivateFile(id) {
    var f = findPrivateFile(id);
    if (!f) return;
    try {
      var dl = await cloud.storage.download(f.file_path);
      if (dl.error || !dl.data) throw new Error(errMessage(dl.error, '下载失败'));
      var url = URL.createObjectURL(dl.data);
      var a = document.createElement('a');
      a.href = url; a.download = f.file_name || 'download';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    } catch (e) { toast('下载失败：' + (e.message || '请重试'), 'err'); }
  }

  function openPrivateRename(id) {
    var f = findPrivateFile(id);
    if (!f) return;
    showModal(modalHead('重命名') + '<form data-form="private-rename" data-id="' + esc(f.id) + '"><div class="modal-body">' +
      '<div class="form-field"><label>标题</label><input type="text" name="title" value="' + esc(f.title) + '" maxlength="120" required /></div>' +
      '<div class="form-field" style="margin-top:12px"><label>备注</label><textarea name="description" maxlength="300" style="min-height:70px">' + esc(f.description || '') + '</textarea></div>' +
      '<div class="error-text" id="pf-error"></div></div>' +
      '<div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">保存</button></div></form>');
  }

  async function submitPrivateRename(form) {
    var id = form.dataset.id;
    var f = findPrivateFile(id);
    if (!f) return;
    var fd = new FormData(form);
    var title = String(fd.get('title') || '').trim();
    if (!title) { var e = document.getElementById('pf-error'); if (e) e.textContent = '请填写标题'; return; }
    var r = await cloud.database.from('private_files').update({
      title: title,
      description: String(fd.get('description') || ''),
      updated_at: new Date().toISOString()
    }).eq('id', Number(id)).select();
    if (r.error || !r.data || !r.data.length) { toast('保存失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    closeModal();
    toast('已保存', 'ok');
    await loadMyFiles();
    render();
  }

  async function deletePrivateFile(id) {
    var f = findPrivateFile(id);
    if (!f) return;
    if (!confirm('确定删除「' + f.title + '」吗？文件会从云端移除，无法恢复。')) return;
    var r = await cloud.database.from('private_files').delete().eq('id', Number(id)).select();
    if (r.error || !r.data || !r.data.length) { toast('删除失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    try { await cloud.storage.remove([f.file_path]); } catch (e) {}
    // 连带删掉这份文件的私密题库，避免留下孤立数据
    try { await cloud.database.from('quiz_banks').delete().eq('private_file_id', Number(id)); } catch (e) {}
    toast('已删除', 'ok');
    await loadMyFiles();
    render();
  }

  async function contributePrivateFile(id) {
    var f = findPrivateFile(id);
    if (!f) return;
    if (!confirm('把「' + f.title + '」提交给管理员审核，通过后全站同学都能看到？\n\n审核期间文件仍然只有你能用；没通过会告诉你原因，可以改完再交。')) return;
    var r = await cloud.database.from('private_files').update({
      share_status: 'pending',
      review_note: null,
      updated_at: new Date().toISOString()
    }).eq('id', Number(id)).select();
    if (r.error || !r.data || !r.data.length) { toast('提交失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    toast('已提交审核，一般 1–3 天出结果', 'ok');
    await loadMyFiles();
    render();
  }

  function openPrivateQuiz(id) {
    var f = findPrivateFile(id);
    if (!f) return;
    window.open(shareLink('quiz.html?pf=' + encodeURIComponent(f.id)), '_blank', 'noopener');
  }

  // ---------- 贡献审核（admin / manager） ----------

  function renderAdminReview() {
    if (!canEdit()) return '';
    var list = state.reviewFiles || [];
    var pending = list.filter(function (f) { return f.share_status === 'pending'; });
    var rejected = list.filter(function (f) { return f.share_status === 'rejected'; });
    function rowHtml(f) {
      var q = (state.privateFiles || []).filter(function (x) { return String(x.id) === String(f.id); })[0] || f;
      return '<tr>' +
        '<td><div class="fb-cell"><strong>' + esc(f.title) + '</strong>' +
          '<div class="small muted">' + esc(f.file_name || '') + ' · ' + esc(formatSize(f.file_size)) + '</div></div></td>' +
        '<td>' + esc(f.owner_name || f.owner_id || '—') + '<div class="small muted">' + esc(formatDateTime(f.updated_at || f.created_at)) + '</div></td>' +
        '<td>' + privateStatusBadge(f.share_status) + (f.review_note ? '<div class="small muted">' + esc(f.review_note) + '</div>' : '') + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn btn-sm" data-action="review-preview" data-id="' + esc(f.id) + '">预览</button>' +
          (f.share_status === 'pending'
            ? '<button class="btn btn-sm btn-primary" data-action="review-approve" data-id="' + esc(f.id) + '">通过</button>' +
              '<button class="btn btn-sm btn-danger" data-action="review-reject" data-id="' + esc(f.id) + '">驳回</button>'
            : '') +
        '</div></td></tr>';
    }
    return '<div class="card panel" style="margin-bottom:16px"><div class="admin-sum" style="margin-bottom:0">' +
        '<span>待审核 <b>' + pending.length + '</b> 条</span>' +
        '<span>已驳回 <b>' + rejected.length + '</b> 条</span>' +
        '<span class="small muted">通过后文件转入公开资料库，对应的私密题库也会自动公开</span>' +
      '</div></div>' +
      '<div class="card panel">' +
      (list.length
        ? '<div class="table-wrap"><table class="data"><thead><tr><th>文件</th><th>上传者</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
          pending.map(rowHtml).join('') + rejected.map(rowHtml).join('') + '</tbody></table></div>'
        : '<div class="empty"><div class="big">📥</div><h3>没有待审核的贡献</h3><p>同学在「我的文件」里点「贡献给所有人」后，会出现在这里。</p></div>') +
      '</div>';
  }

  function findReviewFile(id) {
    var all = (state.reviewFiles || []).concat(state.privateFiles || []);
    return all.filter(function (f) { return String(f.id) === String(id); })[0] || null;
  }

  function openReviewApprove(id) {
    if (!canEdit()) return;
    var f = findReviewFile(id);
    if (!f) return;
    showModal(modalHead('审核通过 · 确认公开信息') +
      '<form data-form="review-approve" data-id="' + esc(f.id) + '"><div class="modal-body">' +
        '<p class="small muted" style="margin-top:0">确认下面的信息后，文件会复制到公开资料库，对应的私密题库也会自动公开。</p>' +
        '<div class="form-field" style="margin-bottom:12px"><label>标题 *</label><input type="text" name="title" required maxlength="120" value="' + esc(f.title) + '" /></div>' +
        '<div class="grid-2">' +
          '<div class="form-field"><label>资料类型</label><select name="doc_type">' +
            DOC_TYPES.map(function (t) { return '<option value="' + esc(t) + '"' + (f.doc_type === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></div>' +
          '<div class="form-field"><label>年级</label><select name="grade">' +
            GRADES.map(function (g) { return '<option value="' + esc(g) + '"' + (f.grade === g ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>科目</label><select name="subject"><option value="">未指定</option>' + subjectOptionsHtml(f.subject) + '</select></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>文件夹</label><select name="folder_id"><option value="">不归档</option>' +
          (state.folders || []).map(function (fo) { return '<option value="' + esc(fo.id) + '">' + esc(fo.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="form-field"><label>简介（可选）</label><textarea name="description" maxlength="300" style="min-height:70px">' + esc(f.description || '') + '</textarea></div>' +
        '<div class="form-field"><label>给上传者的说明（可选，会发到他的通知中心）</label>' +
          '<textarea name="note" maxlength="300" style="min-height:60px" placeholder="例如：已按科目归档到「系统解剖学」，感谢分享！"></textarea></div>' +
        '<div class="error-text" id="rv-error"></div>' +
      '</div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">通过并公开</button></div></form>');
  }

  async function submitReviewApprove(form) {
    if (!canEdit()) return;
    var id = form.dataset.id;
    var f = findReviewFile(id);
    var errEl = document.getElementById('rv-error');
    if (!f) { if (errEl) errEl.textContent = '记录不存在'; return; }
    var fd = new FormData(form);
    var title = String(fd.get('title') || '').trim();
    if (!title) { if (errEl) errEl.textContent = '请填写标题'; return; }
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      // 1. 把私密文件复制到公开目录（同一个 bucket，换路径即可）
      var dl = await cloud.storage.download(f.file_path);
      if (dl.error || !dl.data) throw new Error(errMessage(dl.error, '读取原文件失败'));
      var blob = dl.data;
      var extMatch = String(f.file_name || '').match(/\.([a-zA-Z0-9]{1,12})$/);
      var ext = extMatch ? '.' + extMatch[1].toLowerCase() : '';
      var safeName = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + ext;
      var pubPath = cloud.storage.sharedPath(state.session.user.id, 'resources/' + safeName);
      var up = await cloud.storage.upload(pubPath, blob, { contentType: guessMime(safeName), upsert: false });
      if (up.error) throw new Error(errMessage(up.error, '转存失败'));

      // 2. 写入公开资料表
      var folderId = String(fd.get('folder_id') || '');
      var ins = await cloud.database.from('resources').insert({
        title: title,
        category: String(fd.get('doc_type') || '其他资料'),
        doc_type: String(fd.get('doc_type') || '其他资料'),
        grade: String(fd.get('grade') || '通用'),
        subject: String(fd.get('subject') || ''),
        description: String(fd.get('description') || ''),
        folder_id: folderId ? Number(folderId) : null,
        file_name: f.file_name,
        file_path: pubPath,
        file_size: f.file_size,
        file_ext: getExt(f.file_name || ''),
        mime_type: guessMime(f.file_name || ''),
        owner_id: f.owner_id,
        owner_name: f.owner_name,
        status: 'published',
        review_status: '已通过',
        updated_at: new Date().toISOString()
      }).select();
      if (ins.error || !ins.data || !ins.data.length) throw new Error(errMessage(ins.error, '写入资料库失败'));
      var newRes = ins.data[0];

      // 3. 标记审核通过，并回填公开资料的 id
      await cloud.database.from('private_files').update({
        share_status: 'approved',
        review_note: null,
        reviewed_by: currentUserId(),
        reviewed_at: new Date().toISOString(),
        resource_id: newRes.id,
        updated_at: new Date().toISOString()
      }).eq('id', Number(id));

      // 4. 对应的私密题库自动转为公开题库（关联到新资料）
      try {
        await cloud.database.from('quiz_banks').update({
          visibility: 'public',
          resource_id: newRes.id,
          private_file_id: null,
          updated_at: new Date().toISOString()
        }).eq('private_file_id', Number(id));
      } catch (e) {}

      // 审核界面直接反馈：通过结论与管理员说明一起发到上传者的通知中心
      var note = String(fd.get('note') || '').trim();
      await sendReviewNotice(f.owner_id, '贡献审核已通过：《' + title + '》',
        note || ('你提交的《' + title + '》已通过审核并公开到资料库，感谢分享！'),
        'review', 'private_file', id);
      closeModal();
      toast('已通过并公开到资料库，已通知上传者', 'ok');
      await loadResources();
      await loadReviewQueue();
      await loadMyFiles();
      await loadMyNotifications();
      await loadNotifySent();
      render();
    } catch (e) {
      if (errEl) errEl.textContent = e.message || '操作失败';
      if (btn) btn.disabled = false;
    }
  }

  function openReviewReject(id) {
    if (!canEdit()) return;
    var f = findReviewFile(id);
    if (!f) return;
    showModal(modalHead('驳回贡献') + '<form data-form="review-reject" data-id="' + esc(f.id) + '"><div class="modal-body">' +
      '<p class="small muted" style="margin-top:0">驳回必须填写原因，同学会在「我的文件」里看到，改完可以重新提交。</p>' +
      '<div class="form-field"><label>驳回原因 *</label><textarea name="note" required maxlength="300" style="min-height:90px" placeholder="例如：文件里有老师姓名，请脱敏后再提交"></textarea></div>' +
      '<div class="error-text" id="rv-error"></div></div>' +
      '<div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-danger">确认驳回</button></div></form>');
  }

  async function submitReviewReject(form) {
    if (!canEdit()) return;
    var fd = new FormData(form);
    var note = String(fd.get('note') || '').trim();
    var errEl = document.getElementById('rv-error');
    if (!note) { if (errEl) errEl.textContent = '请填写驳回原因'; return; }
    var f = findReviewFile(form.dataset.id);
    var r = await cloud.database.from('private_files').update({
      share_status: 'rejected',
      review_note: note,
      reviewed_by: currentUserId(),
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }).eq('id', Number(form.dataset.id)).select();
    if (r.error || !r.data || !r.data.length) { toast('驳回失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    // 同一个驳回原因同时写 review_note（我的文件卡片）与通知中心（可留痕）
    await sendReviewNotice(f && f.owner_id, '贡献审核未通过：《' + (f ? f.title : '资料') + '》',
      '未通过原因：' + note + '　修改后可在「我的文件」里重新提交。',
      'review', 'private_file', form.dataset.id);
    closeModal();
    toast('已驳回，同学会看到原因', 'ok');
    await loadReviewQueue();
    await loadMyNotifications();
    await loadNotifySent();
    render();
  }

  // 配额审核 / 识别提案审核：审核意见从审核界面直接发到对方通知中心
  function openReviewDecision(kind, id, status) {
    if (!canEdit()) { toast('没有权限', 'err'); return; }
    var rows = kind === 'quota' ? (state.quotaRequests || []) : (state.proposals || []);
    var row = rows.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!row) { toast('记录不存在', 'err'); return; }
    var approve = status === 'approved';
    var what = kind === 'quota' ? '扩容申请' : '识别提案';
    var extra = kind === 'proposal' && approve ? '（通过后这份识别结果会覆盖该资料的云端共享题库）' : '';
    showModal(modalHead((approve ? '通过' : '驳回') + what + extra) +
      '<form data-form="review-decision"><div class="modal-body">' +
        '<input type="hidden" name="kind" value="' + esc(kind) + '" />' +
        '<input type="hidden" name="id" value="' + esc(id) + '" />' +
        '<input type="hidden" name="status" value="' + esc(status) + '" />' +
        '<p class="small muted" style="margin-top:0">审核意见会发到对方的通知中心' +
          (approve ? '（可选）。' : '，驳回必须填写原因。') + '</p>' +
        '<div class="form-field"><label>审核意见' + (approve ? '（可选）' : ' *') + '</label>' +
          '<textarea name="note" maxlength="500" style="min-height:90px"' + (approve ? '' : ' required') +
          ' placeholder="' + (approve ? '例如：已确认，感谢配合' : '例如：题目重复较多，请重新识别后再提交') + '"></textarea></div>' +
        '<div class="error-text" id="rv-error"></div></div>' +
        '<div class="modal-foot"><button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn ' + (approve ? 'btn-primary' : 'btn-danger') + '">确认' +
          (approve ? '通过' : '驳回') + '</button></div></form>');
  }

  async function submitReviewDecision(form) {
    if (!canEdit()) return;
    var fd = new FormData(form);
    var kind = String(fd.get('kind') || '');
    var id = String(fd.get('id') || '');
    var status = String(fd.get('status') || '');
    var note = String(fd.get('note') || '').trim();
    var errEl = document.getElementById('rv-error');
    var approve = status === 'approved';
    if (!approve && !note) { if (errEl) errEl.textContent = '请填写驳回原因'; return; }
    var rows = kind === 'quota' ? (state.quotaRequests || []) : (state.proposals || []);
    var row = rows.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!row) { toast('记录不存在', 'err'); return; }
    var table = kind === 'quota' ? 'quota_requests' : 'quiz_proposals';
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    var r = await cloud.database.from(table)
      .update({ status: status, reviewed_by: currentUserId(), reviewed_at: new Date().toISOString() })
      .eq('id', id).select();
    if (r.error || !r.data || !r.data.length) {
      toast('操作失败：' + errMessage(r.error, '没有权限'), 'err');
      if (btn) btn.disabled = false;
      return;
    }
    var uid = kind === 'quota' ? row.user_id : row.proposer_id;
    var what = kind === 'quota' ? '配额扩容申请' : '识别结果共享提案';
    var body = note || (approve
      ? (kind === 'quota' ? '你的私密文件上限已提高，可以在「我的文件」里继续上传。' : '你提交的识别结果已通过并更新到共享题库，感谢贡献！')
      : '未给出具体原因。');
    await sendReviewNotice(uid, what + (approve ? '已通过' : '未通过'),
      (approve ? '' : '未通过原因：') + body, kind === 'quota' ? 'quota' : 'proposal',
      kind === 'quota' ? 'private_file' : 'resource', kind === 'quota' ? id : row.resource_id);
    closeModal();
    toast('已' + (approve ? '通过' : '驳回') + '，已通知对方', 'ok');
    await loadStaffInsights();
    await loadMyNotifications();
    await loadNotifySent();
    render();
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
        '<td class="small muted" style="white-space:nowrap">' + esc(formatDate(r.created_at)) + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="btn btn-sm" data-action="preview" data-id="' + esc(r.id) + '">预览</button>' +
          '<button class="btn btn-sm" data-action="edit-resource" data-id="' + esc(r.id) + '">编辑</button>' +
          '<button class="btn btn-sm btn-danger" data-action="delete-resource" data-id="' + esc(r.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('');
    return '<div class="card panel"><div class="page-head" style="margin-bottom:14px"><div class="small muted">资料由管理员统一上传维护，上传后立即公开；这里可以编辑和清理。</div>' +
      '<div class="row-actions"><button class="btn" data-action="batch-upload">批量上传</button><button class="btn btn-primary" data-action="new-resource">+ 新增资料</button></div></div>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>类型</th><th>标题</th><th>资料类型</th><th>上传者</th><th>文件</th><th>状态</th><th>时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' :
        '<div class="empty"><div class="big">📁</div><h3>还没有资料</h3><p>点击“新增资料”上传第一份文件。</p></div>') + '</div>';
  }

  function renderAdminSubjects() {
    // 按同年级内的显示顺序编号；loadSubjects 已按 grade + sort_order 排好
    var idxByGrade = {};
    var rows = state.subjects.map(function (s) {
      var k = String(s.grade || '');
      var idx = idxByGrade[k] || 0; idxByGrade[k] = idx + 1;
      var sibs = state.subjects.filter(function (x) { return String(x.grade || '') === k; });
      var upBtn = '<button class="btn btn-sm btn-icon" data-action="subject-up" data-id="' + esc(s.id) + '" title="上移"' + (idx === 1 ? ' disabled' : '') + '>↑</button>';
      var downBtn = '<button class="btn btn-sm btn-icon" data-action="subject-down" data-id="' + esc(s.id) + '" title="下移"' + (idx === sibs.length ? ' disabled' : '') + '>↓</button>';
      return '<tr><td>' + esc(s.grade) + '</td><td>' + esc(s.name) + '</td><td>' + esc(idx) + ' / ' + sibs.length + '</td><td><div class="row-actions">' +
        upBtn + downBtn +
        '<button class="btn btn-sm" data-action="rename-subject" data-id="' + esc(s.id) + '" data-name="' + esc(s.name) + '" data-grade="' + esc(s.grade) + '">重命名</button>' +
        '<button class="btn btn-sm btn-danger" data-action="delete-subject" data-id="' + esc(s.id) + '" data-name="' + esc(s.name) + '" data-grade="' + esc(s.grade) + '">删除</button>' +
        '</div></td></tr>';
    }).join('');
    return '<div class="card panel">' +
      '<form data-form="subject-add" class="toolbar" style="margin-bottom:16px">' +
        '<select name="grade" style="max-width:120px">' + GRADES.map(function (g) { return '<option value="' + g + '">' + g + '</option>'; }).join('') + '</select>' +
        '<input type="text" name="name" placeholder="输入科目名称，例如：生物化学" required style="max-width:260px" />' +
        '<button class="btn btn-primary" type="submit">添加科目</button>' +
      '</form>' +
      (rows ? '<div class="table-wrap"><table class="data"><thead><tr><th>年级</th><th>科目名称</th><th>顺序</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">暂无科目。</p>') +
      '<p class="small muted" style="margin-top:10px">上移 / 下移可调整同一年级内科目的显示顺序；学生端筛选栏按此顺序展示。</p>' +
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
            (canEdit()
              ? '<div class="form-field"><label>可见状态</label><select name="status"><option value="published"' + (!item || item.status === 'published' ? ' selected' : '') + '>公开可见</option><option value="draft"' + (item && item.status === 'draft' ? ' selected' : '') + '>草稿（仅维护者可见）</option></select></div>' +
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
    if (!canEdit()) { toast('资料由管理员或学生会统一维护，如需补充请提交「反馈建议」', 'err'); return; }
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
        review_status: canEdit() ? String(fd.get('review_status') || '草稿') : '待审核',
        status: canEdit() ? String(fd.get('status') || 'published') : 'published',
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
      if (file) await logUpload(file, true, r.data[0].id, payload.folder_id, title);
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
        '<p class="small muted" style="margin-top:0">发现 bug、想提功能建议，或指出资料里的错误？欢迎告诉我们。所有人均可提交，仅学生会与管理员可见。</p>' +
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
    if (!canEdit()) { toast('只有管理员或学生会可以维护友链', 'err'); return; }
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
    if (!canEdit()) { if (errorEl) errorEl.textContent = '只有管理员或学生会可以维护友链'; return; }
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
    if (!canEdit()) { if (err) err.textContent = '只有管理员或学生会可以添加友链'; return; }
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
    if (!canEdit()) { toast('只有管理员或学生会可以删除友链', 'err'); return; }
    var l = findLink(id);
    if (!confirm('确定删除友情链接「' + (l ? l.name : '') + '」吗？')) return;
    var r = await cloud.database.from('friend_links').delete().eq('id', Number(id)).select();
    if (r.error || !r.data || !r.data.length) { toast('删除失败：' + errMessage(r.error, '没有权限'), 'err'); return; }
    await loadLinks();
    render();
    toast('友链已删除', 'ok');
  }

  async function moveLink(id, mode) {
    if (!canEdit()) { toast('只有管理员或学生会可以调整友链顺序', 'err'); return; }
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
      if (!state.session) {
        showModal(modalHead('需要登录') + '<div class="modal-body"><div class="empty"><div class="big">🔒</div><h3>预览和下载需要登录</h3>' +
          '<p>登录后即可在线预览、下载全部资料，答题记录也会跟着账号同步。</p></div></div>' +
          '<div class="modal-foot"><button class="btn" data-action="close-modal">稍后再说</button>' +
          '<button class="btn btn-primary" data-action="login">登录 / 注册</button></div>', true);
        return;
      }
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
            html += '<div class="quiz-wb-note">已收进错题本（累计错 ' + (Number(wb.wrong) || 1) + ' 次）· <a href="' + shareLink('wrong.html') + '">去错题本看看</a></div>';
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

  // ---------- 角色授权（仅 admin） ----------

  function roleOfUser(uid) {
    var row = (state.roles || []).filter(function (r) { return String(r.user_id) === String(uid); })[0];
    return row ? row.role : "";
  }

  async function promoteManager(userId) {
    if (!isAdmin()) { toast("只有管理员可以任免学生会成员", "err"); return; }
    if (!userId) { toast("缺少用户标识，请让对方先登录一次本站", "err"); return; }
    var cur = roleOfUser(userId);
    if (cur === "admin") { toast("该账号已是管理员", "err"); return; }
    var r = cur === "manager"
      ? await cloud.database.from("roles").update({ role: "manager", updated_at: new Date().toISOString() }).eq("user_id", String(userId))
      : await cloud.database.from("roles").insert({ user_id: String(userId), role: "manager" });
    if (r.error) { toast("设置失败：" + errMessage(r.error), "err"); return; }
    toast("已设为学生会成员", "ok");
    await loadAdminInsights();
    render();
  }

  async function demoteManager(userId, email) {
    if (!isAdmin()) { toast("只有管理员可以任免学生会成员", "err"); return; }
    if (String(userId) === currentUserId()) { toast("不能修改自己的角色，请先使用「转让管理员」", "err"); return; }
    if (!confirm("确定取消「" + (email || userId) + "」的学生会身份吗？取消后只能浏览、答题和提交反馈。")) return;
    var r = await cloud.database.from("roles").delete().eq("user_id", String(userId)).eq("role", "manager").select();
    if (r.error || !r.data || !r.data.length) { toast("取消失败：" + errMessage(r.error, "没有权限"), "err"); return; }
    toast("已取消学生会身份", "ok");
    await loadAdminInsights();
    render();
  }

  async function transferAdmin(userId, email) {
    if (!isAdmin()) { toast("只有管理员可以转让", "err"); return; }
    if (!userId || String(userId) === currentUserId()) { toast("请选择其他账号", "err"); return; }
    if (!confirm("确定把管理员身份转让给「" + (email || userId) + "」吗？\n\n转让后：对方成为唯一管理员，你自动降为学生会成员，将无法再管理用户与访问统计。")) return;
    if (!confirm("再次确认：此操作不可撤销（除非对方再转让给你）。继续？")) return;
    var r = await cloud.database.rpc("transfer_admin", { target_user_id: String(userId) });
    if (r.error) { toast("转让失败：" + errMessage(r.error), "err"); return; }
    if (r.data === false) { toast("转让失败：对方还不是可用的账号记录", "err"); return; }
    toast("已转让，你现在是学生会成员", "ok");
    await resolveRole();
    await loadAdminInsights();
    render();
  }

  async function addStaffByEmail(email) {
    var v = String(email || "").trim();
    if (!v) { toast("请填写邮箱", "err"); return; }
    var target = (state.adminUsers || []).filter(function (p) {
      return String(p.email || "").toLowerCase() === v.toLowerCase();
    })[0];
    if (!target) { toast("站内没有该邮箱的账号记录，请让对方先登录一次本站", "err"); return; }
    if (String(target.user_id) === currentUserId()) { toast("你自己已经是管理员了", "err"); return; }
    await promoteManager(target.user_id);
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
    if (action === 'home-search') { submitHomeSearch(); return; }
    if (action === 'go') { if (['myfiles', 'favs', 'profile', 'notices'].indexOf(el.dataset.view) >= 0 && !state.session) { toast('请先登录', 'err'); openLogin(); return; } pushNav(); state.view = el.dataset.view; state.keyword = ''; state.grade = '全部'; state.subject = '全部'; state.folderId = null; state.select = false; state.picked = {}; closeNav(); syncSearchInput(); render(); return; }
    if (action === 'nav-back') { navBack(); return; }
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
    if (action === 'af-toggle') {
      if (!state.afExpanded) state.afExpanded = {};
      state.afExpanded[el.dataset.id] = !state.afExpanded[el.dataset.id];
      render(); return;
    }
    if (action === 'clean-empty-folders') { await cleanEmptyFolders(); return; }
    if (action === 'login') { openLogin(); return; }
    if (action === 'signout') { await signOut(); return; }
    if (action === 'ai-settings') {
      if (!window.AIProvider) { toast('AI 组件未加载，请强制刷新页面（Ctrl+F5）', 'err'); return; }
      AIProvider.openSettings(function () { toast(AIProvider.isConfigured() ? 'AI 接口已保存' : '已更新 AI 设置', 'ok'); });
      return;
    }
    // 我的文件（私密）
    if (action === 'pf-upload') { openPrivateUploadForm(); return; }
    if (action === 'pf-batch-upload') { openBatchUpload('private'); return; }
    if (action === 'profile-settings') { openProfileForm(); return; }
    // 我的收藏夹
    if (action === 'fav-filter') { state.favFilter = el.dataset.filter || 'all'; render(); return; }
    if (action === 'fav-remove') { await removeFavorite(el.dataset.id); return; }
    if (action === 'fav-group-new') { openFavGroupForm(null); return; }
    if (action === 'fav-group-edit') { openFavGroupForm(el.dataset.id); return; }
    if (action === 'fav-group-del') { await deleteFavGroup(el.dataset.id); return; }
    if (action === 'quota-apply') { openQuotaForm(); return; }
    if (action === 'quota-review') { openReviewDecision('quota', el.dataset.id, el.dataset.status); return; }
    if (action === 'proposal-review') { openReviewDecision('proposal', el.dataset.id, el.dataset.status); return; }
    // 通知中心
    if (action === 'notify-filter') { state.notifyFilter = el.dataset.filter || 'all'; render(); return; }
    if (action === 'notice-read') {
      await notifyRpc('notification_mark_read', { p_id: Number(el.dataset.id), p_all: false });
      await loadMyNotifications(); await loadNotifySent(); render(); return;
    }
    if (action === 'notice-read-all') {
      await notifyRpc('notification_mark_read', { p_id: null, p_all: true });
      await loadMyNotifications(); await loadNotifySent(); render(); toast('已全部标为已读', 'ok'); return;
    }
    if (action === 'notice-open') {
      var n = (state.notifications || []).filter(function (x) { return String(x.id) === String(el.dataset.id); })[0];
      if (!n) return;
      if (!n.read_at) await notifyRpc('notification_mark_read', { p_id: Number(n.id), p_all: false });
      pushNav();
      state.view = noticeTarget(n) || 'myfiles';
      state.keyword = ''; state.folderId = null; state.select = false; state.picked = {};
      await loadMyNotifications();
      closeNav(); syncSearchInput(); render();
      return;
    }
    if (action === 'myfiles-filter') { state.myFileFilter = el.dataset.filter || 'all'; render(); return; }
    if (action === 'pf-preview' || action === 'review-preview') { await openPrivatePreview(el.dataset.id); return; }
    if (action === 'pf-download') { await downloadPrivateFile(el.dataset.id); return; }
    if (action === 'pf-rename') { openPrivateRename(el.dataset.id); return; }
    if (action === 'pf-delete') { await deletePrivateFile(el.dataset.id); return; }
    if (action === 'pf-contribute') { await contributePrivateFile(el.dataset.id); return; }
    if (action === 'pf-quiz') { openPrivateQuiz(el.dataset.id); return; }
    if (action === 'pf-open-public') { closeModal(); state.view = 'library'; state.keyword = ''; render(); return; }
    if (action === 'review-approve') { openReviewApprove(el.dataset.id); return; }
    if (action === 'review-reject') { openReviewReject(el.dataset.id); return; }
    // 角色任免
    if (action === 'promote-manager') { await promoteManager(el.dataset.id); return; }
    if (action === 'demote-manager') { await demoteManager(el.dataset.id, el.dataset.email); return; }
    if (action === 'transfer-admin') { await transferAdmin(el.dataset.id, el.dataset.email); return; }
    if (action === 'grade') { state.grade = el.dataset.name; state.subject = '全部'; state.folderId = null; render(); return; }
    if (action === 'subject') { state.subject = el.dataset.name; state.folderId = null; render(); return; }
    if (action === 'new-folder') { openFolderForm(null); return; }
    if (action === 'open-folder') { pushNav(); state.folderId = el.dataset.id; render(); return; }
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
      if (state.adminTab === 'visits' || state.adminTab === 'users') {
        await loadAdminInsights();
        await loadAvatarUrls();
      }
      if (state.adminTab === 'uploads' || state.adminTab === 'quota' || state.adminTab === 'proposals') {
        await loadStaffInsights();
        await loadAvatarUrls();
      }
      if (state.adminTab === 'notices') {
        await loadNotifyRecipients();
        await loadNotifySent();
      }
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
      if (!canEdit()) { toast('只有管理员或学生会可以删除反馈', 'err'); return; }
      if (!confirm('确定删除这条反馈吗？')) return;
      var dfd = await cloud.database.from('feedbacks').delete().eq('id', el.dataset.id).select();
      if (dfd.error || !dfd.data || !dfd.data.length) toast('删除失败：' + errMessage(dfd.error, '没有权限'), 'err');
      else { toast('反馈已删除', 'ok'); await loadFeedbacks(); render(); }
      return;
    }
    if (action === 'feedback-reply') {
      if (!canEdit()) { toast('只有管理员或学生会可以回复反馈', 'err'); return; }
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
      if (!canEdit()) { toast('资料由管理员或学生会统一维护，如需补充请提交「反馈建议」', 'err'); return; }
      openResourceForm(null);
      return;
    }
    if (action === 'batch-upload') {
      if (!state.session) { toast('请先登录', 'err'); openLogin(); return; }
      if (!canEdit()) { toast('资料由管理员或学生会统一维护，如需补充请提交「反馈建议」', 'err'); return; }
      openBatchUpload('public');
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
      if (!canEdit()) { toast('只有管理员或学生会可以发布公告', 'err'); return; }
      openAnnouncementForm(null); return;
    }
    if (action === 'edit-announcement') {
      if (!canEdit()) { toast('只有管理员或学生会可以编辑公告', 'err'); return; }
      openAnnouncementForm(el.dataset.id); return;
    }
    if (action === 'delete-announcement') {
      if (!canEdit()) { toast('只有管理员或学生会可以删除公告', 'err'); return; }
      if (!confirm('确定删除这条公告吗？')) return;
      var da = await cloud.database.from('announcements').delete().eq('id', el.dataset.id).select();
      if (da.error || !da.data || !da.data.length) toast('删除失败：' + errMessage(da.error, '没有权限'), 'err');
      else { toast('公告已删除', 'ok'); await loadAnnouncements(); render(); }
      return;
    }
    if (action === 'subject-up') { await moveSubject(el.dataset.id, 'up'); return; }
    if (action === 'subject-down') { await moveSubject(el.dataset.id, 'down'); return; }
    if (action === 'rename-subject') { await renameSubject(el.dataset.id, el.dataset.name, el.dataset.grade); return; }
    if (action === 'delete-subject') {
      if (!canEdit()) { toast('只有管理员或学生会可以维护科目', 'err'); return; }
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
    if (t.dataset.favMove !== undefined) { await moveFavorite(t.dataset.favMove, t.value); return; }
    if (t.dataset.fbStatus !== undefined) {
      if (!canEdit()) { toast('只有管理员或学生会可以处理反馈', 'err'); return; }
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
    else     if (form.dataset.form === 'private-upload') await submitPrivateUpload(form);
    else if (form.dataset.form === 'avatar-upload' || form.dataset.form === 'profile-save') await submitProfileForm(form);
    else if (form.dataset.form === 'fav-group-save') await submitFavGroupForm(form);
    else if (form.dataset.form === 'quota-request') await submitQuotaForm(form);
    else if (form.dataset.form === 'batch-upload') await submitBatchUpload(form);
    else if (form.dataset.form === 'private-rename') await submitPrivateRename(form);
    else if (form.dataset.form === 'review-approve') await submitReviewApprove(form);
    else if (form.dataset.form === 'review-reject') await submitReviewReject(form);
    else if (form.dataset.form === 'review-decision') await submitReviewDecision(form);
    else if (form.dataset.form === 'notify-send') await submitNotifySend(form);
    else if (form.dataset.form === 'resource') await submitResourceForm(form);
    else if (form.dataset.form === 'folder') await submitFolderForm(form);
    else if (form.dataset.form === 'move') await submitMoveForm(form);
    else if (form.dataset.form === 'batch-move') await submitBatchMove(form);
    else if (form.dataset.form === 'announcement') {
      if (!canEdit()) { toast('只有管理员或学生会可以发布公告', 'err'); return; }
      await submitAnnouncementForm(form);
    }
    else if (form.dataset.form === 'link') await submitLinkForm(form);
    else if (form.dataset.form === 'link-add') await submitLinkQuickAdd(form);
    else if (form.dataset.form === 'staff-add') {
      if (!isAdmin()) { toast('只有管理员可以任免学生会', 'err'); return; }
      var emInput = form.querySelector('[name="email"]');
      var em = emInput ? emInput.value : '';
      await addStaffByEmail(em);
      if (emInput) emInput.value = '';
    }
    else if (form.dataset.form === 'subject-add') {
      if (!canEdit()) { toast('只有管理员或学生会可以维护科目', 'err'); return; }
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
    var hs = document.getElementById('home-search');
    if (hs && hs.value !== state.keyword) hs.value = state.keyword;
    var clearBtn = document.getElementById('global-search-clear');
    if (clearBtn) clearBtn.style.display = state.keyword ? '' : 'none';
  }

  // 首页搜索门户：回车或点箭头后进入全站检索结果页（顶栏导航随之出现）
  function submitHomeSearch() {
    var el = document.getElementById('home-search');
    var v = el ? String(el.value || '').trim().slice(0, 120) : '';
    if (!v) { if (el) el.focus(); return; }
    state.keyword = v;
    state.select = false;
    state.picked = {};
    syncSearchInput();
    render();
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
    if (e.target && e.target.id === 'notify-scope') {
      state.notifyScope = e.target.value === 'some' ? 'some' : 'all';
      var field = document.getElementById('notify-recipients-field');
      if (field) field.style.display = state.notifyScope === 'some' ? '' : 'none';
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
    if (e.key === 'Enter' && e.target && e.target.id === 'home-search') {
      e.preventDefault();
      submitHomeSearch();
      return;
    }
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
      if (window.AppAuth) {
        // 统一认证入口：拿 session + 角色（roles 表）
        state.session = await window.AppAuth.init();
        state.role = window.AppAuth.role || '';
      } else {
        var r0 = await cloud.auth.getSession();
        state.session = r0.data || null;
      }
      // 子页面链接可能把 ?sharecode= 拼在 hash 后面（./#papers?sharecode=...），统一去掉
      var hash = (location.hash || '').replace(/^#/, '').split('?')[0];
      if (['papers', 'notes', 'library', 'help', 'guide', 'disclaimer', 'manual', 'admin', 'myfiles',
           'favs', 'profile', 'notices'].indexOf(hash) >= 0) state.view = hash;
      if (hash === 'links') { state.view = 'home'; state.linksOpen = true; }
      // 子页面顶栏的搜索框把关键词带在 ?q= 上，回主站后直接出检索结果
      try {
        var q = new URLSearchParams(location.search).get('q');
        if (q) state.keyword = String(q).slice(0, 120);
      } catch (e) {}
      await reloadAll();
      syncSearchInput();
      trackPresence();
      if (state.session && window.WrongBook && WrongBook.syncDown) {
        try { WrongBook.mergeGuest(WrongBook.uidOf(state.session)); WrongBook.syncDown(WrongBook.uidOf(state.session)); } catch (e) {}
      }
    } catch (e) {
      appRoot.innerHTML = '<div class="empty"><div class="big">!</div><h3>初始化失败</h3><p>' + esc(e.message || '请刷新页面重试') + '</p></div>';
    }
  })();
})();
