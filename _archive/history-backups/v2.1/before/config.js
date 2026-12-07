// 应用的公开配置。这些值只用于标识应用，不含任何管理权限。
window.APP_PUBLIC_CONFIG = {
  resourceId: "wbcs_kZCcxSkFWnxI2Bc85MxJdq",
  endpoint: "https://study-resources-96400.app.workbuddy.host",
  oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
  publishableKey: "wbpk_dNZqkNCAbXdS7Matxmc6KX_sHNk5Q0YeCflZkCdAC91B6oOq52qs5a2",

  // 版本号：改完任何静态资源后只需要改这一行，再运行 tools/sync-assets.js
  version: "20261207v21",

  // 分享码：全站链接统一从这里取，不要再硬编码
  shareCode: "IRVZDGUFPK",

  // 初始管理员邮箱：roles 表为空时只有该邮箱可自动成为 admin（数据库策略同样校验）
  initialAdminEmail: "3250105364@zju.edu.cn",

  // 私密文件库配额
  privateFileQuota: 20
};
