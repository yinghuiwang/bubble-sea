/*
 * 泡泡海洋 · 小小渔夫 —— 界面层 Game.UI
 *   draw(ctx, state, view, t)      标题页 / 游戏 HUD / 图鉴 / 庆祝层 / 休息提醒
 *   handleTap(x, y, state, view)   返回 true 表示点击被 UI 消费
 *   handleDrag(dy, state, view)    图鉴纵向滚动（dy 为手指位移，向下为正，内容跟手）
 * 全部画在 canvas 上；只通过 Game.actions.* 改变状态。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});

  var FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif';
  // 英文界面：前面加圆润的无衬线（本机有就用，不加载网络字体）
  var FONT_EN = '"Nunito","Baloo 2","Arial Rounded MT Bold","Trebuchet MS",' + FONT;
  var FF = FONT;          // 当前语言的字体栈，每次 draw / handleTap 开头同步
  var PI = Math.PI;
  var TAU = PI * 2;

  var TITLE_COLORS = ['#ffe066', '#ffb347', '#ff9ec4', '#9be8ff', '#b6f09c'];
  var CONFETTI_COLORS = ['#ff6b6b', '#ffd84d', '#5fcf80', '#4db8ff', '#c9a0ff', '#ff8fb8', '#ffa94d'];
  var DECO_FISH = [0, 1, 2, 3, 11]; // 标题页装饰鱼在 FISH_TYPES 里的下标
  var DECO_LANES = [0.09, 0.3, 0.52, 0.74, 0.9];

  // 复用的 opts 对象，避免每帧分配
  var OPT_NORMAL = { silhouette: false, happy: false, alpha: 1 };
  var OPT_HAPPY = { silhouette: false, happy: true, alpha: 1 };
  var OPT_SIL = { silhouette: true, happy: false, alpha: 1 };

  // ───────────── 内部状态 ─────────────
  var lastT = 0;          // 最近一次 draw 的 t
  var lastStars = -1;     // 用于检测星星增加
  var bounceT = -100;     // 星星弹跳开始时刻
  var pressId = '';       // 最近按下的按钮
  var pressT = -100;
  var scrollY = 0;        // 图鉴滚动
  var lastScene = '';
  var saveDepth = 0;      // save/restore 计数，异常时用于恢复
  // 图鉴介绍卡片（UI 内部状态）
  var cardIdx = -1;       // 当前打开的生物在 FISH_TYPES 里的下标，-1 为关闭
  var cardOpenT = -100, cardSwitchT = -100, speakUntil = -100;
  var shakeIdx = -1, shakeT = -100;
  var hdrGot = -1, hdrTotal = -1, hdrStr = '';
  var cardCountN = -1, cardCountS = '';
  var CL = { land: false, x: 0, y: 0, w: 0, h: 0, p: 0, g: 0, H: 0, closeX: 0, closeY: 0, closeR: 0, R1: 0, Ra: 0, btnY: 0,
    replayX: 0, prevX: 0, nextX: 0, nmS: 0, nameH: 0, f0: 0, colW: 0, fishX: 0, fishY: 0, fishR: 0,
    textW: 0, textX: 0, regionTop: 0, regionH: 0, allowedH: 0 };
  var FIT = { text: null, w: -1, h: -1, f0: -1, ff: '', cjk: true, font: 16, lines: [] };
  var digitK = 0.62;      // HUD 数字宽度 / 字号
  var lastLang = null;    // 用于检测语言切换

  // 复用的布局对象
  var TL = { cx: 0, ts: 0, titleY: 0, sub: 0, subY: 0, R: 0, btnY: 0 };
  var HL = { m: 0, br: 0, pad: 0, by: 0, muteX: 0, albumX: 0, px: 0, py: 0, pw: 0, ph: 0, font: 0, starR: 0, barX: 0, barY: 0, barW: 0, barH: 0 };
  var AL = { px: 0, py: 0, pw: 0, ph: 0, hh: 0, gx: 0, gy: 0, gw: 0, gh: 0, cols: 1, rows: 1, cellW: 0, cellH: 0, contentH: 0, maxScroll: 0, closeX: 0, closeY: 0, closeR: 0, titleSize: 0 };
  var RL = { x: 0, y: 0, w: 0, h: 0, cx: 0, iconY: 0, u: 0, textY: 0, font: 0, btnY: 0, btnR: 0 };

  // ───────────── 小工具 ─────────────
  function S(ctx) { ctx.save(); saveDepth++; }
  function R(ctx) { if (saveDepth > 0) { saveDepth--; ctx.restore(); } }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function frac(v) { return v - Math.floor(v); }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

  function easeOutBack(x) {
    x = clamp(x, 0, 1);
    var c1 = 1.70158, c3 = c1 + 1, k = x - 1;
    return 1 + c3 * k * k * k + c1 * k * k;
  }

  // 把传入的 view 换算成"安全矩形"内的局部视图（v6 安全区）：
  //   w/h   安全矩形的宽高，所有按钮、文字、面板都按它布局
  //   ox/oy 安全矩形左上角在画布上的位置（draw 里 translate 过去；handleTap 里从坐标中减掉）
  //   fx/fy/fw/fh 整个画布在局部坐标系里的矩形，遮罩和庆祝特效用它铺满
  //   s     仍是整屏的缩放系数，不随安全区变化
  // 安全区全为 0（电脑）时 ox=oy=0、w/h 即画布尺寸，布局与没有安全区时完全相同。
  var SV = { w: 0, h: 0, s: 1, ox: 0, oy: 0, fx: 0, fy: 0, fw: 0, fh: 0 };
  function inset(v) { return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0; }
  function getView(view) {
    var v = view || Game.view;
    if (!v) return null;
    var w = num(v.w, 0), h = num(v.h, 0);
    if (w <= 0 || h <= 0) return null;
    var sf = v.safe, st = 0, sr = 0, sb = 0, sl = 0;
    if (sf && typeof sf === 'object') {
      st = inset(sf.top); sr = inset(sf.right); sb = inset(sf.bottom); sl = inset(sf.left);
      // 不合理的安全区（把可用空间挤没了）按 0 处理
      if (w - sl - sr < w * 0.4 || h - st - sb < h * 0.4) { st = sr = sb = sl = 0; }
    }
    SV.s = num(v.s, 0) > 0 ? v.s : Math.min(w, h) / 720;
    SV.w = w - sl - sr;
    SV.h = h - st - sb;
    SV.ox = sl; SV.oy = st;
    SV.fx = -sl; SV.fy = -st; SV.fw = w; SV.fh = h;
    return SV;
  }

  function fishTypes() {
    var c = Game.CONFIG;
    return (c && c.FISH_TYPES && c.FISH_TYPES.length) ? c.FISH_TYPES : EMPTY;
  }
  var EMPTY = [];

  function play(name) {
    try {
      if (Game.Audio && typeof Game.Audio.play === 'function') Game.Audio.play(name);
    } catch (e) { /* 忽略 */ }
  }

  function act(name) {
    try {
      var a = Game.actions;
      if (a && typeof a[name] === 'function') a[name]();
    } catch (e) { /* 忽略 */ }
  }

  function press(id) { pressId = id; pressT = lastT; }
  function pressScale(id) {
    var d = lastT - pressT;
    return (pressId === id && d >= 0 && d < 0.18) ? 0.88 : 1;
  }

  function inCircle(x, y, cx, cy, r) {
    var dx = x - cx, dy = y - cy;
    return dx * dx + dy * dy <= r * r;
  }

  function rr(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  // ───────────── 文案 / 语言 ─────────────
  function isCJK() {
    try {
      var n = Game.i18n;
      if (n && typeof n.isCJK === 'function') return !!n.isCJK();
    } catch (e) { /* 忽略 */ }
    return true;
  }
  function curLang() {
    var n = Game.i18n;
    return (n && typeof n.lang === 'string') ? n.lang : 'zh';
  }
  function syncLang() { FF = isCJK() ? FONT : FONT_EN; }

  // 界面文案：一律经 Game.i18n；i18n 缺失时回退到原来的中文
  function tr(key) {
    try {
      var n = Game.i18n;
      if (n && typeof n.t === 'function') {
        var v = n.t(key);
        if (v) return String(v);
      }
    } catch (e) { /* 忽略 */ }
    var C = Game.CONFIG || {};
    switch (key) {
      case 'title': return String(C.TITLE || '泡泡海洋');
      case 'subtitle': return String(C.SUBTITLE || '小小渔夫');
      case 'album': return '我的好朋友';
      case 'newFriend': return '新朋友！';
      case 'newBadge': return '新朋友';
      case 'great': return '太棒了！';
      case 'bigCatch': return '哇！大家伙！';
      case 'rest': return '休息一下眼睛吧';
    }
    return '';
  }
  function nameOf(type) {
    if (!type) return '';
    try {
      var n = Game.i18n;
      if (n && typeof n.name === 'function') { var v = n.name(type); if (v) return String(v); }
    } catch (e) { /* 忽略 */ }
    return String(type.name || '');
  }
  function introOf(type) {
    if (!type) return '';
    try {
      var n = Game.i18n;
      if (n && typeof n.intro === 'function') { var v = n.intro(type); if (v) return String(v); }
    } catch (e) { /* 忽略 */ }
    return String(type.intro || '');
  }

  // 不依赖 ctx 的宽度估算（单位：字号的倍数）。CJK 按 1，空格 0.3，其余按 latin
  function estW(str, latin) {
    var u = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      u += c >= 0x2E80 ? 1 : (c === 32 ? 0.3 : latin);
    }
    return u;
  }

  // 实际宽度：measureText；不可用时回退估算（拉丁字符约 0.55 × 字号）
  function mw(ctx, str, size) {
    size = Math.max(8, Math.round(size));
    var wd = NaN;
    try {
      ctx.font = 'bold ' + size + 'px ' + FF;
      var mt = ctx.measureText(str);
      wd = mt ? mt.width : NaN;
    } catch (e) { wd = NaN; }
    return (typeof wd === 'number' && isFinite(wd) && wd > 0) ? wd : estW(str, 0.55) * size;
  }

  // 超宽时等比缩小后的字号（整数，向下取整保证不超）
  function fitSize(ctx, str, size, maxW, minSize) {
    size = Math.max(8, Math.round(size));
    var wd = mw(ctx, str, size);
    if (wd <= maxW) return size;
    return Math.max(minSize || 8, Math.floor(size * maxW / wd));
  }

  // 逐字（字母）排版：按 measureText 的实际字宽排字距，超宽等比缩小。结果缓存在 G 里
  function newGL() { return { str: null, size: 0, maxW: 0, ff: '', fs: 0, total: 0, xs: [] }; }
  var GL_TITLE = newGL(), GL_BIG = newGL();
  function glyphs(ctx, G, str, size, maxW, spacing) {
    size = Math.max(8, Math.round(size)); maxW = Math.round(maxW);
    if (G.str === str && G.size === size && G.maxW === maxW && G.ff === FF) return G;
    G.str = str; G.size = size; G.maxW = maxW; G.ff = FF;
    var fs = size, total = 0, pass, i;
    for (pass = 0; pass < 2; pass++) {
      total = 0;
      G.xs.length = 0;
      var sp = fs * spacing;
      for (i = 0; i < str.length; i++) {
        var ch = str.charAt(i);
        var wd = ch === ' ' ? fs * 0.32 : mw(ctx, ch, fs);
        G.xs.push(total + wd / 2);
        total += wd + sp;
      }
      total -= sp;
      if (total <= maxW || pass === 1) break;
      fs = Math.max(8, Math.floor(fs * maxW / total));
    }
    G.fs = fs; G.total = total;
    return G;
  }

  // 名字：放不下先等比缩小（不低于 minSize），仍放不下就在空格处折成两行。结果缓存在 slot 里
  function newNF() { return { str: null, size0: 0, maxW: 0, ff: '', fs: 0, l1: '', l2: '' }; }
  var NF_CELLS = [];
  function fitName(ctx, slot, str, size0, maxW, minSize) {
    size0 = Math.max(8, Math.round(size0)); maxW = Math.round(maxW);
    if (slot.str === str && slot.size0 === size0 && slot.maxW === maxW && slot.ff === FF) return slot;
    slot.str = str; slot.size0 = size0; slot.maxW = maxW; slot.ff = FF;
    slot.l1 = str; slot.l2 = '';
    var wd = mw(ctx, str, size0);
    if (wd <= maxW) { slot.fs = size0; return slot; }
    var fs = Math.floor(size0 * maxW / wd);
    if (fs >= minSize || str.indexOf(' ') < 0) { slot.fs = Math.max(8, fs); return slot; }
    // 在最靠近中间的空格处折行
    var mid = str.length / 2, best = -1, i;
    for (i = 0; i < str.length; i++) {
      if (str.charAt(i) === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
    }
    slot.l1 = str.slice(0, best);
    slot.l2 = str.slice(best + 1);
    var s2 = Math.round(size0 * 0.9);
    var w2 = Math.max(mw(ctx, slot.l1, s2), mw(ctx, slot.l2, s2));
    slot.fs = w2 <= maxW ? s2 : Math.max(8, Math.floor(s2 * maxW / w2));
    return slot;
  }

  // ───────────── 语言切换按钮（胶囊：地球图标 + 文字） ─────────────
  var LP = { x: 0, y: 0, w: 0, h: 0, ok: false };   // 标题页
  var AP = { x: 0, y: 0, w: 0, h: 0, ok: false };   // 图鉴标题栏
  var CP = { x: 0, y: 0, w: 0, h: 0, ok: false };   // 介绍卡片

  function pillRect(P, x, y, hgt) {
    var label = Game.i18n ? tr('langButton') : '';
    P.ok = !!label;
    P.x = x; P.y = y; P.h = hgt;
    P.w = hgt * 0.94 + estW(label, 0.72) * hgt * 0.42 + hgt * 0.36;
    return P;
  }
  function inPill(P, x, y, pad) {
    return P.ok && x >= P.x - pad && x <= P.x + P.w + pad && y >= P.y - pad && y <= P.y + P.h + pad;
  }
  function drawLangPill(ctx, P, id) {
    if (!P.ok) return;
    var label = tr('langButton');
    var hh = P.h, sc = pressScale(id);
    S(ctx);
    ctx.translate(P.x + P.w / 2, P.y + P.h / 2);
    ctx.scale(sc, sc);
    ctx.translate(-P.w / 2, -P.h / 2);
    ctx.fillStyle = '#1f7fc4';
    rr(ctx, 0, hh * 0.07, P.w, hh, hh / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    rr(ctx, 0, 0, P.w, hh, hh / 2);
    ctx.fill();
    ctx.lineWidth = Math.max(2, hh * 0.07);
    ctx.strokeStyle = '#4db8ff';
    ctx.stroke();
    // 地球
    var gx = hh * 0.5, gy = hh * 0.5, gr = hh * 0.3;
    ctx.fillStyle = '#4db8ff';
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, gr * 0.12);
    ctx.beginPath(); ctx.ellipse(gx, gy, gr * 0.45, gr, 0, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx - gr, gy); ctx.lineTo(gx + gr, gy);
    ctx.moveTo(gx - gr * 0.84, gy - gr * 0.5); ctx.lineTo(gx + gr * 0.84, gy - gr * 0.5);
    ctx.moveTo(gx - gr * 0.84, gy + gr * 0.5); ctx.lineTo(gx + gr * 0.84, gy + gr * 0.5);
    ctx.stroke();
    ctx.strokeStyle = '#1f7fc4';
    ctx.lineWidth = Math.max(1.5, gr * 0.14);
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.stroke();
    // 文字
    var tx0 = hh * 0.94;
    var fs = fitSize(ctx, label, hh * 0.42, P.w - tx0 - hh * 0.2);
    txt(ctx, label, tx0, hh * 0.52, fs, '#0b4f8a', null, 0, 'left');
    R(ctx);
  }
  function tapLang(id) {
    press(id);
    play('tap');
    act('toggleLang');   // 介绍卡片开着时，下一帧 draw 检测到语言变化会重新播报
  }

  function txt(ctx, str, x, y, size, fill, stroke, lwRatio, align) {
    ctx.font = 'bold ' + Math.max(8, Math.round(size)) + 'px ' + FF;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (stroke) {
      ctx.lineWidth = size * (lwRatio || 0.18);
      ctx.strokeStyle = stroke;
      ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(str, x, y);
  }

  // ───────────── Art 的安全封装（缺失时用简易图形兜底） ─────────────
  function artFish(ctx, type, x, y, r, dir, t, opts) {
    if (!type) return;
    var A = Game.Art;
    if (A && typeof A.drawFish === 'function') {
      var d = saveDepth;
      try { A.drawFish(ctx, type, x, y, r, dir, t, opts); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    var sil = opts && opts.silhouette;
    ctx.fillStyle = sil ? '#5b7fa6' : (type.color || '#ff9a3c');
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.72, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - dir * r * 0.8, y);
    ctx.lineTo(x - dir * r * 1.5, y - r * 0.55);
    ctx.lineTo(x - dir * r * 1.5, y + r * 0.55);
    ctx.closePath();
    ctx.fill();
    if (!sil) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x + dir * r * 0.45, y - r * 0.15, r * 0.24, 0, TAU); ctx.fill();
      ctx.fillStyle = '#22314d';
      ctx.beginPath(); ctx.arc(x + dir * r * 0.5, y - r * 0.15, r * 0.12, 0, TAU); ctx.fill();
    }
    R(ctx);
  }

  function artStar(ctx, x, y, r, rot, alpha) {
    var A = Game.Art;
    if (A && typeof A.drawStar === 'function') {
      var d = saveDepth;
      try { A.drawStar(ctx, x, y, r, rot, alpha); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.globalAlpha = ctx.globalAlpha * clamp(num(alpha, 1), 0, 1);
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -PI / 2 + i * PI / 5;
      var rad = (i % 2 === 0) ? r : r * 0.5;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#ffd84d';
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.strokeStyle = '#e89a1c';
    ctx.stroke();
    R(ctx);
  }

  function artSparkle(ctx, x, y, r, color, alpha) {
    var A = Game.Art;
    if (A && typeof A.drawSparkle === 'function') {
      var d = saveDepth;
      try { A.drawSparkle(ctx, x, y, r, color, alpha); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.globalAlpha = ctx.globalAlpha * clamp(num(alpha, 1), 0, 1);
    ctx.fillStyle = color || '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
    R(ctx);
  }

  function artBubble(ctx, x, y, r, t) {
    var A = Game.Art;
    if (A && typeof A.drawBubble === 'function') {
      var d = saveDepth;
      try { A.drawBubble(ctx, x, y, r, t); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke();
    R(ctx);
  }

  // ───────────── 通用圆按钮 ─────────────
  // 画完后坐标系原点在按钮中心并已按 scale 缩放，调用方接着画图标，最后 R(ctx)
  function beginButton(ctx, x, y, r, fill, dark, scale) {
    S(ctx);
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    // 底部投影
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(0, r * 0.1, r, 0, TAU); ctx.fill();
    // 主体
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.1);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.25, -r * 0.48, r * 0.42, r * 0.2, -0.5, 0, TAU);
    ctx.fill();
  }

  function iconPlay(ctx, r) {
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.26, -r * 0.42);
    ctx.lineTo(r * 0.46, 0);
    ctx.lineTo(-r * 0.26, r * 0.42);
    ctx.closePath();
    ctx.lineWidth = r * 0.16;
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.stroke();
    ctx.fill();
  }

  function iconBook(ctx, r) {
    var bw = r * 1.2, bh = r * 0.86;
    // 封面
    ctx.fillStyle = '#ff8f5a';
    rr(ctx, -bw / 2, -bh / 2 + r * 0.06, bw, bh, r * 0.12);
    ctx.fill();
    // 两页
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -bh / 2 + r * 0.04);
    ctx.quadraticCurveTo(-bw * 0.25, -bh / 2 - r * 0.12, -bw / 2 + r * 0.07, -bh / 2 + r * 0.02);
    ctx.lineTo(-bw / 2 + r * 0.07, bh / 2 - r * 0.06);
    ctx.quadraticCurveTo(-bw * 0.25, bh / 2 - r * 0.2, 0, bh / 2 - r * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -bh / 2 + r * 0.04);
    ctx.quadraticCurveTo(bw * 0.25, -bh / 2 - r * 0.12, bw / 2 - r * 0.07, -bh / 2 + r * 0.02);
    ctx.lineTo(bw / 2 - r * 0.07, bh / 2 - r * 0.06);
    ctx.quadraticCurveTo(bw * 0.25, bh / 2 - r * 0.2, 0, bh / 2 - r * 0.02);
    ctx.closePath();
    ctx.fill();
    // 书脊
    ctx.strokeStyle = '#ff8f5a';
    ctx.lineWidth = Math.max(1.5, r * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -bh / 2 + r * 0.06);
    ctx.lineTo(0, bh / 2 - r * 0.04);
    ctx.stroke();
    // 左页一条小鱼
    ctx.fillStyle = '#4db8ff';
    ctx.beginPath();
    ctx.ellipse(-bw * 0.24, -r * 0.02, r * 0.17, r * 0.11, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-bw * 0.24 - r * 0.13, -r * 0.02);
    ctx.lineTo(-bw * 0.24 - r * 0.27, -r * 0.13);
    ctx.lineTo(-bw * 0.24 - r * 0.27, r * 0.09);
    ctx.closePath();
    ctx.fill();
    // 右页一颗星
    artStar(ctx, bw * 0.25, -r * 0.03, r * 0.17, 0, 1);
  }

  function iconSpeaker(ctx, r, muted) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.1;
    var ox = muted ? -r * 0.08 : -r * 0.16;
    ctx.beginPath();
    ctx.moveTo(ox - r * 0.34, -r * 0.16);
    ctx.lineTo(ox - r * 0.1, -r * 0.16);
    ctx.lineTo(ox + r * 0.2, -r * 0.42);
    ctx.lineTo(ox + r * 0.2, r * 0.42);
    ctx.lineTo(ox - r * 0.1, r * 0.16);
    ctx.lineTo(ox - r * 0.34, r * 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (!muted) {
      ctx.lineWidth = r * 0.12;
      ctx.beginPath(); ctx.arc(ox + r * 0.26, 0, r * 0.2, -0.9, 0.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(ox + r * 0.26, 0, r * 0.42, -0.8, 0.8); ctx.stroke();
    } else {
      ctx.lineWidth = r * 0.24;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.5); ctx.lineTo(r * 0.5, r * 0.5); ctx.stroke();
      ctx.lineWidth = r * 0.14;
      ctx.strokeStyle = '#ff5a5a';
      ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.5); ctx.lineTo(r * 0.5, r * 0.5); ctx.stroke();
    }
  }

  function iconCross(ctx, r) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.22;
    ctx.beginPath();
    ctx.moveTo(-r * 0.36, -r * 0.36); ctx.lineTo(r * 0.36, r * 0.36);
    ctx.moveTo(r * 0.36, -r * 0.36); ctx.lineTo(-r * 0.36, r * 0.36);
    ctx.stroke();
  }

  function iconCheck(ctx, r) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = r * 0.24;
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, r * 0.02);
    ctx.lineTo(-r * 0.1, r * 0.34);
    ctx.lineTo(r * 0.46, -r * 0.3);
    ctx.stroke();
  }

  // ───────────── 标题页 ─────────────
  function titleLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var ew = Math.max(1, estW(tr('title'), 0.6));
    var m = Math.max(12 * s, 8);
    var ts = Math.min(150 * s, (w * 0.9) / (ew * 1.05), h * 0.2);
    var sub = ts * 0.42;
    var Rb = Math.max(Math.min(110 * s, h * 0.2), 40);
    var g1 = ts * 0.15, g2 = ts * 0.5;
    var total = ts + g1 + sub + g2 + Rb * 2.2;
    var top = Math.max(m, (h - total) / 2);
    // 左上角语言按钮：标题横向会碰到它时，整组下移；放不下再整体缩小
    pillRect(LP, m, m, Math.max(72 * s, 56));
    if (LP.ok) {
      var gapP = Math.max(12 * s, 8);
      var halfT = Math.max(ew * ts * 1.05, estW(tr('subtitle'), 0.6) * sub) / 2;
      if (w / 2 - halfT < LP.x + LP.w + gapP) {
        var topMin = LP.y + LP.h + gapP * 0.6 + ts * 0.24;   // 标题有起伏和粗描边，多留一点
        if (top < topMin) {
          top = topMin;
          if (top + total > h - m) {
            var k = Math.max(0.5, (h - m - top) / total);
            ts *= k; sub *= k; g1 *= k; g2 *= k;
            Rb = Math.max(Rb * k, 32);
          }
        }
      }
    }
    TL.cx = w / 2;
    TL.ts = ts;
    TL.titleY = top + ts / 2;
    TL.sub = sub;
    TL.subY = top + ts + g1 + sub / 2;
    TL.R = Rb;
    TL.btnY = top + ts + g1 + sub + g2 + Rb * 1.1;
    return TL;
  }

  function drawTitle(ctx, state, view, t) {
    var w = view.w, h = view.h, s = view.s;
    var L = titleLayout(view);
    var i;

    // 淡遮罩
    ctx.fillStyle = 'rgba(8,60,120,0.2)';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);

    // 装饰小鱼（画在标题和按钮后面）
    var types = fishTypes();
    if (types.length) {
      for (i = 0; i < DECO_FISH.length; i++) {
        var type = types[DECO_FISH[i] % types.length];
        var fr = Math.max(14, num(type.size, 40) * s * 0.8);
        var dir = (i % 2 === 0) ? 1 : -1;
        var span = view.fw + fr * 6;
        var p = frac(t * (0.035 + 0.012 * i) + i * 0.37);
        var fx = view.fx + (dir > 0 ? p : 1 - p) * span - fr * 3;
        var fy = view.fy + view.fh * DECO_LANES[i] + Math.sin(t * 1.3 + i * 1.7) * 12 * s;
        artFish(ctx, type, fx, fy, fr, dir, t + i, OPT_NORMAL);
      }
    }
    // 几个装饰泡泡
    for (i = 0; i < 4; i++) {
      var bp = frac(t * (0.05 + i * 0.013) + i * 0.29);
      artBubble(ctx, view.fx + view.fw * (0.12 + 0.25 * i) + Math.sin(t + i * 2) * 10 * s, view.fy + view.fh * (1.05 - bp * 1.1), (14 + i * 5) * s, t);
    }

    // 标题：逐字（字母）彩色起伏，字距按实际字宽排，超宽等比缩小
    var title = tr('title');
    var G = glyphs(ctx, GL_TITLE, title, L.ts, w * 0.9, isCJK() ? 0.05 : 0.03);
    var ts = G.fs;
    var x0 = L.cx - G.total / 2;
    var ci = 0;
    ctx.font = 'bold ' + ts + 'px ' + FF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (i = 0; i < title.length; i++) {
      var ch = title.charAt(i);
      if (ch === ' ') continue;
      var cy = L.titleY + Math.sin(t * 2 + i * 0.8) * ts * 0.05;
      var cx = x0 + G.xs[i];
      ctx.lineWidth = ts * 0.3;
      ctx.strokeStyle = '#0b4f8a';
      ctx.strokeText(ch, cx, cy);
      ctx.lineWidth = ts * 0.14;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(ch, cx, cy);
      ctx.fillStyle = TITLE_COLORS[ci++ % TITLE_COLORS.length];
      ctx.fillText(ch, cx, cy);
    }

    // 副标题
    var subT = tr('subtitle');
    if (subT) {
      txt(ctx, subT, L.cx, L.subY, fitSize(ctx, subT, L.sub, w * 0.9), '#ffffff', '#0b4f8a', 0.26);
    }

    // 语言切换
    drawLangPill(ctx, LP, 'lang');

    // 开始按钮：呼吸 + 外圈脉冲
    var breathe = 1 + 0.06 * Math.sin(t * 3);
    var pulse = frac(t * 0.7);
    S(ctx);
    ctx.globalAlpha = (1 - pulse) * 0.55;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, 6 * s);
    ctx.beginPath();
    ctx.arc(L.cx, L.btnY, L.R * (1 + pulse * 0.35), 0, TAU);
    ctx.stroke();
    R(ctx);

    beginButton(ctx, L.cx, L.btnY, L.R, '#ffa726', '#d9741a', breathe * pressScale('start'));
    iconPlay(ctx, L.R);
    R(ctx);
  }

  function tapTitle(x, y, view) {
    var L = titleLayout(view);
    if (inPill(LP, x, y, 4)) { tapLang('lang'); return true; }
    if (inCircle(x, y, L.cx, L.btnY, L.R * 1.2)) {
      press('start');
      play('tap');
      act('startPlay');
    }
    return true;
  }

  // ───────────── HUD ─────────────
  function hudLayout(state, view) {
    var w = view.w, s = view.s;
    var m = Math.max(12 * s, 8);
    var gap = Math.max(12 * s, 8);
    var bd = Math.max(84 * s, 56);
    var br = bd / 2;
    HL.m = m;
    HL.br = br;
    HL.pad = gap / 2;                    // 命中区比视觉大的量（两按钮之间不重叠）
    HL.by = m + br;
    HL.muteX = w - m - br;
    HL.albumX = w - m - bd - gap - br;

    var stars = Math.max(0, Math.floor(num(state.stars, 0)));
    var digits = 1, v = stars;
    while (v >= 10) { v = Math.floor(v / 10); digits++; }

    var avail = Math.max(60, HL.albumX - br - gap - m);
    var ph = Math.min(bd, Math.max(72 * s, 48));
    var font = ph * 0.62;
    var starR = ph * 0.36;
    var fixed = ph * 0.22 + starR * 2 + ph * 0.14 + ph * 0.3;
    var pw = fixed + digits * font * digitK;
    if (pw > avail) {
      font = Math.max(10, (avail - fixed) / (digits * digitK));
      pw = avail;
    }
    HL.px = m;
    HL.py = m + (bd - ph) / 2;
    HL.pw = pw;
    HL.ph = ph;
    HL.font = font;
    HL.starR = starR;

    HL.barH = Math.max(20 * s, 12);
    HL.barW = Math.min(avail - HL.barH, Math.max(pw, 190 * s));
    HL.barX = m;
    HL.barY = m + bd + Math.max(8 * s, 5);
    return HL;
  }

  function drawHUD(ctx, state, view, t) {
    // 数字实际宽度（随字体而变）：量一次，供 hudLayout 估算底板宽度
    digitK = clamp(mw(ctx, '8', 100) / 100, 0.45, 0.85) + 0.02;
    var L = hudLayout(state, view);
    var stars = Math.max(0, Math.floor(num(state.stars, 0)));
    var C = Game.CONFIG || {};

    // 星星底板
    var k = (t - bounceT) / 0.45;
    var bounce = (k >= 0 && k < 1) ? Math.sin(k * PI) : 0;
    S(ctx);
    ctx.fillStyle = 'rgba(10,50,110,0.45)';
    rr(ctx, L.px, L.py, L.pw, L.ph, L.ph / 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, L.ph * 0.05);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke();
    R(ctx);

    var sx = L.px + L.ph * 0.22 + L.starR;
    var sy = L.py + L.ph / 2;
    artStar(ctx, sx, sy, L.starR * (1 + bounce * 0.45), bounce * 0.5 + Math.sin(t * 1.5) * 0.08, 1);

    S(ctx);
    var nx = sx + L.starR + L.ph * 0.14;
    ctx.translate(nx, sy);
    ctx.scale(1 + bounce * 0.3, 1 + bounce * 0.3);
    txt(ctx, String(stars), 0, L.ph * 0.03, L.font, '#fff3b0', '#7a4a00', 0.2, 'left');
    R(ctx);

    // 里程碑进度条
    var every = Math.max(1, Math.floor(num(C.MILESTONE_EVERY, 20)));
    var prog = (stars % every) / every;
    S(ctx);
    ctx.fillStyle = 'rgba(10,50,110,0.45)';
    rr(ctx, L.barX, L.barY, L.barW, L.barH, L.barH / 2);
    ctx.fill();
    var inner = L.barH * 0.16;
    var fw = Math.max(L.barH - inner * 2, (L.barW - inner * 2) * prog);
    if (prog > 0) {
      ctx.fillStyle = '#ffd84d';
      rr(ctx, L.barX + inner, L.barY + inner, fw, L.barH - inner * 2, (L.barH - inner * 2) / 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      rr(ctx, L.barX + inner * 2, L.barY + inner * 1.6, Math.max(0, fw - inner * 2), (L.barH - inner * 2) * 0.3, L.barH);
      ctx.fill();
    }
    ctx.lineWidth = Math.max(1.5, L.barH * 0.12);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    rr(ctx, L.barX, L.barY, L.barW, L.barH, L.barH / 2);
    ctx.stroke();
    R(ctx);
    // 终点的大星星（目标）
    artStar(ctx, L.barX + L.barW, L.barY + L.barH / 2, L.barH * (0.95 + 0.08 * Math.sin(t * 3)), 0, 1);

    // 右上角按钮
    beginButton(ctx, L.albumX, L.by, L.br, '#4db8ff', '#1f7fc4', pressScale('album'));
    iconBook(ctx, L.br);
    R(ctx);

    var muted = !!state.muted;
    beginButton(ctx, L.muteX, L.by, L.br, muted ? '#9fb3c8' : '#5fcf80', muted ? '#6f8296' : '#2f9e55', pressScale('mute'));
    iconSpeaker(ctx, L.br, muted);
    R(ctx);
  }

  function tapHUD(x, y, state, view) {
    var L = hudLayout(state, view);
    var hr = L.br + L.pad;
    if (inCircle(x, y, L.albumX, L.by, hr)) {
      press('album');
      play('page');
      scrollY = 0;
      act('openAlbum');
      return true;
    }
    if (inCircle(x, y, L.muteX, L.by, hr)) {
      press('mute');
      play('tap');
      act('toggleMute');
      return true;
    }
    // 星星底板和进度条：消费点击但无动作
    if (x >= 0 && y >= 0 && x <= L.px + Math.max(L.pw, L.barW + L.barH) && y <= L.barY + L.barH + L.pad) {
      return true;
    }
    return false;
  }

  // ───────────── 图鉴 ─────────────
  function albumLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var pm = Math.max(12 * s, 8);
    var pw = Math.min(w - pm * 2, 1150 * s);
    var ph = h - pm * 2;
    var px = (w - pw) / 2, py = pm;
    var hh = Math.max(88 * s, 64);
    var pad = Math.max(12 * s, 8);
    var closeR = Math.max(34 * s, 28);

    AL.px = px; AL.py = py; AL.pw = pw; AL.ph = ph; AL.hh = hh;
    AL.closeR = closeR;
    AL.closeX = px + pw - pad * 0.6 - closeR;
    AL.closeY = py + hh / 2;
    AL.titleSize = Math.max(46 * s, 24);
    var band = hh - Math.max(8 * s, 5);
    var aph = Math.min(band - 8, Math.max(64 * s, 48));
    pillRect(AP, px + pad * 0.8, py + band / 2 - aph / 2, aph);

    AL.gx = px + pad;
    AL.gy = py + hh;
    AL.gw = pw - pad * 2;
    AL.gh = ph - hh - pad;

    var n = fishTypes().length;
    var minCell = Math.max(150 * s, 96);
    var cols = clamp(Math.floor(AL.gw / minCell), 2, 6);
    if (n > 0 && cols > n) cols = n;
    var rows = Math.max(1, Math.ceil(n / cols));
    AL.cols = cols;
    AL.rows = rows;
    AL.cellW = AL.gw / cols;
    AL.cellH = Math.min(AL.cellW * 1.2, Math.max(190 * s, 124));
    AL.contentH = rows * AL.cellH;
    AL.maxScroll = Math.max(0, AL.contentH - AL.gh);
    scrollY = clamp(num(scrollY, 0), 0, AL.maxScroll);
    return AL;
  }

  function drawAlbum(ctx, state, view, t) {
    var w = view.w, h = view.h, s = view.s;
    var L = albumLayout(view);
    var types = fishTypes();
    var caught = state.caught || EMPTY;
    var i;

    // 遮罩
    ctx.fillStyle = 'rgba(6,30,70,0.62)';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);

    // 面板
    var rad = Math.max(28 * s, 16);
    S(ctx);
    ctx.fillStyle = '#e9f7ff';
    rr(ctx, L.px, L.py, L.pw, L.ph, rad);
    ctx.fill();
    // 标题栏
    S(ctx);
    rr(ctx, L.px, L.py, L.pw, L.ph, rad);
    ctx.clip();
    ctx.fillStyle = '#4db8ff';
    ctx.fillRect(L.px, L.py, L.pw, L.hh - Math.max(8 * s, 5));
    R(ctx);
    ctx.lineWidth = Math.max(3, 6 * s);
    ctx.strokeStyle = '#ffffff';
    rr(ctx, L.px, L.py, L.pw, L.ph, rad);
    ctx.stroke();
    R(ctx);

    var headY = L.py + (L.hh - Math.max(8 * s, 5)) / 2;
    // 已收集数量
    var gotCount = 0;
    for (i = 0; i < types.length; i++) if (num(caught[types[i].id], 0) > 0) gotCount++;
    if (gotCount !== hdrGot || types.length !== hdrTotal) {
      hdrGot = gotCount; hdrTotal = types.length; hdrStr = gotCount + '/' + types.length;
    }
    // 标题栏：[语言按钮] [★ 12/32] 标题 [✕]；放不下时先省略收集数，再缩小标题
    var hGap = Math.max(12 * s, 8);
    var hLeft = AP.ok ? AP.x + AP.w + hGap : L.px + hGap;
    var hRight = L.closeX - L.closeR - hGap;
    var albumT = tr('album');
    var tSize = Math.round(L.titleSize);
    var tW = mw(ctx, albumT, tSize) * 1.06;            // 含描边余量
    var hf = Math.max(tSize * 0.62, 16);
    var hsr = hf * 0.6;
    var cntW = hsr * 2 + hf * 0.25 + mw(ctx, hdrStr, hf) * 1.06;
    if (tW + hGap + cntW <= hRight - hLeft) {
      artStar(ctx, hLeft + hsr, headY, hsr, 0, 1);
      txt(ctx, hdrStr, hLeft + hsr * 2 + hf * 0.25, headY + hf * 0.03, hf, '#fff3b0', '#0b4f8a', 0.24, 'left');
      hLeft += cntW + hGap;
    } else if (tW > hRight - hLeft) {
      tSize = fitSize(ctx, albumT, tSize, (hRight - hLeft) / 1.06, 10);
      tW = mw(ctx, albumT, tSize) * 1.06;
    }
    var tCx = L.px + L.pw / 2;
    if (tCx - tW / 2 < hLeft) tCx = hLeft + tW / 2;
    if (tCx + tW / 2 > hRight) tCx = hRight - tW / 2;
    txt(ctx, albumT, tCx, headY, tSize, '#ffffff', '#0b4f8a', 0.22);
    drawLangPill(ctx, AP, 'albumLang');

    // 网格（裁剪 + 滚动）
    S(ctx);
    ctx.beginPath();
    ctx.rect(L.gx, L.gy, L.gw, L.gh);
    ctx.clip();
    var cellPad = Math.max(5 * s, 3);
    var cw = L.cellW, chh = L.cellH;
    var fr = Math.min(cw * 0.23, chh * 0.2);
    var nameSize = clamp(cw * 0.16, 13, 30 * s > 13 ? 30 * s : 13);
    for (i = 0; i < types.length; i++) {
      var type = types[i];
      var col = i % L.cols, row = (i - col) / L.cols;
      var x = L.gx + col * cw;
      var y = L.gy + row * chh - scrollY;
      if (y + chh < L.gy || y > L.gy + L.gh) continue;
      var count = Math.floor(num(caught[type.id], 0));
      var got = count > 0;
      var shaking = (i === shakeIdx && t - shakeT >= 0 && t - shakeT < 0.4);
      if (shaking) {
        var sk = (t - shakeT) / 0.4;
        x += Math.sin(sk * PI * 6) * cw * 0.07 * (1 - sk);
      }
      var ccx = x + cw / 2;

      var big = !!type.big;
      ctx.fillStyle = got ? (big ? '#fff0b8' : '#fff6d8') : (big ? '#d9e2f7' : '#cfe4f5');
      rr(ctx, x + cellPad, y + cellPad, cw - cellPad * 2, chh - cellPad * 2, Math.max(18 * s, 10));
      ctx.fill();
      if (big) {
        // 大家伙：加粗金色双层边框 + 左上角小皇冠
        ctx.lineWidth = Math.max(4, 8 * s);
        ctx.strokeStyle = got ? '#f5a700' : '#c9a548';
        ctx.stroke();
        ctx.lineWidth = Math.max(1.5, 3 * s);
        ctx.strokeStyle = '#fff2a8';
        ctx.stroke();
        drawCrown(ctx, x + cellPad + cw * 0.15, y + cellPad + chh * 0.1, Math.max(cw * 0.1, 9), got);
      } else {
        ctx.lineWidth = Math.max(2, 4 * s);
        ctx.strokeStyle = got ? '#ffc94d' : '#a9c8e2';
        ctx.stroke();
      }
      // 半径只取决于格子大小（不用 type.size）；大家伙造型更长，再收一点
      var cr = big ? fr * 0.88 : fr;

      if (got) {
        var bob = Math.sin(t * 2 + i) * chh * 0.015;
        artFish(ctx, type, ccx, y + chh * 0.36 + bob, cr, 1, t + i * 0.7, OPT_NORMAL);
        var nf = NF_CELLS[i] || (NF_CELLS[i] = newNF());
        fitName(ctx, nf, nameOf(type), nameSize, cw - cellPad * 2 - nameSize * 0.7, Math.max(11, nameSize * 0.8));
        if (nf.l2) {
          txt(ctx, nf.l1, ccx, y + chh * 0.61, nf.fs, '#7a4a00', '#ffffff', 0.28);
          txt(ctx, nf.l2, ccx, y + chh * 0.61 + nf.fs * 1.08, nf.fs, '#7a4a00', '#ffffff', 0.28);
          txt(ctx, '×' + count, ccx, y + chh * 0.89, Math.min(nameSize * 0.85, nf.fs), '#ff7a1a', '#ffffff', 0.28);
        } else {
          txt(ctx, nf.l1, ccx, y + chh * 0.69, nf.fs, '#7a4a00', '#ffffff', 0.28);
          txt(ctx, '×' + count, ccx, y + chh * 0.86, nameSize * 0.92, '#ff7a1a', '#ffffff', 0.28);
        }
      } else {
        artFish(ctx, type, ccx, y + chh * 0.36, cr, 1, 0, OPT_SIL);
        txt(ctx, isCJK() ? '？' : '?', ccx, y + chh * 0.77, nameSize * 1.5, '#ffffff', '#6f94b8', 0.26);
      }
    }
    R(ctx);

    // 滚动条 + 上下"还有更多"提示
    if (L.maxScroll > 0) {
      var bw = Math.max(9 * s, 6);
      var trackX = L.gx + L.gw - bw * 0.55;
      var thumbH = Math.max(32, L.gh * (L.gh / L.contentH));
      var ty = L.gy + (L.gh - thumbH) * (scrollY / L.maxScroll);
      var fadeH = Math.min(L.gh * 0.16, Math.max(46 * s, 28));
      var moreDown = scrollY < L.maxScroll - 2, moreUp = scrollY > 2;
      var gr;
      S(ctx);
      // 上下渐隐，暗示内容被遮住
      if (moreDown) {
        gr = ctx.createLinearGradient(0, L.gy + L.gh - fadeH, 0, L.gy + L.gh);
        if (gr && gr.addColorStop) {
          gr.addColorStop(0, 'rgba(233,247,255,0)');
          gr.addColorStop(1, 'rgba(233,247,255,0.95)');
          ctx.fillStyle = gr;
          ctx.fillRect(L.gx, L.gy + L.gh - fadeH, L.gw, fadeH);
        }
      }
      if (moreUp) {
        gr = ctx.createLinearGradient(0, L.gy, 0, L.gy + fadeH * 0.6);
        if (gr && gr.addColorStop) {
          gr.addColorStop(0, 'rgba(233,247,255,0.95)');
          gr.addColorStop(1, 'rgba(233,247,255,0)');
          ctx.fillStyle = gr;
          ctx.fillRect(L.gx, L.gy, L.gw, fadeH * 0.6);
        }
      }
      // 滚动条
      ctx.fillStyle = 'rgba(11,79,138,0.14)';
      rr(ctx, trackX, L.gy, bw, L.gh, bw / 2);
      ctx.fill();
      ctx.fillStyle = '#ff9a3c';
      rr(ctx, trackX, ty, bw, thumbH, bw / 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1, bw * 0.18);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      // 跳动的箭头
      var ar = Math.max(24 * s, 15);
      var acx = L.px + L.pw / 2;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2.5, ar * 0.28);
      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = '#ff9a3c';
      if (moreDown) {
        var ay = L.gy + L.gh - ar * 1.0 + Math.sin(t * 4) * ar * 0.28;
        ctx.beginPath();
        ctx.moveTo(acx - ar, ay - ar * 0.5);
        ctx.lineTo(acx + ar, ay - ar * 0.5);
        ctx.lineTo(acx, ay + ar * 0.6);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
      if (moreUp) {
        var uy = L.gy + ar * 0.8 - Math.sin(t * 4) * ar * 0.2;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.moveTo(acx - ar * 0.7, uy + ar * 0.35);
        ctx.lineTo(acx + ar * 0.7, uy + ar * 0.35);
        ctx.lineTo(acx, uy - ar * 0.42);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
      R(ctx);
    }

    // 关闭按钮
    beginButton(ctx, L.closeX, L.closeY, L.closeR, '#ff6b6b', '#c94444', pressScale('close'));
    iconCross(ctx, L.closeR);
    R(ctx);

    // 介绍卡片（盖在面板上）
    if (cardIdx >= 0) {
      var ct = types[cardIdx];
      if (!ct || !(num(caught[ct.id], 0) > 0)) closeCard();
      else drawCard(ctx, ct, Math.floor(num(caught[ct.id], 0)), view, t, gotCount > 1);
    }
  }

  function drawCrown(ctx, x, y, r, bright) {
    S(ctx);
    ctx.translate(x, y);
    ctx.rotate(-0.22);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-r, r * 0.6);
    ctx.lineTo(-r, -r * 0.45);
    ctx.lineTo(-r * 0.45, r * 0.05);
    ctx.lineTo(0, -r * 0.75);
    ctx.lineTo(r * 0.45, r * 0.05);
    ctx.lineTo(r, -r * 0.45);
    ctx.lineTo(r, r * 0.6);
    ctx.closePath();
    ctx.lineWidth = Math.max(1.5, r * 0.36);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.strokeStyle = bright ? '#d98a00' : '#a88a3a';
    ctx.fillStyle = bright ? '#ffd23d' : '#e6cf7a';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = bright ? '#ff6b6b' : '#c9a548';
    ctx.beginPath(); ctx.arc(0, r * 0.22, r * 0.17, 0, TAU); ctx.fill();
    R(ctx);
  }

  // ───────────── 图鉴：介绍卡片 ─────────────
  var NO_HEAD = '，。！？、；：,.!?）》」』”’…～~';   // 不能落在行首的标点

  function voiceSay(key) {
    try {
      var A = Game.Audio;
      if (A && typeof A.say === 'function') A.say(key, { priority: 1 });
    } catch (e) { /* 忽略 */ }
  }
  function voiceStop() {
    try {
      var A = Game.Audio;
      if (A && typeof A.stopVoice === 'function') A.stopVoice();
    } catch (e) { /* 忽略 */ }
  }

  function speakIntro(type) {
    if (!type) return;
    voiceSay('intro.' + type.id);
    // Audio 没有"是否在说话"的接口：按字数估算说话时长，驱动点头动画
    speakUntil = lastT + 0.8 + (introOf(type) || nameOf(type)).length * (isCJK() ? 0.25 : 0.075);
  }

  function openCard(idx, type) {
    if (cardIdx < 0) cardOpenT = lastT;
    cardIdx = idx;
    cardSwitchT = lastT;
    speakIntro(type);
  }

  function closeCard() {
    if (cardIdx >= 0) voiceStop();
    cardIdx = -1;
    speakUntil = -100;
  }

  // 从 cardIdx 朝 dir 方向找下一个已收集的生物（循环），找不到返回 -1
  function nextCaught(dir, state) {
    var types = fishTypes(), n = types.length;
    var caught = state.caught || EMPTY;
    for (var k = 1; k < n; k++) {
      var j = ((cardIdx + dir * k) % n + n) % n;
      if (num(caught[types[j].id], 0) > 0) return j;
    }
    return -1;
  }

  function cardLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var pm = Math.max(12 * s, 8);
    var land = w > h * 1.25;
    var cw, chh;
    if (land) {
      cw = Math.min(w - pm * 2, Math.max(1000 * s, 560));
      chh = Math.min(h - pm * 2, Math.max(620 * s, 300));
    } else {
      cw = Math.min(w - pm * 2, Math.max(560 * s, 300));
      chh = Math.min(h - pm * 2, Math.max(820 * s, 440));
    }
    var x = (w - cw) / 2, y = (h - chh) / 2;
    var p = Math.max(16 * s, 10), g = Math.max(10 * s, 6);
    var H = chh - p * 2;
    CL.land = land;
    CL.x = x; CL.y = y; CL.w = cw; CL.h = chh; CL.p = p; CL.g = g; CL.H = H;
    CL.closeR = Math.max(30 * s, 28);
    CL.closeX = x + cw - p * 0.6 - CL.closeR;
    CL.closeY = y + p * 0.6 + CL.closeR;
    CL.R1 = Math.max(46 * s, 32);
    CL.Ra = Math.max(38 * s, 28);
    CL.btnY = y + chh - p - CL.R1;
    CL.nmS = Math.max(52 * s, 24);
    CL.f0 = Math.max(30 * s, 16);
    var nameH = CL.nmS * 1.3;
    CL.nameH = nameH;
    if (land) {
      var lw = cw * 0.44;
      CL.colW = lw;
      CL.replayX = x + lw / 2;
      var area = H - CL.R1 * 2 - g;
      CL.fishX = x + lw / 2;
      CL.fishY = y + p + area / 2;
      CL.fishR = Math.max(16, Math.min(area / 2.5, lw * 0.23));
      CL.textW = cw - lw - p * 2;
      CL.textX = x + lw + (cw - lw - p) / 2;
      CL.regionTop = y + p * 0.6 + CL.closeR * 2 + g * 0.5;
      CL.regionH = (y + chh - p) - CL.regionTop;
      CL.allowedH = CL.regionH - nameH - g;
    } else {
      CL.colW = cw;
      CL.replayX = x + cw / 2;
      CL.fishX = x + cw / 2;
      CL.textW = cw - p * 2;
      CL.textX = x + cw / 2;
      CL.allowedH = H - CL.R1 * 2 - nameH - g * 3 - Math.max(H * 0.34, 90);
    }
    pillRect(CP, x + p * 0.6, y + p * 0.6, Math.max(60 * s, 48));
    var bgap = Math.max(14 * s, 8);
    CL.prevX = CL.replayX - CL.R1 - bgap - CL.Ra;
    CL.nextX = CL.replayX + CL.R1 + bgap + CL.Ra;
    return CL;
  }

  // 中文：逐字折行，标点不落行首
  function wrapChars(ctx, text, maxW, f) {
    var lines = FIT.lines;
    lines.length = 0;
    var line = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var cand = line + ch;
      if (line.length > 0 && mw(ctx, cand, f) > maxW) {
        if (NO_HEAD.indexOf(ch) >= 0 && line.length > 1) {
          // 标点不落行首：把上一行最后一个字带下来
          lines.push(line.slice(0, -1));
          line = line.slice(-1) + ch;
        } else {
          lines.push(line);
          line = ch;
        }
      } else {
        line = cand;
      }
    }
    if (line) lines.push(line);
  }

  // 英文：按单词折行（标点粘在前一个单词上）；只有单个单词超宽时才在词内强制断开
  function wrapWords(ctx, text, maxW, f) {
    var lines = FIT.lines;
    lines.length = 0;
    var words = text.split(' ');
    var line = '';
    for (var i = 0; i < words.length; i++) {
      var wd = words[i];
      if (!wd) continue;
      var cand = line ? line + ' ' + wd : wd;
      if (mw(ctx, cand, f) <= maxW) { line = cand; continue; }
      if (line) lines.push(line);
      if (mw(ctx, wd, f) <= maxW) { line = wd; continue; }
      line = '';
      for (var j = 0; j < wd.length; j++) {
        var ch = wd.charAt(j);
        if (line && mw(ctx, line + ch, f) > maxW) { lines.push(line); line = ch; }
        else line += ch;
      }
    }
    if (line) lines.push(line);
  }

  // 按宽度折行；行数放不下就逐级缩小字号。结果缓存在 FIT 里，只有输入变化才重新计算
  function fitIntro(ctx, text, maxW, allowedH, f0) {
    maxW = Math.round(maxW); allowedH = Math.round(allowedH); f0 = Math.round(f0);
    var cjk = isCJK();
    if (FIT.text === text && FIT.w === maxW && FIT.h === allowedH && FIT.f0 === f0 && FIT.ff === FF && FIT.cjk === cjk) return;
    FIT.text = text; FIT.w = maxW; FIT.h = allowedH; FIT.f0 = f0; FIT.ff = FF; FIT.cjk = cjk;
    var f = f0;
    for (;;) {
      if (cjk) wrapChars(ctx, text, maxW, f); else wrapWords(ctx, text, maxW, f);
      if (FIT.lines.length * f * 1.35 <= allowedH || f <= 10) break;
      f -= 1;
    }
    FIT.font = f;
  }

  function drawCard(ctx, type, count, view, t, multi) {
    var w = view.w, h = view.h, s = view.s;
    var L = cardLayout(view);
    var big = !!type.big;
    var i;

    // 遮罩
    S(ctx);
    ctx.globalAlpha = clamp((t - cardOpenT) / 0.2, 0, 1);
    ctx.fillStyle = 'rgba(6,30,70,0.6)';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);
    R(ctx);

    // 文字排版（先算，鱼图区域取剩余空间）
    var intro = introOf(type);
    S(ctx);
    fitIntro(ctx, intro, L.textW, Math.max(20, L.allowedH), L.f0);
    R(ctx);
    var f = FIT.font, lh = f * 1.35;
    var introH = intro ? FIT.lines.length * lh : 0;
    var fishY, fishR, nameY, textTop;
    if (L.land) {
      fishY = L.fishY; fishR = L.fishR;
      var block = L.nameH + L.g + introH;
      var top = L.regionTop + Math.max(0, (L.regionH - block) / 2);
      nameY = top + L.nameH / 2;
      textTop = top + L.nameH + L.g;
    } else {
      var areaH = L.H - L.R1 * 2 - L.nameH - introH - L.g * 3;
      fishY = L.y + L.p + areaH / 2;
      fishR = Math.max(16, Math.min(areaH / 2.5, L.w * 0.23));
      nameY = L.y + L.p + areaH + L.g + L.nameH / 2;
      textTop = nameY + L.nameH / 2 + L.g;
    }

    // 大图不要压到左上角的语言按钮和右上角的 ✕
    var dq;
    if (CP.ok && L.fishX > CP.x + CP.w && fishY > CP.y + CP.h) {
      dq = Math.sqrt((L.fishX - CP.x - CP.w) * (L.fishX - CP.x - CP.w) + (fishY - CP.y - CP.h) * (fishY - CP.y - CP.h));
      fishR = Math.max(16, Math.min(fishR, dq * 0.92));
    }
    if (!L.land) {
      dq = Math.sqrt((L.closeX - L.fishX) * (L.closeX - L.fishX) + (L.closeY - fishY) * (L.closeY - fishY)) - L.closeR;
      fishR = Math.max(16, Math.min(fishR, dq));
    }

    var e = easeOutBack((t - cardOpenT) / 0.35);
    if (e < 0.02) return;
    var ccx = L.x + L.w / 2, ccy = L.y + L.h / 2;
    S(ctx);
    ctx.translate(ccx, ccy);
    ctx.scale(e, e);
    ctx.translate(-ccx, -ccy);

    // 卡片
    var rad = Math.max(34 * s, 18);
    ctx.fillStyle = big ? '#fff3c4' : '#fffaf0';
    rr(ctx, L.x, L.y, L.w, L.h, rad);
    ctx.fill();
    ctx.lineWidth = Math.max(5, 11 * s);
    ctx.strokeStyle = big ? '#f5a700' : '#ffb347';
    ctx.stroke();
    ctx.lineWidth = Math.max(2, 4 * s);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // 鱼图背景：一圈淡蓝水色
    ctx.fillStyle = big ? '#ffe9a0' : '#d6f0ff';
    ctx.beginPath();
    ctx.ellipse(L.fishX, fishY, Math.min(fishR * 1.95, L.colW / 2 - L.p * 0.5), fishR * 1.22, 0, 0, TAU);
    ctx.fill();

    // 大图：说话期间开心表情 + 点头晃动
    var speaking = t < speakUntil;
    var sw = easeOutBack((t - cardSwitchT) / 0.3);
    var fr2 = fishR * (0.7 + 0.3 * sw);
    S(ctx);
    ctx.translate(L.fishX, fishY + (speaking ? Math.sin(t * 9) * fishR * 0.06 : Math.sin(t * 2) * fishR * 0.03));
    if (speaking) ctx.rotate(Math.sin(t * 5) * 0.07);
    artFish(ctx, type, 0, 0, fr2, 1, t, speaking ? OPT_HAPPY : OPT_NORMAL);
    R(ctx);
    if (big) {
      var crR = Math.max(fishR * 0.24, 12);
      drawCrown(ctx, L.fishX, Math.max(L.y + L.p + crR, fishY - fishR * 1.2), crR, true);
    }

    // 名字 + ×次数（同一行）
    if (count !== cardCountN) { cardCountN = count; cardCountS = '×' + count; }
    var name = nameOf(type);
    var nmS = Math.round(L.nmS), cS = Math.round(nmS * 0.68), gapN = nmS * 0.3;
    var nw = mw(ctx, name, nmS) * 1.04, cwid = mw(ctx, cardCountS, cS) * 1.04;
    var totalW = nw + gapN + cwid;
    if (totalW > L.textW) {
      var k = L.textW / totalW;
      nmS = Math.max(8, Math.floor(nmS * k)); cS = Math.max(8, Math.floor(cS * k)); gapN *= k;
      nw = mw(ctx, name, nmS) * 1.04; cwid = mw(ctx, cardCountS, cS) * 1.04;
      totalW = nw + gapN + cwid;
    }
    var nx = L.textX - totalW / 2;
    txt(ctx, name, nx + nw / 2, nameY, nmS, '#7a4a00', '#ffffff', 0.26);
    txt(ctx, cardCountS, nx + nw + gapN, nameY + nmS * 0.08, cS, '#ff7a1a', '#ffffff', 0.28, 'left');

    // 介绍文字（给家长看）
    for (i = 0; i < FIT.lines.length && intro; i++) {
      txt(ctx, FIT.lines[i], L.textX, textTop + lh * (i + 0.5), f, '#4a3410', '#ffffff', 0.22);
    }

    // 再听一次（说话时轻轻脉动）
    beginButton(ctx, L.replayX, L.btnY, L.R1, '#5fcf80', '#2f9e55',
      (speaking ? 1 + 0.05 * Math.sin(t * 8) : 1) * pressScale('replay'));
    iconSpeaker(ctx, L.R1, false);
    R(ctx);

    // 上一个 / 下一个
    if (multi) {
      beginButton(ctx, L.prevX, L.btnY, L.Ra, '#4db8ff', '#1f7fc4', pressScale('prev'));
      ctx.scale(-1, 1);
      iconPlay(ctx, L.Ra);
      R(ctx);
      beginButton(ctx, L.nextX, L.btnY, L.Ra, '#4db8ff', '#1f7fc4', pressScale('next'));
      iconPlay(ctx, L.Ra);
      R(ctx);
    }

    // 语言切换
    drawLangPill(ctx, CP, 'cardLang');

    // 关闭
    beginButton(ctx, L.closeX, L.closeY, L.closeR, '#ff6b6b', '#c94444', pressScale('cardClose'));
    iconCross(ctx, L.closeR);
    R(ctx);

    R(ctx);
  }

  function tapCard(x, y, state, view) {
    var L = cardLayout(view);
    var types = fishTypes();
    if (inPill(CP, x, y, 4)) { tapLang('cardLang'); return true; }
    if (inCircle(x, y, L.closeX, L.closeY, L.closeR * 1.2)) {
      press('cardClose');
      play('page');
      closeCard();
      return true;
    }
    if (inCircle(x, y, L.replayX, L.btnY, L.R1 * 1.1)) {
      press('replay');
      play('tap');
      speakIntro(types[cardIdx]);
      return true;
    }
    var dir = inCircle(x, y, L.prevX, L.btnY, L.Ra * 1.12) ? -1 : (inCircle(x, y, L.nextX, L.btnY, L.Ra * 1.12) ? 1 : 0);
    if (dir !== 0) {
      var j = nextCaught(dir, state);
      if (j >= 0) {
        press(dir < 0 ? 'prev' : 'next');
        play('page');
        openCard(j, types[j]);
      }
      return true;
    }
    // 卡片以外的遮罩 → 关闭
    if (x < L.x || x > L.x + L.w || y < L.y || y > L.y + L.h) {
      play('page');
      closeCard();
    }
    return true;
  }

  function tapAlbum(x, y, state, view) {
    if (cardIdx >= 0) return tapCard(x, y, state, view);
    var L = albumLayout(view);
    if (inPill(AP, x, y, 5)) { tapLang('albumLang'); return true; }
    if (inCircle(x, y, L.closeX, L.closeY, L.closeR * 1.3)) {
      press('close');
      play('page');
      voiceStop();
      act('closeAlbum');
      return true;
    }
    // 格子：只有在裁剪后的可视网格区域内才可点中
    if (x >= L.gx && x < L.gx + L.gw && y >= L.gy && y < L.gy + L.gh) {
      var types = fishTypes();
      var col = Math.floor((x - L.gx) / L.cellW);
      var row = Math.floor((y - L.gy + scrollY) / L.cellH);
      var idx = row * L.cols + col;
      if (col >= 0 && col < L.cols && row >= 0 && idx < types.length) {
        var type = types[idx];
        var caught = state.caught || EMPTY;
        play('tap');
        if (num(caught[type.id], 0) > 0) {
          openCard(idx, type);
        } else {
          shakeIdx = idx;
          shakeT = lastT;
          voiceSay('ui.unknown');
        }
      }
    }
    return true;
  }

  // ───────────── 捕获大家伙：全游戏最隆重的庆祝层 ─────────────
  var RAINBOW = ['#ff6b6b', '#ffa94d', '#ffd84d', '#5fcf80', '#4db8ff', '#8f7bff', '#ff8fb8'];
  var BL = { T: 0, r: 0, nm: 0, sr: 0, titleY: 0, fishY: 0, nameY: 0, starY: 0 };
  var plusCacheN = -1, plusCacheS = '';

  function rnd(k) { return frac(Math.sin(k * 12.9898 + 78.233) * 43758.5453); }

  function bigLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var m = Math.max(12 * s, 8);
    var T = Math.min(Math.max(84 * s, 34), (w * 0.9) / (Math.max(1, estW(tr('bigCatch'), 0.6)) * 1.02), h * 0.16);
    var nm = T * 0.62, sr = T * 0.72, g = T * 0.2;
    var fishH = (h - m * 2) - T * 1.3 - nm - sr - g * 3;
    // 竖向留出环绕星星的空间(×1.3)；横向鱼身可能伸到约 1.8r
    var r = Math.max(18, Math.min(fishH / 2.6, (w - m * 2) / 4.4, Math.min(w, h) * 0.22));
    var total = T * 1.3 + g + r * 2.6 + g + nm + g + sr;
    var top = Math.max(m, (h - total) / 2);
    BL.T = T; BL.r = r; BL.nm = nm; BL.sr = sr;
    BL.titleY = top + T * 0.65;
    BL.fishY = top + T * 1.3 + g + r * 1.3;
    BL.nameY = BL.fishY + r * 1.3 + g + nm / 2;
    BL.starY = BL.nameY + nm / 2 + g + sr / 2;
    return BL;
  }

  function drawBigCatch(ctx, c, view, t, time, dur) {
    var w = view.w, h = view.h, s = view.s;
    var out = clamp((dur - time) / 0.5, 0, 1);          // 结尾整体淡出
    if (out <= 0) return;
    var L = bigLayout(view);
    var cx = w / 2, cy = L.fishY, r = L.r, T = L.T;
    var type = c.type || null;
    var fadeIn = clamp(time / 0.3, 0, 1);
    var i, j, a, p;

    S(ctx);

    // 1) 压暗背景，让庆祝更突出
    ctx.globalAlpha = out * fadeIn * 0.42;
    ctx.fillStyle = '#1a1466';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);

    // 2) 缓慢旋转的彩虹放射光芒
    var reach = Math.sqrt(view.fw * view.fw + view.fh * view.fh);
    var RAYS = 14;
    S(ctx);
    ctx.translate(cx, cy);
    ctx.rotate(time * 0.25);
    ctx.globalAlpha = out * fadeIn * 0.26;
    for (i = 0; i < RAYS; i++) {
      ctx.fillStyle = RAINBOW[i % RAINBOW.length];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      a = TAU / RAYS * 0.5;
      ctx.lineTo(reach, 0);
      ctx.lineTo(Math.cos(a) * reach, Math.sin(a) * reach);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(TAU / RAYS);
    }
    R(ctx);

    // 3) 中央光晕
    var glowR = r * 3.2 * easeOutBack(time / 0.6) * (1 + 0.04 * Math.sin(time * 3));
    if (glowR > 1) {
      ctx.globalAlpha = out;
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
      if (g && g.addColorStop) {
        g.addColorStop(0, 'rgba(255,255,230,0.95)');
        g.addColorStop(0.45, 'rgba(255,236,140,0.5)');
        g.addColorStop(1, 'rgba(255,236,140,0)');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = 'rgba(255,240,160,0.4)';
      }
      ctx.beginPath(); ctx.arc(cx, cy, glowR, 0, TAU); ctx.fill();
    }

    // 4) 依次绽放的烟花（位置由固定种子决定）
    var FW = 8, FP = 18, life = 1.3;
    var fwR = Math.min(w, h) * 0.2;
    for (i = 0; i < FW; i++) {
      var ft = time - (0.2 + i * 0.42);
      if (ft < 0 || ft > life) continue;
      p = ft / life;
      var bx = view.fx + view.fw * (0.1 + 0.8 * rnd(i * 3 + 1));
      var by = view.fy + view.fh * (0.1 + 0.5 * rnd(i * 3 + 2));
      var spread = fwR * (0.75 + 0.5 * rnd(i * 3 + 3)) * (1 - (1 - p) * (1 - p) * (1 - p));
      var fall = p * p * fwR * 0.55;
      var pr = Math.max(1.5, (7 - 4 * p) * s);
      ctx.globalAlpha = out * (1 - p * p);
      var rot0 = rnd(i + 40) * TAU;
      for (j = 0; j < FP; j++) {
        a = rot0 + j * TAU / FP;
        var rad = spread * (j % 2 === 0 ? 1 : 0.62);
        ctx.fillStyle = (j % 3 === 2) ? '#ffffff' : RAINBOW[(i + (j % 2) * 3) % RAINBOW.length];
        ctx.beginPath();
        ctx.arc(bx + Math.cos(a) * rad, by + Math.sin(a) * rad + fall, pr, 0, TAU);
        ctx.fill();
      }
      // 绽放中心的小闪光
      if (p < 0.35) artSparkle(ctx, bx, by, fwR * 0.22 * (1 - p / 0.35), '#ffffff', out * (1 - p / 0.35));
    }

    // 5) 上升的泡泡 + 彩带 + 星星雨
    ctx.globalAlpha = out * fadeIn;
    for (i = 0; i < 10; i++) {
      var ub = frac(rnd(i + 70) + time * (0.16 + 0.1 * rnd(i + 80)));
      artBubble(ctx, view.fx + view.fw * rnd(i + 90) + Math.sin(time * 1.5 + i) * 14 * s, view.fy + view.fh * (1.1 - ub * 1.2), (14 + 26 * rnd(i + 100)) * s, t + i);
    }
    var N = 56;
    for (i = 0; i < N; i++) {
      var ha = rnd(i + 200), hb = rnd(i + 300);
      var px = view.fx + ha * view.fw + Math.sin(time * 2 + i) * 26 * s;
      var py = view.fy + (frac(hb * 1.7 + time * (0.28 + 0.3 * hb)) * 1.2 - 0.1) * view.fh;
      if (i % 4 === 0) {
        artStar(ctx, px, py, (14 + 14 * hb) * s, time * 2 + i, out * fadeIn);
      } else {
        S(ctx);
        ctx.translate(px, py);
        ctx.rotate(time * (2 + hb * 3) + i);
        ctx.scale(1, 0.4 + 0.6 * Math.abs(Math.sin(time * 4 + i)));
        ctx.fillStyle = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
        var cs = (9 + 10 * ha) * s;
        rr(ctx, -cs, -cs * 0.5, cs * 2, cs, cs * 0.3);
        ctx.fill();
        R(ctx);
      }
    }

    // 6) 中央大鱼 + 环绕旋转的星星（后半圈在鱼后面，前半圈在鱼前面）
    ctx.globalAlpha = out;
    var enter = easeOutBack((time - 0.1) / 0.55);
    var RING = 10, pass, sn;
    for (pass = 0; pass < 2; pass++) {
      if (enter > 0.02) {
        for (i = 0; i < RING; i++) {
          a = time * 1.3 + i * TAU / RING;
          sn = Math.sin(a);
          if ((pass === 0) !== (sn < 0)) continue;
          var rs = r * (0.17 + 0.05 * sn) * enter;
          var rx = cx + Math.cos(a) * Math.min(r * 1.85, w / 2 - rs - 2) * enter;
          var ry = cy + sn * r * 1.08 * enter;
          if (i % 3 === 2) artSparkle(ctx, rx, ry, rs * 1.2, '#ffffff', out);
          else artStar(ctx, rx, ry, rs, a * 1.5, out);
        }
      }
      if (pass === 0 && type && enter > 0.02) {
        artFish(ctx, type, cx, cy + Math.sin(time * 3) * r * 0.05,
          r * enter * (1 + 0.04 * Math.sin(time * 5)), 1, t, OPT_HAPPY);
      }
    }

    // 7) 标题：逐字（字母）彩色弹跳，字距按实际字宽排，超宽等比缩小
    var bigT = tr('bigCatch');
    var G = glyphs(ctx, GL_BIG, bigT, T, w * 0.9, 0.02);
    var n = bigT.length;
    var x0 = cx - G.total / 2;
    var stepD = Math.min(0.07, 0.42 / Math.max(1, n));
    var ci = 0;
    T = G.fs;
    ctx.font = 'bold ' + T + 'px ' + FF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (i = 0; i < n; i++) {
      var ch = bigT.charAt(i);
      if (ch === ' ') continue;
      ci++;
      var ce = easeOutBack((time - 0.15 - i * stepD) / 0.4);
      if (ce <= 0.02) continue;
      S(ctx);
      ctx.translate(x0 + G.xs[i], L.titleY - Math.abs(Math.sin(time * 4 - i * 0.55)) * T * 0.1);
      ctx.scale(ce, ce);
      ctx.rotate(Math.sin(time * 4 - i * 0.55) * 0.06);
      ctx.lineWidth = T * 0.3;
      ctx.strokeStyle = '#5a1f9a';
      ctx.strokeText(ch, 0, 0);
      ctx.lineWidth = T * 0.13;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(ch, 0, 0);
      ctx.fillStyle = RAINBOW[ci % RAINBOW.length];
      ctx.fillText(ch, 0, 0);
      R(ctx);
    }

    // 8) 名字
    var ne = easeOutBack((time - 0.45) / 0.4);
    var bName = nameOf(type);
    if (bName && ne > 0.02) {
      var bnS = fitSize(ctx, bName, L.nm, w * 0.88);
      S(ctx);
      ctx.translate(cx, L.nameY);
      ctx.scale(ne, ne);
      txt(ctx, bName, 0, 0, bnS, '#ffffff', '#0b4f8a', 0.28);
      R(ctx);
    }

    // 9) 本次得到的星星：大星星 + "+N"
    var stars = type ? Math.floor(num(type.stars, 0)) : 0;
    var se = easeOutBack((time - 0.7) / 0.4);
    if (stars > 0 && se > 0.02) {
      if (stars !== plusCacheN) { plusCacheN = stars; plusCacheS = '+' + stars; }
      var sr = L.sr;
      var half = (sr * 1.15 + mw(ctx, plusCacheS, sr * 0.9)) / 2;
      S(ctx);
      ctx.translate(cx, L.starY);
      ctx.scale(se, se);
      artStar(ctx, -half + sr / 2, 0, sr * 0.5 * (1 + 0.1 * Math.sin(time * 6)), Math.sin(time * 3) * 0.25, out);
      txt(ctx, plusCacheS, -half + sr * 1.15, sr * 0.03, sr * 0.9, '#ffe066', '#a8480f', 0.24, 'left');
      R(ctx);
    }

    // 10) 「新朋友」小徽章（首次捕获）
    var be = easeOutBack((time - 0.9) / 0.4);
    if (c.isNew && be > 0.02) {
      var badgeT = tr('newBadge');
      var bf = fitSize(ctx, badgeT, Math.max(L.nm * 0.72, 14), w * 0.42, 10);
      var bw = mw(ctx, badgeT, bf) + bf * 1.2, bh = bf * 1.7;
      var m = Math.max(12 * s, 8);
      var bxx = Math.min(cx + r * 1.25, w - m - bw * 0.56);
      var byy = cy - r * 0.92;
      S(ctx);
      ctx.translate(bxx, byy);
      ctx.rotate(0.2 + Math.sin(time * 3) * 0.05);
      ctx.scale(be, be);
      ctx.fillStyle = '#ff5f8f';
      rr(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
      ctx.fill();
      ctx.lineWidth = Math.max(2, bf * 0.14);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      txt(ctx, badgeT, 0, bf * 0.03, bf, '#ffffff', '#b3204f', 0.2);
      R(ctx);
    }

    // 11) 开场一次柔和白闪：峰值 0.45，时长 0.25 秒，只出现一次（不频闪）
    if (time < 0.25) {
      ctx.globalAlpha = 0.45 * Math.sin(PI * time / 0.25) * out;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(view.fx, view.fy, view.fw, view.fh);
    }

    R(ctx);
  }

  // ───────────── 庆祝层 ─────────────
  function drawCelebration(ctx, state, view, t) {
    var c = state.celebration;
    if (!c) return;
    var w = view.w, h = view.h, s = view.s;
    var time = Math.max(0, num(c.time, 0));
    var dur = Math.max(0.1, num(c.duration, 2));
    if (c.kind === 'bigCatch') { drawBigCatch(ctx, c, view, t, time, dur); return; }
    if (c.kind !== 'newFriend' && c.kind !== 'milestone') return;   // 未知 kind：什么都不画
    var enter = easeOutBack(time / 0.45);
    var alpha = clamp((dur - time) / 0.4, 0, 1) * clamp(time / 0.12, 0, 1);
    if (alpha <= 0) return;
    var cx = w / 2, cy = h / 2;
    var i, a;

    S(ctx);
    ctx.globalAlpha = alpha;

    if (c.kind === 'newFriend') {
      var r = Math.min(w, h) * 0.13;
      // 光晕
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 3);
      if (g && g.addColorStop) {
        g.addColorStop(0, 'rgba(255,250,200,0.9)');
        g.addColorStop(0.5, 'rgba(255,230,120,0.4)');
        g.addColorStop(1, 'rgba(255,230,120,0)');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = 'rgba(255,240,160,0.4)';
      }
      ctx.beginPath(); ctx.arc(cx, cy, r * 3 * enter, 0, TAU); ctx.fill();

      // 旋转光芒
      S(ctx);
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.6);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      for (i = 0; i < 8; i++) {
        ctx.rotate(TAU / 8);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(r * 2.4 * enter, -r * 0.28);
        ctx.lineTo(r * 2.4 * enter, r * 0.28);
        ctx.closePath();
        ctx.fill();
      }
      R(ctx);

      // 一圈星星 / 闪光
      for (i = 0; i < 8; i++) {
        a = time * 0.9 + i * TAU / 8;
        var rx = cx + Math.cos(a) * r * 2.15 * enter;
        var ry = cy + Math.sin(a) * r * 1.5 * enter;
        if (i % 2 === 0) artStar(ctx, rx, ry, r * 0.24, a, alpha);
        else artSparkle(ctx, rx, ry, r * (0.22 + 0.08 * Math.sin(time * 6 + i)), '#ffffff', alpha);
      }

      // 新朋友大图
      if (c.type) {
        var fs = r * enter * (1 + 0.04 * Math.sin(time * 5));
        if (fs > 0.5) artFish(ctx, c.type, cx, cy, fs, 1, t, OPT_HAPPY);
      }

      var nfT = tr('newFriend');
      var big0 = Math.min(Math.max(60 * s, 28), w * 0.8 / 4.5);
      var big = fitSize(ctx, nfT, big0, w * 0.86);
      S(ctx);
      ctx.translate(cx, cy - r * 1.75);
      ctx.scale(enter, enter);
      ctx.rotate(Math.sin(time * 4) * 0.04);
      txt(ctx, nfT, 0, 0, big, '#ffe066', '#b3421f', 0.24);
      R(ctx);
      var nfName = nameOf(c.type);
      if (nfName) {
        S(ctx);
        ctx.translate(cx, cy + r * 1.75);
        ctx.scale(enter, enter);
        txt(ctx, nfName, 0, 0, fitSize(ctx, nfName, big0 * 0.85, w * 0.86), '#ffffff', '#0b4f8a', 0.26);
        R(ctx);
      }
    } else {
      // milestone：彩带 + 星星雨（未知 kind 已在上面返回）
      var N = 44;
      for (i = 0; i < N; i++) {
        var ha = frac(i * 0.6180339 + 0.13);
        var hb = frac(i * 0.3247 + 0.41);
        var px = view.fx + ha * view.fw + Math.sin(time * 2 + i) * 24 * s;
        var py = view.fy + (frac(hb * 1.3 + time * (0.3 + 0.35 * hb)) * 1.2 - 0.1) * view.fh;
        if (i % 4 === 0) {
          artStar(ctx, px, py, (16 + 14 * hb) * s, time * 2 + i, alpha);
        } else {
          S(ctx);
          ctx.translate(px, py);
          ctx.rotate(time * (2 + hb * 3) + i);
          ctx.scale(1, 0.4 + 0.6 * Math.abs(Math.sin(time * 4 + i)));
          ctx.fillStyle = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
          var cs = (10 + 10 * ha) * s;
          rr(ctx, -cs, -cs * 0.5, cs * 2, cs, cs * 0.3);
          ctx.fill();
          R(ctx);
        }
      }
      var greatT = tr('great');
      var sz = fitSize(ctx, greatT, Math.min(Math.max(110 * s, 44), w * 0.85 / 4.5), w * 0.82);
      // 大星星
      artStar(ctx, cx, cy - sz * 1.05, sz * 0.6 * enter * (1 + 0.06 * Math.sin(time * 6)), Math.sin(time * 3) * 0.2, alpha);
      S(ctx);
      ctx.translate(cx, cy + sz * 0.25);
      ctx.scale(enter, enter);
      ctx.rotate(Math.sin(time * 5) * 0.05);
      ctx.font = 'bold ' + Math.round(sz) + 'px ' + FF;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = sz * 0.3;
      ctx.strokeStyle = '#b3421f';
      ctx.strokeText(greatT, 0, 0);
      ctx.lineWidth = sz * 0.13;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(greatT, 0, 0);
      ctx.fillStyle = '#ffd84d';
      ctx.fillText(greatT, 0, 0);
      R(ctx);
    }
    R(ctx);
  }

  // ───────────── 休息提醒 ─────────────
  function restLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var pm = Math.max(12 * s, 8);
    var cw = Math.min(w - pm * 2, Math.max(540 * s, 264));
    var chh = Math.min(h - pm * 2, Math.max(560 * s, 300));
    RL.w = cw; RL.h = chh;
    RL.x = (w - cw) / 2;
    RL.y = (h - chh) / 2;
    RL.cx = w / 2;
    RL.u = Math.min(chh * 0.14, cw * 0.17);
    RL.iconY = RL.y + chh * 0.27;
    RL.font = Math.min(Math.max(44 * s, 22), cw * 0.84 / 7);
    RL.textY = RL.y + chh * 0.555;
    RL.btnR = Math.min(Math.max(54 * s, 34), chh * 0.15);
    RL.btnY = RL.y + chh * 0.8;
    return RL;
  }

  function drawRest(ctx, state, view, t) {
    var w = view.w, h = view.h, s = view.s;
    var L = restLayout(view);
    var u = L.u, i;

    ctx.fillStyle = 'rgba(20,24,80,0.66)';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);

    // 卡片
    S(ctx);
    ctx.fillStyle = '#3d4db3';
    rr(ctx, L.x, L.y, L.w, L.h, Math.max(36 * s, 18));
    ctx.fill();
    ctx.lineWidth = Math.max(3, 7 * s);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    R(ctx);

    // 月亮
    var mx = L.cx - u * 1.0, my = L.iconY - u * 0.15;
    S(ctx);
    ctx.fillStyle = '#ffe066';
    ctx.beginPath(); ctx.arc(mx, my, u, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3d4db3';
    ctx.beginPath(); ctx.arc(mx + u * 0.48, my - u * 0.3, u * 0.84, 0, TAU); ctx.fill();
    R(ctx);

    // 小星星
    for (i = 0; i < 3; i++) {
      artStar(ctx, L.cx + u * (0.1 + i * 0.85), L.iconY - u * (1.05 - (i % 2) * 0.45),
        u * (0.16 + 0.05 * Math.sin(t * 2 + i * 2)), 0, 0.9);
    }

    // 闭眼睡觉的小鱼
    var fx = L.cx + u * 0.95, fy = L.iconY + u * 0.45 + Math.sin(t * 1.5) * u * 0.06;
    S(ctx);
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath();
    ctx.moveTo(fx + u * 0.6, fy);
    ctx.lineTo(fx + u * 1.15, fy - u * 0.42);
    ctx.lineTo(fx + u * 1.15, fy + u * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx, fy, u * 0.85, u * 0.58, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.ellipse(fx - u * 0.1, fy + u * 0.22, u * 0.5, u * 0.22, 0, 0, TAU); ctx.fill();
    // 闭着的眼睛
    ctx.strokeStyle = '#4a2a10';
    ctx.lineWidth = Math.max(2, u * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(fx - u * 0.42, fy - u * 0.14, u * 0.15, 0.15, PI - 0.15); ctx.stroke();
    // 腮红
    ctx.fillStyle = 'rgba(255,120,140,0.6)';
    ctx.beginPath(); ctx.ellipse(fx - u * 0.42, fy + u * 0.12, u * 0.13, u * 0.08, 0, 0, TAU); ctx.fill();
    R(ctx);
    // 呼噜泡泡
    for (i = 0; i < 3; i++) {
      var bp = frac(t * 0.35 + i * 0.33);
      S(ctx);
      ctx.globalAlpha = 1 - bp;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, u * 0.05);
      ctx.beginPath();
      ctx.arc(fx - u * 0.95 - bp * u * 0.3, fy - u * 0.1 - bp * u * 1.0, u * (0.08 + bp * 0.12), 0, TAU);
      ctx.stroke();
      R(ctx);
    }

    var restT = tr('rest');
    txt(ctx, restT, L.cx, L.textY, fitSize(ctx, restT, Math.max(44 * s, 22), L.w * 0.84), '#ffffff', '#1c2466', 0.24);

    beginButton(ctx, L.cx, L.btnY, L.btnR, '#5fcf80', '#2f9e55',
      (1 + 0.04 * Math.sin(t * 3)) * pressScale('rest'));
    iconCheck(ctx, L.btnR);
    R(ctx);
  }

  function tapRest(x, y, view) {
    var L = restLayout(view);
    if (inCircle(x, y, L.cx, L.btnY, L.btnR * 1.3)) {
      press('rest');
      play('tap');
      act('dismissRest');
    }
    return true;
  }

  // ───────────── 对外接口 ─────────────
  function draw(ctx, state, view, t) {
    if (!ctx || !state) return;
    var v = getView(view);
    if (!v) return;
    t = num(t, 0);
    lastT = t;

    // 星星增加检测
    var stars = num(state.stars, 0);
    if (lastStars >= 0 && stars > lastStars) bounceT = t;
    lastStars = stars;

    if (state.scene !== 'album' && cardIdx >= 0) closeCard();   // 图鉴被关闭：卡片随之关闭并停掉语音

    // 语言：每帧同步字体栈；切换时若介绍卡片开着，用新语言重新播报
    syncLang();
    var lang = curLang();
    if (lang !== lastLang) {
      if (lastLang !== null && cardIdx >= 0 && state.scene === 'album') speakIntro(fishTypes()[cardIdx]);
      lastLang = lang;
    }
    if (state.scene !== lastScene) {
      if (state.scene === 'album') { scrollY = 0; cardIdx = -1; }
      lastScene = state.scene;
    }

    var base = saveDepth;
    ctx.save();
    saveDepth++;
    try {
      // 之后的坐标系原点是安全矩形左上角；电脑上安全区为 0，不做任何变换
      if (v.ox !== 0 || v.oy !== 0) ctx.translate(v.ox, v.oy);
      if (state.scene === 'title') drawTitle(ctx, state, v, t);
      else if (state.scene === 'play') drawHUD(ctx, state, v, t);
      else if (state.scene === 'album') drawAlbum(ctx, state, v, t);

      if (state.celebration) drawCelebration(ctx, state, v, t);
      if (state.restReminder) drawRest(ctx, state, v, t);
    } catch (e) {
      /* 绝不向外抛 */
    }
    // 无论是否出错，都把 save 栈恢复到进入时的深度
    while (saveDepth > base) {
      saveDepth--;
      try { ctx.restore(); } catch (e2) { /* 忽略 */ }
    }
  }

  function handleTap(x, y, state, view) {
    try {
      if (!state) return false;
      var v = getView(view);
      if (!v) return false;
      x = num(x, -1) - v.ox; y = num(y, -1) - v.oy;   // 换到安全矩形的局部坐标，与绘制用同一套布局
      syncLang();
      if (state.restReminder) return tapRest(x, y, v);
      if (state.scene === 'title') return tapTitle(x, y, v);
      if (state.scene === 'album') return tapAlbum(x, y, state, v);
      if (state.scene === 'play') return tapHUD(x, y, state, v);
      return false;
    } catch (e) {
      return false;
    }
  }

  function handleDrag(dy, state, view) {
    try {
      if (!state) return false;
      if (state.restReminder) return true;
      if (state.scene !== 'album') return false;
      if (cardIdx >= 0) return true;                 // 卡片显示期间不滚动图鉴
      var v = getView(view);
      if (!v) return true;
      albumLayout(v);
      scrollY = clamp(scrollY - num(dy, 0), 0, AL.maxScroll);
      return true;
    } catch (e) {
      return false;
    }
  }

  Game.UI = {
    draw: draw,
    handleTap: handleTap,
    handleDrag: handleDrag
  };
})();
