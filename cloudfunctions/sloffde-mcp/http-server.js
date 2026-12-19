'use strict';
/*
 * MCP Streamable HTTP 传输（零依赖）
 * 本地：node mcp/http-server.js  → http://127.0.0.1:9000/mcp
 * 云函数：由 scf_bootstrap 启动同一份代码，CloudBase HTTP 网关把 /mcp 路由转发到这里。
 */
const http = require('node:http');
const { handleRpc, SITE, VERSION } = require('./mcp-core');

const PORT = Number(process.env.PORT || process.env.SCF_HTTP_PORT || 9000);
const SESSION = 'sloffde-mcp-1';

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  res.setHeader('Mcp-Session-Id', SESSION);
}
function send(res, status, payload, asSse) {
  cors(res);
  const body = payload === null || payload === undefined ? '' : JSON.stringify(payload);
  if (asSse) {
    res.writeHead(status, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(body ? `data: ${body}\n\n` : '');
  } else {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(body);
  }
}
async function readBody(req) {
  let s = '';
  for await (const c of req) s += c;
  return s;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const accept = String(req.headers.accept || '');
    const sseOnly = accept.includes('text/event-stream') && !accept.includes('application/json');

    if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return; }
    if (req.method === 'GET') {
      // 说明性响应：GET 不用于调用工具，避免挂起长连接造成云函数超时
      const acceptSse = accept.includes('text/event-stream');
      if (acceptSse) { cors(res); res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' }); res.end(''); return; }
      return send(res, 200, { name: 'sloffde-mcp', version: VERSION, transport: 'streamable-http', usage: 'POST JSON-RPC 2.0 到本路径，例如 {"jsonrpc":"2.0","id":1,"method":"tools/list"}', site: SITE });
    }
    if (req.method === 'DELETE') { cors(res); res.writeHead(204); res.end(); return; }
    if (req.method !== 'POST') return send(res, 405, { jsonrpc: '2.0', error: { code: -32600, message: 'Use POST for JSON-RPC' } }, sseOnly);

    const raw = await readBody(req);
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, sseOnly); }
    const list = Array.isArray(msg) ? msg : [msg];
    const out = [];
    for (const m of list) {
      const r = await handleRpc(m);
      if (r !== null) out.push(r);
    }
    // 纯通知（无 id）按规范返回 202，无响应体
    if (!out.length) { cors(res); res.writeHead(202); res.end(); return; }
    return send(res, 200, Array.isArray(msg) ? out : out[0], sseOnly);
  } catch (e) {
    return send(res, 500, { jsonrpc: '2.0', id: null, error: { code: -32603, message: String(e && e.message || e) } });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[sloffde-mcp] streamable http on 0.0.0.0:${PORT}/mcp`);
});
