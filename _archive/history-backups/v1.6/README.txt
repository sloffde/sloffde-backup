SLOFFDE v1.6 — 内嵌刷题接入错题本（2026-12-04）

一、问题
用户反馈「未登录情况下记录不了错题？」排查结论：
1. 独立答题页 quiz.html 的游客记录完全正常（guest 档），端到端测试通过。
2. 真正缺口：资料预览弹窗里的「开始刷题」（app.js 内嵌刷题）从未接入错题本，
   答错不记录、答对不累计连对。这是用户实际遇到的场景。
3. 另一个已存在的设计：简答题（short）不收进错题本。

二、修复（app.js）
- 新增 inlineToWbQuestion(item)：内嵌题的选项索引格式 → 错题本格式
  （字母 A/B/C、answer 按正确索引拼串、type 单/多选），指纹与独立答题页一致。
- 新增 wrongUid()：复用 WrongBook.uidOf(state.session)，游客→guest，登录→user.id。
- 新增 recordInlineAnswer(item, selected, right)：答错 add、答对 markRight，
  沿用「连对 2 次掌握、中间答错清零」规则；来源记录 resourceId/title/url。
- quiz-from-preview 初始化时带上 resourceId 与 wbItems。
- quiz-submit 调用 recordInlineAnswer 并把结果存到 q2.wbItems[index]。
- renderQuiz 反馈区显示收录/连对提示（.quiz-wb-note），答错给「去错题本看看」链接。
- openPreview 设置 state.previewId，供内嵌刷题取资料来源。
- styles.css 新增 .quiz-wb-note 样式。
- manual.html 5.6 补充说明内嵌刷题也会收录错题。

三、测试
- backups/v1.6/test-inline-wrong.js：10/10（转换函数、提交调用、游客分区、账号档隔离）。
- backups/v1.6/test-guest-e2e.js：7/7（游客答题写入 → 同一浏览器错题本页读取）。
  关键：JSDOM 的 localStorage 是只读 getter，必须 Object.defineProperty 才能共享。
- 全量回归 34/36 文件通过；2 个历史遗留（test-auth.js 桩 typeOf 未定义；
  test-quiz-ui.js 用例名含 ✗ 误判，实际 17/0）。
- 预览：preview.html + shots/inline-note.png。

四、版本
index/quiz/wrong 的 css/js → ?v=20261204v16；手册链接 v16。

五、已知限制
- 在线预览（含内嵌刷题入口）仍需登录才能打开；未登录请用独立的「答题 →」页。
- 简答题不收进错题本（既有设计）。
