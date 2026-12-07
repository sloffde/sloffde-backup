// 验证匿名状态下：能否读取资料列表、能否下载文件（答题和下载要对访客开放）
var store = {};
var mem = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
global.window = global;
global.self = global;
global.localStorage = mem;
global.sessionStorage = mem;
global.navigator = { userAgent: 'Mozilla/5.0' };
global.location = {
  origin: 'https://study-resources-96400.app.workbuddy.host',
  href: 'https://study-resources-96400.app.workbuddy.host/?sharecode=IRVZDGUFPK',
  search: '?sharecode=IRVZDGUFPK'
};
global.document = { cookie: '' };
global.btoa = function (s) { return Buffer.from(s, 'binary').toString('base64'); };
global.atob = function (s) { return Buffer.from(s, 'base64').toString('binary'); };

require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, 'wb-sdk.js'), 'utf8'));
require('../../config.js');
var cloud = global.WorkBuddyCloud.createWorkBuddyCloud({
  endpoint: global.APP_PUBLIC_CONFIG.endpoint,
  oauthRelayBaseUrl: global.APP_PUBLIC_CONFIG.oauthRelayBaseUrl,
  publishableKey: global.APP_PUBLIC_CONFIG.publishableKey
});

(async function () {
  var s = await cloud.auth.getSession();
  console.log('身份:', s.data ? '已登录' : '匿名');
  var r = await cloud.database.from('resources').select('id,title,file_name,file_path').limit(1);
  if (r.error || !r.data || !r.data.length) {
    console.log('读取资料列表失败:', JSON.stringify(r.error));
    process.exitCode = 1;
    return;
  }
  console.log('资料列表读取: OK');
  var item = r.data[0];
  console.log('文件路径前缀:', String(item.file_path).slice(0, 60));
  var d = await cloud.storage.download(item.file_path);
  if (d.error || !d.data) {
    console.log('匿名下载失败:', JSON.stringify(d.error));
    var api = cloud.storage.from();
    try {
      var su = await api.createSignedUrl(item.file_path, 3600);
      console.log('匿名签名链接:', su && su.signedUrl ? '生成成功' : JSON.stringify(su).slice(0, 160));
      if (su && su.signedUrl) {
        var sr = await fetch(su.signedUrl, { method: 'GET' });
        console.log('签名链接访问状态:', sr.status);
      }
    } catch (se) { console.log('匿名签名失败:', se && se.message ? se.message : JSON.stringify(se)); }
    var pu = api.getPublicUrl ? api.getPublicUrl(item.file_path, { download: item.file_name }) : null;
    var url = typeof pu === 'string' ? pu : ((pu && (pu.publicUrl || pu.data)) || '');
    console.log('公开链接可用:', !!url);
    if (url) {
      try {
        var resp = await fetch(url, { method: 'GET' });
        console.log('公开链接访问状态:', resp.status, resp.headers.get('content-type'));
      } catch (fe) { console.log('公开链接访问异常:', fe.message); }
    }
    process.exitCode = 1;
    return;
  }
  console.log('匿名下载: OK, size=' + (d.data.size || d.data.length || 'unknown'));
})().catch(function (e) {
  console.error('测试异常:', e && e.error ? JSON.stringify(e.error) : (e && e.message) || e);
  process.exitCode = 1;
});
