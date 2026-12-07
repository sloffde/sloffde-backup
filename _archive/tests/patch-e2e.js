const fs = require('fs');
const p = '_archive/tests/e2e-ai-local.js';
let s = fs.readFileSync(p, 'utf8');

// 假接口：流式末尾带 usage；非流式响应也带 usage
s = s.replace(
  "      res.write('data: [DONE]\\n\\n');",
  "      res.write('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 88, completion_tokens: 12, total_tokens: 100 } }) + '\\n\\n');\n      res.write('data: [DONE]\\n\\n');"
);
s = s.replace(
  "res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }] }));",
  "res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }));"
);

// 页面里加用量输出
s = s.replace(
  "  var t = await AIProvider.test();\n  lines.push('test ok=' + t.ok + ' via=' + t.via + ' msg=' + t.message);",
  "  var t = await AIProvider.test();\n  lines.push('test ok=' + t.ok + ' via=' + t.via + ' msg=' + t.message);\n\n  var u = AIProvider.usage();\n  lines.push('usage calls=' + u.calls + ' prompt=' + u.prompt + ' completion=' + u.completion + ' total=' + u.total);"
);

// 断言
s = s.replace(
  "      ['测试连接', /test ok=true/.test(text)]",
  "      ['测试连接', /test ok=true/.test(text)],\n      ['用量累计（流式 100 + 非流式 10）', /usage calls=2 prompt=95 completion=15 total=110/.test(text)],\n      ['测试不污染用量', /usage calls=2/.test(text)]"
);

fs.writeFileSync(p, s);
console.log('e2e patched');
