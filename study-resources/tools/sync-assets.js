#!/usr/bin/env node
/*
 * 把 HTML 里所有静态资源的 ?v= 版本号同步成 config.js 的 APP_PUBLIC_CONFIG.version。
 * 用法：node tools/sync-assets.js [--check]
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const cfgText = fs.readFileSync(path.join(root, 'config.js'), 'utf8');
const m = cfgText.match(/version:\s*["']([^"']+)["']/);
if (!m) {
  console.error('config.js 里找不到 version 字段');
  process.exit(1);
}
const version = m[1];
const files = ['index.html', 'quiz.html', 'wrong.html', 'favorites.html', 'manual.html', 'mcp.html'];
let changed = 0;
let stale = [];

files.forEach((f) => {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) return;
  const src = fs.readFileSync(p, 'utf8');
  const out = src.replace(/((?:href|src)="[^"?]+\.(?:css|js))\?v=[^"]*(")/g, (all, head, tail) => head + '?v=' + version + tail);
  if (out !== src) {
    fs.writeFileSync(p, out);
    changed++;
    console.log('updated ' + f);
  }
  const bad = [...out.matchAll(/\.(?:css|js)\?v=([^"]+)"/g)].find((x) => x[1] !== version);
  if (bad) stale.push(f + ' -> ' + bad[1]);
});

console.log('version = ' + version + ', files changed = ' + changed);
if (stale.length) {
  console.error('仍有过期版本号：' + stale.join(', '));
  process.exit(2);
}
