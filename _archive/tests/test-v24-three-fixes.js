/*
 * v2.4 三项改动静态 + 行为回归：
 * 1) 科目顺序管理员可调   2) 批量/文件夹上传   3) 管理员可见账号邮箱(JWT 兜底)
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '../../study-resources');
const APP = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const AUTH = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, extra) {
  ok ? (pass++, console.log('✓ ' + name)) : (fail++, console.log('✗ ' + name + (extra ? ' — ' + extra : '')));
}

// ---------- [1] 科目排序 ----------
console.log('\n=== [1] 科目排序 ===');
check('科目表有上移按钮', /data-action="subject-up"/.test(APP));
check('科目表有下移按钮', /data-action="subject-down"/.test(APP));
check('moveSubject 函数存在', /async function moveSubject\(id, dir\)/.test(APP));
check('同年级内筛选兄弟科目', /grade === grade/.test(APP) || /String\(s\.grade \|\| ''\) === grade/.test(APP));
check('click 代理接通 subject-up', /action === 'subject-up'/.test(APP));
check('click 代理接通 subject-down', /action === 'subject-down'/.test(APP));
check('排序写回 sort_order', /from\('subjects'\)\.update\(\{ sort_order: want \}\)/.test(APP));

// ---------- [2] 批量上传 ----------
console.log('\n=== [2] 批量/文件夹上传 ===');
check('批量上传弹窗函数存在', /function openBatchUpload\(mode\)/.test(APP));
check('支持多文件选择', /name="files_multi" multiple/.test(APP));
check('支持整个文件夹选择', /webkitdirectory directory multiple/.test(APP));
check('提交函数存在', /async function submitBatchUpload\(form\)/.test(APP));
check('文件按 name+size+lastModified 去重', /lastModified/.test(APP) && /seen\[k\]/.test(APP));
check('过滤不支持的格式', /SUPPORTED_BATCH_EXT/.test(APP));
check('单文件大小上限校验', /f\.size > MAX_UPLOAD_BYTES/.test(APP));
check('私密名额上限校验', /state\.privateFiles.*length \+ files\.length > (?:PRIVATE_QUOTA|currentQuota\(\))/.test(APP));
check('逐个上传带进度', /正在上传/.test(APP) && /batch-bar/.test(APP));
check('管理后台有批量上传入口', /data-action="batch-upload"/.test(APP));
check('我的文件有批量上传入口', /data-action="pf-batch-upload"/.test(APP));
check('form 提交路由接通', /dataset\.form === 'batch-upload'/.test(APP));
check('进度条 CSS 存在', fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').includes('.progress-bar'));

// ---------- [3] 邮箱 JWT 兜底 ----------
console.log('\n=== [3] 邮箱 JWT 兜底 ===');
check('auth.js 有 emailOf 函数', /function emailOf\(session\)/.test(AUTH));
check('emailOf 已导出', /emailOf: emailOf/.test(AUTH));
check('trackPresence 使用 emailOf', /AppAuth\.emailOf\(state\.session\)/.test(APP));
check('profiles 写入用 email 变量', /var email = .*AppAuth\.emailOf/.test(APP) && /email: email \|\| null/.test(APP));

// 行为测试：用构造 JWT 验证 emailOf 解析
function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/', runScripts: 'outside-only' });
const w = dom.window;
w.APP_PUBLIC_CONFIG = { endpoint: 'https://x.test', publishableKey: 'pk_test', oauthRelayBaseUrl: 'https://x.test' };
w.WorkBuddyCloud = { createWorkBuddyCloud: () => null };
w.atob = (s) => Buffer.from(s, 'base64').toString('binary');
w.eval(AUTH);
const emailOf = w.AppAuth.emailOf;
check('user.email 直取', emailOf({ user: { email: 'a@b.com' } }) === 'a@b.com');
const fakeJwt = b64url({ alg: 'HS256' }) + '.' + b64url({ email: 'student@zju.edu.cn', sub: '123' }) + '.sig';
check('从 JWT claim 解析邮箱', emailOf({ accessToken: fakeJwt, user: {} }) === 'student@zju.edu.cn', emailOf({ accessToken: fakeJwt, user: {} }));
check('user.email 优先于 JWT', emailOf({ accessToken: fakeJwt, user: { email: 'direct@x.com' } }) === 'direct@x.com');
check('无邮箱返回空串', emailOf({ user: {} }) === '');
check('非法邮箱不采纳', emailOf({ user: { email: 'not-an-email' } }) === '');

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
