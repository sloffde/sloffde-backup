// 用 GitHub Contents API 批量上传全部文件到 ssbys/sloffde-backup（并发版）
// 背景：github.com 的 git 协议被代理阻断，但 api.github.com 可用
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OWNER = 'ssbys';
const REPO = 'sloffde-backup';
const BRANCH = 'main';
const MSG = 'Backup: SLOFFDE full site v1.6 (source, history, tests, previews)';

function getToken() {
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore']
  });
  const m = out.match(/^password=(.+)$/m);
  if (!m) throw new Error('未找到 GitHub token');
  return m[1].trim();
}
const TOKEN = getToken();

function shouldSkip(rel) {
  const r = rel.replace(/\\/g, '/');
  if (r.startsWith('.git/') || r.startsWith('node_modules/')) return true;
  if (/\.DS_Store$|Thumbs\.db$|\.swp$|\.swo$/.test(r)) return true;
  if (/^\.tmp_|\.tmp$/.test(r)) return true;
  if (/(^|\/)\.env($|\.)/.test(r)) return true;
  return false;
}

const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').map(s => s.trim()).filter(Boolean).filter(f => !shouldSkip(f));
console.log(`待上传 ${files.length} 个文件`);

const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents`;

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      'Authorization': `Bearer ${TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { ok: res.ok, status: res.status, data };
}

// 先拉一次线上已有文件的 sha 映射（一次目录递归较复杂，改为每文件 GET 但缓存）
const shaCache = {};
async function getSha(rel) {
  const dir = path.posix.dirname(rel).replace(/\.$/, '');
  const key = dir || '';
  if (!shaCache[key]) {
    const r = await api('GET', `${API}${key ? '/' + key : ''}?ref=${BRANCH}`);
    const map = {};
    if (r.ok && Array.isArray(r.data)) r.data.forEach(f => { map[f.path] = f.sha; });
    shaCache[key] = map;
  }
  return shaCache[key][rel];
}

async function uploadOne(rel) {
  const abs = path.join(ROOT, rel);
  const content = fs.readFileSync(abs).toString('base64');
  const body = { message: MSG, content, branch: BRANCH };
  const sha = await getSha(rel);
  if (sha) body.sha = sha;
  // 重试：网络抖动 / 422 冲突
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await api('PUT', `${API}/${encodeURI(rel)}`, body);
    if (r.ok) return true;
    if (r.status === 409 || (r.status === 422 && String((r.data && r.data.message) || '').includes('sha'))) {
      delete shaCache[path.posix.dirname(rel) || ''];
      const fresh = await getSha(rel);
      if (fresh) body.sha = fresh;
      continue;
    }
    if (attempt === 2) throw new Error(`HTTP ${r.status}: ${(r.data && r.data.message) || ''}`);
    await new Promise(res => setTimeout(res, 500 * (attempt + 1)));
  }
  return false;
}

(async function main() {
  let ok = 0, failed = 0;
  const CONC = 6; // 并发数，兼顾速度与 API 限流
  let idx = 0;
  async function worker() {
    while (idx < files.length) {
      const rel = files[idx++];
      try {
        await uploadOne(rel);
        ok++;
      } catch (e) {
        failed++;
        console.log(`  ✗ ${rel}: ${e.message}`);
      }
      if ((ok + failed) % 30 === 0) console.log(`  进度 ${ok + failed}/${files.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  console.log(`\n完成：${ok} 成功 / ${failed} 失败`);
  if (failed) process.exitCode = 1;
})();
