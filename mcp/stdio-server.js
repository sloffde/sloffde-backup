'use strict';
/*
 * MCP stdio 传输（零依赖）：供 Claude Desktop / Cursor / WorkBuddy 等客户端
 * 以 command + args 方式拉起，stdin/stdout 每行一条 JSON-RPC 2.0 消息。
 */
const readline = require('node:readline');
const { handleRpc } = require('./mcp-core');

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch (e) {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
    return;
  }
  try {
    const r = await handleRpc(msg);
    if (r !== null) process.stdout.write(JSON.stringify(r) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(e && e.message || e) } }) + '\n');
  }
});
process.stderr.write('[sloffde-mcp] stdio server ready\n');
