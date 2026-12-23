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
  var TL = { cx: 0, ts: 0, titleY: 0, sub: 0, subY: 0, R: 0, btnY: 0, bh: 0, badgeY: 0 };
  var HL = { m: 0, br: 0, pad: 0, by: 0, muteX: 0, albumX: 0, gearX: 0, lbx: 0, lby: 0, lbw: 0, lbh: 0, px: 0, py: 0, pw: 0, ph: 0, font: 0, starR: 0, barX: 0, barY: 0, barW: 0, barH: 0 };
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

  function act(name, arg) {
    try {
      var a = Game.actions;
      if (a && typeof a[name] === 'function') a[name](arg);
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
      case 'settings': return '设置';
      case 'difficulty': return '难度';
      case 'diff.easy': return '简单';
      case 'diff.normal': return '普通';
      case 'diff.hard': return '挑战';
      case 'diffHint.easy': return '小鱼游得慢，泡泡大，道具多';
      case 'diffHint.normal': return '适合大多数小朋友';
      case 'diffHint.hard': return '小鱼游得快，泡泡小，星星多';
      case 'itemGet': return '得到道具！';
      case 'shellUp': return '贝壳升级！';
      case 'bubbleUp': return '泡泡升级！';
      case 'level': return '第 {n} 关';
      case 'levelUp': return '过关啦！';
      case 'unlocked': return '新解锁';
      case 'reset': return '重新开始';
      case 'resetConfirm': return '再点一次清空进度';
      case 'newColor': return '新颜色！';
      case 'event.school': return '鱼群来啦！';
      case 'event.hunt': return '保护小鱼！';
      case 'event.rare': return '稀有的朋友！';
      case 'event.party': return '好热闹！';
      case 'event.big': return '大家伙来啦！';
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

  function artBubble(ctx, x, y, r, t, opts) {
    var A = Game.Art;
    if (A && typeof A.drawBubble === 'function') {
      var d = saveDepth;
      try {
        if (opts) A.drawBubble(ctx, x, y, r, t, opts); else A.drawBubble(ctx, x, y, r, t);
        return;
      } catch (e) { saveDepth = d; }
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

  // ───────────── v9：关卡 ─────────────
  function levelN(state) {
    var lv = state.level;
    return Math.max(1, Math.floor(num(lv ? lv.n : 1, 1)));
  }
  function levelProgress(state) {
    var lv = state.level;
    if (!lv) return 0;
    var goal = num(lv.goal, 0);
    if (!(goal > 0)) {
      try {
        if (typeof Game.levelDef === 'function') goal = num((Game.levelDef(levelN(state)) || {}).goal, 0);
      } catch (e) { goal = 0; }
    }
    if (!(goal > 0)) return 0;
    return clamp(num(lv.stars, 0) / goal, 0, 1);
  }
  var lvlCacheN = -1, lvlCacheLang = '', lvlCacheTpl = '', lvlCacheS = '';
  function levelText(n) {
    var tpl = tr('level') || '{n}';
    if (n !== lvlCacheN || tpl !== lvlCacheTpl) {
      lvlCacheN = n; lvlCacheTpl = tpl;
      lvlCacheS = tpl.indexOf('{n}') >= 0 ? tpl.replace('{n}', String(n)) : tpl + ' ' + n;
    }
    return lvlCacheS;
  }
  // 关卡徽章的宽度（不依赖 ctx 的估算，布局和命中共用）；文字在绘制时量宽后缩进徽章
  function badgeW(text, hgt) { return estW(text, 0.62) * hgt * 0.52 + hgt * 0.9; }
  function drawLevelBadge(ctx, x, y, wB, hB, text, scale) {
    S(ctx);
    ctx.translate(x + wB / 2, y + hB / 2);
    if (scale && scale !== 1) ctx.scale(scale, scale);
    ctx.fillStyle = '#5a48c8';
    rr(ctx, -wB / 2, -hB / 2 + hB * 0.08, wB, hB, hB / 2);
    ctx.fill();
    ctx.fillStyle = '#8f7bff';
    rr(ctx, -wB / 2, -hB / 2, wB, hB, hB / 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, hB * 0.08);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    var fs = fitSize(ctx, text, hB * 0.52, wB - hB * 0.5);
    txt(ctx, text, 0, hB * 0.03, fs, '#ffffff', '#3d2f9e', 0.22);
    R(ctx);
  }
  function isLocked(type) {
    try {
      if (typeof Game.isUnlocked === 'function') return !Game.isUnlocked(type);
    } catch (e) { /* 忽略 */ }
    return false;
  }
  function unlockLv(type) {
    try {
      if (typeof Game.unlockLevel === 'function') return Math.max(1, Math.floor(num(Game.unlockLevel(type), 1)));
    } catch (e) { /* 忽略 */ }
    return 1;
  }
  function artLock(ctx, x, y, r) {
    var A = Game.Art;
    if (A && typeof A.drawLock === 'function') {
      var d = saveDepth;
      try { A.drawLock(ctx, x, y, r); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.strokeStyle = '#8a97a8';
    ctx.lineWidth = Math.max(1.5, r * 0.26);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y - r * 0.2, r * 0.42, PI, TAU); ctx.stroke();
    ctx.fillStyle = '#ffc94d';
    rr(ctx, x - r * 0.7, y - r * 0.2, r * 1.4, r * 1.1, r * 0.25);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#8a5a00';
    ctx.beginPath(); ctx.arc(x, y + r * 0.3, r * 0.17, 0, TAU); ctx.fill();
    R(ctx);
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
    var bhT = Math.max(48 * s, 28), gB = ts * 0.16;   // 副标题下面的关卡徽章
    var total = ts + g1 + sub + gB + bhT + g2 + Rb * 2.2;
    var top = Math.max(m, (h - total) / 2);
    // 左上角语言按钮：标题横向会碰到它时，整组下移；放不下再整体缩小
    pillRect(LP, m, m, Math.max(72 * s, 56));
    // 设置按钮（齿轮）紧跟在语言按钮右侧，同一行同样高度；窄屏上收紧间距，两者总宽不超过屏宽的 56%（320 宽 → 180）
    var gH = LP.h;
    var gGap = LP.ok ? Math.max(4, Math.min(Math.max(12 * s, 8), w * 0.5625 - LP.w - gH)) : 0;
    TG.r = gH / 2;
    TG.x = (LP.ok ? LP.x + LP.w + gGap : m) + gH / 2;
    TG.y = m + gH / 2;
    TG.pad = LP.ok ? Math.min(4, gGap / 2) : 4;
    {
      var gapP = Math.max(12 * s, 8);
      var halfT = Math.max(ew * ts * 1.05, estW(tr('subtitle'), 0.6) * sub) / 2;
      if (w / 2 - halfT < TG.x + TG.r + gapP) {
        var topMin = m + gH + gapP * 0.6 + ts * 0.24;   // 标题有起伏和粗描边，多留一点
        if (top < topMin) {
          top = topMin;
          var need = total + Rb * 0.3;                 // 开始按钮外圈的脉冲光圈也留在屏内
          if (top + need > h - m) {
            var k = Math.max(0.5, (h - m - top) / need);
            ts *= k; sub *= k; g1 *= k; g2 *= k; gB *= k;
            bhT = Math.max(bhT * k, 22);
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
    TL.bh = bhT;
    TL.badgeY = top + ts + g1 + sub + gB;
    TL.btnY = top + ts + g1 + sub + gB + bhT + g2 + Rb * 1.1;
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

    // 当前关卡徽章
    var lvT = levelText(levelN(state));
    var lvW = Math.min(w * 0.8, badgeW(lvT, L.bh));
    drawLevelBadge(ctx, L.cx - lvW / 2, L.badgeY, lvW, L.bh, lvT, 1);

    // 语言切换
    drawLangPill(ctx, LP, 'lang');
    // 设置
    beginButton(ctx, TG.x, TG.y, TG.r, '#9b8cff', '#6a5acd', pressScale('gear'));
    artGear(ctx, 0, 0, TG.r * 0.58, '#ffffff');
    R(ctx);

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
    if (inPill(LP, x, y, TG.pad)) { tapLang('lang'); return true; }
    if (inCircle(x, y, TG.x, TG.y, TG.r + TG.pad)) { tapGear(); return true; }
    if (inCircle(x, y, L.cx, L.btnY, L.R * 1.2)) {
      press('start');
      play('tap');
      act('startPlay');
    }
    return true;
  }

  // ───────────── HUD ─────────────
  // v14：HUD 上显示的星星数（星星飞到才入账）；starsShown 不是数字时用 stars
  function shownStars(state) {
    return Math.max(0, Math.floor(num(state.starsShown, num(state.stars, 0))));
  }
  // HUD 星星图标的中心（画布坐标）——星星粒子飞去的目标
  var STG = { x: 0, y: 0 };
  function starTarget(view) {
    try {
      var v = getView(view || Game.view);
      if (!v) return null;
      var L = hudLayout(Game.state || EMPTY_STATE, v);
      STG.x = L.px + L.ph * 0.22 + L.starR + v.ox;
      STG.y = L.py + L.ph / 2 + v.oy;
      return STG;
    } catch (e) { return null; }
  }
  var EMPTY_STATE = {};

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
    HL.gearX = w - m - br;
    HL.muteX = HL.gearX - bd - gap;
    HL.albumX = HL.muteX - bd - gap;

    var stars = shownStars(state);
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
    // 关卡徽章：星星底板右边放得下就放右边，否则放到进度条那一行的右侧
    var lbh = Math.max(40 * s, 26);
    var lbw = badgeW(levelText(levelN(state)), lbh);
    HL.lbh = lbh;
    if (m + pw + gap + lbw <= HL.albumX - br - gap) {
      HL.lbw = lbw;
      HL.lbx = m + pw + gap;
      HL.lby = HL.by - lbh / 2;
    } else {
      if (lbh > HL.barH) HL.barY += (lbh - HL.barH) / 2;      // 整行下移，徽章顶部不碰到上面的按钮
      var off = HL.barH * 1.15 + gap * 0.8;                    // 进度条末端的星星 + 间距
      HL.lbw = Math.min(lbw, w - m * 2 - off - 40);
      if (HL.barX + HL.barW + off + HL.lbw > w - m) HL.barW = Math.max(40, w - m - HL.lbw - off - HL.barX);
      HL.lbx = HL.barX + HL.barW + off;
      HL.lby = HL.barY + HL.barH / 2 - lbh / 2;
    }
    return HL;
  }

  function drawHUD(ctx, state, view, t) {
    // 数字实际宽度（随字体而变）：量一次，供 hudLayout 估算底板宽度
    digitK = clamp(mw(ctx, '8', 100) / 100, 0.45, 0.85) + 0.02;
    var L = hudLayout(state, view);
    var stars = shownStars(state);
    var C = Game.CONFIG || {};

    // 星星底板
    var k = (t - bounceT) / 0.45;
    var bounce = (k >= 0 && k < 1) ? Math.sin(k * PI) : 0;
    var pop = clamp(num(state.starPop, 0), 0, 1);      // v14：main 在星星落袋时置 1 并衰减
    if (pop > bounce) bounce = pop;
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

    // 关卡徽章
    drawLevelBadge(ctx, L.lbx, L.lby, L.lbw, L.lbh, levelText(levelN(state)), 1);

    // 本关进度条（level.stars / level.goal）
    var prog = levelProgress(state);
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

    beginButton(ctx, L.gearX, L.by, L.br, '#9b8cff', '#6a5acd', pressScale('gear'));
    artGear(ctx, 0, 0, L.br * 0.58, '#ffffff');
    R(ctx);

    drawItemBar(ctx, state, view, t);
    drawGearInfo(ctx, state, view, t);
  }

  function tapHUD(x, y, state, view) {
    var L = hudLayout(state, view);
    var hr = L.br + L.pad;
    if (inCircle(x, y, L.gearX, L.by, hr)) { tapGear(); return true; }
    if (tapItemBar(x, y, state, view)) return true;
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
    if (x >= L.lbx && x <= L.lbx + L.lbw && y >= L.lby && y <= L.lby + L.lbh) return true;   // 关卡徽章
    return false;
  }

  // ───────────── v7：齿轮 / 道具图标的安全封装 ─────────────
  var TG = { x: 0, y: 0, r: 0, pad: 4 };   // 标题页的设置按钮

  function tapGear() {
    press('gear');
    play('tap');
    act('openSettings');
  }

  function artGear(ctx, x, y, r, color) {
    var A = Game.Art;
    if (A && typeof A.drawGear === 'function') {
      var d = saveDepth;
      try { A.drawGear(ctx, x, y, r, color); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    for (var i = 0; i < 8; i++) {
      rr(ctx, -r * 0.19, -r, r * 0.38, r * 0.5, r * 0.1);
      ctx.fill();
      ctx.rotate(PI / 4);
    }
    ctx.lineWidth = r * 0.36;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.52, 0, TAU); ctx.stroke();
    R(ctx);
  }

  function artItem(ctx, item, x, y, r, t) {
    var A = Game.Art;
    if (A && typeof A.drawItemIcon === 'function') {
      var d = saveDepth;
      try { A.drawItemIcon(ctx, item.id, x, y, r, t); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.fillStyle = item.color || '#ffb347';
    ctx.beginPath(); ctx.arc(x, y, r * 0.9, 0, TAU); ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    R(ctx);
    artSparkle(ctx, x, y, r * 0.6, '#ffffff', 1);
  }

  function itemDefs() {
    var c = Game.CONFIG;
    return (c && c.ITEMS && c.ITEMS.length) ? c.ITEMS : EMPTY;
  }
  function itemNameOf(item) {
    if (!item) return '';
    try {
      var n = Game.i18n;
      if (n && typeof n.itemName === 'function') { var v = n.itemName(item); if (v) return String(v); }
    } catch (e) { /* 忽略 */ }
    return String(item.name || '');
  }
  function itemCount(state, id) {
    var it = state.items;
    return it ? Math.max(0, Math.floor(num(it[id], 0))) : 0;
  }
  function itemEffect(state, id) {
    var e = state.effects, o = e ? e[id] : null;
    return (o && num(o.left, 0) > 0) ? o : null;
  }
  // 当前爆出动画里的道具定义（没有则 null）
  function dropItem(state) {
    var dr = state.itemDrop;
    if (!dr) return null;
    var it = dr.item;
    if (typeof it === 'string') {
      var defs = itemDefs();
      for (var i = 0; i < defs.length; i++) if (defs[i].id === it) return defs[i];
      return null;
    }
    return (it && it.id) ? it : null;
  }

  // ───────────── v7：道具栏（仅 play） ─────────────
  // 左下角、发射器左侧，从左到右排；一行放不下就向上折行。发射器在安全矩形水平中点、底座距底 60*s。
  var IB = { d: 0, gap: 0, per: 1, per2: 1, x0: 0, y0: 0 };
  var DIG = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  var DROP_LAND = 0.3;      // 爆出动画最后 0.3 秒是"落位弹一下"

  function itemLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var m = Math.max(12 * s, 8);
    IB.d = Math.max(76 * s, 56);
    IB.gap = Math.max(10 * s, 6);
    var limit = w / 2 - Math.max(70 * s, 30);          // 发射器外壳（半径 54*s）左缘，留一点余量；320 宽时正好两列
    IB.per = Math.max(1, Math.floor((limit - m + IB.gap) / (IB.d + IB.gap)));
    IB.x0 = m + IB.d / 2;
    IB.y0 = h - m - IB.d / 2;
    // 极小的视口上，全部道具按"发射器左侧一列"向上折行会顶到 HUD：
    // 这时第二行起（已在发射器上方）改用整行宽度
    IB.per2 = IB.per;
    var n = itemDefs().length;
    var hudBottom = m + Math.max(84 * s, 56) + Math.max(8 * s, 5) + Math.max(40 * s, 26) + IB.gap;
    var maxRows = Math.max(1, Math.floor((h - m - hudBottom + IB.gap) / (IB.d + IB.gap)));
    if (Math.ceil(n / IB.per) > maxRows) {
      IB.per2 = Math.max(IB.per, Math.floor((w - m * 2 + IB.gap) / (IB.d + IB.gap)));
    }
    return IB;
  }
  function itemShown(state, item, dropId) {
    return itemCount(state, item.id) > 0 || !!itemEffect(state, item.id) || item.id === dropId;
  }
  // 道具在栏里的序号（只数显示出来的）；不显示返回 -1
  function slotIndex(state, id, dropId) {
    var defs = itemDefs(), k = 0;
    for (var i = 0; i < defs.length; i++) {
      if (!itemShown(state, defs[i], dropId)) continue;
      if (defs[i].id === id) return k;
      k++;
    }
    return -1;
  }
  function slotX(k) {
    var col = k < IB.per ? k : (k - IB.per) % IB.per2;
    return IB.x0 + col * (IB.d + IB.gap);
  }
  function slotY(k) {
    var row = k < IB.per ? 0 : 1 + Math.floor((k - IB.per) / IB.per2);
    return IB.y0 - row * (IB.d + IB.gap);
  }

  function drawItemBar(ctx, state, view, t) {
    var defs = itemDefs();
    if (!defs.length) return;
    var L = itemLayout(view);
    var di = dropItem(state), dropId = di ? di.id : null;
    var dTime = 0, dDur = 1;
    if (di) {
      dTime = Math.max(0, num(state.itemDrop.time, 0));
      dDur = Math.max(0.6, num(state.itemDrop.duration, 2.2));
    }
    var k = 0, r = L.d / 2;
    for (var i = 0; i < defs.length; i++) {
      var item = defs[i];
      if (!itemShown(state, item, dropId)) continue;
      var x = slotX(k), y = slotY(k);
      k++;
      var count = itemCount(state, item.id);
      var eff = itemEffect(state, item.id);
      var sc = pressScale('item.' + item.id), alpha = 1;
      if (item.id === dropId) {
        if (dTime < dDur - DROP_LAND) {
          // 图标还在飞：先按"还没到手"画
          count = Math.max(0, count - 1);
          if (count === 0 && !eff) alpha = 0.3;
        } else {
          sc *= 1 + 0.28 * Math.sin(PI * clamp((dTime - (dDur - DROP_LAND)) / DROP_LAND, 0, 1));
        }
      }
      S(ctx);
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.scale(sc, sc);
      // 生效中：柔和的呼吸光圈（慢速，不频闪）
      if (eff) {
        ctx.globalAlpha = alpha * (0.4 + 0.15 * Math.sin(t * 2.2));
        ctx.fillStyle = item.color || '#ffd84d';
        ctx.beginPath(); ctx.arc(0, 0, r * 1.16, 0, TAU); ctx.fill();
        ctx.globalAlpha = alpha;
      }
      // 底板
      ctx.fillStyle = 'rgba(10,50,110,0.35)';
      ctx.beginPath(); ctx.arc(0, r * 0.08, r, 0, TAU); ctx.fill();
      ctx.fillStyle = eff ? '#fffbe6' : '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      var lw = Math.max(3, r * 0.16);
      ctx.lineWidth = lw;
      // 外圈按品阶：1 铜 / 2 银 / 3 金
      ctx.strokeStyle = item.tier === 3 ? '#ffc21f' : (item.tier === 2 ? '#aebdcc' : (item.tier === 1 ? '#c98a4b' : (item.color || '#ffb347')));
      ctx.beginPath(); ctx.arc(0, 0, r - lw / 2, 0, TAU); ctx.stroke();
      // 生效中：环形剩余时间（深色轨道 + 亮绿色进度，和三种品阶色都能区分）
      if (eff) {
        var fr = clamp(num(eff.left, 0) / Math.max(0.001, num(eff.total, 1)), 0, 1);
        ctx.strokeStyle = 'rgba(30,40,80,0.55)';
        ctx.beginPath(); ctx.arc(0, 0, r - lw / 2, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#3fe08a';
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 0, r - lw / 2, -PI / 2, -PI / 2 + TAU * fr); ctx.stroke();
      }
      artItem(ctx, item, 0, 0, r * 0.62, t);
      // 左上角：作用对象角标（贝壳 / 泡泡 / 整片海），不盖住图标主体和右下角的数量
      if (item.target) artTarget(ctx, item.target, -r * 0.7, -r * 0.7, Math.max(r * 0.3, 9));
      // 数量角标（1 也显示；库存 0 只是在生效时不显示）
      if (count > 0) {
        var br = Math.max(r * 0.36, 10);
        var bx = r * 0.68, by = r * 0.68;
        ctx.fillStyle = '#ff5f6d';
        ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.fill();
        ctx.lineWidth = Math.max(1.5, br * 0.18);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        txt(ctx, count < 10 ? DIG[count] : String(count), bx, by + br * 0.06, br * 1.25, '#ffffff', null, 0);
      }
      R(ctx);
    }
  }

  function tapItemBar(x, y, state, view) {
    var defs = itemDefs();
    if (!defs.length) return false;
    var L = itemLayout(view);
    var di = dropItem(state), dropId = di ? di.id : null;
    var hr = L.d / 2 + L.gap / 2, k = 0;
    for (var i = 0; i < defs.length; i++) {
      var item = defs[i];
      if (!itemShown(state, item, dropId)) continue;
      var hit = inCircle(x, y, slotX(k), slotY(k), hr);
      k++;
      if (!hit) continue;
      // 库存为 0（只是还在生效 / 图标还在飞）时吃掉点击但不使用
      if (itemCount(state, item.id) > 0) {
        press('item.' + item.id);
        act('useItem', item.id);
      }
      return true;
    }
    return false;
  }

  // ───────────── v7：道具爆出动画（画在庆祝层之上） ─────────────
  function drawItemDrop(ctx, state, view, t) {
    var item = dropItem(state);
    if (!item) return;
    var dr = state.itemDrop;
    var w = view.w, h = view.h, s = view.s;
    var time = Math.max(0, num(dr.time, 0));
    var D = Math.max(0.6, num(dr.duration, 2.2));
    var tFly = D * 0.5, tLand = D - DROP_LAND;
    if (time >= tLand) return;                       // 已落位：由道具栏按钮弹一下
    var m = Math.max(12 * s, 8);
    var R0 = Math.max(64 * s, 40);
    var label = tr('itemGet'), name = itemNameOf(item);
    var ls = fitSize(ctx, label, Math.max(40 * s, 20), w - m * 2);
    var ns = fitSize(ctx, name, Math.max(34 * s, 18), w - m * 2);
    // 弹出位置夹在安全矩形内，保证光芒和上下两行文字都不出界
    var halfW = Math.max(mw(ctx, label, ls), mw(ctx, name, ns)) * 0.56;
    if (halfW < R0 * 1.3) halfW = R0 * 1.3;
    var px = num(dr.x, view.ox + w / 2) - view.ox, py = num(dr.y, view.oy + h / 2) - view.oy;
    var loX = m + halfW, hiX = w - m - halfW;
    px = loX > hiX ? w / 2 : clamp(px, loX, hiX);
    var loY = m + R0 * 1.3 + ls * 1.4, hiY = h - m - R0 * 1.3 - ns * 1.4;
    py = loY > hiY ? h / 2 : clamp(py, loY, hiY);

    var x = px, y = py, rad = R0, ta = 0, ga = 1;
    if (time < tFly) {
      rad = R0 * easeOutBack(time / 0.35) * (1 + 0.04 * Math.sin(time * 6));
      ta = clamp(time / 0.15, 0, 1) * clamp((tFly - time) / 0.2, 0, 1);
      ga = clamp((tFly - time) / 0.25, 0, 1);
    } else {
      // 沿弧线飞向道具栏里它的位置
      itemLayout(view);
      var k = slotIndex(state, item.id, item.id);
      var tx = slotX(Math.max(0, k)), ty = slotY(Math.max(0, k));
      var u = clamp((time - tFly) / Math.max(0.05, tLand - tFly), 0, 1);
      var e = u * u * (3 - 2 * u);
      var mx = (px + tx) / 2, my = Math.max(m + R0, Math.min(py, ty) - Math.max(140 * s, 70));
      var q = 1 - e;
      x = q * q * px + 2 * q * e * mx + e * e * tx;
      y = q * q * py + 2 * q * e * my + e * e * ty;
      rad = R0 + (IB.d * 0.31 - R0) * e;
      ga = 0;
    }
    if (rad < 1) return;

    S(ctx);
    // 光晕 + 缓慢旋转的光芒（只在弹出阶段）
    if (ga > 0) {
      ctx.globalAlpha = ga * 0.5;
      ctx.fillStyle = '#fff3a8';
      ctx.beginPath(); ctx.arc(x, y, rad * 1.25, 0, TAU); ctx.fill();
      S(ctx);
      ctx.translate(x, y);
      ctx.rotate(time * 0.9);
      ctx.globalAlpha = ga * 0.4;
      ctx.fillStyle = item.color || '#ffd84d';
      for (var i = 0; i < 10; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(rad * 1.3, -rad * 0.16);
        ctx.lineTo(rad * 1.3, rad * 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.rotate(TAU / 10);
      }
      R(ctx);
    }
    // 白色底盘 + 图标
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, rad * 0.86, 0, TAU); ctx.fill();
    ctx.lineWidth = Math.max(2, rad * 0.1);
    ctx.strokeStyle = item.color || '#ffb347';
    ctx.stroke();
    artItem(ctx, item, x, y, rad * 0.6, t);
    if (ta > 0) {
      ctx.globalAlpha = ta;
      txt(ctx, label, px, py - R0 * 1.3 - ls * 0.7, ls, '#ffe066', '#b3421f', 0.24);
      if (name) txt(ctx, name, px, py + R0 * 1.3 + ns * 0.7, ns, '#ffffff', '#0b4f8a', 0.26);
    }
    R(ctx);
  }

  // ───────────── v7：设置面板（任何 scene，最上层） ─────────────
  var SL = { x: 0, y: 0, w: 0, h: 0, p: 0, closeX: 0, closeY: 0, closeR: 0, titleY: 0, titleS: 0, labelY: 0, labelS: 0,
    dx0: 0, dy: 0, dw: 0, dh: 0, dgap: 0, n: 0, hintY: 0, hintS: 0, rowY: 0, rowH: 0, sndX: 0, sndW: 0,
    rsX: 0, rsY: 0, rsW: 0, rsH: 0 };
  var resetArmT = -100;     // "重新开始"进入确认态的时刻；3 秒内再点才真正清空
  function resetArmed() { return lastT - resetArmT >= 0 && lastT - resetArmT < 3; }
  var SP = { x: 0, y: 0, w: 0, h: 0, ok: false };   // 设置面板里的语言按钮
  var DEF_ORDER = ['easy', 'normal', 'hard'];
  var DIFF_COLORS = ['#5fcf80', '#4db8ff', '#ff9a3c'];
  var DIFF_DARK = ['#2f9e55', '#1f7fc4', '#d9741a'];
  var settingsT = -100, lastSettings = false;

  function diffOrder() {
    var D = (Game.CONFIG || {}).DIFFICULTY;
    return (D && D.order && D.order.length) ? D.order : DEF_ORDER;
  }
  function curDiff(state) {
    var o = diffOrder(), d = state.difficulty;
    if (typeof d === 'string' && o.indexOf(d) >= 0) return d;
    var D = (Game.CONFIG || {}).DIFFICULTY;
    if (D && typeof D.default === 'string' && o.indexOf(D.default) >= 0) return D.default;
    return o[Math.min(1, o.length - 1)];
  }

  function settingsLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var pm = Math.max(12 * s, 8), p = Math.max(18 * s, 10), g = Math.max(12 * s, 8);
    var cw = Math.min(w - pm * 2, Math.max(640 * s, 304));
    var hdrH = Math.max(64 * s, 56), labelH = Math.max(30 * s, 18), bh = Math.max(150 * s, 84);
    var hintH = Math.max(30 * s, 18) * 1.3, rowH = Math.max(72 * s, 56);
    var avail = h - pm * 2;
    var rsH = Math.max(46 * s, 36);                 // "重新开始"：放在最底部，比其他按钮小
    var fixed = p + hdrH + g + g * 0.7 + hintH + g + rowH + g + rsH + p;
    var withLabel = fixed + bh + labelH + g * 0.5 <= avail;       // 矮屏省略"难度"小标题
    var extra = withLabel ? labelH + g * 0.5 : 0;
    if (fixed + extra + bh > avail) bh = Math.max(64, avail - fixed - extra);
    var total = fixed + extra + bh;
    var x = (w - cw) / 2, y = Math.max(pm, (h - total) / 2);
    SL.x = x; SL.y = y; SL.w = cw; SL.h = total; SL.p = p;
    var yy = y + p;
    SL.closeR = Math.max(30 * s, 28);
    SL.closeX = x + cw - p * 0.6 - SL.closeR;
    SL.closeY = yy + hdrH / 2;
    SL.titleY = yy + hdrH / 2;
    SL.titleS = Math.max(44 * s, 22);
    yy += hdrH + g;
    SL.labelS = withLabel ? labelH * 0.82 : 0;
    if (withLabel) { SL.labelY = yy + labelH / 2; yy += labelH + g * 0.5; }
    var n = diffOrder().length;
    SL.n = n; SL.dgap = g;
    SL.dw = (cw - p * 2 - (n - 1) * g) / n;
    SL.dx0 = x + p; SL.dy = yy; SL.dh = bh;
    yy += bh + g * 0.7;
    SL.hintY = yy + hintH / 2;
    SL.hintS = hintH / 1.3 * 0.86;
    yy += hintH + g;
    SL.rowY = yy; SL.rowH = rowH;
    // 底部一行：声音开关 + 语言按钮，整体居中
    SL.sndW = rowH * 2.15;
    pillRect(SP, 0, yy, rowH);
    var rg = Math.max(16 * s, 8);
    var rowW = SL.sndW + (SP.ok ? rg + SP.w : 0);
    if (rowW > cw - p * 2) { rg = Math.max(4, rg - (rowW - (cw - p * 2))); rowW = SL.sndW + rg + SP.w; }
    SL.sndX = x + (cw - rowW) / 2;
    SP.x = SL.sndX + SL.sndW + rg;
    yy += rowH + g;
    SL.rsH = rsH; SL.rsY = yy;
    var longer = Math.max(estW(tr('reset'), 0.6), estW(tr('resetConfirm'), 0.6));
    SL.rsW = Math.min(cw - p * 2, longer * rsH * 0.44 + rsH * 1.1);
    SL.rsX = x + (cw - SL.rsW) / 2;
    return SL;
  }

  function drawSettings(ctx, state, view, t) {
    var s = view.s;
    var L = settingsLayout(view);
    var order = diffOrder(), cur = curDiff(state);
    var i;

    S(ctx);
    ctx.globalAlpha = clamp((t - settingsT) / 0.2, 0, 1);
    ctx.fillStyle = 'rgba(6,30,70,0.62)';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);
    R(ctx);

    var e = easeOutBack((t - settingsT) / 0.3);
    if (e < 0.02) return;
    var ccx = L.x + L.w / 2, ccy = L.y + L.h / 2;
    S(ctx);
    ctx.translate(ccx, ccy);
    ctx.scale(e, e);
    ctx.translate(-ccx, -ccy);

    // 卡片
    ctx.fillStyle = '#fffaf0';
    rr(ctx, L.x, L.y, L.w, L.h, Math.max(34 * s, 18));
    ctx.fill();
    ctx.lineWidth = Math.max(5, 11 * s);
    ctx.strokeStyle = '#9b8cff';
    ctx.stroke();
    ctx.lineWidth = Math.max(2, 4 * s);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // 标题（左右给关闭按钮让位）
    var title = tr('settings');
    var tS = fitSize(ctx, title, L.titleS, L.w - (L.closeR * 2 + L.p * 1.2) * 2);
    txt(ctx, title, ccx, L.titleY, tS, '#6a5acd', '#ffffff', 0.3);

    // "难度"小标题
    if (L.labelS > 0) {
      var lab = tr('difficulty');
      txt(ctx, lab, ccx, L.labelY, fitSize(ctx, lab, L.labelS, L.w - L.p * 2), '#8a7fb8', null, 0);
    }

    // 难度三选一：i+1 颗星表示难度，当前项高亮
    var baseF = Math.max(30 * s, 15);
    for (i = 0; i < order.length; i++) {
      var id = order[i], sel = id === cur;
      var bx = L.dx0 + i * (L.dw + L.dgap);
      var bcx = bx + L.dw / 2, bcy = L.dy + L.dh / 2;
      var bs = pressScale('diff.' + id) * (sel ? 1 : 0.94);
      S(ctx);
      ctx.translate(bcx, bcy);
      ctx.scale(bs, bs);
      ctx.translate(-bcx, -bcy);
      var brad = Math.max(22 * s, 12);
      if (sel) {
        ctx.fillStyle = DIFF_DARK[i % 3];
        rr(ctx, bx, L.dy + L.dh * 0.05, L.dw, L.dh, brad);
        ctx.fill();
      }
      ctx.fillStyle = sel ? DIFF_COLORS[i % 3] : '#e3ecf5';
      rr(ctx, bx, L.dy, L.dw, L.dh, brad);
      ctx.fill();
      ctx.lineWidth = sel ? Math.max(3, 6 * s) : Math.max(2, 3 * s);
      ctx.strokeStyle = sel ? '#ffffff' : '#c3d3e3';
      ctx.stroke();
      var cnt = i + 1;
      var sr = Math.min(L.dh * 0.17, (L.dw * 0.84) / (cnt * 2.3));
      var sx0 = bcx - (cnt - 1) * sr * 1.15;
      for (var j = 0; j < cnt; j++) {
        artStar(ctx, sx0 + j * sr * 2.3, L.dy + L.dh * 0.36, sr, 0, sel ? 1 : 0.5);
      }
      var dT = tr('diff.' + id) || id;
      var dS = fitSize(ctx, dT, baseF, L.dw - Math.max(10 * s, 8));
      if (sel) txt(ctx, dT, bcx, L.dy + L.dh * 0.76, dS, '#ffffff', DIFF_DARK[i % 3], 0.26);
      else txt(ctx, dT, bcx, L.dy + L.dh * 0.76, dS, '#7f97b0', null, 0);
      R(ctx);
    }

    // 当前难度的说明
    var hint = tr('diffHint.' + cur);
    if (hint) txt(ctx, hint, ccx, L.hintY, fitSize(ctx, hint, L.hintS, L.w - L.p * 2, 9), '#6b5b3a', null, 0);

    // 声音开关：喇叭 + 拨动开关
    var muted = !!state.muted;
    var rh = L.rowH, sc2 = pressScale('setSound');
    S(ctx);
    ctx.translate(L.sndX + L.sndW / 2, L.rowY + rh / 2);
    ctx.scale(sc2, sc2);
    ctx.translate(-L.sndW / 2, -rh / 2);
    ctx.fillStyle = muted ? '#6f8296' : '#2f9e55';
    rr(ctx, 0, rh * 0.07, L.sndW, rh, rh / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    rr(ctx, 0, 0, L.sndW, rh, rh / 2);
    ctx.fill();
    ctx.lineWidth = Math.max(2, rh * 0.07);
    ctx.strokeStyle = muted ? '#9fb3c8' : '#5fcf80';
    ctx.stroke();
    ctx.fillStyle = muted ? '#9fb3c8' : '#5fcf80';
    ctx.beginPath(); ctx.arc(rh * 0.5, rh * 0.5, rh * 0.36, 0, TAU); ctx.fill();
    S(ctx);
    ctx.translate(rh * 0.5, rh * 0.5);
    iconSpeaker(ctx, rh * 0.36, muted);
    R(ctx);
    var tw = rh * 0.86, th = rh * 0.44, tx = L.sndW - rh * 0.3 - tw, ty = rh * 0.5 - th / 2;
    ctx.fillStyle = muted ? '#c9d4df' : '#5fcf80';
    rr(ctx, tx, ty, tw, th, th / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(muted ? tx + th / 2 : tx + tw - th / 2, rh * 0.5, th * 0.4, 0, TAU); ctx.fill();
    R(ctx);

    // 语言
    drawLangPill(ctx, SP, 'setLang');

    // 重新开始（两步确认：点一次变红并换成确认文字，3 秒后自动恢复）
    var armed = resetArmed();
    var rsT = tr(armed ? 'resetConfirm' : 'reset');
    var rsc = pressScale('reset');
    S(ctx);
    ctx.translate(L.rsX + L.rsW / 2, L.rsY + L.rsH / 2);
    ctx.scale(rsc, rsc);
    ctx.fillStyle = armed ? '#ff5a5a' : '#eef1f6';
    rr(ctx, -L.rsW / 2, -L.rsH / 2, L.rsW, L.rsH, L.rsH / 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, L.rsH * 0.07);
    ctx.strokeStyle = armed ? '#c93636' : '#c3ccd8';
    ctx.stroke();
    txt(ctx, rsT, 0, L.rsH * 0.03, fitSize(ctx, rsT, L.rsH * 0.44, L.rsW - L.rsH * 0.7, 9), armed ? '#ffffff' : '#8793a5', null, 0);
    R(ctx);

    // 关闭
    beginButton(ctx, L.closeX, L.closeY, L.closeR, '#ff6b6b', '#c94444', pressScale('setClose'));
    iconCross(ctx, L.closeR);
    R(ctx);

    R(ctx);
  }

  function tapSettings(x, y, state, view) {
    var L = settingsLayout(view);
    if (inCircle(x, y, L.closeX, L.closeY, L.closeR * 1.2)) {
      press('setClose');
      play('page');
      act('closeSettings');
      return true;
    }
    var order = diffOrder();
    if (y >= L.dy && y <= L.dy + L.dh) {
      for (var i = 0; i < order.length; i++) {
        var bx = L.dx0 + i * (L.dw + L.dgap);
        if (x >= bx && x <= bx + L.dw) {
          press('diff.' + order[i]);
          act('setDifficulty', order[i]);      // tap 音效和语音由 main 播
          return true;
        }
      }
    }
    if (x >= L.sndX && x <= L.sndX + L.sndW && y >= L.rowY && y <= L.rowY + L.rowH) {
      press('setSound');
      play('tap');
      act('toggleMute');
      return true;
    }
    if (inPill(SP, x, y, 2)) { tapLang('setLang'); return true; }
    var rpad = Math.max(0, (44 - L.rsH) / 2);
    if (x >= L.rsX && x <= L.rsX + L.rsW && y >= L.rsY - rpad && y <= L.rsY + L.rsH + rpad) {
      press('reset');
      play('tap');
      if (resetArmed()) {
        resetArmT = -100;
        act('resetProgress');
        act('closeSettings');
      } else {
        resetArmT = lastT;
      }
      return true;
    }
    // 卡片以外的遮罩 → 关闭；卡片内空白只吃掉点击
    if (x < L.x || x > L.x + L.w || y < L.y || y > L.y + L.h) {
      play('page');
      act('closeSettings');
    }
    return true;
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
          drawCountRow(ctx, state, type, count, ccx, y + chh * 0.89, Math.min(nameSize * 0.85, nf.fs), nameSize, cw - cellPad * 4);
        } else {
          txt(ctx, nf.l1, ccx, y + chh * 0.69, nf.fs, '#7a4a00', '#ffffff', 0.28);
          drawCountRow(ctx, state, type, count, ccx, y + chh * 0.86, nameSize * 0.92, nameSize, cw - cellPad * 4);
        }
        // 抓到过闪亮版：右上角一颗小金星
        var shn = state.shiny;
        if (shn && typeof shn === 'object' && num(shn[type.id], 0) > 0) {
          var shr = Math.max(cw * 0.085, 8);
          artStar(ctx, x + cw - cellPad - shr * 1.35, y + cellPad + shr * 1.35, shr, 0.2, 1);
        }
      } else if (isLocked(type)) {
        // 尚未解锁：剪影 + 小锁 + 解锁关卡数字
        S(ctx);
        ctx.globalAlpha = 0.55;
        artFish(ctx, type, ccx, y + chh * 0.36, cr, 1, 0, OPT_SIL);
        R(ctx);
        var lkR = nameSize * 0.95;
        var lkN = unlockLv(type);
        var lkS = lkN < 10 ? DIG[lkN] : String(lkN);
        var lkW = mw(ctx, lkS, nameSize * 1.35);
        var lkX = ccx - (lkR * 1.6 + lkW) / 2;
        artLock(ctx, lkX + lkR * 0.7, y + chh * 0.77, lkR);
        txt(ctx, lkS, lkX + lkR * 1.6, y + chh * 0.78, nameSize * 1.35, '#ffffff', '#6f94b8', 0.26, 'left');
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

  // 格子底部一行：×次数 + 颜色小圆点（没有 variants 的生物只有次数，居中）
  function drawCountRow(ctx, state, type, count, cx, cy, size, nameSize, maxW) {
    var str = '×' + count;
    var vars = variantsOf(type);
    if (!vars) { txt(ctx, str, cx, cy, size, '#ff7a1a', '#ffffff', 0.28); return; }
    var n = vars.length + 1;
    var dr = clamp(nameSize * 0.3, 4, 8);
    var pitch = dr * 2.5, gap = dr * 1.4;
    var tw = mw(ctx, str, size);
    var total = tw + gap + pitch * (n - 1) + dr * 2;
    if (total > maxW) {
      var k = Math.max(0.5, (maxW - tw - gap) / (pitch * (n - 1) + dr * 2));
      dr *= k; pitch *= k;
      total = tw + gap + pitch * (n - 1) + dr * 2;
    }
    var x0 = cx - total / 2;
    txt(ctx, str, x0, cy, size, '#ff7a1a', '#ffffff', 0.28, 'left');
    var mask = seenMask(state, type);
    var dx = x0 + tw + gap + dr;
    for (var i = 0; i < n; i++) {
      drawDot(ctx, dx + pitch * i, cy, dr, variantColor(type, i), ((mask >> i) & 1) === 1, false);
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

  // ───────────── 彩色变体（v14） ─────────────
  var ST = null;            // 最近一次 draw / handleTap 收到的 state
  var CD = { idx: -1, n: 0, x0: 0, y: 0, pitch: 0, r: 0 };   // 介绍页圆点的位置（供点击用）
  function variantsOf(type) {
    var v = type && type.variants;
    return (v && typeof v === 'object' && v.length > 0) ? v : null;
  }
  // 位掩码：第 k 位 = 见过第 k 套；已收集的生物原色（第 0 位）总算见过
  function seenMask(state, type) {
    var m = state && state.variants;
    var b = (m && typeof m === 'object') ? m[type.id] : 0;
    b = (typeof b === 'number' && isFinite(b) && b > 0) ? Math.floor(b) : 0;
    return b | 1;
  }
  function variantColor(type, k) {
    var v = variantsOf(type);
    var c = (k > 0 && v && v[k - 1]) ? v[k - 1].color : null;
    return (typeof c === 'string' && c) ? c : ((type && type.color) || '#ff9a3c');
  }
  function skinOf(type, k) {
    if (!type || !(k > 0)) return type;
    try {
      if (typeof Game.skin === 'function') {
        var o = Game.skin(type, k);
        if (o) return o;
      }
    } catch (e) { /* 忽略 */ }
    return type;
  }
  // 介绍页当前展示第几套颜色（非法或没见过 → 0）
  function curVariant(state, type) {
    var v = variantsOf(type);
    var k = Math.floor(num(state && state.albumVariant, 0));
    if (!v || k < 1 || k > v.length) return 0;
    return ((seenMask(state, type) >> k) & 1) ? k : 0;
  }
  function setVariant(k) {
    var st = ST;
    if (!st) return;
    var A = Game.actions;
    if (A && typeof A.setAlbumVariant === 'function') {
      try { A.setAlbumVariant(k); return; } catch (e) { /* 落到直接写 */ }
    }
    try { st.albumVariant = k; } catch (e2) { /* 忽略 */ }
  }
  function resetVariant() {
    if (ST && ST.albumVariant) setVariant(0);
  }
  function drawDot(ctx, x, y, r, color, seen, selected) {
    if (selected) {
      ctx.fillStyle = '#ff9a3c';
      ctx.beginPath(); ctx.arc(x, y, r * 1.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, r * 1.24, 0, TAU); ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (seen) {
      ctx.fillStyle = color;
      ctx.fill();
      // 细的深色描边：接近白色的配色在浅色卡片上也能分辨
      ctx.lineWidth = Math.max(1.2, r * 0.2);
      ctx.strokeStyle = 'rgba(16,48,96,0.6)';
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, r * 0.26);
      ctx.strokeStyle = '#a7b4c2';
      ctx.stroke();
    }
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
    resetVariant();
    cardSwitchT = lastT;
    speakIntro(type);
  }

  function closeCard() {
    if (cardIdx >= 0) { voiceStop(); resetVariant(); }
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
    var vars = variantsOf(type);
    var dotH = vars ? Math.max(44 * s, 34) : 0;      // 圆点一行的高度（也是每个圆点的点击区边长）
    var dotsY = 0;
    if (L.land) {
      var areaL = L.H - L.R1 * 2 - L.g;
      fishY = L.fishY - dotH / 2;
      fishR = dotH > 0 ? Math.max(16, Math.min(L.fishR, (areaL - dotH) / 2.5)) : L.fishR;
      dotsY = L.y + L.p + areaL - dotH / 2;
      var block = L.nameH + L.g + introH;
      var top = L.regionTop + Math.max(0, (L.regionH - block) / 2);
      nameY = top + L.nameH / 2;
      textTop = top + L.nameH + L.g;
    } else {
      var areaH = L.H - L.R1 * 2 - L.nameH - introH - L.g * 3 - dotH;
      fishY = L.y + L.p + areaH / 2;
      fishR = Math.max(16, Math.min(areaH / 2.5, L.w * 0.23));
      dotsY = L.y + L.p + areaH + dotH / 2;
      nameY = L.y + L.p + areaH + dotH + L.g + L.nameH / 2;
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
    var curV = curVariant(ST, type);
    artFish(ctx, skinOf(type, curV), 0, 0, fr2, 1, t, speaking ? OPT_HAPPY : OPT_NORMAL);
    R(ctx);
    // 颜色圆点：原色 + 每套变体；见过的可点，当前展示的带橙色圈
    CD.idx = -1;
    if (vars) {
      var dn = vars.length + 1;
      var dPitch = Math.min(dotH, (L.colW - L.p * 2) / dn);
      var dR = Math.min(Math.max(13 * s, 10), dPitch * 0.3);
      var dX0 = L.fishX - dPitch * (dn - 1) / 2;
      var mask = seenMask(ST, type);
      for (i = 0; i < dn; i++) {
        drawDot(ctx, dX0 + dPitch * i, dotsY, dR * (i === curV ? 1.08 : 1), variantColor(type, i), ((mask >> i) & 1) === 1, i === curV);
      }
      CD.idx = cardIdx; CD.n = dn; CD.x0 = dX0; CD.y = dotsY; CD.pitch = dPitch; CD.r = Math.max(dPitch, dotH) / 2;
    }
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
    // 颜色圆点：点亮着的切换展示颜色；没见过的只是不响应
    if (CD.idx === cardIdx && CD.n > 0 && Math.abs(y - CD.y) <= CD.r) {
      var di = Math.round((x - CD.x0) / CD.pitch);
      if (di >= 0 && di < CD.n && Math.abs(x - (CD.x0 + di * CD.pitch)) <= CD.pitch / 2) {
        var dt = types[cardIdx];
        if (dt && ((seenMask(state, dt) >> di) & 1) && curVariant(state, dt) !== di) {
          play('tap');
          setVariant(di);
          cardSwitchT = lastT;
        }
        return true;
      }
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

  // ───────────── v10：作用对象角标 / 贝壳与泡泡等级 ─────────────
  function artTarget(ctx, target, x, y, r) {
    var A = Game.Art;
    if (A && typeof A.drawTargetBadge === 'function') {
      var d = saveDepth;
      try { A.drawTargetBadge(ctx, target, x, y, r); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    ctx.translate(x, y);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (target === 'shell') {
      // 小贝壳：扇形 + 几道棱
      ctx.strokeStyle = '#e0649a';
      ctx.stroke();
      ctx.fillStyle = '#ff9ec4';
      ctx.beginPath();
      ctx.moveTo(0, r * 0.5);
      ctx.arc(0, r * 0.5, r * 0.95, PI * 1.17, PI * 1.83);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, r * 0.5); ctx.lineTo(0, -r * 0.42);
      ctx.moveTo(0, r * 0.5); ctx.lineTo(-r * 0.45, -r * 0.22);
      ctx.moveTo(0, r * 0.5); ctx.lineTo(r * 0.45, -r * 0.22);
      ctx.stroke();
    } else if (target === 'bubble') {
      // 小泡泡：圆圈 + 高光
      ctx.strokeStyle = '#3fa9f5';
      ctx.stroke();
      ctx.fillStyle = 'rgba(94,200,255,0.45)';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.56, 0, TAU); ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.22, r * 0.14, 0, TAU); ctx.fill();
    } else {
      // 整片海：两道小波浪
      ctx.strokeStyle = '#2f8fd6';
      ctx.stroke();
      for (var i = 0; i < 2; i++) {
        var yy = -r * 0.22 + i * r * 0.44;
        ctx.beginPath();
        ctx.moveTo(-r * 0.6, yy);
        ctx.quadraticCurveTo(-r * 0.3, yy - r * 0.34, 0, yy);
        ctx.quadraticCurveTo(r * 0.3, yy + r * 0.34, r * 0.6, yy);
        ctx.stroke();
      }
    }
    R(ctx);
  }

  function gearLv(state, key) {
    var g = state ? state.gear : null;
    return clamp(Math.floor(num(g ? g[key] : 1, 1)), 1, 5);
  }

  // 等级指示：发射器右侧、右下角安全区内，与左侧道具栏对称。两行：小贝壳 + 5 个点、小泡泡 + 5 个点。
  // 只是显示，不吃点击（点它照常发射泡泡）。
  var GI = { x: 0, y: 0, w: 0, h: 0, ir: 0, dr: 0, pitch: 0, rowH: 0, pad: 0 };
  function gearLayout(view) {
    var w = view.w, h = view.h, s = view.s;
    var m = Math.max(12 * s, 8);
    GI.ir = Math.max(15 * s, 10);
    GI.dr = Math.max(5.5 * s, 3.6);
    GI.pitch = GI.dr * 2.7;
    GI.pad = Math.max(8 * s, 5);
    GI.rowH = GI.ir * 2 + Math.max(4 * s, 3);
    GI.w = GI.pad * 2 + GI.ir * 2 + GI.dr * 1.6 + GI.pitch * 4 + GI.dr * 2;
    GI.h = GI.pad * 1.4 + GI.rowH * 2;
    GI.x = w - m - GI.w;
    GI.y = h - m - GI.h;
    return GI;
  }
  function drawGearInfo(ctx, state, view, t) {
    var L = gearLayout(view);
    S(ctx);
    ctx.fillStyle = 'rgba(10,50,110,0.42)';
    rr(ctx, L.x, L.y, L.w, L.h, Math.min(L.h * 0.3, L.rowH * 0.6));
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, L.dr * 0.3);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.stroke();
    for (var row = 0; row < 2; row++) {
      var lv = gearLv(state, row === 0 ? 'shell' : 'bubble');
      var cy = L.y + L.pad * 0.7 + L.rowH * (row + 0.5);
      artTarget(ctx, row === 0 ? 'shell' : 'bubble', L.x + L.pad + L.ir, cy, L.ir);
      var dx0 = L.x + L.pad + L.ir * 2 + L.dr * 1.6 + L.dr;
      for (var i = 0; i < 5; i++) {
        var on = i < lv;
        ctx.fillStyle = on ? '#ffd84d' : 'rgba(255,255,255,0.28)';
        ctx.beginPath(); ctx.arc(dx0 + i * L.pitch, cy, on ? L.dr : L.dr * 0.8, 0, TAU); ctx.fill();
        if (on) {
          ctx.lineWidth = Math.max(1, L.dr * 0.28);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        }
      }
    }
    R(ctx);
  }

  // 给 main 用：某个道具当前在道具栏里的按钮中心（画布坐标）；不在栏里返回 null
  function itemSlotCenter(itemId, view) {
    try {
      var state = Game.state;
      if (!state) return null;
      var v = getView(view);
      if (!v) return null;
      itemLayout(v);
      var di = dropItem(state);
      var k = slotIndex(state, itemId, di ? di.id : null);
      if (k < 0) return null;
      return { x: slotX(k) + v.ox, y: slotY(k) + v.oy };
    } catch (e) {
      return null;
    }
  }

  // ───────────── v10：升级庆祝（贝壳 / 泡泡） ─────────────
  function artLauncher(ctx, x, y, t, recoil, tier) {
    var A = Game.Art;
    if (A && typeof A.drawLauncher === 'function') {
      var d = saveDepth;
      try {
        LOPT.tier = tier;
        A.drawLauncher(ctx, x, y, -PI / 2, t, recoil, LOPT);
        return;
      } catch (e) { saveDepth = d; }
    }
    return false;
  }
  var LOPT = { tier: 1 };
  var BOPT = { style: 'plain', level: 1 };

  function drawUpgrade(ctx, c, state, view, t, time, dur) {
    var w = view.w, h = view.h, s = view.s;
    var out = clamp((dur - time) / 0.4, 0, 1);
    if (out <= 0) return;
    var fadeIn = clamp(time / 0.25, 0, 1);
    var isShell = c.what !== 'bubble';
    var level = clamp(Math.floor(num(c.level, gearLv(state, isShell ? 'shell' : 'bubble'))), 1, 5);
    var shell = c.shell || null;
    if (!shell) { try { if (typeof Game.shell === 'function') shell = Game.shell(); } catch (e) { shell = null; } }
    var tier = isShell ? level : gearLv(state, 'shell');
    var m = Math.max(12 * s, 8);
    var cx = w / 2;
    var i;

    // 布局：大字 / 贝壳吐泡泡的小场景 / 贝壳名 / 5 颗等级星，整体居中
    var T = Math.min(Math.max(72 * s, 32), h * 0.13);
    var g = T * 0.22;
    var sname = '';
    if (isShell && shell) {
      try { var n18 = Game.i18n; sname = (n18 && typeof n18.shellName === 'function') ? String(n18.shellName(shell) || '') : String(shell.name || ''); }
      catch (e2) { sname = String(shell.name || ''); }
    }
    var nmS = sname ? T * 0.56 : 0;
    var starR = T * 0.3;
    var fixedH = T * 1.3 + g + g + (sname ? nmS * 1.3 + g * 0.5 : 0) + starR * 2.2;
    var Hs = clamp(h - m * 2 - fixedH, 90, Math.max(300 * s, 150));
    var total = fixedH + Hs;
    var top = Math.max(m, (h - total) / 2);
    var titleY = top + T * 0.65;
    var sceneTop = top + T * 1.3 + g, sceneBot = sceneTop + Hs;
    var nameY = sceneBot + g + nmS * 0.65;
    var starY = sceneBot + g + (sname ? nmS * 1.3 + g * 0.5 : 0) + starR * 1.1;

    S(ctx);
    // 1) 轻轻压暗 + 柔和的旋转光芒
    ctx.globalAlpha = out * fadeIn * 0.36;
    ctx.fillStyle = '#1a1466';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);
    var scY = (sceneTop + sceneBot) / 2;
    S(ctx);
    ctx.translate(cx, scY);
    ctx.rotate(time * 0.3);
    ctx.globalAlpha = out * fadeIn * 0.2;
    ctx.fillStyle = isShell ? '#ffd1e6' : '#bfe9ff';
    var reach = Hs * 1.25;
    for (i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(reach, -reach * 0.1);
      ctx.lineTo(reach, reach * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(TAU / 12);
    }
    R(ctx);
    ctx.globalAlpha = out * 0.55;
    ctx.fillStyle = '#fff8dc';
    ctx.beginPath(); ctx.arc(cx, scY, Hs * 0.5 * easeOutBack(time / 0.45), 0, TAU); ctx.fill();

    // 2) 贝壳（升级后的样子）朝上吐出新样式的泡泡
    ctx.globalAlpha = out;
    var e = easeOutBack(time / 0.45);
    var baseR = 54 * s;                                   // Art.drawLauncher 的外壳半径
    var k = clamp(Hs * 0.2 / baseR, 0.8, 2.4);
    var ly = sceneBot - baseR * k * 1.15;
    var cyc = frac(Math.max(0, time - 0.35) / 1.25);
    var recoil = time > 0.35 ? clamp(1 - cyc * 4, 0, 1) : 0;
    if (e > 0.02) {
      S(ctx);
      ctx.translate(cx, ly);
      ctx.scale(k * e, k * e);
      if (artLauncher(ctx, 0, 0, t, recoil, tier) === false) {
        // 兜底：一个简单的扇形贝壳
        ctx.fillStyle = '#ff9ec4';
        ctx.beginPath();
        ctx.moveTo(0, baseR * 0.6);
        ctx.arc(0, baseR * 0.6, baseR * 1.3, PI * 1.15, PI * 1.85);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, baseR * 0.08);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      R(ctx);
    }
    if (time > 0.35) {
      BOPT.style = (shell && shell.style) ? shell.style : 'plain';
      BOPT.level = isShell ? gearLv(state, 'bubble') : level;
      var rb = Math.min(Hs * 0.2, w * 0.16);
      var y0 = ly - baseR * k * 1.1, y1 = sceneTop + rb;
      var rise = 1 - (1 - cyc) * (1 - cyc);
      ctx.globalAlpha = out * clamp((1 - cyc) / 0.25, 0, 1);
      artBubble(ctx, cx + Math.sin(time * 3) * rb * 0.12, y0 + (y1 - y0) * rise, rb * (0.35 + 0.65 * clamp(cyc * 2.5, 0, 1)), t, BOPT);
      ctx.globalAlpha = out;
    }
    // 几颗环绕的小闪光
    for (i = 0; i < 6; i++) {
      var a = time * 0.9 + i * TAU / 6;
      artSparkle(ctx, cx + Math.cos(a) * Math.min(Hs * 0.62, w * 0.42), scY + Math.sin(a) * Hs * 0.42,
        Math.max(6, T * (0.16 + 0.05 * Math.sin(time * 5 + i))) * e, '#ffffff', out);
    }

    // 3) 大字
    var title = tr(isShell ? 'shellUp' : 'bubbleUp');
    var te = easeOutBack((time - 0.1) / 0.4);
    if (te > 0.02) {
      var ts = fitSize(ctx, title, T, w * 0.9);
      S(ctx);
      ctx.translate(cx, titleY - Math.abs(Math.sin(time * 4)) * ts * 0.06);
      ctx.scale(te, te);
      ctx.font = 'bold ' + ts + 'px ' + FF;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = ts * 0.3;
      ctx.strokeStyle = isShell ? '#b3246b' : '#0b5fa8';
      ctx.strokeText(title, 0, 0);
      ctx.lineWidth = ts * 0.13;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(title, 0, 0);
      ctx.fillStyle = isShell ? '#ff8fc0' : '#6fd0ff';
      ctx.fillText(title, 0, 0);
      R(ctx);
    }

    // 4) 贝壳名 + 5 颗等级星（亮起 level 颗，最新的一颗最后弹出）
    if (sname && time > 0.45) {
      ctx.globalAlpha = out * clamp((time - 0.45) / 0.2, 0, 1);
      txt(ctx, sname, cx, nameY, fitSize(ctx, sname, nmS, w * 0.86), '#ffffff', '#0b4f8a', 0.28);
      ctx.globalAlpha = out;
    }
    var pitch = Math.min(starR * 2.5, (w - m * 2) / 5);
    for (i = 0; i < 5; i++) {
      var lit = i < level;
      var se = easeOutBack((time - 0.5 - i * 0.1 - (i === level - 1 ? 0.25 : 0)) / 0.35);
      if (se <= 0.02) continue;
      var sr2 = starR * se * (i === level - 1 ? 1 + 0.1 * Math.sin(time * 6) : 1);
      artStar(ctx, cx + (i - 2) * pitch, starY, lit ? sr2 : sr2 * 0.8, 0, out * (lit ? 1 : 0.28));
    }
    R(ctx);
  }

  // ───────────── v9：过关庆祝（解锁展示） ─────────────
  var GL_LVL = newGL();
  var NF_LV = [];
  var UL = { T: 0, bh: 0, ls: 0, n: 0, rows: 0, cols: 0, cw: 0, ch: 0, top: 0 };
  var MAX_UNLOCK = 8;

  function fishByRef(f) {
    if (f && typeof f === 'object') return f;
    var types = fishTypes();
    for (var i = 0; i < types.length; i++) if (types[i].id === f) return types[i];
    return null;
  }
  function itemByRef(it) {
    if (it && typeof it === 'object') return it.id ? it : null;
    var defs = itemDefs();
    for (var i = 0; i < defs.length; i++) if (defs[i].id === it) return defs[i];
    return null;
  }

  function levelUpLayout(view, n) {
    var w = view.w, h = view.h, s = view.s;
    var m = Math.max(12 * s, 8);
    var T = Math.min(Math.max(96 * s, 38), h * 0.16);
    var bh = T * 0.82, ls = n > 0 ? T * 0.44 : 0;
    var g = T * 0.22;
    var head = T * 1.3 + g + bh + (n > 0 ? g * 1.2 + ls * 1.3 + g * 0.6 : 0);
    var rows = 0, cols = 0, cw = 0, ch = 0;
    if (n > 0) {
      var W = w - m * 2, Hrem = Math.max(40, h - m * 2 - head);
      var maxCell = Math.max(170 * s, 84);
      // 1~3 行里选格子最大的排法（一样大时行数少的优先）
      for (var r = 1; r <= 3; r++) {
        var c = Math.ceil(n / r);
        var cellW = Math.min(W / c, maxCell, Hrem / r / 1.24);
        if (cellW > cw + 0.5) { cw = cellW; rows = r; cols = c; }
      }
      ch = cw * 1.24;
    }
    var total = head + rows * ch;
    UL.T = T; UL.bh = bh; UL.ls = ls; UL.n = n; UL.rows = rows; UL.cols = cols; UL.cw = cw; UL.ch = ch;
    UL.g = g;
    UL.top = Math.max(m, (h - total) / 2);
    return UL;
  }

  function drawLevelUp(ctx, c, view, t, time, dur) {
    var w = view.w, h = view.h, s = view.s;
    var out = clamp((dur - time) / 0.5, 0, 1);
    if (out <= 0) return;
    var fadeIn = clamp(time / 0.3, 0, 1);
    var fishArr = (c.fish && c.fish.length) ? c.fish : EMPTY;
    var itemArr = (c.items && c.items.length) ? c.items : EMPTY;
    var nF = Math.min(fishArr.length, MAX_UNLOCK);
    var nI = Math.min(itemArr.length, MAX_UNLOCK - nF);
    var n = nF + nI;
    var L = levelUpLayout(view, n);
    var cx = w / 2, T = L.T;
    var i, a;

    S(ctx);
    // 1) 压暗背景
    ctx.globalAlpha = out * fadeIn * 0.5;
    ctx.fillStyle = '#1a1466';
    ctx.fillRect(view.fx, view.fy, view.fw, view.fh);

    // 2) 缓慢旋转的金色光芒 + 光晕（以标题和徽章为中心）
    var rcY = L.top + T * 1.3;
    var reach = Math.sqrt(view.fw * view.fw + view.fh * view.fh);
    S(ctx);
    ctx.translate(cx, rcY);
    ctx.rotate(time * 0.22);
    ctx.globalAlpha = out * fadeIn * 0.2;
    for (i = 0; i < 16; i++) {
      ctx.fillStyle = (i % 2 === 0) ? '#ffe066' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      a = TAU / 16 * 0.5;
      ctx.lineTo(reach, 0);
      ctx.lineTo(Math.cos(a) * reach, Math.sin(a) * reach);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(TAU / 16);
    }
    R(ctx);
    var glowR = T * 3.4 * easeOutBack(time / 0.6);
    if (glowR > 1) {
      ctx.globalAlpha = out;
      var gg = ctx.createRadialGradient(cx, rcY, 0, cx, rcY, glowR);
      if (gg && gg.addColorStop) {
        gg.addColorStop(0, 'rgba(255,250,210,0.85)');
        gg.addColorStop(0.5, 'rgba(255,225,120,0.4)');
        gg.addColorStop(1, 'rgba(255,225,120,0)');
        ctx.fillStyle = gg;
      } else {
        ctx.fillStyle = 'rgba(255,240,160,0.35)';
      }
      ctx.beginPath(); ctx.arc(cx, rcY, glowR, 0, TAU); ctx.fill();
    }

    // 3) 彩带 + 星星雨 + 上升的泡泡（铺满整个画布）
    ctx.globalAlpha = out * fadeIn;
    for (i = 0; i < 8; i++) {
      var ub = frac(rnd(i + 470) + time * (0.15 + 0.1 * rnd(i + 480)));
      artBubble(ctx, view.fx + view.fw * rnd(i + 490) + Math.sin(time * 1.5 + i) * 14 * s, view.fy + view.fh * (1.1 - ub * 1.2), (14 + 24 * rnd(i + 500)) * s, t + i);
    }
    for (i = 0; i < 60; i++) {
      var ha = rnd(i + 600), hb = rnd(i + 700);
      var px = view.fx + ha * view.fw + Math.sin(time * 2 + i) * 26 * s;
      var py = view.fy + (frac(hb * 1.7 + time * (0.26 + 0.3 * hb)) * 1.2 - 0.1) * view.fh;
      if (i % 3 === 0) {
        artStar(ctx, px, py, (13 + 15 * hb) * s, time * 2 + i, out * fadeIn);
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

    // 4) 大字：逐字弹跳
    ctx.globalAlpha = out;
    var bigT = tr('levelUp');
    var G = glyphs(ctx, GL_LVL, bigT, T, w * 0.9, 0.03);
    var fs = G.fs, nCh = bigT.length;
    var x0 = cx - G.total / 2, titleY = L.top + T * 0.65;
    var stepD = Math.min(0.07, 0.42 / Math.max(1, nCh)), ci = 0;
    ctx.font = 'bold ' + fs + 'px ' + FF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (i = 0; i < nCh; i++) {
      var chh = bigT.charAt(i);
      if (chh === ' ') continue;
      ci++;
      var ce = easeOutBack((time - 0.1 - i * stepD) / 0.4);
      if (ce <= 0.02) continue;
      S(ctx);
      ctx.translate(x0 + G.xs[i], titleY - Math.abs(Math.sin(time * 4 - i * 0.55)) * fs * 0.1);
      ctx.scale(ce, ce);
      ctx.rotate(Math.sin(time * 4 - i * 0.55) * 0.06);
      ctx.lineWidth = fs * 0.3;
      ctx.strokeStyle = '#b3421f';
      ctx.strokeText(chh, 0, 0);
      ctx.lineWidth = fs * 0.13;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(chh, 0, 0);
      ctx.fillStyle = RAINBOW[ci % RAINBOW.length];
      ctx.fillText(chh, 0, 0);
      R(ctx);
    }

    // 5) 第 N 关徽章
    var yy = L.top + T * 1.3 + L.g;
    var lvT = levelText(Math.max(1, Math.floor(num(c.level, 1))));
    var be = easeOutBack((time - 0.35) / 0.4);
    if (be > 0.02) {
      var bw = Math.min(w * 0.86, badgeW(lvT, L.bh));
      drawLevelBadge(ctx, cx - bw / 2, yy, bw, L.bh, lvT, be * (1 + 0.03 * Math.sin(time * 4)));
    }
    yy += L.bh;

    // 6) 新解锁：一排（或几排）生物和道具，统一格子大小
    if (n > 0) {
      yy += L.g * 1.2;
      var ue = clamp((time - 0.5) / 0.25, 0, 1);
      if (ue > 0) {
        ctx.globalAlpha = out * ue;
        var ulT = tr('unlocked');
        txt(ctx, ulT, cx, yy + L.ls * 0.65, fitSize(ctx, ulT, L.ls, w * 0.86), '#fff3b0', '#7a4a00', 0.24);
        ctx.globalAlpha = out;
      }
      yy += L.ls * 1.3 + L.g * 0.6;
      var cw = L.cw, chH = L.ch;
      var nameS = Math.max(11, cw * 0.17);
      for (i = 0; i < n; i++) {
        var row = Math.floor(i / L.cols), col = i % L.cols;
        var inRow = (row === L.rows - 1) ? n - row * L.cols : L.cols;      // 最后一行不满时也居中
        var ccx = cx + (col - (inRow - 1) / 2) * cw;
        var top = yy + row * chH;
        var pe = easeOutBack((time - 0.6 - i * 0.12) / 0.4);
        if (pe <= 0.02) continue;
        var isFish = i < nF;
        var obj = isFish ? fishByRef(fishArr[i]) : itemByRef(itemArr[i - nF]);
        if (!obj) continue;
        var icY = top + chH * 0.36, icR = cw * 0.25 * pe;
        // 圆形底板，让图案从光芒里跳出来
        ctx.fillStyle = isFish ? 'rgba(255,255,255,0.9)' : '#fff3c4';
        ctx.beginPath(); ctx.arc(ccx, icY, cw * 0.41 * pe, 0, TAU); ctx.fill();
        ctx.lineWidth = Math.max(2, cw * 0.035);
        ctx.strokeStyle = isFish ? (obj.big ? '#f5a700' : '#7fd0ff') : '#ffc21f';
        ctx.stroke();
        if (isFish) {
          artFish(ctx, obj, ccx, icY + Math.sin(time * 3 + i) * cw * 0.012, (obj.big ? icR * 0.88 : icR), 1, t + i * 0.6, OPT_HAPPY);
          if (obj.big) drawCrown(ctx, ccx - cw * 0.3, icY - cw * 0.3, Math.max(cw * 0.09, 8), true);
        } else {
          artItem(ctx, obj, ccx, icY, icR * 1.25, t);
        }
        if (pe > 0.6) {
          var nf = NF_LV[i] || (NF_LV[i] = newNF());
          fitName(ctx, nf, isFish ? nameOf(obj) : itemNameOf(obj), nameS, cw - nameS * 0.7, Math.max(10, nameS * 0.8));
          if (nf.l2) {
            txt(ctx, nf.l1, ccx, top + chH * 0.8, nf.fs, '#ffffff', '#0b4f8a', 0.3);
            txt(ctx, nf.l2, ccx, top + chH * 0.8 + nf.fs * 1.08, nf.fs, '#ffffff', '#0b4f8a', 0.3);
          } else {
            txt(ctx, nf.l1, ccx, top + chH * 0.84, nf.fs, '#ffffff', '#0b4f8a', 0.3);
          }
        }
      }
    }
    R(ctx);
  }

  // ───────────── 庆祝层 ─────────────
  // newColor：一张小卡片"新颜色！"+ 该颜色的生物。比 newFriend 轻：没有光晕和光芒，只有几颗闪光
  function drawNewColor(ctx, c, state, view, t, time, dur) {
    var type = fishByRef(c.type);
    if (!type) return;
    var w = view.w, h = view.h, s = view.s;
    var alpha = clamp((dur - time) / 0.3, 0, 1) * clamp(time / 0.1, 0, 1);
    if (alpha <= 0) return;
    var enter = easeOutBack(time / 0.32);
    var m = Math.max(12 * s, 8);
    var label = tr('newColor');
    var r = Math.max(Math.min(w, h) * 0.085, 24);
    var f0 = Math.min(Math.max(44 * s, 20), h * 0.09);
    var pad = Math.max(16 * s, 10);
    var fs = label ? fitSize(ctx, label, f0, w - m * 2 - pad * 2, 10) : 0;
    var tw = label ? mw(ctx, label, fs) * 1.06 : 0;
    var W = Math.min(w - m * 2, Math.max(tw + pad * 2, r * 4.4));
    var titleH = label ? fs * 1.25 : 0;
    var H = pad + titleH + r * 2.3 + pad * 0.7;
    var E = eventLayout(state, view);
    var cy = clamp(h * 0.36, E.y + H / 2, Math.max(E.y + H / 2, h - m - H / 2));
    if (cy + H / 2 > h - m) cy = Math.max(m + H / 2, h - m - H / 2);
    var cx = w / 2;
    var skin = skinOf(type, Math.floor(num(c.variant, 0)));
    S(ctx);
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(enter, enter);
    ctx.fillStyle = 'rgba(0,30,70,0.2)';
    rr(ctx, -W / 2, -H / 2 + H * 0.04, W, H, Math.max(26 * s, 14));
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    rr(ctx, -W / 2, -H / 2, W, H, Math.max(26 * s, 14));
    ctx.fill();
    ctx.lineWidth = Math.max(3, 6 * s);
    ctx.strokeStyle = (skin && skin.color) || '#ffb347';
    ctx.stroke();
    ctx.lineWidth = Math.max(1.5, 2.5 * s);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    if (label) txt(ctx, label, 0, -H / 2 + pad + titleH / 2, fs, '#ff7a1a', '#ffffff', 0.26);
    var fy = -H / 2 + pad + titleH + r * 1.15;
    ctx.fillStyle = '#d6f0ff';
    ctx.beginPath();
    ctx.ellipse(0, fy, Math.min(r * 1.9, W / 2 - pad * 0.5), r * 1.1, 0, 0, TAU);
    ctx.fill();
    artFish(ctx, skin, 0, fy + Math.sin(time * 5) * r * 0.04, r * 0.92, 1, t, OPT_HAPPY);
    for (var i = 0; i < 3; i++) {
      var a = time * 1.2 + i * TAU / 3;
      artSparkle(ctx, Math.cos(a) * r * 1.55, fy + Math.sin(a) * r * 0.9, r * (0.16 + 0.05 * Math.sin(time * 6 + i)), '#ffffff', alpha);
    }
    R(ctx);
  }

  function drawCelebration(ctx, state, view, t) {
    var c = state.celebration;
    if (!c) return;
    var w = view.w, h = view.h, s = view.s;
    var time = Math.max(0, num(c.time, 0));
    var dur = Math.max(0.1, num(c.duration, 2));
    if (c.kind === 'bigCatch') { drawBigCatch(ctx, c, view, t, time, dur); return; }
    if (c.kind === 'levelUp') { drawLevelUp(ctx, c, view, t, time, dur); return; }
    if (c.kind === 'upgrade') { drawUpgrade(ctx, c, state, view, t, time, dur); return; }
    if (c.kind === 'newColor') { drawNewColor(ctx, c, state, view, t, time, dur); return; }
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
  // ───────────── 事件提示条 + 鱼群计数（v12） ─────────────
  // 位置：HUD 下方水平居中。只画不拦截点击；庆祝层 / 设置面板画在它上面。
  var EVENT_SHOW = 2.5;       // 提示条显示的秒数（state.event.time 的前 2.5 秒）
  var EV = { y: 0, H: 0, maxW: 0 };
  var evRef = null;           // 当前事件对象（换了就重置下面几个量）
  var evT0 = 0;               // 事件开始的 t（event.time 缺失时用它估算）
  var evCaught = -1;          // 上一帧的 caught
  var evBumpT = -100;         // 数字弹跳开始时刻
  var evClearT = -100;        // 抓完闪金开始时刻
  var evCntC = -1, evCntN = -1, evCntStr = '';   // 计数文字缓存

  function eventFill(kind) {
    switch (kind) {
      case 'school': return '#2f8fe0';
      case 'hunt': return '#f08a24';
      case 'rare': return '#7b4fd0';
      case 'party': return '#ff6fa5';
      case 'big': return '#1f4f9c';
    }
    return '';
  }
  function eventLayout(state, view) {
    var w = view.w, h = view.h, s = view.s;
    var L = hudLayout(state, view);
    var bd = L.br * 2;
    // HUD 的最低处：按钮行、进度条（含末端星星）、关卡徽章
    var bot = Math.max(L.m + bd, L.barY + L.barH * 1.6, L.lby + L.lbh);
    EV.H = Math.min(Math.max(64 * s, 40), Math.max(h * 0.1375, 32));
    EV.y = bot + Math.max(8 * s, 5);
    EV.maxW = w - L.m * 2;
    return EV;
  }
  function miniFish(ctx, x, y, r, dir, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.62, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - dir * r * 0.7, y);
    ctx.lineTo(x - dir * r * 1.45, y - r * 0.55);
    ctx.lineTo(x - dir * r * 1.45, y + r * 0.55);
    ctx.closePath();
    ctx.fill();
  }
  function artEventIcon(ctx, kind, x, y, r, t) {
    var A = Game.Art;
    if (A && typeof A.drawEventIcon === 'function') {
      var d = saveDepth;
      try { A.drawEventIcon(ctx, kind, x, y, r, t); return; } catch (e) { saveDepth = d; }
    }
    S(ctx);
    if (kind === 'school') {
      miniFish(ctx, x + r * 0.42, y, r * 0.36, 1, '#ffffff');
      miniFish(ctx, x - r * 0.3, y - r * 0.5, r * 0.3, 1, '#ffffff');
      miniFish(ctx, x - r * 0.3, y + r * 0.5, r * 0.3, 1, '#ffffff');
    } else if (kind === 'hunt') {
      miniFish(ctx, x - r * 0.25, y, r * 0.52, 1, '#ffffff');
      miniFish(ctx, x + r * 0.7, y, r * 0.2, 1, '#fff3b0');
    } else if (kind === 'rare') {
      miniFish(ctx, x + r * 0.1, y + r * 0.1, r * 0.55, 1, '#ffffff');
      R(ctx);
      artStar(ctx, x + r * 0.5, y - r * 0.55, r * 0.34, 0, 1);
      return;
    } else if (kind === 'party') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x - r * 0.4, y + r * 0.25, r * 0.36, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(x + r * 0.35, y - r * 0.3, r * 0.44, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(x + r * 0.4, y + r * 0.55, r * 0.2, 0, TAU); ctx.fill();
    } else {
      miniFish(ctx, x - r * 0.15, y, r * 0.6, 1, '#ffffff');
      ctx.fillStyle = '#ffd84d';
      ctx.fillRect(x + r * 0.68, y - r * 0.7, r * 0.2, r * 0.85);
      ctx.beginPath(); ctx.arc(x + r * 0.78, y + r * 0.5, r * 0.13, 0, TAU); ctx.fill();
    }
    R(ctx);
  }
  function drawEvent(ctx, state, view, t) {
    var ev = state.event;
    if (!ev || typeof ev !== 'object') { evRef = null; return; }
    if (ev !== evRef) {
      evRef = ev; evT0 = t; evCaught = -1; evBumpT = -100; evClearT = -100;
    }
    var kind = ev.kind;
    var time = num(ev.time, t - evT0);
    if (time < 0) time = 0;
    var L = eventLayout(state, view);
    var H = L.H, cx = view.w / 2;

    if (time < EVENT_SHOW) {
      var fill = eventFill(kind);
      var label = fill ? tr('event.' + kind) : '';
      if (!label) return;
      // 滑入 0.35 秒、滑出 0.35 秒：从上方滑一个胶囊的高度并淡入
      var p = time < 0.35 ? easeOutBack(time / 0.35) : (time > EVENT_SHOW - 0.35 ? (EVENT_SHOW - time) / 0.35 : 1);
      var a = clamp(time < 0.35 ? time / 0.2 : p, 0, 1);
      var ir = H * 0.36;
      var padL = H * 0.14, gp = H * 0.18, padR = H * 0.42;
      var fs = fitSize(ctx, label, H * 0.46, L.maxW - padL - ir * 2 - gp - padR, 9);
      var tw = mw(ctx, label, fs);
      var W = padL + ir * 2 + gp + tw + padR;
      var x = cx - W / 2, y = L.y - (1 - p) * H * 1.1;
      S(ctx);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(0,30,70,0.22)';
      rr(ctx, x, y + H * 0.08, W, H, H / 2);
      ctx.fill();
      ctx.fillStyle = fill;
      rr(ctx, x, y, W, H, H / 2);
      ctx.fill();
      ctx.lineWidth = Math.max(2, H * 0.07);
      ctx.strokeStyle = kind === 'rare' ? '#ffd84d' : '#ffffff';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(x + padL + ir, y + H / 2, ir, 0, TAU);
      ctx.fill();
      artEventIcon(ctx, kind, x + padL + ir, y + H / 2, ir * 0.86, t);
      txt(ctx, label, x + padL + ir * 2 + gp, y + H / 2 + H * 0.02, fs, '#ffffff', 'rgba(0,30,70,0.55)', 0.16, 'left');
      R(ctx);
      if (kind === 'school') evCaught = Math.floor(num(ev.caught, -1));   // 提示条期间抓到的不补弹
      return;
    }

    // 鱼群计数
    if (kind !== 'school') return;
    var type = fishByRef(ev.type);
    var total = Math.floor(num(ev.total, 0));
    if (!type || total <= 0 || typeof ev.caught !== 'number' || !isFinite(ev.caught)) return;
    var caught = clamp(Math.floor(ev.caught), 0, total);
    if (evCaught >= 0 && caught > evCaught) {
      evBumpT = t;
      if (caught >= total) evClearT = t;
    }
    evCaught = caught;
    if (caught !== evCntC || total !== evCntN) {
      evCntC = caught; evCntN = total; evCntStr = caught + ' / ' + total;
    }
    var done = caught >= total;
    var h2 = Math.max(H * 0.8, 32);
    var fr = h2 * 0.3;
    var pl = h2 * 0.3, g2 = h2 * 0.22, pr = h2 * 0.4;
    var f2 = h2 * 0.5;
    var w2 = pl + fr * 2.5 + g2 + mw(ctx, evCntStr, f2) + pr;
    var x2 = cx - w2 / 2, y2 = L.y;
    var kb = (t - evBumpT) / 0.4;
    var bump = (kb >= 0 && kb < 1) ? Math.sin(kb * PI) : 0;
    var kc = (t - evClearT) / 0.7;
    var flash = (kc >= 0 && kc < 1) ? Math.sin(kc * PI) : 0;       // 只亮一下，不频闪
    S(ctx);
    ctx.globalAlpha = clamp((time - EVENT_SHOW) / 0.25, 0, 1);
    if (flash > 0) {
      var sc = 1 + flash * 0.12;
      ctx.translate(cx, y2 + h2 / 2);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -(y2 + h2 / 2));
    }
    ctx.fillStyle = 'rgba(10,50,110,0.5)';
    rr(ctx, x2, y2, w2, h2, h2 / 2);
    ctx.fill();
    if (flash > 0) {
      S(ctx);
      ctx.globalAlpha *= flash * 0.85;
      ctx.fillStyle = '#ffd84d';
      ctx.fill();
      R(ctx);
    }
    ctx.lineWidth = Math.max(1.5, h2 * 0.06);
    ctx.strokeStyle = done ? '#ffd84d' : 'rgba(255,255,255,0.8)';
    ctx.stroke();
    artFish(ctx, type, x2 + pl + fr * 1.35, y2 + h2 / 2, fr, 1, t, null);
    var tx = x2 + pl + fr * 2.5 + g2;
    ctx.translate(tx, y2 + h2 / 2);
    ctx.scale(1 + bump * 0.35, 1 + bump * 0.35);
    txt(ctx, evCntStr, 0, h2 * 0.03, f2, done ? '#fff3b0' : '#ffffff', done ? '#7a4a00' : 'rgba(0,30,70,0.6)', 0.18, 'left');
    R(ctx);
  }

  function draw(ctx, state, view, t) {
    if (!ctx || !state) return;
    var v = getView(view);
    if (!v) return;
    t = num(t, 0);
    lastT = t;

    // 星星增加检测
    ST = state;
    var stars = state.scene === 'play' ? shownStars(state) : num(state.stars, 0);
    if (lastStars >= 0 && stars > lastStars && state.scene === 'play' && lastScene === 'play') bounceT = t;
    lastStars = stars;

    if (state.scene !== 'album' && cardIdx >= 0) closeCard();   // 图鉴被关闭：卡片随之关闭并停掉语音

    // 语言：每帧同步字体栈；切换时若介绍卡片开着，用新语言重新播报
    syncLang();
    var lang = curLang();
    if (lang !== lastLang) {
      if (lastLang !== null && cardIdx >= 0 && state.scene === 'album') speakIntro(fishTypes()[cardIdx]);
      lastLang = lang;
    }
    var so = !!state.settingsOpen;
    if (so && !lastSettings) settingsT = t;
    if (so !== lastSettings) resetArmT = -100;       // 面板每次开关都回到未确认态
    lastSettings = so;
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
      else if (state.scene === 'play') { drawHUD(ctx, state, v, t); drawEvent(ctx, state, v, t); }
      else if (state.scene === 'album') drawAlbum(ctx, state, v, t);

      if (state.celebration) drawCelebration(ctx, state, v, t);
      if (state.itemDrop) drawItemDrop(ctx, state, v, t);
      if (state.restReminder) drawRest(ctx, state, v, t);
      if (state.settingsOpen) drawSettings(ctx, state, v, t);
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
      ST = state;
      if (state.settingsOpen) return tapSettings(x, y, state, v);   // 设置面板在最上层，吃掉所有点击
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
      if (state.settingsOpen || state.restReminder) return true;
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
    handleDrag: handleDrag,
    itemSlotCenter: itemSlotCenter,
    starTarget: starTarget
  };
})();
