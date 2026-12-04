// v1.3：本地错题本存储层回归（纯逻辑，不依赖浏览器）
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); }
}

// 极简 localStorage
const mem = {};
const localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: (k) => { delete mem[k]; }
};
const window = {};
new Function('window', 'localStorage', src)(window, localStorage);
const WB = window.WrongBook;

const q1 = { stem: '下列哪块骨属于脑颅骨？', options: [{ letter: 'A', text: '上颌骨' }, { letter: 'B', text: '蝶骨' }], answer: 'B', explain: '蝶骨属脑颅骨。', type: 'single' };
const q2 = { stem: '膝关节的韧带包括？', options: [{ letter: 'A', text: '前交叉韧带' }, { letter: 'B', text: '后交叉韧带' }, { letter: 'C', text: '腓侧副韧带' }], answer: 'ABC', type: 'multi' };
const ctx = { resourceId: '7', resourceTitle: '2023 系统解剖学期末' };

console.log('\n[1] 基础写入');
check('模块挂到 window.WrongBook', !!WB && typeof WB.add === 'function');
WB.add('u1', q1, 'A', ctx);
let list = WB.list('u1');
check('写入后列表有 1 条', list.length === 1, list.length);
check('记录题干', list[0].stem === q1.stem);
check('记录错误次数 1', list[0].wrong === 1, list[0].wrong);
check('记录用户选择的答案', list[0].picked === 'A', list[0].picked);
check('记录来源资料', list[0].resourceId === '7' && list[0].resourceTitle === '2023 系统解剖学期末');
check('记录解析', list[0].explain === '蝶骨属脑颅骨。');
check('默认未掌握', list[0].mastered === false);

console.log('\n[2] 同一题去重（题干空白/标点不同）');
const q1b = { stem: '下列哪块骨 属于脑颅骨? ', options: [{ letter: 'A', text: '上颌骨' }, { letter: 'B', text: '蝶骨' }], answer: 'B', type: 'single' };
check('归一化后指纹相同', WB.fpOf(q1) === WB.fpOf(q1b), WB.fpOf(q1) + ' vs ' + WB.fpOf(q1b));
WB.add('u1', q1b, 'A', ctx);
list = WB.list('u1');
check('仍然只有 1 条', list.length === 1, list.length);
check('错误次数累加到 2', list[0].wrong === 2, list[0].wrong);

console.log('\n[3] 连续答对 2 次才算掌握');
check('掌握阈值是 2', WB.MASTER_STREAK === 2, WB.MASTER_STREAK);
WB.markRight('u1', WB.fpOf(q1));
list = WB.list('u1');
check('第一次答对不算掌握', list[0].mastered === false);
check('连对计数 1', list[0].streak === 1, list[0].streak);
check('累计答对次数 +1', list[0].right === 1, list[0].right);
check('待复习仍是 1', WB.stats('u1').active === 1, WB.stats('u1').active);
WB.markRight('u1', WB.fpOf(q1));
list = WB.list('u1');
check('第二次连对才掌握', list[0].mastered === true);
check('连对计数 2', list[0].streak === 2, list[0].streak);
check('待复习数归零', WB.stats('u1').active === 0, WB.stats('u1').active);
check('已掌握数 1', WB.stats('u1').mastered === 1);

console.log('\n[4] 再错一次：掌握状态与连对都清零');
WB.add('u1', q1, 'A', ctx);
list = WB.list('u1');
check('掌握状态被重置', list[0].mastered === false);
check('连对清零', list[0].streak === 0, list[0].streak);
check('错误次数 3', list[0].wrong === 3, list[0].wrong);
check('待复习数回到 1', WB.stats('u1').active === 1);
// 清零后重新连对，仍要满 2 次
WB.markRight('u1', WB.fpOf(q1));
check('清零后第一次答对仍不掌握', WB.list('u1')[0].mastered === false);
check('清零后连对重新从 1 起算', WB.list('u1')[0].streak === 1);
WB.add('u1', q1, 'A', ctx); // 中途又错，再次清零
check('中途答错再次清零', WB.list('u1')[0].streak === 0);
WB.markRight('u1', WB.fpOf(q1));
WB.markRight('u1', WB.fpOf(q1));
check('重新连对 2 次才再次掌握', WB.list('u1')[0].mastered === true);

console.log('\n[5] 手动标记与移除');
WB.setMastered('u1', WB.fpOf(q1), true);
check('手动标记掌握生效', WB.list('u1')[0].mastered === true);
check('手动标记时连对置为 2', WB.list('u1')[0].streak === 2);
WB.setMastered('u1', WB.fpOf(q1), false);
check('手动取消掌握生效', WB.list('u1')[0].mastered === false);
check('手动回退时连对清零', WB.list('u1')[0].streak === 0);
WB.add('u1', q2, 'AB', { resourceId: '8', resourceTitle: '生理学' });
check('第二道题写入', WB.list('u1').length === 2);
check('涉及资料数 2', WB.stats('u1').resources === 2, WB.stats('u1').resources);
check('累计答错次数正确', WB.stats('u1').wrongSum === 5, WB.stats('u1').wrongSum);
WB.remove('u1', WB.fpOf(q2));
check('移除后剩 1 条', WB.list('u1').length === 1);
check('移除不存在的返回 false', WB.remove('u1', 'nope') === false);

console.log('\n[6] 按账号分区');
check('u2 看不到 u1 的错题', WB.list('u2').length === 0);
check('getSession 为 null 时归到 guest', WB.uidOf(null) === 'guest');
check('取 user.id 作为分区键', WB.uidOf({ user: { id: 'abc' } }) === 'abc');
check('两账号的存储 key 不同', WB.keyOf('u1') !== WB.keyOf('u2'));

console.log('\n[7] 游客档并入账号');
WB.add('guest', q1, 'A', ctx);
WB.add('guest', q2, 'A', ctx);
const before = WB.list('guest').length;
const merged = WB.mergeGuest('u3');
check('合并条数 = 游客档条数', merged === before, merged + ' vs ' + before);
check('u3 拿到 2 条', WB.list('u3').length === 2, WB.list('u3').length);
check('合并后游客档被清空', WB.list('guest').length === 0);
check('u3 是独立副本', WB.list('u3') !== WB.list('u1'));

console.log('\n[8] 边界');
check('空题干不写入', WB.add('u1', { stem: '' }, 'A', ctx) === null);
check('未追加条目', WB.list('u1').length === 1);
WB.clear('u1');
check('clear 后为空', WB.list('u1').length === 0);
check('stats 空档全为 0', (function () { const s = WB.stats('nobody'); return s.total === 0 && s.active === 0 && s.mastered === 0 && s.wrongSum === 0 && s.resources === 0; })());

console.log('\n[9] 存储损坏容错');
localStorage.setItem(WB.keyOf('bad'), '{not json');
check('坏 JSON 返回空档', WB.list('bad').length === 0);
localStorage.setItem(WB.keyOf('bad2'), JSON.stringify({ v: 1 }));
check('缺 items 字段返回空档', WB.list('bad2').length === 0);

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
