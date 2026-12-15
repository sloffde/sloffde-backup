/*
 * v2.1 自带额度 AI 客户端测试（无平台额度版 + token 统计）
 * 运行：NODE_PATH=<workspace>/node_modules node _archive/tests/test-v21-aiclient.js
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = 'C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources';
const SRC = fs.readFileSync(path.join(ROOT, 'ai-client.js'), 'utf8');
const QUIZ = fs.readFileSync(path.join(ROOT, 'quiz.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (detail !== undefined ? '  → ' + String(detail).slice(0, 140) : '')); }
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

const enc = new TextEncoder();

function sseResponse(chunks) {
  let i = 0;
  return {
    ok: true,
    status: 200,
    headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length ? { done: false, value: enc.encode(chunks[i++]) } : { done: true })
      })
    },
    text: async () => chunks.join('')
  };
}

function jsonResponse(obj, status) {
  return {
    ok: (status || 200) < 400,
    status: status || 200,
    headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'application/json' : null) },
    body: null,
    text: async () => JSON.stringify(obj)
  };
}

function boot() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://example.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const w = dom.window;
  const calls = [];
  w.fetch = async (url, opts) => {
    calls.push({ url, opts });
    if (w.__next) { const r = w.__next; w.__next = null; return r; }
    throw new Error('no mock');
  };
  w.eval(SRC);
  return { w, calls };
}

(async function main() {
  console.log('=== [1] 默认状态与无平台额度 ===');
  {
    const { w } = boot();
    const A = w.AIProvider;
    check('AIProvider 已挂载', !!A);
    check('默认未配置', A.isConfigured() === false);
    check('summary 显示未配置', A.summary().text === '未配置', A.summary().text);
    check('已移除平台额度模式（无 mode 导出）', typeof A.mode === 'undefined');
    check('配置结构不含 mode 字段', !('mode' in A.config()));

    A.openSettings();
    await sleep(20);
    const doc = w.document;
    check('弹窗里没有「用平台内置额度」选项', !doc.querySelector('[data-ai-mode]') && !/平台内置额度/.test(doc.body.textContent));
    check('弹窗里没有平台额度说明段', !/使用平台提供的额度/.test(doc.body.textContent));
    doc.querySelector('[data-ai-close]').click();
  }

  console.log('\n=== [2] 保存与读取 ===');
  {
    const { w } = boot();
    const A = w.AIProvider;
    const ok = A.save({ provider: 'deepseek', baseUrl: ' https://api.deepseek.com/v1/ ', apiKey: ' sk-test-123 ', model: 'deepseek-chat', visionModel: '', remember: true });
    check('保存成功', ok === true);
    const c = A.config();
    check('Base URL 去掉尾部斜杠/空格', c.baseUrl === 'https://api.deepseek.com/v1', JSON.stringify(c.baseUrl));
    check('Key 去除空格', c.apiKey === 'sk-test-123', JSON.stringify(c.apiKey));
    check('已配置判定', A.isConfigured() === true);
    check('summary 带服务商与模型', /DeepSeek/.test(A.summary().text) && /deepseek-chat/.test(A.summary().text), A.summary().text);
    check('写入 localStorage', !!w.localStorage.getItem('sloffde.ai.api.v1'));
    check('不残留 sessionStorage', !w.sessionStorage.getItem('sloffde.ai.api.session.v1'));

    A.save({ provider: 'custom', baseUrl: 'http://localhost:11434/v1', apiKey: 'x', model: 'qwen2.5', remember: false });
    check('不记住时不写 localStorage', !w.localStorage.getItem('sloffde.ai.api.v1'));
    check('不记住时写 sessionStorage', !!w.sessionStorage.getItem('sloffde.ai.api.session.v1'));

    A.clear();
    check('清除后未配置', A.isConfigured() === false);
  }

  console.log('\n=== [3] 流式对话与用量统计 ===');
  {
    const { w, calls } = boot();
    const A = w.AIProvider;
    A.save({ provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: 'deepseek-chat' });
    w.__next = sseResponse([
      'data: {"choices":[{"delta":{"content":"{\\"answer\\":"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"\\"B\\",\\"explain\\":\\"考点\\"}"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":30,"total_tokens":150}}\n\ndata: [DONE]\n\n'
    ]);
    const deltas = [];
    const text = await A.chat({
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      onDelta: (d) => deltas.push(d)
    });
    const sent = JSON.parse(calls[0].opts.body);
    check('请求地址为 /chat/completions', calls[0].url === 'https://api.deepseek.com/v1/chat/completions', calls[0].url);
    check('带上 Authorization', calls[0].opts.headers.Authorization === 'Bearer sk-x');
    check('请求 stream=true', sent.stream === true);
    check('流式请求带 include_usage', sent.stream_options && sent.stream_options.include_usage === true, JSON.stringify(sent.stream_options));
    check('拼接出完整文本', text === '{"answer":"B","explain":"考点"}', JSON.stringify(text));
    check('onDelta 两次回调', deltas.length === 2, deltas.length);

    const u = A.usage();
    check('记录调用次数 1', u.calls === 1, JSON.stringify(u));
    check('记录输入 120', u.prompt === 120, u.prompt);
    check('记录输出 30', u.completion === 30, u.completion);
    check('记录合计 150', u.total === 150, u.total);
    check('记录最近模型', u.model === 'deepseek-chat', u.model);
    check('summary 带 tokens', A.summary().tokens === 150, A.summary().tokens);

    // 第二次调用累加
    w.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return jsonResponse({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    };
    await A.chat({ messages: [{ role: 'user', content: 'x' }], stream: false });
    const u2 = A.usage();
    check('累加合计 165', u2.total === 165, u2.total);
    check('没有 total_tokens 时用 p+c 补', u2.prompt === 130 && u2.completion === 35, JSON.stringify(u2));

    A.clearUsage();
    check('清零后 calls=0', A.usage().calls === 0);
  }

  console.log('\n=== [4] 非流式回退 ===');
  {
    const { w } = boot();
    const A = w.AIProvider;
    A.save({ provider: 'custom', baseUrl: 'http://x/v1', apiKey: 'k', model: 'm' });
    w.__next = jsonResponse({ choices: [{ message: { content: '普通返回' } }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } });
    const text = await A.chat({ messages: [], stream: true });
    check('服务端忽略 stream 时按 JSON 解析', text === '普通返回', text);
    check('非流式也统计用量', A.usage().total === 10, A.usage().total);
  }

  console.log('\n=== [5] 错误归类 ===');
  {
    const { w } = boot();
    const A = w.AIProvider;
    A.save({ provider: 'custom', baseUrl: 'https://x/v1', apiKey: 'bad', model: 'm' });

    w.__next = jsonResponse({ error: { message: 'Invalid API key', type: 'invalid_request_error' } }, 401);
    let err = null;
    try { await A.chat({ messages: [] }); } catch (e) { err = e; }
    check('401 → auth_invalid_key', err && err.error.code === 'auth_invalid_key', err && err.error && err.error.code);
    check('401 文案提示 Key 无效', /Key 无效/.test(A.humanError(err)), A.humanError(err));
    check('失败不计入用量', A.usage().calls === 0, A.usage().calls);

    w.__next = jsonResponse({ error: { message: 'quota exceeded' } }, 429);
    err = null;
    try { await A.chat({ messages: [] }); } catch (e) { err = e; }
    check('429 → quota_exceeded', err && err.error.code === 'quota_exceeded', err && err.error && err.error.code);
    check('429 文案提到余额', /余额|额度/.test(A.humanError(err)), A.humanError(err));

    w.fetch = async () => { throw new TypeError('Failed to fetch'); };
    err = null;
    try { await A.chat({ messages: [] }); } catch (e) { err = e; }
    check('网络失败 → network_or_cors', err && err.error.code === 'network_or_cors', err && err.error && err.error.code);
    check('网络文案提到 CORS', /CORS/.test(A.humanError(err)), A.humanError(err));

    A.save({ provider: 'custom', baseUrl: '', apiKey: '', model: '' });
    err = null;
    try { await A.chat({ messages: [] }); } catch (e) { err = e; }
    check('未配置 → ai_not_configured', err && err.error.code === 'ai_not_configured', err && err.error && err.error.code);
  }

  console.log('\n=== [6] 不支持 stream_options 的网关自动重试 ===');
  {
    const { w, calls } = boot();
    const A = w.AIProvider;
    A.save({ provider: 'custom', baseUrl: 'http://gw/v1', apiKey: 'k', model: 'm' });
    let first = true;
    w.fetch = async (url, opts) => {
      calls.push({ url, opts });
      if (first) {
        first = false;
        return jsonResponse({ error: { message: 'Unrecognized request argument supplied: stream_options' } }, 400);
      }
      return sseResponse(['data: {"choices":[{"delta":{"content":"重试成功"}}]}\n\ndata: [DONE]\n\n']);
    };
    const text = await A.chat({ messages: [], stream: true });
    check('首次 400 后自动去掉 stream_options 重试', text === '重试成功', text);
    check('重试请求体不含 stream_options', !JSON.parse(calls[1].opts.body).stream_options, calls[1].opts.body);
  }

  console.log('\n=== [7] 模型列表与连通性测试 ===');
  {
    const { w } = boot();
    const A = w.AIProvider;
    A.save({ provider: 'siliconflow', baseUrl: 'https://api.siliconflow.cn/v1', apiKey: 'k', model: 'Qwen/Qwen2.5-7B-Instruct' });
    w.__next = jsonResponse({ data: [{ id: 'Qwen/Qwen2.5-7B-Instruct' }, { id: 'Qwen/Qwen2-VL-7B-Instruct' }] });
    const list = await A.listModels();
    check('读取模型列表', list.length === 2 && list[1] === 'Qwen/Qwen2-VL-7B-Instruct', JSON.stringify(list));

    w.__next = jsonResponse({ data: [{ id: 'm1' }] });
    const res = await A.test();
    check('测试连接成功', res.ok === true && res.modelCount === 1, JSON.stringify(res));
    check('测试后配置未被改写', A.config().model === 'Qwen/Qwen2.5-7B-Instruct', A.config().model);
    check('测试不污染会话用量', A.usage().calls === 0, A.usage().calls);

    // /models 不可用 → 回退一次最小对话，且这次 token 也不计入
    w.fetch = async (url) => (url.indexOf('/models') >= 0
      ? jsonResponse({ error: { message: 'not implemented' } }, 501)
      : jsonResponse({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 9, completion_tokens: 1 } }));
    const res2 = await A.test();
    check('无 /models 时回退 chat 也能通过', res2.ok === true && res2.via === 'chat', JSON.stringify(res2));
    check('回退测试的 token 不计入', A.usage().calls === 0 && A.usage().total === 0, JSON.stringify(A.usage()));
  }

  console.log('\n=== [8] 设置弹窗与用量面板 ===');
  {
    const { w } = boot();
    const A = w.AIProvider;
    const doc = w.document;

    // 先造一些用量，验证显示
    A.save({ provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: 'deepseek-chat' });
    w.__next = sseResponse([
      'data: {"choices":[{"delta":{"content":"x"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":1234,"completion_tokens":567,"total_tokens":1801}}\n\n'
    ]);
    await A.chat({ messages: [], stream: true });

    let saved = null;
    A.openSettings((c) => { saved = c; });
    await sleep(20);
    check('弹窗已插入 DOM', !!doc.querySelector('.ai-set-card'));
    check('服务商 chip 有 7 个', doc.querySelectorAll('[data-ai-preset]').length === 7, doc.querySelectorAll('[data-ai-preset]').length);
    check('用量面板存在', !!doc.querySelector('.ai-usage'));
    const usageText = doc.querySelector('.ai-usage').textContent;
    check('显示输入 1,234', /1,234/.test(usageText), usageText.slice(0, 80));
    check('显示输出 567', /567/.test(usageText));
    check('显示合计 1,801', /1,801/.test(usageText));
    check('显示 token 单位', /tokens/.test(usageText));
    check('显示调用次数', /调用 1 次/.test(usageText), usageText);

    doc.querySelector('[data-ai-preset="dashscope"]').click();
    check('切到通义自动填 Base URL', doc.querySelector('#ai-base').value === 'https://dashscope.aliyuncs.com/compatible-mode/v1', doc.querySelector('#ai-base').value);
    // 新版设置弹窗把模型输入框改成「模型芯片选择器」：兼容旧输入框与新芯片两种 UI
    function currentModel(kind, legacyId) {
      var legacy = doc.querySelector('#' + legacyId);
      if (legacy) return legacy.value;
      var box = doc.querySelector('#ai-' + kind + '-list');
      var active = box && box.querySelector('.ai-model-chip.active .ai-model-pick');
      return active ? active.dataset.aiPick : '';
    }
    check('自动填文字模型', currentModel('text', 'ai-model') === 'qwen-plus', currentModel('text', 'ai-model'));
    check('自动填视觉模型', currentModel('vision', 'ai-vision') === 'qwen-vl-plus', currentModel('vision', 'ai-vision'));

    doc.querySelector('#ai-key').value = 'sk-abc';
    doc.querySelector('#ai-save').click();
    await sleep(20);
    check('保存后弹窗关闭', !doc.querySelector('.ai-set-card'));
    check('保存后回调收到配置', saved && saved.apiKey === 'sk-abc' && saved.provider === 'dashscope', saved && saved.provider);

    A.openSettings();
    await sleep(20);
    doc.querySelector('#ai-usage-clear').click();
    await sleep(10);
    check('清零后面板归零', /调用 0 次/.test(doc.querySelector('.ai-usage').textContent) && A.usage().calls === 0);
    doc.querySelector('.ai-set-mask').click();
    await sleep(20);
    check('点遮罩关闭', !doc.querySelector('.ai-set-card'));
  }

  console.log('\n=== [9] quiz.js 接入（无平台额度分支） ===');
  {
    check('未配置时可识别错误', /function aiNotConfiguredError\(\)/.test(QUIZ) && /ai_not_configured/.test(QUIZ));
    // 新版支持多模型自动回退：候选 = 当前模型 + 配置列表其余项；旧版是 return [own.model]
    check('模型候选只取配置的模型',
      /return modelCandidates\(own\.models, own\.model\)/.test(QUIZ) && /function modelCandidates\(list, current\)/.test(QUIZ)
      || /return \[own\.model\]/.test(QUIZ));
    check('askModel 直接走 AIProvider.chat', /async function askModel[\s\S]{0,200}return await AIProvider\.chat\(/.test(QUIZ));
    check('视觉模型优先用 visionModel', /var v = own\.visionModel \|\| own\.model/.test(QUIZ));
    check('已彻底不再调用后端模型', !/cloud\.llm/.test(QUIZ));
    check('识别入口先检查配置', /if \(aiNeedsSetup\(\)\) throw aiNotConfiguredError\(\)/.test(QUIZ));
    check('生成/补全/识图前调用 ensureAI', (QUIZ.match(/if \(!ensureAI\(\)\) return;/g) || []).length >= 3, (QUIZ.match(/if \(!ensureAI\(\)\) return;/g) || []).length);
    check('工具栏有 AI 接口入口', /data-qaction="ai-settings"/.test(QUIZ));
    check('pill 显示 token 用量', /AIProvider\.fmtNum\(s\.tokens\)/.test(QUIZ));
    check('动作分发处理 ai-settings', /if \(a === \x27ai-settings\x27\) \{ aiOpenSettings\(\); return; \}/.test(QUIZ));
    check('次数上限 300', /function aiCallCap\(\) \{ return 300; \}/.test(QUIZ));
    check('无平台额度文案残留', !/平台内置额度|正在调用后端 AI/.test(QUIZ));
  }

  console.log('\n=== [10] app.js 与页面接入 ===');
  {
    const VERSION = (fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').match(/version:\s*["']([^"']+)/) || [])[1];
    check('主站动作分发有 ai-settings', /action === \x27ai-settings\x27/.test(APP));
    for (const f of ['index.html', 'quiz.html', 'wrong.html']) {
      const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
      check(f + ' 引入 ai-client.js', new RegExp('ai-client\\.js\\?v=' + VERSION).test(h), 'version=' + VERSION);
    }
    const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    check('更多菜单有 AI 接口入口', /data-action="ai-settings"[^>]*>AI 接口设置/.test(idx));
    const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    check('样式含 .ai-set-card', /\.ai-set-card\s*\{/.test(css));
    check('样式含 .ai-usage', /\.ai-usage\s*\{/.test(css));
    check('样式含 .ai-pill', /\.ai-pill\s*\{/.test(css));
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('测试异常：', e && e.stack || e);
  process.exit(1);
});
