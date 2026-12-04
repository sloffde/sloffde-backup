# SLOFFDE · 本科医学生学习资料共享平台

静态站点 + WorkBuddy 云后端（PostgreSQL / Storage / Auth）的本科医学生资料共享平台。

**线上地址**：https://study-resources-96400.app.workbuddy.host/?sharecode=IRVZDGUFPK

> 本仓库是完整备份：包含当前线上源码、全部历史版本快照、测试脚本与预览截图。

## 当前源码（站点根目录）

| 文件 | 作用 |
|---|---|
| `index.html` | 主站入口：首页 / 历年题 / 学习笔记 / 资料库 / 管理后台 / 反馈建议 |
| `app.js` | 主站逻辑：资料浏览、筛选、上传、批量整理、友链、后台、反馈 |
| `quiz.html` / `quiz.js` | 独立答题页：题库加载、答题判分、AI 解析、结果页 |
| `wrong.html` / `wrong.js` / `wrong-store.js` | 本地错题本：游客/账号分区、连对 2 次掌握、重做模式 |
| `manual.html` | 完整操作手册 |
| `styles.css` / `quiz.css` / `wrong.css` | 样式 |
| `config.js` | 公开配置（endpoint / publishableKey，**非密钥**） |
| `vendor/` | 第三方库：JSZip / docx-preview / SheetJS / PDF.js / marked / DOMPurify |

## 历史版本（backups/）

- `v1.0` — 初始完整快照
- `v1.1` — 帮助中心合并 / 访问监控 / 卡片-列表视图
- `v1.2` — 首页门户卡居中
- `v1.3` — 本地错题本
- `v1.4` — 连对 2 次才掌握（记录在 v1.3 目录内）
- `v1.5` — 管理员专属上传 / 反馈建议区 / 安全加固
- `v1.6` — 内嵌刷题接入错题本
- `2026-11-30-*` — 各功能迭代前的中间快照与测试

每个版本目录含 `README.txt` 说明、改动前文件快照、测试脚本 `test-*.js`、预览页与截图 `shots/`。

## 本地运行

```bash
# 纯静态站点，任意静态服务器即可
python -m http.server 8000
# 打开 http://localhost:8000/?sharecode=IRVZDGUFPK
```

云端数据读写依赖 WorkBuddy 云 SDK（CDN 引入），本地预览可看到界面但数据操作需线上环境。

## 测试

```bash
npm install jsdom
NODE_PATH=./node_modules node backups/v1.6/test-inline-wrong.js
NODE_PATH=./node_modules node backups/v1.6/test-guest-e2e.js
```

全量回归：遍历 `backups/**/test-*.js` 执行。已知 2 个历史遗留测试桩问题（`test-auth.js` 缺 `typeOf` 注入、`test-quiz-ui.js` 用例名含 ✗ 被误判），与生产代码无关。
