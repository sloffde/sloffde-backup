const fs = require('fs');
const p = '_archive/tests/test-v20-boot.js';
let s = fs.readFileSync(p, 'utf8');

s = s.replace("    version: '20261206v20',", '    version: VERSION,');

// config.js 里的 version 断言：只校验字段存在
s = s.replace('/version:\\s*"20261206v20"/.test(cfg)', '/version:\\s*["\']/.test(cfg)');

// auth.js 引入断言：不绑定具体版本号
s = s.replace('/auth\\.js\\?v=20261206v20/.test(h)', '/auth\\.js\\?v=/.test(h)');

// 版本号统一断言：等于 config.js 的 version
s = s.replace("vs.every((v) => v === '20261206v20')", 'vs.every((v) => v === VERSION)');

// boot() 里剥离脚本标签的正则加上 ai-client.js
s = s.replace(
  '(?:cdn\\.jsdelivr|vendor\\/|config\\.js|auth\\.js|app\\.js|quiz\\.js|wrong\\.js|wrong-store\\.js)',
  '(?:cdn\\.jsdelivr|vendor\\/|config\\.js|auth\\.js|ai-client\\.js|app\\.js|quiz\\.js|wrong\\.js|wrong-store\\.js)'
);

// 测试环境真实加载 ai-client.js
s = s.replace(
  "['config.js', 'auth.js', 'wrong-store.js'].forEach(run);",
  "['config.js', 'ai-client.js', 'auth.js', 'wrong-store.js'].forEach(run);"
);

fs.writeFileSync(p, s);
console.log('patched');
