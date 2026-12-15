/* v2.8 通知中心 + 个人中心扩展字段静态回归 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../study-resources');
const r = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const APP = r('app.js'), AUTH = r('auth.js'), CSS = r('styles.css');
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (detail ? '  ' + detail : '')); }
}

console.log('\n=== [1] 通知读取与已读 ===');
check('我的通知读 notifications 本人', /from\('notifications'\)\.select\('\*'\)\s*\.eq\('user_id', String\(state\.session\.user\.id\)\)/.test(APP));
check('标记单条已读走 RPC', /notifyRpc\('notification_mark_read', \{ p_id:/.test(APP));
check('全部标记已读写 RPC p_all=true', /notifyRpc\('notification_mark_read', \{ p_id: null, p_all: true \}\)/.test(APP));
check('通知页渲染与筛选', /function renderNotices\(\)/.test(APP) && /data-action="notify-filter"/.test(APP));
check('去看看按 ref_type 跳转', /function noticeTarget\(n\)/.test(APP) && /data-action="notice-open"/.test(APP));
check('顶栏通知入口带未读角标', /data-view="notices"/.test(APP) && /unreadNoticeCount\(\)/.test(APP));
check('通知类型样式齐全', ['.nt-card', '.nt-kind', '.nt-review', '.nt-quota', '.nt-proposal', '.nt-dot'].every((c) => CSS.includes(c)));
check('列表排序按 created_at 倒序', /from\('notifications'\)\.select\('\*'\)[\s\S]{0,120}order\('created_at', \{ ascending: false \}\)/.test(APP));
check('子页面通知 RPC 未读角标', /rpc\('notification_unread_count'\)/.test(AUTH) && /data-auth-action="signout"/.test(AUTH));
check('子页面登录后刷新未读数', /await loadProfileName\(\);\s*await loadUnreadNotices\(\);/.test(AUTH));
check('退出清零未读数', /state\.unreadNotices = 0;/.test(AUTH));
check('子页导航含通知与个人中心', /#notices/.test(AUTH) && /#profile/.test(AUTH));

console.log('\n=== [2] 后台发送通知 ===');
check('后台通知管理标签', /\['notices', '通知管理'\]/.test(APP) && /renderAdminNotices/.test(APP));
check('发送走 notify_send RPC', /notifyRpc\('notify_send', \{/.test(APP) && /p_title: title/.test(APP));
check('私发传 p_user_ids 数组', /p_user_ids: ids/.test(APP));
check('私发收件人走 notify_recipients', /rpc\('notify_recipients'\)/.test(APP));
check('发送历史读 notifications', /from\('notifications'\)\.select\('\*'\)[\s\S]{0,160}limit\(200\)/.test(APP));
check('发送成功 toast 并刷新', /已私发给|已普发给/.test(APP));
check('客户端无直接写 notifications', !/from\('notifications'\)\.(insert|update|delete)\(/.test(APP));

console.log('\n=== [3] 审核理由自动通知 ===');
check('sendReviewNotice 调用 notify_send', /async function sendReviewNotice/.test(APP) && /notifyRpc\('notify_send', \{[\s\S]{0,220}p_kind: kind/.test(APP));
check('审核通过发通知', /sendReviewNotice\(f\.owner_id, '贡献审核已通过/.test(APP));
check('驳回原因发通知', /sendReviewNotice\(f && f\.owner_id, '贡献审核未通过/.test(APP));
check('配额/提案审核结果发通知', /sendReviewNotice\(uid, what \+/.test(APP));

console.log('\n=== [4] 个人中心扩展字段 ===');
check('生日输入 date', /name="birthday"/.test(APP) && /type="date"/.test(APP));
check('年级候选 select', /PROFILE_GRADES/.test(APP) && /name="grade"/.test(APP));
check('专业 datalist 自由输入', /MAJOR_HINTS/.test(APP) && /name="major"/.test(APP) && /<datalist id="major-hints">/.test(APP));
check('读取生日/年级/专业', /state\.myBirthday = /.test(APP) && /state\.myGrade = /.test(APP) && /state\.myMajor = /.test(APP));
check('保存写 birthday/grade/major', /patch\.birthday = /.test(APP) && /patch\.grade = /.test(APP) && /patch\.major = /.test(APP));

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
