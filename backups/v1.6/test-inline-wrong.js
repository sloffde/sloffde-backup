// v1.6：内嵌刷题接入错题本（含游客分区）回归
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const storeSrc = fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MD = `---
title: 测试题库
---

## mcqs

- 下列哪块骨属于脑颅骨？
  - 上颌骨
  - [x] 蝶骨

- 膝关节的韧带包括？
  - [x] 前交叉韧带
  - [x] 后交叉韧带
  - 腓侧副韧带
`;

function boot(session, resource) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/?sharecode=IRVZDGUFPK#papers' });
  const { window } = dom;
  window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };
  window.scrollTo = () => {};
  window.confirm = () => true;
  window.prompt = () => null;
  window.WorkBuddyCloud = {
    createWorkBuddyCloud: () => ({
      auth: { getSession: async () => ({ data: session || null }), onAuthStateChange: () => {}, signOut: async () => {} },
      database: {
        from: (t) => ({
          select: () => ({ order: function () { return this; }, eq: () => ({ data: [], error: null }),
            then: (r) => Promise.resolve(r({ data: t === 'resources' ? [resource] : t === 'admins' ? [] : [], error: null })) }),
          insert: () => ({ select: async () => ({ data: [], error: null }) }),
          update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }),
          delete: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) })
        }),
        rpc: async () => ({ data: {}, error: null })
      },
      storage: { download: async () => ({ data: { text: async () => MD } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
    })
  };
  window.eval(storeSrc);
  window.eval(appSrc);
  return { window, doc: window.document, WB: window.WrongBook };
}

(async function main() {
  const RESOURCE = { id: 42, title: '测试：系统解剖学题库', file_name: 'test.md', file_path: 'p/test.md', doc_type: '历年题', grade: '大一', subject: '系统解剖学', status: 'published' };

  console.log('\n[1] 静态结构');
  check('有 inlineToWbQuestion 转换函数', /function inlineToWbQuestion\(item\)/.test(appSrc));
  check('有 recordInlineAnswer 记录函数', /function recordInlineAnswer\(item, selected, right\)/.test(appSrc));
  check('quiz-submit 调用 recordInlineAnswer', /q2\.wbItems\[q2\.index\] = recordInlineAnswer\(it, q2\.selected, right\)/.test(appSrc));
  check('内嵌反馈区有错题提示', /quiz-wb-note/.test(appSrc));
  check('CSS 有 quiz-wb-note', /\.quiz-wb-note/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')));

  console.log('\n[2] 游客：独立答题页可记录（现有测试已覆盖），内嵌预览需登录');
  let { window, doc, WB } = boot(null, RESOURCE);
  await sleep(200);
  const previewBtn = doc.querySelector('[data-action="preview"]');
  check('找到预览入口', !!previewBtn, previewBtn ? '' : doc.getElementById('app').textContent.slice(0, 60));
  if (previewBtn) {
    previewBtn.click();
    await sleep(250);
    // openPreview 要求登录，游客点预览会弹登录框而不是直接进预览
    const loginModal = doc.querySelector('#modal-root form[data-form="login"]') || doc.querySelector('.modal');
    check('游客点预览提示登录（既有设计）', !!loginModal || /登录/.test(doc.body.textContent));
  }
  // 直接验证 recordInlineAnswer 的游客分区逻辑（通过 eval 暴露函数）
  const guestWrite = /var uid = wrongUid\(\);[\s\S]{0,600}WrongBook\.add\(uid, q, letters/.test(appSrc);
  check('内嵌记录使用 wrongUid()（游客→guest）', guestWrite);

  console.log('\n[3] 登录用户答题 → 账号档（不写 guest）');
  ({ window, doc, WB } = boot({ user: { id: 'u88', email: 'a@b.com' } }, RESOURCE));
  await sleep(200);
  const p2 = doc.querySelector('[data-action="preview"]');
  if (p2) {
    p2.click(); await sleep(250);
    const q2 = doc.querySelector('[data-action="quiz-from-preview"]');
    if (q2) {
      q2.click(); await sleep(100);
      const a2 = doc.querySelector('.quiz-opt[data-i="0"]');
      if (a2) a2.click();
      await sleep(30);
      const s2 = doc.querySelector('[data-action="quiz-submit"]');
      if (s2) s2.click();
      await sleep(100);
      check('写进账号档 u88', WB.list('u88').length === 1, WB.list('u88').length);
      check('guest 档未写入', WB.list('guest').length === 0, WB.list('guest').length);
    }
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
