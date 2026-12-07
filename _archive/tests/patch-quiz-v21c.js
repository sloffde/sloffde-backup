const fs = require('fs');
const p = 'quiz.js';
let s = fs.readFileSync(p, 'utf8');
function rep(from, to) {
  if (!s.includes(from)) { console.error('MISS: ' + from.slice(0, 60)); process.exit(1); }
  s = s.split(from).join(to);
}

// 1) askVision：单模型调用，去掉候选循环
rep(`    var ids = await visionModelCandidates(), lastErr = null;
    for (var i = 0; i < ids.length; i++) {
      try {
        return await askModel(ids[i], OCR_SYSTEM, content, 0.1);
      } catch (e) {
        lastErr = e;
        var code = (e && e.error && e.error.code) || '';
        if (code === 'model_not_granted' || code === 'model_unavailable' || code === 'model_not_found') continue;
        if (code.indexOf('quota_') === 0 || code.indexOf('auth_') === 0 || code.indexOf('request_') === 0) throw e;
        continue;
      }
    }
    throw lastErr || new Error('图片识别失败，请稍后重试');
  }`,
`    var ids = await visionModelCandidates();
    return await askModel(ids[0], OCR_SYSTEM, content, 0.1);
  }`);

// 2) aiErrorText：全部交给 AIProvider 归类
const start = s.indexOf('  function aiErrorText(e) {');
const endAnchor = '\n  function aiPanelHtml(idx, hit, note) {';
const end = s.indexOf(endAnchor, start);
if (start < 0 || end < 0) { console.error('aiErrorText boundary miss'); process.exit(1); }
const block = `  // 错误文案统一由 AIProvider 归类（401/429/CORS/未配置/无图片模型…）
  function aiErrorText(e) {
    if (window.AIProvider && e && e.error && e.error.code) return AIProvider.humanError(e);
    return errMessage(e, 'AI 生成失败，请稍后重试');
  }`;
s = s.slice(0, start) + block + s.slice(end);

// 3) 去掉不再使用的中转状态
s = s.replace("    aiModelId: '',\n", '');

fs.writeFileSync(p, s);
console.log('askVision + aiErrorText simplified');
