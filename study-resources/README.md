# SLOFFDE · 本科医学生学习资料共享平台

静态站点 + WorkBuddy 云后端（PostgreSQL / Storage / Auth）的本科医学生资料共享平台。

**线上地址**：https://study-resources-96400.app.workbuddy.host/?sharecode=IRVZDGUFPK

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
| `auth.js` | 三页共用的登录弹窗、用户区、角色获取（`AppAuth`） |
| `manual.html` | 完整操作手册 |
| `config.js` | 公开配置：endpoint / publishableKey（**非密钥**）+ `version` / `shareCode` / `initialAdminEmail` |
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
