/*
 * 文件迁移：WorkBuddy Cloud Storage -> CloudBase PG Storage (pgstore bucket: sloffde)。
 * 迁移前已在 WorkBuddy 临时把 runtime 桶设为 public，并在 CloudBase 临时开放 anon 写入。
 */
global.window = globalThis;
global.self = globalThis;
const mkStore = () => {
  const m = new Map();
  return {
    getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear(),
    key: i => [...m.keys()][i] || null,
    get length() { return m.size; }
  };
};
global.localStorage = mkStore();
global.sessionStorage = mkStore();

const fs = require('fs');
const path = require('path');
const cloudbase = require('./cbsdk/node_modules/@cloudbase/js-sdk');

const ROOT = path.resolve(__dirname, '..');
const mapping = JSON.parse(fs.readFileSync(path.join(ROOT, 'cloudbase', 'migration-mapping.json'), 'utf8'));
const newToOld = new Map(mapping.map(x => [x.newUid, x.oldUid]));
const oldToNew = new Map(mapping.map(x => [x.oldUid, x.newUid]));
const WB_ORIGIN = 'https://study-resources-96400.app.workbuddy.host';
const WB_KEY = 'wbpk_dNZqkNCAbXdS7Matxmc6KX_sHNk5Q0YeCflZkCdAC91B6oOq52qs5a2';
const cfg = fs.readFileSync(path.join(ROOT, 'study-resources', 'config.js'), 'utf8');
const CB_KEY = cfg.split('cloudbasePublishableKey: "')[1].split('"')[0];
const ENV = 'bright-mongoose-d4frw1veb46b44c5';
const BUCKET = 'sloffde';

function guessMime(name) {
  const ext = String(name).split('.').pop().toLowerCase();
  return ({
    pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain;charset=utf-8',
    md: 'text/markdown;charset=utf-8', json: 'application/json'
  })[ext] || 'application/octet-stream';
}

function reversePath(newPath) {
  return String(newPath).replace(/^shared\/(\d+)\//, (m, uid) => `shared/${newToOld.get(uid) || uid}/`);
}

function targetPathOf(oldPath) {
  return String(oldPath).replace(/^shared\/(\d+)\//, (m, uid) => `shared/${oldToNew.get(uid) || uid}/`);
}

async function fetchWithRetry(url, opts, attempts = 3) {
  for (let i = 1; i <= attempts; i++) {
    const res = await fetch(url, opts);
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && i < attempts) { await new Promise(r => setTimeout(r, 1000 * i)); continue; }
    throw new Error(`HTTP ${res.status} ${url.slice(0, 160)}`);
  }
}

async function main() {
  const exportDir = path.join(ROOT, 'cloudbase', 'export');
  const files = new Map();
  for (const name of fs.readdirSync(exportDir)) {
    if (!name.endsWith('.json')) continue;
    const rows = JSON.parse(fs.readFileSync(path.join(exportDir, name), 'utf8'));
    for (const row of rows) {
      for (const key of ['file_path', 'avatar_url']) {
        const p = row && row[key];
        if (typeof p !== 'string' || !p.startsWith('shared/')) continue;
        if (!files.has(p)) files.set(p, { path: p, mime: row.mime_type || row.file_ext || guessMime(p), size: row.file_size || null });
      }
    }
  }
  console.log('files to migrate', files.size);

  const app = cloudbase.init({ env: ENV, region: 'ap-shanghai', accessKey: CB_KEY, auth: { detectSessionInUrl: false } });
  const storage = app.storage.from(BUCKET);
  const log = { total: files.size, ok: 0, failed: [], skipped: 0 };
  const list = [...files.values()];
  const CONCURRENCY = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < list.length) {
      const item = list[cursor++];
      const oldPath = item.path;
      const target = targetPathOf(oldPath);
      try {
        const dl = await fetchWithRetry(`${WB_ORIGIN}/.cloud/storage/object/runtime/${oldPath}`, {
          headers: { Origin: WB_ORIGIN, 'x-wb-webapp-access-key': WB_KEY }
        });
        const buf = Buffer.from(await dl.arrayBuffer());
        const mime = item.mime && String(item.mime).includes('/') ? String(item.mime) : guessMime(item.path);
        const up = await storage.upload(target, new Blob([buf], { type: mime }), { contentType: mime, upsert: true });
        if (up.error) throw new Error('upload: ' + up.error.message);
        if (target !== oldPath) {
          try { await storage.remove([oldPath]); } catch (e2) { /* 旧路径清理失败不影响新路径 */ }
        }
        if (item.size && buf.length !== Number(item.size)) log.sizeWarnings = (log.sizeWarnings || 0) + 1;
        log.ok++;
        if (log.ok % 25 === 0) console.log('progress', log.ok, '/', files.size);
      } catch (e) {
        log.failed.push({ path: target, oldPath, error: e.message });
        console.log('FAIL', target, e.message);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  fs.writeFileSync(path.join(ROOT, 'cloudbase', 'file-migration-log.json'), JSON.stringify(log, null, 2));
  console.log('DONE ok=', log.ok, 'failed=', log.failed.length, 'skipped=', log.skipped);
  process.exit(log.failed.length ? 1 : 0);
}

main().catch(e => { console.error('FAILED', e.message); process.exit(1); });
