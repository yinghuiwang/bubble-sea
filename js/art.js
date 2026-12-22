/*
 * 泡泡海洋 · 小小渔夫 —— js/art.js  →  Game.Art
 * 纯 Canvas 2D 程序化绘制（无图片、无第三方库）。接口见 js/config.js 顶部的模块契约。
 *
 *   drawBackground(ctx, w, h, t)
 *   drawFish(ctx, type, x, y, r, dir, t, opts)
 *   drawBubble(ctx, x, y, r, t)
 *   drawLauncher(ctx, x, y, angle, t, recoil)
 *   drawStar(ctx, x, y, r, rotation, alpha)
 *   drawSparkle(ctx, x, y, r, color, alpha)
 *
 * 所有函数自带 save()/restore()，参数异常时静默返回，不抛异常，不处理 devicePixelRatio
 * （仅读取 ctx 当前变换的缩放比例，用来让内部离屏缓存在高清屏上保持清晰）。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});

  var PI = Math.PI;
  var TAU = PI * 2;
  var sin = Math.sin;
  var cos = Math.cos;

  var INK = '#2a2f5b';                    // 五官用的柔和深色
  var SIL = '#1c4a8c';                    // 剪影用的深蓝
  var CHEEK = 'rgba(255,105,140,0.45)';   // 腮红
  var MOUTH_IN = '#c2385a';
  var TONGUE = '#ff8fa8';
  var RAINBOW = ['#ff5e7e', '#ff9f43', '#ffd93d', '#6bd968', '#4dc3ff', '#a78bfa'];

  /* ───────────── 通用工具 ───────────── */

  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function makeRand(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function hashStr(str) {
    var h = 2166136261;
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h;
  }

  function viewScale() {
    var v = Game.view;
    var s = v ? num(v.s, 1) : 1;
    return s > 0 ? s : 1;
  }

  // 当前变换的缩放比例（main.js 做了 DPR 缩放时这里能读到，离屏缓存据此保持清晰）
  function ctxScale(ctx) {
    try {
      if (ctx && typeof ctx.getTransform === 'function') {
        var m = ctx.getTransform();
        if (m) {
          var k = Math.sqrt(m.a * m.a + m.b * m.b);
          if (isFinite(k) && k > 0) return k;
        }
      }
    } catch (e) { /* ignore */ }
    return 1;
  }

  function makeCanvas(w, h) {
    try {
      if (typeof document === 'undefined' || !document.createElement) return null;
      var c = document.createElement('canvas');
      if (!c || !c.getContext) return null;
      c.width = w;
      c.height = h;
      var g = c.getContext('2d');
      if (!g) return null;
      return { canvas: c, g: g };
    } catch (e) {
      return null;
    }
  }

  /* ───────────── 颜色 ───────────── */

  var mixCache = {};
  var mixCacheN = 0;

  function parseHex(c) {
    if (typeof c !== 'string') return null;
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
    if (!m) return null;
    var hx = m[1];
    if (hx.length === 3) hx = hx[0] + hx[0] + hx[1] + hx[1] + hx[2] + hx[2];
    var n = parseInt(hx, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // 向白(target=255)或黑(target=0)混合；非 #hex 颜色原样返回
  function mix(c, target, amt) {
    var key = c + '|' + target + '|' + amt;
    var hit = mixCache[key];
    if (hit) return hit;
    var rgb = parseHex(c);
    var out;
    if (!rgb) {
      out = (typeof c === 'string' && c) ? c : '#ff9a3c';
    } else {
      out = 'rgb(' +
        Math.round(rgb[0] + (target - rgb[0]) * amt) + ',' +
        Math.round(rgb[1] + (target - rgb[1]) * amt) + ',' +
        Math.round(rgb[2] + (target - rgb[2]) * amt) + ')';
    }
    if (mixCacheN > 500) { mixCache = {}; mixCacheN = 0; }
    mixCache[key] = out;
    mixCacheN++;
    return out;
  }
  function lighten(c, a) { return mix(c, 255, a); }
  function darken(c, a) { return mix(c, 0, a); }

  var palCache = {};
  var palCacheN = 0;

  function palette(type) {
    var c1 = (type && typeof type.color === 'string' && type.color) ? type.color : '#ff9a3c';
    var c2 = (type && typeof type.color2 === 'string' && type.color2) ? type.color2 : '#fff3d6';
    var key = c1 + '|' + c2;
    var p = palCache[key];
    if (p) return p;
    p = {
      sil: false,
      body: c1,
      body2: c2,
      line: darken(c1, 0.5),      // 粗而柔和的深色描边（取自身体色）
      shade: darken(c1, 0.16),
      light: lighten(c1, 0.4),
      line2: darken(c2, 0.42),
      shade2: darken(c2, 0.14)
    };
    if (palCacheN > 100) { palCache = {}; palCacheN = 0; }
    palCache[key] = p;
    palCacheN++;
    return p;
  }

  var SILP = {
    sil: true, body: SIL, body2: SIL, line: SIL, shade: SIL, light: SIL, line2: SIL, shade2: SIL
  };

  function pc(P, c) { return P.sil ? SIL : c; }

  /* ───────────── 路径小工具（生物在"单位坐标"里画：1 = 身体半径 r） ───────────── */

  var LW = 0.075; // 当前生物的描边宽度（单位坐标），每次 drawFish 时按 r 重算

  function ell(g, x, y, rx, ry, rot) {
    g.beginPath();
    g.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot || 0, 0, TAU);
  }
  function circ(g, x, y, r) {
    g.beginPath();
    g.arc(x, y, Math.abs(r), 0, TAU);
  }
  function fillStroke(g, fill, stroke, lw) {
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = lw === undefined ? LW : lw;
    g.stroke();
  }
  function strokeOnly(g, stroke, lw) {
    g.strokeStyle = stroke;
    g.lineWidth = lw === undefined ? LW : lw;
    g.stroke();
  }
  // 把当前路径画成"带描边的圆头软管"（触手、腿、海草等）
  function tube(g, w, fill, line, lw) {
    lw = lw === undefined ? LW : lw;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = w + lw * 2;
    g.strokeStyle = line;
    g.stroke();
    g.lineWidth = w;
    g.strokeStyle = fill;
    g.stroke();
  }

  /* ───────────── 五官 ───────────── */

  // st: 0 睁眼, 1 眨眼, 2 开心眯眼
  function eyeState(t, seed, happy) {
    if (happy) return 2;
    var ph = (t + seed * 7.3) % 3.6;
    if (ph < 0) ph += 3.6;
    return ph < 0.14 ? 1 : 0;
  }

  function eye(g, P, ex, ey, er, st, look) {
    if (P.sil) return;
    look = look === undefined ? 1 : look;
    g.lineCap = 'round';
    if (st === 2) {
      g.beginPath();
      g.arc(ex, ey + er * 0.3, er * 0.78, PI * 1.12, PI * 1.88);
      strokeOnly(g, INK, Math.max(LW, er * 0.3));
      return;
    }
    if (st === 1) {
      g.beginPath();
      g.arc(ex, ey - er * 0.4, er * 0.78, PI * 0.15, PI * 0.85);
      strokeOnly(g, INK, Math.max(LW * 0.9, er * 0.26));
      return;
    }
    circ(g, ex, ey, er);
    fillStroke(g, '#ffffff', INK, LW * 0.8);
    var px = ex + er * 0.2 * look;
    var py = ey + er * 0.06;
    circ(g, px, py, er * 0.64);
    g.fillStyle = INK;
    g.fill();
    g.fillStyle = '#ffffff';
    circ(g, px - er * 0.2, py - er * 0.24, er * 0.25);
    g.fill();
    circ(g, px + er * 0.22, py + er * 0.22, er * 0.11);
    g.fill();
  }

  function cheek(g, P, cx, cy, rx, ry) {
    if (P.sil) return;
    ell(g, cx, cy, rx, ry === undefined ? rx * 0.65 : ry);
    g.fillStyle = CHEEK;
    g.fill();
  }

  function mouth(g, P, cx, cy, w, st) {
    if (P.sil) return;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (st === 2) {
      g.beginPath();
      g.arc(cx, cy - w * 0.15, w * 1.1, 0, PI);
      g.closePath();
      fillStroke(g, MOUTH_IN, INK, LW * 0.8);
      ell(g, cx, cy + w * 0.55, w * 0.5, w * 0.28);
      g.fillStyle = TONGUE;
      g.fill();
    } else {
      g.beginPath();
      g.arc(cx, cy - w * 0.3, w, PI * 0.14, PI * 0.86);
      strokeOnly(g, INK, LW * 0.9);
    }
  }

  function shine(g, P, x, y, rx, ry, rot) {
    if (P.sil) return;
    ell(g, x, y, rx, ry, rot);
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fill();
  }

  /* ───────────── 各种生物（朝右画，单位坐标） ───────────── */

  function fishTail(g, t, fill, line) {
    g.save();
    g.translate(-0.78, 0);
    g.rotate(sin(t * 7) * 0.38);
    g.beginPath();
    g.moveTo(0.12, 0);
    g.quadraticCurveTo(-0.3, -0.56, -0.58, -0.5);
    g.quadraticCurveTo(-0.4, 0, -0.58, 0.5);
    g.quadraticCurveTo(-0.3, 0.56, 0.12, 0);
    g.closePath();
    fillStroke(g, fill, line);
    g.restore();
  }

  function fishSideFin(g, t, fill, line) {
    g.save();
    g.translate(-0.02, 0.22);
    g.rotate(0.35 + sin(t * 5) * 0.32);
    ell(g, -0.2, 0, 0.24, 0.13);
    fillStroke(g, fill, line);
    g.restore();
  }

  function fishFace(g, P, st) {
    eye(g, P, 0.5, -0.14, 0.25, st, 1);
    cheek(g, P, 0.4, 0.26, 0.14, 0.09);
    mouth(g, P, 0.75, 0.2, 0.11, st);
  }

  function drawShapeFish(g, P, t, st, seedInt) {
    var variant = seedInt % 3;
    fishTail(g, t, P.shade, P.line);

    // 背鳍
    g.beginPath();
    g.moveTo(-0.3, -0.62);
    g.quadraticCurveTo(-0.05, -1.18, 0.42, -0.62);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 身体
    ell(g, 0.08, 0, 0.95, 0.76);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.2, 0.66, 0.95, 0.46);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.body2;
    if (variant === 0) {            // 两道竖条纹
      ell(g, -0.12, 0, 0.11, 0.9);
      g.fill();
      ell(g, -0.5, 0, 0.09, 0.9);
      g.fill();
    } else if (variant === 1) {     // 圆点
      circ(g, -0.1, -0.35, 0.12); g.fill();
      circ(g, -0.45, -0.12, 0.1); g.fill();
      circ(g, -0.12, 0.08, 0.08); g.fill();
    } else {                        // 鳞片弧线
      g.lineCap = 'round';
      g.beginPath();
      for (var i = 0; i < 3; i++) {
        for (var j = 0; j < 2; j++) {
          var sx = -0.55 + i * 0.26 + j * 0.13;
          var sy = -0.3 + j * 0.26;
          g.moveTo(sx + 0.1, sy - 0.1);
          g.arc(sx, sy, 0.14, -PI * 0.3, PI * 0.3);
        }
      }
      strokeOnly(g, P.body2, LW * 0.9);
    }
    shine(g, P, 0.05, -0.5, 0.4, 0.1, -0.12);
    g.restore();
    ell(g, 0.08, 0, 0.95, 0.76);
    strokeOnly(g, P.line);

    fishSideFin(g, t, P.shade, P.line);
    fishFace(g, P, st);
  }

  function drawShapeRainbow(g, P, t, st) {
    var i;
    // 三瓣飘逸的彩色尾巴
    g.save();
    g.translate(-0.76, 0);
    g.rotate(sin(t * 8) * 0.32);
    for (i = 0; i < 3; i++) {
      g.save();
      g.rotate((i - 1) * 0.62 + sin(t * 8 + i) * 0.08);
      g.beginPath();
      g.moveTo(0.14, 0);
      g.quadraticCurveTo(-0.25, -0.24, -0.6, -0.1);
      g.quadraticCurveTo(-0.5, 0.02, -0.6, 0.12);
      g.quadraticCurveTo(-0.25, 0.22, 0.14, 0);
      g.closePath();
      fillStroke(g, pc(P, RAINBOW[(i * 2 + 1) % 6]), P.line);
      g.restore();
    }
    g.restore();

    // 背鳍（三个小圆瓣）
    for (i = 0; i < 3; i++) {
      circ(g, -0.28 + i * 0.3, -0.72 - (i === 1 ? 0.1 : 0), 0.17);
      fillStroke(g, pc(P, RAINBOW[(i + 3) % 6]), P.line);
    }

    // 身体：彩虹条纹
    ell(g, 0.08, 0, 0.95, 0.76);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    if (!P.sil) {
      g.save();
      g.rotate(0.22);
      for (i = 0; i < 6; i++) {
        g.fillStyle = RAINBOW[i];
        g.fillRect(-1.05 + i * 0.25, -1.2, 0.26, 2.4);
      }
      g.restore();
      // 头部留一块浅色，五官更清楚
      ell(g, 0.85, 0.05, 0.62, 0.8);
      g.fillStyle = P.body2;
      g.fill();
      // 扫过的亮光
      var sw = ((t * 0.7) % 2.6) - 1.3;
      g.save();
      g.rotate(0.35);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(sw - 0.09, -1.5, 0.18, 3);
      g.restore();
      shine(g, P, 0.05, -0.5, 0.4, 0.1, -0.12);
    }
    g.restore();
    ell(g, 0.08, 0, 0.95, 0.76);
    strokeOnly(g, P.line);

    fishSideFin(g, t, pc(P, RAINBOW[4]), P.line);
    fishFace(g, P, st);

    // 身边一闪一闪的小星光
    if (!P.sil) {
      for (i = 0; i < 3; i++) {
        var tw = 0.5 + 0.5 * sin(t * 4 + i * 2.1);
        var ax = [-0.95, 0.75, -0.2][i];
        var ay = [-0.85, -0.95, 1.0][i];
        sparklePath(g, ax, ay, 0.08 + 0.1 * tw);
        g.fillStyle = i === 1 ? '#fff6a8' : '#ffffff';
        g.save();
        g.globalAlpha *= 0.55 + 0.45 * tw;
        g.fill();
        g.restore();
      }
    }
  }

  function drawShapePuffer(g, P, t, st) {
    var breath = 1 + 0.035 * sin(t * 3);
    var i;
    g.scale(breath, breath);

    // 小尾巴
    g.save();
    g.translate(-0.88, 0);
    g.rotate(sin(t * 8) * 0.4);
    g.beginPath();
    g.moveTo(0.1, 0);
    g.quadraticCurveTo(-0.2, -0.3, -0.36, -0.24);
    g.quadraticCurveTo(-0.26, 0, -0.36, 0.24);
    g.quadraticCurveTo(-0.2, 0.3, 0.1, 0);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 一圈圆圆的小刺
    g.beginPath();
    for (i = 0; i < 14; i++) {
      var a = i / 14 * TAU + 0.22;
      if (cos(a) < -0.93) continue; // 尾巴位置留空
      g.moveTo(cos(a - 0.1) * 0.9, sin(a - 0.1) * 0.9);
      g.lineTo(cos(a) * 1.16, sin(a) * 1.16);
      g.lineTo(cos(a + 0.1) * 0.9, sin(a + 0.1) * 0.9);
    }
    g.lineJoin = 'round';
    fillStroke(g, P.shade, P.line);

    circ(g, 0, 0, 0.93);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.12, 0.66, 0.9, 0.52);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.shade;
    circ(g, -0.35, -0.6, 0.1); g.fill();
    circ(g, -0.62, -0.3, 0.08); g.fill();
    circ(g, -0.02, -0.74, 0.07); g.fill();
    shine(g, P, 0.3, -0.66, 0.3, 0.09, 0.2);
    g.restore();
    circ(g, 0, 0, 0.93);
    strokeOnly(g, P.line);

    // 扑腾的小侧鳍
    g.save();
    g.translate(-0.5, 0.2);
    g.rotate(0.3 + sin(t * 9) * 0.45);
    ell(g, -0.14, 0, 0.19, 0.11);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.14, -0.2, 0.23, st, 1);
    eye(g, P, 0.64, -0.2, 0.2, st, 1);
    cheek(g, P, -0.08, 0.14, 0.12, 0.08);
    cheek(g, P, 0.8, 0.1, 0.09, 0.07);
    if (!P.sil) {
      if (st === 2) {
        mouth(g, P, 0.42, 0.2, 0.12, 2);
      } else {
        circ(g, 0.42, 0.22, 0.08);
        fillStroke(g, MOUTH_IN, INK, LW * 0.8);
      }
    }
  }

  function drawShapeJelly(g, P, t, st) {
    var pulse = sin(t * 2.6);
    var i, k;
    g.translate(0, -0.2);

    // 触手
    g.beginPath();
    for (i = 0; i < 5; i++) {
      var x0 = -0.62 + i * 0.31;
      g.moveTo(x0, 0.2);
      for (k = 1; k <= 5; k++) {
        var yy = 0.2 + k * (0.2 + 0.012 * pulse);
        var xx = x0 + sin(t * 3 + i * 1.3 + k * 0.9) * 0.022 * k * (1 + (i % 2) * 0.4);
        g.lineTo(xx, yy);
      }
    }
    tube(g, 0.12, P.body2, P.line);

    // 伞盖
    g.save();
    g.scale(1 + 0.06 * pulse, 1 - 0.06 * pulse);
    jellyDome(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0, 0.3, 0.9, 0.24);
    g.fillStyle = P.body2;
    g.fill();
    shine(g, P, -0.38, -0.5, 0.26, 0.12, -0.6);
    g.restore();
    jellyDome(g);
    strokeOnly(g, P.line);

    eye(g, P, -0.32, -0.18, 0.2, st, 0.5);
    eye(g, P, 0.32, -0.18, 0.2, st, 0.5);
    cheek(g, P, -0.6, 0.0, 0.12, 0.08);
    cheek(g, P, 0.6, 0.0, 0.12, 0.08);
    mouth(g, P, 0, 0.02, 0.12, st);
    g.restore();
  }

  function jellyDome(g) {
    g.beginPath();
    g.moveTo(-0.95, 0.2);
    g.bezierCurveTo(-0.95, -1.15, 0.95, -1.15, 0.95, 0.2);
    for (var i = 0; i < 4; i++) {
      var x1 = 0.95 - (i + 1) * 0.475;
      g.quadraticCurveTo(x1 + 0.2375, 0.44, x1, 0.2);
    }
    g.closePath();
  }

  function drawShapeCrab(g, P, t, st) {
    var i, sgn;
    g.translate(0, sin(t * 6) * 0.025);

    // 腿
    g.beginPath();
    for (sgn = -1; sgn <= 1; sgn += 2) {
      for (i = 0; i < 3; i++) {
        var wg = sin(t * 9 + i * 2.1 + (sgn > 0 ? 1.5 : 0)) * 0.07;
        g.moveTo(sgn * (0.6 + i * 0.08), 0.42 + i * 0.08);
        g.quadraticCurveTo(
          sgn * (1.0 + i * 0.04), 0.4 + i * 0.12,
          sgn * (1.08 - i * 0.12 + wg), 0.88 + i * 0.04);
      }
      // 举起的钳臂
      g.moveTo(sgn * 0.72, -0.05);
      g.lineTo(sgn * 1.0, -0.4);
    }
    tube(g, 0.13, P.shade, P.line);

    // 钳子
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.save();
      g.translate(sgn * 1.04, -0.6);
      g.scale(sgn, 1);
      g.rotate(-0.5 + sin(t * 3 + (sgn > 0 ? 0 : 1.2)) * 0.22);
      var open = (st === 2 ? 0.5 : 0.28) + 0.1 * sin(t * 5);
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 0.27, -PI / 2 + open, -PI / 2 - open + TAU);
      g.closePath();
      g.lineJoin = 'round';
      fillStroke(g, P.body, P.line);
      g.restore();
    }

    // 眼柄
    g.beginPath();
    g.moveTo(-0.3, -0.3); g.lineTo(-0.34, -0.7);
    g.moveTo(0.3, -0.3); g.lineTo(0.34, -0.7);
    tube(g, 0.1, P.body, P.line);

    // 身体
    ell(g, 0, 0.15, 0.9, 0.62);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0, 0.78, 0.7, 0.36);
    g.fillStyle = P.body2;
    g.fill();
    shine(g, P, -0.3, -0.25, 0.3, 0.09, -0.25);
    g.restore();
    ell(g, 0, 0.15, 0.9, 0.62);
    strokeOnly(g, P.line);

    eye(g, P, -0.34, -0.8, 0.21, st, 0.5);
    eye(g, P, 0.34, -0.8, 0.21, st, 0.5);
    cheek(g, P, -0.55, 0.22, 0.13, 0.09);
    cheek(g, P, 0.55, 0.22, 0.13, 0.09);
    mouth(g, P, 0, 0.2, 0.18, st);
  }

  function drawShapeSeahorse(g, P, t, st) {
    var sw = sin(t * 2.5) * 0.07;
    var i;
    g.rotate(sin(t * 2) * 0.06);

    // 卷卷的尾巴
    g.beginPath();
    g.moveTo(-0.05, 0.45);
    g.bezierCurveTo(-0.12 + sw * 0.5, 0.95, 0.32 + sw, 1.2, 0.44 + sw, 0.92);
    g.bezierCurveTo(0.5 + sw, 0.72, 0.2 + sw, 0.68, 0.2 + sw, 0.88);
    tube(g, 0.22, P.body, P.line);

    // 背鳍
    g.save();
    g.translate(-0.4, 0.0);
    g.rotate(sin(t * 12) * 0.14);
    g.beginPath();
    g.moveTo(0.1, -0.3);
    g.quadraticCurveTo(-0.5, -0.3, -0.42, 0.05);
    g.quadraticCurveTo(-0.4, 0.3, 0.1, 0.3);
    g.closePath();
    fillStroke(g, P.body2, P.line2);
    g.restore();

    // 头冠
    for (i = 0; i < 3; i++) {
      circ(g, -0.12 + i * 0.2, -1.1 - (i === 1 ? 0.07 : 0), 0.1);
      fillStroke(g, P.body2, P.line2);
    }

    // 嘴管
    g.beginPath();
    g.moveTo(0.4, -0.62);
    g.lineTo(0.84, -0.55);
    tube(g, 0.2, P.body, P.line);

    // 肚子
    ell(g, 0.0, 0.05, 0.48, 0.62, 0.15);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.3, 0.1, 0.3, 0.52, 0.1);
    g.fillStyle = P.body2;
    g.fill();
    g.beginPath();
    for (i = 0; i < 4; i++) {
      g.moveTo(0.1, -0.22 + i * 0.2);
      g.lineTo(0.6, -0.22 + i * 0.2);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.shade2, LW * 0.8);
    g.restore();
    ell(g, 0.0, 0.05, 0.48, 0.62, 0.15);
    strokeOnly(g, P.line);

    // 头
    circ(g, 0.1, -0.72, 0.42);
    fillStroke(g, P.body, P.line);
    shine(g, P, -0.05, -0.98, 0.16, 0.06, -0.4);

    eye(g, P, 0.2, -0.78, 0.2, st, 1);
    cheek(g, P, 0.3, -0.5, 0.11, 0.07);
    if (!P.sil) {
      g.beginPath();
      g.arc(0.5, -0.5, 0.1, PI * 0.25, PI * 0.8);
      g.lineCap = 'round';
      strokeOnly(g, INK, LW * 0.8);
    }
  }

  function drawShapeOctopus(g, P, t, st) {
    var i;
    // 触手
    g.beginPath();
    for (i = 0; i < 6; i++) {
      var bx = -0.6 + i * 0.24;
      var w1 = sin(t * 3 + i * 1.1) * 0.14;
      var w2 = sin(t * 3 + i * 1.1 + 1.2) * 0.18;
      g.moveTo(bx, 0.3);
      g.quadraticCurveTo(bx * 1.3 + w1, 0.8, bx * 1.55 + w2, 1.12 - Math.abs(bx) * 0.35);
    }
    tube(g, 0.25, P.body, P.line);

    // 大脑袋
    g.save();
    var br = sin(t * 2.4) * 0.025;
    g.translate(0, -0.22);
    g.scale(1 + br, 1 - br);
    circ(g, 0, 0, 0.88);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = P.body2;
    circ(g, -0.45, -0.55, 0.13); g.fill();
    circ(g, -0.08, -0.7, 0.09); g.fill();
    circ(g, 0.42, -0.58, 0.11); g.fill();
    shine(g, P, 0.2, -0.72, 0.2, 0.07, 0.2);
    g.restore();
    circ(g, 0, 0, 0.88);
    strokeOnly(g, P.line);

    eye(g, P, -0.3, 0.02, 0.23, st, 0.5);
    eye(g, P, 0.3, 0.02, 0.23, st, 0.5);
    cheek(g, P, -0.6, 0.3, 0.13, 0.09);
    cheek(g, P, 0.6, 0.3, 0.13, 0.09);
    mouth(g, P, 0, 0.34, 0.14, st);
    g.restore();
  }

  function drawShapeTurtle(g, P, t, st) {
    var skin = P.body2;
    var skinLine = P.line2;

    // 后脚蹼
    g.save();
    g.translate(-0.62, 0.3);
    g.rotate(0.5 + sin(t * 4 + 1) * 0.3);
    ell(g, -0.2, 0.1, 0.3, 0.15);
    fillStroke(g, skin, skinLine);
    g.restore();

    // 小尾巴
    g.beginPath();
    g.moveTo(-0.85, 0.05);
    g.lineTo(-1.12, 0.2);
    g.lineTo(-0.85, 0.25);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, skin, skinLine);

    // 脖子和头
    g.save();
    g.translate(0, sin(t * 2) * 0.03);
    g.beginPath();
    g.moveTo(0.55, 0.0);
    g.lineTo(0.92, -0.1);
    tube(g, 0.3, skin, skinLine);
    circ(g, 1.0, -0.15, 0.34);
    fillStroke(g, skin, skinLine);
    eye(g, P, 1.05, -0.22, 0.16, st, 1);
    cheek(g, P, 0.95, 0.0, 0.09, 0.06);
    mouth(g, P, 1.16, -0.0, 0.08, st);
    g.restore();

    // 肚皮
    ell(g, -0.1, 0.2, 0.82, 0.3);
    fillStroke(g, pc(P, lighten(skin, 0.3)), skinLine);

    // 龟壳
    turtleShell(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = P.shade;
    circ(g, -0.1, -0.32, 0.23); g.fill();
    circ(g, -0.58, -0.06, 0.16); g.fill();
    circ(g, 0.38, -0.06, 0.16); g.fill();
    g.fillStyle = P.light;
    g.fillRect(-1.1, 0.1, 2.2, 0.4);
    shine(g, P, -0.3, -0.6, 0.3, 0.07, -0.25);
    g.restore();
    turtleShell(g);
    strokeOnly(g, P.line);

    // 前脚蹼（划水）
    g.save();
    g.translate(0.32, 0.3);
    g.rotate(0.5 + sin(t * 4) * 0.45);
    ell(g, -0.06, 0.26, 0.17, 0.36);
    fillStroke(g, skin, skinLine);
    g.restore();
  }

  function turtleShell(g) {
    g.beginPath();
    g.moveTo(-0.95, 0.2);
    g.bezierCurveTo(-0.9, -0.98, 0.7, -0.98, 0.75, 0.2);
    g.quadraticCurveTo(-0.1, 0.36, -0.95, 0.2);
    g.closePath();
  }

  function drawShapeStarfish(g, P, t, st) {
    var i, a;
    g.rotate(sin(t * 1.5) * 0.12);

    g.beginPath();
    for (i = 0; i < 10; i++) {
      a = -PI / 2 + i * PI / 5;
      var rad = (i % 2 === 0) ? 1.0 + 0.05 * sin(t * 3 + i) : 0.5;
      if (i === 0) g.moveTo(cos(a) * rad, sin(a) * rad);
      else g.lineTo(cos(a) * rad, sin(a) * rad);
    }
    g.closePath();
    g.lineJoin = 'round';
    strokeOnly(g, P.line, 0.3 + LW * 2);
    g.fillStyle = P.body;
    g.fill();
    strokeOnly(g, P.body, 0.3);

    g.fillStyle = P.body2;
    for (i = 0; i < 5; i++) {
      a = -PI / 2 + i * TAU / 5;
      circ(g, cos(a) * 0.9, sin(a) * 0.9, 0.075); g.fill();
      circ(g, cos(a) * 0.68, sin(a) * 0.68, 0.055); g.fill();
    }

    eye(g, P, -0.22, -0.08, 0.18, st, 0.4);
    eye(g, P, 0.22, -0.08, 0.18, st, 0.4);
    cheek(g, P, -0.42, 0.14, 0.1, 0.07);
    cheek(g, P, 0.42, 0.14, 0.1, 0.07);
    mouth(g, P, 0, 0.16, 0.12, st);
  }

  function drawShapeWhale(g, P, t, st) {
    var i;
    // 尾鳍
    g.save();
    g.translate(-0.9, 0.05);
    g.rotate(sin(t * 4) * 0.28);
    g.beginPath();
    g.moveTo(0.25, 0);
    g.quadraticCurveTo(-0.05, -0.12, -0.24, -0.46);
    g.quadraticCurveTo(-0.48, -0.2, -0.28, 0);
    g.quadraticCurveTo(-0.48, 0.2, -0.24, 0.46);
    g.quadraticCurveTo(-0.05, 0.12, 0.25, 0);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 喷水
    if (!P.sil) {
      var b = sin(t * 5) * 0.04;
      g.beginPath();
      g.moveTo(0.3, -0.8);
      g.quadraticCurveTo(0.3, -1.08, 0.1, -1.1 + b);
      g.moveTo(0.3, -0.8);
      g.quadraticCurveTo(0.3, -1.08, 0.5, -1.1 - b);
      tube(g, 0.09, '#d8f4ff', '#6fbfe8', LW * 0.6);
      circ(g, 0.02, -1.0 + b * 2, 0.06);
      fillStroke(g, '#d8f4ff', '#6fbfe8', LW * 0.6);
      circ(g, 0.58, -1.0 - b * 2, 0.06);
      fillStroke(g, '#d8f4ff', '#6fbfe8', LW * 0.6);
    }

    // 身体
    ell(g, 0.1, 0, 1.05, 0.74);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.25, 0.78, 1.05, 0.5);
    g.fillStyle = P.body2;
    g.fill();
    g.beginPath();
    for (i = 0; i < 3; i++) {
      g.moveTo(-0.35 + i * 0.3, 0.42);
      g.quadraticCurveTo(-0.3 + i * 0.3, 0.58, -0.35 + i * 0.3, 0.74);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.shade2, LW * 0.8);
    shine(g, P, 0.1, -0.5, 0.5, 0.1, -0.08);
    g.restore();
    ell(g, 0.1, 0, 1.05, 0.74);
    strokeOnly(g, P.line);

    // 胸鳍
    g.save();
    g.translate(0.12, 0.34);
    g.rotate(0.45 + sin(t * 3) * 0.25);
    ell(g, -0.16, 0.1, 0.26, 0.12);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.66, -0.04, 0.17, st, 1);
    cheek(g, P, 0.58, 0.24, 0.11, 0.07);
    mouth(g, P, 0.86, 0.14, 0.14, st);
  }

  /* ───────────── 大家伙（r 很大，细节更多，节奏更慢更悠然） ───────────── */

  function sharkBody(g) {
    g.beginPath();
    g.moveTo(-0.95, 0.0);
    g.bezierCurveTo(-0.5, -0.62, 0.55, -0.72, 1.1, -0.12);
    g.bezierCurveTo(1.3, 0.1, 1.05, 0.4, 0.7, 0.48);
    g.bezierCurveTo(0.2, 0.62, -0.5, 0.4, -0.95, 0.0);
    g.closePath();
  }

  function drawShapeShark(g, P, t, st) {
    var i;
    g.rotate(sin(t * 1.2) * 0.03);

    // 月牙尾
    g.save();
    g.translate(-0.9, 0);
    g.rotate(sin(t * 2.4) * 0.22);
    g.beginPath();
    g.moveTo(0.22, 0);
    g.quadraticCurveTo(-0.1, -0.15, -0.38, -0.6);
    g.quadraticCurveTo(-0.44, -0.15, -0.24, 0);
    g.quadraticCurveTo(-0.4, 0.1, -0.34, 0.42);
    g.quadraticCurveTo(-0.1, 0.15, 0.22, 0);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 圆圆的背鳍
    g.beginPath();
    g.moveTo(0.18, -0.54);
    g.quadraticCurveTo(-0.02, -1.08, -0.38, -1.1);
    g.quadraticCurveTo(-0.2, -0.8, -0.3, -0.48);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 腹鳍
    g.beginPath();
    g.moveTo(-0.4, 0.3);
    g.quadraticCurveTo(-0.55, 0.6, -0.72, 0.56);
    g.quadraticCurveTo(-0.62, 0.36, -0.62, 0.22);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 身体
    sharkBody(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.35, 0.64, 1.25, 0.42);
    g.fillStyle = P.body2;
    g.fill();
    // 背上的小斑点
    g.fillStyle = P.shade;
    circ(g, -0.35, -0.2, 0.07); g.fill();
    circ(g, -0.55, -0.05, 0.05); g.fill();
    circ(g, -0.15, -0.36, 0.05); g.fill();
    shine(g, P, 0.35, -0.42, 0.45, 0.07, 0.12);
    g.restore();
    // 鳃线
    g.beginPath();
    for (i = 0; i < 3; i++) {
      g.moveTo(0.36 - i * 0.1, -0.14);
      g.quadraticCurveTo(0.3 - i * 0.1, 0.0, 0.36 - i * 0.1, 0.14);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.line, LW * 0.7);
    sharkBody(g);
    strokeOnly(g, P.line);

    // 胸鳍
    g.save();
    g.translate(0.1, 0.36);
    g.rotate(0.15 + sin(t * 1.8) * 0.16);
    g.beginPath();
    g.moveTo(0.14, -0.04);
    g.quadraticCurveTo(-0.08, 0.5, -0.46, 0.5);
    g.quadraticCurveTo(-0.28, 0.2, -0.2, -0.04);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.7, -0.16, 0.18, st, 1);
    cheek(g, P, 0.58, 0.12, 0.11, 0.07);
    mouth(g, P, 0.88, 0.2, 0.13, st);   // 只有微笑，不画牙
  }

  function mantaBody(g, flap) {
    g.beginPath();
    g.moveTo(0, -0.5);
    g.bezierCurveTo(0.6, -0.62, 1.1, -0.35 + flap * 0.5, 1.35, 0.05 + flap);
    g.bezierCurveTo(0.9, 0.3 + flap * 0.5, 0.5, 0.5, 0, 0.62);
    g.bezierCurveTo(-0.5, 0.5, -0.9, 0.3 + flap * 0.5, -1.35, 0.05 + flap);
    g.bezierCurveTo(-1.1, -0.35 + flap * 0.5, -0.6, -0.62, 0, -0.5);
    g.closePath();
  }

  function drawShapeManta(g, P, t, st) {
    var flap = sin(t * 1.5) * 0.3;
    var sgn, i;
    g.translate(0, -flap * 0.15);

    // 细长的尾巴
    var tw = sin(t * 1.5 + 1) * 0.12;
    g.beginPath();
    g.moveTo(-0.08, 0.5);
    g.bezierCurveTo(-0.2, 0.85, -0.5 + tw, 0.9, -0.7 + tw * 1.5, 1.22);
    tube(g, 0.07, P.shade, P.line);

    // 头鳍
    g.beginPath();
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.moveTo(sgn * 0.26, -0.45);
      g.quadraticCurveTo(sgn * 0.3, -0.75, sgn * (0.42 + sin(t * 1.5) * 0.03), -0.86);
    }
    tube(g, 0.17, P.body, P.line);

    // 身体和翼
    mantaBody(g, flap);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0, 0.16, 0.72, 0.5);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.light;
    for (sgn = -1; sgn <= 1; sgn += 2) {
      circ(g, sgn * 0.98, -0.02 + flap * 0.6, 0.09); g.fill();
      circ(g, sgn * 0.82, -0.2 + flap * 0.45, 0.06); g.fill();
      circ(g, sgn * 1.12, 0.1 + flap * 0.8, 0.05); g.fill();
    }
    shine(g, P, -0.35, -0.44, 0.3, 0.06, -0.12);
    g.restore();
    // 鳃线
    g.beginPath();
    for (sgn = -1; sgn <= 1; sgn += 2) {
      for (i = 0; i < 3; i++) {
        g.moveTo(sgn * 0.14, 0.4 + i * 0.055);
        g.lineTo(sgn * (0.34 - i * 0.04), 0.38 + i * 0.055);
      }
    }
    g.lineCap = 'round';
    strokeOnly(g, P.shade2, LW * 0.7);
    mantaBody(g, flap);
    strokeOnly(g, P.line);

    eye(g, P, -0.34, -0.06, 0.18, st, 0.5);
    eye(g, P, 0.34, -0.06, 0.18, st, 0.5);
    cheek(g, P, -0.52, 0.18, 0.11, 0.07);
    cheek(g, P, 0.52, 0.18, 0.11, 0.07);
    mouth(g, P, 0, 0.2, 0.15, st);
  }

  function squidMantle(g) {
    g.beginPath();
    g.moveTo(0, -1.32);
    g.bezierCurveTo(0.45, -1.18, 0.62, -0.5, 0.6, 0.2);
    g.quadraticCurveTo(0.6, 0.62, 0, 0.62);
    g.quadraticCurveTo(-0.6, 0.62, -0.6, 0.2);
    g.bezierCurveTo(-0.62, -0.5, -0.45, -1.18, 0, -1.32);
    g.closePath();
  }

  function drawShapeSquid(g, P, t, st) {
    var i, sgn, k;
    g.rotate(0.16 + sin(t * 1.1) * 0.04);
    var pulse = sin(t * 1.8);

    // 两条长触腕（末端有小桨）
    var tips = [];
    g.beginPath();
    for (sgn = -1; sgn <= 1; sgn += 2) {
      var lx = sgn * 0.2;
      var ly = 0.5;
      g.moveTo(lx, ly);
      for (k = 1; k <= 5; k++) {
        lx = sgn * (0.2 + k * 0.07) + sin(t * 1.7 + k * 0.8 + sgn) * 0.03 * k;
        ly = 0.5 + k * 0.15;
        g.lineTo(lx, ly);
      }
      tips.push(lx, ly);
    }
    tube(g, 0.09, P.body, P.line);
    for (i = 0; i < 2; i++) {
      ell(g, tips[i * 2], tips[i * 2 + 1] + 0.03, 0.1, 0.14, i ? -0.3 : 0.3);
      fillStroke(g, P.body2, P.line);
    }

    // 六条短腕
    g.beginPath();
    for (i = 0; i < 6; i++) {
      var bx = -0.42 + i * 0.168;
      g.moveTo(bx, 0.42);
      g.quadraticCurveTo(
        bx * 1.2 + sin(t * 2 + i * 1.1) * 0.08, 0.78,
        bx * 1.35 + sin(t * 2 + i * 1.1 + 1.2) * 0.12, 1.02 - Math.abs(bx) * 0.3 + 0.02 * pulse);
    }
    tube(g, 0.17, P.body, P.line);

    // 头顶两片扇动的鳍
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.save();
      g.translate(sgn * 0.36, -0.86);
      g.rotate(sgn * (0.75 + sin(t * 2.2) * 0.18));
      ell(g, sgn * 0.22, 0, 0.36, 0.2);
      fillStroke(g, P.shade, P.line);
      g.restore();
    }

    // 外套膜
    g.save();
    g.scale(1 - 0.025 * pulse, 1 + 0.025 * pulse);
    squidMantle(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0, 0.62, 0.62, 0.3);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.body2;
    circ(g, -0.2, -0.82, 0.07); g.fill();
    circ(g, 0.14, -0.98, 0.05); g.fill();
    circ(g, 0.24, -0.66, 0.08); g.fill();
    circ(g, -0.34, -0.5, 0.05); g.fill();
    circ(g, 0.02, -0.6, 0.04); g.fill();
    shine(g, P, -0.3, -0.25, 0.07, 0.3, 0.05);
    g.restore();
    squidMantle(g);
    strokeOnly(g, P.line);

    eye(g, P, -0.27, 0.0, 0.2, st, 0.5);
    eye(g, P, 0.27, 0.0, 0.2, st, 0.5);
    cheek(g, P, -0.42, 0.28, 0.1, 0.07);
    cheek(g, P, 0.42, 0.28, 0.1, 0.07);
    mouth(g, P, 0, 0.3, 0.12, st);
    g.restore();
  }

  function blueWhaleBody(g) {
    g.beginPath();
    g.moveTo(-1.0, -0.05);
    g.bezierCurveTo(-0.6, -0.6, 0.6, -0.72, 1.15, -0.3);
    g.bezierCurveTo(1.45, -0.05, 1.4, 0.3, 1.1, 0.42);
    g.bezierCurveTo(0.5, 0.68, -0.4, 0.5, -1.0, 0.1);
    g.closePath();
  }

  function drawShapeBlueWhale(g, P, t, st) {
    var i;
    g.rotate(sin(t * 0.9) * 0.025);

    // 尾鳍
    g.save();
    g.translate(-0.98, 0.02);
    g.rotate(sin(t * 1.8) * 0.22);
    g.beginPath();
    g.moveTo(0.25, 0);
    g.quadraticCurveTo(-0.05, -0.1, -0.26, -0.42);
    g.quadraticCurveTo(-0.5, -0.2, -0.3, 0);
    g.quadraticCurveTo(-0.5, 0.2, -0.26, 0.42);
    g.quadraticCurveTo(-0.05, 0.1, 0.25, 0);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 小背鳍
    g.beginPath();
    g.moveTo(-0.42, -0.4);
    g.quadraticCurveTo(-0.6, -0.62, -0.74, -0.56);
    g.quadraticCurveTo(-0.66, -0.4, -0.7, -0.26);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 喷泉一样的水柱
    if (!P.sil) {
      var b = sin(t * 2.6) * 0.04;
      var wl = LW * 0.6;
      g.beginPath();
      g.moveTo(0.72, -0.5);
      g.quadraticCurveTo(0.72, -0.98, 0.46, -1.0 + b);
      g.moveTo(0.72, -0.5);
      g.lineTo(0.72, -1.08 - b);
      g.moveTo(0.72, -0.5);
      g.quadraticCurveTo(0.72, -0.98, 0.98, -1.0 - b);
      tube(g, 0.08, '#d8f4ff', '#6fbfe8', wl);
      for (i = 0; i < 4; i++) {
        var dph = ((t * 0.7 + i * 0.25) % 1 + 1) % 1;
        var dx = 0.72 + (i - 1.5) * 0.2 * (0.6 + dph);
        var dy = -1.12 + dph * dph * 0.3 - (1 - dph) * 0.06;
        circ(g, dx, dy, 0.045 * (1.2 - dph * 0.5));
        fillStroke(g, '#d8f4ff', '#6fbfe8', wl);
      }
    }

    // 身体
    blueWhaleBody(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.5, 0.64, 1.15, 0.44);
    g.fillStyle = P.body2;
    g.fill();
    // 腹部褶沟
    g.beginPath();
    for (i = 0; i < 5; i++) {
      g.moveTo(1.05 - i * 0.05, 0.26 + i * 0.065);
      g.quadraticCurveTo(0.5, 0.36 + i * 0.07, -0.1 + i * 0.1, 0.33 + i * 0.05);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.shade2, LW * 0.7);
    // 背上的浅色斑点
    g.fillStyle = P.light;
    if (!P.sil) g.globalAlpha *= 0.45;
    circ(g, -0.1, -0.36, 0.07); g.fill();
    circ(g, -0.34, -0.22, 0.05); g.fill();
    circ(g, 0.16, -0.26, 0.045); g.fill();
    circ(g, -0.58, -0.1, 0.04); g.fill();
    g.restore();
    g.save();
    blueWhaleBody(g);
    g.clip();
    shine(g, P, 0.3, -0.47, 0.5, 0.06, 0.03);
    g.restore();
    blueWhaleBody(g);
    strokeOnly(g, P.line);

    // 胸鳍
    g.save();
    g.translate(0.36, 0.4);
    g.rotate(0.5 + sin(t * 1.5) * 0.2);
    ell(g, -0.22, 0.1, 0.34, 0.11);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.7, -0.12, 0.15, st, 1);
    cheek(g, P, 0.62, 0.12, 0.1, 0.06);
    if (!P.sil) {
      if (st === 2) {
        mouth(g, P, 1.02, 0.1, 0.14, 2);
      } else {
        g.beginPath();
        g.moveTo(1.3, 0.06);
        g.quadraticCurveTo(1.05, 0.24, 0.8, 0.1);
        g.lineCap = 'round';
        strokeOnly(g, INK, LW * 0.9);
      }
    }
  }

  var SHAPES = {
    fish: drawShapeFish,
    puffer: drawShapePuffer,
    jelly: drawShapeJelly,
    crab: drawShapeCrab,
    seahorse: drawShapeSeahorse,
    octopus: drawShapeOctopus,
    turtle: drawShapeTurtle,
    starfish: drawShapeStarfish,
    whale: drawShapeWhale,
    rainbow: drawShapeRainbow,
    shark: drawShapeShark,
    manta: drawShapeManta,
    squid: drawShapeSquid,
    bluewhale: drawShapeBlueWhale
  };

  function paintCreature(g, fn, P, x, y, r, dir, t, st, seedInt) {
    g.save();
    g.translate(x, y);
    g.scale(r * dir, r);
    // 描边粗细：随体型变化但不过粗（换算成单位坐标）
    LW = Math.max(1.2, Math.min(r * 0.08, 2 + r * 0.035)) / r;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    fn(g, P, t, st, seedInt);
    g.restore();
  }

  // 半透明绘制用的临时图层：先不透明地画好再整体淡出，避免各部件重叠处透出来
  var fishLayer = null;
  var fishLayerBroken = false;

  function drawFish(ctx, type, x, y, r, dir, t, opts) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    if (r > 2000) r = 2000;
    x = num(x, 0);
    y = num(y, 0);
    t = num(t, 0);
    dir = dir < 0 ? -1 : 1;
    if (!type || typeof type !== 'object') type = {};

    var sil = !!(opts && opts.silhouette);
    var happy = !!(opts && opts.happy);
    var alpha = clamp(num(opts ? opts.alpha : 1, 1), 0, 1);
    if (alpha <= 0) return;
    if (sil) alpha *= 0.5;

    var shape = type.shape;
    var fn = (typeof shape === 'string' && Object.prototype.hasOwnProperty.call(SHAPES, shape))
      ? SHAPES[shape] : SHAPES.fish;
    var P = sil ? SILP : palette(type);
    var seedInt = hashStr(type.id === undefined ? 'fish' : type.id);
    var seed = (seedInt % 1000) / 1000;
    var tt = t + seed * 10;                 // 不同种类的动画相位错开
    var st = sil ? 0 : eyeState(t, seed, happy);

    ctx.save();
    try {
      var done = false;
      if (alpha < 0.995 && !fishLayerBroken) {
        var ext = r * 1.75;
        var sc = ctxScale(ctx);
        var need = Math.ceil(ext * 2 * sc);
        if (need > 2048) { sc = sc * 2048 / need; need = 2048; }  // 超大时降一点分辨率，不会出错
        if (need >= 2) {
          if (!fishLayer) {
            fishLayer = makeCanvas(Math.max(need, 256), Math.max(need, 256));
            if (!fishLayer) fishLayerBroken = true;
          }
          if (fishLayer) {
            var lc = fishLayer.canvas;
            var lg = fishLayer.g;
            if (lc.width < need || lc.height < need) {
              lc.width = need;
              lc.height = need;
            }
            try {
              lg.setTransform(1, 0, 0, 1, 0, 0);
              lg.globalAlpha = 1;
              lg.clearRect(0, 0, need, need);
              lg.setTransform(sc, 0, 0, sc, ext * sc, ext * sc);
              paintCreature(lg, fn, P, 0, 0, r, dir, tt, st, seedInt);
              ctx.globalAlpha *= alpha;
              ctx.drawImage(lc, 0, 0, need, need, x - ext, y - ext, ext * 2, ext * 2);
              done = true;
            } catch (e1) {
              try { lc.width = lc.width; } catch (e2) { /* ignore */ }  // 重置图层状态
              fishLayerBroken = true;
            }
          }
        }
      }
      if (!done) {
        if (alpha < 0.995 && ctx.globalAlpha === ctx.globalAlpha) ctx.globalAlpha *= alpha;
        paintCreature(ctx, fn, P, x, y, r, dir, tt, st, seedInt);
      }
    } catch (e) { /* 绘制绝不抛异常 */ }
    ctx.restore();
  }

  /* ───────────── 泡泡 / 星星 / 闪光 ───────────── */

  function drawBubble(ctx, x, y, r, t) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.3)) return;
    x = num(x, 0);
    y = num(y, 0);
    t = num(t, 0);
    ctx.save();
    try {
      var wob = sin(t * 5 + x * 0.01) * 0.03;
      ctx.translate(x, y);
      ctx.scale(1 + wob, 1 - wob);

      // 线条粗细随 r 增长但有上限斜率：r 很大（250px 以上）时不会变成粗笨的圈
      var edgeW = Math.min(r * 0.06, 2.5 + r * 0.012);
      var sheenW = Math.min(r * 0.05, 2 + r * 0.02);
      var hiW = Math.min(r * 0.1, 4 + r * 0.035);
      var rim = Math.min(r * 0.08, 6 + r * 0.03) / r;   // 边缘亮圈的相对宽度
      var big = r > 120;

      var grad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.10)');
      grad.addColorStop(Math.max(0.3, 1 - rim * 3.5), 'rgba(200,240,255,0.16)');
      grad.addColorStop(1 - rim, 'rgba(170,228,255,0.42)');
      grad.addColorStop(1, 'rgba(255,255,255,0.75)');
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = Math.max(1, edgeW);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();

      // 一点点彩虹光泽（大泡泡多几道，缓慢流动）
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, sheenW);
      var drift = big ? sin(t * 0.8) * 0.06 : 0;
      ctx.strokeStyle = 'rgba(255,170,220,0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, r - sheenW * 3.2, PI * (0.15 + drift), PI * (0.45 + drift));
      ctx.stroke();
      ctx.strokeStyle = 'rgba(160,255,220,0.4)';
      ctx.beginPath();
      ctx.arc(0, 0, r - sheenW * 5, PI * (0.2 + drift), PI * (0.4 + drift));
      ctx.stroke();
      if (big) {
        ctx.strokeStyle = 'rgba(255,240,150,0.4)';
        ctx.beginPath();
        ctx.arc(0, 0, r - sheenW * 6.8, PI * (0.24 + drift), PI * (0.36 + drift));
        ctx.stroke();
        ctx.strokeStyle = 'rgba(190,170,255,0.4)';
        ctx.beginPath();
        ctx.arc(0, 0, r - sheenW * 3.2, PI * (0.62 - drift), PI * (0.8 - drift));
        ctx.stroke();
      }

      // 高光
      var hiR = r - hiW * 2.6;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, hiW);
      ctx.beginPath();
      ctx.arc(0, 0, hiR, PI * 1.12, PI * 1.38);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(cos(PI * 1.47) * hiR, sin(PI * 1.47) * hiR, Math.max(0.5, hiW * 0.62), 0, TAU);
      ctx.fill();
      if (big) {
        // 大泡泡：内侧再加一道淡淡的弧光和右下角的反光，避免显得空
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = Math.max(1, hiW * 0.55);
        ctx.beginPath();
        ctx.arc(0, 0, hiR - hiW * 1.6, PI * 1.16, PI * 1.32);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = Math.max(1, hiW * 0.7);
        ctx.beginPath();
        ctx.arc(0, 0, hiR, PI * 0.08, PI * 0.2);
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  function drawStar(ctx, x, y, r, rotation, alpha) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.3)) return;
    alpha = clamp(num(alpha, 1), 0, 1);
    if (alpha <= 0) return;
    ctx.save();
    try {
      ctx.globalAlpha *= alpha;
      ctx.translate(num(x, 0), num(y, 0));
      ctx.rotate(num(rotation, 0));
      // 圆角靠粗的圆头描边撑出来，所以路径本身略小于 r
      var ro = r * 0.84;
      var ri = r * 0.44;
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = -PI / 2 + i * PI / 5;
        var rad = (i % 2 === 0) ? ro : ri;
        if (i === 0) ctx.moveTo(cos(a) * rad, sin(a) * rad);
        else ctx.lineTo(cos(a) * rad, sin(a) * rad);
      }
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = r * 0.32;
      ctx.strokeStyle = '#e8930c';
      ctx.stroke();
      ctx.fillStyle = '#ffd93d';
      ctx.fill();
      ctx.lineWidth = r * 0.16;
      ctx.strokeStyle = '#ffd93d';
      ctx.stroke();
      // 高光
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.2, -r * 0.24, r * 0.17, r * 0.09, -0.6, 0, TAU);
      ctx.fill();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  // 四角星路径（不 save/restore，由调用者负责）
  function sparklePath(g, x, y, r) {
    var k = r * 0.2;
    g.beginPath();
    g.moveTo(x, y - r);
    g.quadraticCurveTo(x + k, y - k, x + r, y);
    g.quadraticCurveTo(x + k, y + k, x, y + r);
    g.quadraticCurveTo(x - k, y + k, x - r, y);
    g.quadraticCurveTo(x - k, y - k, x, y - r);
    g.closePath();
  }

  function drawSparkle(ctx, x, y, r, color, alpha) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.2)) return;
    alpha = clamp(num(alpha, 1), 0, 1);
    if (alpha <= 0) return;
    x = num(x, 0);
    y = num(y, 0);
    ctx.save();
    try {
      ctx.globalAlpha *= alpha;
      sparklePath(ctx, x, y, r);
      ctx.fillStyle = (typeof color === 'string' && color) ? color : '#fff6a8';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.24, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── 小贝壳发射器 ───────────── */

  function shellPath(g, R) {
    var a0 = PI * 1.08;
    var step = PI * 0.84 / 5;
    g.beginPath();
    g.moveTo(0, R * 0.88);
    g.quadraticCurveTo(-R * 1.08, R * 0.6, cos(a0) * R, sin(a0) * R);
    for (var i = 0; i < 5; i++) {
      var am = a0 + (i + 0.5) * step;
      var a1 = a0 + (i + 1) * step;
      g.quadraticCurveTo(cos(am) * R * 1.2, sin(am) * R * 1.2, cos(a1) * R, sin(a1) * R);
    }
    g.quadraticCurveTo(R * 1.08, R * 0.6, 0, R * 0.88);
    g.closePath();
  }

  function drawLauncher(ctx, x, y, angle, t, recoil) {
    if (!ctx) return;
    x = num(x, 0);
    y = num(y, 0);
    angle = num(angle, -PI / 2);
    t = num(t, 0);
    recoil = clamp(num(recoil, 0), 0, 1);
    ctx.save();
    try {
      var s = viewScale();
      var R = 54 * s;
      var lw = Math.max(1.5, 3.4 * s);
      var shell = '#ff9ec4';
      var shellLine = '#b8527f';
      var i;

      ctx.translate(x, y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 沙堆底座（不随瞄准转动）
      ctx.beginPath();
      ctx.ellipse(0, R * 1.0, R * 1.3, R * 0.4, 0, 0, TAU);
      ctx.fillStyle = '#f7d488';
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = '#d6a658';
      ctx.stroke();

      // 身体朝瞄准方向倾斜；后坐时沿反方向缩一下
      var a = angle + PI / 2;
      a = Math.atan2(sin(a), cos(a));
      var lean = a * 0.45;
      ctx.translate(-cos(angle) * recoil * R * 0.2, -sin(angle) * recoil * R * 0.2);
      ctx.rotate(lean);
      var breath = sin(t * 2.2) * 0.02;
      ctx.scale(1 + recoil * 0.1 + breath, 1 - recoil * 0.12 - breath);

      // 铰合部的小耳朵
      ctx.beginPath();
      ctx.moveTo(-R * 0.46, R * 0.7);
      ctx.lineTo(R * 0.46, R * 0.7);
      ctx.lineTo(R * 0.3, R * 0.98);
      ctx.lineTo(-R * 0.3, R * 0.98);
      ctx.closePath();
      ctx.fillStyle = '#f07fae';
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = shellLine;
      ctx.stroke();

      // 扇形贝壳
      shellPath(ctx, R);
      ctx.fillStyle = shell;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.ellipse(0, R * 0.75, R * 0.9, R * 0.42, 0, 0, TAU);
      ctx.fillStyle = '#ffc4dc';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(-R * 0.42, -R * 0.62, R * 0.3, R * 0.1, -0.5, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fill();
      ctx.restore();
      // 贝壳纹路（只画在外圈，不挡住脸）
      ctx.beginPath();
      for (i = 1; i < 5; i++) {
        var ra = PI * 1.08 + i * (PI * 0.84 / 5);
        ctx.moveTo(cos(ra) * R * 0.74, sin(ra) * R * 0.74);
        ctx.lineTo(cos(ra) * R * 0.97, sin(ra) * R * 0.97);
      }
      ctx.lineWidth = lw * 0.9;
      ctx.strokeStyle = '#e77aa8';
      ctx.stroke();
      shellPath(ctx, R);
      ctx.lineWidth = lw;
      ctx.strokeStyle = shellLine;
      ctx.stroke();

      // 眼睛：瞳孔看向瞄准方向
      var la = angle - lean;
      var lx = cos(la);
      var ly = sin(la);
      var er = R * 0.22;
      var blink = ((t % 4.2) + 4.2) % 4.2 < 0.14;
      for (i = -1; i <= 1; i += 2) {
        var ex = i * R * 0.37;
        var ey = -R * 0.12;
        if (recoil > 0.35) {
          // 发射瞬间开心地眯眼
          ctx.beginPath();
          ctx.arc(ex, ey + er * 0.3, er * 0.78, PI * 1.12, PI * 1.88);
          ctx.lineWidth = Math.max(lw, er * 0.3);
          ctx.strokeStyle = INK;
          ctx.stroke();
        } else if (blink) {
          ctx.beginPath();
          ctx.arc(ex, ey - er * 0.4, er * 0.78, PI * 0.15, PI * 0.85);
          ctx.lineWidth = Math.max(lw * 0.9, er * 0.26);
          ctx.strokeStyle = INK;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(ex, ey, er, 0, TAU);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = lw * 0.8;
          ctx.strokeStyle = INK;
          ctx.stroke();
          var px = ex + lx * er * 0.28;
          var py = ey + ly * er * 0.28;
          ctx.beginPath();
          ctx.arc(px, py, er * 0.62, 0, TAU);
          ctx.fillStyle = INK;
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px - er * 0.2, py - er * 0.24, er * 0.24, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px + er * 0.22, py + er * 0.22, er * 0.1, 0, TAU);
          ctx.fill();
        }
        // 腮红
        ctx.beginPath();
        ctx.ellipse(i * R * 0.62, R * 0.2, R * 0.13, R * 0.085, 0, 0, TAU);
        ctx.fillStyle = CHEEK;
        ctx.fill();
      }

      // 嘴：平时微笑，发射时张成圆圆的 O 形吹泡泡
      if (recoil > 0.04) {
        ctx.beginPath();
        ctx.ellipse(0, R * 0.34, R * (0.11 + 0.09 * recoil), R * (0.07 + 0.2 * recoil), 0, 0, TAU);
        ctx.fillStyle = MOUTH_IN;
        ctx.fill();
        ctx.lineWidth = lw * 0.8;
        ctx.strokeStyle = INK;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(0, R * 0.22, R * 0.15, PI * 0.14, PI * 0.86);
        ctx.lineWidth = lw * 0.9;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── 背景 ───────────── */

  var bg = null; // { w, h, sc, layer, sandTop, s, weeds, bubbles, beams, beamCtx, beamGrad }

  var WEED_COLORS = ['#3ecf8e', '#2fb67a', '#7bdc6a', '#25a59a'];
  var CORAL_COLORS = ['#ff7fa0', '#ff9d5c', '#b58cff', '#ffd166', '#ff6f91'];

  function sandY(xf, sandTop, s, layer) {
    // xf: 0~1 横向比例；layer 0 = 远处沙丘, 1 = 近处沙丘
    if (layer === 0) return sandTop - 16 * s + sin(xf * TAU * 1.3 + 0.8) * 12 * s;
    return sandTop + 6 * s + sin(xf * TAU * 1.9 + 2.4) * 9 * s + sin(xf * TAU * 4.1) * 3 * s;
  }

  function coralBranch(g, x, y, ang, len, depth, rnd) {
    var x2 = x + cos(ang) * len;
    var y2 = y + sin(ang) * len;
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    if (depth <= 0) return;
    var spread = 0.42 + rnd() * 0.25;
    coralBranch(g, x2, y2, ang - spread, len * 0.68, depth - 1, rnd);
    coralBranch(g, x2, y2, ang + spread * (0.7 + rnd() * 0.5), len * 0.68, depth - 1, rnd);
  }

  function paintCoral(g, kind, cx, baseY, hh, s, color, rnd) {
    var line = darken(color, 0.38);
    var lw = Math.max(1.5, 3 * s);
    var i;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (kind === 0) {
      // 树枝珊瑚
      g.beginPath();
      coralBranch(g, cx, baseY, -PI / 2 + (rnd() - 0.5) * 0.2, hh * 0.42, 3, rnd);
      g.lineWidth = hh * 0.13 + lw * 2;
      g.strokeStyle = line;
      g.stroke();
      g.lineWidth = hh * 0.13;
      g.strokeStyle = color;
      g.stroke();
    } else if (kind === 1) {
      // 圆球珊瑚
      var n = 6;
      for (i = 0; i < n; i++) {
        var f = i / (n - 1) - 0.5;
        var rr = hh * (0.2 + rnd() * 0.1);
        var bx = cx + f * hh * 1.0;
        var by = baseY - hh * 0.2 - (1 - f * f * 4) * hh * 0.32 - rnd() * hh * 0.08;
        g.beginPath();
        g.arc(bx, by, rr, 0, TAU);
        g.fillStyle = (i % 2) ? color : lighten(color, 0.18);
        g.fill();
        g.lineWidth = lw;
        g.strokeStyle = line;
        g.stroke();
        g.beginPath();
        g.arc(bx - rr * 0.3, by - rr * 0.35, rr * 0.2, 0, TAU);
        g.fillStyle = 'rgba(255,255,255,0.4)';
        g.fill();
      }
    } else {
      // 管状珊瑚
      for (i = 0; i < 4; i++) {
        var tx = cx + (i - 1.5) * hh * 0.24;
        var th = hh * (0.5 + rnd() * 0.45);
        var tw = hh * 0.19;
        g.beginPath();
        g.moveTo(tx, baseY);
        g.lineTo(tx + (i - 1.5) * hh * 0.05, baseY - th);
        g.lineWidth = tw + lw * 2;
        g.strokeStyle = line;
        g.stroke();
        g.lineWidth = tw;
        g.strokeStyle = (i % 2) ? lighten(color, 0.15) : color;
        g.stroke();
        g.beginPath();
        g.ellipse(tx + (i - 1.5) * hh * 0.05, baseY - th - tw * 0.1, tw * 0.3, tw * 0.2, 0, 0, TAU);
        g.fillStyle = line;
        g.fill();
      }
    }
  }

  function paintRock(g, cx, baseY, rw, rh, s) {
    g.beginPath();
    g.moveTo(cx - rw, baseY);
    g.bezierCurveTo(cx - rw, baseY - rh * 1.3, cx + rw * 0.9, baseY - rh * 1.4, cx + rw, baseY);
    g.closePath();
    g.fillStyle = '#8fa3dc';
    g.fill();
    g.lineWidth = Math.max(1.5, 3 * s);
    g.strokeStyle = '#5b6fb0';
    g.stroke();
    g.beginPath();
    g.ellipse(cx - rw * 0.3, baseY - rh * 0.65, rw * 0.3, rh * 0.14, -0.3, 0, TAU);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fill();
  }

  // 静态层：海水渐变、远山、沙地、石头、珊瑚（缓存到离屏 canvas）
  function paintStatic(g, w, h, s, sandTop) {
    var rnd = makeRand(20240607);
    var i, xf, n;

    var grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#8fe9ff');
    grad.addColorStop(0.3, '#4fcbf7');
    grad.addColorStop(0.7, '#2aa2e6');
    grad.addColorStop(1, '#1b7fd0');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    // 远处朦胧的海底山丘
    var step = Math.max(12, w / 48);
    var layerI;
    for (layerI = 0; layerI < 2; layerI++) {
      var baseH = sandTop - (layerI === 0 ? 70 : 30) * s;
      g.beginPath();
      g.moveTo(0, h);
      for (i = 0; i <= w + step; i += step) {
        xf = i / w;
        g.lineTo(i, baseH - Math.abs(sin(xf * TAU * (1.1 + layerI * 0.7) + layerI * 2 + 0.6)) * (60 - layerI * 20) * s);
      }
      g.lineTo(w, h);
      g.closePath();
      g.fillStyle = layerI === 0 ? 'rgba(20,110,190,0.28)' : 'rgba(18,100,180,0.3)';
      g.fill();
    }

    // 沙地（两层沙丘）
    for (layerI = 0; layerI < 2; layerI++) {
      g.beginPath();
      g.moveTo(0, h);
      for (i = 0; i <= w + step; i += step) {
        g.lineTo(i, sandY(i / w, sandTop, s, layerI));
      }
      g.lineTo(w, h);
      g.closePath();
      if (layerI === 0) {
        g.fillStyle = '#e8c27a';
      } else {
        var sg = g.createLinearGradient(0, sandTop, 0, h);
        sg.addColorStop(0, '#ffe7a8');
        sg.addColorStop(1, '#f5cf80');
        g.fillStyle = sg;
      }
      g.fill();
    }

    // 沙粒和小石子
    n = Math.round(clamp(w / (26 * s), 20, 90));
    g.fillStyle = 'rgba(214,166,88,0.55)';
    for (i = 0; i < n; i++) {
      var px = rnd() * w;
      var py = sandY(px / w, sandTop, s, 1) + (0.12 + rnd() * 0.85) * (h - sandTop);
      g.beginPath();
      g.arc(px, py, (1.5 + rnd() * 2.5) * s, 0, TAU);
      g.fill();
    }
    var pebbleColors = ['#ffb3c7', '#bfe3ff', '#ffffff', '#c9b6ff'];
    n = Math.round(clamp(w / (140 * s), 4, 12));
    for (i = 0; i < n; i++) {
      var qx = (i + 0.2 + rnd() * 0.6) / n * w;
      var qy = sandY(qx / w, sandTop, s, 1) + (0.3 + rnd() * 0.55) * (h - sandTop);
      g.beginPath();
      g.ellipse(qx, qy, (7 + rnd() * 5) * s, (4.5 + rnd() * 2.5) * s, rnd() * 0.6 - 0.3, 0, TAU);
      g.fillStyle = pebbleColors[i % pebbleColors.length];
      g.fill();
      g.lineWidth = Math.max(1, 2 * s);
      g.strokeStyle = 'rgba(160,120,70,0.55)';
      g.stroke();
    }

    // 石头 + 珊瑚丛：分布在两侧，中间留给小贝壳
    var spots = [0.07, 0.2, 0.8, 0.93];
    if (w / h > 1.25) { spots.push(0.33); spots.push(0.67); }
    for (i = 0; i < spots.length; i++) {
      var cxf = spots[i] + (rnd() - 0.5) * 0.04;
      var cx = cxf * w;
      var baseY = sandY(cxf, sandTop, s, 1) + (14 + rnd() * 14) * s;
      var hh = Math.min((95 + rnd() * 60) * s, h * 0.24);
      if (i % 2 === 0) {
        paintRock(g, cx + hh * 0.5, baseY + 4 * s, hh * 0.42, hh * 0.3, s);
      }
      paintCoral(g, i % 3, cx, baseY, hh, s, CORAL_COLORS[i % CORAL_COLORS.length], rnd);
      if (i % 2 === 1) {
        paintCoral(g, (i + 1) % 3, cx + hh * 0.62, baseY + 6 * s, hh * 0.6, s,
          CORAL_COLORS[(i + 2) % CORAL_COLORS.length], rnd);
      }
      // 根部盖一点沙
      g.beginPath();
      g.ellipse(cx + hh * 0.15, baseY + 6 * s, hh * 0.75, 10 * s, 0, 0, TAU);
      g.fillStyle = '#fbdc98';
      g.fill();
    }
  }

  function buildBackground(ctx, w, h) {
    var s = Math.min(w, h) / 720;
    if (!(s > 0)) s = 1;
    var sandH = clamp(h * 0.15, 70 * s, 150 * s);
    if (sandH > h * 0.3) sandH = h * 0.3;
    var sandTop = h - sandH;
    var rnd = makeRand(977);
    var i, j, n;

    var b = {
      w: w, h: h, s: s, sc: 1, sandTop: sandTop, layer: null,
      weeds: [], bubbles: [], beams: [], beamCtx: null, beamGrad: null
    };

    // 海草：按宽度决定丛数，避开正中间（发射器）
    n = Math.round(clamp(w / (150 * s), 4, 10));
    for (i = 0; i < n; i++) {
      var xf = (i + 0.25 + rnd() * 0.5) / n;
      var blades = 2 + (rnd() < 0.5 ? 1 : 0);
      if (xf > 0.4 && xf < 0.6) { rnd(); continue; }
      for (j = 0; j < blades; j++) {
        var bxf = xf + (j - (blades - 1) / 2) * 20 * s / w;
        b.weeds.push({
          x: bxf * w,
          y: sandY(bxf, sandTop, s, 1) + (22 + rnd() * 20) * s,
          hh: Math.min((95 + rnd() * 95) * s, h * 0.3),
          ph: rnd() * TAU,
          amp: (14 + rnd() * 12) * s,
          lean: (rnd() - 0.5) * 24 * s,
          wd: (9 + rnd() * 4) * s,
          color: WEED_COLORS[(i + j) % WEED_COLORS.length],
          line: darken(WEED_COLORS[(i + j) % WEED_COLORS.length], 0.35)
        });
      }
    }

    // 小气泡
    for (i = 0; i < 18; i++) {
      b.bubbles.push({
        xf: rnd(),
        sp: (16 + rnd() * 26) * s,
        r: (3 + rnd() * 6) * s,
        off: rnd() * (h + 60),
        ph: rnd() * TAU,
        wob: (5 + rnd() * 10) * s
      });
    }

    // 光束
    n = w / h > 1.1 ? 5 : 3;
    for (i = 0; i < n; i++) {
      b.beams.push({
        xf: (i + 0.3 + rnd() * 0.4) / n - 0.08,
        bw: (45 + rnd() * 50) * s,
        ph: rnd() * TAU
      });
    }

    // 静态层缓存（按当前变换缩放比例建，高清屏不糊）
    var sc = clamp(ctxScale(ctx), 0.5, 3);
    var cw = Math.ceil(w * sc);
    var ch = Math.ceil(h * sc);
    var maxDim = Math.max(cw, ch);
    if (maxDim > 4096) {
      sc = sc * 4096 / maxDim;
      cw = Math.ceil(w * sc);
      ch = Math.ceil(h * sc);
    }
    b.sc = sc;
    var layer = makeCanvas(cw, ch);
    if (layer) {
      try {
        layer.g.setTransform(sc, 0, 0, sc, 0, 0);
        paintStatic(layer.g, w, h, s, sandTop);
        b.layer = layer;
      } catch (e) {
        b.layer = null;
      }
    }
    return b;
  }

  function drawBackground(ctx, w, h, t) {
    if (!ctx) return;
    var v = Game.view || {};
    w = num(w, num(v.w, 0));
    h = num(h, num(v.h, 0));
    t = num(t, 0);
    if (!(w > 1) || !(h > 1)) return;
    if (w > 16384) w = 16384;
    if (h > 16384) h = 16384;

    ctx.save();
    try {
      var sc = clamp(ctxScale(ctx), 0.5, 3);
      if (!bg || bg.w !== w || bg.h !== h || Math.abs(bg.reqSc - sc) > 0.01) {
        bg = buildBackground(ctx, w, h);
        bg.reqSc = sc;
      }
      var b = bg;
      var s = b.s;
      var i, k;

      // 1) 静态层
      if (b.layer) {
        ctx.drawImage(b.layer.canvas, 0, 0, w, h);
      } else {
        ctx.save();
        paintStatic(ctx, w, h, s, b.sandTop);
        ctx.restore();
      }

      // 2) 缓慢摆动的光束
      if (b.beamCtx !== ctx || !b.beamGrad) {
        var bgGrad = ctx.createLinearGradient(0, 0, 0, h * 0.82);
        bgGrad.addColorStop(0, 'rgba(255,255,255,0.30)');
        bgGrad.addColorStop(0.6, 'rgba(255,255,255,0.10)');
        bgGrad.addColorStop(1, 'rgba(255,255,255,0)');
        b.beamGrad = bgGrad;
        b.beamCtx = ctx;
      }
      ctx.save();
      ctx.fillStyle = b.beamGrad;
      var baseAlpha = ctx.globalAlpha;
      var hb = h * 0.82;
      for (i = 0; i < b.beams.length; i++) {
        var bm = b.beams[i];
        var tx = bm.xf * w + sin(t * 0.3 + bm.ph) * w * 0.025;
        var bx = tx + hb * 0.28 + sin(t * 0.42 + bm.ph * 1.7) * w * 0.035;
        if (baseAlpha === baseAlpha) {
          ctx.globalAlpha = baseAlpha * (0.6 + 0.4 * sin(t * 0.5 + bm.ph * 2.3));
        }
        ctx.beginPath();
        ctx.moveTo(tx - bm.bw * 0.5, 0);
        ctx.lineTo(tx + bm.bw * 0.5, 0);
        ctx.lineTo(bx + bm.bw * 1.7, hb);
        ctx.lineTo(bx - bm.bw * 1.7, hb);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3) 摆动的海草
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      var olw = Math.max(1.5, 2.5 * s);
      for (i = 0; i < b.weeds.length; i++) {
        var wd = b.weeds[i];
        var SEG = 6;
        var lastX = wd.x;
        var lastY = wd.y;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        for (k = 1; k <= SEG; k++) {
          var f = k / SEG;
          var nx = wd.x + wd.lean * f + sin(t * 1.3 + wd.ph + k * 0.65) * wd.amp * f * f;
          var ny = wd.y - wd.hh * f;
          if (k < SEG) {
            ctx.quadraticCurveTo(lastX, lastY, (lastX + nx) / 2, (lastY + ny) / 2);
          } else {
            ctx.quadraticCurveTo(lastX, lastY, nx, ny);
          }
          lastX = nx;
          lastY = ny;
        }
        ctx.lineWidth = wd.wd + olw * 2;
        ctx.strokeStyle = wd.line;
        ctx.stroke();
        ctx.lineWidth = wd.wd;
        ctx.strokeStyle = wd.color;
        ctx.stroke();
      }

      // 4) 缓慢上升的小气泡（合并成一条路径，一次填充一次描边）
      var span = h + 60 * s;
      ctx.beginPath();
      for (i = 0; i < b.bubbles.length; i++) {
        var bb = b.bubbles[i];
        var trav = (t * bb.sp + bb.off) % span;
        if (trav < 0) trav += span;
        var by = h + 30 * s - trav;
        var bbx = bb.xf * w + sin(t * 0.9 + bb.ph) * bb.wob;
        ctx.moveTo(bbx + bb.r, by);
        ctx.arc(bbx, by, bb.r, 0, TAU);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fill();
      ctx.lineWidth = Math.max(1, 1.6 * s);
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.stroke();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── 导出 ───────────── */

  Game.Art = {
    drawBackground: drawBackground,
    drawFish: drawFish,
    drawBubble: drawBubble,
    drawLauncher: drawLauncher,
    drawStar: drawStar,
    drawSparkle: drawSparkle
  };
})();
