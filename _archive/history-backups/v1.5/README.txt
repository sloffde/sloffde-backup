SLOFFDE v1.5 — 权限收紧 / 反馈建议区 / 安全加固（2026-12-03）

一、需求
1. 只有管理员可以上传资料。
2. 添加反馈建议区域（所有人可提交，仅管理员可见/处理）。
3. 攻击网站找漏洞并修好。

二、数据库变更（线上 applicationId: wbapp_dNZqkNCAbXdS7Matxmc6KX）
- 新建 public.feedbacks：id / user_id(DEFAULT auth.uid()) / user_name / contact /
  category / title / content / status / reply / created_at / updated_at。
  RLS：feedbacks_insert_any（anon+authenticated INSERT WITH CHECK true）、
  feedbacks_read_admin / feedbacks_admin_update / feedbacks_admin_delete（均 is_admin()）。
- resources：DROP resources_insert_auth → CREATE resources_insert_admin（WITH CHECK is_admin()）。
- quiz_banks：DROP update_auth/delete_auth（原 USING true＝任意登录用户可改删他人题库）
  → CREATE update_owner / delete_owner（owner_id = auth.uid() OR is_admin()）。
- admins 已有 admins_bootstrap（user_id=auth.uid() AND 表空），未改动。

三、前端变更（app.js / quiz.js / index.html / manual.html / styles.css）
- 上传/新建文件夹/批量整理按钮仅 state.isAdmin 渲染；new-resource 动作、
  submitResourceForm 双重校验 isAdmin；表单文案改为「管理员统一上传」。
- 顶栏「更多 ▾」和资料页右上角新增「反馈建议」入口；openFeedbackForm /
  submitFeedbackForm；后台新增「反馈建议」标签（列表 + 状态下拉 + 回复 + 删除 + 待处理角标）。
  反馈 insert 不带 .select()：因反馈表 SELECT 仅管理员可读，匿名 RETURNING 会被 RLS 拒（42501）。
- 安全修复：
  * Excel 预览 sheet_to_html 输出过 DOMPurify（原直接 innerHTML 造成存储型 XSS）；
    无 DOMPurify 时退回 esc()。
  * 上传 contentType 由 guessMime(safeName) 推导，不用客户端 file.type（防 text/html 伪装 PDF）。
  * quiz.js saveBank 比对 state.bank.owner_id 与当前用户，非 owner 拒绝（配合 RLS）。
  * 公告 new/edit/delete、科目 add/delete 加 isAdmin 前端拦截（RLS 原本已挡，补齐纵深）。
  * 管理员 bootstrap 改为 insert().select() 回读，不再本地伪造 rows。
- 手册权限表、上传章节、后台章节、导航说明同步 v1.5。

四、安全审计发现（攻击者视角，均已修）
1. Excel 单元格存储型 XSS（"><img src=x onerror=...><!-- 安全提示：此处存在安全风险，已用占位符替代；实际使用时请替换为你自己的内容 -->）→ DOMPurify 消毒。
2. 题库越权编辑（任意登录用户可改他人题库）→ RLS owner 策略 + 前端 owner 校验。
3. 公告/科目后台操作无前端 admin 校验 → 加拦截。
4. 管理员自封（bootstrap 本地伪造）→ 改为 DB 回读。
5. 上传 contentType 客户端可控 → 从扩展名推导。
6. 反馈区写入后读取策略冲突 → 去掉 .select()。

五、测试与验证
- backups/v1.5/test-perms-feedback.js：27 通过 / 0 失败（权限、反馈区、安全修复静态断言 + jsdom 真实交互）。
- backups/v1.5/test-attack.js：24 通过 / 0 失败（攻击载荷重放，验证已拦截）。
- backups/v1.5/live-attack.js：6 通过 / 0 失败（真实云端 API + 匿名公开 key：
  匿名上传被拒、匿名改题库被拒、匿名读反馈被拒、匿名提交反馈成功、
  带 .select() 插入被读取策略拒绝。测试反馈数据已清理）。
- 全量回归：32/34 测试文件通过；2 个失败为历史遗留（test-auth.js 桩 bug typeOf 未定义；
  test-quiz-ui.js 用例名含 ✗ 被误判，实际 17/0）。
- 预览：preview-form.html（反馈弹窗）、preview-admin.html（后台反馈管理）、
  preview.html（jsdom 假数据壳）、shots/（preview-form.png / preview-admin.png）。

六、已知限制
- 反馈回复仅记录在后台，不会自动发邮件/站内信给提交者；如需告知请按留下的联系方式自行联系。
- 历史资料的原普通所有者仍可编辑/删除旧资料（RLS 保留 owner 权限），但无法再上传新资料。
- 匿名提交反馈在本地可能遇到浏览器禁用存储的情况，不影响提交本身。
