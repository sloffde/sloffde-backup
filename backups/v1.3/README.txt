v1.3 — 2026-12-01
基线：v1.2（backups/v1.2）

新增：错题本（纯本地，按账号分区）
1. wrong-store.js — localStorage 存储层（key: sloffde_wrongbook_v1::<uid>）
   - 指纹去重（题干+选项归一化后算哈希），同题重复错只累加次数
   - add / markRight / setMastered / remove / clear / list / stats / mergeGuest
   - 自增 seq 排序（同一毫秒内连续写入也能分辨先后）
   - 损坏 JSON、缺字段、配额失败都容错
2. quiz.js 接入
   - 提交客观题时判定：答对 → markRight（移出待复习）；答错 → add（入册并累加次数）
   - 反馈区显示「已收进错题本（累计错 N 次）· 去错题本看看」
   - 工具栏加「错题本 N」入口，结果页加错题汇总条与「错题本」按钮
   - 登录 / 注册 / 退出时同步 uid，登录后自动把游客档并入账号
3. wrong.html + wrong.js + wrong.css — 错题本页面
   - 列表：4 张统计卡、按资料筛选、只看待复习、清空
   - 卡片：题型徽标、来源资料（可跳回答题页）、待复习/已掌握、错 N 次、你选/正确、展开选项与解析
   - 重做：把待复习题串成一套卷，逐题作答并即时判分，答对移出待复习、答错累加
   - 键盘：1–8 选项、Enter 提交、→ 下一题
4. 入口：顶栏「更多 ▾ → 错题本」（带未掌握数量角标）、答题页工具栏、答题结果页

关键版本串：app.js / styles.css / wrong.js / wrong.css / wrong-store.js ?v=20261130v13，
quiz.js ?v=20261130u，quiz.css ?v=20261130l；首页脚注 v1.3

回归：backups/*/test-*.js 共 675 项断言全过（本目录 3 个测试：store 39 / page 38 / quiz 25）

文件：
- before/           改动前（app.js/styles.css/quiz.js/quiz.css/index.html/quiz.html/manual.html）
- preview.html      错题本页面预览（假数据，?empty=1 空状态 / ?drill=1 重做 / ?few=1 少量）
- preview-quiz.html 答题页预览（?id=1&auto=wrong 答错 / ?id=1&auto=done 结果页）
- preview-app.html  全站预览（?more=1 打开更多菜单看错题本角标）
- mobile-*.html     390px 手机壳
- shots/            截图
