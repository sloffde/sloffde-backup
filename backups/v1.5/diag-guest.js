// 诊断：真实 SDK 未登录时 getSession() 返回什么，uid 是否稳定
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
  href: 'https://study-resources-96400.app.workbuddy.host/quiz.html?id=1',
  search: '?id=1'
};
global.document = { cookie: '' };
global.btoa = function (s) { return Buffer.from(s, 'binary').toString('base64'); };
global.atob = function (s) { return Buffer.from(s, 'base64').toString('binary'); };

require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, 'wb-sdk.js'), 'utf8'));
require('../../config.js');
require('../../wrong-store.js');

var cfg = global.APP_PUBLIC_CONFIG;
var cloud = global.WorkBuddyCloud.createWorkBuddyCloud({
  endpoint: cfg.endpoint, oauthRelayBaseUrl: cfg.oauthRelayBaseUrl, publishableKey: cfg.publishableKey
});

(async function () {
  console.log('=== 真实 SDK 未登录 getSession() ===');
  var s1 = await cloud.auth.getSession();
  console.log('session 1:', JSON.stringify(s1, (k, v) => k === 'accessToken' || k === 'refreshToken' ? '<hidden>' : v).slice(0, 500));
  var s2 = await cloud.auth.getSession();
  console.log('session 2:', JSON.stringify(s2, (k, v) => k === 'accessToken' || k === 'refreshToken' ? '<hidden>' : v).slice(0, 500));
  console.log('uidOf(s1):', global.WrongBook.uidOf(s1 && s1.data));
  console.log('uidOf(s2):', global.WrongBook.uidOf(s2 && s2.data));
  console.log('uidOf(null):', global.WrongBook.uidOf(null));
  console.log('s1.data.user.id:', s1 && s1.data && s1.data.user && s1.data.user.id);
})();
