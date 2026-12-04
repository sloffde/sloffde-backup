// v1.3：错题本页面交互回归（jsdom）
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
const storeSrc = fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8');
const pageSrc = fs.readFileSync(path.join(ROOT, 'wrong.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const A = {
  stem: '下列哪块骨属于脑颅骨？',
  options: [{ letter: 'A', text: '上颌骨' }, { letter: 'B', text: '蝶骨' }, { letter: 'C', text: '下颌骨' }],
  answer: 'B', explain: '蝶骨属脑颅骨。', type: 'single'
};
const B = {
  stem: '膝关节的韧带包括？',
  options: [{ letter: 'A', text: '前交叉韧带' }, { letter: 'B', text: '后交叉韧带' }, { letter: 'C', text: '腓侧副韧带' }],
  answer: 'ABC', explain: '三条都属于膝关节韧带。', type: 'multi'
};

function boot(seed) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.com/wrong.html' });
  const { window } = dom;
  window.confirm = () => true;
  window.scrollTo = () => {};
  window.eval(storeSrc);
  if (seed) seed(window.WrongBook, window);
  window.eval(pageSrc);
  return { window, doc: window.document, WB: window.WrongBook };
}

(async function main() {
  console.log('\n[1] 空状态');
  let { window, doc, WB } = boot(null);
  await sleep(60);
  check('页面渲染出标题', /错题本/.test(doc.getElementById('wrong-app').textContent));
  check('显示空状态', /还没有错题/.test(doc.body.textContent));
  check('给出刷题入口', !!doc.querySelector('a[href*="#papers"]'));
  check('未登录显示游客存档', /游客存档/.test(doc.getElementById('user-area').textContent));

  console.log('\n[2] 有错题时的列表');
  ({ window, doc, WB } = boot(function (wb) {
    wb.add('guest', A, 'A', { resourceId: '1', resourceTitle: '系统解剖学期末' });
    wb.add('guest', A, 'C', { resourceId: '1', resourceTitle: '系统解剖学期末' });
    wb.add('guest', B, 'AB', { resourceId: '2', resourceTitle: '生理学练习' });
  }));
  await sleep(60);
  let cards = doc.querySelectorAll('.wb-card');
  // A 记了两次错，去重后是同一条：共 2 张卡
  check('渲染出 2 张错题卡', cards.length === 2, cards.length);
  const stats = doc.querySelectorAll('.wb-stat b');
  check('待复习 2', stats[0].textContent === '2', stats[0].textContent);
  check('已掌握 0', stats[1].textContent === '0', stats[1].textContent);
  check('涉及资料 2', stats[2].textContent === '2', stats[2].textContent);
  check('累计答错 3', stats[3].textContent === '3', stats[3].textContent);
  check('按钮显示待重做题数', /开始重做/.test(doc.querySelector('[data-waction="drill"]').textContent) && /2 题/.test(doc.querySelector('[data-waction="drill"]').textContent));
  check('卡片带来源资料', /系统解剖学期末/.test(doc.body.textContent));
  check('卡片显示你选与正确', /你选：/.test(doc.body.textContent) && /正确：/.test(doc.body.textContent));
  check('重复错的题显示错 2 次', /错 2 次/.test(doc.body.textContent));
  check('有按资料筛选下拉', doc.querySelectorAll('select[data-waction="filter"] option').length === 3);
  check('默认只看待复习', doc.querySelector('[data-waction="only-active"]').checked === true);

  console.log('\n[3] 按资料筛选');
  const sel = doc.querySelector('select[data-waction="filter"]');
  sel.value = '2';
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(20);
  check('筛完只剩 1 张卡', doc.querySelectorAll('.wb-card').length === 1, doc.querySelectorAll('.wb-card').length);
  check('筛选结果是对应资料', /生理学练习/.test(doc.querySelector('.wb-card').textContent));
  // 每次 renderList 都会重建 select，必须重新取节点再派发
  const sel2 = doc.querySelector('select[data-waction="filter"]');
  sel2.value = 'all';
  sel2.dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(20);
  check('切回全部恢复 2 张', doc.querySelectorAll('.wb-card').length === 2, doc.querySelectorAll('.wb-card').length);

  console.log('\n[4] 标记掌握 / 取消');
  const toggleBtn = doc.querySelector('.wb-card [data-waction="toggle"]');
  const fp0 = toggleBtn.dataset.fp;
  toggleBtn.click();
  await sleep(20);
  check('标记后待复习变 1', doc.querySelectorAll('.wb-card').length === 1, doc.querySelectorAll('.wb-card').length);
  check('store 里该题 mastered', WB.read('guest').items[fp0].mastered === true);
  check('手动标记时连对置为 2', WB.read('guest').items[fp0].streak === 2, WB.read('guest').items[fp0].streak);
  doc.querySelector('[data-waction="only-active"]').checked = false;
  doc.querySelector('[data-waction="only-active"]').dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(20);
  check('取消只看待复习时 2 张都在', doc.querySelectorAll('.wb-card').length === 2, doc.querySelectorAll('.wb-card').length);

  console.log('\n[5] 重做单题：连续答对 2 次才掌握');
  ({ window, doc, WB } = boot(function (wb) {
    wb.add('guest', A, 'A', { resourceId: '1', resourceTitle: '系统解剖学期末' });
  }));
  await sleep(60);
  doc.querySelector('.wb-card [data-waction="redo"]').click();
  await sleep(20);
  check('进入重做视图', /错题重做/.test(doc.body.textContent) && /第 1 \/ 1 题/.test(doc.body.textContent));
  const opts = doc.querySelectorAll('.qz-opt');
  check('选项渲染完整', opts.length === 3, opts.length);
  doc.querySelector('.qz-opt[data-l="B"]').click();
  await sleep(20);
  check('选中后高亮', !!doc.querySelector('.qz-opt[data-l="B"].selected'));
  doc.querySelector('[data-waction="submit"]').click();
  await sleep(20);
  const fpA = WB.fpOf(A);
  check('提示答对了', /答对了/.test(doc.querySelector('.qz-feedback').textContent));
  check('第一次答对还不算掌握', WB.read('guest').items[fpA].mastered === false);
  check('连对计数 1', WB.read('guest').items[fpA].streak === 1, WB.read('guest').items[fpA].streak);
  check('反馈提示连对 1/2', /连续答对 1\/2/.test(doc.querySelector('.qz-feedback').textContent));
  check('反馈提示再连对 1 次', /再连对 1 次/.test(doc.querySelector('.qz-feedback').textContent));
  check('答对后显示正确答案', /正确答案：/.test(doc.querySelector('.qz-feedback').textContent));
  doc.querySelector('[data-waction="next"]').click();
  await sleep(20);
  check('进入结算页', /重做完成/.test(doc.body.textContent));
  check('结算显示 1 / 1', /1 \/ 1/.test(doc.body.textContent));

  doc.querySelector('[data-waction="retry"]').click();
  await sleep(20);
  doc.querySelector('.qz-opt[data-l="B"]').click();
  await sleep(10);
  doc.querySelector('[data-waction="submit"]').click();
  await sleep(20);
  check('第二次答对才标记掌握', WB.read('guest').items[fpA].mastered === true);
  check('连对计数 2', WB.read('guest').items[fpA].streak === 2, WB.read('guest').items[fpA].streak);
  check('提示已移出待复习', /已从「待复习」移出/.test(doc.querySelector('.qz-feedback').textContent));
  doc.querySelector('[data-waction="next"]').click();
  await sleep(20);
  doc.querySelector('[data-waction="exit"]').click();
  await sleep(20);
  check('返回列表后该题不在待复习', doc.querySelectorAll('.wb-card').length === 0, doc.querySelectorAll('.wb-card').length);
  check('显示已掌握提示', /都掌握了/.test(doc.body.textContent));

  console.log('\n[5b] 列表卡片显示连对进度');
  ({ window, doc, WB } = boot(function (wb) {
    wb.add('guest', A, 'A', { resourceId: '1', resourceTitle: '系统解剖学期末' });
    wb.markRight('guest', wb.fpOf(A)); // 连对 1/2
  }));
  await sleep(60);
  const streakTag = doc.querySelector('.wb-card .wb-streak');
  check('卡片上有连对标签', !!streakTag);
  check('标签显示 连对 1/2', streakTag && /连对 1\/2/.test(streakTag.textContent), streakTag && streakTag.textContent);
  check('仍未标记已掌握', WB.read('guest').items[WB.fpOf(A)].mastered === false);

  console.log('\n[6] 重做单题（又答错）');
  ({ window, doc, WB } = boot(function (wb) {
    wb.add('guest', A, 'A', { resourceId: '1', resourceTitle: '系统解剖学期末' });
  }));
  await sleep(60);
  doc.querySelector('.wb-card [data-waction="redo"]').click();
  await sleep(20);
  doc.querySelector('.qz-opt[data-l="C"]').click();
  doc.querySelector('[data-waction="submit"]').click();
  await sleep(20);
  check('提示又错了', /又错了/.test(doc.querySelector('.qz-feedback').textContent));
  check('错误次数累加到 2', WB.read('guest').items[WB.fpOf(A)].wrong === 2, WB.read('guest').items[WB.fpOf(A)].wrong);
  check('仍在待复习', WB.read('guest').items[WB.fpOf(A)].mastered === false);
  check('答错后连对清零', WB.read('guest').items[WB.fpOf(A)].streak === 0, WB.read('guest').items[WB.fpOf(A)].streak);
  check('反馈提示连对已清零', /连续答对已清零/.test(doc.querySelector('.qz-feedback').textContent));

  console.log('\n[7] 移除与清空');
  ({ window, doc, WB } = boot(function (wb) {
    wb.add('guest', A, 'A', { resourceId: '1', resourceTitle: '系统解剖学期末' });
    wb.add('guest', B, 'A', { resourceId: '2', resourceTitle: '生理学练习' });
  }));
  await sleep(60);
  doc.querySelector('.wb-card [data-waction="remove"]').click();
  await sleep(20);
  check('移除后剩 1 张卡', doc.querySelectorAll('.wb-card').length === 1, doc.querySelectorAll('.wb-card').length);
  doc.querySelector('[data-waction="clear"]').click();
  await sleep(20);
  check('清空后回到空状态', /还没有错题/.test(doc.body.textContent));
  check('store 已清空', WB.list('guest').length === 0);

  console.log('\n[8] 按账号分区展示');
  ({ window, doc, WB } = boot(function (wb) {
    wb.add('guest', A, 'A', { resourceId: '1', resourceTitle: 'x' });
    wb.add('user-9', B, 'A', { resourceId: '2', resourceTitle: 'y' });
  }));
  await sleep(60);
  check('游客档只显示 1 张卡', doc.querySelectorAll('.wb-card').length === 1, doc.querySelectorAll('.wb-card').length);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
