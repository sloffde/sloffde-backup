/*
 * v2.0 错题本云端同步测试：本地缓存 + 云端合并 + 防抖上传。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.resolve(__dirname, '../../study-resources');

let pass = 0, fail = 0;
function check(n, ok, extra) { if (ok) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + (extra ? ' — ' + extra : '')); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 假云端：一张 wrongbook_items 表，支持 select/delete/insert
const rows = [];
const calls = [];
// 假云端：select / delete / insert 都返回可 await 的链式对象
const cloud = {
  database: {
    from() {
      let op = 'select', eq = null, payload = null;
      const q = {
        select() { op = 'select'; return q; },
        eq(col, val) { eq = [col, val]; return q; },
        delete() { op = 'delete'; return q; },
        insert(data) { op = 'insert'; payload = data; return q; },
        then(res) {
          if (op === 'delete') { calls.push(['delete']); for (let i = rows.length - 1; i >= 0; i--) if (eq && String(rows[i][eq[0]]) === String(eq[1])) rows.splice(i, 1); return Promise.resolve({ data: [], error: null }).then(res); }
          if (op === 'insert') { const arr = Array.isArray(payload) ? payload : [payload]; calls.push(['insert', arr.length]); arr.forEach((r) => rows.push(r)); return Promise.resolve({ data: arr, error: null }).then(res); }
          let out = rows.slice();
          if (eq) out = out.filter((r) => String(r[eq[0]]) === String(eq[1]));
          return Promise.resolve({ data: out, error: null }).then(res);
        }
      };
      return q;
    }
  }
};

const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://example.test/' });
const w = dom.window;
const store = new Map();
Object.defineProperty(w, 'localStorage', { value: {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
}, configurable: true });
w.eval(fs.readFileSync(path.join(ROOT, 'wrong-store.js'), 'utf8'));
const WB = w.WrongBook;

(async function main() {
  console.log('\n[1] 游客档');
  WB.add('guest', { stem: '脑颅骨包括？', options: [{ text: '上颌骨' }, { text: '蝶骨' }], answer: 'B' }, 'A', { resourceId: '42', resourceTitle: '解剖' });
  check('游客写入本地', WB.list('guest').length === 1);
  check('游客不触发云端', rows.length === 0);

  console.log('\n[2] 登录后合并云端');
  // 云端已有一条同指纹记录（另一台设备答错过一次）
  const g = WB.list('guest')[0];
  rows.push({
    user_id: 'u1', fp: g.fp, stem: g.stem, options: g.options, answer: 'B', ref_answer: '', explain: '',
    type: '', picked: 'C', wrong: 1, right: 0, streak: 0, mastered: false,
    first_at: '2026-12-01T00:00:00Z', last_at: '2026-12-05T00:00:00Z', seq: 9, resource_id: '42', resource_title: '解剖', url: null
  });
  rows.push({
    user_id: 'u1', fp: 'wother', stem: '另一道题', options: [{ letter: 'A', text: 'x' }, { letter: 'B', text: 'y' }], answer: 'A', ref_answer: '', explain: '',
    type: 'single', picked: 'B', wrong: 2, right: 3, streak: 1, mastered: false,
    first_at: '2026-12-02T00:00:00Z', last_at: '2026-12-04T00:00:00Z', seq: 8, resource_id: '', resource_title: '', url: null
  });
  WB.attachCloud(cloud);
  WB.mergeGuest('u1');
  const merged = await WB.syncDown('u1');
  const list = WB.list('u1');
  check('云端记录被拉回（新增 1 条）', merged === 1, merged);
  check('本地共 2 条', list.length === 2, list.length);
  const first = list.filter((it) => it.fp === g.fp)[0];
  check('同指纹累加错误次数 1+1=2', first && first.wrong === 2, first && first.wrong);
  check('streak 取大', first && first.streak === 0);
  check('末次时间取较新（本机刚才答过，应保留本地时间）', first && first.lastAt > '2026-12-05T00:00:00Z', first && first.lastAt);
  check('状态标记为已同步', WB.syncStatus().enabled === true);

  console.log('\n[3] 防抖上传');
  calls.length = 0;
  WB.afterLocalWrite('u1');
  await sleep(1800);
  check('触发了 delete + insert', calls.some((c) => c[0] === 'delete') && calls.some((c) => c[0] === 'insert'), JSON.stringify(calls));
  check('云端行数与本地一致', rows.length === WB.list('u1').length, rows.length + '/' + WB.list('u1').length);

  console.log('\n[4] 掌握与移除会同步');
  const fp2 = list.filter((it) => it.fp === 'wother')[0].fp;
  WB.setMastered('u1', fp2, true);
  calls.length = 0;
  await sleep(1800);
  check('标记掌握后重新上传', calls.some((c) => c[0] === 'insert'), JSON.stringify(calls));
  const up = rows.filter((r) => r.fp === fp2)[0];
  check('云端 mastered = true', up && up.mastered === true);

  WB.remove('u1', fp2);
  calls.length = 0;
  await sleep(1800);
  check('移除后云端也少一条', rows.filter((r) => r.fp === fp2).length === 0, rows.length);

  console.log('\n[5] 云端失败降级');
  const brokenCloud = { database: { from: () => ({ select() { return this; }, eq() { return this; }, then(res) { return Promise.resolve({ data: null, error: { message: 'network down' } }).then(res); }, insert: () => Promise.resolve({ error: { message: 'x' } }), delete: () => Promise.resolve({ error: { message: 'x' } }) }) } };
  WB.attachCloud(brokenCloud);
  await WB.syncDown('u2');
  check('失败时不抛错、标记本地可用', WB.syncStatus().enabled === false);
  check('本地数据未受影响', WB.list('u1').length === 1, WB.list('u1').length);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
