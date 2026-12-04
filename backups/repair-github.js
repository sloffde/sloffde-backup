// 修复：找出本地有、远端没有的文件，逐个 GET+PUT 补传（不用目录缓存）
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OWNER = 'ssbys', REPO = 'sloffde-backup', BRANCH = 'main';
const MSG = 'Backup: SLOFFDE full site v1.6 (source, history, tests, previews)';

const out = execFileSync('git', ['credential', 'fill'], {
  input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore']
});
const TOKEN = out.match(/^password=(.+)$/m)[1].trim();
const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents`;

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/vnd.github+json',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { ok: res.ok, status: res.status, data };
}

(async function main() {
  // 远端文件集合
  const treeRes = await api('GET', `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${BRANCH}?recursive=1`);
  const remote = new Set((treeRes.data.tree || []).filter(x => x.type === 'blob').map(x => x.path));
  const local = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').map(s => s.trim()).filter(Boolean);
  const missing = local.filter(f => !remote.has(f));
  console.log(`远端 ${remote.size} / 本地 ${local.length} / 缺失 ${missing.length}`);

  let ok = 0, fail = 0;
  for (const rel of missing) {
    const content = fs.readFileSync(path.join(ROOT, rel)).toString('base64');
    const body = { message: MSG, content, branch: BRANCH };
    // 逐个 GET 确认是否存在（可能被并发漏掉但实际已建）
    const cur = await api('GET', `${API}/${encodeURI(rel)}?ref=${BRANCH}`);
    if (cur.ok && cur.data && cur.data.sha) body.sha = cur.data.sha;
    const r = await api('PUT', `${API}/${encodeURI(rel)}`, body);
    if (r.ok) { ok++; console.log(`  ✓ ${rel}`); }
    else { fail++; console.log(`  ✗ ${rel} HTTP ${r.status} ${(r.data && r.data.message) || ''}`); }
  }
  console.log(`\n补传完成：${ok} 成功 / ${fail} 失败`);
  if (fail) process.exitCode = 1;
})();
