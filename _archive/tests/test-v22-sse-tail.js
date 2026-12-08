/*
 * v2.2 回归：SSE 流尾块没有 \n\n 结尾时，内容与 usage 也必须被解析。
 * 修复前：buf 中残留的最后一个块在 step.done 时被直接丢弃 → usage 漏统计。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.resolve(__dirname, '../../study-resources/ai-client.js'), 'utf8');
const enc = new TextEncoder();
let pass = 0, fail = 0;
function check(name, ok, extra) {
  ok ? (pass++, console.log('✓ ' + name)) : (fail++, console.log('✗ ' + name + (extra ? ' — ' + extra : '')));
}

function sseResponse(chunks) {
  let i = 0;
  return {
    ok: true, status: 200,
    headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
    body: { getReader: () => ({ read: async () => (i < chunks.length ? { done: false, value: enc.encode(chunks[i++]) } : { done: true }) }) },
    text: async () => chunks.join('')
  };
}

function boot(next) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/', runScripts: 'outside-only' });
  const w = dom.window;
  w.fetch = async () => { const r = next; return r; };
  w.eval(SRC);
  const A = w.AIProvider;
  A.save({ provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test', model: 'deepseek-chat', visionModel: '', remember: false });
  A.clearUsage();
  return { w, A };
}

(async () => {
  // [1] 正文块正常结尾，usage + [DONE] 挤在最后一个无双换行的块
  {
    const sse = sseResponse([
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20,"total_tokens":120}}\n\ndata: [DONE]'
    ]);
    const { A } = boot(sse);
    const text = await A.chat({ messages: [], stream: true });
    check('尾块无双换行时正文完整', text === '你好', JSON.stringify(text));
    const u = A.usage();
    check('尾块无双换行时 usage 被统计', u.total === 120 && u.prompt === 100 && u.completion === 20, JSON.stringify(u));
  }

  // [2] 整个响应只有一个块且无结尾双换行（正文 + usage 同行）
  {
    const sse = sseResponse([
      'data: {"choices":[{"delta":{"content":"单次块"}}]}\ndata: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3,"total_tokens":10}}'
    ]);
    const { A } = boot(sse);
    const text = await A.chat({ messages: [], stream: true });
    check('单块无结尾时正文完整', text === '单次块', JSON.stringify(text));
    const u = A.usage();
    check('单块无结尾时 usage 被统计', u.total === 10, JSON.stringify(u));
  }

  // [3] 正常结尾的流不受影响（回归保护）
  {
    const sse = sseResponse([
      'data: {"choices":[{"delta":{"content":"正常"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}\n\ndata: [DONE]\n\n'
    ]);
    const { A } = boot(sse);
    const text = await A.chat({ messages: [], stream: true });
    check('正常结尾流正文完整', text === '正常', JSON.stringify(text));
    const u = A.usage();
    check('正常结尾流 usage 不重复统计', u.total === 3 && u.calls === 1, JSON.stringify(u));
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
