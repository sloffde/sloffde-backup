const fs = require('fs');
function edit(file, from, to) {
  let s = fs.readFileSync(file, 'utf8');
  if (!s.includes(from)) { console.error('MISS in ' + file + ': ' + from.slice(0, 70)); process.exit(1); }
  s = s.split(from).join(to);
  fs.writeFileSync(file, s);
  console.log('ok ' + file);
}

// 图片识别的 callout 末尾补一句：需要图片模型
edit('manual.html',
  '识别到的试卷标题会用作题库标题。',
  '识别到的试卷标题会用作题库标题。<b>图片与扫描件需要「图片模型」：</b>在「AI 接口设置」里单独填一个支持视觉的模型（如 <code>glm-4v-flash</code>、<code>qwen-vl-plus</code>、<code>Qwen/Qwen2-VL-7B-Instruct</code>），留空则图片识题会提示先补模型。'
);

// 在 6. 之前新增 5.7 接口设置小节
const anchor = '<h2 id="s6">';
const add = `<h3>5.7 AI 接口设置（自带额度）</h3>
      <p>全站 AI 能力（生成答案与解析、AI 补全、图片 / 扫描件识题）都使用使用者自己的接口，不再走平台额度。入口有两个：答题页工具栏的「⚙ AI 接口」，或主站顶栏「更多 ▾ → AI 接口设置」，三页共用同一份配置。</p>
      <div class="step"><span class="tag">步骤 1</span>选服务商。内置 DeepSeek、硅基流动、通义千问、Kimi、智谱 GLM、OpenAI 与「自定义（OpenAI 兼容）」，选中会自动填好 Base URL 与推荐模型。</div>
      <div class="step"><span class="tag">步骤 2</span>填 API Key（在服务商控制台创建）。点「测试连接」可立即验证地址、Key 与模型是否可用，成功会显示读取到的模型数量。</div>
      <div class="step"><span class="tag">步骤 3</span>需要图片识题就再填「图片模型」；纯文字使用可留空。</div>
      <div class="step"><span class="tag">步骤 4</span>点「保存」。勾选「在这台设备上记住」会存在 localStorage，取消勾选则只在本次会话有效。</div>
      <div class="callout warn"><strong>跨域（CORS）限制：</strong>已实测 DeepSeek、硅基流动、通义千问、Kimi 支持浏览器直连；<b>智谱与 OpenAI 官方接口不允许浏览器跨域请求</b>，会提示「连不上该地址」。这两种需要自建 one-api / new-api 反向代理，把 Base URL 填成代理地址即可。</div>
      <div class="callout"><strong>用量与费用：</strong>设置窗口底部显示本次会话的输入 / 输出 / 合计 token 数与调用次数（来自服务商返回的 usage）。「测试连接」产生的少量 token 不计入统计。关闭浏览器后统计清零，账单请以服务商后台为准。</div>

      <h2 id="s6">`;

edit('manual.html', anchor, add);

// README
edit('README.md',
  '| `quiz.html` / `quiz.js` | 答题页：题库加载、识别、AI 解析、私密题库（`?pf=<id>`） |',
  '| `quiz.html` / `quiz.js` | 答题页：题库加载、识别、AI 解析（自带额度）、私密题库（`?pf=<id>`） |\n| `ai-client.js` | AI 接口客户端：OpenAI 兼容调用、SSE 流式、用量统计、`⚙ AI 接口设置` 弹窗（Key 只存本机） |'
);
