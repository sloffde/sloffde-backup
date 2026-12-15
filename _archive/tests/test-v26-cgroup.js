/* C 组前端接入静态回归：头像 / 上传日志 / 配额 / 收藏 / 提案 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const r = (p) => fs.readFileSync(path.join(root, 'study-resources', p), 'utf8');
const APP = r('app.js'), QUIZ = r('quiz.js'), FAV = r('favorites.js');
const HTML = ['index.html','quiz.html','wrong.html','favorites.html'].map(r).join('\n');
const CSS = r('styles.css'), SYNC = r('tools/sync-assets.js');
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (detail ? '  ' + detail : '')); }
}

console.log('\n=== [1] 头像 ===');
check('头像上传到 shared/avatar', /cloud\.storage\.sharedPath\(uid, 'avatar\/'/.test(APP));
check('avatar_url 写 profiles', /patch\.avatar_url = path/.test(APP));
check('显示时换签名 URL', /createSignedUrls\(paths, 600\)/.test(APP));
check('后台用户列表显示头像', /avatarHtml\(u\.user_id, u\.avatar_url/.test(APP));
check('访问监控显示头像', /avatarHtml\(m \? m\.user_id/.test(APP));
check('头像 CSS', /\.pf-avatar\b/.test(CSS));

console.log('\n=== [2] 上传日志 ===');
check('logUpload 写 upload_logs', /from\('upload_logs'\)\.insert/.test(APP));
check('记录 user_role 与 is_public', /user_role: state\.role/.test(APP) && /is_public: !!isPublic/.test(APP));
check('私密上传写日志', /logUpload\(file, false/.test(APP));
check('公开单文件上传写日志', /logUpload\(file, true/.test(APP));
check('批量公开写日志', /logUpload\(f, true/.test(APP));
check('批量私密写日志', /logUpload\(f, false/.test(APP));
check('后台上传记录标签', /\['uploads', '上传记录'\]/.test(APP) && /renderAdminUploads/.test(APP));

console.log('\n=== [3] 配额 ===');
check('上限读 profiles.private_quota', /Number\(p\.private_quota/.test(APP) && /function currentQuota/.test(APP));
check('上传校验用动态上限', /length >= currentQuota\(\)/.test(APP));
check('提交配额申请', /from\('quota_requests'\)\.insert/.test(APP));
check('后台配额审核标签', /\['quota', '配额审核'\]/.test(APP) && /renderAdminQuota/.test(APP));
check('审核写 reviewed_by/at', /reviewed_by: currentUserId\(\)/.test(APP) && /reviewed_at: new Date\(\)\.toISOString\(\)/.test(APP));

console.log('\n=== [4] 收藏夹 ===');
check('题目指纹', /function questionFp/.test(QUIZ) && /WrongBook\.fpOf/.test(QUIZ));
check('收藏写 favorites', /from\('favorites'\)\.insert/.test(QUIZ));
check('防重 by question_fp', /question_fp: pick\.fp/.test(QUIZ));
check('题目快照 question_json', /question_json: pick\.q/.test(QUIZ));
check('每题收藏按钮', /data-qaction="fav-q"/.test(QUIZ));
check('取消收藏', /from\('favorites'\)\.delete\(\)/.test(QUIZ));
check('收藏夹页面存在', fs.existsSync(path.join(root, 'study-resources', 'favorites.html')));
check('收藏夹脚本读两张表', /from\('favorite_groups'\)/.test(FAV) && /from\('favorites'\)/.test(FAV));
check('一层分组无 parent_id', /var gid = sel && sel\.value \? Number\(sel\.value\) : null/.test(QUIZ) && /group_id: gid/.test(QUIZ) && !/parent_id/.test(FAV) && !/parent_id/.test(QUIZ));
check('三页有收藏夹入口', (HTML.match(/favorites\.html/g) || []).length >= 4);
check('sync-assets 覆盖收藏页', /favorites\.html/.test(SYNC));

console.log('\n=== [5] 识别提案 ===');
check('提案入口', /data-qaction="share-proposal"/.test(QUIZ));
check('写 quiz_proposals', /from\('quiz_proposals'\)\.insert/.test(QUIZ));
check('提案只在我们题库未共享时出现', /!state\.cloudReady && resourceId/.test(QUIZ));
check('后台识别提案标签', /\['proposals', '识别提案'\]/.test(APP) && /renderAdminProposals/.test(APP));
check('审核通过触发覆盖（数据库触发器）', /data-action="proposal-review"/.test(APP));

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
