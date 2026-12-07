// 完整链路诊断：未登录 → 答题页写入 → 错题本页读取（共享 localStorage）
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const quizHtml = fs.readFileSync(path.join(ROOT, 'quiz.html'), 'utf8');
const wrongHtml = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
const storeSrc = fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8');
const quizSrc = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');
const wrongSrc = fs.readFileSync(path.join(ROOT, 'wrong.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const store = {};
function makeMem() {
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
}
function makeEnv(html, url) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: url });
  const window = dom.window;
  window.localStorage = makeMem();
  window.sessionStorage = makeMem();
  window.scrollTo = () => {};
  window.confirm = () => true;
  window.prompt = () => null;
  return { dom, window };
}

const QUESTIONS = [{
  stem: '测试题：下列哪块骨属于脑颅骨？',
  options: [{ letter: 'A', text: '上颌骨' }, { letter: 'B', text: '蝶骨' }],
  answer: 'B', explain: '蝶骨'
}];
function stubCloud() {
  return {
    createWorkBuddyCloud: () => ({
      auth: {
        getSession: async () => ({ data: null }),
        onAuthStateChange: () => {},
        signOut: async () => {}
      },
      database: {
        from: (table) => ({
          select: () => ({
            eq: () => {
              if (table === 'quiz_banks') return { data: [{ id: 11, questions: QUESTIONS }], error: null };
              return { data: [{ id: 1, title: '测试资料' }], error: null };
            }
          })
        })
      },
      storage: {
        download: async () => ({ data: null, error: {} }),
        sharedPath: (a, b) => a + '/' + b,
        upload: async () => ({ error: null })
      }
    })
  };
}

(async function main() {
  console.log('=== 步骤 1：未登录答题页答错一题 ===');
  const qEnv = makeEnv(quizHtml, 'https://study-resources-96400.app.workbuddy.host/quiz.html?id=1');
  const qw = qEnv.window;
  qw.WorkBuddyCloud = stubCloud();
  qw.eval(storeSrc);
  qw.eval(quizSrc);
  await sleep(200);
  console.log('答题界面就绪:', !!qw.document.querySelector('.qz-card'));
  const opt = qw.document.querySelector('.qz-opt[data-l="A"]');
  console.log('找到选项 A:', !!opt);
  if (opt) {
    opt.click();
    await sleep(50);
    const submit = qw.document.querySelector('[data-qaction="submit"]');
    console.log('找到提交按钮:', !!submit);
    if (submit) { submit.click(); await sleep(100); }
  }
  const keys = Object.keys(store);
  console.log('localStorage keys:', keys);
  const wbKey = keys.find(k => k.indexOf('wrongbook') >= 0);
  console.log('错题本 key:', wbKey);
  if (wbKey) {
    const d = JSON.parse(store[wbKey]);
    console.log('错题条数:', Object.keys(d.items).length);
    console.log('错题首条:', JSON.stringify(Object.values(d.items)[0]).slice(0, 200));
  }

  console.log('');
  console.log('=== 步骤 2：同一浏览器打开错题本页（未登录） ===');
  const wEnv = makeEnv(wrongHtml, 'https://study-resources-96400.app.workbuddy.host/wrong.html');
  const ww = wEnv.window;
  ww.WorkBuddyCloud = stubCloud();
  ww.eval(storeSrc);
  ww.eval(wrongSrc);
  await sleep(250);
  console.log('用户区文案:', (ww.document.getElementById('user-area') || {}).textContent);
  const body = (ww.document.getElementById('wrong-app') || {}).textContent || '';
  console.log('页面正文前 300 字:', body.slice(0, 300));
  console.log('页面有错题卡:', !!ww.document.querySelector('.wb-card'));
})();
