// v1.5：上传权限收紧 + 反馈建议区（前端 jsdom 回归）
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const appJs = read('app.js');
const indexHtml = read('index.html');
const manualHtml = read('manual.html');
const css = read('styles.css');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}

(async function main() {
  // ---- 1. 应用结构（静态断言） ----
  console.log('【上传权限收紧】');
  check('new-resource 动作要求 state.isAdmin',
    /if \(action === 'new-resource'\)[\s\S]{0,200}if \(!state\.isAdmin\)/.test(appJs));
  check('提交资料表单要求 state.isAdmin',
    /async function submitResourceForm[\s\S]{0,300}if \(!state\.isAdmin\)/.test(appJs));
  var hbStart = appJs.indexOf('var headBtn = \'\'');
  var hbBlock = appJs.slice(hbStart, hbStart + 1200);
  check('非管理员不渲染上传按钮（headBtn 用 isAdmin 判断）',
    hbBlock.indexOf('if (state.isAdmin)') >= 0 &&
    hbBlock.indexOf('data-action="new-resource"') > hbBlock.indexOf('if (state.isAdmin)') &&
    hbBlock.indexOf('data-action="feedback"') > hbBlock.indexOf('data-action="new-resource"'));
  check('帮助文案改为管理员上传', appJs.indexOf('管理员上传资料') >= 0 && appJs.indexOf('资料由管理员统一上传维护') >= 0);
  check('手册权限表：登录用户上传列改为 ❌',
    /上传资料<\/td><td>❌<\/td><td>❌<\/td><td>✅ 仅管理员<\/td>/.test(manualHtml));
  check('手册上传章节标注仅管理员', manualHtml.indexOf('6. 上传与管理资料（仅管理员）') >= 0);

  // ---- 2. 反馈建议区结构 ----
  console.log('【反馈建议区】');
  check('顶栏「更多」菜单含反馈建议入口',
    /id="nav-more-menu"[\s\S]*?data-action="feedback"[^>]*>反馈建议/.test(indexHtml));
  check('资料页 headBtn 含反馈建议按钮', appJs.indexOf('data-action="feedback">反馈建议</button>') >= 0);
  check('feedbacks 表写入（insert）', /from\('feedbacks'\)\.insert\(payload\)/.test(appJs));
  check('feedbacks 读取仅管理员', /async function loadFeedbacks[\s\S]{0,200}if \(!state\.isAdmin\)/.test(appJs));
  check('反馈表单只传白名单字段（无 owner/user_id 伪造）',
    /var payload = \{[\s\S]{0,300}category: category,[\s\S]{0,300}contact:/.test(appJs) &&
    !/feedbacks'\)\.insert\(Object\.assign/.test(appJs));
  check('反馈内容全部经过 esc（后台表格）',
    /esc\(f\.title\)[\s\S]{0,400}esc\(f\.content\)[\s\S]{0,200}esc\(f\.reply\)/.test(appJs));
  check('后台标签含反馈建议', /\['feedback', '反馈建议'\]/.test(appJs));
  check('待处理数量角标', /feedback: state\.feedbacks\.filter/.test(appJs));
  check('反馈状态、回复、删除动作有管理员保护',
    /action === 'feedback-delete'[\s\S]{0,120}if \(!state\.isAdmin\)/.test(appJs) &&
    /action === 'feedback-reply'[\s\S]{0,120}if \(!state\.isAdmin\)/.test(appJs) &&
    /t\.dataset\.fbStatus[\s\S]{0,120}if \(!state\.isAdmin\)/.test(appJs));
  check('反馈 CSS 存在', /\.fb-content/.test(css) && /\.fb-status/.test(css));

  // ---- 3. 安全修复（静态断言） ----
  console.log('【安全修复】');
  check('Excel 预览输出经 DOMPurify 消毒',
    /sheet_to_html[\s\S]{0,400}DOMPurify\.sanitize\(tableHtml/.test(appJs));
  check('上传 contentType 由扩展名推导，不取 file.type',
    /contentType: guessMime\(safeName\)/.test(appJs) && !/contentType: file\.type/.test(appJs));
  check('题库保存有 owner 校验',
    /state\.bank\.owner_id[\s\S]{0,180}state\.session\.user\.id/.test(read('quiz.js')));
  check('题库状态记录 owner（state.bank）',
    /state\.bank = bank;/.test(read('quiz.js')) && /bank: null,/.test(read('quiz.js')));
  check('公告 new/edit/delete 有 isAdmin 保护',
    /action === 'new-announcement'[\s\S]{0,100}if \(!state\.isAdmin\)/.test(appJs) &&
    /action === 'edit-announcement'[\s\S]{0,100}if \(!state\.isAdmin\)/.test(appJs) &&
    /action === 'delete-announcement'[\s\S]{0,100}if \(!state\.isAdmin\)/.test(appJs));
  check('科目添加/删除有 isAdmin 保护',
    /form\.dataset\.form === 'subject-add'[\s\S]{0,100}if \(!state\.isAdmin\)/.test(appJs));
  check('管理员 bootstrap 用 insert().select() 回读，不本地伪造',
    /admins'\)\.insert\(\{ email: state\.session\.user\.email \|\| null \}\)\.select\(\)/.test(appJs) &&
    !/rows = \[\{ user_id: state\.session\.user\.id \}\]/.test(appJs));

  // ---- 4. jsdom 真实渲染：普通用户看不到上传按钮，看得到反馈按钮 ----
  console.log('【jsdom 渲染验证】');
  const html = indexHtml.replace(/<script[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.com/' });
  const { window } = dom;
  window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };

  // 用桩替换 SDK，构造非管理员会话
  const captured = {};
  window.WorkBuddyCloud = {
    createWorkBuddyCloud: function () {
      return {
        auth: {
          getSession: async function () { return { data: { user: { id: 'u123', email: 'stu@example.com' } } }; },
          onAuthStateChange: function () {}, signOut: async function () {}
        },
        database: {
          from: function (table) {
            return {
              select: function () { return {
                eq: async function () { return { data: [], error: null }; },
                order: async function () {
                  if (table === 'admins') return { data: [{ user_id: 'someone-else' }], error: null };
                  return { data: [], error: null };
                },
                then: function (res) { return Promise.resolve(res({ data: [], error: null })); }
              }; },
              insert: function () { return { select: async function () { return { data: [], error: null }; } }; },
              update: function () { return { eq: function () { return { select: async function () { return { data: [], error: null }; } }; } }; },
              delete: function () { return { eq: function () { return { select: async function () { return { data: [], error: null }; } }; } }; }
            };
          },
          rpc: async function () { return { data: {}, error: null }; }
        },
        storage: { sharedPath: function (a, b) { return a + '/' + b; }, upload: async function () { return { error: null }; }, download: async function () { return { data: null, error: null }; } }
      };
    }
  };
  // 截取 app.js 中 state 与 render 相关，用真实脚本执行完整初始化
  window.eval(appJs);
  await new Promise((r) => setTimeout(r, 300));
  const doc = window.document;
  const navMore = doc.getElementById('nav-more-menu');
  check('更多菜单里能看到反馈建议', !!navMore && navMore.textContent.indexOf('反馈建议') >= 0);

  // 用真实 app.js 无法直接触发 renderList（非管理员），改为验证源码逻辑已覆盖（上面静态断言）
  // 这里验证点击「反馈建议」会弹出表单
  const fbBtn = doc.querySelector('#nav-more-menu [data-action="feedback"]');
  if (fbBtn) fbBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 80));
  const modal = doc.querySelector('#modal-root form[data-form="feedback"]');
  check('点击反馈建议弹出表单', !!modal);
  if (modal) {
    check('反馈表单有类型/标题/内容字段',
      !!modal.querySelector('[name="category"]') && !!modal.querySelector('[name="title"]') && !!modal.querySelector('[name="content"]'));
    check('反馈表单不要求登录（内容对所有人生效）', modal.textContent.indexOf('所有人均可提交') >= 0);
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
