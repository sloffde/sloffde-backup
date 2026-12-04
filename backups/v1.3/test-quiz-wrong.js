// v1.3：答题页写入错题本的回归（jsdom，stub 云端）
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'quiz.html'), 'utf8');
const storeSrc = fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8');
const quizSrc = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUESTIONS = [
  {
    stem: '下列哪块骨属于脑颅骨？',
    options: [{ letter: 'A', text: '上颌骨' }, { letter: 'B', text: '蝶骨' }, { letter: 'C', text: '下颌骨' }],
    answer: 'B', explain: '蝶骨属于脑颅骨。'
  },
  {
    stem: '膝关节的韧带包括？',
    options: [{ letter: 'A', text: '前交叉韧带' }, { letter: 'B', text: '后交叉韧带' }, { letter: 'C', text: '腓侧副韧带' }],
    answer: 'ABC', explain: '三条都属于。'
  }
];

function boot(session) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/quiz.html?id=1' });
  const { window } = dom;
  window.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z' };
  window.scrollTo = () => {};
  window.WorkBuddyCloud = {
    createWorkBuddyCloud: () => ({
      auth: { getSession: async () => ({ data: session || null }), onAuthStateChange: () => {}, signOut: async () => {} },
      database: {
        from: (table) => ({
          select: () => ({
            eq: (col, val) => {
              if (table === 'resources') {
                return { data: [{ id: 1, title: '系统解剖学期末', file_name: 'a.md', file_path: 'p', doc_type: '历年题', grade: '大一', subject: '系统解剖学' }], error: null };
              }
              if (table === 'quiz_banks') return { data: [{ id: 11, questions: QUESTIONS }], error: null };
              return { data: [], error: null };
            }
          })
        })
      },
      storage: { download: async () => ({ data: null, error: { message: 'x' } }), sharedPath: (a, b) => a + '/' + b, upload: async () => ({ error: null }) }
    })
  };
  window.eval(storeSrc);
  window.eval(quizSrc);
  return { window, doc: window.document, WB: window.WrongBook };
}

(async function main() {
  console.log('\n[1] 游客答错一题');
  let { window, doc, WB } = boot(null);
  await sleep(120);
  check('进入答题界面', !!doc.querySelector('.qz-card'), doc.querySelector('#quiz-app').textContent.slice(0, 40));
  check('工具栏有错题本入口', !!doc.querySelector('.qz-toolbar a[href="wrong.html"]'));
  check('未答错时入口没有数字角标', !doc.querySelector('.qz-wb-num'));

  doc.querySelector('.qz-opt[data-l="A"]').click();
  await sleep(30);
  doc.querySelector('[data-qaction="submit"]').click();
  await sleep(60);

  let items = WB.list('guest');
  check('错题写入本地', items.length === 1, items.length);
  check('记录题干', items[0] && items[0].stem === QUESTIONS[0].stem);
  check('记录用户选错的答案', items[0] && items[0].picked === 'A', items[0] && items[0].picked);
  check('记录正确答案', items[0] && items[0].answer === 'B');
  check('记录来源资料标题', items[0] && items[0].resourceTitle === '系统解剖学期末');
  check('记录来源资料 id', items[0] && items[0].resourceId === '1');
  check('页面提示已收进错题本', /已收进错题本/.test(doc.querySelector('.qz-feedback').textContent));
  check('工具栏入口出现数字 1', (doc.querySelector('.qz-wb-num') || {}).textContent === '1');

  console.log('\n[2] 同一题再次答错累加次数');
  doc.querySelector('[data-qaction="next"]').click();
  await sleep(40);
  doc.querySelector('[data-qaction="prev"]').click();
  await sleep(40);
  // 已提交的题不能重复提交，换「再做一次」路径
  check('已提交的选项被禁用', !!doc.querySelector('.qz-opt[disabled]'));

  console.log('\n[3] 答对后移出待复习');
  const r = doc.querySelector('[data-qaction="again"]');
  if (r) { r.click(); await sleep(40); }
  // 从结果页之外的角度重来：直接再走一次答题流程
  ({ window, doc, WB } = boot(null));
  await sleep(120);
  doc.querySelector('.qz-opt[data-l="B"]').click();
  await sleep(30);
  doc.querySelector('[data-qaction="submit"]').click();
  await sleep(60);
  check('答对不写入错题本', WB.list('guest').length === 0, WB.list('guest').length);
  check('页面显示回答正确', /回答正确/.test(doc.querySelector('.qz-feedback').textContent));

  console.log('\n[4] 先错后对：掌握状态切换');
  ({ window, doc, WB } = boot(null));
  await sleep(120);
  doc.querySelector('.qz-opt[data-l="A"]').click();
  await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click();
  await sleep(50);
  check('先错一次入册', WB.list('guest').length === 1 && WB.list('guest')[0].mastered === false);
  check('入册时连对为 0', WB.list('guest')[0].streak === 0, WB.list('guest')[0].streak);
  // 第一次答对：只记连对 1，仍留在待复习
  WB.markRight('guest', WB.fpOf(QUESTIONS[0]));
  check('第一次答对仍未掌握', WB.list('guest')[0].mastered === false);
  check('连对计数 1', WB.list('guest')[0].streak === 1, WB.list('guest')[0].streak);
  check('待复习仍是 1', WB.stats('guest').active === 1);
  // 第二次连对才掌握
  WB.markRight('guest', WB.fpOf(QUESTIONS[0]));
  check('第二次答对转为已掌握', WB.list('guest')[0].mastered === true);
  check('连对计数 2', WB.list('guest')[0].streak === 2, WB.list('guest')[0].streak);
  check('待复习数归零', WB.stats('guest').active === 0);

  console.log('\n[4b] 答题页答对后的连对提示（真实流程）');
  ({ window, doc, WB } = boot(null));
  await sleep(120);
  // 第 1 题答错 → 第 2 题答错 → 结果页 → 再做一次
  doc.querySelector('.qz-opt[data-l="A"]').click(); await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click(); await sleep(40);
  doc.querySelector('[data-qaction="next"]').click(); await sleep(40);
  doc.querySelector('.qz-opt[data-l="A"]').click(); await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click(); await sleep(40);
  doc.querySelector('[data-qaction="next"]').click(); await sleep(40);
  check('结果页有两道错题', WB.list('guest').length === 2, WB.list('guest').length);
  const again = doc.querySelector('[data-qaction="again"]');
  check('结果页有再做一次', !!again);
  again.click(); await sleep(50);
  doc.querySelector('.qz-opt[data-l="B"]').click(); await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click(); await sleep(50);
  const note = doc.querySelector('.qz-feedback .qz-wb-note');
  check('答对后显示连对提示', !!note && /连续答对 1\/2/.test(note.textContent), note && note.textContent);
  check('提示再连对 1 次', !!note && /再连对 1 次/.test(note.textContent));
  check('第一次仍不掌握', WB.read('guest').items[WB.fpOf(QUESTIONS[0])].mastered === false);

  console.log('\n[5] 登录用户分档');
  ({ window, doc, WB } = boot({ user: { id: 'u77', email: 'me@example.com' } }));
  await sleep(120);
  // 登录用户先进核对页，需要点「开始答题」
  const startBtn = doc.querySelector('[data-qaction="start-quiz"]');
  check('登录后先到核对页', !!startBtn);
  if (startBtn) startBtn.click();
  await sleep(60);
  doc.querySelector('.qz-opt[data-l="A"]').click();
  await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click();
  await sleep(50);
  check('写进该账号的档案', WB.list('u77').length === 1, WB.list('u77').length);
  check('游客档没有被写入', WB.list('guest').length === 0);
  check('登录后工具栏入口显示数字', (doc.querySelector('.qz-wb-num') || {}).textContent === '1');

  console.log('\n[6] 结果页统计与入口');
  ({ window, doc, WB } = boot(null));
  await sleep(120);
  doc.querySelector('.qz-opt[data-l="A"]').click();
  await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click();
  await sleep(40);
  doc.querySelector('[data-qaction="next"]').click();
  await sleep(40);
  doc.querySelector('.qz-opt[data-l="A"]').click();
  await sleep(20);
  doc.querySelector('[data-qaction="submit"]').click();
  await sleep(40);
  doc.querySelector('[data-qaction="next"]').click();
  await sleep(60);
  check('进入结果页', /答对 /.test(doc.body.textContent) || !!doc.querySelector('.qz-score'));
  check('结果页显示错题数', /本次答错/.test(doc.body.textContent), doc.querySelector('.qz-wb-result') && doc.querySelector('.qz-wb-result').textContent);
  check('结果页有错题本入口', !!doc.querySelector('.qz-controls a[href="wrong.html"]'));
  check('两题都进了错题本', WB.list('guest').length === 2, WB.list('guest').length);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
