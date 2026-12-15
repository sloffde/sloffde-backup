/*
 * AI 接口客户端（自带额度）
 * ---------------------------------------------------------------
 * 使用者填入自己的 OpenAI 兼容接口（Base URL + API Key + 模型名），
 * 浏览器直连该接口，消耗使用者自己的额度，不经过本站服务器。
 *
 * 配置只存在本机浏览器（localStorage 或 sessionStorage），不会上传。
 * 对外接口：window.AIProvider
 */
(function () {
  'use strict';

  var LS_KEY = 'sloffde.ai.api.v1';
  var SS_KEY = 'sloffde.ai.api.session.v1';
  var USAGE_KEY = 'sloffde.ai.usage.v1';   // 本次会话用量，存 sessionStorage

  // 常见 OpenAI 兼容服务商预设；base 一律不带结尾斜杠
  var PRESETS = [
    {
      id: 'deepseek', label: 'DeepSeek',
      base: 'https://api.deepseek.com/v1',
      text: 'deepseek-chat', vision: '',
      note: '便宜、中文好；浏览器直连已实测可用；不支持图片识题',
      url: 'https://platform.deepseek.com/api_keys'
    },
    {
      id: 'siliconflow', label: '硅基流动',
      base: 'https://api.siliconflow.cn/v1',
      text: 'Qwen/Qwen2.5-7B-Instruct', vision: 'Qwen/Qwen2-VL-7B-Instruct',
      note: '有免费模型，支持图片；浏览器直连已实测可用',
      url: 'https://cloud.siliconflow.cn/account/ak'
    },
    {
      id: 'dashscope', label: '通义千问',
      base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      text: 'qwen-plus', vision: 'qwen-vl-plus',
      note: '阿里云百炼，支持图片；浏览器直连已实测可用',
      url: 'https://bailian.console.aliyun.com/'
    },
    {
      id: 'moonshot', label: 'Kimi',
      base: 'https://api.moonshot.cn/v1',
      text: 'moonshot-v1-8k', vision: 'moonshot-v1-8k-vision-preview',
      note: '长文本；浏览器直连已实测可用；图片模型需单独开通',
      url: 'https://platform.moonshot.cn/console/api-keys'
    },
    {
      id: 'zhipu', label: '智谱 GLM',
      base: 'https://open.bigmodel.cn/api/paas/v4',
      text: 'glm-4-flash', vision: 'glm-4v-flash',
      note: 'glm-4-flash 免费额度多、支持图片；但官方接口不允许浏览器直连，需自建 one-api 代理后填代理地址',
      url: 'https://open.bigmodel.cn/usercenter/apikeys'
    },
    {
      id: 'openai', label: 'OpenAI',
      base: 'https://api.openai.com/v1',
      text: 'gpt-4o-mini', vision: 'gpt-4o-mini',
      note: '需海外网络；国内直连常失败，建议改用国内服务商',
      url: 'https://platform.openai.com/api-keys'
    },
    {
      id: 'custom', label: '自定义（OpenAI 兼容）',
      base: '', text: '', vision: '',
      note: '任何兼容 /chat/completions 的地址，如自建 one-api / new-api / Ollama / vLLM',
      url: ''
    }
  ];

  function presetOf(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[PRESETS.length - 1];
  }

  function safeGet(store, k) {
    try { return store.getItem(k); } catch (e) { return null; }
  }
  function safeSet(store, k, v) {
    try { store.setItem(k, v); return true; } catch (e) { return false; }
  }
  function safeDel(store, k) {
    try { store.removeItem(k); } catch (e) {}
  }

  function readRaw() {
    var s = safeGet(window.localStorage, LS_KEY) || safeGet(window.sessionStorage, SS_KEY);
    if (!s) return null;
    try { return JSON.parse(s); } catch (e) { return null; }
  }

  // 模型列表：兼容旧版只存单个 model / visionModel 的配置
  function toList(arr, single) {
    var out = [];
    if (Array.isArray(arr)) arr.forEach(function (x) {
      var s = String(x || '').trim();
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    var one = String(single || '').trim();
    if (one && out.indexOf(one) < 0) out.unshift(one);
    return out;
  }

  // 统一读取成完整结构，缺字段补默认值
  function config() {
    var c = readRaw() || {};
    var model = String(c.model || '');
    var visionModel = String(c.visionModel || '');
    return {
      provider: c.provider || 'deepseek',
      baseUrl: String(c.baseUrl || ''),
      apiKey: String(c.apiKey || ''),
      model: model,
      visionModel: visionModel,
      models: toList(c.models, model),
      visionModels: toList(c.visionModels, visionModel),
      remember: c.remember !== false
    };
  }

  function save(c) {
    var payload = JSON.stringify({
      provider: c.provider || 'custom',
      baseUrl: normalizeBase(c.baseUrl),
      apiKey: String(c.apiKey || '').trim(),
      model: String(c.model || '').trim(),
      visionModel: String(c.visionModel || '').trim(),
      models: toList(c.models, c.model),
      visionModels: toList(c.visionModels, c.visionModel),
      remember: c.remember !== false
    });
    // 两个存储互斥，避免切换"记住"后读到旧值
    safeDel(window.localStorage, LS_KEY);
    safeDel(window.sessionStorage, SS_KEY);
    var ok = c.remember !== false
      ? safeSet(window.localStorage, LS_KEY, payload)
      : safeSet(window.sessionStorage, SS_KEY, payload);
    return ok;
  }

  function clear() {
    safeDel(window.localStorage, LS_KEY);
    safeDel(window.sessionStorage, SS_KEY);
  }

  function isConfigured() {
    var c = config();
    return !!(c.baseUrl && c.apiKey && c.model);
  }

  function normalizeBase(b) {
    return String(b || '').trim()
      .replace(/\/+$/, '')
      .replace(/\/chat\/completions$/i, '');
  }

  function maskKey(k) {
    var s = String(k || '');
    if (s.length <= 10) return s ? '••••' : '';
    return s.slice(0, 5) + '••••' + s.slice(-4);
  }

  function fmtNum(n) {
    n = Number(n || 0);
    try { return n.toLocaleString('en-US'); } catch (e) { return String(n); }
  }

  // ---------- 本次会话用量 ----------
  function sessionUsage() {
    var o = null;
    try { o = JSON.parse(safeGet(window.sessionStorage, USAGE_KEY) || 'null'); } catch (e) { o = null; }
    o = o || {};
    return {
      calls: Number(o.calls || 0),
      prompt: Number(o.prompt || 0),
      completion: Number(o.completion || 0),
      total: Number(o.total || 0),
      noUsage: Number(o.noUsage || 0),
      model: o.model || ''
    };
  }

  // used 为服务商返回的 usage 对象；没有就只记次数
  function addUsage(used, model) {
    var cur = sessionUsage();
    cur.calls += 1;
    if (used) {
      var p = Number(used.prompt_tokens || 0);
      var c = Number(used.completion_tokens || 0);
      cur.prompt += p;
      cur.completion += c;
      cur.total += Number(used.total_tokens || (p + c));
    } else {
      cur.noUsage += 1;
    }
    if (model) cur.model = model;
    safeSet(window.sessionStorage, USAGE_KEY, JSON.stringify(cur));
    return cur;
  }

  function clearUsage() {
    safeDel(window.sessionStorage, USAGE_KEY);
  }

  // ---------- 错误归类 ----------
  function httpError(status, bodyText) {
    var code = '', msg = '';
    try {
      var j = JSON.parse(bodyText);
      code = (j.error && (j.error.code || j.error.type)) || j.code || '';
      msg = (j.error && j.error.message) || j.message || '';
    } catch (e) {}
    if (!msg && bodyText) msg = String(bodyText).slice(0, 200);
    var tag = 'api_error';
    if (status === 401 || status === 403) tag = 'auth_invalid_key';
    else if (status === 429) tag = 'quota_exceeded';
    else if (status === 404) tag = 'model_not_found';
    else if (status === 400 && /model/i.test(msg)) tag = 'model_not_found';
    else if (status >= 500) tag = 'upstream_error';
    var err = new Error(msg || ('接口返回 HTTP ' + status));
    err.status = status;
    err.error = { code: tag, message: msg, upstream: code };
    return err;
  }

  function netError() {
    var err = new Error('无法连接该 AI 服务');
    err.error = { code: 'network_or_cors', message: '' };
    return err;
  }

  function notConfigured() {
    var err = new Error('尚未配置 AI 接口');
    err.error = { code: 'ai_not_configured', message: '' };
    return err;
  }

  async function bodyText(resp) {
    try { return await resp.text(); } catch (e) { return ''; }
  }

  // ---------- 模型列表 ----------
  async function listModels() {
    var c = config();
    if (!c.baseUrl || !c.apiKey) throw notConfigured();
    var url = normalizeBase(c.baseUrl) + '/models';
    var resp;
    try {
      resp = await fetch(url, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + c.apiKey, Accept: 'application/json' }
      });
    } catch (e) { throw netError(); }
    if (!resp.ok) throw httpError(resp.status, await bodyText(resp));
    var data = null;
    try {
      // 优先用 json()，个别运行环境/兼容端点只有 text()
      data = typeof resp.json === 'function' ? await resp.json() : JSON.parse(await bodyText(resp));
    } catch (e) { return []; }
    var arr = (data && (data.data || data.models)) || [];
    return arr.map(function (m) {
      return typeof m === 'string' ? m : (m && (m.id || m.name)) || '';
    }).filter(Boolean);
  }

  // ---------- 对话（流式，服务端不支持流式时按 JSON 处理） ----------
  async function chat(opts) {
    var c = config();
    if (!c.baseUrl || !c.apiKey) throw notConfigured();
    var model = String(opts.model || c.model || '').trim();
    if (!model) throw notConfigured();

    var body = {
      model: model,
      messages: opts.messages || [],
      temperature: typeof opts.temperature === 'number' ? opts.temperature : 0.2,
      stream: !!opts.stream
    };
    // 流式时请求带上用量统计；部分旧网关不认识这个字段，400 时自动去掉重试
    if (body.stream) body.stream_options = { include_usage: true };

    var url = normalizeBase(c.baseUrl) + '/chat/completions';

    function doFetch() {
      return fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + c.apiKey,
          Accept: body.stream ? 'text/event-stream' : 'application/json'
        },
        body: JSON.stringify(body)
      });
    }

    var resp;
    try { resp = await doFetch(); } catch (e) { throw netError(); }

    if (!resp.ok) {
      var errText = await bodyText(resp);
      if (body.stream_options && (resp.status === 400 || resp.status === 422) && /stream_options|include_usage/i.test(errText)) {
        delete body.stream_options;               // 网关不支持 → 去掉后重试一次
        try { resp = await doFetch(); } catch (e) { throw netError(); }
        if (!resp.ok) throw httpError(resp.status, await bodyText(resp));
      } else {
        throw httpError(resp.status, errText);
      }
    }

    var ctype = '';
    try { ctype = String(resp.headers.get('content-type') || ''); } catch (e) {}

    // 服务端忽略 stream 参数时按普通 JSON 处理
    var streamable = body.stream && resp.body && typeof resp.body.getReader === 'function' && /event-stream/i.test(ctype);
    if (!streamable) {
      var txt = await bodyText(resp);
      var full = '', used = null;
      try {
        var j = JSON.parse(txt);
        var ch = (j.choices && j.choices[0]) || {};
        full = (ch.message && ch.message.content) || (ch.delta && ch.delta.content) || '';
        if (typeof full !== 'string') full = '';
        used = j.usage || null;
      } catch (e) {
        if (/^\s*\{/.test(txt)) throw httpError(200, txt);
        full = txt;
      }
      if (!full) {
        var err = new Error('AI 没有返回内容');
        err.error = { code: 'empty_response', message: '' };
        throw err;
      }
      addUsage(used, model);
      if (typeof opts.onDelta === 'function') opts.onDelta(full);
      return full;
    }

    var reader = resp.body.getReader();
    var dec = new TextDecoder('utf-8');
    var buf = '', out = '', usage = null;

    // 解析单个 SSE 块内的所有 data: 行；usage 通常在最后一条（choices 为空）
    function parseBlock(block) {
      var lines = block.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line.indexOf('data:') !== 0) continue;
        var payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        var obj = null;
        try { obj = JSON.parse(payload); } catch (e) { obj = null; }
        if (!obj) continue;
        if (obj.error) throw httpError(400, payload);
        if (obj.usage) usage = obj.usage;
        var choice = obj.choices && obj.choices[0];
        if (!choice) continue;
        var piece = choice.delta ? choice.delta.content : (choice.message ? choice.message.content : '');
        if (typeof piece === 'string' && piece) {
          out += piece;
          if (typeof opts.onDelta === 'function') opts.onDelta(piece);
        }
      }
    }

    while (true) {
      var step = await reader.read();
      if (step.done) {
        // 收尾：flush TextDecoder 残留字节 + 解析最后一个没有 \n\n 结尾的块
        buf += dec.decode().replace(/\r\n/g, '\n');
        if (buf.trim()) parseBlock(buf);
        break;
      }
      buf += dec.decode(step.value, { stream: true }).replace(/\r\n/g, '\n');
      var cut;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        parseBlock(buf.slice(0, cut));
        buf = buf.slice(cut + 2);
      }
    }
    if (!out) {
      var e2 = new Error('AI 没有返回内容');
      e2.error = { code: 'empty_response', message: '' };
      throw e2;
    }
    addUsage(usage, model);
    return out;
  }

  // ---------- 连通性测试 ----------
  async function test(c) {
    var cfg = c || config();
    var prev = config();
    var usageBefore = sessionUsage();     // 测试消耗的 token 不计入"本次会话用量"
    if (c) save(cfg);                     // 临时用待测配置
    var out = { ok: false, models: [], modelCount: 0, message: '', via: '' };
    try {
      try {
        out.models = await listModels();
        out.modelCount = out.models.length;
        out.via = 'models';
        out.ok = true;
        out.message = '接口连通，读取到 ' + out.models.length + ' 个模型';
      } catch (e) {
        if (e.error && e.error.code === 'model_not_found') throw e;
        // 有的兼容端点不实现 /models，用一次最小对话验证
        var txt = await chat({
          messages: [{ role: 'user', content: '只回复一个字符：ok' }],
          temperature: 0,
          stream: false,
          model: cfg.model
        });
        out.via = 'chat';
        out.ok = true;
        out.message = '接口连通，模型返回：' + String(txt).trim().slice(0, 30);
      }
    } catch (e) {
      out.ok = false;
      out.message = humanError(e);
    } finally {
      safeSet(window.sessionStorage, USAGE_KEY, JSON.stringify(usageBefore));
      if (c) save(prev);                  // 不让"测试"覆盖已保存配置
    }
    return out;
  }

  function humanError(e) {
    var code = (e && e.error && e.error.code) || '';
    if (code === 'ai_not_configured') return '还没填完整的接口地址、Key 和模型名';
    if (code === 'vision_not_configured') return '没有配置图片模型：图片识题需要支持视觉的模型（如 glm-4v-flash、qwen-vl-plus），请在「AI 接口设置」里填写';
    if (code === 'auth_invalid_key') return 'API Key 无效或没有该模型的权限（401/403）';
    if (code === 'quota_exceeded') return '额度不足或请求过于频繁（429），请到服务商后台查看余额';
    if (code === 'model_not_found') return '模型名不存在，或该账号无权使用此模型';
    if (code === 'network_or_cors') return '连不上该地址：检查网络，或该服务商不允许浏览器直连（CORS）';
    if (code === 'upstream_error') return '服务商侧异常（5xx），稍后再试';
    if (code === 'empty_response') return '接口通了，但没有返回内容';
    return (e && e.message) || '未知错误';
  }

  // ---------- 设置弹窗（自建 DOM，主站 / 答题页 / 错题本共用） ----------
  var overlay = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function presetOptions(cur) {
    return PRESETS.map(function (p) {
      return '<button type="button" class="ai-chip' + (p.id === cur ? ' active' : '') +
        '" data-ai-preset="' + p.id + '">' + esc(p.label) + '</button>';
    }).join('');
  }

  function usageHtml() {
    var u = sessionUsage();
    var tokens = u.total || (u.prompt + u.completion);
    return '<div class="ai-usage">' +
      '<div class="ai-usage-h"><span>本次会话用量</span>' +
        '<button type="button" id="ai-usage-clear" class="ai-usage-clear">清零</button></div>' +
      '<div class="ai-usage-grid">' +
        '<div><span>输入</span><b>' + fmtNum(u.prompt) + '</b></div>' +
        '<div><span>输出</span><b>' + fmtNum(u.completion) + '</b></div>' +
        '<div class="sum"><span>合计</span><b>' + fmtNum(tokens) + '</b><em>tokens</em></div>' +
      '</div>' +
      '<div class="ai-usage-meta">调用 ' + fmtNum(u.calls) + ' 次' +
        (u.model ? ' · 最近模型 ' + esc(u.model) : '') +
        (u.noUsage ? ' · ' + u.noUsage + ' 次未返回用量' : '') +
        '　（只统计本次会话，关闭浏览器后清零）</div>' +
      '</div>';
  }

  // 模型选择器：可添加多个模型、点击设为当前使用、从接口 /models 一键拉取
  function modelPickerHtml(kind, c) {
    var isVision = kind === 'vision';
    var list = isVision ? c.visionModels : c.models;
    var current = isVision ? c.visionModel : c.model;
    var label = isVision ? '图片模型（扫描件 / 照片转录）' : '文字模型（答题 / 解析 / AI 补全）';
    var hint = isVision
      ? '只用于把试卷图片、扫描件转录成文字，必须填支持图片输入的视觉模型；不填则图片识题不可用。'
      : '必填。用于 AI 答题、生成解析、补全答案与选项；不会用来识别图片。';
    return '<div class="ai-field ai-model-picker" data-ai-kind="' + kind + '">' +
      '<label>' + label + '</label>' +
      '<p class="ai-hint">' + hint + ' 可添加多个，点名称设为当前使用；调用失败会按顺序自动回退到下一个。</p>' +
      '<div class="ai-model-list" id="ai-' + kind + '-list">' +
        (list.length ? list.map(function (m) {
          return '<span class="ai-model-chip' + (m === current ? ' active' : '') + '">' +
            '<button type="button" class="ai-model-pick" data-ai-pick="' + esc(m) + '">' + esc(m) +
            (m === current ? ' · 当前' : '') + '</button>' +
            '<button type="button" class="ai-model-del" data-ai-del="' + esc(m) + '" aria-label="移除">×</button></span>';
        }).join('') : '<span class="ai-hint">还没有添加模型</span>') +
      '</div>' +
      '<div class="ai-model-add"><input id="ai-' + kind + '-input" type="text" spellcheck="false" placeholder="' +
        (isVision ? 'glm-4v-flash' : 'deepseek-chat') + '" />' +
        '<button type="button" class="btn btn-sm" data-ai-add="' + kind + '">添加</button>' +
        '<button type="button" class="btn btn-sm" data-ai-fetch="' + kind + '">从接口读取</button></div>' +
      '<div id="ai-' + kind + '-fetch" class="ai-hint"></div>' +
      '</div>';
  }

  function settingsHtml(c) {
    var p = presetOf(c.provider);
    return '<div class="ai-set-mask" data-ai-close="1"></div>' +
      '<div class="ai-set-card" role="dialog" aria-modal="true" aria-labelledby="ai-set-title">' +
        '<div class="ai-set-head">' +
          '<div><h3 id="ai-set-title">AI 接口设置</h3>' +
          '<p class="small muted">用你自己的 API Key 调用 AI，消耗你自己的额度；请求从浏览器直达服务商，不经过本站服务器。</p></div>' +
          '<button class="ai-set-x" type="button" data-ai-close="1" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="ai-set-body">' +
          '<div class="ai-field"><label>服务商</label><div class="ai-chips">' + presetOptions(c.provider) + '</div>' +
            '<div class="ai-hint" id="ai-preset-note">' + esc(p.note) +
            (p.url ? '　<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">获取 API Key ↗</a>' : '') + '</div></div>' +
          '<div class="ai-field"><label for="ai-base">接口地址（Base URL）</label>' +
            '<input id="ai-base" type="text" spellcheck="false" placeholder="https://api.deepseek.com/v1" value="' + esc(c.baseUrl) + '" /></div>' +
          '<div class="ai-field"><label for="ai-key">API Key</label>' +
            '<div class="ai-key-wrap"><input id="ai-key" type="password" spellcheck="false" autocomplete="off" placeholder="sk-..." value="' + esc(c.apiKey) + '" />' +
            '<button type="button" class="ai-eye" id="ai-key-eye" aria-label="显示 Key">👁</button></div></div>' +
          modelPickerHtml('text', c) +
          modelPickerHtml('vision', c) +
          '<label class="ai-check"><input type="checkbox" id="ai-remember"' + (c.remember ? ' checked' : '') + ' /> 在这台设备上记住（关闭表示只在本次会话有效）</label>' +
          '<div class="ai-note">Key 只保存在本机浏览器，不上传服务器。请勿在公用电脑勾选"记住"；本站若存在前端漏洞，Key 可能被读取，建议用只充少量余额的 Key。</div>' +
          '<div class="ai-hint" style="margin:-4px 0 12px">浏览器直连已实测可用：<b>DeepSeek、硅基流动、通义千问、Kimi</b>。智谱与 OpenAI 官方接口不支持浏览器直连（会被跨域拦截），需自建 one-api / new-api 代理后填代理地址。</div>' +
          '<div class="ai-test-row"><button type="button" class="btn btn-sm" id="ai-test">测试连接</button>' +
            '<span id="ai-test-out" class="small muted"></span></div>' +
          '<div id="ai-usage-box">' + usageHtml() + '</div>' +
        '</div>' +
        '<div class="ai-set-foot">' +
          '<button type="button" class="btn btn-ghost btn-sm" id="ai-clear">清除已保存配置</button>' +
          '<div style="margin-left:auto;display:flex;gap:8px">' +
            '<button type="button" class="btn" data-ai-close="1">取消</button>' +
            '<button type="button" class="btn btn-primary" id="ai-save">保存</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function openSettings(onSaved) {
    if (overlay) return;
    var c = config();
    overlay = document.createElement('div');
    overlay.className = 'ai-set-overlay';
    overlay.innerHTML = settingsHtml(c);
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    var draft = {
      provider: c.provider, baseUrl: c.baseUrl,
      apiKey: c.apiKey, model: c.model, visionModel: c.visionModel,
      models: c.models.slice(), visionModels: c.visionModels.slice(), remember: c.remember
    };

    function $(id) { return overlay.querySelector('#' + id); }
    function collect() {
      draft.baseUrl = $('ai-base') ? $('ai-base').value.trim() : draft.baseUrl;
      draft.apiKey = $('ai-key') ? $('ai-key').value.trim() : draft.apiKey;
      draft.remember = $('ai-remember') ? $('ai-remember').checked : draft.remember;
      if (!draft.model && draft.models.length) draft.model = draft.models[0];
      if (!draft.visionModel && draft.visionModels.length) draft.visionModel = draft.visionModels[0];
      return draft;
    }

    function redrawPickers() {
      ['text', 'vision'].forEach(function (kind) {
        var box = $('ai-' + kind + '-list');
        if (!box) return;
        var list = kind === 'vision' ? draft.visionModels : draft.models;
        var cur = kind === 'vision' ? draft.visionModel : draft.model;
        box.innerHTML = list.length ? list.map(function (m) {
          return '<span class="ai-model-chip' + (m === cur ? ' active' : '') + '">' +
            '<button type="button" class="ai-model-pick" data-ai-pick="' + esc(m) + '">' + esc(m) +
            (m === cur ? ' · 当前' : '') + '</button>' +
            '<button type="button" class="ai-model-del" data-ai-del="' + esc(m) + '" aria-label="移除">×</button></span>';
        }).join('') : '<span class="ai-hint">还没有添加模型</span>';
      });
    }

    function close() {
      if (!overlay) return;
      var el = overlay;
      overlay = null;
      document.body.style.overflow = '';
      if (el.parentNode) el.parentNode.removeChild(el);
    }

    function tip(text, ok) {
      var el = $('ai-test-out');
      if (!el) return;
      el.textContent = text;
      el.style.color = ok ? 'var(--teal-700, #0f766e)' : '#b3261e';
    }

    overlay.addEventListener('click', async function (e) {
      var t = e.target;
      var closer = t.closest ? t.closest('[data-ai-close]') : null;
      if (closer) { close(); return; }

      var addBtn = t.closest ? t.closest('[data-ai-add]') : null;
      if (addBtn) {
        var ak = addBtn.dataset.aiAdd;
        var ainput = $('ai-' + ak + '-input');
        var av = ainput ? ainput.value.trim() : '';
        if (!av) { tip('先填模型名', false); return; }
        var alist = ak === 'vision' ? draft.visionModels : draft.models;
        if (alist.indexOf(av) < 0) alist.push(av);
        if (ak === 'vision') { if (!draft.visionModel) draft.visionModel = av; }
        else { if (!draft.model) draft.model = av; }
        if (ainput) ainput.value = '';
        redrawPickers();
        return;
      }
      var pick = t.closest ? t.closest('[data-ai-pick]') : null;
      if (pick) {
        var pkind = pick.closest('[data-ai-kind]');
        if (pkind && pkind.dataset.aiKind === 'vision') draft.visionModel = pick.dataset.aiPick;
        else draft.model = pick.dataset.aiPick;
        redrawPickers();
        return;
      }
      var del = t.closest ? t.closest('[data-ai-del]') : null;
      if (del) {
        var dk = del.closest('[data-ai-kind]');
        var dkind = dk ? dk.dataset.aiKind : 'text';
        var name = del.dataset.aiDel;
        var arr = dkind === 'vision' ? draft.visionModels : draft.models;
        var idx = arr.indexOf(name);
        if (idx >= 0) arr.splice(idx, 1);
        if (dkind === 'vision') { if (draft.visionModel === name) draft.visionModel = arr[0] || ''; }
        else { if (draft.model === name) draft.model = arr[0] || ''; }
        redrawPickers();
        return;
      }
      var fetchBtn = t.closest ? t.closest('[data-ai-fetch]') : null;
      if (fetchBtn) {
        var fk = fetchBtn.dataset.aiFetch;
        collect();
        if (!draft.baseUrl || !draft.apiKey) { tip('先填接口地址和 API Key', false); return; }
        fetchBtn.disabled = true; fetchBtn.textContent = '读取中…';
        try {
          var prev = config();
          save(draft);                       // 临时用当前草稿配置请求 /models
          var models = [];
          try { models = await listModels(); } finally { save(prev); }
          var out = $('ai-' + fk + '-fetch');
          if (out) {
            out.innerHTML = models.length
              ? '<div class="ai-fetch-list">可用模型（点击加入）：' + models.slice(0, 60).map(function (m) {
                  return '<button type="button" class="ai-fetch-chip" data-ai-fetch-pick="' + esc(m) +
                    '" data-ai-fetch-kind="' + fk + '">' + esc(m) + '</button>';
                }).join('') + '</div>'
              : '该接口没有返回模型列表，可手动填写模型名。';
          }
          tip(models.length ? '读取到 ' + models.length + ' 个模型' : '接口未返回模型列表', !!models.length);
        } catch (e2) { tip('读取失败：' + humanError(e2), false); }
        fetchBtn.disabled = false; fetchBtn.textContent = '从接口读取';
        return;
      }
      var fetchPick = t.closest ? t.closest('[data-ai-fetch-pick]') : null;
      if (fetchPick) {
        var fpk = fetchPick.dataset.aiFetchKind;
        var fv = fetchPick.dataset.aiFetchPick;
        var farr = fpk === 'vision' ? draft.visionModels : draft.models;
        if (farr.indexOf(fv) < 0) farr.push(fv);
        if (fpk === 'vision') { if (!draft.visionModel) draft.visionModel = fv; }
        else { if (!draft.model) draft.model = fv; }
        redrawPickers();
        return;
      }

      var chip = t.closest ? t.closest('[data-ai-preset]') : null;
      if (chip) {
        var p = presetOf(chip.dataset.aiPreset);
        draft.provider = p.id;
        if (p.base) draft.baseUrl = p.base;
        draft.models = toList(draft.models, p.text || draft.model);
        if (p.text) draft.model = p.text;
        if (p.id !== 'custom') {
          draft.visionModels = toList(draft.visionModels, p.vision || '');
          draft.visionModel = p.vision || '';
        }
        overlay.querySelectorAll('[data-ai-preset]').forEach(function (b) {
          b.classList.toggle('active', b.dataset.aiPreset === p.id);
        });
        if ($('ai-base')) $('ai-base').value = draft.baseUrl;
        redrawPickers();
        if ($('ai-preset-note')) {
          $('ai-preset-note').innerHTML = esc(p.note) +
            (p.url ? '　<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">获取 API Key ↗</a>' : '');
        }
        return;
      }

      if (t.closest && t.closest('#ai-key-eye')) {
        var keyEl = $('ai-key');
        if (keyEl) keyEl.type = keyEl.type === 'password' ? 'text' : 'password';
        return;
      }

      if (t.closest && t.closest('#ai-usage-clear')) {
        clearUsage();
        var box = $('ai-usage-box');
        if (box) box.innerHTML = usageHtml();
        return;
      }

      if (t.closest && t.closest('#ai-clear')) {
        if (!window.confirm('清除本机保存的 AI 接口配置？')) return;
        clear();
        close();
        if (typeof onSaved === 'function') onSaved(null);
        return;
      }

      if (t.closest && t.closest('#ai-test')) {
        collect();
        if (!draft.baseUrl || !draft.apiKey || !draft.model) { tip('先把地址、Key、模型名填完整', false); return; }
        var btn = $('ai-test');
        btn.disabled = true;
        btn.textContent = '测试中…';
        tip('正在请求服务商…', true);
        var res = await test(draft);
        tip(res.message, res.ok);
        btn.disabled = false;
        btn.textContent = '测试连接';
        var ub = $('ai-usage-box');
        if (ub) ub.innerHTML = usageHtml();   // 测试请求不计入用量，刷新保持同步
        return;
      }

      if (t.closest && t.closest('#ai-save')) {
        collect();
        if (!draft.baseUrl || !draft.apiKey || !draft.model) { tip('地址、Key、模型名都不能为空', false); return; }
        if (!/^https?:\/\//i.test(draft.baseUrl)) { tip('地址要以 http:// 或 https:// 开头', false); return; }
        if (!save(draft)) { tip('浏览器拒绝写入本地存储（可能是隐私模式），请允许本站保存数据', false); return; }
        close();
        if (typeof onSaved === 'function') onSaved(config());
      }
    });

    document.addEventListener('keydown', escClose);
    function escClose(ev) { if (ev.key === 'Escape') { document.removeEventListener('keydown', escClose); close(); } }

    var first = $('ai-key') || $('ai-base');
    if (first) { try { first.focus(); } catch (e) {} }
  }

  // 概要文本，用于在界面上显示当前用的是谁的额度
  function summary() {
    var c = config();
    if (!c.baseUrl || !c.apiKey || !c.model) {
      return { text: '未配置', label: '未配置', model: '', tokens: sessionUsage().total };
    }
    return {
      text: presetOf(c.provider).label + ' · ' + c.model,
      label: presetOf(c.provider).label,
      model: c.model,
      tokens: sessionUsage().total
    };
  }

  window.AIProvider = {
    PRESETS: PRESETS,
    presetOf: presetOf,
    config: config,
    save: save,
    clear: clear,
    isConfigured: isConfigured,
    listModels: listModels,
    chat: chat,
    test: test,
    humanError: humanError,
    openSettings: openSettings,
    summary: summary,
    maskKey: maskKey,
    usage: sessionUsage,
    clearUsage: clearUsage,
    fmtNum: fmtNum
  };
})();
