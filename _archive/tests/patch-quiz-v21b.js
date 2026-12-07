const fs = require('fs');
const p = 'quiz.js';
let s = fs.readFileSync(p, 'utf8');
let n = 0;
function rep(from, to) {
  if (!s.includes(from)) { console.error('MISS: ' + from.slice(0, 60)); process.exit(1); }
  s = s.split(from).join(to);
  n++;
}

// 1) 头部：不再有平台额度分支
rep(`  // 自带额度模式：AI 请求直连使用者自己填的接口，不经过本站后端
  function aiOwnMode() {
    return !!(window.AIProvider && AIProvider.mode() === 'own');
  }
  // 自带额度时放宽上限：花的是用户自己的钱，这里只做事故保护
  function aiCallCap() { return aiOwnMode() ? 300 : 100; }`,
`  // AI 一律走使用者自己填的接口：请求从浏览器直达服务商，不经过本站后端
  function aiOwnMode() {
    return !!(window.AIProvider && AIProvider.isConfigured());
  }
  // 花的是使用者自己的钱，这里只做异常保护
  function aiCallCap() { return 300; }`);

// 2) 模型候选：只认配置里那一个
rep(`  // 模型目录里的模型并非都对本应用开放，因此生成候选并按顺序实际尝试，成功后记住可用模型
  async function aiModelCandidates() {
    if (aiOwnMode()) {
      var own = AIProvider.config();
      if (!own.model) throw aiNotConfiguredError();
      return [own.model];
    }
    if (state.aiModelId) return [state.aiModelId];
    var list = await cloud.llm.models.list();
    if (!Array.isArray(list) || !list.length) throw new Error('当前没有可用的 AI 模型，请稍后再试');
    var usable = list.filter(function (m) { return m && m.disabled !== true && m.enabled !== false && m.id; });
    if (!usable.length) throw new Error('当前没有可用的 AI 模型，请稍后再试');
    var ids = [];
    usable.filter(function (m) { return m.id === 'auto'; }).forEach(function (m) { ids.push(m.id); });
    usable.forEach(function (m) { if (ids.indexOf(m.id) < 0) ids.push(m.id); });
    return ids.slice(0, 6);
  }`,
`  async function aiModelCandidates() {
    var own = window.AIProvider ? AIProvider.config() : null;
    if (!own || !own.model) throw aiNotConfiguredError();
    return [own.model];
  }`);

// 3) 调用：直连用户接口
rep(`  async function askModel(model, systemPrompt, userContent, temperature) {
    // 自带额度：浏览器直连使用者配置的 OpenAI 兼容接口
    if (aiOwnMode()) {
      return await AIProvider.chat({
        model: model,
        messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
        stream: true,
        temperature: typeof temperature === 'number' ? temperature : 0.2
      });
    }
    var text = '';
    var stream = cloud.llm.chat.completions.create({
      model: model,
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
      stream: true,
      temperature: typeof temperature === 'number' ? temperature : 0.2
    });
    for await (const chunk of stream) {
      var delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
      if (delta && delta.content) text += delta.content;
    }
    return text;
  }`,
`  async function askModel(model, systemPrompt, userContent, temperature) {
    return await AIProvider.chat({
      model: model,
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
      stream: true,
      temperature: typeof temperature === 'number' ? temperature : 0.2
    });
  }`);

// 4) 单模型，不再轮询候选
rep(`  async function askWithFallback(systemPrompt, userPrompt) {
    var candidates = await aiModelCandidates();
    var text = '', lastErr = null;
    for (var mi = 0; mi < candidates.length; mi++) {
      try {
        text = await askModel(candidates[mi], systemPrompt, userPrompt);
        state.aiModelId = candidates[mi];
        return text;
      } catch (me) {
        lastErr = me;
        var mcode = (me && me.error && me.error.code) || '';
        if (mcode === 'model_not_granted' || mcode === 'model_unavailable' || mcode === 'model_not_found') continue;
        throw me;
      }
    }
    throw lastErr || new Error('AI 没有返回内容，请重试');
  }`,
`  async function askWithFallback(systemPrompt, userPrompt) {
    var candidates = await aiModelCandidates();
    return await askModel(candidates[0], systemPrompt, userPrompt);
  }`);

// 5) 视觉模型候选
rep(`  async function visionModelCandidates() {
    if (aiOwnMode()) {
      var own = AIProvider.config();
      var v = own.visionModel || own.model;
      if (!v) throw aiNotConfiguredError();
      return [v];
    }
    var list = await cloud.llm.models.list();
    var usable = (Array.isArray(list) ? list : []).filter(function (m) {
      return m && m.id && m.enabled !== false && m.disabled !== true && m.supportsImages !== false;
    });
    if (!usable.length) throw new Error('当前没有支持图片识别的 AI 模型，请稍后再试');
    var ids = [];
    usable.forEach(function (m) { if (m.id === 'auto' && ids.indexOf('auto') < 0) ids.push('auto'); });
    usable.forEach(function (m) { if (ids.indexOf(m.id) < 0) ids.push(m.id); });
    return ids.slice(0, 5);`,
`  async function visionModelCandidates() {
    var own = window.AIProvider ? AIProvider.config() : null;
    if (!own) throw aiNotConfiguredError();
    var v = own.visionModel || own.model;
    if (!v) throw aiNotConfiguredError();
    return [v];`);

fs.writeFileSync(p, s);
console.log('replaced blocks: ' + n);
