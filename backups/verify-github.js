// 验证 GitHub 备份仓库内容与本地一致
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OWNER = 'ssbys', REPO = 'sloffde-backup', BRANCH = 'main';

const out = execFileSync('git', ['credential', 'fill'], {
  input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore']
});
const TOKEN = out.match(/^password=(.+)$/m)[1].trim();
const API = `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${BRANCH}?recursive=1`;

(async function main() {
  const res = await fetch(API, {
    headers: { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/vnd.github+json' }
  });
  const data = await res.json();
  if (!res.ok) { console.log('API 失败:', data.message); process.exitCode = 1; return; }
  const remote = (data.tree || []).filter(x => x.type === 'blob').map(x => x.path);
  const local = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').map(s => s.trim()).filter(Boolean);
  const remoteSet = new Set(remote);
  const missing = local.filter(f => !remoteSet.has(f));
  console.log(`本地 ${local.length} 文件 / 远端 ${remote.length} 文件`);
  console.log(`缺失 ${missing.length} 个：`, missing.slice(0, 15));
  // 抽查关键文件
  const key = ['index.html', 'app.js', 'quiz.js', 'wrong-store.js', 'manual.html', 'README.md',
    'backups/v1.6/README.txt', 'vendor/xlsx.full.min.js'];
  key.forEach(f => console.log(`  ${remoteSet.has(f) ? '✓' : '✗'} ${f}`));
  if (!data.truncated) console.log('树完整（未截断）');
  if (missing.length) process.exitCode = 1;
})();
