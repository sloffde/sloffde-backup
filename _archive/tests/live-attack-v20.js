/*
 * v2.0 线上真实越权测试：用公开 publishableKey（未登录身份）直接调云端 API。
 * 期望：所有写操作被拒，读受限表为空；反馈可提交、访问计数可写。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SDK = path.resolve(__dirname, '../history-backups/v1.5/wb-sdk.js');
const sandbox = { console, setTimeout, clearTimeout, fetch, URL, TextEncoder, TextDecoder, crypto: globalThis.crypto, Blob: globalThis.Blob, FormData: globalThis.FormData, Headers: globalThis.Headers, Request: globalThis.Request, Response: globalThis.Response, AbortController: globalThis.AbortController, localStorage: undefined };
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(SDK, 'utf8'), sandbox);

const cfg = { endpoint: 'https://study-resources-96400.app.workbuddy.host', oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth', publishableKey: 'wbpk_dNZqkNCAbXdS7Matxmc6KX_sHNk5Q0YeCflZkCdAC91B6oOq52qs5a2' };
const cloud = sandbox.WorkBuddyCloud.createWorkBuddyCloud(cfg);

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (extra ? ' — ' + extra : '')); }
}
function brief(e) { return e ? String(e.message || e.code || JSON.stringify(e)).slice(0, 90) : ''; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async function main() {
  console.log('\n[1] 身份确认');
  const me = await cloud.auth.getSession();
  check('未登录（无 session）', !me || !me.data, me && me.data ? 'got session' : '');

  console.log('\n[2] roles 表：匿名不可读不可写');
  const rSel = await cloud.database.from('roles').select('*');
  check('匿名读 roles 被拒/为空', !!rSel.error || !rSel.data || rSel.data.length === 0, brief(rSel.error) + ' rows=' + ((rSel.data || []).length));

  const rIns = await cloud.database.from('roles').insert({ user_id: 'hacker', role: 'admin' });
  check('匿名写 roles=admin 被拒', !!rIns.error, brief(rIns.error));

  console.log('\n[3] wrongbook_items：匿名不可写');
  const wIns = await cloud.database.from('wrongbook_items').insert({ user_id: 'hacker', fp: 'x', stem: 'attack' });
  check('匿名写别人错题被拒', !!wIns.error, brief(wIns.error));
  const wSel = await cloud.database.from('wrongbook_items').select('*');
  check('匿名读错题被拒/为空', !!wSel.error || !wSel.data || wSel.data.length === 0, (wSel.data || []).length + ' rows');

  console.log('\n[4] private_files：匿名不可写/不可读');
  const pIns = await cloud.database.from('private_files').insert({ title: 'attack', file_path: 'shared/x/private/a.pdf' });
  check('匿名建私密文件被拒', !!pIns.error, brief(pIns.error));
  const pSel = await cloud.database.from('private_files').select('*');
  check('匿名读私密文件为空', !!pSel.error || !pSel.data || pSel.data.length === 0, (pSel.data || []).length + ' rows');

  console.log('\n[5] 公开内容：匿名不可写');
  const resIns = await cloud.database.from('resources').insert({ title: 'attack', file_path: 'x', file_name: 'x.md' });
  check('匿名上传资料被拒', !!resIns.error, brief(resIns.error));
  const qbIns = await cloud.database.from('quiz_banks').insert({ resource_id: 1, title: 'x', questions: [], owner_id: 'hacker' });
  check('匿名建题库被拒', !!qbIns.error, brief(qbIns.error));
  const fIns = await cloud.database.from('folders').insert({ name: 'attack' });
  check('匿名建文件夹被拒', !!fIns.error, brief(fIns.error));
  const subIns = await cloud.database.from('subjects').insert({ grade: '大一', name: 'attack' });
  check('匿名建科目被拒', !!subIns.error, brief(subIns.error));

  console.log('\n[6] 公开内容：匿名可读');
  const resSel = await cloud.database.from('resources').select('id,title').limit(3);
  check('匿名可读公开资料', !resSel.error && Array.isArray(resSel.data), brief(resSel.error));

  console.log('\n[7] 反馈仍可匿名提交（插入后清理）');
  const tag = 'v20-attack-' + Date.now();
  const fb = await cloud.database.from('feedbacks').insert({ category: '问题反馈', title: tag, content: 'RLS 测试', user_name: '安全测试' });
  check('匿名提交反馈成功', !fb.error, brief(fb.error));
  console.log('  ℹ 待清理标题：' + tag);

  console.log('\n[8] 访问计数按日去重');
  const visitor = 'v20test-' + Math.random().toString(36).slice(2, 10);
  const v1 = await cloud.database.rpc('track_visit', { p_visitor: visitor, p_path: 'test', p_referrer: '', p_user_agent: 'node' });
  const v2 = await cloud.database.rpc('track_visit', { p_visitor: visitor, p_path: 'test2', p_referrer: '', p_user_agent: 'node' });
  check('track_visit 可调用', !v1.error && !v2.error, brief(v1.error || v2.error));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
