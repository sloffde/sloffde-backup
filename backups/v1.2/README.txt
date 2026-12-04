v1.2 — 2026-12-01
基线：v1.1（backups/v1.1）

改动：首页门户区居中
1. 「左品牌 + 右两个入口」的横铺长条 → 一块 820px 门户卡，水平居中（margin auto + max-width），内容居中（品牌 / 副标题 / 数字统计 / 两个入口卡 / 免责声明行）。
2. 新增 .home-stage 把「门户卡 + 脚注」整体在视口内垂直居中（min-height: calc(100dvh - 150px) + flex justify-center）；≤760px 关掉竖向居中，避免手机多出空白。
3. 入口卡区 max-width 500 居中；统计条 justify-content: center；免责声明行居中。
4. 卡片加了很淡的投影（0 10px 30px -18px），让居中的块从背景里浮起来。

关键版本串：app.js / styles.css / manual.html ?v=20261130v12，脚注 v1.2
回归：backups/*/test-*.js 共 573 项断言全过（本目录 test-home.js 22 项）

文件：
- before/            改动前的 v1.1 三件套（app.js / styles.css / index.html）
- preview.html       改后预览壳（假数据）
- before-preview.html 改前预览壳
- mobile-home.html / before-mobile.html  390px 手机壳
- compare.html       前后对照页
- shots/             对照截图（before/after × 1440 / 1280 / 390）
