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

  function getView(view) {
    var v = view || Game.view;
    if (!v) return null;
    var w = num(v.w, 0), h = num(v.h, 0);
    if (w <= 0 || h <= 0) return null;
    if (!(num(v.s, 0) > 0)) {
      // 不改传入对象；用一个内部兜底
      FALLBACK_VIEW.w = w; FALLBACK_VIEW.h = h; FALLBACK_VIEW.s = Math.min(w, h) / 720;
      return FALLBACK_VIEW;
    }
    return v;
  }
  var FALLBACK_VIEW = { w: 0, h: 0, s: 1 };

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

  function txt(ctx, str, x, y, size, fill, stroke, lwRatio, align) {
    ctx.font = 'bold ' + Math.max(8, Math.round(size)) + 'px ' + FONT;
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
    var C = Game.CONFIG || {};
    var n = Math.max(1, String(C.TITLE || '').length);
    var m = Math.max(12 * s, 8);
    var ts = Math.min(150 * s, (w * 0.9) / (n * 1.05), h * 0.2);
    var sub = ts * 0.42;
    var Rb = Math.max(Math.min(110 * s, h * 0.2), 40);
    var g1 = ts * 0.15, g2 = ts * 0.5;
    var total = ts + g1 + sub + g2 + Rb * 2.2;
    var top = Math.max(m, (h - total) / 2);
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
    var C = Game.CONFIG || {};
    var L = titleLayout(view);
    var i;

    // 淡遮罩
    ctx.fillStyle = 'rgba(8,60,120,0.2)';
    ctx.fillRect(0, 0, w, h);

    // 装饰小鱼（画在标题和按钮后面）
    var types = fishTypes();
    if (types.length) {
      for (i = 0; i < DECO_FISH.length; i++) {
        var type = types[DECO_FISH[i] % types.length];
        var fr = Math.max(14, num(type.size, 40) * s * 0.8);
        var dir = (i % 2 === 0) ? 1 : -1;
        var span = w + fr * 6;
        var p = frac(t * (0.035 + 0.012 * i) + i * 0.37);
        var fx = (dir > 0 ? p : 1 - p) * span - fr * 3;
        var fy = h * DECO_LANES[i] + Math.sin(t * 1.3 + i * 1.7) * 12 * s;
        artFish(ctx, type, fx, fy, fr, dir, t + i, OPT_NORMAL);
      }
    }
    // 几个装饰泡泡
    for (i = 0; i < 4; i++) {
      var bp = frac(t * (0.05 + i * 0.013) + i * 0.29);
      artBubble(ctx, w * (0.12 + 0.25 * i) + Math.sin(t + i * 2) * 10 * s, h * (1.05 - bp * 1.1), (14 + i * 5) * s, t);
    }

    // 标题：逐字彩色，轻轻起伏
    var title = String(C.TITLE || '');
    var n = title.length;
    var ts = L.ts;
    var step = ts * 1.05;
    var x0 = L.cx - step * (n - 1) / 2;
    for (i = 0; i < n; i++) {
      var ch = title.charAt(i);
      var cy = L.titleY + Math.sin(t * 2 + i * 0.8) * ts * 0.05;
      var cx = x0 + i * step;
      ctx.font = 'bold ' + Math.round(ts) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = ts * 0.3;
      ctx.strokeStyle = '#0b4f8a';
      ctx.strokeText(ch, cx, cy);
      ctx.lineWidth = ts * 0.14;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(ch, cx, cy);
      ctx.fillStyle = TITLE_COLORS[i % TITLE_COLORS.length];
      ctx.fillText(ch, cx, cy);
    }

    // 副标题
    if (C.SUBTITLE) {
      txt(ctx, String(C.SUBTITLE), L.cx, L.subY, L.sub, '#ffffff', '#0b4f8a', 0.26);
    }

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
    var pw = fixed + digits * font * 0.6;
    if (pw > avail) {
      font = Math.max(10, (avail - fixed) / (digits * 0.6));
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
    AL.titleSize = Math.min(Math.max(46 * s, 24), (pw - (closeR * 2 + pad * 1.2) * 2) / 5.4);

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
    ctx.fillRect(0, 0, w, h);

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

    txt(ctx, '我的好朋友', L.px + L.pw / 2, L.py + (L.hh - Math.max(8 * s, 5)) / 2, L.titleSize, '#ffffff', '#0b4f8a', 0.22);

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
      var ccx = x + cw / 2;

      ctx.fillStyle = got ? '#fff6d8' : '#cfe4f5';
      rr(ctx, x + cellPad, y + cellPad, cw - cellPad * 2, chh - cellPad * 2, Math.max(18 * s, 10));
      ctx.fill();
      ctx.lineWidth = Math.max(2, 4 * s);
      ctx.strokeStyle = got ? '#ffc94d' : '#a9c8e2';
      ctx.stroke();

      if (got) {
        var bob = Math.sin(t * 2 + i) * chh * 0.015;
        artFish(ctx, type, ccx, y + chh * 0.36 + bob, fr, 1, t + i * 0.7, OPT_NORMAL);
        txt(ctx, String(type.name || ''), ccx, y + chh * 0.69, nameSize, '#7a4a00', '#ffffff', 0.28);
        txt(ctx, '×' + count, ccx, y + chh * 0.86, nameSize * 0.92, '#ff7a1a', '#ffffff', 0.28);
      } else {
        artFish(ctx, type, ccx, y + chh * 0.36, fr, 1, 0, OPT_SIL);
        txt(ctx, '？', ccx, y + chh * 0.77, nameSize * 1.5, '#ffffff', '#6f94b8', 0.26);
      }
    }
    R(ctx);

    // 滚动条 + 向下提示箭头
    if (L.maxScroll > 0) {
      var trackH = L.gh;
      var thumbH = Math.max(24, trackH * (L.gh / L.contentH));
      var ty = L.gy + (trackH - thumbH) * (scrollY / L.maxScroll);
      var bw = Math.max(5 * s, 4);
      S(ctx);
      ctx.fillStyle = 'rgba(11,79,138,0.35)';
      rr(ctx, L.gx + L.gw - bw * 0.2, ty, bw, thumbH, bw / 2);
      ctx.fill();
      if (scrollY < L.maxScroll - 2) {
        var ar = Math.max(16 * s, 10);
        var ay = L.gy + L.gh - ar * 1.2 + Math.sin(t * 4) * ar * 0.25;
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#ff9a3c';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2, ar * 0.25);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(L.px + L.pw / 2 - ar, ay - ar * 0.5);
        ctx.lineTo(L.px + L.pw / 2 + ar, ay - ar * 0.5);
        ctx.lineTo(L.px + L.pw / 2, ay + ar * 0.6);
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
  }

  function tapAlbum(x, y, view) {
    var L = albumLayout(view);
    if (inCircle(x, y, L.closeX, L.closeY, L.closeR * 1.3)) {
      press('close');
      play('page');
      act('closeAlbum');
    }
    return true;
  }

  // ───────────── 庆祝层 ─────────────
  function drawCelebration(ctx, state, view, t) {
    var c = state.celebration;
    if (!c) return;
    var w = view.w, h = view.h, s = view.s;
    var time = Math.max(0, num(c.time, 0));
    var dur = Math.max(0.1, num(c.duration, 2));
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

      var big = Math.min(Math.max(60 * s, 28), w * 0.8 / 4.5);
      S(ctx);
      ctx.translate(cx, cy - r * 1.75);
      ctx.scale(enter, enter);
      ctx.rotate(Math.sin(time * 4) * 0.04);
      txt(ctx, '新朋友！', 0, 0, big, '#ffe066', '#b3421f', 0.24);
      R(ctx);
      if (c.type && c.type.name) {
        S(ctx);
        ctx.translate(cx, cy + r * 1.75);
        ctx.scale(enter, enter);
        txt(ctx, String(c.type.name), 0, 0, big * 0.85, '#ffffff', '#0b4f8a', 0.26);
        R(ctx);
      }
    } else {
      // milestone：彩带 + 星星雨
      var N = 44;
      for (i = 0; i < N; i++) {
        var ha = frac(i * 0.6180339 + 0.13);
        var hb = frac(i * 0.3247 + 0.41);
        var px = ha * w + Math.sin(time * 2 + i) * 24 * s;
        var py = (frac(hb * 1.3 + time * (0.3 + 0.35 * hb)) * 1.2 - 0.1) * h;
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
      var sz = Math.min(Math.max(110 * s, 44), w * 0.85 / 4.5);
      // 大星星
      artStar(ctx, cx, cy - sz * 1.05, sz * 0.6 * enter * (1 + 0.06 * Math.sin(time * 6)), Math.sin(time * 3) * 0.2, alpha);
      S(ctx);
      ctx.translate(cx, cy + sz * 0.25);
      ctx.scale(enter, enter);
      ctx.rotate(Math.sin(time * 5) * 0.05);
      ctx.font = 'bold ' + Math.round(sz) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = sz * 0.3;
      ctx.strokeStyle = '#b3421f';
      ctx.strokeText('太棒了！', 0, 0);
      ctx.lineWidth = sz * 0.13;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText('太棒了！', 0, 0);
      ctx.fillStyle = '#ffd84d';
      ctx.fillText('太棒了！', 0, 0);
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
    ctx.fillRect(0, 0, w, h);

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

    txt(ctx, '休息一下眼睛吧', L.cx, L.textY, L.font, '#ffffff', '#1c2466', 0.24);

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

    if (state.scene !== lastScene) {
      if (state.scene === 'album') scrollY = 0;
      lastScene = state.scene;
    }

    var base = saveDepth;
    ctx.save();
    saveDepth++;
    try {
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
      x = num(x, -1); y = num(y, -1);
      if (state.restReminder) return tapRest(x, y, v);
      if (state.scene === 'title') return tapTitle(x, y, v);
      if (state.scene === 'album') return tapAlbum(x, y, v);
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
