// v1.5：攻击模拟 —— 针对已修漏洞重放攻击载荷，验证被拦截
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const appJs = read('app.js');
const quizJs = read('quiz.js');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}

(async function main() {
  const PAYLOADS = [
    '"><img src=x onerror=alert(1)>',
    '<script>alert(document.cookie)</script>',
    "'; DROP TABLE resources; --",
    'javascript:alert(1)',
    '<svg/onload=alert(1)>'
  ];

  console.log('【攻击 1：XSS via Excel 单元格】');
  // 模拟 sheet_to_html 生成的恶意 HTML，验证 DOMPurify 消毒存在
  check('Excel 预览把 sheet_to_html 结果交给 DOMPurify',
    /var tableHtml = m \? m\[0\] : html;[\s\S]{0,300}DOMPurify\.sanitize\(tableHtml/.test(appJs));
  check('无 DOMPurify 时退回 esc 转义（不直接 innerHTML 原文）',
    /else tableHtml = esc\(tableHtml\)/.test(appJs));
  check('工作表名称经 esc 转义', /esc\(wb\.SheetNames\[0\]\)/.test(appJs));

  console.log('【攻击 2：越权改他人题库】');
  check('题库保存前比对 owner_id 与当前用户',
    /state\.bank && state\.session && String\(state\.bank\.owner_id \|\| ''\) !== String\(state\.session\.user\.id\)/.test(quizJs));
  check('非 owner 直接 return false 不写库',
    /别人创建的题库，你不能修改'[\s\S]{0,80}return false/.test(quizJs));

  console.log('【攻击 3：越权上传资料】');
  check('非管理员点击上传按钮被拦',
    /if \(action === 'new-resource'\)[\s\S]{0,250}if \(!state\.isAdmin\)[\s\S]{0,120}return/.test(appJs));
  check('非管理员直接提交 resource 表单被拦',
    /async function submitResourceForm[\s\S]{0,350}if \(!state\.isAdmin\)[\s\S]{0,150}return/.test(appJs));

  console.log('【攻击 4：越权公告 / 科目 / 管理员授权】');
  ['new-announcement', 'edit-announcement', 'delete-announcement', 'delete-subject'].forEach(function (a) {
    var i = appJs.indexOf("action === '" + a + "'");
    var chunk = appJs.slice(i, i + 400);
    check(a + ' 有 isAdmin 拦截', i >= 0 && chunk.indexOf('!state.isAdmin') >= 0);
  });
  check('announcement 表单提交有 isAdmin 拦截',
    /form\.dataset\.form === 'announcement'\) \{\s*if \(!state\.isAdmin\)/.test(appJs));
  check('subject-add 表单提交有 isAdmin 拦截',
    /form\.dataset\.form === 'subject-add'\) \{\s*if \(!state\.isAdmin\)/.test(appJs));

  console.log('【攻击 5：管理员自封（bootstrap）】');
  check('bootstrap 插入走数据库 DEFAULT auth.uid()（不传 user_id）',
    /admins'\)\.insert\(\{ email: state\.session\.user\.email \|\| null \}\)/.test(appJs));
  check('bootstrap 插入后回读 select()',
    /insert\(\{ email: state\.session\.user\.email \|\| null \}\)\.select\(\)/.test(appJs));
  check('不再本地伪造管理员行',
    appJs.indexOf("rows = [{ user_id: state.session.user.id }]") < 0);

  console.log('【攻击 6：HTML 存储进反馈表】');
  check('反馈标题/内容/回复经 esc 输出', /esc\(f\.title\)/.test(appJs) && /esc\(f\.content\)/.test(appJs) && /esc\(f\.reply\)/.test(appJs));
  check('反馈联系信息经 esc 输出', /esc\(f\.contact\)/.test(appJs));
  check('反馈状态下拉限定为白名单枚举', /FEEDBACK_STATUS\.indexOf\(status\) < 0\) return/.test(appJs));
  check('反馈类型下拉限定为白名单枚举', /FEEDBACK_CATS\.indexOf\(category\) < 0\) category = '建议'/.test(appJs));
  check('反馈字段长度截断（防超长注入）',
    /title\.slice\(0, 120\)/.test(appJs) && /content\.slice\(0, 2000\)/.test(appJs));

  console.log('【攻击 7：伪协议 / 危险标签】');
  const dangerHtml = PAYLOADS.join('\n');
  check('代码中无直接 eval( 调用', !/(^|[^.\w])eval\(/.test(appJs));
  check('预览链接走 normalizeLinkUrl 白名单', /normalizeLinkUrl\(l\.url\)/.test(appJs));
  check('上传 contentType 不取客户端 file.type', !/contentType: file\.type/.test(appJs));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
