// 匿名（未登录）身份的权限边界测试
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
  href: 'https://study-resources-96400.app.workbuddy.host/index.html',
  search: ''
};
global.document = { cookie: '' };
global.btoa = function (s) { return Buffer.from(s, 'binary').toString('base64'); };
global.atob = function (s) { return Buffer.from(s, 'base64').toString('binary'); };

require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, 'wb-sdk.js'), 'utf8'));
require('../../config.js');

var cfg = global.APP_PUBLIC_CONFIG;
var cloud = global.WorkBuddyCloud.createWorkBuddyCloud({
  endpoint: cfg.endpoint,
  oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
  publishableKey: cfg.publishableKey
});

function brief(e) { return e ? ('code=' + (e.code || '') + ' ' + String(e.message || '').slice(0, 60)) : ''; }

(async function () {
  var pass = 0, total = 0;
  function check(name, ok, detail) {
    total++;
    if (ok) pass++;
    console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? '  -> ' + detail : ''));
  }

  // 1. 匿名可以上报访问记录
  var ins = await cloud.database.from('site_visits').insert({
    visitor_id: 'test-anon-1', path: '#test-rls', user_agent: 'node-test'
  });
  check('匿名写入访问记录', !ins.error, ins.error ? brief(ins.error) : 'ok');

  // 2. 匿名不能读取访问明细
  var rd = await cloud.database.from('site_visits').select('*');
  var rdBlocked = !!rd.error || !rd.data || rd.data.length === 0;
  check('匿名不能读取访问明细', rdBlocked, rd.error ? brief(rd.error) : 'rows=' + ((rd.data || []).length));

  // 3. 匿名调用统计函数（RLS 生效，应只看到 0）
  var st = await cloud.database.rpc('visit_stats');
  var stats = Array.isArray(st.data) ? st.data[0] : st.data;
  check('匿名调用统计函数不泄露数据', !st.error && stats && Number(stats.pvTotal) === 0, st.error ? brief(st.error) : JSON.stringify(stats));

  // 4. 匿名不能自我提拔成管理员
  var ad = await cloud.database.from('admins').insert({ email: 'test-hacker@example.com' });
  check('匿名不能自我提权为管理员', !!ad.error, ad.error ? brief(ad.error) : 'ALLOWED!');

  // 5. 匿名不能上传资料
  var ri = await cloud.database.from('resources').insert({ title: 'x', file_name: 'x.txt', file_path: 'x' });
  check('匿名不能上传资料', !!ri.error, ri.error ? brief(ri.error) : 'ALLOWED!');

  // 6. 匿名不能删除资料
  var del = await cloud.database.from('resources').delete().eq('id', 1).select();
  check('匿名不能删除资料', !!del.error || !del.data || del.data.length === 0, del.error ? brief(del.error) : 'rows=' + ((del.data || []).length));

  // 7. 匿名不能读用户资料表
  var pf = await cloud.database.from('profiles').select('*');
  check('匿名不能读取用户列表', !!pf.error || !pf.data || pf.data.length === 0, pf.error ? brief(pf.error) : 'rows=' + ((pf.data || []).length));

  console.log('\n通过 ' + pass + '/' + total);
  process.exitCode = pass === total ? 0 : 1;
})();
