/*
 * 端到端验证：本地起一个 OpenAI 兼容的假接口（带 CORS），
 * 用真实浏览器跑一次「配置 → 调用 → 得到内容」全链路。
 * 用法：node _archive/tests/e2e-ai-local.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PORT = 8777;
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TEST_DIR = __dirname;

const server = http.createServer((req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization,content-type',
    'Access-Control-Allow-Methods': 'POST,GET,OPTIONS'
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }

  if (req.url.indexOf('/v1/models') === 0) {
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'fake-med' }] }));
    return;
  }

  if (req.url.indexOf('/v1/chat/completions') === 0) {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const auth = req.headers.authorization || '';
      if (!/^Bearer sk-good/.test(auth)) {
        res.writeHead(401, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key', type: 'invalid_request_error' } }));
        return;
      }
      const payload = JSON.parse(body || '{}');
      const wantsStream = payload.stream === true;
      const text = '{"answer":"B","explain":"颅骨由23块骨组成，其中脑颅骨8块。","basis":"系统解剖学"}';

      if (!wantsStream) {
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }));
        return;
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      // 把答案切三段发，验证前端能正确拼接
      const parts = [text.slice(0, 20), text.slice(20, 50), text.slice(50)];
      parts.forEach((p) => {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n');
      });
      res.write('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 88, completion_tokens: 12, total_tokens: 100 } }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    return;
  }

  res.writeHead(404, cors);
  res.end('not found');
});

server.listen(PORT, '127.0.0.1', () => {
  const page = path.join(TEST_DIR, 'e2e-ai-local.html');
  fs.writeFileSync(page, `<!DOCTYPE html><html><head><meta charset="utf-8"><title>e2e</title>
<style>body{font-family:monospace;font-size:13px;padding:16px;white-space:pre-wrap}</style></head>
<body><div id="out">running…</div>
<script src="../../study-resources/ai-client.js"></script>
<script>
(async function(){
  var lines = [];
  var base = 'http://127.0.0.1:${PORT}/v1';

  // 1. 未配置
  AIProvider.clear();
  lines.push('未配置 isConfigured=' + AIProvider.isConfigured());

  // 2. 错误 Key
  AIProvider.save({mode:'own',provider:'custom',baseUrl:base,apiKey:'sk-bad',model:'fake-med'});
  try { await AIProvider.chat({messages:[{role:'user',content:'hi'}],stream:false}); lines.push('bad key: UNEXPECTED'); }
  catch(e){ lines.push('bad key -> ' + e.error.code); }

  // 3. 正确 Key + 流式
  AIProvider.save({mode:'own',provider:'custom',baseUrl:base,apiKey:'sk-good-123',model:'fake-med'});
  var deltas = 0;
  var text = await AIProvider.chat({messages:[{role:'user',content:'q'}],stream:true,onDelta:function(){deltas++;}});
  lines.push('stream chars=' + text.length + ' deltas=' + deltas);
  lines.push('stream text=' + text);
  var hit = JSON.parse(text);
  lines.push('parsed answer=' + hit.answer);

  // 4. 非流式
  var text2 = await AIProvider.chat({messages:[{role:'user',content:'q'}],stream:false});
  lines.push('non-stream ok=' + (text2.indexOf('"answer":"B"') >= 0));

  // 5. 模型列表
  var list = await AIProvider.listModels();
  lines.push('models=' + list.join(','));

  // 6. 测试连接
  var t = await AIProvider.test();
  lines.push('test ok=' + t.ok + ' via=' + t.via + ' msg=' + t.message);

  var u = AIProvider.usage();
  lines.push('usage calls=' + u.calls + ' prompt=' + u.prompt + ' completion=' + u.completion + ' total=' + u.total);

  document.getElementById('out').textContent = lines.join('\\n');
})().catch(function(e){ document.getElementById('out').textContent = 'ERROR ' + (e && e.message) + '\\n' + (e && e.error && e.error.code); });
</script></body></html>`);

  // 必须用异步子进程：execFileSync 会阻塞事件循环，同进程的 http 服务就响应不了了
  execFile(EDGE, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--virtual-time-budget=15000', '--dump-dom',
    'file:///' + page.replace(/\\/g, '/')
  ], { encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 }, (err, dom) => {
    if (err && !dom) { console.error('浏览器执行失败：', err.message); server.close(); return; }
    const m = String(dom || '').match(/<div id="out">([\s\S]*?)<\/div>/);
    console.log('--- 浏览器内结果 ---');
    console.log(m
      ? m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      : '(未取到输出)');
    const text = m ? m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : '';
    const expects = [
      ['未配置判定', /未配置 isConfigured=false/.test(text)],
      ['错误 Key 归类', /bad key -> auth_invalid_key/.test(text)],
      ['流式拼接', /stream chars=\d+ deltas=3/.test(text)],
      ['JSON 解析', /parsed answer=B/.test(text)],
      ['非流式', /non-stream ok=true/.test(text)],
      ['模型列表', /models=fake-med/.test(text)],
      ['测试连接', /test ok=true/.test(text)],
      ['用量累计（流式 100 + 非流式 10）', /usage calls=2 prompt=95 completion=15 total=110/.test(text)],
      ['测试不污染用量', /usage calls=2/.test(text)]
    ];
    let pass = 0;
    expects.forEach(([n, ok]) => { console.log((ok ? '✓ ' : '✗ ') + n); if (ok) pass++; });
    console.log('结果：' + pass + ' / ' + expects.length);
    server.close();
  });
});
