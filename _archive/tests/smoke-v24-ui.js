/* v2.4 UI 冒烟：真实 DOM 里渲染三项改动涉及的视图，确认不是只在源码里存在 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.resolve(__dirname, '../../study-resources');
const APP = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const AUTH = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, ok, x) => ok ? (pass++, console.log('✓ ' + n)) : (fail++, console.log('✗ ' + n + (x ? ' — ' + x : '')));

function makeDom() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="modal-root"></div><div id="toast-root"></div><div id="app"></div>
    <header><div class="user-area" id="user-area"></div></header>
  </body></html>`, { url: 'https://example.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.APP_PUBLIC_CONFIG = { endpoint: 'https://x.test', publishableKey: 'pk_test', oauthRelayBaseUrl: 'https://x.test', cloudbaseEnv: 'test-env', cloudbaseRegion: 'ap-shanghai', cloudbasePublishableKey: 'cb_pk_test', cloudbaseBucket: 'sloffde', shareCode: 'X', privateFileQuota: 20, initialAdminEmail: 'a@b.com' };
  const fakeCloud = {
    auth: { getSession: async () => ({ data: null }), sendOtp: async () => ({ error: null, data: {} }), signOut: async () => {}, verifyOtp: async () => ({ data: null }) },
    database: {
      from: () => ({ select: () => ({ eq: () => ({ /* chain */ }), order: () => Promise.resolve({ data: [], error: null }) }), update: () => ({ eq: () => ({ select: async () => ({ data: [{}] }) }) }), insert: async () => ({ data: [{}] }) }),
      rpc: async () => ({ data: null })
    },
    storage: { sharedPath: (u, p) => p, upload: async () => ({ error: null }), remove: async () => {} }
  };
  w.WorkBuddyCloud = { createWorkBuddyCloud: () => fakeCloud };
  w.eval(AUTH); w.eval(APP);
  return w;
}

(async () => {
  // 用 jsdom 直接调内部函数不可行（IIFE 封闭），改为检查 window 上是否有暴露 + DOM 事件联通
  const w = makeDom();
  check('auth.js 挂载 AppAuth', typeof w.AppAuth === 'object');
  check('emailOf 可用', typeof w.AppAuth.emailOf === 'function');
  const tok = 'a.' + Buffer.from(JSON.stringify({ email: 'u@campus.edu.cn' })).toString('base64').replace(/=+$/, '') + '.s';
  w.atob = (s) => Buffer.from(s, 'base64').toString('binary');
  check('emailOf 解析真实 JWT', w.AppAuth.emailOf({ accessToken: tok }) === 'u@campus.edu.cn');

  // 触发登录按钮（AppAuth.openLogin 会渲染弹窗）
  w.AppAuth.openLogin();
  const modalHtml = w.document.getElementById('modal-root').innerHTML;
  check('登录弹窗可渲染', /modal-backdrop/.test(modalHtml));
  check('登录弹窗含输入框', /pw-email/.test(modalHtml) && /pw-pass/.test(modalHtml));
  check('登录弹窗为 CloudBase 密码登录', /账号登录/.test(modalHtml) && /初始密码/.test(modalHtml) && !/注册账号/.test(modalHtml));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
