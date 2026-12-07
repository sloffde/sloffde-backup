// v1.6：游客端到端 —— 答题页写入 → 错题本页读取（共享 localStorage）
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const quizHtml = fs.readFileSync(path.join(ROOT, 'quiz.html'), 'utf8');
const wrongHtml = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
const storeSrc = fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8');
const quizSrc = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');
const wrongSrc = fs.readFileSync(path.join(ROOT, 'wrong.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 关键：模拟同一浏览器两个页面共享 localStorage
const shared = {};
function makeStorage() {
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(shared, k) ? shared[k] : null),
    setItem: (k, v) => { shared[k] = String(v); },
    removeItem: (k) => { delete shared[k]; }
  };
}
function cloudStub() {
  return {
    createWorkBuddyCloud: () => ({
      auth: { getSession: async () => ({ data: null }), onAuthStateChange: () => {}, signOut: async () => {} },
      database: {
        from: (t) => ({
          select: () => ({ eq: () => {
            if (t === 'quiz_banks') return { data: [{ id: 11, questions: [{
              stem: '下列哪块骨属于脑颅骨？',
              options: [{ letter: 'A', text: '上颌骨' }, { letter: 'B', text: '蝶骨' }],
              answer: 'B', explain: '蝶骨属脑颅骨。'
            }] }], error: null };
            return { data: [{ id: 1, title: '系统解剖学期末' }], error: null };
          } })
        })
      },
      storage: { download: async () => ({ data: null, error: {} }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
    })
  };
}
function boot(html, url, scripts) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url });
  const w = dom.window;
  w.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };
  // JSDOM 的 localStorage 是只读 getter，必须用 defineProperty 覆盖才能真正共享
  Object.defineProperty(w, 'localStorage', { value: makeStorage(), configurable: true });
  Object.defineProperty(w, 'sessionStorage', { value: makeStorage(), configurable: true });
  w.scrollTo = () => {};
  w.confirm = () => true;
  w.prompt = () => null;
  w.WorkBuddyCloud = cloudStub();
  w.eval(storeSrc);
  scripts.forEach((s) => w.eval(s));
  return { w, doc: w.document, WB: w.WrongBook };
}

(async function main() {
  console.log('\n[1] 游客在答题页答错');
  const { w: qw, doc: qdoc, WB: qWB } = boot(quizHtml, 'https://example.com/quiz.html?id=1', [quizSrc]);
  await sleep(150);
  check('答题界面进入', !!qdoc.querySelector('.qz-card'), (qdoc.getElementById('quiz-app') || {}).textContent.slice(0, 60));
  const opt = qdoc.querySelector('.qz-opt[data-l="A"]');
  check('找到错误选项 A', !!opt);
  if (opt) {
    opt.click(); await sleep(30);
    const submit = qdoc.querySelector('[data-qaction="submit"]');
    if (submit) submit.click();
    await sleep(80);
  }
  const items = qWB.list('guest');
  check('写入 guest 档 1 条', items.length === 1, items.length);
  check('localStorage 有 guest key', Object.keys(shared).some((k) => k.indexOf('wrongbook') >= 0 && k.indexOf('guest') >= 0), Object.keys(shared));

  console.log('\n[2] 同一浏览器打开错题本页（未登录）');
  const { w: ww, doc: wdoc } = boot(wrongHtml, 'https://example.com/wrong.html', [wrongSrc]);
  await sleep(200);
  check('用户区显示游客存档', /游客存档/.test((wdoc.getElementById('user-area') || {}).textContent));
  check('错题本渲染出卡片', !!wdoc.querySelector('.wb-card'), (wdoc.getElementById('wrong-app') || {}).textContent.slice(0, 80));
  check('卡片显示题干', /脑颅骨/.test(wdoc.body.textContent));

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
