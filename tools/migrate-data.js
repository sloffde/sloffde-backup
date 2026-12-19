/*
 * 全量数据迁移：WorkBuddy Cloud PostgreSQL -> CloudBase PostgreSQL。
 * 通过两端 REST API 读写；迁移期间 CloudBase 已临时开放 anon 写入策略，迁移结束会收回。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const mapping = JSON.parse(fs.readFileSync(path.join(ROOT, 'cloudbase', 'migration-mapping.json'), 'utf8'));
const uidMap = new Map(mapping.map(x => [x.oldUid, x.newUid]));
const emailMap = new Map(mapping.map(x => [x.oldUid, x.email]));

const WB_ORIGIN = 'https://study-resources-96400.app.workbuddy.host';
const WB_KEY = 'wbpk_dNZqkNCAbXdS7Matxmc6KX_sHNk5Q0YeCflZkCdAC91B6oOq52qs5a2';
const CB_ENV = 'bright-mongoose-d4frw1veb46b44c5';
const CB_KEY = 'eyJhbGciOiJSUzI1NiIsImtpZCI6Ijc4OWFjOGJlLThmNjQtNDVjMS1iNTllLWRlMzFmMzJlMGYwOCJ9.eyJpc3MiOiJodHRwczovL2JyaWdodC1tb25nb29zZS1kNGZydzF2ZWI0NmI0NGM1LmFwLXNoYW5naGFpLnRjYi1hcGkudGVuY2VudGNsb3VkYXBpLmNvbSIsInN1YiI6ImFub24iLCJhdWQiOiJicmlnaHQtbW9uZ29vc2UtZDRmcncxdmViNDZiNDRjNSIsImV4cCI6NDEwMTM3Mjk0MiwiaWF0IjoxNzk3Njg5NzQyLCJub25jZSI6Ii1DVDMyTmw4VC1XNzJvQ1Z3SmVYN1EiLCJhdF9oYXNoIjoiLUNUMzJObDhULVc3Mm9DVndKZVg3USIsIm5hbWUiOiJBbm9ueW1vdXMiLCJzY29wZSI6ImFub255bW91cyIsInByb2plY3RfaWQiOiJicmlnaHQtbW9uZ29vc2UtZDRmcncxdmViNDZiNDRjNSIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJyb2xlIjoiYW5vbiIsImlzX2Fub255bW91cyI6dHJ1ZSwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiYW5vbnltb3VzIiwicHJvdmlkZXJzIjpbImFub255bW91cyJdfSwidXNlcl9tZXRhZGF0YSI6eyJuYW1lIjoiQW5vbnltb3VzIn0sInVzZXJfdHlwZSI6IiIsImNsaWVudF90eXBlIjoiY2xpZW50X3VzZXIiLCJpc19zeXN0ZW1fYWRtaW4iOmZhbHNlfQ.jlERld-oor5le_XWRCk1EJEn8vAyIUSmOHBdhwSeMXaNthfEseexrxHsCJsd8QkZeQ_vcRZtHugTTn7ibBmtYgmgeQWobv8EsKNw2bnqwH2XiByf97hwO1JPmV04G_ahbf397sXYBmjvfvp4g3Tih6Xu3RfhDB9QqzBUvAVPIm2sCp6btSKbe-UdsyJPfL2EcJYZPSLeg8xKWHP_FgfJyE0nahk5RSTq-lCtHNa4cGTKU1NrU14EdFRw1n9mMOuq0HDjxXBK_OxGSZQCa9hwsklwVXeqXYkUKFJFpZPHBmC2B8C2xC27Xrm00I-Cqy0jaoRYs6Md0bGXYgbJIQC_sA';

const TABLES = [
  'subjects', 'categories', 'folders', 'resources', 'roles', 'admins', 'profiles',
  'announcements', 'friend_links', 'feedbacks', 'quiz_banks', 'wrongbook_items',
  'private_files', 'upload_logs', 'quota_requests', 'favorite_groups', 'favorites',
  'quiz_proposals', 'notifications', 'site_visits'
];

const USER_COLS = {
  admins: ['user_id'], announcements: ['owner_id'], feedbacks: ['user_id'],
  folders: ['owner_id'], friend_links: ['owner_id'], notifications: ['user_id', 'created_by'],
  private_files: ['owner_id', 'reviewed_by'], profiles: ['user_id'],
  quiz_banks: ['owner_id'], quiz_proposals: ['proposer_id', 'reviewed_by'],
  quota_requests: ['user_id', 'reviewed_by'], resources: ['owner_id'],
  roles: ['user_id'], site_visits: ['user_id'], upload_logs: ['user_id'],
  wrongbook_items: ['user_id'], favorite_groups: ['user_id'], favorites: ['user_id']
};

function replaceUid(v) {
  const s = String(v == null ? '' : v);
  return uidMap.has(s) ? uidMap.get(s) : s;
}

function transform(table, row) {
  const out = { ...row };
  for (const col of USER_COLS[table] || []) {
    if (out[col] != null) out[col] = replaceUid(out[col]);
  }
  // 文件归属目录改到新 UID，配合 CloudBase 存储 RLS
  for (const col of ['file_path']) {
    if (typeof out[col] === 'string') {
      out[col] = out[col].replace(/^shared\/(\d+)\//, (m, old) => `shared/${replaceUid(old)}/`);
    }
  }
  if (table === 'profiles' || table === 'roles' || table === 'admins' || table === 'site_visits') {
    const old = Object.keys(uidMap).find(k => uidMap.get(k) === out.user_id);
    if (old && emailMap.has(old)) out.email = emailMap.get(old);
  }
  return out;
}

async function fetchJson(url, opts) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, opts);
    const text = await res.text();
    if (res.ok) { try { return JSON.parse(text); } catch { return text; } }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise(r => setTimeout(r, 1500 * attempt)); continue; }
    throw new Error(`${res.status} ${url}: ${text.slice(0, 300)}`);
  }
}

async function main() {
  fs.mkdirSync(path.join(ROOT, 'cloudbase', 'export'), { recursive: true });
  let total = 0;
  for (const table of TABLES) {
    const wbUrl = `${WB_ORIGIN}/.cloud/database/rest/${table}?select=*`;
    const rows = await fetchJson(wbUrl, { headers: { Origin: WB_ORIGIN, 'x-wb-webapp-access-key': WB_KEY } });
    if (!Array.isArray(rows)) throw new Error(table + ': 非法返回 ' + JSON.stringify(rows).slice(0, 200));
    fs.writeFileSync(path.join(ROOT, 'cloudbase', 'export', table + '.json'), JSON.stringify(rows, null, 2));
    const transformed = rows.map(r => transform(table, r));
    const cbUrl = `https://${CB_ENV}.api.tcloudbasegateway.com/v1/rdb/rest/${table}`;
    for (let i = 0; i < transformed.length; i += 100) {
      const batch = transformed.slice(i, i + 100);
      await fetchJson(cbUrl, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + CB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(batch)
      });
    }
    total += transformed.length;
    console.log(table.padEnd(18), rows.length, 'rows');
  }
  console.log('TOTAL', total, 'rows migrated');
}

main().catch(e => { console.error('FAILED', e.message); process.exit(1); });
