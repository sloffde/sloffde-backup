const fs = require('fs');
const p = '_archive/tests/preview-ai.html';
let s = fs.readFileSync(p, 'utf8');

const start = s.indexOf('  <script src="../../study-resources/ai-client.js"></script>');
const end = s.indexOf('</body>');
if (start < 0 || end < 0) { console.error('boundary fail'); process.exit(1); }

const block = `  <script src="../../study-resources/ai-client.js"></script>
  <script>
    var q = new URLSearchParams(location.search);
    if (q.get('empty') === '1') {
      AIProvider.clear();
      AIProvider.clearUsage();
    } else {
      AIProvider.save({
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-demo-1234567890abcdef',
        model: 'deepseek-chat', visionModel: '', remember: true
      });
      // 造一段会话用量，展示统计面板
      sessionStorage.setItem('sloffde.ai.usage.v1', JSON.stringify({
        calls: 7, prompt: 5230, completion: 1480, total: 6710, noUsage: 0, model: 'deepseek-chat'
      }));
    }

    // 工具栏中的 AI 状态 pill（与答题页一致）
    var st = AIProvider.summary();
    var used = st.tokens ? ' · ' + AIProvider.fmtNum(st.tokens) + ' tokens' : '';
    document.getElementById('acts').innerHTML =
      '<span class="ai-pill' + (st.model ? ' own' : '') + '">AI · ' + (st.text || '未配置').replace(/</g, '&lt;') + used + '</span>' +
      '<button class="fake-btn">⚙ AI 接口</button>';

    AIProvider.openSettings();
    setTimeout(function () {
      var out = document.querySelector('#ai-test-out');
      if (out && q.get('test')) {
        out.textContent = q.get('test') === 'fail'
          ? '额度不足或请求过于频繁（429），请到服务商后台查看余额'
          : '接口连通，读取到 46 个模型';
        out.style.color = q.get('test') === 'fail' ? '#b3261e' : 'var(--teal-700, #0f766e)';
      }
    }, 60);
  </script>
`;
s = s.slice(0, start) + block + s.slice(end);
fs.writeFileSync(p, s);
console.log('preview rewritten');
