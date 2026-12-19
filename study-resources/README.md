# SLOFFDE · 本科医学生学习资料共享平台

静态站点 + 腾讯云 CloudBase 后端（PostgreSQL / pgstore / Auth）的本科医学生资料共享平台。

**线上地址**：https://sloffde-bright-mongoose-d4frw1veb46b44c5.webapps.tcloudbase.com/

- 环境：`bright-mongoose-d4frw1veb46b44c5`（国内站，上海）
- 应用服务名：`sloffde`
- 目标域名：`www.yixuexueye.cn`（需 SSL 证书、DNS TXT 归属校验与 CNAME 解析后绑定）
- 后端已全量迁移到 CloudBase：20 张业务表、595 行数据、279 个文件、17 个用户账号，前端不再依赖 WorkBuddy Cloud。
- `cloudbase-adapter.js` 把 CloudBase SDK 包装成原项目使用的接口，业务代码无需逐处改写。
- 登录方式：用户名密码（管理员发放邮箱账号与临时密码）；旧 OAuth 登录已下线。
- 迁移脚本与用户临时密码清单位于项目根目录 `tools/` 与 `cloudbase/`（请勿公开临时密码清单）。
- 首页（v3.4）为极简搜索门户：保留站点文字、居中窄搜索框、下方「历年题 / 学习笔记」两个入口；**顶栏导航只在非首页视图与其它页面显示**（`body.home-mode` 控制，见 `styles.css`）。
- 已开放 MCP 只读接口：`https://bright-mongoose-d4frw1veb46b44c5-1546088574.ap-shanghai.app.tcloudbase.com/mcp`，用户说明见 `mcp.html`，服务端源码见项目根 `mcp/` 与云函数 `cloudfunctions/sloffde-mcp/`。

## 角色体系（v2.0）

| 角色 | 权限 |
|---|---|
| 访客 | 浏览 / 搜索 / 答题 / 记错题（本机） / 提交反馈 |
| 普通用户 | 以上 + 「我的文件」私密空间（上传、AI 识题、申请贡献）+ 错题云端同步 |
| 学生会 manager | 以上 + 维护资料 / 文件夹 / 科目 / 公告 / 友链 + 处理反馈 + 贡献审核 |
| 管理员 admin | 以上 + 用户与权限（任免学生会、转让管理员）+ 访问监控 |

- 全站**仅一位管理员**（数据库唯一部分索引保证）；初始管理员只认指定邮箱（`config.js` 的 `initialAdminEmail`），不再「谁先注册谁当」。
- 权限必须落在数据库 RLS：`is_admin()` / `can_edit()` 两个 SECURITY DEFINER 函数读 `roles` 表。

## 源码结构（站点根目录）

| 文件 | 作用 |
|---|---|
| `index.html` / `app.js` | 主站：资料浏览、我的文件、管理后台、反馈、贡献审核 |
| `quiz.html` / `quiz.js` | 答题页：题库加载、识别、AI 解析（自带额度）、私密题库（`?pf=<id>`） |
| `ai-client.js` | AI 接口客户端：OpenAI 兼容调用、SSE 流式、用量统计、`⚙ AI 接口设置` 弹窗（Key 只存本机） |
| `wrong.html` / `wrong.js` / `wrong-store.js` | 错题本：localStorage 缓存 + 登录后云端同步（防抖上传、失败降级） |
| `auth.js` | 三页共用的密码登录弹窗、用户区、角色获取（`AppAuth`） |
| `cloudbase-adapter.js` | CloudBase SDK 适配层：兼容原 `WorkBuddyCloud` 接口，负责数据库 / 登录 / 文件 |
| `footer.js` | 全站统一页脚：显示备案号（`config.js` 的 `icpNumber`） |
| `manual.html` | 完整操作手册（带顶栏导航） |
| `mcp.html` | MCP 接入说明页：端点、客户端配置、工具清单、curl 示例 |
| `config.js` | 公开配置：CloudBase env / publishableKey（**非密钥**）+ `version` / `shareCode` / `icpNumber` |
| `styles.css` / `quiz.css` / `wrong.css` | 样式 |
| `vendor/` | 第三方库：JSZip / docx-preview / SheetJS / PDF.js / marked / DOMPurify |
| `tools/sync-assets.js` | 把 HTML 里所有 `?v=` 版本号同步成 `config.js` 的 `version` |

**版本号只需改 `config.js` 一处**：

```bash
node tools/sync-assets.js
```

## 数据库（v2.0 新增/变更）

| 表 | 说明 |
|---|---|
| `roles` | `user_id` 主键、`role ∈ {admin, manager}`；`roles_single_admin` 唯一部分索引保证只有一个 admin |
| `wrongbook_items` | 错题云端副本，主键 `(user_id, fp)`，仅本人可读写 |
| `private_files` | 私密文件库 + 贡献状态（`private / pending / approved / rejected`）；触发器阻止普通用户伪造审核结果 |
| `quiz_banks` | 新增 `visibility`（`public / private`）与 `private_file_id` |
| `site_visits` | 新增 `visit_date` + `(visitor_id, visit_date)` 唯一索引，配合 `track_visit()` 按日去重 |
| `admins` | v1 旧表，已迁移到 `roles`，仅保留作档，不再使用 |

关键函数：`role_of()` / `is_admin()` / `can_edit()` / `admin_exists()` / `claim_initial_admin()` / `transfer_admin()` / `track_visit()` / `private_files_guard()`。

存储：公开资料走 `shared/<uid>/resources/`；私密文件走 `shared/<uid>/private/`，仅本人可读写、admin + manager 可读（审核预览）。

## MCP 接口（v3.4）

- 传输：Streamable HTTP（JSON-RPC 2.0），由 CloudBase HTTP 云函数 `sloffde-mcp` + 网关路由 `/mcp` 提供；本地也可以用 `node ../mcp/stdio-server.js`（stdio）或 `node ../mcp/http-server.js`（HTTP，端口 9000）。
- 工具：`site_info`、`site_stats`、`list_subjects`、`list_folders`、`search_resources`、`get_resource`、`list_quiz_banks`，只读访问 CloudBase 公开数据，`get_resource` 会返回限时签名下载直链。
- 客户端配置、curl 示例与工具参数详见 `mcp.html` 与 `../mcp/README.md`。

## 本地运行

```bash
python -m http.server 8000
# 打开 http://localhost:8000/?sharecode=IRVZDGUFPK
```

## 测试

历史版本快照与测试脚本已移到部署目录之外的 `../_archive/history-backups/`（旧代码曾有公开访问风险）。

```bash
npm install jsdom
NODE_PATH=./node_modules node ../_archive/tests/test-v20-boot.js      # 52 项：三页启动、角色、导航、后台标签、我的文件
NODE_PATH=./node_modules node ../_archive/tests/test-v20-wrongsync.js # 15 项：错题本云端合并与防抖上传
```
