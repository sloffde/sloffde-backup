// 用 jsdom 真正跑一遍 index.html + app.js，验证上传入口、访问监控、用户管理、权限显示
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

const NOW = new Date().toISOString();

const RES = {
  id: '11', owner_id: 'u1', owner_name: '管理员A', title: '2024 期末试卷',
  doc_type: '历年题', grade: '大一', subject: '系统解剖学', academic_year: '2024',
  semester: '期末', file_name: 'a.docx', file_path: 'p/a.docx', file_size: 2048,
  status: 'published', review_status: '已审核', created_at: NOW, tags: '骨学'
};

function makeCloud(opt) {
  const tables = Object.assign({
    subjects: [{ id: 1, grade: '大一', name: '系统解剖学', sort_order: 1 }],
    resources: [RES],
    announcements: [],
    admins: [{ user_id: 'u1', email: 'admin@example.com', created_at: NOW }],
    profiles: [{ user_id: 'u2', email: 'user@example.com', display_name: '', first_seen_at: NOW, last_seen_at: NOW }],
    site_visits: []
  }, opt.tables || {});
  opt.calls = opt.calls || [];
  function from(name) {
    const chain = {
      select() { return chain; }, order() { return chain; }, eq() { return chain; }, limit() { return chain; },
      insert(rows) { opt.calls.push({ op: 'insert', table: name, rows: rows }); return chain; },
      update(payload) { opt.calls.push({ op: 'update', table: name, payload: payload }); return chain; },
      delete() { opt.calls.push({ op: 'delete', table: name }); return chain; },
      then(res) { return Promise.resolve({ data: tables[name] || [], error: null }).then(res); }
    };
    return chain;
  }
  return {
    auth: {
      getSession: async () => ({ data: opt.session || null }),
      signOut: async () => ({}),
      signInWithPassword: async () => ({ data: opt.session }),
      sendOtp: async () => ({ data: { verificationId: 'v', isExistingUser: false } }),
      verifyOtp: async () => ({ data: opt.session })
    },
    database: {
      from: from,
      rpc: async function (name) {
        if (name === 'visit_stats') {
          return {
            data: {
              pvToday: 12, uvToday: 7, userToday: 3, pvTotal: 456, uvTotal: 88,
              days: [{ day: '11-24', pv: 3 }, { day: '11-25', pv: 8 }, { day: '11-26', pv: 0 },
              { day: '11-27', pv: 15 }, { day: '11-28', pv: 9 }, { day: '11-29', pv: 21 }, { day: '11-30', pv: 12 }]
            }, error: null
          };
        }
        if (name === 'recent_visits') {
          return {
            data: [{
              id: 1, visitor_id: 'v1', user_id: 'u1', email: 'admin@example.com', path: 'papers',
              user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0', created_at: NOW
            }, {
              id: 2, visitor_id: 'v2', user_id: null, email: null, path: 'notes',
              user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) MicroMessenger/8.0', created_at: NOW
            }], error: null
          };
        }
        return { data: null, error: null };
      }
    },
    storage: {
      sharedPath: (uid, p) => 'shared/' + uid + '/' + p,
      upload: async () => ({}),
      remove: async () => ({}),
      download: async () => ({ data: {} })
    }
  };
}

const wait = (ms) => new Promise(r => setTimeout(r, ms || 60));

async function boot(session, extraTables) {
  const opt = { session: session, tables: extraTables || {} };
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    url: 'https://study-resources-96400.app.workbuddy.host/',
    pretendToBeVisual: true
  });
  const w = dom.window;
  w.WorkBuddyCloud = { createWorkBuddyCloud: () => makeCloud(opt) };
  w.APP_PUBLIC_CONFIG = { endpoint: 'https://x', oauthRelayBaseUrl: 'https://y', publishableKey: 'z' };
  w.confirm = () => true;
  w.alert = () => {};
  try { w.eval(appJs); } catch (e) { console.log('!! app.js 执行异常:', e.message); }
  await wait(120);
  return { w: w, opt: opt };
}

function click(w, sel, index) {
  const els = w.document.querySelectorAll(sel);
  const el = els[index || 0];
  if (!el) return false;
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  return true;
}

let pass = 0, total = 0;
function check(name, ok, detail) {
  total++; if (ok) pass++;
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail && !ok ? '  -> ' + detail : ''));
}

(async function () {
  const ADMIN = { user: { id: 'u1', email: 'admin@example.com', name: '' } };
  const USER2 = { user: { id: 'u2', email: 'user@example.com', name: '' } };

  // ---------- 场景 1：管理员 ----------
  const a = await boot(ADMIN);
  const aw = a.w;
  const navAdmin = aw.document.querySelector('[data-view="admin"]');
  check('管理员能看到「管理后台」入口', navAdmin && navAdmin.style.display !== 'none');

  click(aw, '[data-action="go"][data-view="admin"]');
  await wait(80);
  const adminHtml = aw.document.getElementById('app').innerHTML;
  check('后台出现「访问监控」「用户管理」标签', adminHtml.includes('访问监控') && adminHtml.includes('用户管理'));
  check('资料表格显示上传者列', adminHtml.includes('上传者') && adminHtml.includes('管理员A'));

  click(aw, '[data-action="admin-tab"][data-tab="visits"]');
  await wait(120);
  const visitsHtml = aw.document.getElementById('app').innerHTML;
  check('访问监控显示今日 PV', visitsHtml.includes('今日浏览') && visitsHtml.includes('12'));
  check('访问监控显示累计与趋势', visitsHtml.includes('456') && visitsHtml.includes('近 7 天浏览趋势'));
  check('最近访问列出登录与未登录访客', visitsHtml.includes('admin@example.com') && visitsHtml.includes('未登录访客'));
  check('设备信息解析', visitsHtml.includes('Windows') && visitsHtml.includes('微信'));

  click(aw, '[data-action="admin-tab"][data-tab="users"]');
  await wait(80);
  const usersHtml = aw.document.getElementById('app').innerHTML;
  check('用户列表显示其他账号与邮箱', usersHtml.includes('user@example.com'));
  check('普通用户显示「设为管理员」', usersHtml.includes('设为管理员'));
  check('自己是「当前登录账号」而非可取消', usersHtml.includes('当前登录账号'));

  // 点「设为管理员」→ 应写入 admins
  const before = a.opt.calls.length;
  click(aw, '[data-action="set-admin"]');
  await wait(90);
  const setCall = a.opt.calls.slice(before).filter(c => c.op === 'insert' && c.table === 'admins')[0];
  check('设为管理员会写入 admins 表', !!setCall && String(setCall.rows.user_id) === 'u2', JSON.stringify(a.opt.calls.slice(before)));

  // 取消管理员（另一位管理员 u2 已在 admins 中）
  const a2 = await boot(ADMIN, { admins: [{ user_id: 'u1', email: 'admin@example.com', created_at: NOW }, { user_id: 'u2', email: 'user@example.com', created_at: NOW }] });
  click(a2.w, '[data-action="go"][data-view="admin"]');
  await wait(80);
  click(a2.w, '[data-action="admin-tab"][data-tab="users"]');
  await wait(80);
  const usersHtml2 = a2.w.document.getElementById('app').innerHTML;
  check('另一位管理员显示「取消管理员」', usersHtml2.includes('取消管理员'));
  click(a2.w, '[data-action="unset-admin"]');
  await wait(80);
  const delCall = a2.opt.calls.filter(c => c.op === 'delete' && c.table === 'admins')[0];
  check('取消管理员会删除 admins 记录', !!delCall, JSON.stringify(a2.opt.calls));

  // ---------- 场景 2：普通登录用户 ----------
  const b = await boot(USER2);
  const bw = b.w;
  const navAdmin2 = bw.document.querySelector('[data-view="admin"]');
  check('普通用户看不到「管理后台」', navAdmin2 && navAdmin2.style.display === 'none');

  click(bw, '[data-action="go"][data-view="papers"]');
  await wait(80);
  const listHtml = bw.document.getElementById('app').innerHTML;
  check('登录用户资料页有「＋ 上传资料」', listHtml.includes('＋ 上传资料'));
  check('别人的资料不显示编辑/删除', !listHtml.includes('data-action="edit-resource"') && !listHtml.includes('data-action="delete-resource"'));

  // 上传表单：非管理员不出现「可见状态」「审核状态」
  click(bw, '[data-action="new-resource"]');
  await wait(60);
  const modalHtml = bw.document.getElementById('modal-root').innerHTML;
  check('普通用户上传表单隐藏可见状态/审核状态', modalHtml.includes('上传后立即公开') && !modalHtml.includes('name="status"'));

  // ---------- 场景 3：未登录访客 ----------
  const c = await boot(null);
  const cw = c.w;
  click(cw, '[data-action="go"][data-view="library"]');
  await wait(80);
  const anonHtml = cw.document.getElementById('app').innerHTML;
  check('未登录显示「登录后上传资料」', anonHtml.includes('登录后上传资料'));
  check('未登录看不到任何编辑按钮', !anonHtml.includes('data-action="edit-resource"'));
  check('未登录仍可预览/下载', anonHtml.includes('data-action="preview"') && anonHtml.includes('data-action="download"'));

  // 点击上传按钮应弹出登录框
  click(cw, '[data-action="login"][data-view], [data-action="login"]');
  await wait(60);
  check('未登录点上传会弹出登录框', cw.document.getElementById('modal-root').innerHTML.includes('账号登录'));

  // ---------- 场景 4：用户编辑自己上传的资料 ----------
  const own = Object.assign({}, RES, { owner_id: 'u2', owner_name: '学生B', id: '22', title: '我传的笔记', doc_type: '学习笔记' });
  const d = await boot(USER2, { resources: [own] });
  const dw = d.w;
  click(dw, '[data-action="go"][data-view="notes"]');
  await wait(80);
  const ownHtml = dw.document.getElementById('app').innerHTML;
  check('自己能编辑自己上传的资料', ownHtml.includes('data-action="edit-resource"'));
  click(dw, '[data-action="edit-resource"]');
  await wait(60);
  const editModal = dw.document.getElementById('modal-root').innerHTML;
  check('编辑弹窗带原资料信息', editModal.includes('编辑资料') && editModal.includes('我传的笔记'));
  const form = dw.document.querySelector('form[data-form="resource"]');
  if (form) {
    form.querySelector('[name="title"]').value = '我传的笔记（已更新）';
    form.dispatchEvent(new dw.Event('submit', { bubbles: true, cancelable: true }));
    await wait(90);
  }
  const upd = d.opt.calls.filter(c => c.op === 'update' && c.table === 'resources')[0];
  check('提交编辑会 UPDATE 并保持公开状态', !!upd && upd.payload.title === '我传的笔记（已更新）' && upd.payload.status === 'published',
    JSON.stringify(d.opt.calls));

  console.log('\n通过 ' + pass + '/' + total);
  process.exit(pass === total ? 0 : 1);
})();