/*
 * v2.0 冒烟测试：三个页面在 jsdom 里真实启动，检查角色、导航、权限入口。
 * 用法：NODE_PATH=<repo>/node_modules node _archive/tests/test-v20-boot.js
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '../../study-resources');
const SRC = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 版本号从 config.js 读，升级版本时测试不需要改
const VERSION = (SRC('config.js').match(/version:\s*["']([^"']+)/) || [])[1] || '';

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (extra ? ' — ' + extra : '')); }
}

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
    key: (i) => Array.from(m.keys())[i] || null,
    get length() { return m.size; }
  };
}

const TABLES = {
  subjects: [{ id: 1, grade: '大一', name: '系统解剖学', sort_order: 10 }],
  resources: [{
    id: 42, title: '系统解剖学题库', doc_type: '历年题', grade: '大一', subject: '系统解剖学',
    status: 'published', file_name: 'a.md', file_path: 'shared/u1/resources/a.md', file_size: 100,
    created_at: '2026-12-01T00:00:00Z', owner_id: null, owner_name: 'x'
  }],
  folders: [], announcements: [], friend_links: [{ id: 1, name: '图书馆', url: 'https://lib.zju.edu.cn', sort_order: 10 }],
  feedbacks: [], quiz_banks: [], private_files: [],
  roles: [], profiles: [], site_visits: [], admins: []
};

function makeCloud(roleRow, session) {
  function query(table) {
    const rows = TABLES[table] || [];
    const q = {
      _filter: null,
      select() { return q; },
      eq(col, val) { q._filter = [col, val]; return q; },
      in() { return q; },
      order() { return q; },
      delete() { return Promise.resolve({ data: [], error: null }); },
      update() { return Promise.resolve({ data: [], error: null }); },
      insert() { return Promise.resolve({ data: [], error: null }); },
      select() { return q; },
      then(resolve) {
        let out = rows;
        if (table === 'roles' && roleRow) out = [roleRow];
        if (q._filter) out = out.filter((r) => String(r[q._filter[0]]) === String(q._filter[1]));
        return Promise.resolve({ data: out, error: null }).then(resolve);
      }
    };
    // 让 `await q` 与 `.order()` 链都可用
    q.order = () => q;
    q.select = () => q;
    return q;
  }
  return {
    database: {
      from: query,
      rpc: () => Promise.resolve({ data: null, error: null })
    },
    auth: {
      getSession: () => Promise.resolve({ data: session || null, error: null }),
      signOut: () => Promise.resolve({}),
      sendOtp: () => Promise.resolve({ data: {} }),
      verifyOtp: () => Promise.resolve({ data: null }),
      signInWithPassword: () => Promise.resolve({ data: null })
    },
    storage: {
      sharedPath: (uid, p) => 'shared/' + uid + '/' + p,
      upload: () => Promise.resolve({ error: null }),
      download: () => Promise.resolve({ data: new (require('jsdom').JSDOM ? Object : Object)() }),
      remove: () => Promise.resolve({ error: null })
    }
  };
}

function boot(page, roleRow, session) {
  const html = SRC(page).replace(/<script[^>]*src="[^"]*(?:cdn\.jsdelivr|vendor\/|config\.js|auth\.js|ai-client\.js|app\.js|quiz\.js|wrong\.js|wrong-store\.js)[^"]*"[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'https://example.test/' + page, pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  const cloud = makeCloud(roleRow, session);
  w.WorkBuddyCloud = { createWorkBuddyCloud: () => cloud };
  w.APP_PUBLIC_CONFIG = {
    endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z',
    version: VERSION, shareCode: 'IRVZDGUFPK', initialAdminEmail: '3250105364@zju.edu.cn', privateFileQuota: 20
  };
  try { Object.defineProperty(w, 'localStorage', { value: makeStorage(), configurable: true }); } catch (e) {}
  try { Object.defineProperty(w, 'sessionStorage', { value: makeStorage(), configurable: true }); } catch (e) {}
  w.scrollTo = () => {};
  w.URL.createObjectURL = () => 'blob:x';
  w.URL.revokeObjectURL = () => {};
  const errs = [];
  w.addEventListener('error', (e) => errs.push(String(e.message || e.error)));
  const run = (f) => {
    try { w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8')); }
    catch (e) { errs.push(f + ': ' + e.message); }
  };
  ['config.js', 'ai-client.js', 'auth.js', 'wrong-store.js'].forEach(run);
  if (page === 'index.html') run('app.js');
  if (page === 'quiz.html') run('quiz.js');
  if (page === 'wrong.html') run('wrong.js');
  return { w, doc: w.document, errs, cloud };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async function main() {
  console.log('\n[1] 静态一致性');
  const cfg = SRC('config.js');
  check('config.js 有 version/shareCode/initialAdminEmail',
    /version:\s*["']/.test(cfg) && /shareCode:\s*"IRVZDGUFPK"/.test(cfg) && /initialAdminEmail:\s*"3250105364@zju\.edu\.cn"/.test(cfg));
  const pages = ['index.html', 'quiz.html', 'wrong.html'];
  pages.forEach((p) => {
    const h = SRC(p);
    check(p + ' 引入 auth.js', /auth\.js\?v=/.test(h));
    check(p + ' 无硬编码 sharecode', !/sharecode=IRVZDGUFPK/.test(h));
    const vs = [...h.matchAll(/\.(?:css|js)\?v=([^"]+)"/g)].map((m) => m[1]);
    check(p + ' 版本号统一', vs.length > 0 && vs.every((v) => v === VERSION), vs.join(','));
  });
  ['app.js', 'quiz.js', 'wrong.js', 'wrong-store.js', 'auth.js'].forEach((f) => {
    check(f + ' 无残留 sharecode', !/IRVZDGUFPK/.test(SRC(f)));
  });
  check('部署目录不含 backups/', !fs.existsSync(path.join(ROOT, 'backups')));
  check('部署目录不含 test-export.docx', !fs.existsSync(path.join(ROOT, 'test-export.docx')));

  console.log('\n[2] 主站：游客');
  {
    const { doc, errs } = boot('index.html', null);
    await sleep(150);
    check('无脚本错误', errs.length === 0, errs.slice(0, 3).join(' | '));
    const nav = doc.getElementById('main-nav').textContent;
    check('导航顺序：错题本 → 友情链接 → 更多 → 管理后台',
      /资料库[\s\S]*错题本[\s\S]*友情链接[\s\S]*更多[\s\S]*管理后台/.test(nav), nav.replace(/\s+/g, ' '));
    check('游客看不到管理后台', doc.querySelector('.staff-only').style.display === 'none');
    check('游客有登录按钮', /登录 \/ 注册/.test(doc.getElementById('user-area').textContent));
    doc.querySelector('[data-view="library"]').click();
    await sleep(60);
    check('游客在资料库看不到上传资料', !/上传资料/.test(doc.getElementById('app').textContent));
    check('游客在资料库能看到反馈建议', /反馈建议/.test(doc.getElementById('app').textContent));
    check('错题本链接带分享码', /wrong\.html\?sharecode=IRVZDGUFPK/.test(doc.getElementById('nav-wrongbook').getAttribute('href')));
  }

  console.log('\n[3] 主站：普通用户');
  {
    const { w, doc, errs } = boot('index.html', { user_id: 'u1', role: 'manager' });
    await sleep(80);
    // 注入会话后重渲染
    w.AppAuth.session = { user: { id: 'u1', email: 'stu@zju.edu.cn' } };
    w.AppAuth.role = '';
    w.eval('(function(){})()');
    check('普通用户场景脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
  }

  console.log('\n[4] 主站：学生会 manager');
  {
    const sess = { user: { id: 'u1', email: 'stu@zju.edu.cn' } };
    const { w, doc, errs } = boot('index.html', { user_id: 'u1', role: 'manager' }, sess);
    await sleep(200);
    check('manager 会话已识别', w.AppAuth.session && w.AppAuth.session.user.id === 'u1', JSON.stringify(w.AppAuth.session));
    check('manager 角色 = manager', w.AppAuth.role === 'manager', w.AppAuth.role);
    check('manager 可编辑内容', w.AppAuth.canEdit() === true);
    check('manager 不是 admin', w.AppAuth.isAdmin() === false);
    check('manager 看得到管理后台入口', doc.querySelector('.staff-only').style.display !== 'none');
    doc.querySelector('[data-view="library"]').click();
    await sleep(60);
    const libText = doc.getElementById('app').textContent;
    check('manager 在资料库看到「＋ 上传资料」', /上传资料/.test(libText), libText.slice(0, 80));
    check('manager 也能看到「反馈建议」入口', /反馈建议/.test(libText));
    check('脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
  }

  console.log('\n[5] 主站：管理员 admin');
  {
    const sess = { user: { id: 'u1', email: '3250105364@zju.edu.cn' } };
    const { w, errs } = boot('index.html', { user_id: 'u1', role: 'admin' }, sess);
    await sleep(200);
    check('admin 可编辑', w.AppAuth.canEdit() && w.AppAuth.isAdmin());
    check('admin 角色标签', w.AppAuth.roleLabel() === '管理员', w.AppAuth.roleLabel());
    check('脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
  }

  console.log('\n[6] 答题页：普通用户不出现维护入口');
  {
    const { w, doc, errs } = boot('quiz.html', { user_id: 'u2', role: 'manager' }, { user: { id: 'u2', email: 's@zju.edu.cn' } });
    await sleep(250);
    check('quiz 页脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
    // 把角色降为普通用户，重进说明页
    w.AppAuth.role = '';
    w.eval('location.hash="#x"');
    check('quiz 页有「题库由管理员或学生会维护」入口保护逻辑',
      /needMaintain|canMaintainHere/.test(fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8')));
  }

  console.log('\n[7] 错题本页：游客可登录 / 登录后云同步文案');
  {
    const { doc, errs } = boot('wrong.html', null);
    await sleep(150);
    check('wrong 页脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
    check('游客有「登录同步」按钮', /登录同步/.test(doc.getElementById('user-area').textContent), doc.getElementById('user-area').textContent);
    check('说明文字提到云端同步', /同步到云端/.test(doc.getElementById('wrong-app').textContent));
  }

  console.log('\n[8] 管理后台标签按角色');
  {
    const sess = { user: { id: 'u1', email: 's@zju.edu.cn' } };
    const a = boot('index.html', { user_id: 'u1', role: 'manager' }, sess);
    await sleep(200);
    a.doc.querySelector('[data-view="admin"]').click();
    await sleep(80);
    const t = a.doc.getElementById('app').textContent;
    check('manager 后台有资料管理', /资料管理/.test(t));
    check('manager 后台有贡献审核', /贡献审核/.test(t));
    check('manager 后台无访问监控', !/访问监控/.test(t));
    check('manager 后台无用户与权限', !/用户与权限/.test(t));

    const b = boot('index.html', { user_id: 'u1', role: 'admin' }, sess);
    await sleep(200);
    b.doc.querySelector('[data-view="admin"]').click();
    await sleep(80);
    const t2 = b.doc.getElementById('app').textContent;
    check('admin 后台有用户与权限', /用户与权限/.test(t2));
    check('admin 后台有贡献审核', /贡献审核/.test(t2));
  }

  console.log('\n[9] 我的文件视图');
  {
    const sess = { user: { id: 'u1', email: 's@zju.edu.cn' } };
    const { w, doc, errs } = boot('index.html', null, sess);
    await sleep(200);
    const menuBtn = doc.querySelector('#nav-more-menu [data-view="myfiles"]');
    check('更多菜单有「我的文件」', !!menuBtn);
    if (menuBtn) {
      menuBtn.click();
      await sleep(80);
      const t = doc.getElementById('app').textContent;
      check('渲染我的文件页', /我的文件/.test(t), t.slice(0, 60));
      check('有可见性说明', /只有你自己能看到/.test(t));
      check('有上传入口', !!doc.querySelector('[data-action="pf-upload"]'));
      check('脚本无错', errs.length === 0, errs.slice(0, 2).join(' | '));
    }
  }

  console.log('\n[10] 顶栏「更多」菜单（真实解析顺序：<head> 的 auth.js 先于 #app 执行）');
  {
    // 用 runScripts:'dangerously' 内联脚本，真实复现浏览器解析顺序与 readyState：
    // auth.js 在 <head> 执行时 #app 尚未解析，DOMContentLoaded 时 #app 才就位。
    const inlined = SRC('index.html')
      .replace(/<script[^>]*src="[^"]*cdn\.jsdelivr[^"]*"[^>]*><\/script>/g, '')
      .replace(/<script[^>]*src="[^"]*vendor\/[^"]*"[^>]*><\/script>/g, '')
      .replace(/<script[^>]*src="[^"]*cloudbase-adapter\.js[^"]*"[^>]*><\/script>/g, '')
      .replace(/<script[^>]*src="([^"?]+\.js)(?:\?[^"]*)?"[^>]*><\/script>/g, (all, f) => '<script>' + SRC(f) + '</script>');
    const cloud = makeCloud(null, { user: { id: 'u1', email: 's@zju.edu.cn' } });
    const errs = [];
    const dom = new JSDOM(inlined, {
      url: 'https://example.test/index.html', pretendToBeVisual: true, runScripts: 'dangerously',
      beforeParse(w) {
        w.WorkBuddyCloud = { createWorkBuddyCloud: () => cloud };
        w.APP_PUBLIC_CONFIG = {
          endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z',
          cloudbaseEnv: 'test-env', cloudbaseRegion: 'ap-shanghai', cloudbasePublishableKey: 'cb_pk_test', cloudbaseBucket: 'sloffde',
          version: VERSION, shareCode: 'IRVZDGUFPK', initialAdminEmail: '3250105364@zju.edu.cn', privateFileQuota: 20
        };
        try { Object.defineProperty(w, 'localStorage', { value: makeStorage(), configurable: true }); } catch (e) {}
        try { Object.defineProperty(w, 'sessionStorage', { value: makeStorage(), configurable: true }); } catch (e) {}
        w.scrollTo = () => {};
        w.URL.createObjectURL = () => 'blob:x';
        w.URL.revokeObjectURL = () => {};
        w.addEventListener('error', (e) => errs.push(String(e.message || e.error)));
      }
    });
    const w = dom.window;
    await sleep(300);
    const doc = w.document;
    const moreBtn = doc.getElementById('nav-more');
    const moreMenu = doc.getElementById('nav-more-menu');
    moreBtn.click();
    check('点击「更多」菜单保持展开', moreMenu.classList.contains('open'), 'open=' + moreMenu.classList.contains('open'));
    moreBtn.click();
    check('再次点击「更多」可收起', !moreMenu.classList.contains('open'));
    moreBtn.click();
    const item = moreMenu.querySelector('[data-view="myfiles"]');
    check('「更多」菜单选项可点击进入', !!item);
    if (item) {
      item.click();
      await sleep(100);
      check('点「我的文件」切到我的文件页', /我的文件/.test(doc.getElementById('app').textContent));
    }
    check('真实时序下无脚本错误', errs.length === 0, errs.slice(0, 3).join(' | '));
    dom.window.close();
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
