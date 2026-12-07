// v1.5：线上真实越权攻击测试 —— 用公开 key + 匿名身份调用真实云端 API
// 验证：anonymous 不能上传资料 / 不能篡改题库 / 不能直接读反馈；可以提交反馈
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
  search: '?sharecode=IRVZDGUFPK'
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

var pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (detail ? ' → ' + detail : '')); }
}
function brief(e) { return e ? ('code=' + (e.code || '') + ' ' + String(e.message || '').slice(0, 70)) : ''; }

(async function () {
  console.log('【线上攻击：匿名身份（无登录态）】');
  var sess = await cloud.auth.getSession();
  check('当前确为匿名（未登录）', !sess.data, sess.data ? '意外有登录态' : 'ok');

  // 1. 匿名上传资料 → 应被 RLS 拒绝
  var up = await cloud.database.from('resources').insert({
    title: 'ATTACK-匿名上传测试', doc_type: '历年题', file_name: 'x.pdf',
    file_path: 'attack/x.pdf', file_size: 100, owner_name: 'attacker'
  });
  check('匿名上传资料被拒（RLS resources_insert_admin）', !!up.error, up.error ? brief(up.error) : '成功写入＝漏洞');

  // 2. 匿名篡改他人题库 → 应被拒
  var upd = await cloud.database.from('quiz_banks').update({ questions: [] }).eq('id', 11);
  var updBlocked = !!upd.error || !upd.data || upd.data.length === 0;
  check('匿名篡改题库被拒（RLS quiz_banks_update_owner）', updBlocked, upd.error ? brief(upd.error) : (upd.data && upd.data.length ? '成功更新＝漏洞' : '无行返回'));

  // 3. 匿名读取反馈 → 应读不到
  var rd = await cloud.database.from('feedbacks').select('*');
  var rdBlocked = !!rd.error || !rd.data || rd.data.length === 0;
  check('匿名读取反馈被拒（RLS feedbacks_read_admin）', rdBlocked, rd.error ? brief(rd.error) : (rd.data && rd.data.length ? '读到 ' + rd.data.length + ' 条＝漏洞' : '空'));

  // 4. 匿名提交反馈 → 应成功（insert_any）。生产代码用 insert() 不带 .select()
  var fb = await cloud.database.from('feedbacks').insert({
    category: '问题反馈', title: '线上攻击测试-可稍后清理', content: '验证匿名可提交', user_name: '安全测试'
  });
  check('匿名提交反馈成功（feedbacks_insert_any，无 .select()）', !fb.error, fb.error ? brief(fb.error) : 'ok');

  // 5. 反证：带 .select() 会被读取策略拒绝（这就是修复前线上失败的原因）
  var fbSel = await cloud.database.from('feedbacks').insert({
    category: '问题反馈', title: '线上攻击测试-RETURNING', content: '验证 select 被拒', user_name: '安全测试'
  }).select();
  check('带 .select() 的插入被读取策略拒绝（已修复避免）', !!fbSel.error, fbSel.error ? brief(fbSel.error) : '未拒绝＝需复查');

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
