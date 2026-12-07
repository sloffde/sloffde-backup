/*
 * 生成「我的文件」「贡献审核」静态预览页，便于截图核对排版。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.resolve(__dirname, '../../study-resources');

function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const PRIVATE = [
  { id: 1, owner_id: 'u1', title: '2024 秋 系统解剖学 期末真题', file_name: 'anatomy-2024.docx', file_path: 'shared/u1/private/a.docx', file_size: 524288, doc_type: '历年题', grade: '大一', subject: '系统解剖学', share_status: 'private', created_at: '2026-12-05T10:00:00Z', description: '含答案，已脱敏' },
  { id: 2, owner_id: 'u1', title: '生理学 循环系统 笔记', file_name: 'circulation.md', file_path: 'shared/u1/private/b.md', file_size: 18432, doc_type: '学习笔记', grade: '大二', subject: '生理学', share_status: 'pending', created_at: '2026-12-04T10:00:00Z' },
  { id: 3, owner_id: 'u1', title: '病理学 肿瘤总论', file_name: 'tumor.pdf', file_path: 'shared/u1/private/c.pdf', file_size: 1048576, doc_type: '学习笔记', grade: '大三', subject: '病理学', share_status: 'approved', created_at: '2026-12-02T10:00:00Z', resource_id: 88 },
  { id: 4, owner_id: 'u1', title: '药理学 期中复习', file_name: 'pharm.pdf', file_path: 'shared/u1/private/d.pdf', file_size: 204800, doc_type: '其他资料', grade: '大二', subject: '药理学', share_status: 'rejected', created_at: '2026-12-01T10:00:00Z', review_note: '文件里有老师姓名，请脱敏后再提交' }
];

const TABLES = {
  subjects: [{ id: 1, grade: '大一', name: '系统解剖学', sort_order: 10 }],
  resources: [{ id: 88, title: '病理学 肿瘤总论', doc_type: '学习笔记', grade: '大三', subject: '病理学', status: 'published', file_name: 'tumor.pdf', file_path: 'x', file_size: 1, created_at: '2026-12-02T00:00:00Z' }],
  folders: [], announcements: [], friend_links: [], feedbacks: [], quiz_banks: [], profiles: [], roles: [{ user_id: 'u1', role: 'manager' }], site_visits: [], private_files: PRIVATE
};

const cloud = {
  database: {
    from(table) {
      let eq = null, inList = null;
      const q = {
        select() { return q; }, order() { return q; },
        eq(c, v) { eq = [c, v]; return q; },
        in(c, vs) { inList = [c, vs]; return q; },
        insert() { return Promise.resolve({ data: [], error: null }); },
        update() { return Promise.resolve({ data: [], error: null }); },
        delete() { return Promise.resolve({ data: [], error: null }); },
        then(res) {
          let out = (TABLES[table] || []).slice();
          if (eq) out = out.filter((r) => String(r[eq[0]]) === String(eq[1]));
          if (inList) out = out.filter((r) => inList[1].map(String).includes(String(r[inList[0]])));
          return Promise.resolve({ data: out, error: null }).then(res);
        }
      };
      return q;
    },
    rpc: () => Promise.resolve({ data: null, error: null })
  },
  auth: { getSession: () => Promise.resolve({ data: { user: { id: 'u1', email: 'student@zju.edu.cn' } }, error: null }), signOut: () => Promise.resolve({}) },
  storage: { sharedPath: (u, p) => 'shared/' + u + '/' + p, upload: () => Promise.resolve({}), download: () => Promise.resolve({ data: null }), remove: () => Promise.resolve({}) }
};

function build(role, view, out) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    .replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '')
    .replace(/<link rel="stylesheet" href="styles\.css[^"]*" \/>/, '<link rel="stylesheet" href="../../study-resources/styles.css" />');
  const dom = new JSDOM(html, { url: 'https://example.test/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.WorkBuddyCloud = { createWorkBuddyCloud: () => cloud };
  w.APP_PUBLIC_CONFIG = { endpoint: 'x', oauthRelayBaseUrl: 'y', publishableKey: 'z', version: 'x', shareCode: 'SC', initialAdminEmail: 'a@b.c', privateFileQuota: 20 };
  Object.defineProperty(w, 'localStorage', { value: storage(), configurable: true });
  Object.defineProperty(w, 'sessionStorage', { value: storage(), configurable: true });
  w.scrollTo = () => {};
  ['config.js', 'auth.js', 'wrong-store.js', 'app.js'].forEach((f) => w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  setTimeout(() => {
    if (view === 'myfiles') {
      w.document.querySelector('#nav-more-menu [data-view="myfiles"]').click();
    } else {
      w.document.querySelector('[data-view="admin"]').click();
      setTimeout(() => {
        const tab = w.document.querySelector('[data-tab="review"]');
        if (tab) tab.click();
        fs.writeFileSync(out, '<!DOCTYPE html>' + w.document.documentElement.outerHTML);
        console.log('wrote ' + out);
      }, 120);
      return;
    }
    fs.writeFileSync(out, '<!DOCTYPE html>' + w.document.documentElement.outerHTML);
    console.log('wrote ' + out);
  }, 300);
}

build('manager', 'myfiles', path.join(__dirname, 'preview-myfiles.html'));
build('manager', 'review', path.join(__dirname, 'preview-review.html'));
