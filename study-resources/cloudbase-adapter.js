/*
 * CloudBase 适配层
 * 保持原有 WorkBuddyCloud 风格接口，让 app.js / quiz.js / auth.js / wrong-store.js
 * 不必逐个改写查询链；所有请求实际都走腾讯云 CloudBase。
 */
(function () {
  'use strict';

  var cfg = window.APP_PUBLIC_CONFIG || {};
  var app = null;
  var db = null;
  var auth = null;
  var store = null;

  function fail(message) { return { data: null, error: { message: message } }; }

  function init() {
    if (app) return app;
    if (!window.cloudbase || !cfg.cloudbaseEnv || !cfg.cloudbasePublishableKey) return null;
    app = window.cloudbase.init({
      env: cfg.cloudbaseEnv,
      region: cfg.cloudbaseRegion || 'ap-shanghai',
      accessKey: cfg.cloudbasePublishableKey,
      auth: { detectSessionInUrl: true }
    });
    db = app.rdb();
    auth = app.auth;
    store = app.storage.from(cfg.cloudbaseBucket || 'sloffde');
    return app;
  }

  function usernameOf(email) {
    return String(email || '').trim().split('@')[0];
  }

  function urlFromSigned(item) {
    if (!item) return '';
    return item.fullSignedURL || item.signedUrl || item.url || item.signedURL || '';
  }

  var adapter = {
    database: {
      from: function (table) { init(); return db.from(table); },
      rpc: function (name, args) { init(); return db.rpc(name, args || {}); }
    },
    auth: {
      getSession: async function () {
        if (!init()) return fail('CloudBase 未就绪');
        var r = await auth.getSession();
        if (r.error) return { data: null, error: r.error };
        return { data: (r.data && r.data.session) || null, error: null };
      },
      signInWithPassword: async function (opts) {
        if (!init()) return fail('CloudBase 未就绪');
        var r = await auth.signInWithPassword({ username: usernameOf(opts.email || opts.username), password: opts.password });
        if (r.error) return { data: null, error: r.error };
        return { data: (r.data && r.data.session) || r.data || null, error: null };
      },
      signOut: async function () {
        if (!init()) return { data: null, error: null };
        return auth.signOut();
      },
      sendOtp: async function () { return fail('验证码登录暂未开放，请使用管理员发放的初始密码登录'); },
      verifyOtp: async function () { return fail('验证码登录暂未开放，请使用管理员发放的初始密码登录'); }
    },
    storage: {
      sharedPath: function (uid, rel) { return 'shared/' + String(uid) + '/' + String(rel).replace(/^\/+/, ''); },
      upload: function (cloudPath, file, opts) {
        init();
        return store.upload(cloudPath, file, {
          contentType: opts && opts.contentType,
          upsert: !!(opts && opts.upsert)
        });
      },
      remove: function (paths) { init(); return store.remove(paths); },
      createSignedUrls: async function (paths, expiresIn) {
        if (!init()) return fail('CloudBase 未就绪');
        var out = [];
        for (var i = 0; i < paths.length; i++) {
          var r = await store.createSignedUrl(paths[i], expiresIn || 600);
          if (r.error) return { data: null, error: r.error };
          out.push({ path: paths[i], signedUrl: urlFromSigned(r.data) });
        }
        return { data: out, error: null };
      },
      download: async function (cloudPath) {
        if (!init()) return fail('CloudBase 未就绪');
        var r = await store.createSignedUrl(cloudPath, 600);
        if (r.error) return { data: null, error: r.error };
        var url = urlFromSigned(r.data);
        if (!url) return fail('文件链接生成失败');
        try {
          var res = await fetch(url);
          if (!res.ok) return fail('文件下载失败（HTTP ' + res.status + '）');
          return { data: await res.blob(), error: null };
        } catch (e) {
          return { data: null, error: { message: e.message || '文件下载失败' } };
        }
      }
    }
  };

  window.WorkBuddyCloud = {
    createWorkBuddyCloud: function () { return adapter; }
  };
  window.CloudBaseAdapter = adapter;
})();
