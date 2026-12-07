/*
 * 本地错题本存储（v1）
 * 只写 localStorage，不上传云端。按用户 id 分区：登录用户用 user.id，未登录用 guest。
 * 依赖：无（纯浏览器 API）
 */
(function () {
  'use strict';

  var PREFIX = 'sloffde_wrongbook_v1';
  var GUEST = 'guest';
  // 连续答对这么多次才移出待复习（中间答错一次即清零）
  var MASTER_STREAK = 2;

  function uidOf(session) {
    var u = session && session.user;
    var id = u && (u.id || u.user_id);
    return id ? String(id) : GUEST;
  }
  function keyOf(uid) { return PREFIX + '::' + (uid || GUEST); }
  function empty() { return { v: 1, updatedAt: '', nextSeq: 0, items: {} }; }
  // 自增序号：同一毫秒内连续写入也能分清先后（lastAt 精度不够）
  function touch(it, d) {
    d.nextSeq = (Number(d.nextSeq) || 0) + 1;
    it.seq = d.nextSeq;
  }

  function read(uid) {
    try {
      var raw = localStorage.getItem(keyOf(uid));
      if (!raw) return empty();
      var d = JSON.parse(raw);
      if (!d || typeof d !== 'object' || !d.items || typeof d.items !== 'object') return empty();
      return d;
    } catch (e) {
      return empty();
    }
  }

  function write(uid, data) {
    try {
      data.updatedAt = new Date().toISOString();
      localStorage.setItem(keyOf(uid), JSON.stringify(data));
      return true;
    } catch (e) {
      return false; // 隐私模式 / 配额满
    }
  }

  // 题干 + 选项的归一化指纹：题干顺序、标点、空白差异都能对上同一题
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[\s\u3000]+/g, '')
      .replace(/[，,。．\.；;：:、！!？?“”"'（）()\[\]【】]/g, '')
      .toLowerCase();
  }
  function fpOf(q) {
    var base = norm(q && q.stem) + '#' + (q && q.options ? q.options.map(function (o) { return norm(o.text); }).join('|') : '');
    var h = 5381;
    for (var i = 0; i < base.length; i++) h = ((h * 33) ^ base.charCodeAt(i)) >>> 0;
    return 'w' + h.toString(36) + '_' + base.length;
  }

  function optionsOf(q) {
    return (q && q.options ? q.options : []).map(function (o, i) {
      return { letter: o.letter || String.fromCharCode(65 + i), text: String(o.text == null ? '' : o.text) };
    });
  }

  function cleanCtx(ctx) {
    ctx = ctx || {};
    return {
      resourceId: ctx.resourceId == null ? '' : String(ctx.resourceId),
      resourceTitle: String(ctx.resourceTitle || ''),
      url: String(ctx.url || '')
    };
  }

  /**
   * 记一道错题。同一道题（指纹相同）会累加错误次数，并重新标记为未掌握。
   * @param {string} uid
   * @param {object} q    题目对象（stem / options / answer / explain / type / refAnswer）
   * @param {string} picked 用户选错的答案，如 "B" 或 "ABD"
   * @param {object} ctx  来源：{ resourceId, resourceTitle, url }
   */
  function add(uid, q, picked, ctx) {
    if (!q || !q.stem) return null;
    var d = read(uid);
    var fp = fpOf(q);
    var now = new Date().toISOString();
    var c = cleanCtx(ctx);
    var it = d.items[fp];
    if (!it) {
      it = d.items[fp] = { fp: fp, firstAt: now, wrong: 0, right: 0, mastered: false };
    }
    // 题干、选项、答案每次都刷新，题库被编辑过也能保持最新
    it.stem = String(q.stem);
    it.options = optionsOf(q);
    it.answer = String(q.answer || '');
    it.explain = String(q.explain || '');
    it.refAnswer = String(q.refAnswer || '');
    it.type = q.type || '';
    it.picked = String(picked || '');
    it.wrong = (Number(it.wrong) || 0) + 1;
    it.streak = 0; // 又答错，连续答对清零
    it.mastered = false;
    it.lastAt = now;
    touch(it, d);
    if (c.resourceId) it.resourceId = c.resourceId;
    if (c.resourceTitle) it.resourceTitle = c.resourceTitle;
    if (c.url) it.url = c.url;
    write(uid, d);
    return it;
  }

  // 累计答对次数只做统计；是否掌握看「连续答对次数」
  function markRight(uid, fp) {
    var d = read(uid);
    var it = d.items[fp];
    if (!it) return null;
    var now = new Date().toISOString();
    it.right = (Number(it.right) || 0) + 1;
    it.streak = (Number(it.streak) || 0) + 1;
    if (it.streak >= MASTER_STREAK) {
      it.mastered = true;
      it.masteredAt = now;
    }
    it.lastAt = now;
    touch(it, d);
    write(uid, d);
    return it;
  }

  function setMastered(uid, fp, val) {
    var d = read(uid);
    var it = d.items[fp];
    if (!it) return null;
    it.mastered = !!val;
    // 手动标记掌握按「已连对 2 次」处理；手动放回待复习则清零，必须重新连对
    it.streak = val ? MASTER_STREAK : 0;
    it.masteredAt = val ? new Date().toISOString() : '';
    touch(it, d);
    write(uid, d);
    return it;
  }

  function remove(uid, fp) {
    var d = read(uid);
    if (!d.items[fp]) return false;
    delete d.items[fp];
    write(uid, d);
    return true;
  }

  function clear(uid) {
    try { localStorage.removeItem(keyOf(uid)); } catch (e) {}
  }

  function list(uid) {
    var d = read(uid);
    return Object.keys(d.items).map(function (k) { return d.items[k]; })
      .filter(function (it) { return it && it.stem; })
      .sort(function (a, b) {
        var sa = Number(a.seq) || 0, sb = Number(b.seq) || 0;
        if (sa !== sb) return sb - sa;
        return String(b.lastAt || '').localeCompare(String(a.lastAt || ''));
      });
  }

  function stats(uid) {
    var arr = list(uid);
    var mastered = arr.filter(function (it) { return !!it.mastered; }).length;
    var wrongSum = arr.reduce(function (s, it) { return s + (Number(it.wrong) || 0); }, 0);
    var resMap = {};
    arr.forEach(function (it) { if (it.resourceId) resMap[it.resourceId] = 1; });
    return {
      total: arr.length,
      mastered: mastered,
      active: arr.length - mastered,
      wrongSum: wrongSum,
      resources: Object.keys(resMap).length
    };
  }

  // 游客答的题，登录后并入该账号（并入成功后清掉 guest，避免下次重复合并）
  function mergeGuest(uid) {
    if (!uid || uid === GUEST) return 0;
    var g = read(GUEST);
    var keys = Object.keys(g.items || {});
    if (!keys.length) return 0;
    var d = read(uid);
    var merged = 0;
    keys.forEach(function (k) {
      var src = g.items[k];
      var dst = d.items[k];
      if (dst) {
        dst.wrong = (Number(dst.wrong) || 0) + (Number(src.wrong) || 0);
        dst.right = (Number(dst.right) || 0) + (Number(src.right) || 0);
        dst.streak = Math.max(Number(dst.streak) || 0, Number(src.streak) || 0);
        dst.mastered = !!(dst.mastered || src.mastered || dst.streak >= MASTER_STREAK);
        if (dst.mastered && !dst.masteredAt) dst.masteredAt = src.masteredAt || new Date().toISOString();
        if (String(src.lastAt || '') > String(dst.lastAt || '')) dst.lastAt = src.lastAt;
      } else {
        d.items[k] = src;
        merged++;
      }
    });
    // 合并后统一重编号，保证列表顺序按「最近动过的在前」
    var ordered = Object.keys(d.items).map(function (k) { return d.items[k]; })
      .sort(function (a, b) { return String(a.lastAt || '').localeCompare(String(b.lastAt || '')); });
    d.nextSeq = 0;
    ordered.forEach(function (it) { d.nextSeq++; it.seq = d.nextSeq; });
    write(uid, d);
    try { localStorage.removeItem(keyOf(GUEST)); } catch (e) {}
    return keys.length;
  }
  window.WrongBook = {
    GUEST: GUEST,
    MASTER_STREAK: MASTER_STREAK,
    uidOf: uidOf,
    keyOf: keyOf,
    fpOf: fpOf,
    read: read,
    write: write,
    add: add,
    markRight: markRight,
    setMastered: setMastered,
    remove: remove,
    clear: clear,
    list: list,
    stats: stats,
    mergeGuest: mergeGuest
  };
})();
