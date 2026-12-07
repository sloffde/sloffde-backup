// 尝试在 Node 中模拟浏览器，实际调用一次后端大模型（验证接口连通性）
var store = {};
var mem = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
global.window = global;
global.self = global;
global.localStorage = mem;
global.sessionStorage = mem;
global.navigator = { userAgent: 'Mozilla/5.0' };
global.location = {
  origin: 'https://study-resources-96400.app.workbuddy.host',
  href: 'https://study-resources-96400.app.workbuddy.host/quiz.html',
  search: ''
};
global.document = { cookie: '' };
global.btoa = function (s) { return Buffer.from(s, 'binary').toString('base64'); };
global.atob = function (s) { return Buffer.from(s, 'base64').toString('binary'); };

require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, 'wb-sdk.js'), 'utf8'));
require('../../config.js');
var cfg = global.APP_PUBLIC_CONFIG;
console.log('SDK loaded:', !!global.WorkBuddyCloud);

var cloud = global.WorkBuddyCloud.createWorkBuddyCloud({
  endpoint: cfg.endpoint,
  oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
  publishableKey: cfg.publishableKey
});

(async function () {
  var models = await cloud.llm.models.list();
  console.log('models:', models.length, 'first:', models[0] && models[0].id);
  var text = '';
  var stream = cloud.llm.chat.completions.create({
    model: process.argv[2] || 'auto',
    messages: [
      { role: 'system', content: 'You are a helpful assistant. Reply with JSON only.' },
      { role: 'user', content: '输出 JSON：{"answer":"A","explain":"测试","basis":""}' }
    ],
    stream: true,
    temperature: 0.2
  });
  for await (const chunk of stream) {
    var d = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
    if (d && d.content) text += d.content;
  }
  console.log('AI RESULT:', text.slice(0, 300));
})().catch(function (e) {
  console.error('AI CALL ERROR:', e && e.error ? JSON.stringify(e.error) : (e && e.message) || e);
  process.exitCode = 1;
});
