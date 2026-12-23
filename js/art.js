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
    if (HAT_REC && HAT_REC.e.length < 2) hatNote(g, ex, ey, er);   // v17：帽子要知道眼睛（头）在哪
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
    var tipR = 1.16;
    if (PUFF > 0) {
      // 鼓成球：整体变大（最多约 1.35 倍），刺竖得更长；描边按比例收细，免得放大后变粗
      g.scale(1 + 0.35 * PUFF, 1 + 0.35 * PUFF);
      LW = LW / (1 + 0.35 * PUFF);
      tipR = 1.16 + 0.14 * PUFF;
    }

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
      g.lineTo(cos(a) * tipR, sin(a) * tipR);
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

    if (PUFF > 0) {
      var ck = 1 + PUFF * 0.9;
      if (PUFF > 0.5 && st !== 2 && !P.sil) {
        // 憋气：眼睛挤成 > <
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(0.02, -0.33); g.lineTo(0.26, -0.2); g.lineTo(0.02, -0.07);
        g.moveTo(0.76, -0.31); g.lineTo(0.54, -0.2); g.lineTo(0.76, -0.09);
        strokeOnly(g, INK, Math.max(LW, 0.06));
      } else {
        eye(g, P, 0.14, -0.2, 0.23, st, 1);
        eye(g, P, 0.64, -0.2, 0.2, st, 1);
      }
      cheek(g, P, -0.08, 0.14, 0.12 * ck, 0.08 * ck);
      cheek(g, P, 0.8, 0.1, 0.09 * ck, 0.07 * ck);
      if (!P.sil) {
        if (st === 2) {
          mouth(g, P, 0.42, 0.2, 0.12, 2);
        } else {
          // 抿紧的小嘴
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(0.33, 0.25);
          g.quadraticCurveTo(0.375, 0.19, 0.42, 0.25);
          g.quadraticCurveTo(0.465, 0.31, 0.51, 0.25);
          strokeOnly(g, INK, LW * 0.9);
        }
      }
      return;
    }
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

  /* ───────────── v12：大鱼吃小鱼——张嘴（bite）与吃撑（full） ───────────── */

  // 由 drawFish 按 opts.bite / opts.full 设置（0~1）；为 0 时七种捕食者走原来的画法，逐像素不变
  var BITE = 0;
  var FULL = 0;

  // 捕食者的眼睛状态：张嘴时睁大盯着前方；吃撑了满足地眯眼；否则照旧
  function predEye(st) {
    if (BITE > 0.3) return 0;
    if (FULL >= 0.8) return 2;
    return st;
  }

  // 吃撑的肚子：从身体下缘向外鼓出的半个椭圆。两端落在身体下缘以内（比最低点高 drop），
  // 所以和身体连成一体；上沿藏在肚皮色里，只描下面这道弧的边。
  function bellyBulge(g, cx, yB, rx, depth, drop, fill, line) {
    var cy = yB - drop;
    var ry = depth * FULL + drop;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, PI);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, PI);
    g.lineCap = 'round';
    strokeOnly(g, line);
  }

  // 捕食者的嘴：bite 为 0 时就是原来的嘴；否则是越张越大的"啊——"，看得见嘴里和小舌头，
  // 鲨鱼类上沿有三颗圆钝的小白牙（滑稽贪吃，不凶）。吃撑时偶尔冒一个饱嗝泡泡。
  function predMouth(g, P, t, cx, cy, w, st, dx, dy, teeth) {
    if (!(BITE > 0)) {
      mouth(g, P, cx, cy, w, st);
      if (FULL > 0.9 && !P.sil) {
        var ph = ((t * 0.3) % 1 + 1) % 1;
        if (ph < 0.4) {
          var q = ph / 0.4;
          g.save();
          g.globalAlpha *= sin(q * PI);
          circ(g, cx + 0.06 + q * 0.08, cy - 0.08 - q * 0.42, 0.055 + 0.055 * q);
          g.fillStyle = 'rgba(205,240,255,0.55)';
          g.fill();
          strokeOnly(g, '#ffffff', LW * 0.6);
          g.restore();
        }
      }
      return;
    }
    if (P.sil) return;
    var mx = cx + dx * BITE;
    var my = cy + dy * BITE;
    var rx = w * (1 + 1.2 * BITE);
    var ry = w * (0.3 + 2.0 * BITE);
    ell(g, mx, my, rx, ry);
    g.fillStyle = MOUTH_IN;
    g.fill();
    g.save();
    g.clip();
    ell(g, mx, my + ry * 0.75, rx * 0.62, ry * 0.5);
    g.fillStyle = TONGUE;
    g.fill();
    if (teeth) {
      g.fillStyle = '#ffffff';
      for (var i = -1; i <= 1; i++) {
        circ(g, mx + i * rx * 0.46, my - ry * (0.98 - 0.16 * Math.abs(i)), rx * 0.27);
        g.fill();
      }
    }
    g.restore();
    ell(g, mx, my, rx, ry);
    strokeOnly(g, INK, LW * 0.8);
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
      if (BITE > 0) {
        // 张开触手要抱：外侧的触手抬起来往两边伸
        var ob = BITE * Math.abs(bx) / 0.6;
        g.quadraticCurveTo(bx * (1.3 + 0.7 * ob) + w1, 0.8 - 0.1 * ob, bx * (1.55 + 0.75 * ob) + w2, 1.12 - Math.abs(bx) * 0.35 - 0.75 * ob);
        continue;
      }
      g.quadraticCurveTo(bx * 1.3 + w1, 0.8, bx * 1.55 + w2, 1.12 - Math.abs(bx) * 0.35);
    }
    tube(g, 0.25, P.body, P.line);

    // 大脑袋
    g.save();
    var br = sin(t * 2.4) * 0.025;
    g.translate(0, -0.22);
    g.scale(1 + br, 1 - br);
    if (FULL > 0) g.scale(1 + 0.14 * FULL, 1 + 0.05 * FULL);   // 吃撑了：脑袋圆鼓鼓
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

    eye(g, P, -0.3, 0.02, 0.23 * (1 + 0.1 * BITE), predEye(st), 0.5);
    eye(g, P, 0.3, 0.02, 0.23 * (1 + 0.1 * BITE), predEye(st), 0.5);
    cheek(g, P, -0.6, 0.3, 0.13 * (1 + 0.4 * FULL), 0.09 * (1 + 0.4 * FULL));
    cheek(g, P, 0.6, 0.3, 0.13 * (1 + 0.4 * FULL), 0.09 * (1 + 0.4 * FULL));
    if (BITE > 0) predMouth(g, P, t, 0, 0.36, 0.085, st, 0, 0.06, false);
    else predMouth(g, P, t, 0, 0.34, 0.14, st, 0, 0, false);
    g.restore();
  }

  function drawShapeTurtle(g, P, t, st) {
    var skin = P.body2;
    var skinLine = P.line2;

    // 后脚蹼
    g.save();
    g.translate(-0.62, 0.3);
    if (TUCK > 0) { g.translate(0.4 * TUCK, -0.18 * TUCK); g.scale(1 - 0.6 * TUCK, 1 - 0.6 * TUCK); }
    g.rotate(0.5 + sin(t * 4 + 1) * 0.3);
    ell(g, -0.2, 0.1, 0.3, 0.15);
    fillStroke(g, skin, skinLine);
    g.restore();

    // 小尾巴
    if (TUCK > 0) { g.save(); g.translate(0.3 * TUCK, 0); }
    g.beginPath();
    g.moveTo(-0.85, 0.05);
    g.lineTo(-1.12, 0.2);
    g.lineTo(-0.85, 0.25);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, skin, skinLine);
    if (TUCK > 0) g.restore();

    // 脖子和头
    g.save();
    g.translate(0, sin(t * 2) * 0.03);
    if (TUCK > 0) g.translate(-0.62 * TUCK, 0.1 * TUCK);   // 头缩进壳里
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
    if (TUCK > 0) { g.translate(-0.1 * TUCK, -0.12 * TUCK); g.scale(1 - 0.9 * TUCK, 1 - 0.9 * TUCK); }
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
    if (FULL > 0) bellyBulge(g, 0.12, 0.5, 0.46, 0.3, 0.09, P.body2, P.line);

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

    eye(g, P, 0.7, -0.16, 0.18 * (1 + 0.12 * BITE), predEye(st), 1);
    cheek(g, P, 0.58, 0.12, 0.11 * (1 + 0.5 * FULL), 0.07 * (1 + 0.5 * FULL));
    predMouth(g, P, t, 0.88, 0.2, 0.13, st, -0.1, 0.12, true);   // 平时只有微笑；张嘴时是圆钝的小白牙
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
        if (BITE > 0) { lx += sgn * k * 0.09 * BITE; ly -= k * 0.03 * BITE; }   // 长触腕往两边伸出去要抱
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
      if (BITE > 0) {
        var qb = BITE * Math.abs(bx) / 0.42;
        g.quadraticCurveTo(
          bx * (1.2 + 0.5 * qb) + sin(t * 2 + i * 1.1) * 0.08, 0.78,
          bx * (1.35 + 0.8 * qb) + sin(t * 2 + i * 1.1 + 1.2) * 0.12, 1.02 - Math.abs(bx) * 0.3 + 0.02 * pulse - 0.22 * qb);
        continue;
      }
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
    if (FULL > 0) g.scale(1 + 0.2 * FULL, 1 + 0.03 * FULL);   // 吃撑了：外套膜圆鼓鼓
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

    eye(g, P, -0.27, 0.0, 0.2 * (1 + 0.1 * BITE), predEye(st), 0.5);
    eye(g, P, 0.27, 0.0, 0.2 * (1 + 0.1 * BITE), predEye(st), 0.5);
    cheek(g, P, -0.42, 0.28, 0.1 * (1 + 0.4 * FULL), 0.07 * (1 + 0.4 * FULL));
    cheek(g, P, 0.42, 0.28, 0.1 * (1 + 0.4 * FULL), 0.07 * (1 + 0.4 * FULL));
    if (BITE > 0) predMouth(g, P, t, 0, 0.32, 0.075, st, 0, 0.07, false);
    else predMouth(g, P, t, 0, 0.3, 0.12, st, 0, 0, false);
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

  /* ───────────── v3：更多小型生物 ───────────── */

  // 鲸类通用的尾鳍（两瓣），sc 为整体缩放
  function flukes(g, x, y, rot, sc, fill, line) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.scale(sc, sc);
    g.beginPath();
    g.moveTo(0.25, 0);
    g.quadraticCurveTo(-0.05, -0.1, -0.26, -0.44);
    g.quadraticCurveTo(-0.5, -0.2, -0.3, 0);
    g.quadraticCurveTo(-0.5, 0.2, -0.26, 0.44);
    g.quadraticCurveTo(-0.05, 0.1, 0.25, 0);
    g.closePath();
    fillStroke(g, fill, line, LW / sc);
    g.restore();
  }

  // 钳子（吃豆人形），调用前自行 translate/rotate/scale
  function clawShape(g, rad, open, fill, line) {
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, rad, -PI / 2 + open, -PI / 2 - open + TAU);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, fill, line);
  }

  function drawShapeClown(g, P, t, st) {
    fishTail(g, t, P.body, P.line);
    // 圆圆的背鳍、腹鳍
    circ(g, -0.22, -0.66, 0.23);
    fillStroke(g, P.body, P.line);
    circ(g, 0.2, -0.68, 0.18);
    fillStroke(g, P.body, P.line);
    circ(g, -0.1, 0.7, 0.18);
    fillStroke(g, P.body, P.line);

    ell(g, 0.08, 0, 0.95, 0.76);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    // 白色宽条纹带深色细边
    g.fillStyle = P.line;
    ell(g, 0.1, 0, 0.15, 0.95); g.fill();
    ell(g, -0.45, 0, 0.14, 0.95); g.fill();
    ell(g, -0.9, 0, 0.11, 0.6); g.fill();
    g.fillStyle = P.body2;
    ell(g, 0.1, 0, 0.1, 0.95); g.fill();
    ell(g, -0.45, 0, 0.09, 0.95); g.fill();
    ell(g, -0.9, 0, 0.065, 0.6); g.fill();
    shine(g, P, 0.5, -0.52, 0.22, 0.07, 0.25);
    g.restore();
    ell(g, 0.08, 0, 0.95, 0.76);
    strokeOnly(g, P.line);

    fishSideFin(g, t, P.body, P.line);
    fishFace(g, P, st);
  }

  function drawShapeShrimp(g, P, t, st) {
    var flex = 1 + 0.07 * sin(t * 5);
    var i, a, k;

    // 扇形尾
    a = 0.55 + 5 * 0.52 * flex;
    g.save();
    g.translate(cos(a) * 0.62, 0.2 - sin(a) * 0.62);
    for (k = -1; k <= 1; k++) {
      g.save();
      g.rotate(PI / 2 - 0.5 + k * 0.5);
      ell(g, 0.3, 0, 0.22, 0.1);
      fillStroke(g, P.body2, P.line);
      g.restore();
    }
    g.restore();

    // 小腿
    g.beginPath();
    for (i = 1; i <= 3; i++) {
      a = 0.55 + i * 0.52 * flex;
      var lx = cos(a) * 0.62;
      var ly = 0.2 - sin(a) * 0.62 + 0.25;
      g.moveTo(lx, ly);
      g.lineTo(lx + 0.06 + sin(t * 10 + i * 1.5) * 0.07, ly + 0.36);
    }
    tube(g, 0.07, P.shade, P.line);

    // 长须
    var aw = sin(t * 3) * 0.06;
    g.beginPath();
    g.moveTo(0.82, -0.32);
    g.quadraticCurveTo(1.25, -0.9 + aw, 0.5, -1.22 + aw);
    g.moveTo(0.9, -0.22);
    g.quadraticCurveTo(1.48, -0.6 - aw, 1.1, -1.08 - aw);
    g.lineCap = 'round';
    strokeOnly(g, P.line, LW * 0.8);

    // 额角
    g.beginPath();
    g.moveTo(0.78, -0.38);
    g.lineTo(1.14, -0.42);
    g.lineTo(0.92, -0.14);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, P.shade, P.line);

    // 弯曲分节的身体（从尾到头叠画）
    for (i = 5; i >= 1; i--) {
      a = 0.55 + i * 0.52 * flex;
      circ(g, cos(a) * 0.62, 0.2 - sin(a) * 0.62, 0.42 - i * 0.04);
      fillStroke(g, (i % 2) ? P.body : P.light, P.line);
    }
    circ(g, 0.55, -0.05, 0.44);
    fillStroke(g, P.body, P.line);
    shine(g, P, 0.42, -0.34, 0.16, 0.06, -0.3);

    eye(g, P, 0.68, -0.12, 0.2, st, 1);
    cheek(g, P, 0.54, 0.16, 0.1, 0.07);
    mouth(g, P, 0.82, 0.13, 0.08, st);
  }

  function angelBody(g) {
    g.beginPath();
    g.moveTo(0.9, 0.02);
    g.quadraticCurveTo(0.45, -0.7, -0.3, -0.55);
    g.quadraticCurveTo(-0.75, -0.25, -0.7, 0);
    g.quadraticCurveTo(-0.75, 0.25, -0.3, 0.55);
    g.quadraticCurveTo(0.45, 0.7, 0.9, 0.02);
    g.closePath();
  }

  function drawShapeAngel(g, P, t, st) {
    var sw = sin(t * 3) * 0.06;
    var sgn;
    fishTail(g, t, P.shade, P.line);

    // 上下两片长鳍
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.beginPath();
      g.moveTo(0.22, sgn * 0.48);
      g.quadraticCurveTo(-0.2, sgn * 1.2, -0.82 + sw * sgn, sgn * 1.32);
      g.quadraticCurveTo(-0.5, sgn * 0.8, -0.52, sgn * 0.38);
      g.closePath();
      fillStroke(g, P.shade, P.line);
    }

    angelBody(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = P.body2;
    ell(g, 0.12, 0, 0.085, 1); g.fill();
    ell(g, -0.3, 0, 0.085, 1); g.fill();
    ell(g, -0.66, 0, 0.06, 1); g.fill();
    shine(g, P, 0.42, -0.36, 0.2, 0.06, 0.6);
    g.restore();
    angelBody(g);
    strokeOnly(g, P.line);

    eye(g, P, 0.5, -0.08, 0.2, st, 1);
    cheek(g, P, 0.42, 0.2, 0.09, 0.06);
    mouth(g, P, 0.7, 0.1, 0.075, st);
  }

  function drawShapeSnail(g, P, t, st) {
    var str = sin(t * 2.5) * 0.04;
    var k;
    var hx = 0.87 + str;
    var wob = sin(t * 3) * 0.04;

    if (TUCK > 0) {
      // 缩进壳里：身体、头、触角都往壳口收，最后只剩一对眼睛露在壳边
      var q = 1 - TUCK;
      hx = 0.42 + (0.45 + str) * q;
      wob *= q;
      g.beginPath();
      g.moveTo(-0.3 - (0.58 + str) * q, 0.83);
      g.lineTo(hx - 0.37, 0.83);
      g.quadraticCurveTo(hx, 0.83, hx, 0.42 + 0.2 * TUCK);
      tube(g, 0.34, P.body2, P.line2);
      g.beginPath();
      g.moveTo(hx - 0.12, 0.15 + 0.3 * TUCK);
      g.lineTo(hx - 0.2 * q + wob, -0.3 + 0.62 * TUCK);
      g.moveTo(hx + 0.12, 0.15 + 0.3 * TUCK);
      g.lineTo(hx + 0.22 + wob, -0.28 + 0.62 * TUCK);
      tube(g, 0.09, P.body2, P.line2);
      circ(g, hx, 0.32 + 0.14 * TUCK, 0.3 - 0.06 * TUCK);
      fillStroke(g, P.body2, P.line2);
    } else {
    // 软软的身体贴着地面
    g.beginPath();
    g.moveTo(-0.88 - str, 0.83);
    g.lineTo(0.5, 0.83);
    g.quadraticCurveTo(0.87 + str, 0.83, 0.87 + str, 0.42);
    tube(g, 0.34, P.body2, P.line2);

    // 触角
    g.beginPath();
    g.moveTo(hx - 0.12, 0.15);
    g.lineTo(hx - 0.2 + wob, -0.3);
    g.moveTo(hx + 0.12, 0.15);
    g.lineTo(hx + 0.22 + wob, -0.28);
    tube(g, 0.09, P.body2, P.line2);

    // 头
    circ(g, hx, 0.32, 0.3);
    fillStroke(g, P.body2, P.line2);
    }

    // 螺旋壳
    circ(g, -0.15, 0.08, 0.78);
    fillStroke(g, P.body, P.line);
    g.beginPath();
    for (k = 0; k <= 26; k++) {
      var a = k * 0.5 + 1.2;
      var rad = 0.6 - k * 0.02;
      if (k === 0) g.moveTo(-0.15 + cos(a) * rad, 0.08 + sin(a) * rad);
      else g.lineTo(-0.15 + cos(a) * rad, 0.08 + sin(a) * rad);
    }
    g.lineCap = 'round';
    g.lineJoin = 'round';
    strokeOnly(g, P.line, LW * 0.9);
    shine(g, P, -0.45, -0.42, 0.22, 0.07, -0.6);

    if (TUCK > 0) {
      eye(g, P, hx - 0.2 * (1 - TUCK) + wob, -0.36 + 0.62 * TUCK, 0.15, st, 0.6);
      eye(g, P, hx + 0.22 + wob, -0.34 + 0.62 * TUCK, 0.15, st, 0.6);
      if (TUCK < 0.45) {
        cheek(g, P, hx - 0.14, 0.4 + 0.14 * TUCK, 0.08, 0.05);
        mouth(g, P, hx + 0.06, 0.4 + 0.14 * TUCK, 0.08, st);
      }
      return;
    }
    eye(g, P, hx - 0.2 + wob, -0.36, 0.15, st, 0.6);
    eye(g, P, hx + 0.22 + wob, -0.34, 0.15, st, 0.6);
    cheek(g, P, hx - 0.14, 0.4, 0.08, 0.05);
    mouth(g, P, hx + 0.06, 0.4, 0.08, st);
  }

  function drawShapeHermit(g, P, t, st) {
    var i;
    g.translate(0, Math.abs(sin(t * 5)) * -0.03);

    // 背上的螺壳（三圈，越往后越小）
    circ(g, -0.74, -0.98, 0.22);
    fillStroke(g, P.body2, P.line2);
    circ(g, -0.56, -0.6, 0.42);
    fillStroke(g, P.body2, P.line2);
    circ(g, -0.25, 0.0, 0.7);
    fillStroke(g, P.body2, P.line2);
    g.beginPath();
    g.arc(-0.25, 0.0, 0.48, PI * 1.05, PI * 1.75);
    g.moveTo(-0.56 + cos(PI * 1.1) * 0.24, -0.6 + sin(PI * 1.1) * 0.24);
    g.arc(-0.56, -0.6, 0.24, PI * 1.1, PI * 1.7);
    g.lineCap = 'round';
    strokeOnly(g, P.shade2, LW);
    shine(g, P, -0.5, 0.3, 0.08, 0.2, 0.3);

    if (TUCK > 0) {
      // 缩进壳里：壳口露出一个深色的洞，身体、腿、钳子朝洞里缩小，只剩一对眼睛留在洞口
      ell(g, 0.36, 0.36, 0.24 + 0.08 * TUCK, 0.3, 0.2);
      fillStroke(g, P.line2, P.line2);
      g.save();
      g.translate(0.34, 0.4);
      g.scale(1 - 0.88 * TUCK, 1 - 0.88 * TUCK);
      g.translate(-0.34, -0.4);
    }
    // 腿
    g.beginPath();
    for (i = 0; i < 3; i++) {
      var wg = sin(t * 9 + i * 2.1) * 0.06;
      g.moveTo(0.25 + i * 0.22, 0.7);
      g.lineTo(0.2 + i * 0.3 + wg, 0.96);
    }
    // 眼柄
    g.moveTo(0.4, 0.2); g.lineTo(0.38, -0.12);
    g.moveTo(0.7, 0.2); g.lineTo(0.76, -0.1);
    tube(g, 0.11, P.shade, P.line);

    // 身体
    ell(g, 0.5, 0.48, 0.5, 0.38);
    fillStroke(g, P.body, P.line);

    // 一大一小两只钳子
    g.save();
    g.translate(1.04, 0.58);
    g.rotate(0.9 + sin(t * 3) * 0.2);
    clawShape(g, 0.25, (st === 2 ? 0.5 : 0.3) + 0.1 * sin(t * 5), P.body, P.line);
    g.restore();
    g.save();
    g.translate(0.12, 0.84);
    g.rotate(1.2 + sin(t * 3 + 1) * 0.2);
    clawShape(g, 0.17, 0.3, P.body, P.line);
    g.restore();

    if (TUCK > 0) {
      if (TUCK < 0.4) {
        cheek(g, P, 0.26, 0.5, 0.09, 0.06);
        cheek(g, P, 0.8, 0.5, 0.09, 0.06);
        mouth(g, P, 0.54, 0.52, 0.12, st);
      }
      g.restore();
      eye(g, P, 0.38 - 0.14 * TUCK, -0.2 + 0.52 * TUCK, 0.18 - 0.04 * TUCK, st, 0.6);
      eye(g, P, 0.76 - 0.24 * TUCK, -0.18 + 0.54 * TUCK, 0.18 - 0.04 * TUCK, st, 0.6);
      return;
    }
    eye(g, P, 0.38, -0.2, 0.18, st, 0.6);
    eye(g, P, 0.76, -0.18, 0.18, st, 0.6);
    cheek(g, P, 0.26, 0.5, 0.09, 0.06);
    cheek(g, P, 0.8, 0.5, 0.09, 0.06);
    mouth(g, P, 0.54, 0.52, 0.12, st);
  }

  function drawShapeLobster(g, P, t, st) {
    var i, k;
    var curl = sin(t * 2.5) * 0.04;

    // 长须
    g.beginPath();
    g.moveTo(0.7, -0.12);
    g.quadraticCurveTo(0.9, -1.1, -0.05, -1.15 + curl);
    g.moveTo(0.8, -0.1);
    g.quadraticCurveTo(1.3, -0.95, 0.5, -1.25 - curl);
    g.lineCap = 'round';
    strokeOnly(g, P.line, LW * 0.8);

    // 尾扇
    g.save();
    g.translate(-1.0, 0.56 + curl * 2);
    for (k = -1; k <= 1; k++) {
      g.save();
      g.rotate(PI + k * 0.55);
      ell(g, 0.16, 0, 0.2, 0.09);
      fillStroke(g, P.body2, P.line);
      g.restore();
    }
    g.restore();

    // 后面那只大钳
    g.beginPath();
    g.moveTo(0.3, 0.0);
    g.lineTo(0.42, -0.5);
    tube(g, 0.14, P.shade, P.line);
    g.save();
    g.translate(0.44, -0.7);
    g.rotate(-0.1 + sin(t * 2.5 + 1) * 0.15);
    g.scale(0.85, 1.15);
    clawShape(g, 0.25, (st === 2 ? 0.5 : 0.28) + 0.08 * sin(t * 4), P.shade, P.line);
    g.restore();

    // 小腿
    g.beginPath();
    for (i = 0; i < 4; i++) {
      g.moveTo(-0.15 + i * 0.22, 0.6);
      g.lineTo(-0.2 + i * 0.26 + sin(t * 9 + i * 2) * 0.06, 0.96);
    }
    tube(g, 0.1, P.shade, P.line);

    // 分节的尾
    for (i = 3; i >= 0; i--) {
      circ(g, -0.22 - i * 0.24, 0.36 + i * 0.05 + curl * i * 0.5, 0.38 - i * 0.055);
      fillStroke(g, (i % 2) ? P.light : P.body, P.line);
    }

    // 头胸
    ell(g, 0.3, 0.26, 0.62, 0.48);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.3, 0.76, 0.5, 0.26);
    g.fillStyle = P.body2;
    g.fill();
    shine(g, P, 0.1, -0.08, 0.26, 0.07, -0.2);
    g.restore();
    ell(g, 0.3, 0.26, 0.62, 0.48);
    strokeOnly(g, P.line);

    // 前面那只大钳
    g.beginPath();
    g.moveTo(0.72, 0.22);
    g.lineTo(1.0, -0.1);
    tube(g, 0.14, P.body, P.line);
    g.save();
    g.translate(1.06, -0.32);
    g.rotate(0.35 + sin(t * 2.5) * 0.15);
    g.scale(0.85, 1.15);
    clawShape(g, 0.28, (st === 2 ? 0.5 : 0.28) + 0.08 * sin(t * 4 + 1), P.body, P.line);
    g.restore();

    eye(g, P, 0.3, 0.1, 0.19, st, 1);
    eye(g, P, 0.66, 0.12, 0.17, st, 1);
    cheek(g, P, 0.1, 0.36, 0.09, 0.06);
    cheek(g, P, 0.8, 0.4, 0.07, 0.05);
    mouth(g, P, 0.5, 0.42, 0.11, st);
  }

  function eelPath(g, t, dy) {
    g.beginPath();
    for (var i = 0; i <= 12; i++) {
      var x = -1.2 + i * 0.16;
      var amp = 0.22 * clamp((0.75 - x) / 1.0, 0, 1);
      var y = sin(x * 4.2 - t * 4) * amp + dy;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
  }

  function drawShapeEel(g, P, t, st) {
    // 背鳍飘带
    eelPath(g, t, -0.2);
    tube(g, 0.12, P.shade, P.line);
    // 波浪形的身体
    eelPath(g, t, 0);
    tube(g, 0.4, P.body, P.line);
    // 肚皮浅色带
    eelPath(g, t, 0.1);
    g.lineWidth = 0.1;
    g.strokeStyle = P.body2;
    g.stroke();

    // 小胸鳍
    g.save();
    g.translate(0.52, 0.12);
    g.rotate(0.5 + sin(t * 5) * 0.3);
    ell(g, -0.12, 0.05, 0.16, 0.09);
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 圆圆的头
    circ(g, 0.8, 0, 0.36);
    fillStroke(g, P.body, P.line);
    shine(g, P, 0.7, -0.24, 0.14, 0.05, -0.2);

    eye(g, P, 0.86, -0.08, 0.17, st, 1);
    cheek(g, P, 0.74, 0.14, 0.08, 0.05);
    mouth(g, P, 0.98, 0.12, 0.07, st);
  }

  function drawShapeLantern(g, P, t, st) {
    fishTail(g, t, P.shade, P.line);

    // 小背鳍
    g.beginPath();
    g.moveTo(-0.5, -0.56);
    g.quadraticCurveTo(-0.45, -0.98, -0.05, -0.74);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 头顶的小钓竿和小灯
    var sway = sin(t * 2) * 0.06;
    var lx = 1.0 + sway;
    var ly = -0.8 + Math.abs(sway) * 0.5;
    g.beginPath();
    g.moveTo(0.3, -0.66);
    g.quadraticCurveTo(0.42, -1.3, lx, ly - 0.1);
    tube(g, 0.07, P.body, P.line);
    if (!P.sil) {
      var gl = 0.5 + 0.5 * sin(t * 2.5);
      g.save();
      g.fillStyle = P.body2;
      g.globalAlpha *= 0.16 + 0.12 * gl;
      circ(g, lx, ly, 0.34 + 0.05 * gl);
      g.fill();
      circ(g, lx, ly, 0.24 + 0.03 * gl);
      g.fill();
      g.restore();
    }
    circ(g, lx, ly, 0.15);
    fillStroke(g, P.body2, P.line2);
    if (!P.sil) {
      circ(g, lx - 0.05, ly - 0.05, 0.045);
      g.fillStyle = '#ffffff';
      g.fill();
    }

    // 圆身体
    circ(g, 0, 0.1, 0.85);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.1, 0.78, 0.85, 0.42);
    g.fillStyle = P.light;
    g.fill();
    // 身侧一排会发光的小圆点
    g.fillStyle = P.body2;
    circ(g, -0.5, 0.2, 0.07); g.fill();
    circ(g, -0.28, 0.34, 0.06); g.fill();
    circ(g, -0.06, 0.42, 0.05); g.fill();
    shine(g, P, -0.1, -0.5, 0.3, 0.08, -0.15);
    g.restore();
    circ(g, 0, 0.1, 0.85);
    strokeOnly(g, P.line);

    fishSideFin(g, t, P.shade, P.line);
    eye(g, P, 0.4, -0.05, 0.26, st, 1);
    cheek(g, P, 0.3, 0.36, 0.12, 0.08);
    mouth(g, P, 0.66, 0.32, 0.11, st);   // 只有微笑，不画牙
  }

  function drawShapePenguin(g, P, t, st) {
    var orange = pc(P, '#ff9f43');
    var orangeLine = pc(P, '#c96a12');
    var i;
    g.rotate(sin(t * 3) * 0.05);

    // 划水的小脚
    for (i = 0; i < 2; i++) {
      g.save();
      g.translate(-0.88, -0.08 + i * 0.26);
      g.rotate(sin(t * 8 + i * PI) * 0.35);
      ell(g, -0.2, 0, 0.22, 0.1);
      fillStroke(g, orange, orangeLine);
      g.restore();
    }

    // 嘴
    g.beginPath();
    g.moveTo(0.84, -0.16);
    g.quadraticCurveTo(1.3, -0.08, 1.32, 0.02);
    g.quadraticCurveTo(1.2, 0.12, 0.84, 0.16);
    g.closePath();
    fillStroke(g, orange, orangeLine);

    // 身体：黑背白肚
    ell(g, 0, 0, 0.95, 0.6);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = P.body2;
    ell(g, 0.2, 0.44, 0.95, 0.5); g.fill();
    ell(g, 0.66, 0.04, 0.34, 0.34); g.fill();
    g.restore();
    ell(g, 0, 0, 0.95, 0.6);
    strokeOnly(g, P.line);

    // 扑动的小翅膀
    g.save();
    g.translate(0.12, 0.26);
    g.rotate(-0.7 - sin(t * 8) * 0.45);
    ell(g, -0.32, 0, 0.36, 0.14);
    fillStroke(g, P.body, P.line);
    g.restore();

    eye(g, P, 0.62, -0.08, 0.19, st, 1);
    cheek(g, P, 0.52, 0.2, 0.1, 0.06);
    mouth(g, P, 0.8, 0.2, 0.07, st);
  }

  function drawShapeSeal(g, P, t, st) {
    var i, sgn;
    g.rotate(sin(t * 2.5) * 0.05);

    // 尾鳍
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.save();
      g.translate(-0.92, 0.14);
      g.rotate(sgn * (0.4 + sin(t * 5) * 0.2));
      ell(g, -0.24, 0, 0.26, 0.11);
      fillStroke(g, P.shade, P.line);
      g.restore();
    }

    // 圆滚滚的身体 + 头（先一起描边再一起填色，轮廓连成一体）
    ell(g, -0.08, 0.12, 0.95, 0.58);
    strokeOnly(g, P.line, LW * 2);
    circ(g, 0.7, -0.2, 0.48);
    strokeOnly(g, P.line, LW * 2);
    g.fillStyle = P.body;
    ell(g, -0.08, 0.12, 0.95, 0.58);
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.0, 0.66, 0.85, 0.32);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.shade;
    circ(g, -0.4, -0.2, 0.08); g.fill();
    circ(g, -0.62, -0.02, 0.06); g.fill();
    circ(g, -0.16, -0.3, 0.06); g.fill();
    g.restore();
    circ(g, 0.7, -0.2, 0.48);
    g.fillStyle = P.body;
    g.fill();
    shine(g, P, 0.55, -0.52, 0.18, 0.06, -0.3);
    if (FULL > 0) bellyBulge(g, -0.12, 0.7, 0.55, 0.26, 0.11, P.body2, P.line);

    // 前鳍
    g.save();
    g.translate(0.22, 0.5);
    g.rotate(-0.5 - sin(t * 4) * 0.3);
    ell(g, -0.22, 0, 0.3, 0.13);
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 口鼻和胡须
    ell(g, 0.8, -0.02, 0.24, 0.16);
    g.fillStyle = P.body2;
    g.fill();
    g.beginPath();
    for (i = -1; i <= 1; i++) {
      g.moveTo(0.98, -0.02 + i * 0.04);
      g.lineTo(1.3, -0.04 + i * 0.13);
      g.moveTo(0.62, -0.02 + i * 0.04);
      g.lineTo(0.34, -0.0 + i * 0.13);
    }
    g.lineCap = 'round';
    strokeOnly(g, pc(P, INK), LW * 0.5);
    if (!P.sil) {
      ell(g, 0.82, -0.1, 0.075, 0.05);
      g.fillStyle = INK;
      g.fill();
    }

    eye(g, P, 0.54, -0.32, 0.17 * (1 + 0.1 * BITE), predEye(st), 0.8);
    eye(g, P, 0.94, -0.32, 0.15 * (1 + 0.1 * BITE), predEye(st), 0.8);
    cheek(g, P, 0.42, -0.1, 0.08 * (1 + 0.5 * FULL), 0.05 * (1 + 0.5 * FULL));
    predMouth(g, P, t, 0.82, 0.02, 0.07, st, 0, 0.13, false);
  }

  function drawShapeSword(g, P, t, st) {
    // 月牙尾
    g.save();
    g.translate(-0.82, 0);
    g.rotate(sin(t * 9) * 0.3);
    g.beginPath();
    g.moveTo(0.15, 0);
    g.quadraticCurveTo(-0.1, -0.2, -0.45, -0.62);
    g.quadraticCurveTo(-0.3, -0.1, -0.22, 0);
    g.quadraticCurveTo(-0.3, 0.1, -0.45, 0.62);
    g.quadraticCurveTo(-0.1, 0.2, 0.15, 0);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 圆钝的长吻
    g.beginPath();
    g.moveTo(0.75, -0.03);
    g.lineTo(1.42, -0.07);
    tube(g, 0.1, P.shade, P.line);

    // 高高的背鳍
    g.beginPath();
    g.moveTo(0.38, -0.3);
    g.quadraticCurveTo(0.22, -1.0, -0.12, -1.06);
    g.quadraticCurveTo(-0.05, -0.6, -0.48, -0.3);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 修长的身体
    ell(g, 0, 0, 0.92, 0.4);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.1, 0.42, 0.95, 0.3);
    g.fillStyle = P.body2;
    g.fill();
    shine(g, P, 0.0, -0.26, 0.4, 0.05, 0);
    g.restore();
    ell(g, 0, 0, 0.92, 0.4);
    strokeOnly(g, P.line);
    if (FULL > 0) bellyBulge(g, -0.05, 0.4, 0.42, 0.26, 0.05, P.body2, P.line);

    // 胸鳍
    g.save();
    g.translate(0.2, 0.2);
    g.rotate(-0.6 + sin(t * 6) * 0.2);
    ell(g, -0.2, 0, 0.24, 0.08);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.5, -0.06, 0.17 * (1 + 0.1 * BITE), predEye(st), 1);
    cheek(g, P, 0.4, 0.14, 0.08 * (1 + 0.5 * FULL), 0.05 * (1 + 0.5 * FULL));
    predMouth(g, P, t, 0.72, 0.1, 0.07, st, 0.05, 0.09, false);
  }

  function dolphinBody(g) {
    g.beginPath();
    g.moveTo(-0.95, 0.15);
    g.bezierCurveTo(-0.5, -0.55, 0.45, -0.7, 0.85, -0.25);
    g.quadraticCurveTo(0.95, -0.12, 1.3, -0.02);
    g.quadraticCurveTo(1.4, 0.08, 1.28, 0.13);
    g.quadraticCurveTo(1.0, 0.17, 0.85, 0.24);
    g.bezierCurveTo(0.4, 0.52, -0.4, 0.47, -0.95, 0.15);
    g.closePath();
  }

  function drawShapeDolphin(g, P, t, st) {
    g.rotate(sin(t * 3) * 0.08);
    flukes(g, -0.92, 0.15, 0.25 + sin(t * 6) * 0.3, 0.9, P.shade, P.line);

    // 背鳍
    g.beginPath();
    g.moveTo(0.1, -0.5);
    g.quadraticCurveTo(-0.05, -0.98, -0.38, -1.0);
    g.quadraticCurveTo(-0.22, -0.7, -0.3, -0.44);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    dolphinBody(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.35, 0.5, 1.15, 0.3);
    g.fillStyle = P.body2;
    g.fill();
    shine(g, P, 0.2, -0.4, 0.4, 0.06, 0.08);
    g.restore();
    dolphinBody(g);
    strokeOnly(g, P.line);

    // 胸鳍
    g.save();
    g.translate(0.3, 0.3);
    g.rotate(-0.7 + sin(t * 4) * 0.2);
    ell(g, -0.22, 0, 0.28, 0.1);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.62, -0.12, 0.17, st, 1);
    cheek(g, P, 0.52, 0.1, 0.09, 0.06);
    if (!P.sil) {
      if (st === 2) {
        mouth(g, P, 0.98, 0.06, 0.09, 2);
      } else {
        g.beginPath();
        g.moveTo(1.24, 0.05);
        g.quadraticCurveTo(1.0, 0.14, 0.8, 0.04);
        g.lineCap = 'round';
        strokeOnly(g, INK, LW * 0.9);
      }
    }
  }

  function drawShapeGolden(g, P, t, st) {
    var i;
    // 飘逸的三瓣大尾巴
    g.save();
    g.translate(-0.72, 0);
    g.rotate(sin(t * 6) * 0.22);
    for (i = 0; i < 3; i++) {
      var wv = sin(t * 6 + i * 1.3) * 0.08;
      g.save();
      g.rotate((i - 1) * 0.6 + wv);
      g.beginPath();
      g.moveTo(0.14, 0);
      g.bezierCurveTo(-0.2, -0.3, -0.45, -0.25, -0.66, -0.06 + wv);
      g.quadraticCurveTo(-0.5, 0.05, -0.64, 0.18 + wv);
      g.bezierCurveTo(-0.42, 0.24, -0.2, 0.2, 0.14, 0);
      g.closePath();
      fillStroke(g, i === 1 ? P.body : P.light, P.line);
      g.restore();
    }
    g.restore();

    // 飘逸的背鳍和腹鳍
    var fw = sin(t * 4) * 0.07;
    g.beginPath();
    g.moveTo(0.42, -0.6);
    g.quadraticCurveTo(0.0, -1.28, -0.78, -1.05 + fw);
    g.quadraticCurveTo(-0.4, -0.82, -0.46, -0.5);
    g.closePath();
    fillStroke(g, P.light, P.line);
    g.beginPath();
    g.moveTo(0.2, 0.66);
    g.quadraticCurveTo(-0.05, 1.1, -0.6, 1.0 - fw);
    g.quadraticCurveTo(-0.3, 0.8, -0.34, 0.6);
    g.closePath();
    fillStroke(g, P.light, P.line);

    // 身体
    ell(g, 0.08, 0, 0.95, 0.76);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.2, 0.68, 0.95, 0.44);
    g.fillStyle = P.body2;
    g.fill();
    // 鳞片
    g.beginPath();
    for (i = 0; i < 8; i++) {
      var sx = -0.62 + (i % 4) * 0.24 + (i > 3 ? 0.12 : 0);
      var sy = -0.3 + (i > 3 ? 0.26 : 0);
      g.moveTo(sx + cos(-PI * 0.3) * 0.14, sy + sin(-PI * 0.3) * 0.14);
      g.arc(sx, sy, 0.14, -PI * 0.3, PI * 0.3);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.light, LW * 0.9);
    if (!P.sil) {
      // 两道流动的高光
      var s1 = ((t * 0.8) % 2.6) - 1.3;
      g.rotate(0.35);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(s1 - 0.1, -1.5, 0.2, 3);
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillRect(s1 - 0.3, -1.5, 0.08, 3);
    }
    g.restore();
    ell(g, 0.08, 0, 0.95, 0.76);
    strokeOnly(g, P.line);

    fishSideFin(g, t, P.light, P.line);
    fishFace(g, P, st);

    // 周围一闪一闪的小星光
    if (!P.sil) {
      for (i = 0; i < 4; i++) {
        var tw = 0.5 + 0.5 * sin(t * 4.5 + i * 1.7);
        g.save();
        g.globalAlpha *= 0.5 + 0.5 * tw;
        sparklePath(g, [-1.0, 0.8, -0.1, 1.15][i], [-0.75, -0.95, 1.2, 0.6][i], 0.07 + 0.1 * tw);
        g.fillStyle = (i % 2) ? '#ffffff' : '#fff3a0';
        g.fill();
        g.restore();
      }
    }
  }

  /* ───────────── v3：更多大家伙 ───────────── */

  function drawShapeBigTurtle(g, P, t, st) {
    var skin = P.body2;
    var skinLine = P.line2;
    var row = sin(t * 1.4);
    var i, sgn;
    g.rotate(sin(t * 0.9) * 0.03);

    // 远侧的大鳍肢（在壳后面，向上划）
    g.save();
    g.translate(0.38, -0.3);
    if (TUCK > 0) { g.translate(-0.15 * TUCK, 0.2 * TUCK); g.scale(1 - 0.85 * TUCK, 1 - 0.85 * TUCK); }
    g.rotate(0.35 - row * 0.4);
    ell(g, -0.12, -0.42, 0.19, 0.5, -0.3);
    fillStroke(g, P.shade2, skinLine);
    g.restore();

    // 后鳍和小尾巴
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.save();
      g.translate(-0.78, sgn * 0.22 - 0.05);
      if (TUCK > 0) { g.translate(0.4 * TUCK, -sgn * 0.1 * TUCK); g.scale(1 - 0.6 * TUCK, 1 - 0.6 * TUCK); }
      g.rotate(sgn * (-0.5 + sin(t * 1.4 + 1) * 0.2));
      ell(g, -0.24, 0, 0.28, 0.13);
      fillStroke(g, sgn < 0 ? P.shade2 : skin, skinLine);
      g.restore();
    }
    if (TUCK > 0) { g.save(); g.translate(0.3 * TUCK, 0); }
    g.beginPath();
    g.moveTo(-0.95, -0.1);
    g.lineTo(-1.2, -0.02);
    g.lineTo(-0.95, 0.06);
    g.closePath();
    fillStroke(g, skin, skinLine);
    if (TUCK > 0) g.restore();

    // 脖子和头
    g.save();
    g.translate(0, sin(t * 1.2) * 0.025);
    if (TUCK > 0) g.translate(-0.62 * TUCK, 0.03 * TUCK);   // 头缩进壳里
    g.beginPath();
    g.moveTo(0.65, -0.05);
    g.lineTo(0.95, -0.1);
    tube(g, 0.3, skin, skinLine);
    circ(g, 1.02, -0.12, 0.32);
    fillStroke(g, skin, skinLine);
    if (!P.sil) {
      g.fillStyle = P.shade2;
      circ(g, 0.86, -0.3, 0.05); g.fill();
      circ(g, 0.98, -0.36, 0.04); g.fill();
    }
    eye(g, P, 1.06, -0.17, 0.15, st, 1);
    cheek(g, P, 0.96, 0.02, 0.08, 0.05);
    mouth(g, P, 1.17, 0.0, 0.07, st);
    g.restore();

    // 又大又扁的壳：外圈裙边 + 内圈壳面
    ell(g, -0.1, -0.05, 0.92, 0.52);
    fillStroke(g, P.shade, P.line);
    ell(g, -0.1, -0.1, 0.76, 0.39);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    // 清晰的壳纹：中间一排盾片 + 向外放射的分隔线
    g.beginPath();
    g.moveTo(-0.9, -0.26); g.quadraticCurveTo(-0.1, -0.36, 0.7, -0.26);
    g.moveTo(-0.9, 0.06); g.quadraticCurveTo(-0.1, 0.16, 0.7, 0.06);
    for (i = 0; i < 4; i++) {
      var vx = -0.58 + i * 0.32;
      g.moveTo(vx, -0.3); g.lineTo(vx, 0.1);
      g.moveTo(vx, -0.3); g.lineTo(vx + (i - 1.5) * 0.12, -0.6);
      g.moveTo(vx, 0.1); g.lineTo(vx + (i - 1.5) * 0.12, 0.4);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.line, LW * 0.7);
    g.fillStyle = P.light;
    if (!P.sil) g.globalAlpha *= 0.5;
    for (i = 0; i < 3; i++) {
      ell(g, -0.42 + i * 0.32, -0.16, 0.09, 0.06);
      g.fill();
    }
    g.restore();
    shine(g, P, -0.35, -0.42, 0.3, 0.045, -0.12);
    ell(g, -0.1, -0.1, 0.76, 0.39);
    strokeOnly(g, P.line, LW * 0.8);

    // 近侧的大鳍肢（缓慢划水）
    g.save();
    g.translate(0.42, 0.2);
    if (TUCK > 0) { g.translate(-0.15 * TUCK, -0.15 * TUCK); g.scale(1 - 0.9 * TUCK, 1 - 0.9 * TUCK); }
    g.rotate(0.3 + row * 0.45);
    ell(g, -0.12, 0.45, 0.2, 0.55, 0.3);
    fillStroke(g, skin, skinLine);
    if (!P.sil) {
      g.fillStyle = P.shade2;
      circ(g, -0.14, 0.3, 0.05); g.fill();
      circ(g, -0.2, 0.52, 0.045); g.fill();
      circ(g, -0.24, 0.72, 0.04); g.fill();
    }
    g.restore();
  }

  function drawShapeNarwhal(g, P, t, st) {
    var i;
    g.rotate(sin(t * 1.1) * 0.03);
    flukes(g, -0.98, 0.05, sin(t * 2) * 0.25, 1, P.shade, P.line);

    // 螺旋纹长角（角尖圆钝）
    g.beginPath();
    g.moveTo(0.66, -0.34);
    g.lineTo(1.4, -0.72);
    g.quadraticCurveTo(1.47, -0.72, 1.44, -0.65);
    g.lineTo(0.76, -0.16);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, P.body2, P.line2);
    g.beginPath();
    for (i = 0; i < 4; i++) {
      var f = 0.2 + i * 0.2;
      var wd = 0.1 - f * 0.065;
      var ax = 0.71 + f * 0.71;
      var ay = -0.25 - f * 0.435;
      g.moveTo(ax - 0.02 - wd * 0.5, ay - wd);
      g.lineTo(ax + 0.02 + wd * 0.5, ay + wd);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.line2, LW * 0.6);

    // 圆润的身体
    ell(g, -0.1, 0.05, 0.95, 0.66);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.05, 0.72, 0.95, 0.42);
    g.fillStyle = P.body2;
    g.fill();
    // 背上的斑点
    g.fillStyle = P.shade;
    circ(g, -0.3, -0.36, 0.06); g.fill();
    circ(g, -0.52, -0.2, 0.05); g.fill();
    circ(g, -0.08, -0.44, 0.045); g.fill();
    circ(g, -0.7, -0.02, 0.04); g.fill();
    circ(g, -0.36, -0.12, 0.035); g.fill();
    shine(g, P, 0.15, -0.44, 0.36, 0.06, 0.1);
    g.restore();
    ell(g, -0.1, 0.05, 0.95, 0.66);
    strokeOnly(g, P.line);

    // 胸鳍
    g.save();
    g.translate(0.0, 0.4);
    g.rotate(0.45 + sin(t * 1.6) * 0.22);
    ell(g, -0.16, 0.1, 0.26, 0.11);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.48, -0.04, 0.17, st, 1);
    cheek(g, P, 0.4, 0.22, 0.1, 0.065);
    mouth(g, P, 0.68, 0.2, 0.12, st);
  }

  function orcaBody(g) {
    g.beginPath();
    g.moveTo(-1.0, 0.0);
    g.bezierCurveTo(-0.6, -0.6, 0.5, -0.72, 1.0, -0.3);
    g.bezierCurveTo(1.32, -0.02, 1.2, 0.38, 0.9, 0.45);
    g.bezierCurveTo(0.4, 0.66, -0.4, 0.5, -1.0, 0.1);
    g.closePath();
  }

  function drawShapeOrca(g, P, t, st) {
    g.rotate(sin(t * 1.0) * 0.03);
    flukes(g, -0.98, 0.04, sin(t * 2) * 0.24, 1, P.body, P.line);

    // 高高的背鳍（圆角）
    g.beginPath();
    g.moveTo(0.16, -0.54);
    g.quadraticCurveTo(0.06, -1.2, -0.2, -1.28);
    g.quadraticCurveTo(-0.12, -0.9, -0.34, -0.48);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, P.body, P.line);

    // 身体：黑背白肚
    orcaBody(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = P.body2;
    ell(g, 0.45, 0.64, 1.05, 0.36); g.fill();
    ell(g, 0.95, 0.32, 0.42, 0.3); g.fill();
    // 眼后白斑
    ell(g, 0.5, -0.2, 0.2, 0.095, -0.25); g.fill();
    // 背鳍后的灰色鞍斑
    g.fillStyle = P.light;
    ell(g, -0.42, -0.3, 0.2, 0.07, 0.25); g.fill();
    shine(g, P, 0.3, -0.5, 0.36, 0.05, 0.06);
    g.restore();
    orcaBody(g);
    strokeOnly(g, P.line);
    if (FULL > 0) bellyBulge(g, 0.15, 0.55, 0.45, 0.28, 0.1, P.body2, P.line);

    // 圆圆的胸鳍
    g.save();
    g.translate(0.3, 0.42);
    g.rotate(-0.55 + sin(t * 1.6) * 0.22);
    ell(g, -0.22, 0.0, 0.3, 0.13);
    fillStroke(g, P.body, P.line);
    g.restore();

    eye(g, P, 0.8, -0.1, 0.15 * (1 + 0.12 * BITE), predEye(st), 1);
    cheek(g, P, 0.72, 0.22, 0.09 * (1 + 0.5 * FULL), 0.06 * (1 + 0.5 * FULL));
    predMouth(g, P, t, 0.98, 0.2, 0.11, st, -0.08, 0.12, true);   // 平时只有微笑；张嘴时是圆钝的小白牙
  }

  /* ───────────── v9：翻车鱼 / 叶海龙 / 水晶水母 / 锤头鲨 ───────────── */

  // 摆动幅度系数：由 drawFish 按 opts.effort 设置（未传 effort 时为 1）。
  // 只调幅度不调频率，effort 忽大忽小时动画相位不会跳。
  var AMPF = 1;
  // v11：河豚鼓起的程度、缩进壳里的程度（0~1），由 drawFish 按 opts.puff / opts.tuck 设置；为 0 时各造型走原来的代码
  var PUFF = 0;
  var TUCK = 0;

  function drawShapeSunfish(g, P, t, st) {
    var sw = sin(t * 3) * 0.2 * AMPF;
    var i, sgn;
    g.rotate(sin(t * 1.3) * 0.04);

    // 身体后缘的波浪边（翻车鱼没有真正的尾巴）
    for (i = 0; i < 5; i++) {
      circ(g, -0.66 + Math.abs(i - 2) * 0.07, -0.4 + i * 0.2, 0.14);
      fillStroke(g, P.shade, P.line);
    }

    // 上下两片长鳍，一左一右地慢慢摆
    for (sgn = -1; sgn <= 1; sgn += 2) {
      g.save();
      g.translate(-0.3, sgn * 0.5);
      g.rotate(sgn * sw);
      g.beginPath();
      g.moveTo(0.26, sgn * -0.02);
      g.quadraticCurveTo(0.02, sgn * 0.66, -0.2, sgn * 0.8);
      g.quadraticCurveTo(-0.2, sgn * 0.4, -0.3, sgn * 0.02);
      g.closePath();
      fillStroke(g, P.shade, P.line);
      g.restore();
    }

    // 圆扁的身体
    ell(g, 0.1, 0, 0.82, 0.7);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.3, 0.6, 0.85, 0.42);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.light;
    circ(g, -0.3, -0.3, 0.08); g.fill();
    circ(g, -0.08, -0.46, 0.06); g.fill();
    circ(g, -0.46, -0.06, 0.06); g.fill();
    circ(g, -0.2, -0.08, 0.045); g.fill();
    shine(g, P, 0.3, -0.5, 0.3, 0.07, 0.2);
    g.restore();
    ell(g, 0.1, 0, 0.82, 0.7);
    strokeOnly(g, P.line);

    // 小胸鳍
    g.save();
    g.translate(0.02, 0.12);
    g.rotate(0.3 + sin(t * 4) * 0.3 * AMPF);
    ell(g, -0.14, 0, 0.17, 0.1);
    fillStroke(g, P.shade, P.line);
    g.restore();

    eye(g, P, 0.5, -0.14, 0.2, st, 1);
    cheek(g, P, 0.42, 0.14, 0.1, 0.07);
    if (!P.sil) {
      if (st === 2) {
        mouth(g, P, 0.76, 0.16, 0.09, 2);
      } else {
        // 呆萌的小圆嘴
        circ(g, 0.8, 0.16, 0.075);
        fillStroke(g, MOUTH_IN, INK, LW * 0.8);
      }
    }
  }

  // 一片叶子：从 (x,y) 朝 ang 方向长出，长 len
  function leaf(g, x, y, ang, len, fill, line) {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.45, -len * 0.36, len, 0);
    g.quadraticCurveTo(len * 0.45, len * 0.36, 0, 0);
    g.closePath();
    fillStroke(g, fill, line);
    g.beginPath();
    g.moveTo(len * 0.15, 0);
    g.lineTo(len * 0.75, 0);
    strokeOnly(g, line, LW * 0.6);
    g.restore();
  }

  // 叶海龙身上叶片的位置：x, y, 朝向, 长度
  var DRAGON_LEAVES = [
    -0.86, 0.6, -2.0, 0.34,
    -0.98, 0.78, 2.2, 0.3,
    -0.36, 0.2, -1.9, 0.42,
    -0.3, 0.46, 1.5, 0.36,
    0.02, -0.02, -2.0, 0.44,
    0.1, 0.22, 1.2, 0.36,
    0.3, -0.3, -2.4, 0.4,
    0.42, -0.8, -1.75, 0.38,
    0.26, -0.62, -2.7, 0.3
  ];

  function drawShapeSeadragon(g, P, t, st) {
    var i;
    g.rotate(sin(t * 1.6) * 0.05);

    // 叶片（黄、深绿、浅绿交替，轻轻飘动）
    for (i = 0; i < DRAGON_LEAVES.length; i += 4) {
      var k = i / 4;
      leaf(g, DRAGON_LEAVES[i], DRAGON_LEAVES[i + 1],
        DRAGON_LEAVES[i + 2] + sin(t * 2 + k * 1.3) * 0.22 * AMPF,
        DRAGON_LEAVES[i + 3],
        k % 3 === 0 ? P.body2 : (k % 3 === 1 ? P.shade : P.light), P.line);
    }

    // 细尾巴
    var tw = sin(t * 2) * 0.05 * AMPF;
    g.beginPath();
    g.moveTo(-1.12, 0.84 + tw);
    g.quadraticCurveTo(-0.9, 0.56, -0.5, 0.4);
    tube(g, 0.13, P.body, P.line);

    // 嘴管
    g.beginPath();
    g.moveTo(0.7, -0.5);
    g.lineTo(1.08, -0.42);
    tube(g, 0.14, P.body, P.line);

    // 弯弯的身体
    g.beginPath();
    g.moveTo(-0.55, 0.42);
    g.bezierCurveTo(-0.1, 0.36, 0.3, 0.1, 0.42, -0.4);
    tube(g, 0.32, P.body, P.line);
    // 身上的浅色小横纹
    g.beginPath();
    g.moveTo(-0.4, 0.3); g.lineTo(-0.36, 0.48);
    g.moveTo(-0.16, 0.2); g.lineTo(-0.08, 0.4);
    g.moveTo(0.06, 0.06); g.lineTo(0.2, 0.22);
    g.moveTo(0.24, -0.16); g.lineTo(0.42, -0.06);
    g.lineCap = 'round';
    strokeOnly(g, P.body2, LW * 1.1);

    // 头
    circ(g, 0.5, -0.55, 0.3);
    fillStroke(g, P.body, P.line);
    shine(g, P, 0.4, -0.74, 0.11, 0.045, -0.4);

    eye(g, P, 0.56, -0.6, 0.17, st, 1);
    cheek(g, P, 0.6, -0.38, 0.08, 0.05);
    if (!P.sil) {
      g.beginPath();
      g.arc(0.8, -0.4, 0.08, PI * 0.25, PI * 0.8);
      g.lineCap = 'round';
      strokeOnly(g, INK, LW * 0.8);
    }
  }

  var CRYSTAL_TINTS = ['#ffb3d9', '#ffe08a', '#a8f0c6', '#9fd8ff', '#d0b3ff'];

  function drawShapeCrystal(g, P, t, st) {
    var pulse = sin(t * 2.2);
    var i, k;
    g.translate(0, -0.1);

    // 柔和的光晕（缓慢呼吸，不闪）
    if (!P.sil) {
      g.save();
      g.globalAlpha *= 0.14 + 0.05 * sin(t * 1.4);
      g.fillStyle = P.body2;
      circ(g, 0, -0.15, 1.12); g.fill();
      circ(g, 0, -0.15, 0.9); g.fill();
      g.restore();
    }

    // 五条彩色飘带触手，末端挂着小珠子
    for (i = 0; i < 5; i++) {
      var x0 = -0.62 + i * 0.31;
      var xx = x0;
      var yy = 0.2;
      g.beginPath();
      g.moveTo(x0, 0.2);
      for (k = 1; k <= 5; k++) {
        yy = 0.2 + k * (0.17 + 0.012 * pulse) * (i % 2 ? 0.86 : 1);
        xx = x0 + sin(t * 2.4 + i * 1.3 + k * 0.9) * 0.028 * k * AMPF;
        g.lineTo(xx, yy);
      }
      tube(g, 0.1, pc(P, CRYSTAL_TINTS[i]), P.line);
      circ(g, xx, yy + 0.03, 0.085);
      fillStroke(g, pc(P, '#ffffff'), P.line, LW * 0.8);
    }

    g.save();
    g.scale(1 + 0.05 * pulse, 1 - 0.05 * pulse);

    // 头顶的小水晶
    g.beginPath();
    g.moveTo(0, -1.06);
    g.lineTo(0.15, -0.86);
    g.lineTo(0, -0.7);
    g.lineTo(-0.15, -0.86);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, P.body2, P.line);
    circ(g, -0.34, -0.74, 0.075);
    fillStroke(g, P.body2, P.line, LW * 0.8);
    circ(g, 0.34, -0.74, 0.075);
    fillStroke(g, P.body2, P.line, LW * 0.8);

    // 半透明的伞盖
    jellyDome(g);
    if (P.sil) {
      g.fillStyle = SIL;
      g.fill();
    } else {
      g.fillStyle = '#ffffff';
      g.fill();
      g.save();
      g.globalAlpha *= 0.72;
      g.fillStyle = P.body;
      g.fill();
      g.restore();
    }
    g.save();
    g.clip();
    if (!P.sil) {
      // 彩虹光泽：伞盖里几道同心的柔和色带
      g.save();
      g.lineCap = 'butt';
      g.globalAlpha *= 0.55;
      for (i = 0; i < 5; i++) {
        g.beginPath();
        g.arc(0, 0.5, 1.28 - i * 0.085, PI * 1.08, PI * 1.92);
        strokeOnly(g, CRYSTAL_TINTS[i], 0.07);
      }
      g.restore();
      ell(g, 0, 0.3, 0.9, 0.22);
      g.fillStyle = P.body2;
      g.fill();
      // 缓缓扫过的一道光
      var s1 = ((t * 0.45) % 3 + 3) % 3 - 1.5;
      g.save();
      g.rotate(0.35);
      g.fillStyle = 'rgba(255,255,255,0.38)';
      g.fillRect(s1 - 0.1, -1.6, 0.2, 3.2);
      g.restore();
      // 内部的星光（慢慢明暗）
      for (i = 0; i < 3; i++) {
        var tw = 0.5 + 0.5 * sin(t * 1.6 + i * 2.1);
        sparklePath(g, [-0.5, 0.52, 0.08][i], [-0.42, -0.4, -0.56][i], 0.07 + 0.05 * tw);
        g.fillStyle = i === 2 ? '#fff6a8' : '#ffffff';
        g.fill();
      }
      shine(g, P, -0.42, -0.62, 0.2, 0.08, -0.6);
    }
    g.restore();
    jellyDome(g);
    strokeOnly(g, P.line);

    eye(g, P, -0.32, -0.16, 0.2, st, 0.5);
    eye(g, P, 0.32, -0.16, 0.2, st, 0.5);
    cheek(g, P, -0.6, 0.02, 0.12, 0.08);
    cheek(g, P, 0.6, 0.02, 0.12, 0.08);
    mouth(g, P, 0, 0.04, 0.12, st);
    g.restore();

    // 身边慢慢明暗的小星光
    if (!P.sil) {
      for (i = 0; i < 4; i++) {
        var tv = 0.5 + 0.5 * sin(t * 1.8 + i * 1.6);
        g.save();
        g.globalAlpha *= 0.45 + 0.55 * tv;
        sparklePath(g, [-1.08, 1.05, -0.95, 0.98][i], [-0.5, -0.72, 0.62, 0.5][i], 0.08 + 0.07 * tv);
        g.fillStyle = (i % 2) ? '#fff3a0' : '#ffffff';
        g.fill();
        g.restore();
      }
    }
  }

  function hammerBody(g) {
    g.beginPath();
    g.moveTo(-0.95, 0.0);
    g.bezierCurveTo(-0.5, -0.52, 0.4, -0.54, 0.92, -0.2);
    g.lineTo(0.92, 0.22);
    g.bezierCurveTo(0.4, 0.52, -0.5, 0.42, -0.95, 0.0);
    g.closePath();
  }

  function drawShapeHammerhead(g, P, t, st) {
    var i;
    g.rotate(sin(t * 1.1) * 0.03);

    // 月牙尾
    g.save();
    g.translate(-0.9, 0);
    g.rotate(sin(t * 2.2) * 0.22 * AMPF);
    g.beginPath();
    g.moveTo(0.22, 0);
    g.quadraticCurveTo(-0.1, -0.15, -0.38, -0.6);
    g.quadraticCurveTo(-0.44, -0.15, -0.24, 0);
    g.quadraticCurveTo(-0.4, 0.1, -0.34, 0.42);
    g.quadraticCurveTo(-0.1, 0.15, 0.22, 0);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 背鳍
    g.beginPath();
    g.moveTo(0.1, -0.44);
    g.quadraticCurveTo(-0.08, -1.0, -0.42, -1.04);
    g.quadraticCurveTo(-0.26, -0.72, -0.36, -0.4);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 腹鳍
    g.beginPath();
    g.moveTo(-0.4, 0.26);
    g.quadraticCurveTo(-0.55, 0.54, -0.72, 0.5);
    g.quadraticCurveTo(-0.62, 0.32, -0.62, 0.18);
    g.closePath();
    fillStroke(g, P.shade, P.line);

    // 身体
    hammerBody(g);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.2, 0.52, 1.2, 0.34);
    g.fillStyle = P.body2;
    g.fill();
    g.fillStyle = P.shade;
    circ(g, -0.38, -0.16, 0.06); g.fill();
    circ(g, -0.56, -0.04, 0.045); g.fill();
    circ(g, -0.18, -0.28, 0.045); g.fill();
    shine(g, P, 0.3, -0.34, 0.4, 0.055, 0.1);
    g.restore();
    // 鳃线
    g.beginPath();
    for (i = 0; i < 3; i++) {
      g.moveTo(0.5 - i * 0.1, -0.13);
      g.quadraticCurveTo(0.44 - i * 0.1, 0.0, 0.5 - i * 0.1, 0.13);
    }
    g.lineCap = 'round';
    strokeOnly(g, P.line, LW * 0.7);
    hammerBody(g);
    strokeOnly(g, P.line);
    if (FULL > 0) bellyBulge(g, 0.02, 0.41, 0.42, 0.28, 0.09, P.body2, P.line);

    // 胸鳍
    g.save();
    g.translate(0.16, 0.3);
    g.rotate(0.15 + sin(t * 1.7) * 0.16 * AMPF);
    g.beginPath();
    g.moveTo(0.14, -0.04);
    g.quadraticCurveTo(-0.08, 0.5, -0.46, 0.5);
    g.quadraticCurveTo(-0.28, 0.2, -0.2, -0.04);
    g.closePath();
    fillStroke(g, P.shade, P.line);
    g.restore();

    // 锤形的头：一根圆圆的横木，眼睛在两端
    rrect(g, 0.8, -0.7, 0.42, 1.4, 0.21);
    g.fillStyle = P.body;
    g.fill();
    g.save();
    g.clip();
    ell(g, 1.2, 0.0, 0.16, 0.8);
    g.fillStyle = P.light;
    g.fill();
    g.restore();
    rrect(g, 0.8, -0.7, 0.42, 1.4, 0.21);
    strokeOnly(g, P.line);

    eye(g, P, 1.01, -0.45, 0.155 * (1 + 0.08 * BITE), predEye(st), 0.6);
    eye(g, P, 1.01, 0.45, 0.155 * (1 + 0.08 * BITE), predEye(st), 0.6);
    if (!(BITE > 0.4)) {
      cheek(g, P, 0.95, -0.2, 0.075 * (1 + 0.4 * FULL), 0.05 * (1 + 0.4 * FULL));
      cheek(g, P, 0.95, 0.22, 0.075 * (1 + 0.4 * FULL), 0.05 * (1 + 0.4 * FULL));
    }
    predMouth(g, P, t, 1.03, 0.02, 0.085, st, -0.01, 0, true);   // 平时只有微笑；张嘴时是圆钝的小白牙
  }

  /* ───────────── v11：电鳗 ───────────── */

  // 小闪电形状（中心 x,y，半高 s），不 save/restore
  function boltPath(g, x, y, s) {
    g.beginPath();
    g.moveTo(x + s * 0.2, y - s);
    g.lineTo(x - s * 0.46, y + s * 0.1);
    g.lineTo(x - s * 0.04, y + s * 0.1);
    g.lineTo(x - s * 0.24, y + s);
    g.lineTo(x + s * 0.46, y - s * 0.16);
    g.lineTo(x + s * 0.04, y - s * 0.16);
    g.closePath();
  }

  function elecEelPath(g, t, dy, zig) {
    g.beginPath();
    for (var i = 0; i <= 12; i++) {
      var x = -1.14 + i * 0.15;
      var amp = 0.17 * AMPF * clamp((0.7 - x) / 1.0, 0, 1);
      var y = sin(x * 3.4 - t * 3) * amp + dy;
      if (zig) y += (i % 2 ? zig : -zig);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
  }

  function drawShapeElecEel(g, P, t, st) {
    var i;
    // 尾鳍：一片小扇子
    var ty = sin(-1.14 * 3.4 - t * 3) * 0.17 * AMPF;
    g.save();
    g.translate(-1.12, ty);
    g.rotate(sin(t * 3) * 0.25 * AMPF);
    g.beginPath();
    g.moveTo(0.12, 0);
    g.quadraticCurveTo(-0.1, -0.3, -0.3, -0.26);
    g.quadraticCurveTo(-0.2, 0, -0.3, 0.26);
    g.quadraticCurveTo(-0.1, 0.3, 0.12, 0);
    g.closePath();
    fillStroke(g, P.body2, P.line);
    g.restore();

    // 背鳍飘带（深色）
    elecEelPath(g, t, -0.27, 0);
    tube(g, 0.13, P.body2, P.line);
    // 粗壮的身体
    elecEelPath(g, t, 0, 0);
    tube(g, 0.54, P.body, P.line);
    // 肚皮浅色带
    elecEelPath(g, t, 0.15, 0);
    g.lineWidth = 0.12;
    g.strokeStyle = P.light;
    g.stroke();
    // 身上的深色闪电纹
    elecEelPath(g, t, -0.04, 0.085);
    g.lineJoin = 'miter';
    g.lineWidth = 0.085;
    g.strokeStyle = P.body2;
    g.stroke();
    g.lineJoin = 'round';

    // 头顶的小鳍和胸鳍
    g.save();
    g.translate(0.62, -0.36);
    g.rotate(-0.5 + sin(t * 4) * 0.2 * AMPF);
    ell(g, -0.1, -0.06, 0.2, 0.1);
    fillStroke(g, P.body2, P.line);
    g.restore();
    g.save();
    g.translate(0.5, 0.2);
    g.rotate(0.5 + sin(t * 4) * 0.3 * AMPF);
    ell(g, -0.14, 0.06, 0.2, 0.1);
    fillStroke(g, P.body2, P.line);
    g.restore();

    // 圆圆的大头
    circ(g, 0.78, 0, 0.44);
    fillStroke(g, P.body, P.line);
    shine(g, P, 0.66, -0.3, 0.17, 0.06, -0.2);

    eye(g, P, 0.84, -0.1, 0.19, st, 1);
    cheek(g, P, 0.68, 0.16, 0.09, 0.06);
    if (!P.sil) {
      if (st === 2) {
        mouth(g, P, 0.98, 0.14, 0.09, 2);
      } else {
        // 调皮的坏笑：一边翘起的嘴角 + 吐出一点小舌头
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(0.86, 0.17);
        g.quadraticCurveTo(0.98, 0.3, 1.12, 0.1);
        strokeOnly(g, INK, LW * 0.9);
        ell(g, 1.0, 0.25, 0.055, 0.045, -0.4);
        g.fillStyle = TONGUE;
        g.fill();
      }
      // 身边两三颗慢慢明暗的小电火花
      for (i = 0; i < 3; i++) {
        var tw = 0.5 + 0.5 * sin(t * 2.2 + i * 2.1);
        g.save();
        g.globalAlpha *= 0.35 + 0.65 * tw;
        boltPath(g, [-0.5, 0.2, 1.28][i], [-0.72, 0.74, -0.52][i], 0.13 + 0.05 * tw);
        fillStroke(g, '#fff6a8', '#d98a00', LW * 0.7);
        g.restore();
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
    bluewhale: drawShapeBlueWhale,
    clown: drawShapeClown,
    shrimp: drawShapeShrimp,
    angel: drawShapeAngel,
    snail: drawShapeSnail,
    hermit: drawShapeHermit,
    lobster: drawShapeLobster,
    eel: drawShapeEel,
    lantern: drawShapeLantern,
    penguin: drawShapePenguin,
    seal: drawShapeSeal,
    sword: drawShapeSword,
    dolphin: drawShapeDolphin,
    golden: drawShapeGolden,
    bigturtle: drawShapeBigTurtle,
    narwhal: drawShapeNarwhal,
    orca: drawShapeOrca,
    sunfish: drawShapeSunfish,
    seadragon: drawShapeSeadragon,
    crystal: drawShapeCrystal,
    hammerhead: drawShapeHammerhead,
    eleceel: drawShapeElecEel
  };

  function paintCreature(g, fn, P, x, y, r, dir, t, st, seedInt) {
    g.save();
    g.translate(x, y);
    g.scale(r * dir, r);
    // 描边粗细：随体型变化但不过粗（换算成单位坐标）
    LW = Math.max(1.2, Math.min(r * 0.08, 2 + r * 0.035)) / r;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (HAT && !P.sil) {
      HAT_REC = { e: [] };
      fn(g, P, t, st, seedInt);
      paintHat(g);
      HAT_REC = null;
    } else {
      fn(g, P, t, st, seedInt);
    }
    g.restore();
  }

  // 半透明绘制用的临时图层：先不透明地画好再整体淡出，避免各部件重叠处透出来
  var fishLayer = null;
  var fishLayerBroken = false;

  // v14 闪亮朋友：身后一团柔和的金色光晕 + 4 颗绕着它慢慢转的小星星（不闪）。
  // front=false 画光晕和转到身后的星星，front=true 画转到身前的星星。
  function shinyAura(ctx, x, y, r, t, alpha, front) {
    ctx.save();
    try {
      var a0 = ctx.globalAlpha * alpha;
      var i;
      if (!front) {
        var gr = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.5);
        gr.addColorStop(0, 'rgba(255,236,150,0.6)');
        gr.addColorStop(0.55, 'rgba(255,222,110,0.3)');
        gr.addColorStop(1, 'rgba(255,214,90,0)');
        ctx.globalAlpha = a0;
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.5, 0, TAU);
        ctx.fill();
      }
      var ss = clamp(r * 0.17, 3, 6 + r * 0.06);
      ctx.lineJoin = 'round';
      ctx.lineWidth = clamp(ss * 0.16, 0.8, 2.5);
      ctx.strokeStyle = '#d99a00';
      ctx.fillStyle = '#fff3a6';
      for (i = 0; i < 4; i++) {
        var a = t * 0.8 + i * TAU / 4;
        var depth = sin(a);                       // >0 在身前（椭圆轨道的下半圈）
        if ((depth > 0) !== front) continue;
        var sx = x + cos(a) * r * 1.22;
        var sy = y + depth * r * 0.42 - r * 0.05;
        ctx.globalAlpha = a0 * (0.8 + 0.2 * depth);
        sparklePath(ctx, sx, sy, ss * (0.85 + 0.2 * depth));
        ctx.fill();
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  // v15 睡着时头顶飘的小"z"：三个，慢慢往斜上方飘、变大、两头渐隐（不闪）
  function sleepZs(ctx, x, y, r, dir, t, alpha) {
    ctx.save();
    try {
      var a0 = ctx.globalAlpha * alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (var i = 0; i < 3; i++) {
        var u = (t * 0.22 + i / 3) % 1;
        if (u < 0) u += 1;
        var zs = clamp(r * (0.13 + 0.12 * u), 2.5, 26);
        var zx = x + dir * r * (0.45 + 0.5 * u) + sin(u * 5 + i) * r * 0.05;
        var zy = y - r * (0.95 + 0.85 * u);
        ctx.globalAlpha = a0 * sin(PI * u) * 0.95;
        ctx.beginPath();
        ctx.moveTo(zx - zs * 0.5, zy - zs * 0.5);
        ctx.lineTo(zx + zs * 0.5, zy - zs * 0.5);
        ctx.lineTo(zx - zs * 0.5, zy + zs * 0.5);
        ctx.lineTo(zx + zs * 0.5, zy + zs * 0.5);
        ctx.lineWidth = Math.max(2, zs * 0.42);
        ctx.strokeStyle = '#4a5aa8';
        ctx.stroke();
        ctx.lineWidth = Math.max(1, zs * 0.2);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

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
    // v8 的 effort（0~1 用力程度）：只影响 v9 新生物的摆动幅度；没传时幅度系数为 1
    AMPF = 0.75 + 0.5 * clamp(num(opts ? opts.effort : 0.5, 0.5), 0, 1);
    PUFF = opts ? clamp(num(opts.puff, 0), 0, 1) : 0;
    TUCK = opts ? clamp(num(opts.tuck, 0), 0, 1) : 0;
    BITE = opts ? clamp(num(opts.bite, 0), 0, 1) : 0;
    FULL = opts ? clamp(num(opts.full, 0), 0, 1) : 0;

    var shape = type.shape;
    var fn = (typeof shape === 'string' && Object.prototype.hasOwnProperty.call(SHAPES, shape))
      ? SHAPES[shape] : SHAPES.fish;
    var hatId = opts ? opts.hat : null;
    HAT = (typeof hatId === 'string' && Object.prototype.hasOwnProperty.call(HATS, hatId)) ? HATS[hatId] : null;
    HAT_KEY = fn === SHAPES.fish ? 'fish' : shape;
    HAT_REC = null;
    var P = sil ? SILP : palette(type);
    var seedInt = hashStr(type.id === undefined ? 'fish' : type.id);
    var seed = (seedInt % 1000) / 1000;
    var tt = t + seed * 10;                 // 不同种类的动画相位错开
    var st = sil ? 0 : eyeState(t, seed, happy);
    var shiny = !sil && !!(opts && opts.shiny);
    // v15 睡觉：过半就闭眼，身体慢慢起伏
    var sleep = opts ? clamp(num(opts.sleep, 0), 0, 1) : 0;
    if (sleep > 0.5 && !sil) st = 1;

    if (shiny) shinyAura(ctx, x, y, r, t, alpha, false);
    ctx.save();
    try {
      if (sleep > 0) {
        var br = sin(t * 1.5 + seed * 6) * sleep;
        ctx.translate(x, y);
        ctx.scale(1 - 0.018 * br, 1 + 0.04 * br);
        ctx.translate(-x, -y);
      }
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
    if (shiny) shinyAura(ctx, x, y, r, t, alpha, true);
    if (sleep > 0 && !sil) sleepZs(ctx, x, y, r, dir, t + seed * 3, alpha * sleep);
  }

  /* ───────────── 泡泡 / 星星 / 闪光 ───────────── */

  // 泡泡样式（v10）：[渐变 4 个色标, 边线, 光泽 1, 光泽 2, 高光]。plain 就是原来的配色，一个字都不能改。
  var BUBBLE_STYLES = {
    plain: {
      g0: 'rgba(255,255,255,0.10)', g1: 'rgba(200,240,255,0.16)', g2: 'rgba(170,228,255,0.42)', g3: 'rgba(255,255,255,0.75)',
      edge: 'rgba(255,255,255,0.85)', s1: 'rgba(255,170,220,0.45)', s2: 'rgba(160,255,220,0.4)', hi: 'rgba(255,255,255,0.9)'
    },
    pearl: {
      g0: 'rgba(255,255,255,0.14)', g1: 'rgba(255,226,244,0.24)', g2: 'rgba(238,208,250,0.5)', g3: 'rgba(255,255,255,0.88)',
      edge: 'rgba(255,250,255,0.95)', s1: 'rgba(255,160,205,0.55)', s2: 'rgba(140,195,255,0.55)', hi: 'rgba(255,255,255,0.95)'
    },
    rainbow: {
      g0: 'rgba(255,255,255,0.10)', g1: 'rgba(215,240,255,0.16)', g2: 'rgba(190,225,255,0.38)', g3: 'rgba(255,255,255,0.75)',
      edge: 'rgba(255,255,255,0.9)', s1: 'rgba(255,170,220,0.5)', s2: 'rgba(160,255,220,0.45)', hi: 'rgba(255,255,255,0.92)'
    },
    gold: {
      g0: 'rgba(255,255,255,0.10)', g1: 'rgba(255,240,190,0.17)', g2: 'rgba(255,212,105,0.44)', g3: 'rgba(255,238,170,0.88)',
      edge: 'rgba(255,200,70,0.95)', s1: 'rgba(255,170,90,0.5)', s2: 'rgba(255,235,140,0.55)', hi: 'rgba(255,249,220,0.96)'
    },
    star: {
      g0: 'rgba(255,255,255,0.10)', g1: 'rgba(208,206,255,0.20)', g2: 'rgba(170,160,255,0.46)', g3: 'rgba(236,231,255,0.82)',
      edge: 'rgba(232,226,255,0.92)', s1: 'rgba(255,170,235,0.5)', s2: 'rgba(150,215,255,0.5)', hi: 'rgba(255,255,255,0.94)'
    }
  };
  // 小闪光的固定位置：角度(×PI)、半径比例。前 4 个给 level 用，后 5 个是 star 样式自带的
  var BUBBLE_GLINTS = [1.62, 0.74, 0.3, 0.7, 0.92, 0.78, 1.9, 0.62, 1.25, 0.5, 0.05, 0.8, 0.6, 0.52, 1.78, 0.86, 0.45, 0.3];

  function drawBubble(ctx, x, y, r, t, opts) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.3)) return;
    x = num(x, 0);
    y = num(y, 0);
    t = num(t, 0);
    var styleId = (opts && typeof opts.style === 'string' &&
      Object.prototype.hasOwnProperty.call(BUBBLE_STYLES, opts.style)) ? opts.style : 'plain';
    var st = BUBBLE_STYLES[styleId];
    var level = opts ? Math.round(clamp(num(opts.level, 1), 1, 5)) : 1;
    var shield = !!(opts && opts.shield);
    // v14：弹性形变（沿 angle 方向缩放 sx、垂直方向缩放 sy）和白光；都不传时走原来的路径
    var bsx = opts ? clamp(num(opts.sx, 1), 0.2, 3) : 1;
    var bsy = opts ? clamp(num(opts.sy, 1), 0.2, 3) : 1;
    var flash = opts ? clamp(num(opts.flash, 0), 0, 1) : 0;
    ctx.save();
    try {
      var wob = sin(t * 5 + x * 0.01) * 0.03;
      ctx.translate(x, y);
      if (bsx !== 1 || bsy !== 1) {
        // 只把形状沿 angle 方向拉伸；高光仍在左上角，不跟着转
        var bang = num(opts.angle, 0);
        ctx.rotate(bang);
        ctx.scale(bsx, bsy);
        ctx.rotate(-bang);
      }
      ctx.scale(1 + wob, 1 - wob);

      // 线条粗细随 r 增长但有上限斜率：r 很大（250px 以上）时不会变成粗笨的圈
      var edgeW = Math.min(r * 0.06, 2.5 + r * 0.012);
      var sheenW = Math.min(r * 0.05, 2 + r * 0.02);
      var hiW = Math.min(r * 0.1, 4 + r * 0.035);
      var rim = Math.min(r * 0.08, 6 + r * 0.03) / r;   // 边缘亮圈的相对宽度
      var big = r > 120;
      var i, ga, gr, gs, tw;
      var alpha0 = ctx.globalAlpha;                      // 局部调透明度时都从这个基准算，避免来回乘除的误差

      var grad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r);
      grad.addColorStop(0, st.g0);
      grad.addColorStop(Math.max(0.3, 1 - rim * 3.5), st.g1);
      grad.addColorStop(1 - rim, st.g2);
      grad.addColorStop(1, st.g3);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = Math.max(1, edgeW);
      ctx.strokeStyle = st.edge;
      ctx.stroke();

      if (styleId === 'rainbow') {
        // 彩虹色的薄膜边：六段彩色弧贴着边缘慢慢转
        ctx.lineCap = 'butt';
        ctx.lineWidth = Math.max(1.5, edgeW * 1.7);
        for (i = 0; i < 6; i++) {
          ga = t * 0.3 + i * TAU / 6;
          ctx.beginPath();
          ctx.arc(0, 0, r - edgeW * 1.45, ga, ga + TAU / 6 + 0.02);
          ctx.strokeStyle = RAINBOW[i];
          ctx.globalAlpha = alpha0 * 0.72;
          ctx.stroke();
        }
        ctx.globalAlpha = alpha0;
      } else if (styleId === 'pearl') {
        // 珠光：边缘内侧一圈柔和的粉、蓝晕彩
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, edgeW * 1.8);
        ctx.strokeStyle = 'rgba(255,150,205,0.6)';
        ctx.beginPath();
        ctx.arc(0, 0, r - edgeW * 1.6, PI * 0.5, PI * 1.08);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(130,190,255,0.6)';
        ctx.beginPath();
        ctx.arc(0, 0, r - edgeW * 1.6, PI * 1.52, PI * 2.1);
        ctx.stroke();
      } else if (styleId === 'gold') {
        // 金边内侧一圈暖色
        ctx.lineWidth = Math.max(1, edgeW * 0.9);
        ctx.strokeStyle = 'rgba(255,236,160,0.5)';
        ctx.beginPath();
        ctx.arc(0, 0, r - edgeW * 1.2, 0, TAU);
        ctx.stroke();
      }

      // 一点点彩虹光泽（大泡泡多几道，缓慢流动）
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, sheenW);
      var drift = big ? sin(t * 0.8) * 0.06 : 0;
      ctx.strokeStyle = st.s1;
      ctx.beginPath();
      ctx.arc(0, 0, r - sheenW * 3.2, PI * (0.15 + drift), PI * (0.45 + drift));
      ctx.stroke();
      ctx.strokeStyle = st.s2;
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
      ctx.strokeStyle = st.hi;
      ctx.lineWidth = Math.max(1, hiW);
      ctx.beginPath();
      ctx.arc(0, 0, hiR, PI * 1.12, PI * 1.38);
      ctx.stroke();
      ctx.fillStyle = st.hi;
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

      // ── v10：等级越高，高光越亮、小闪光越多（1 级什么都不加）──
      if (level > 1) {
        // 第二道高光弧，等级越高越长越亮
        ctx.strokeStyle = st.hi;
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1, hiW * 0.5);
        ctx.globalAlpha = alpha0 * (0.35 + level * 0.1);
        ctx.beginPath();
        ctx.arc(0, 0, hiR - hiW * 1.25, PI * (1.2 - level * 0.012), PI * (1.26 + level * 0.022));
        ctx.stroke();
        ctx.globalAlpha = alpha0;
      }
      var nGlint = level - 1;
      var nStar = styleId === 'star' ? 5 : 0;
      if (nGlint + nStar > 0) {
        gs = clamp(r * 0.1, 2.5, 4 + r * 0.035);
        for (i = 0; i < 9; i++) {
          if (i < 4 ? i >= nGlint : nStar === 0) continue;
          ga = BUBBLE_GLINTS[i * 2] * PI;
          gr = BUBBLE_GLINTS[i * 2 + 1] * r;
          tw = 0.5 + 0.5 * sin(t * 1.7 + i * 1.9);       // 慢慢明暗，不闪
          sparklePath(ctx, cos(ga) * gr, sin(ga) * gr, gs * (0.65 + 0.45 * tw) * (i < 4 ? 1 : 0.8));
          ctx.fillStyle = (i >= 4 && i % 2) ? 'rgba(255,244,170,0.95)' : (styleId === 'gold' ? 'rgba(255,248,205,0.95)' : 'rgba(255,255,255,0.95)');
          ctx.globalAlpha = alpha0 * (0.45 + 0.5 * tw);
          ctx.fill();
        }
        ctx.globalAlpha = alpha0;
      }

      // ── v10：护盾——外面套一圈金边，边上六颗慢慢转的小六边形 ──
      if (shield) {
        var sw = Math.max(1.5, edgeW * 1.3);
        var sr = r + sw * 1.3;
        ctx.lineWidth = sw;
        ctx.strokeStyle = 'rgba(255,200,60,0.9)';
        ctx.beginPath();
        ctx.arc(0, 0, sr, 0, TAU);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, sw * 0.4);
        ctx.strokeStyle = 'rgba(255,244,190,0.9)';
        ctx.beginPath();
        ctx.arc(0, 0, sr, 0, TAU);
        ctx.stroke();
        var hx = clamp(r * 0.1, 3, 5 + r * 0.03);
        ctx.beginPath();
        for (i = 0; i < 6; i++) {
          ga = t * 0.25 + i * TAU / 6;
          var cx = cos(ga) * sr;
          var cy = sin(ga) * sr;
          for (var k = 0; k < 6; k++) {
            var ha = ga + k * TAU / 6;
            if (k === 0) ctx.moveTo(cx + cos(ha) * hx, cy + sin(ha) * hx);
            else ctx.lineTo(cx + cos(ha) * hx, cy + sin(ha) * hx);
          }
          ctx.closePath();
        }
        ctx.lineJoin = 'round';
        ctx.fillStyle = 'rgba(255,224,110,0.95)';
        ctx.fill();
        ctx.lineWidth = Math.max(1, sw * 0.45);
        ctx.strokeStyle = 'rgba(200,135,0,0.9)';
        ctx.stroke();
      }

      // ── v14：白光（捕获定格的那一下），盖在整个泡泡上，中心亮、边缘柔 ──
      if (flash > 0) {
        var fr = r + (shield ? Math.max(1.5, edgeW * 1.3) * 1.3 : 0) + edgeW * 0.5;
        var fg = ctx.createRadialGradient(0, 0, 0, 0, 0, fr);
        fg.addColorStop(0, 'rgba(255,255,255,0.95)');
        fg.addColorStop(0.75, 'rgba(255,255,255,0.8)');
        fg.addColorStop(1, 'rgba(255,255,255,0.55)');
        ctx.globalAlpha = alpha0 * flash;
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(0, 0, fr, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = alpha0;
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

  // 五级贝壳的配色与体型（v10）。第 1 级就是原来的粉色小贝壳，数值不能动。
  var SHELL_TIERS = [
    { scale: 1,    shell: '#ff9ec4', line: '#b8527f', ear: '#f07fae', belly: '#ffc4dc', ridge: '#e77aa8', ink: INK },
    { scale: 1.05, shell: '#fff6fc', line: '#a488c2', ear: '#e6d2f2', belly: '#ffe4f2', ridge: '#d9c2ea', ink: INK },
    { scale: 1.1,  shell: '#ffd166', line: '#8a4fae', ear: '#c9a0ff', belly: 'rgba(255,255,255,0.42)', ridge: 'rgba(255,255,255,0.75)', ink: INK },
    { scale: 1.15, shell: '#ffd24a', line: '#b06e00', ear: '#f0a92e', belly: '#ffe98f', ridge: '#eda825', ink: INK },
    { scale: 1.2,  shell: '#2f3f8f', line: '#161d52', ear: '#4a5bb8', belly: '#4458b6', ridge: '#7f92ea', ink: '#ffffff' }
  ];
  // 星光贝壳面上的小星星：x, y（× R）
  var SHELL_STARS = [-0.62, -0.5, -0.2, -0.78, 0.3, -0.7, 0.68, -0.42, -0.78, 0.05, 0.8, 0.1, 0.0, -0.5, -0.4, 0.62, 0.45, 0.6];

  function drawLauncher(ctx, x, y, angle, t, recoil, opts) {
    if (!ctx) return;
    x = num(x, 0);
    y = num(y, 0);
    angle = num(angle, -PI / 2);
    t = num(t, 0);
    recoil = clamp(num(recoil, 0), 0, 1);
    var tier = opts ? Math.round(clamp(num(opts.tier, 1), 1, 5)) : 1;
    var TH = SHELL_TIERS[tier - 1];
    var stunned = opts ? clamp(num(opts.stunned, 0), 0, 1) : 0;
    var lsleep = opts ? clamp(num(opts.sleep, 0), 0, 1) : 0;   // v15：睡着（闭眼、慢慢起伏、飘小 z）
    var fxMagnet = false;
    var fxTriple = false;
    var effects = opts ? opts.effects : null;
    if (effects && typeof effects === 'object' && effects.length > 0) {
      for (var ei = 0; ei < effects.length && ei < 32; ei++) {
        if (effects[ei] === 'magnet') fxMagnet = true;
        else if (effects[ei] === 'triple') fxTriple = true;
      }
    }
    var savedLW = LW;
    ctx.save();
    try {
      var s = viewScale();
      var R = 54 * s * TH.scale;
      var lw = Math.max(1.5, 3.4 * s);
      var shell = TH.shell;
      var shellLine = TH.line;
      var ink = TH.ink;
      var i, tw;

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

      ctx.save();
      // 身体朝瞄准方向倾斜；后坐时沿反方向缩一下
      var a = angle + PI / 2;
      a = Math.atan2(sin(a), cos(a));
      var lean = a * 0.45;
      ctx.translate(-cos(angle) * recoil * R * 0.2, -sin(angle) * recoil * R * 0.2);
      if (stunned > 0) {
        // 被电麻：微微发抖
        ctx.translate(sin(t * 38) * R * 0.035 * stunned, sin(t * 31 + 1) * R * 0.015 * stunned);
      }
      ctx.rotate(lean);
      var breath = sin(t * 2.2) * 0.02;
      if (lsleep > 0) breath += sin(t * 1.4) * 0.035 * lsleep;
      ctx.scale(1 + recoil * 0.1 + breath, 1 - recoil * 0.12 - breath);

      // 铰合部的小耳朵
      ctx.beginPath();
      ctx.moveTo(-R * 0.46, R * 0.7);
      ctx.lineTo(R * 0.46, R * 0.7);
      ctx.lineTo(R * 0.3, R * 0.98);
      ctx.lineTo(-R * 0.3, R * 0.98);
      ctx.closePath();
      ctx.fillStyle = TH.ear;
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
      if (tier === 3) {
        // 彩虹贝：从铰合部放射出去的六道彩虹条纹
        for (i = 0; i < 6; i++) {
          var w0 = PI * 1.08 + i * (PI * 0.84 / 6);
          var w1 = w0 + PI * 0.84 / 6 + 0.01;
          ctx.beginPath();
          ctx.moveTo(0, R * 0.88);
          ctx.lineTo(cos(w0) * R * 2.4, R * 0.88 + sin(w0) * R * 2.4);
          ctx.lineTo(cos(w1) * R * 2.4, R * 0.88 + sin(w1) * R * 2.4);
          ctx.closePath();
          ctx.fillStyle = RAINBOW[i];
          ctx.fill();
        }
      } else if (tier === 2) {
        // 珍珠贝：粉、蓝两团柔和的珠光
        ctx.beginPath();
        ctx.ellipse(-R * 0.5, -R * 0.1, R * 0.5, R * 0.6, 0.4, 0, TAU);
        ctx.fillStyle = 'rgba(255,170,215,0.30)';
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(R * 0.55, -R * 0.4, R * 0.5, R * 0.55, -0.4, 0, TAU);
        ctx.fillStyle = 'rgba(160,210,255,0.36)';
        ctx.fill();
      } else if (tier === 5) {
        // 星光贝：深蓝壳面上慢慢明暗的小星星
        for (i = 0; i < SHELL_STARS.length; i += 2) {
          tw = 0.5 + 0.5 * sin(t * 1.5 + i * 1.3);
          ctx.beginPath();
          ctx.arc(SHELL_STARS[i] * R, SHELL_STARS[i + 1] * R, R * (0.022 + 0.022 * tw), 0, TAU);
          ctx.fillStyle = (i % 4) ? '#fff3a0' : '#ffffff';
          ctx.fill();
        }
      }
      ctx.beginPath();
      ctx.ellipse(0, R * 0.75, R * 0.9, R * 0.42, 0, 0, TAU);
      ctx.fillStyle = TH.belly;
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
      ctx.strokeStyle = TH.ridge;
      ctx.stroke();
      shellPath(ctx, R);
      ctx.lineWidth = lw;
      ctx.strokeStyle = shellLine;
      ctx.stroke();

      if (tier === 4) {
        // 黄金贝：头顶一顶小皇冠
        ctx.beginPath();
        ctx.moveTo(-R * 0.3, -R * 0.98);
        ctx.lineTo(-R * 0.37, -R * 1.33);
        ctx.lineTo(-R * 0.16, -R * 1.15);
        ctx.lineTo(0, -R * 1.42);
        ctx.lineTo(R * 0.16, -R * 1.15);
        ctx.lineTo(R * 0.37, -R * 1.33);
        ctx.lineTo(R * 0.3, -R * 0.98);
        ctx.closePath();
        ctx.fillStyle = '#ffe35a';
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = shellLine;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -R * 1.1, R * 0.075, 0, TAU);
        ctx.fillStyle = '#ff5e7e';
        ctx.fill();
        ctx.lineWidth = lw * 0.6;
        ctx.stroke();
      }

      // 眼睛：瞳孔看向瞄准方向
      var la = angle - lean;
      var lx = cos(la);
      var ly = sin(la);
      var er = R * 0.22;
      var blink = ((t % 4.2) + 4.2) % 4.2 < 0.14;
      for (i = -1; i <= 1; i += 2) {
        var ex = i * R * 0.37;
        var ey = -R * 0.12;
        if (stunned > 0) {
          // 被电麻：眼睛变成慢慢转的螺旋圈
          ctx.beginPath();
          ctx.arc(ex, ey, er, 0, TAU);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = lw * 0.8;
          ctx.strokeStyle = INK;
          ctx.stroke();
          ctx.beginPath();
          for (var sk = 0; sk <= 22; sk++) {
            var sa = sk * 0.55 + t * 5 * i;
            var sr = er * 0.8 * sk / 22;
            if (sk === 0) ctx.moveTo(ex, ey);
            else ctx.lineTo(ex + cos(sa) * sr, ey + sin(sa) * sr);
          }
          ctx.lineWidth = Math.max(1, er * 0.16);
          ctx.strokeStyle = INK;
          ctx.stroke();
        } else if (recoil > 0.35 && !(lsleep > 0.5)) {
          // 发射瞬间开心地眯眼
          ctx.beginPath();
          ctx.arc(ex, ey + er * 0.3, er * 0.78, PI * 1.12, PI * 1.88);
          ctx.lineWidth = Math.max(lw, er * 0.3);
          ctx.strokeStyle = ink;
          ctx.stroke();
        } else if (blink || lsleep > 0.5) {
          ctx.beginPath();
          ctx.arc(ex, ey - er * 0.4, er * 0.78, PI * 0.15, PI * 0.85);
          ctx.lineWidth = Math.max(lw * 0.9, er * 0.26);
          ctx.strokeStyle = ink;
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
      if (stunned > 0) {
        // 晕乎乎的波浪嘴
        ctx.beginPath();
        ctx.moveTo(-R * 0.17, R * 0.3);
        ctx.quadraticCurveTo(-R * 0.11, R * 0.22, -R * 0.055, R * 0.3);
        ctx.quadraticCurveTo(0, R * 0.38, R * 0.055, R * 0.3);
        ctx.quadraticCurveTo(R * 0.11, R * 0.22, R * 0.17, R * 0.3);
        ctx.lineWidth = lw * 0.9;
        ctx.strokeStyle = ink;
        ctx.stroke();
      } else if (recoil > 0.04) {
        ctx.beginPath();
        ctx.ellipse(0, R * 0.34, R * (0.11 + 0.09 * recoil), R * (0.07 + 0.2 * recoil), 0, 0, TAU);
        ctx.fillStyle = MOUTH_IN;
        ctx.fill();
        ctx.lineWidth = lw * 0.8;
        ctx.strokeStyle = ink;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(0, R * 0.22, R * 0.15, PI * 0.14, PI * 0.86);
        ctx.lineWidth = lw * 0.9;
        ctx.strokeStyle = ink;
        ctx.stroke();
      }

      if (tier === 2) {
        // 珍珠贝：嘴里含着一颗珍珠
        ctx.beginPath();
        ctx.arc(0, R * 0.4, R * 0.115, 0, TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = lw * 0.7;
        ctx.strokeStyle = shellLine;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(R * 0.03, R * 0.43, R * 0.06, 0, TAU);
        ctx.fillStyle = 'rgba(255,170,215,0.45)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(-R * 0.035, R * 0.365, R * 0.03, 0, TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      if (stunned > 0) {
        // 身上冒出几颗小电火花，一明一暗
        for (i = 0; i < 4; i++) {
          tw = 0.5 + 0.5 * sin(t * 6 + i * 1.9);
          ctx.save();
          ctx.globalAlpha *= (0.25 + 0.75 * tw) * (0.4 + 0.6 * stunned);
          boltPath(ctx, [-0.95, 0.9, -0.5, 0.62][i] * R, [-0.5, -0.72, -1.12, 0.62][i] * R, R * (0.17 + 0.05 * tw));
          ctx.fillStyle = '#fff6a8';
          ctx.fill();
          ctx.lineWidth = Math.max(1, lw * 0.6);
          ctx.strokeStyle = '#d98a00';
          ctx.stroke();
          ctx.restore();
        }
      }

      if (fxMagnet) {
        // 小磁铁吸在贝壳右侧，旁边两道慢慢扩散的吸力弧线
        ctx.save();
        ctx.translate(R * 1.02, R * 0.3);
        ctx.rotate(0.9);
        ctx.scale(R * 0.36, R * 0.36);
        LW = lw / (R * 0.36);
        iconMagnet(ctx, t);
        ctx.restore();
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#ff6b6b';
        ctx.lineWidth = lw * 0.8;
        for (i = 0; i < 2; i++) {
          var mp = ((t * 0.6 + i * 0.5) % 1 + 1) % 1;
          ctx.save();
          ctx.globalAlpha *= clamp(sin(mp * PI) * 1.4, 0, 1) * 0.8;
          ctx.beginPath();
          ctx.arc(R * 1.3, -R * 0.02, R * (0.2 + mp * 0.3), -PI * 0.72, -PI * 0.12);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();

      // 以下画在不随身体倾斜的坐标里
      if (tier > 1) {
        // 升级后的贝壳：身边一两颗慢慢明暗的小闪光；星光贝是三颗绕着转的星光
        var nOrb = tier === 5 ? 3 : (tier >= 3 ? 2 : 1);
        for (i = 0; i < nOrb; i++) {
          tw = 0.5 + 0.5 * sin(t * 1.8 + i * 2.2);
          var ox, oy;
          if (tier === 5) {
            var oa = t * 0.6 + i * TAU / 3;
            ox = cos(oa) * R * 1.45;
            oy = -R * 0.15 + sin(oa) * R * 0.55;
          } else {
            ox = (i ? -1 : 1) * R * 1.08;
            oy = -R * (i ? 0.62 : 0.95);
          }
          ctx.save();
          ctx.globalAlpha *= 0.5 + 0.5 * tw;
          sparklePath(ctx, ox, oy, R * (0.1 + 0.07 * tw));
          ctx.fillStyle = tier === 5 ? (i === 1 ? '#fff3a0' : '#ffffff') : '#ffffff';
          ctx.fill();
          ctx.lineWidth = Math.max(1, lw * 0.45);
          ctx.strokeStyle = tier === 5 ? '#7f92ea' : shellLine;
          ctx.stroke();
          ctx.restore();
        }
      }

      if (fxTriple) {
        // 三连发：瞄准方向上扇形排开的三颗小泡泡
        for (i = -1; i <= 1; i++) {
          var ta = angle + i * 0.5;
          var td = R * (1.5 + (i === 0 ? 0.12 : 0) + sin(t * 3 + i * 1.3) * 0.04);
          var tx = cos(ta) * td;
          var ty = sin(ta) * td;
          var tr = R * (i === 0 ? 0.2 : 0.17);
          ctx.beginPath();
          ctx.arc(tx, ty, tr, 0, TAU);
          ctx.fillStyle = 'rgba(200,240,255,0.55)';
          ctx.fill();
          ctx.lineWidth = Math.max(1, lw * 0.6);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.lineWidth = Math.max(1, lw * 0.35);
          ctx.strokeStyle = '#4fd1c5';
          ctx.beginPath();
          ctx.arc(tx, ty, tr + lw * 0.45, 0, TAU);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(tx - tr * 0.35, ty - tr * 0.35, tr * 0.22, 0, TAU);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      if (lsleep > 0) {
        // 睡着：头顶右上方慢慢飘起两个小 z，变大、两头渐隐
        var alphaZ = ctx.globalAlpha;
        for (i = 0; i < 2; i++) {
          var zu = (t * 0.2 + i * 0.5) % 1;
          if (zu < 0) zu += 1;
          var zs = R * (0.16 + 0.14 * zu);
          var zx = R * (0.75 + 0.55 * zu) + sin(zu * 5 + i) * R * 0.05;
          var zy = -R * (1.05 + 0.95 * zu);
          ctx.globalAlpha = alphaZ * sin(PI * zu) * lsleep * 0.95;
          ctx.beginPath();
          ctx.moveTo(zx - zs * 0.5, zy - zs * 0.5);
          ctx.lineTo(zx + zs * 0.5, zy - zs * 0.5);
          ctx.lineTo(zx - zs * 0.5, zy + zs * 0.5);
          ctx.lineTo(zx + zs * 0.5, zy + zs * 0.5);
          ctx.lineWidth = Math.max(2, zs * 0.42);
          ctx.strokeStyle = '#4a5aa8';
          ctx.stroke();
          ctx.lineWidth = Math.max(1, zs * 0.2);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        }
        ctx.globalAlpha = alphaZ;
      }
    } catch (e) { /* ignore */ }
    LW = savedLW;
    ctx.restore();
  }

  /* ───────────── 背景 ───────────── */

  var bgBare = null; // opts.bare 的那一份，单独缓存，结构同 bg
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
  // 把后面的绘制全部"关掉"（空裁剪区），用 g.restore() 恢复。随机数照常消耗，所以位置和正常画时一模一样。
  function noDraw(g) {
    g.save();
    g.beginPath();
    g.rect(0, 0, 0, 0);
    g.clip();
  }

  // mode（v16，给"被点的珊瑚"做局部贴片用）：0/省略 = 正常；1 = 不画第 spot 丛珊瑚；2 = 只画第 spot 丛珊瑚。
  // out 传数组时记下每丛珊瑚的位置。
  function paintStatic(g, w, h, s, sandTop, bare, mode, spot, out) {
    var rnd = makeRand(20240607);
    var i, xf, n;
    if (mode === 2) noDraw(g);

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
    if (bare) return;   // v15 鱼缸用：只要水和沙，不要小石子、石头、珊瑚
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

    if (mode === 2) g.restore();
    // 石头 + 珊瑚丛：分布在两侧，中间留给小贝壳
    var spots = [0.07, 0.2, 0.8, 0.93];
    if (w / h > 1.25) { spots.push(0.33); spots.push(0.67); }
    for (i = 0; i < spots.length; i++) {
      var cxf = spots[i] + (rnd() - 0.5) * 0.04;
      var cx = cxf * w;
      var baseY = sandY(cxf, sandTop, s, 1) + (14 + rnd() * 14) * s;
      var hh = Math.min((95 + rnd() * 60) * s, h * 0.24);
      var hideC = (mode === 1 && i === spot) || (mode === 2 && i !== spot);
      if (out) out.push({ cx: cx, baseY: baseY, hh: hh, two: i % 2 === 1 });
      if (mode === 2) noDraw(g);
      if (i % 2 === 0) {
        paintRock(g, cx + hh * 0.5, baseY + 4 * s, hh * 0.42, hh * 0.3, s);
      }
      if (mode === 2) g.restore();
      if (hideC) noDraw(g);
      paintCoral(g, i % 3, cx, baseY, hh, s, CORAL_COLORS[i % CORAL_COLORS.length], rnd);
      if (i % 2 === 1) {
        paintCoral(g, (i + 1) % 3, cx + hh * 0.62, baseY + 6 * s, hh * 0.6, s,
          CORAL_COLORS[(i + 2) % CORAL_COLORS.length], rnd);
      }
      if (hideC) g.restore();
      // 根部盖一点沙
      if (mode !== 2) {
        g.beginPath();
        g.ellipse(cx + hh * 0.15, baseY + 6 * s, hh * 0.75, 10 * s, 0, 0, TAU);
        g.fillStyle = '#fbdc98';
        g.fill();
      }
    }
  }

  function buildBackground(ctx, w, h, bare) {
    var s = Math.min(w, h) / 720;
    if (!(s > 0)) s = 1;
    var sandH = clamp(h * 0.15, 70 * s, 150 * s);
    if (sandH > h * 0.3) sandH = h * 0.3;
    var sandTop = h - sandH;
    var rnd = makeRand(977);
    var i, j, n;

    var b = {
      w: w, h: h, s: s, sc: 1, sandTop: sandTop, layer: null, bare: !!bare,
      spots: [], sprites: [], fx: [], ca: null,   // v16：珊瑚丛位置、被点过的珊瑚贴片、进行中的小效果、正在弹的珊瑚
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
    if (bare) b.weeds = [];
    var layer = makeCanvas(cw, ch);
    if (layer) {
      try {
        layer.g.setTransform(sc, 0, 0, sc, 0, 0);
        paintStatic(layer.g, w, h, s, sandTop, bare, 0, -1, b.spots);
        b.layer = layer;
      } catch (e) {
        b.layer = null;
        b.spots = [];
      }
    }
    return b;
  }

  function drawBackground(ctx, w, h, t, opts) {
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
      var b;
      if (opts && opts.bare) {
        if (!bgBare || bgBare.w !== w || bgBare.h !== h || Math.abs(bgBare.reqSc - sc) > 0.01) {
          bgBare = buildBackground(ctx, w, h, true);
          bgBare.reqSc = sc;
        }
        b = bgBare;
      } else {
        if (!bg || bg.w !== w || bg.h !== h || Math.abs(bg.reqSc - sc) > 0.01) {
          bg = buildBackground(ctx, w, h);
          bg.reqSc = sc;
        }
        b = bg;
      }
      bgLast = b;
      var s = b.s;
      var i, k;

      // 1) 静态层
      if (b.layer) {
        ctx.drawImage(b.layer.canvas, 0, 0, w, h);
      } else {
        ctx.save();
        paintStatic(ctx, w, h, s, b.sandTop, b.bare);
        ctx.restore();
      }

      // 1.5) v16：被点到的那丛珊瑚（平时什么都不画）
      if (b.ca) drawCoralPoke(ctx, b, t);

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
        var kick = 0;
        if (wd.pk !== undefined) {
          // v16：被点到后大幅摆动，约 1.5 秒内阻尼回落到正常的摆动
          var kd = t - wd.pk;
          if (kd >= 0 && kd < 1.5) kick = wd.pa * Math.exp(-2.2 * kd) * sin(kd * 8.5) * (1 - kd / 1.5);
          else wd.pk = undefined;
        }
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        for (k = 1; k <= SEG; k++) {
          var f = k / SEG;
          var nx = wd.x + wd.lean * f + sin(t * 1.3 + wd.ph + k * 0.65) * wd.amp * f * f;
          if (kick !== 0) nx += kick * f * f;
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
        if (bb.pc !== undefined) {
          // v16：被点破的气泡在这一趟里不再出现，下一趟从底下重新冒出来
          if (Math.floor((t * bb.sp + bb.off) / span) === bb.pc) continue;
          bb.pc = undefined;
        }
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

      // 4.5) v17：季节粒子（鱼缸的 bare 背景不画；没有 Game.season 时不画）
      if (!b.bare) {
        var sk = seasonKind();
        if (sk) drawSeason(ctx, b, t, sk);
      }

      // 5) v16：点出来的小效果（平时列表是空的）
      if (b.fx.length) drawBgFx(ctx, b, t);
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── v16：会回应的海底 ───────────── */

  var bgLast = null;      // 最近一次 drawBackground 用的那份背景，poke 作用在它上面
  var lastPeekFlag = false;

  function isQuiet() {
    try { return !!(Game.prefs && Game.prefs().quiet); } catch (e) { return false; }
  }

  function pushFx(b, e) {
    if (b.fx.length >= 14) b.fx.shift();
    b.fx.push(e);
  }

  // 点到线段的距离
  function segDist(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var l2 = dx * dx + dy * dy;
    var u = l2 > 0 ? clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1) : 0;
    var ex = x1 + dx * u - px, ey = y1 + dy * u - py;
    return Math.sqrt(ex * ex + ey * ey);
  }

  // 被点的那丛珊瑚的两张小贴片（第一次点到时才生成，之后复用）：
  // patch = 这块区域"没有这丛珊瑚"的背景，sprite = 单独的这丛珊瑚。弹的时候先盖 patch 再画变形的 sprite。
  function coralSprite(b, i) {
    if (b.sprites[i] !== undefined) return b.sprites[i];
    b.sprites[i] = null;
    var sp = b.spots[i];
    if (!sp || !b.layer) return null;
    try {
      var sc = b.sc, s = b.s;
      var x0 = Math.floor((sp.cx - sp.hh * 0.95) * sc) / sc;
      var y0 = Math.floor((sp.baseY - sp.hh * 1.2) * sc) / sc;
      var cw = Math.ceil((sp.hh * 2.25) * sc) + 1;
      var ch = Math.ceil((sp.hh * 1.38 + 12 * s) * sc) + 1;
      var pa = makeCanvas(cw, ch), sr = makeCanvas(cw, ch);
      if (!pa || !sr) return null;
      pa.g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
      paintStatic(pa.g, b.w, b.h, s, b.sandTop, false, 1, i);
      sr.g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
      paintStatic(sr.g, b.w, b.h, s, b.sandTop, false, 2, i);
      b.sprites[i] = { patch: pa.canvas, sprite: sr.canvas, x0: x0, y0: y0, w: cw / sc, h: ch / sc };
    } catch (e) {
      b.sprites[i] = null;
    }
    return b.sprites[i];
  }

  function drawCoralPoke(ctx, b, t) {
    var ca = b.ca;
    var dt = t - ca.t0;
    var q = b.sprites[ca.i];
    var sp = b.spots[ca.i];
    if (!(dt >= 0 && dt < 0.7) || !q || !sp) { b.ca = null; return; }
    var k = dt / 0.7;
    // 先缩一下，再弹过头一点，最后回到原样（起止都是 0，不会跳）
    var d = sin(k * PI * 3) * Math.exp(-2.6 * k) * (1 - k) * ca.amp;
    ctx.save();
    ctx.drawImage(q.patch, q.x0, q.y0, q.w, q.h);
    ctx.translate(sp.cx, sp.baseY);
    ctx.scale(1 + d * 0.45, 1 - d);
    ctx.translate(-sp.cx, -sp.baseY);
    ctx.drawImage(q.sprite, q.x0, q.y0, q.w, q.h);
    ctx.restore();
    // 根部那点沙盖回去
    ctx.beginPath();
    ctx.ellipse(sp.cx + sp.hh * 0.15, sp.baseY + 6 * b.s, sp.hh * 0.75, 10 * b.s, 0, 0, TAU);
    ctx.fillStyle = '#fbdc98';
    ctx.fill();
  }

  function fxStar(ctx, r, blink) {
    var i;
    ctx.beginPath();
    for (i = 0; i < 10; i++) {
      var a = -PI / 2 + i * PI / 5;
      var rr = (i % 2) ? r * 0.52 : r;
      if (i === 0) ctx.moveTo(cos(a) * rr, sin(a) * rr);
      else ctx.lineTo(cos(a) * rr, sin(a) * rr);
    }
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#ffa94d';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.13);
    ctx.strokeStyle = '#b86a1e';
    ctx.stroke();
    ctx.lineCap = 'round';
    for (i = -1; i <= 1; i += 2) {
      if (blink) {
        ctx.beginPath();
        ctx.arc(i * r * 0.2, -r * 0.12, r * 0.1, PI * 0.15, PI * 0.85);
        ctx.lineWidth = Math.max(1, r * 0.07);
        ctx.strokeStyle = INK;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(i * r * 0.2, -r * 0.08, r * 0.11, 0, TAU);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(i * r * 0.2 - r * 0.03, -r * 0.12, r * 0.04, 0, TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(i * r * 0.36, r * 0.07, r * 0.09, r * 0.06, 0, 0, TAU);
      ctx.fillStyle = CHEEK;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, r * 0.02, r * 0.11, PI * 0.15, PI * 0.85);
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  function drawBgFx(ctx, b, t) {
    var s = b.s;
    var a0 = ctx.globalAlpha;
    var i, j, k;
    for (i = b.fx.length - 1; i >= 0; i--) {
      var e = b.fx[i];
      var dt = t - e.t0;
      if (!(dt >= 0 && dt < e.dur)) { b.fx.splice(i, 1); continue; }
      k = dt / e.dur;
      if (e.kind === 'ring') {
        // 气泡破掉：一个往外扩、慢慢淡掉的小圆环 + 四颗小水珠
        ctx.globalAlpha = a0 * (1 - k) * 0.9;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (1 + 1.3 * k), 0, TAU);
        ctx.lineWidth = Math.max(1, 1.8 * s * (1 - 0.5 * k));
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        for (j = 0; j < 4; j++) {
          var da = j * PI / 2 + 0.6;
          var dd = e.r * (1.2 + 1.6 * k);
          ctx.moveTo(e.x + cos(da) * dd + 1.4 * s, e.y + sin(da) * dd);
          ctx.arc(e.x + cos(da) * dd, e.y + sin(da) * dd, Math.max(0.6, 1.4 * s), 0, TAU);
        }
        ctx.fill();
      } else if (e.kind === 'cb') {
        // 珊瑚冒出的三颗小泡泡
        for (j = 0; j < 3; j++) {
          var kk = clamp((dt - j * 0.1) / (e.dur - 0.2), 0, 1);
          if (kk <= 0 || kk >= 1) continue;
          ctx.globalAlpha = a0 * Math.sqrt(sin(PI * kk));
          ctx.beginPath();
          ctx.arc(e.x + (j - 1) * e.r * 0.5 + sin(kk * 6 + j * 2) * 5 * s, e.y - kk * (46 + j * 16) * s * e.amp, (3.5 + j * 1.2) * s, 0, TAU);
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fill();
          ctx.lineWidth = Math.max(1, 1.6 * s);
          ctx.strokeStyle = 'rgba(255,255,255,0.8)';
          ctx.stroke();
        }
      } else if (e.kind === 'sand') {
        // 扬起一小撮沙：几粒沙子往上蹦一下再落回去
        ctx.globalAlpha = a0 * (1 - k * k);
        for (j = 0; j < e.n; j++) {
          var sa = -PI / 2 + (e.n > 1 ? j / (e.n - 1) - 0.5 : 0) * 1.7;
          var sv = (34 + (j * 37) % 22) * s * e.amp;
          ctx.beginPath();
          ctx.arc(e.x + cos(sa) * sv * k, e.y + sin(sa) * sv * k * 1.5 + 62 * s * e.amp * k * k, (2 + j % 3) * s, 0, TAU);
          ctx.fillStyle = (j % 2) ? '#f7dc9a' : '#d9a85a';
          ctx.fill();
        }
      } else if (e.kind === 'peek') {
        // 小海星从沙里探出来，眨眨眼，再缩回去
        var up = dt < 0.35 ? dt / 0.35 : (dt > e.dur - 0.35 ? (e.dur - dt) / 0.35 : 1);
        up = up * up * (3 - 2 * up);
        var blink = (dt > 0.8 && dt < 0.95) || (dt > 1.2 && dt < 1.35);
        var sr = e.r;
        ctx.globalAlpha = a0;
        ctx.save();
        ctx.beginPath();
        ctx.rect(e.x - sr * 2, e.y - sr * 3, sr * 4, sr * 3);
        ctx.clip();
        ctx.translate(e.x, e.y + sr * 1.1 - up * sr * 1.45);
        ctx.rotate(sin(dt * 3) * 0.08 * up);
        fxStar(ctx, sr, blink);
        ctx.restore();
        // 洞口的一小堆沙，把切口盖住
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + sr * 0.05, sr * 1.25, sr * 0.3, 0, 0, TAU);
        ctx.fillStyle = '#f5cf80';
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(e.x, e.y - sr * 0.02, sr * 1.05, sr * 0.17, 0, 0, TAU);
        ctx.fillStyle = '#ffe7a8';
        ctx.fill();
      }
    }
    ctx.globalAlpha = a0;
  }

  // 点一下背景：只在这里做命中检测。返回 'weed' | 'bubble' | 'coral' | 'sand' | null。
  function poke(x, y, t) {
    lastPeekFlag = false;
    var b = bgLast;
    try {
      if (!b) return null;
      x = num(x, NaN); y = num(y, NaN); t = num(t, NaN);
      if (x !== x || y !== y || t !== t) return null;
      if (x < 0 || y < 0 || x > b.w || y > b.h) return null;
      var s = b.s;
      var quiet = isQuiet();
      var amp = quiet ? 0.5 : 1;
      var i, k;

      // 1) 海草：离哪一片最近就算点中哪一片，同一丛里挨着的也跟着晃
      var best = -1, bestD = 1e9;
      for (i = 0; i < b.weeds.length; i++) {
        var wd = b.weeds[i];
        if (x < wd.x - wd.hh * 0.5 || x > wd.x + wd.hh * 0.5 || y > wd.y + 12 * s || y < wd.y - wd.hh - 16 * s) continue;
        var lx = wd.x, ly = wd.y;
        for (k = 1; k <= 6; k++) {
          var f = k / 6;
          var nx = wd.x + wd.lean * f + sin(t * 1.3 + wd.ph + k * 0.65) * wd.amp * f * f;
          var ny = wd.y - wd.hh * f;
          var d = segDist(x, y, lx, ly, nx, ny) - wd.wd * 0.5;
          if (d < bestD) { bestD = d; best = i; }
          lx = nx; ly = ny;
        }
      }
      if (best >= 0 && bestD <= 11 * s) {
        var hit = b.weeds[best];
        var dirS = x < hit.x + hit.lean * 0.5 ? 1 : -1;       // 往被点的反方向先倒过去
        for (i = 0; i < b.weeds.length; i++) {
          var w2 = b.weeds[i];
          if (Math.abs(w2.x - hit.x) > 34 * s) continue;
          w2.pk = t;
          w2.pa = dirS * (w2.amp * 2.2 + 16 * s) * amp * (i === best ? 1 : 0.6);
        }
        return 'weed';
      }

      // 2) 上升的小气泡
      var span = b.h + 60 * s;
      for (i = 0; i < b.bubbles.length; i++) {
        var bb = b.bubbles[i];
        var cyc = Math.floor((t * bb.sp + bb.off) / span);
        if (bb.pc === cyc) continue;
        var trav = (t * bb.sp + bb.off) % span;
        if (trav < 0) trav += span;
        var by = b.h + 30 * s - trav;
        var bx = bb.xf * b.w + sin(t * 0.9 + bb.ph) * bb.wob;
        var hr = bb.r + 13 * s;
        if ((x - bx) * (x - bx) + (y - by) * (y - by) <= hr * hr) {
          bb.pc = cyc;
          pushFx(b, { kind: 'ring', x: bx, y: by, r: bb.r, t0: t, dur: 0.4 });
          return 'bubble';
        }
      }

      // 3) 珊瑚丛
      for (i = 0; i < b.spots.length; i++) {
        var sp = b.spots[i];
        if (x < sp.cx - sp.hh * 0.6 || x > sp.cx + sp.hh * (sp.two ? 1.05 : 0.6) || y > sp.baseY + sp.hh * 0.04 || y < sp.baseY - sp.hh * 0.95) continue;
        if (coralSprite(b, i)) b.ca = { i: i, t0: t, amp: 0.2 * amp };
        pushFx(b, { kind: 'cb', x: sp.cx + (sp.two ? sp.hh * 0.25 : 0), y: sp.baseY - sp.hh * 0.75, r: sp.hh * 0.3, t0: t, dur: 1.1, amp: amp });
        return 'coral';
      }

      // 4) 沙地
      if (y >= sandY(x / b.w, b.sandTop, s, 1) - 2 * s) {
        pushFx(b, { kind: 'sand', x: x, y: y, t0: t, dur: 0.55, n: quiet ? 4 : 7, amp: amp });
        if (!quiet && Math.random() < 1 / 6) {
          var busy = false;
          for (i = 0; i < b.fx.length; i++) if (b.fx[i].kind === 'peek' && t - b.fx[i].t0 >= 0 && t - b.fx[i].t0 < b.fx[i].dur) busy = true;
          if (!busy) {
            var pr = clamp(20 * s, 9, 40);
            pushFx(b, { kind: 'peek', x: clamp(x, pr * 1.5, b.w - pr * 1.5), y: Math.min(y, b.h - pr * 0.4), r: pr, t0: t, dur: 2.0 });
            lastPeekFlag = true;
          }
        }
        return 'sand';
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function lastPeek() { return lastPeekFlag; }

  /* ───────────── v7：道具图标 / 齿轮 / 飘雪层 ───────────── */

  // 以下图标都在"单位坐标"里画：1 = 外接半径 r，全部内容落在半径 1 以内

  function rrect(g, x, y, w, h, rad) {
    g.beginPath();
    g.moveTo(x + rad, y);
    g.lineTo(x + w - rad, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rad);
    g.lineTo(x + w, y + h - rad);
    g.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    g.lineTo(x + rad, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rad);
    g.lineTo(x, y + rad);
    g.quadraticCurveTo(x, y, x + rad, y);
    g.closePath();
  }

  function iconStar(g, x, y, r, rot) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -PI / 2 + i * PI / 5;
      var rad = (i % 2 === 0) ? r * 0.84 : r * 0.44;
      if (i === 0) g.moveTo(cos(a) * rad, sin(a) * rad);
      else g.lineTo(cos(a) * rad, sin(a) * rad);
    }
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = r * 0.16 + LW * 2;
    g.strokeStyle = '#d97f00';
    g.stroke();
    g.fillStyle = '#ffd93d';
    g.fill();
    g.lineWidth = r * 0.16;
    g.strokeStyle = '#ffd93d';
    g.stroke();
    ell(g, -r * 0.2, -r * 0.24, r * 0.17, r * 0.09, -0.6);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fill();
    g.restore();
  }

  function iconSparkle(g, x, y, r, fill, line) {
    sparklePath(g, x, y, r);
    g.lineJoin = 'round';
    fillStroke(g, fill, line, LW * 0.7);
  }

  // 超级泡泡：一个带星光的大泡泡
  function iconGiant(g, t) {
    var p = 1 + sin(t * 2) * 0.025;
    g.save();
    g.scale(p, 2 - p);
    circ(g, -0.04, 0.06, 0.8);
    fillStroke(g, '#c4ecff', '#2f8fd6');
    circ(g, -0.04, 0.06, 0.62);
    g.fillStyle = '#e4f7ff';
    g.fill();
    g.lineCap = 'round';
    g.beginPath();
    g.arc(-0.04, 0.06, 0.6, PI * 1.1, PI * 1.4);
    strokeOnly(g, '#ffffff', 0.13);
    circ(g, 0.2, -0.5, 0.06);
    g.fillStyle = '#ffffff';
    g.fill();
    g.beginPath();
    g.arc(-0.04, 0.06, 0.6, PI * 0.15, PI * 0.4);
    strokeOnly(g, '#8fd3ff', 0.08);
    g.restore();
    var tw = 0.5 + 0.5 * sin(t * 2.4);
    iconSparkle(g, 0.02, 0.1, 0.3 + 0.04 * tw, '#ffe35a', '#d98a00');
    iconSparkle(g, 0.68, -0.66, 0.2 + 0.05 * (1 - tw), '#ffe35a', '#d98a00');
    iconSparkle(g, -0.74, 0.62, 0.13 + 0.03 * tw, '#ffffff', '#2f8fd6');
  }

  // 冰雪花：六角雪花
  function iconFreeze(g, t) {
    var i;
    g.save();
    g.rotate(sin(t * 0.8) * 0.14);
    g.beginPath();
    for (i = 0; i < 6; i++) {
      var a = i * PI / 3 - PI / 2;
      var ca = cos(a);
      var sa = sin(a);
      g.moveTo(0, 0);
      g.lineTo(ca * 0.8, sa * 0.8);
      // 两根小分叉
      g.moveTo(ca * 0.5, sa * 0.5);
      g.lineTo(ca * 0.5 + cos(a + 0.85) * 0.26, sa * 0.5 + sin(a + 0.85) * 0.26);
      g.moveTo(ca * 0.5, sa * 0.5);
      g.lineTo(ca * 0.5 + cos(a - 0.85) * 0.26, sa * 0.5 + sin(a - 0.85) * 0.26);
    }
    tube(g, 0.15, '#dff6ff', '#2f8fd6');
    circ(g, 0, 0, 0.17);
    fillStroke(g, '#ffffff', '#2f8fd6');
    g.restore();
    var tw = 0.5 + 0.5 * sin(t * 2.2);
    iconSparkle(g, 0.62, -0.62, 0.13 + 0.05 * tw, '#ffffff', '#2f8fd6');
  }

  function magnetPath(g, y0) {
    g.beginPath();
    g.moveTo(-0.4, y0);
    g.lineTo(-0.4, 0.12);
    g.arc(0, 0.12, 0.4, PI, 0, true);
    g.lineTo(0.4, y0);
  }

  // 小磁铁：红色 U 形磁铁，两极之间一道小闪电
  function iconMagnet(g, t) {
    g.save();
    g.rotate(-0.3 + sin(t * 2) * 0.05);
    g.translate(0, 0.1);
    g.lineCap = 'butt';
    g.lineJoin = 'round';
    // 描边（比磁铁本体两端各长出一个描边宽度）
    magnetPath(g, -0.72 - LW);
    strokeOnly(g, '#9c2233', 0.34 + LW * 2);
    // 红色本体
    magnetPath(g, -0.72);
    strokeOnly(g, '#ff5a5f', 0.34);
    // 银白色两极
    g.beginPath();
    g.moveTo(-0.4, -0.72); g.lineTo(-0.4, -0.46);
    g.moveTo(0.4, -0.72); g.lineTo(0.4, -0.46);
    strokeOnly(g, '#f3f7ff', 0.34);
    g.beginPath();
    g.moveTo(-0.57, -0.46); g.lineTo(-0.23, -0.46);
    g.moveTo(0.23, -0.46); g.lineTo(0.57, -0.46);
    strokeOnly(g, '#9c2233', LW);
    // 高光
    g.lineCap = 'round';
    g.beginPath();
    g.arc(0, 0.12, 0.47, PI * 0.62, PI * 0.9);
    strokeOnly(g, 'rgba(255,255,255,0.55)', 0.07);
    // 小闪电
    var p = 1 + sin(t * 3) * 0.06;
    g.translate(0, -0.34);
    g.scale(p, p);
    g.beginPath();
    g.moveTo(0.06, -0.3);
    g.lineTo(-0.14, 0.03);
    g.lineTo(-0.01, 0.03);
    g.lineTo(-0.07, 0.3);
    g.lineTo(0.14, -0.05);
    g.lineTo(0.01, -0.05);
    g.closePath();
    fillStroke(g, '#ffe35a', '#d98a00', LW * 0.8);
    g.restore();
  }

  // 双倍星星：两颗叠在一起的星星
  function iconDouble(g, t) {
    var w = sin(t * 2) * 0.05;
    iconStar(g, -0.26, -0.24, 0.66, -0.25 - w);
    iconStar(g, 0.22, 0.2, 0.76, 0.12 + w);
    var tw = 0.5 + 0.5 * sin(t * 2.6);
    iconSparkle(g, 0.7, -0.62, 0.13 + 0.05 * tw, '#ffffff', '#d97f00');
  }

  // 泡泡雨：小云朵下落几颗泡泡
  function iconRain(g, t) {
    var i;
    // 泡泡（循环下落，两端淡入淡出，不闪）
    for (i = 0; i < 3; i++) {
      var ph = ((t * 0.4 + i * 0.37) % 1 + 1) % 1;
      var bx = -0.46 + i * 0.46;
      var by = 0.12 + ph * 0.62;
      var fade = clamp(sin(ph * PI) * 3, 0, 1);
      g.save();
      g.globalAlpha *= fade;
      circ(g, bx, by, 0.155);
      fillStroke(g, '#c4ecff', '#2f8fd6', LW * 0.85);
      circ(g, bx - 0.05, by - 0.05, 0.045);
      g.fillStyle = '#ffffff';
      g.fill();
      g.restore();
    }
    // 云朵（先整体描边再整体填色，轮廓连成一体）
    g.save();
    g.translate(0, sin(t * 1.6) * 0.03);
    var pass;
    for (pass = 0; pass < 2; pass++) {
      g.beginPath();
      g.moveTo(-0.12, -0.42); g.arc(-0.42, -0.42, 0.3, 0, TAU);
      g.moveTo(0.4, -0.56); g.arc(0.02, -0.56, 0.38, 0, TAU);
      g.moveTo(0.74, -0.4); g.arc(0.46, -0.4, 0.28, 0, TAU);
      g.moveTo(0.62, -0.26); g.ellipse(0, -0.26, 0.62, 0.17, 0, 0, TAU);
      if (pass === 0) {
        g.lineJoin = 'round';
        strokeOnly(g, '#4a7fd0', LW * 2);
      } else {
        g.fillStyle = '#ffffff';
        g.fill();
      }
    }
    // 云朵的小脸
    g.fillStyle = INK;
    circ(g, -0.16, -0.44, 0.055); g.fill();
    circ(g, 0.2, -0.44, 0.055); g.fill();
    g.lineCap = 'round';
    g.beginPath();
    g.arc(0.02, -0.4, 0.1, PI * 0.2, PI * 0.8);
    strokeOnly(g, INK, LW * 0.7);
    ell(g, -0.32, -0.33, 0.08, 0.05);
    g.fillStyle = CHEEK;
    g.fill();
    ell(g, 0.36, -0.33, 0.08, 0.05);
    g.fill();
    g.restore();
  }

  // 小鱼饵：一罐彩色小饼干，标签上有条小鱼
  function iconBait(g, t) {
    var i;
    g.save();
    g.rotate(sin(t * 2) * 0.05);
    // 罐身
    rrect(g, -0.54, -0.36, 1.08, 1.2, 0.24);
    fillStroke(g, '#fff6e0', '#b0621a');
    // 罐里的彩色小饼干
    var bx = [-0.3, 0.02, 0.32, -0.16, 0.2];
    var by = [-0.14, -0.2, -0.12, 0.6, 0.62];
    for (i = 0; i < 5; i++) {
      circ(g, bx[i], by[i], 0.115);
      g.fillStyle = RAINBOW[(i * 2 + 1) % 6];
      g.fill();
    }
    // 标签 + 小鱼
    rrect(g, -0.42, 0.02, 0.84, 0.42, 0.1);
    fillStroke(g, '#ffffff', '#b0621a', LW * 0.7);
    g.beginPath();
    g.moveTo(-0.1, 0.23);
    g.lineTo(-0.28, 0.11);
    g.lineTo(-0.28, 0.35);
    g.closePath();
    g.fillStyle = '#ff7a2f';
    g.fill();
    ell(g, 0.06, 0.23, 0.21, 0.13);
    g.fill();
    circ(g, 0.15, 0.2, 0.035);
    g.fillStyle = INK;
    g.fill();
    // 高光
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-0.42, -0.14);
    g.lineTo(-0.42, 0.56);
    strokeOnly(g, 'rgba(255,255,255,0.8)', 0.06);
    // 盖子
    rrect(g, -0.64, -0.66, 1.28, 0.34, 0.13);
    fillStroke(g, '#ff9f43', '#b0621a');
    ell(g, -0.3, -0.56, 0.2, 0.045);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fill();
    g.restore();
    // 蹦出来的一粒小饼干
    var hop = Math.abs(sin(t * 2.2));
    circ(g, 0.62, -0.72 - hop * 0.1, 0.1);
    fillStroke(g, RAINBOW[3], '#2f8a3a', LW * 0.7);
  }

  // 未知道具：礼物盒
  function iconGift(g, t) {
    g.save();
    g.rotate(sin(t * 2) * 0.05);
    rrect(g, -0.6, -0.14, 1.2, 0.9, 0.14);
    fillStroke(g, '#ff7eb6', '#a8406e');
    g.fillStyle = '#ffd93d';
    g.fillRect(-0.12, -0.14, 0.24, 0.9);
    // 蝴蝶结
    circ(g, -0.24, -0.62, 0.2);
    fillStroke(g, '#ffd93d', '#d98a00');
    circ(g, 0.24, -0.62, 0.2);
    fillStroke(g, '#ffd93d', '#d98a00');
    // 盒盖
    rrect(g, -0.7, -0.46, 1.4, 0.36, 0.12);
    fillStroke(g, '#ff9ec4', '#a8406e');
    g.fillStyle = '#ffd93d';
    g.fillRect(-0.12, -0.46, 0.24, 0.36);
    rrect(g, -0.6, -0.14, 1.2, 0.9, 0.14);
    strokeOnly(g, '#a8406e');
    rrect(g, -0.7, -0.46, 1.4, 0.36, 0.12);
    strokeOnly(g, '#a8406e');
    circ(g, 0, -0.54, 0.11);
    fillStroke(g, '#ffe77a', '#d98a00');
    g.restore();
  }

  /* ───────────── v9：护盾 / 彩虹网图标、泡泡裂纹、小锁 ───────────── */

  function shieldPath(g) {
    g.beginPath();
    g.moveTo(-0.68, -0.58);
    g.quadraticCurveTo(-0.3, -0.6, 0, -0.84);
    g.quadraticCurveTo(0.3, -0.6, 0.68, -0.58);
    g.bezierCurveTo(0.72, 0.2, 0.4, 0.62, 0, 0.88);
    g.bezierCurveTo(-0.4, 0.62, -0.72, 0.2, -0.68, -0.58);
    g.closePath();
  }

  // 泡泡护盾：金色盾牌，中间一个泡泡
  function iconShield(g, t) {
    g.save();
    g.rotate(sin(t * 1.8) * 0.04);
    shieldPath(g);
    fillStroke(g, '#ffc83d', '#b87400');
    g.save();
    g.scale(0.76, 0.76);
    shieldPath(g);
    g.fillStyle = '#ffe9a6';
    g.fill();
    g.restore();
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-0.5, -0.4);
    g.quadraticCurveTo(-0.52, 0.05, -0.36, 0.3);
    strokeOnly(g, 'rgba(255,255,255,0.75)', 0.07);
    // 泡泡
    var p = 1 + sin(t * 2.2) * 0.03;
    circ(g, 0, -0.04, 0.37 * p);
    fillStroke(g, '#c4ecff', '#2f8fd6');
    g.beginPath();
    g.arc(0, -0.04, 0.25 * p, PI * 1.1, PI * 1.42);
    strokeOnly(g, '#ffffff', 0.08);
    g.restore();
    var tw = 0.5 + 0.5 * sin(t * 2.4);
    iconSparkle(g, 0.66, -0.66, 0.14 + 0.05 * tw, '#ffffff', '#b87400');
  }

  // 彩虹网：扇形张开的彩虹色渔网
  function iconNet(g, t) {
    var i;
    var oy = 0.74;
    var a0 = -PI / 2 - 0.86;
    var a1 = -PI / 2 + 0.86;
    g.save();
    g.translate(0, oy);
    g.rotate(sin(t * 1.8) * 0.05);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // 先把整张网描一遍深色边
    g.beginPath();
    for (i = 0; i < 5; i++) {
      var rr = 0.42 + i * 0.2;
      g.moveTo(cos(a0) * rr, sin(a0) * rr);
      g.arc(0, 0, rr, a0, a1);
    }
    for (i = 0; i < 5; i++) {
      var ar = a0 + (a1 - a0) * i / 4;
      g.moveTo(0, 0);
      g.lineTo(cos(ar) * 1.22, sin(ar) * 1.22);
    }
    strokeOnly(g, '#6a4bb0', 0.085 + LW * 2);
    // 放射状的网绳
    g.beginPath();
    for (i = 0; i < 5; i++) {
      var ab = a0 + (a1 - a0) * i / 4;
      g.moveTo(0, 0);
      g.lineTo(cos(ab) * 1.22, sin(ab) * 1.22);
    }
    strokeOnly(g, '#fff6e0', 0.085);
    // 五圈彩虹色的横绳
    for (i = 0; i < 5; i++) {
      var rc = 0.42 + i * 0.2;
      g.beginPath();
      g.arc(0, 0, rc, a0, a1);
      strokeOnly(g, RAINBOW[(5 - i) % 6], 0.085);
    }
    // 收口的小金球和两角的小浮球
    circ(g, 0, 0, 0.13);
    fillStroke(g, '#ffd93d', '#b87400');
    circ(g, cos(a0) * 1.22, sin(a0) * 1.22, 0.1);
    fillStroke(g, '#ff7eb6', '#a8406e', LW * 0.8);
    circ(g, cos(a1) * 1.22, sin(a1) * 1.22, 0.1);
    fillStroke(g, '#ff7eb6', '#a8406e', LW * 0.8);
    g.restore();
    var tw = 0.5 + 0.5 * sin(t * 2.4);
    iconSparkle(g, 0.0, -0.62, 0.1 + 0.04 * tw, '#ffffff', '#6a4bb0');
  }

  // 裂纹表：每条 = 起点角度 + 4 段的左右偏折 + 分叉方向（固定，不随机，保证每帧一致）
  var CRACKS = [
    [-1.05, 0.5, -0.7, 0.6, -0.4, 1],
    [0.55, -0.6, 0.6, -0.5, 0.5, -1],
    [2.5, 0.6, -0.5, 0.7, -0.6, 1],
    [-2.6, -0.5, 0.7, -0.6, 0.4, -1],
    [1.55, 0.6, -0.6, 0.5, -0.5, 1],
    [-0.1, -0.6, 0.5, -0.7, 0.5, -1]
  ];

  function drawBubbleCracks(ctx, x, y, r, amount, t) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 2)) return;
    amount = clamp(num(amount, 0), 0, 1);
    if (amount <= 0.001) return;
    t = num(t, 0);
    ctx.save();
    try {
      ctx.translate(num(x, 0), num(y, 0));
      // 轻轻晃一晃，像泡泡在抖，但不闪
      ctx.rotate(sin(t * 7) * 0.012 * amount);
      var lw = clamp(r * 0.03, 1.5, 2 + r * 0.008);
      var n = CRACKS.length;
      var pass, i, k;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // 两遍：先浅蓝粗线做底，再白色细线，卡通感的"咔嚓"纹
      for (pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (i = 0; i < n; i++) {
          // 第 i 条在 amount 超过 i/n 的一半进度时开始出现，之后一直随 amount 变长
          var grow = clamp((amount - i / n * 0.6) / 0.4, 0, 1);
          if (grow <= 0) continue;
          var c = CRACKS[i];
          // 向内的总长度（× r）：最长也只到半径的六成处，不盖住泡泡正中的小脸
          var len = (0.16 + 0.24 * amount) * grow;
          var seg = len / 4;
          var ang = c[0];
          var rad = 0.93;
          var px = cos(ang) * rad * r;
          var py = sin(ang) * rad * r;
          ctx.moveTo(px, py);
          for (k = 1; k <= 4; k++) {
            rad -= seg;
            ang = c[0] + c[k] * 0.085;                  // 小幅左右折，圆头圆角，不像闪电
            px = cos(ang) * rad * r;
            py = sin(ang) * rad * r;
            ctx.lineTo(px, py);
            if (k === 2 && grow > 0.5) {
              // 一根小分叉
              var ba = ang + c[5] * 0.24;
              var br = rad - seg * 0.7 * (grow - 0.5) * 2;
              ctx.lineTo(cos(ba) * br * r, sin(ba) * br * r);
              ctx.moveTo(px, py);
            }
          }
        }
        ctx.lineWidth = pass === 0 ? lw * 2 : lw;
        ctx.strokeStyle = pass === 0 ? 'rgba(130,200,245,0.7)' : '#ffffff';
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  function drawLock(ctx, x, y, r) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    ctx.save();
    try {
      ctx.translate(num(x, 0), num(y, 0) - r * 0.08);
      r *= 0.95;   // 连描边一起收进半径 r 以内
      var lw = clamp(r * 0.1, 1, 2 + r * 0.04);
      ctx.lineJoin = 'round';
      // 锁梁：先深色粗线再银白细线
      var sw = r * 0.2;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, r * 0.08);
      ctx.lineTo(-r * 0.36, -r * 0.3);
      ctx.arc(0, -r * 0.3, r * 0.36, PI, 0);
      ctx.lineTo(r * 0.36, r * 0.08);
      ctx.lineWidth = sw + lw * 2;
      ctx.strokeStyle = '#5d6b8c';
      ctx.stroke();
      ctx.lineWidth = sw;
      ctx.strokeStyle = '#eef3fb';
      ctx.stroke();
      // 锁身
      var bw = r * 1.3;
      var bh = r * 0.92;
      var bx = -bw / 2;
      var by = r * 0.02;
      var rad = r * 0.24;
      ctx.beginPath();
      ctx.moveTo(bx + rad, by);
      ctx.lineTo(bx + bw - rad, by);
      ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + rad);
      ctx.lineTo(bx + bw, by + bh - rad);
      ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - rad, by + bh);
      ctx.lineTo(bx + rad, by + bh);
      ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - rad);
      ctx.lineTo(bx, by + rad);
      ctx.quadraticCurveTo(bx, by, bx + rad, by);
      ctx.closePath();
      ctx.fillStyle = '#ffcf4d';
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = '#b87400';
      ctx.stroke();
      // 高光
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, by + bh * 0.24, r * 0.17, r * 0.07, -0.3, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fill();
      // 钥匙孔
      ctx.fillStyle = '#8a5200';
      ctx.beginPath();
      ctx.arc(0, by + bh * 0.42, r * 0.14, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.065, by + bh * 0.46);
      ctx.lineTo(r * 0.065, by + bh * 0.46);
      ctx.lineTo(r * 0.1, by + bh * 0.76);
      ctx.lineTo(-r * 0.1, by + bh * 0.76);
      ctx.closePath();
      ctx.fill();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── v10：升级珍珠 / 泡泡水 / 三连发图标，作用对象角标 ───────────── */

  // "升级"的向上小箭头（绿色，圆角）
  function iconUpArrow(g, x, y, s) {
    g.beginPath();
    g.moveTo(x, y - s);
    g.lineTo(x + s * 0.85, y - s * 0.05);
    g.lineTo(x + s * 0.34, y - s * 0.05);
    g.lineTo(x + s * 0.34, y + s * 0.9);
    g.lineTo(x - s * 0.34, y + s * 0.9);
    g.lineTo(x - s * 0.34, y - s * 0.05);
    g.lineTo(x - s * 0.85, y - s * 0.05);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, '#6fdc6a', '#278a3c');
  }

  function iconSmallBubble(g, x, y, r) {
    circ(g, x, y, r);
    fillStroke(g, '#c4ecff', '#2f8fd6', LW * 0.85);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(x, y, r * 0.62, PI * 1.1, PI * 1.42);
    strokeOnly(g, '#ffffff', Math.max(LW * 0.6, r * 0.16));
  }

  // 升级珍珠：发光的珍珠 + 向上的小箭头
  function iconPearl(g, t) {
    var gl = 0.5 + 0.5 * sin(t * 2);
    g.save();
    g.globalAlpha *= 0.3 + 0.12 * gl;
    g.fillStyle = '#ffd6f5';
    circ(g, -0.12, 0.16, 0.8); g.fill();
    circ(g, -0.12, 0.16, 0.68); g.fill();
    g.restore();
    circ(g, -0.12, 0.16, 0.54);
    g.fillStyle = '#fff8fd';
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.1, 0.42, 0.42, 0.34);
    g.fillStyle = 'rgba(255,170,215,0.42)';
    g.fill();
    ell(g, -0.42, 0.34, 0.3, 0.3);
    g.fillStyle = 'rgba(160,210,255,0.42)';
    g.fill();
    g.restore();
    circ(g, -0.12, 0.16, 0.54);
    strokeOnly(g, '#a488c2');
    ell(g, -0.3, -0.06, 0.17, 0.1, -0.6);
    g.fillStyle = '#ffffff';
    g.fill();
    iconUpArrow(g, 0.58, -0.5 - gl * 0.05, 0.3);
    iconSparkle(g, -0.72, -0.5, 0.1 + 0.04 * gl, '#ffffff', '#a488c2');
  }

  // 泡泡水：一小瓶泡泡水 + 吹泡泡圈 + 向上的小箭头
  function iconSoap(g, t) {
    var gl = 0.5 + 0.5 * sin(t * 2);
    g.save();
    g.rotate(-0.08 + sin(t * 1.8) * 0.04);
    // 瓶口和瓶盖
    rrect(g, -0.44, -0.5, 0.36, 0.3, 0.08);
    fillStroke(g, '#ff9ec4', '#b8527f');
    // 瓶身
    rrect(g, -0.62, -0.24, 0.72, 1.08, 0.2);
    fillStroke(g, '#8fe3d0', '#2a8a7a');
    rrect(g, -0.52, 0.1, 0.52, 0.46, 0.1);
    g.fillStyle = '#ffffff';
    g.fill();
    iconSmallBubble(g, -0.26, 0.33, 0.15);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-0.5, -0.08);
    g.lineTo(-0.5, 0.0);
    strokeOnly(g, 'rgba(255,255,255,0.8)', 0.07);
    // 吹泡泡圈
    g.beginPath();
    g.moveTo(0.44, 0.34);
    g.lineTo(0.44, 0.82);
    tube(g, 0.09, '#ffd93d', '#b87400');
    circ(g, 0.44, 0.14, 0.2);
    strokeOnly(g, '#b87400', 0.09 + LW * 2);
    strokeOnly(g, '#ffd93d', 0.09);
    g.fillStyle = 'rgba(196,236,255,0.6)';
    circ(g, 0.44, 0.14, 0.155);
    g.fill();
    g.restore();
    // 飘出来的小泡泡
    iconSmallBubble(g, 0.14, -0.42 - gl * 0.04, 0.12);
    iconUpArrow(g, 0.6, -0.52 - gl * 0.05, 0.3);
  }

  // 三连发：扇形排开的三颗泡泡，下面三道小气流
  function iconTriple(g, t) {
    var i;
    g.lineCap = 'round';
    g.beginPath();
    for (i = -1; i <= 1; i++) {
      g.moveTo(i * 0.1, 0.84);
      g.lineTo(i * 0.3, 0.56);
    }
    tube(g, 0.08, '#4fd1c5', '#1f8a80');
    for (i = -1; i <= 1; i += 2) {
      var b = sin(t * 2.4 + i) * 0.03;
      circ(g, i * 0.54, 0.14 + b, 0.3);
      fillStroke(g, '#c4ecff', '#2f8fd6');
      g.beginPath();
      g.arc(i * 0.54, 0.14 + b, 0.19, PI * 1.1, PI * 1.42);
      strokeOnly(g, '#ffffff', 0.07);
    }
    var c = sin(t * 2.4) * 0.03;
    circ(g, 0, -0.36 + c, 0.38);
    fillStroke(g, '#d4f2ff', '#2f8fd6');
    g.beginPath();
    g.arc(0, -0.36 + c, 0.25, PI * 1.1, PI * 1.42);
    strokeOnly(g, '#ffffff', 0.09);
    circ(g, 0.1, -0.6 + c, 0.04);
    g.fillStyle = '#ffffff';
    g.fill();
  }

  function drawTargetBadge(ctx, target, x, y, r) {
    if (!ctx) return;
    if (target !== 'shell' && target !== 'bubble' && target !== 'sea') return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    ctx.save();
    try {
      ctx.translate(num(x, 0), num(y, 0));
      var lw = clamp(r * 0.11, 1, 1.5 + r * 0.05);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // 白色圆底
      ctx.beginPath();
      ctx.arc(0, 0, r - lw * 0.5, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = 'rgba(42,47,91,0.35)';
      ctx.stroke();
      var i;
      if (target === 'shell') {
        var R = r * 0.56;
        ctx.translate(0, r * 0.02);
        shellPath(ctx, R);
        ctx.fillStyle = '#ff9ec4';
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = '#b8527f';
        ctx.stroke();
        ctx.beginPath();
        for (i = -1; i <= 1; i++) {
          ctx.moveTo(i * R * 0.12, R * 0.5);
          ctx.lineTo(i * R * 0.48, -R * 0.62);
        }
        ctx.lineWidth = lw * 0.7;
        ctx.stroke();
      } else if (target === 'bubble') {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.52, 0, TAU);
        ctx.fillStyle = '#c4ecff';
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = '#2f8fd6';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.3, PI * 1.1, PI * 1.45);
        ctx.lineWidth = Math.max(1, r * 0.12);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      } else {
        // 两道小波浪
        ctx.beginPath();
        for (i = 0; i < 2; i++) {
          var wy = (i ? 0.26 : -0.16) * r;
          ctx.moveTo(-r * 0.58, wy);
          ctx.quadraticCurveTo(-r * 0.29, wy - r * 0.34, 0, wy);
          ctx.quadraticCurveTo(r * 0.29, wy + r * 0.34, r * 0.58, wy);
        }
        ctx.lineWidth = Math.max(1.2, r * 0.17);
        ctx.strokeStyle = '#2f8fd6';
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  // 小漩涡：慢慢旋转的蓝绿色螺旋 + 两颗被卷着转的小泡泡
  function iconWhirl(g, t) {
    var i;
    var rot = t * 0.9;
    g.fillStyle = 'rgba(63,193,201,0.22)';
    circ(g, 0, 0, 0.8);
    g.fill();
    g.save();
    g.rotate(rot);
    g.beginPath();
    for (i = 0; i <= 44; i++) {
      var u = i / 44;
      var a = u * TAU * 2.1;
      var rr = 0.07 + 0.68 * u;
      if (i === 0) g.moveTo(cos(a) * rr, sin(a) * rr);
      else g.lineTo(cos(a) * rr, sin(a) * rr);
    }
    g.lineJoin = 'round';
    tube(g, 0.15, '#3fc1c9', '#1a7f86');
    g.beginPath();
    for (i = 26; i <= 40; i++) {
      var u2 = i / 44;
      var a2 = u2 * TAU * 2.1;
      var r2 = 0.07 + 0.68 * u2 - 0.025;
      if (i === 26) g.moveTo(cos(a2) * r2, sin(a2) * r2);
      else g.lineTo(cos(a2) * r2, sin(a2) * r2);
    }
    g.lineCap = 'round';
    strokeOnly(g, 'rgba(255,255,255,0.75)', 0.05);
    g.restore();
    iconSmallBubble(g, cos(-rot * 0.7 + 2.4) * 0.6, sin(-rot * 0.7 + 2.4) * 0.6 - 0.02, 0.13);
    iconSmallBubble(g, cos(-rot * 0.7 - 0.5) * 0.36, sin(-rot * 0.7 - 0.5) * 0.36, 0.09);
  }

  var ITEM_ICONS = {
    giant: iconGiant,
    freeze: iconFreeze,
    magnet: iconMagnet,
    double: iconDouble,
    rain: iconRain,
    bait: iconBait,
    shield: iconShield,
    net: iconNet,
    pearl: iconPearl,
    soap: iconSoap,
    triple: iconTriple,
    whirl: iconWhirl
  };

  // 各图标实测的最大外伸（含描边和待机动画）不同，这里统一收进外接半径 r 以内
  var ITEM_ICON_FIT = { giant: 0.85, freeze: 0.95, double: 0.89, rain: 0.95, bait: 0.85, shield: 0.9, net: 0.9, pearl: 0.94, soap: 0.92, whirl: 1.08 };

  function drawItemIcon(ctx, itemId, x, y, r, t, opts) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    if (r > 4000) r = 4000;
    var alpha = clamp(num(opts ? opts.alpha : 1, 1), 0, 1);
    if (alpha <= 0) return;
    // 容错：传进来的是道具定义对象时取它的 id
    if (itemId && typeof itemId === 'object') itemId = itemId.id;
    var fn = (typeof itemId === 'string' && Object.prototype.hasOwnProperty.call(ITEM_ICONS, itemId))
      ? ITEM_ICONS[itemId] : iconGift;
    var savedLW = LW;
    ctx.save();
    try {
      if (alpha < 1) ctx.globalAlpha *= alpha;
      ctx.translate(num(x, 0), num(y, 0));
      if (fn !== iconGift && ITEM_ICON_FIT[itemId]) r *= ITEM_ICON_FIT[itemId];
      ctx.scale(r, r);
      // 描边：小图标不糊成一团，大图标不显得太细
      LW = clamp(r * 0.075, 1.5, 2 + r * 0.035) / r;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      fn(ctx, num(t, 0));
    } catch (e) { /* ignore */ }
    LW = savedLW;
    ctx.restore();
  }

  function drawGear(ctx, x, y, r, color) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    ctx.save();
    try {
      ctx.translate(num(x, 0), num(y, 0));
      var c = (typeof color === 'string' && color) ? color : '#ffffff';
      var TEETH = 8;
      var r1 = r * 0.66;
      var r2 = r * 0.9;
      var step = TAU / TEETH;
      ctx.beginPath();
      for (var i = 0; i < TEETH; i++) {
        var a = i * step - PI / 2;
        if (i === 0) ctx.moveTo(cos(a - 0.24) * r1, sin(a - 0.24) * r1);
        else ctx.lineTo(cos(a - 0.24) * r1, sin(a - 0.24) * r1);
        ctx.lineTo(cos(a - 0.15) * r2, sin(a - 0.15) * r2);
        ctx.lineTo(cos(a + 0.15) * r2, sin(a + 0.15) * r2);
        ctx.lineTo(cos(a + 0.24) * r1, sin(a + 0.24) * r1);
        ctx.arc(0, 0, r1, a + 0.24, a + step - 0.24);
      }
      ctx.closePath();
      // 中间的圆孔（反向绕，evenodd 挖空，不用合成模式，不会擦掉底下的按钮）
      ctx.moveTo(r * 0.3, 0);
      ctx.arc(0, 0, r * 0.3, 0, TAU, true);
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.fill('evenodd');
      // 同色圆头描边把齿角磨圆
      ctx.lineJoin = 'round';
      ctx.lineWidth = r * 0.1;
      ctx.strokeStyle = c;
      ctx.stroke();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  var snowFlakes = null; // 固定种子生成一次：[fx, fy, 速度, 大小, 相位, 摆幅] × N

  function buildSnow() {
    var rnd = makeRand(31337);
    var list = [];
    for (var i = 0; i < 44; i++) {
      list.push({
        fx: rnd(), fy: rnd(),
        sp: 22 + rnd() * 30,
        r: 2 + rnd() * 3.2,
        ph: rnd() * TAU,
        wob: 10 + rnd() * 22,
        crystal: i < 9
      });
    }
    return list;
  }

  function drawSnow(ctx, w, h, t, alpha) {
    if (!ctx) return;
    var v = Game.view || {};
    w = num(w, num(v.w, 0));
    h = num(h, num(v.h, 0));
    t = num(t, 0);
    alpha = clamp(num(alpha, 1), 0, 1);
    if (!(w > 1) || !(h > 1) || alpha <= 0) return;
    ctx.save();
    try {
      var s = Math.min(w, h) / 720;
      if (!snowFlakes) snowFlakes = buildSnow();
      var i, f, x, y, span, trav;

      // 很淡的冷色调
      ctx.globalAlpha *= alpha;
      ctx.fillStyle = 'rgba(190,235,255,0.10)';
      ctx.fillRect(0, 0, w, h);

      span = h + 60 * s;
      // 小雪点：合成一条路径，一次填充
      ctx.beginPath();
      for (i = 0; i < snowFlakes.length; i++) {
        f = snowFlakes[i];
        if (f.crystal) continue;
        trav = (f.fy * span + t * f.sp * s) % span;
        y = trav - 30 * s;
        x = f.fx * w + sin(t * 0.7 + f.ph) * f.wob * s;
        ctx.moveTo(x + f.r * s, y);
        ctx.arc(x, y, f.r * s, 0, TAU);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fill();

      // 几片大一点的六角冰晶：合成一条路径，一次描边
      ctx.beginPath();
      for (i = 0; i < snowFlakes.length; i++) {
        f = snowFlakes[i];
        if (!f.crystal) continue;
        trav = (f.fy * span + t * f.sp * 0.7 * s) % span;
        y = trav - 30 * s;
        x = f.fx * w + sin(t * 0.5 + f.ph) * f.wob * 1.5 * s;
        var rr = f.r * 2.6 * s;
        var rot = t * 0.4 + f.ph;
        for (var k = 0; k < 3; k++) {
          var a = rot + k * PI / 3;
          var dx = cos(a) * rr;
          var dy = sin(a) * rr;
          ctx.moveTo(x - dx, y - dy);
          ctx.lineTo(x + dx, y + dy);
        }
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, 2.2 * s);
      ctx.strokeStyle = 'rgba(235,250,255,0.85)';
      ctx.stroke();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── v11：墨团层 / 黑暗层 / 闪电 ───────────── */

  var inkCache = null; // { seed, cols, rows, blobs }

  function buildInk(seed, cols, rows) {
    var rnd = makeRand(Math.floor(seed * 7919) + 13);
    var blobs = [];
    for (var j = 0; j < rows; j++) {
      for (var i = 0; i < cols; i++) {
        blobs.push({
          fx: (i + 0.5 + (rnd() - 0.5) * 0.5) / cols,
          fy: (j + 0.5 + (rnd() - 0.5) * 0.5) / rows,
          k: 0.84 + rnd() * 0.3,          // 大小系数
          p1: rnd() * TAU, p2: rnd() * TAU,
          lobes: 3 + Math.floor(rnd() * 3),
          delay: rnd() * 0.25,            // 出现的先后
          drip: rnd() < 0.45 ? 0.3 + rnd() * 0.5 : 0,
          dph: rnd()
        });
      }
    }
    return { seed: seed, cols: cols, rows: rows, blobs: blobs };
  }

  function drawInk(ctx, w, h, amount, seed, t) {
    if (!ctx) return;
    var v = Game.view || {};
    w = num(w, num(v.w, 0));
    h = num(h, num(v.h, 0));
    amount = clamp(num(amount, 0), 0, 1);
    if (!(w > 1) || !(h > 1) || amount <= 0.002) return;
    seed = num(seed, 1);
    t = num(t, 0);
    ctx.save();
    try {
      var cols = w >= h ? 4 : 3;
      var rows = w >= h ? 3 : 4;                       // 最多 12 个墨团
      if (!inkCache || inkCache.seed !== seed || inkCache.cols !== cols) inkCache = buildInk(seed, cols, rows);
      var blobs = inkCache.blobs;
      var cell = Math.sqrt((w / cols) * (h / rows));
      var i, k, b, R, cx, cy, grow;
      var N = 14;

      // 所有墨团和墨滴合成一条路径、一次填充：重叠处不会越叠越黑
      ctx.beginPath();
      for (i = 0; i < blobs.length; i++) {
        b = blobs[i];
        grow = clamp((amount - b.delay * 0.4) / (1 - b.delay * 0.4), 0, 1);
        if (grow <= 0) continue;
        R = cell * 0.66 * b.k * Math.sqrt(grow);
        cx = b.fx * w;
        cy = b.fy * h;
        var lastX = 0, lastY = 0, firstX = 0, firstY = 0;
        for (k = 0; k <= N; k++) {
          var a = k / N * TAU;
          // 圆润的泼点轮廓 + 随 t 轻微蠕动
          var rr = R * (1 + 0.13 * sin(a * b.lobes + b.p1) + 0.06 * sin(a * 2 + b.p2) + 0.025 * sin(t * 1.3 + a * 3 + b.p1));
          var px = cx + cos(a) * rr;
          var py = cy + sin(a) * rr;
          if (k === 0) {
            firstX = px; firstY = py;
          } else if (k === 1) {
            ctx.moveTo((firstX + px) / 2, (firstY + py) / 2);
          } else {
            ctx.quadraticCurveTo(lastX, lastY, (lastX + px) / 2, (lastY + py) / 2);
          }
          lastX = px; lastY = py;
        }
        // 回到起点：k = N 与 k = 0 是同一个点，再补一段接回第一段的中点
        var a1 = 1 / N * TAU;
        var r1 = R * (1 + 0.13 * sin(a1 * b.lobes + b.p1) + 0.06 * sin(a1 * 2 + b.p2) + 0.025 * sin(t * 1.3 + a1 * 3 + b.p1));
        ctx.quadraticCurveTo(lastX, lastY, (lastX + cx + cos(a1) * r1) / 2, (lastY + cy + sin(a1) * r1) / 2);
        ctx.closePath();
        if (b.drip > 0 && grow > 0.3) {
          // 一滴缓慢下滑的墨：圆头的小长条
          var dw = R * 0.1;
          var dx = cx + (b.dph - 0.5) * R * 0.9;
          var dp = ((t * 0.07 + b.dph) % 1 + 1) % 1;
          var y0 = cy + R * 0.5;
          var y1 = cy + R * (0.95 + b.drip * (0.25 + 0.75 * dp)) * grow;
          ctx.moveTo(dx - dw, y0);
          ctx.lineTo(dx + dw, y0);
          ctx.lineTo(dx + dw, y1);
          ctx.arc(dx, y1, dw * 1.25, 0, PI);
          ctx.lineTo(dx - dw, y0);
          ctx.closePath();
        }
      }
      // 浓度随 amount 变化；叠上高光后最浓处约 0.92
      ctx.globalAlpha *= Math.min(0.885, 0.46 + 0.46 * amount);
      ctx.fillStyle = '#2a1a4a';
      ctx.fill();

      // 柔和的高光：每个墨团左上一小片，也是一条路径一次填充
      ctx.beginPath();
      for (i = 0; i < blobs.length; i++) {
        b = blobs[i];
        grow = clamp((amount - b.delay * 0.4) / (1 - b.delay * 0.4), 0, 1);
        if (grow <= 0.15) continue;
        R = cell * 0.66 * b.k * Math.sqrt(grow);
        cx = b.fx * w - R * 0.36;
        cy = b.fy * h - R * 0.42;
        ctx.moveTo(cx + R * 0.26, cy);
        ctx.ellipse(cx, cy, R * 0.26, R * 0.12, -0.5, 0, TAU);
        ctx.moveTo(cx + R * 0.44, cy + R * 0.02);
        ctx.arc(cx + R * 0.4, cy + R * 0.02, R * 0.04, 0, TAU);
      }
      ctx.fillStyle = 'rgba(170,140,235,0.34)';
      ctx.fill();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  var darkLayer = null;      // 低分辨率的黑暗层画布（柔和的东西不需要高清）
  var darkHole = null;       // 一张预先画好的"柔边圆洞"，挖洞时缩放着用，不用每帧建渐变
  var darkBroken = false;

  function drawDark(ctx, w, h, alpha, lights) {
    if (!ctx) return;
    var v = Game.view || {};
    w = num(w, num(v.w, 0));
    h = num(h, num(v.h, 0));
    alpha = clamp(num(alpha, 0), 0, 1) * 0.8;
    if (!(w > 1) || !(h > 1) || alpha <= 0.002) return;
    var n = (lights && typeof lights === 'object' && lights.length > 0) ? Math.min(lights.length, 32) : 0;
    ctx.save();
    try {
      var done = false;
      if (n > 0 && !darkBroken) {
        // 离屏：先涂满深色，再用 destination-out 把每个光圈挖出柔边的洞，最后整张盖上去
        var q = Math.min(1, 420 / Math.max(w, h));
        var lw2 = Math.max(2, Math.ceil(w * q));
        var lh2 = Math.max(2, Math.ceil(h * q));
        if (!darkHole) {
          darkHole = makeCanvas(128, 128);
          if (darkHole) {
            var hg = darkHole.g.createRadialGradient(64, 64, 0, 64, 64, 64);
            hg.addColorStop(0, 'rgba(0,0,0,1)');
            hg.addColorStop(0.5, 'rgba(0,0,0,0.95)');
            hg.addColorStop(0.75, 'rgba(0,0,0,0.5)');
            hg.addColorStop(1, 'rgba(0,0,0,0)');
            darkHole.g.fillStyle = hg;
            darkHole.g.fillRect(0, 0, 128, 128);
          }
        }
        if (!darkLayer) darkLayer = makeCanvas(lw2, lh2);
        if (darkHole && darkLayer) {
          var lc = darkLayer.canvas;
          var lg = darkLayer.g;
          try {
            if (lc.width !== lw2 || lc.height !== lh2) { lc.width = lw2; lc.height = lh2; }
            lg.setTransform(1, 0, 0, 1, 0, 0);
            lg.globalAlpha = 1;
            lg.globalCompositeOperation = 'source-over';
            lg.clearRect(0, 0, lw2, lh2);
            lg.fillStyle = '#061233';
            lg.fillRect(0, 0, lw2, lh2);
            lg.globalCompositeOperation = 'destination-out';
            for (var i = 0; i < n; i++) {
              var L = lights[i];
              if (!L) continue;
              var lr = num(L.r, 0);
              if (!(lr > 0)) continue;
              // 洞的图在 0.75 半径处半透明，所以放大 1/0.75，让"r 处是明暗交界"
              var rr = lr / 0.75 * q;
              lg.drawImage(darkHole.canvas, num(L.x, 0) * q - rr, num(L.y, 0) * q - rr, rr * 2, rr * 2);
            }
            lg.globalCompositeOperation = 'source-over';
            ctx.globalAlpha *= alpha;
            ctx.drawImage(lc, 0, 0, lw2, lh2, 0, 0, w, h);
            done = true;
          } catch (e1) {
            darkBroken = true;
          }
        } else {
          darkBroken = true;
        }
      }
      if (!done) {
        // 没有光圈（或离屏画布不可用）：整屏变暗；不可用时暗得浅一些，免得什么都看不见
        if (n > 0) alpha *= 0.55;
        ctx.globalAlpha *= alpha;
        ctx.fillStyle = '#061233';
        ctx.fillRect(0, 0, w, h);
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  function zapNoise(i, step) {
    var v = sin(i * 12.9898 + step * 78.233) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  }

  function drawZap(ctx, x1, y1, x2, y2, t) {
    if (!ctx) return;
    x1 = num(x1, 0); y1 = num(y1, 0); x2 = num(x2, 0); y2 = num(y2, 0);
    t = num(t, 0);
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (!(len > 1) || len > 20000) return;
    ctx.save();
    try {
      var nx = -dy / len;
      var ny = dx / len;
      var segs = Math.round(clamp(len / 42, 3, 16));
      var amp = clamp(len * 0.09, 6, 26);
      var W = clamp(len * 0.022, 4, 9);
      var step = Math.floor(t * 12);            // 每秒抖 12 次：看得出在"滋滋"抖，又不是每帧乱跳
      var i;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      for (i = 1; i < segs; i++) {
        var f = i / segs;
        var off = (i % 2 ? 1 : -1) * amp * (0.55 + 0.45 * zapNoise(i, step)) * Math.min(1, Math.min(f, 1 - f) * 4);
        var along = zapNoise(i + 31, step) * len / segs * 0.25;
        ctx.lineTo(x1 + dx * f + nx * off + dx / len * along, y1 + dy * f + ny * off + dy / len * along);
      }
      ctx.lineTo(x2, y2);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = W * 2;
      ctx.strokeStyle = '#e8930c';
      ctx.stroke();
      ctx.lineWidth = W * 1.25;
      ctx.strokeStyle = '#ffe35a';
      ctx.stroke();
      ctx.lineWidth = W * 0.45;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      // 两头各一颗小火花
      for (i = 0; i < 2; i++) {
        var sx = i ? x2 : x1;
        var sy = i ? y2 : y1;
        sparklePath(ctx, sx, sy, W * (1.9 + 0.5 * zapNoise(i + 77, step)));
        ctx.fillStyle = '#fff6a8';
        ctx.fill();
        ctx.lineWidth = W * 0.35;
        ctx.strokeStyle = '#e8930c';
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── v12：小爱心 / 事件提示图标 ───────────── */

  function drawHeart(ctx, x, y, r, alpha) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    alpha = clamp(num(alpha, 1), 0, 1);
    if (alpha <= 0) return;
    ctx.save();
    try {
      if (alpha < 1) ctx.globalAlpha *= alpha;
      var lw = clamp(r * 0.13, 1, 1.5 + r * 0.06);
      var k = r - lw * 0.6;             // 连描边一起收进半径 r 以内
      ctx.translate(num(x, 0), num(y, 0) - k * 0.1);
      ctx.beginPath();
      ctx.moveTo(0, k * 0.95);
      ctx.bezierCurveTo(-k * 1.45, k * 0.05, -k * 0.85, -k * 1.05, 0, -k * 0.38);
      ctx.bezierCurveTo(k * 0.85, -k * 1.05, k * 1.45, k * 0.05, 0, k * 0.95);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.fillStyle = '#ff6f9c';
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = '#c23a69';
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(-k * 0.4, -k * 0.34, k * 0.2, k * 0.11, -0.7, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fill();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  // 图标里用的小鱼（单位坐标里画，s 为大小，dir ±1 朝向，open 张嘴程度 0~1）
  function miniFish(g, x, y, s, dir, fill, line, open) {
    g.save();
    g.translate(x, y);
    g.scale(dir * s, s);
    var lw = LW / s;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-0.62, 0);
    g.lineTo(-1.22, -0.5);
    g.lineTo(-1.05, 0);
    g.lineTo(-1.22, 0.5);
    g.closePath();
    fillStroke(g, fill, line, lw);
    g.beginPath();
    if (open > 0) {
      g.moveTo(0.2, 0.08);
      g.ellipse(0, 0, 0.86, 0.62, 0, 0.5 * open, TAU - 0.34 * open);
      g.closePath();
    } else {
      g.ellipse(0, 0, 0.86, 0.62, 0, 0, TAU);
    }
    fillStroke(g, fill, line, lw);
    if (line !== fill) {
      circ(g, 0.3, -0.2, 0.17);
      g.fillStyle = '#ffffff';
      g.fill();
      circ(g, 0.34, -0.19, 0.1);
      g.fillStyle = INK;
      g.fill();
    }
    g.restore();
  }

  // 感叹号：一根圆头小棒 + 一个圆点
  function bang(g, x, y, s, fill, line) {
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y - s);
    g.lineTo(x, y + s * 0.15);
    strokeOnly(g, line, s * 0.42 + LW * 2);
    circ(g, x, y + s * 0.82, s * 0.21 + LW);
    g.fillStyle = line;
    g.fill();
    g.beginPath();
    g.moveTo(x, y - s);
    g.lineTo(x, y + s * 0.15);
    strokeOnly(g, fill, s * 0.42);
    circ(g, x, y + s * 0.82, s * 0.21);
    g.fillStyle = fill;
    g.fill();
  }

  // 鱼群：三条小鱼排成人字
  function evSchool(g, t) {
    var b = sin(t * 2.5) * 0.03;
    miniFish(g, -0.32, -0.5 - b, 0.32, 1, '#4db8ff', '#1f6fb0', 0);
    miniFish(g, -0.32, 0.5 + b, 0.32, 1, '#ff8fb8', '#b8527f', 0);
    miniFish(g, 0.42, b, 0.38, 1, '#ff9a3c', '#b0621a', 0);
  }

  // 捕食者出没：张嘴的大鱼追一条小鱼，小鱼头上一个感叹号
  function evHunt(g, t) {
    var ch = sin(t * 3) * 0.04;
    miniFish(g, -0.22 + ch, 0.12, 0.56, 1, '#8fb4d9', '#3f5f85', 0.6 + 0.4 * sin(t * 3));
    miniFish(g, 0.72 + ch * 0.5, 0.2, 0.19, 1, '#ff9a3c', '#b0621a', 0);
    bang(g, 0.7 + ch * 0.5, -0.42, 0.26, '#ff5e7e', '#a8284a');
  }

  // 稀有现身：一条带星光的金色小鱼
  function evRare(g, t) {
    miniFish(g, 0.1, 0.1 + sin(t * 2.5) * 0.03, 0.56, 1, '#ffc93c', '#b87400', 0);
    for (var i = 0; i < 3; i++) {
      var tw = 0.5 + 0.5 * sin(t * 2.2 + i * 2.1);
      iconSparkle(g, [-0.62, 0.6, -0.1][i], [-0.5, -0.56, 0.72][i], 0.12 + 0.07 * tw, i === 1 ? '#fff6a8' : '#ffffff', '#d98a00');
    }
  }

  // 热闹期：彩带和泡泡
  function evParty(g, t) {
    var i, k;
    var cols = ['#ff5e7e', '#ffd93d', '#6bd968'];
    var lines = ['#a8284a', '#b87400', '#2f8a3a'];
    for (i = 0; i < 3; i++) {
      var bx = -0.6 + i * 0.6;
      g.beginPath();
      for (k = 0; k <= 8; k++) {
        var yy = -0.8 + k * 0.17;
        var xx = bx + sin(k * 1.25 + i * 2 + t * 2) * 0.16 + (i - 1) * k * 0.012;
        if (k === 0) g.moveTo(xx, yy);
        else g.lineTo(xx, yy);
      }
      tube(g, 0.11, cols[i], lines[i]);
    }
    iconSmallBubble(g, -0.34, 0.2 + sin(t * 2) * 0.04, 0.2);
    iconSmallBubble(g, 0.4, -0.18 - sin(t * 2 + 1) * 0.04, 0.16);
    iconSmallBubble(g, 0.26, 0.62, 0.13);
  }

  // 大家伙登场：大鱼的深色剪影 + 感叹号
  function evBig(g, t) {
    var b = sin(t * 1.6) * 0.03;
    g.save();
    g.translate(-0.14, 0.14 + b);
    // 尾鳍
    g.beginPath();
    g.moveTo(-0.5, 0);
    g.quadraticCurveTo(-0.66, -0.12, -0.8, -0.42);
    g.quadraticCurveTo(-0.92, -0.14, -0.74, 0.02);
    g.quadraticCurveTo(-0.92, 0.2, -0.8, 0.46);
    g.quadraticCurveTo(-0.64, 0.14, -0.5, 0);
    g.closePath();
    fillStroke(g, '#3558a8', '#1c2f66');
    // 身体
    ell(g, 0.08, 0, 0.7, 0.5);
    g.fillStyle = '#3558a8';
    g.fill();
    g.save();
    g.clip();
    ell(g, 0.2, 0.5, 0.7, 0.3);
    g.fillStyle = '#6f93e0';
    g.fill();
    g.restore();
    ell(g, 0.08, 0, 0.7, 0.5);
    strokeOnly(g, '#1c2f66');
    circ(g, 0.48, -0.08, 0.09);
    g.fillStyle = '#ffffff';
    g.fill();
    circ(g, 0.5, -0.07, 0.055);
    g.fillStyle = INK;
    g.fill();
    g.restore();
    bang(g, 0.68, -0.48, 0.3, '#ffd93d', '#b87400');
  }

  var EVENT_ICONS = { school: evSchool, hunt: evHunt, rare: evRare, party: evParty, big: evBig };
  var EVENT_ICON_FIT = { hunt: 0.89, party: 0.81, big: 0.85 };

  function drawEventIcon(ctx, kind, x, y, r, t) {
    if (!ctx) return;
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(EVENT_ICONS, kind)) return;
    r = num(r, 0);
    if (!(r > 0.5)) return;
    if (r > 4000) r = 4000;
    var savedLW = LW;
    ctx.save();
    try {
      ctx.translate(num(x, 0), num(y, 0));
      r *= EVENT_ICON_FIT[kind] || 0.94;   // 连描边和待机动画一起收进半径 r 以内
      ctx.scale(r, r);
      LW = clamp(r * 0.08, 1.2, 2 + r * 0.035) / r;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      EVENT_ICONS[kind](ctx, num(t, 0));
    } catch (e) { /* ignore */ }
    LW = savedLW;
    ctx.restore();
  }

  /* ───────────── v13：水里的漩涡 / 飘着的鱼饵（都画在生物下层） ───────────── */

  // 漩涡里被卷着转的小泡泡（固定种子：轨道半径、起始角、大小）
  var WHIRL_BUBBLES = (function () {
    var rnd = makeRand(13031), a = [], i;
    for (i = 0; i < 7; i++) a.push({ d: 0.26 + 0.1 * i + rnd() * 0.04, a: rnd() * TAU + i * 2.2, s: 0.6 + rnd() * 0.6 });
    return a;
  })();

  // 一条从里到外、两头尖中间宽的螺旋水纹
  function whirlArm(ctx, r, a0, d0, d1, sweep, w) {
    var N = 18, i, u, a, d, hw;
    ctx.beginPath();
    for (i = 0; i <= N; i++) {
      u = i / N; a = a0 + sweep * u; d = (d0 + (d1 - d0) * u) * r; hw = w * r * sin(PI * u);
      if (i === 0) ctx.moveTo(cos(a) * (d + hw), sin(a) * (d + hw));
      else ctx.lineTo(cos(a) * (d + hw), sin(a) * (d + hw));
    }
    for (i = N; i >= 0; i--) {
      u = i / N; a = a0 + sweep * u; d = (d0 + (d1 - d0) * u) * r; hw = w * r * sin(PI * u);
      ctx.lineTo(cos(a) * (d - hw), sin(a) * (d - hw));
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawWhirl(ctx, x, y, r, t, alpha) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 1)) return;
    if (r > 4000) r = 4000;
    alpha = clamp(num(alpha, 1), 0, 1);
    if (alpha <= 0) return;
    t = num(t, 0);
    ctx.save();
    try {
      var base = ctx.globalAlpha * alpha;
      var i;
      ctx.translate(num(x, 0), num(y, 0));
      // 淡淡的一圈水色，边缘渐隐
      ctx.globalAlpha = base;
      var gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, 'rgba(210,250,252,0.30)');
      gr.addColorStop(0.55, 'rgba(120,225,232,0.16)');
      gr.addColorStop(1, 'rgba(63,193,201,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      // 外圈慢、里圈快的两层螺旋水纹
      var rot = t * 0.7;
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      for (i = 0; i < 3; i++) whirlArm(ctx, r, rot + i * TAU / 3, 0.34, 0.95, PI * 1.05, 0.034);
      ctx.fillStyle = 'rgba(190,246,248,0.42)';
      for (i = 0; i < 3; i++) whirlArm(ctx, r, rot * 1.6 + 1 + i * TAU / 3, 0.1, 0.5, PI * 1.1, 0.03);
      // 被卷着转的小泡泡
      var lw = clamp(r * 0.014, 1, 2.5);
      ctx.lineWidth = lw;
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.fillStyle = 'rgba(214,244,255,0.22)';
      for (i = 0; i < WHIRL_BUBBLES.length; i++) {
        var b = WHIRL_BUBBLES[i];
        var ba = b.a + t * (1.25 - b.d * 0.75);
        var bd = (b.d + sin(t * 0.6 + i) * 0.025) * r;
        var br = clamp(r * 0.038 * b.s, 1.5, 14);
        ctx.beginPath();
        ctx.arc(cos(ba) * bd, sin(ba) * bd, br, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  // 鱼饵颗粒（固定种子）：位置（单位圆内）、大小、颜色、摆动相位、下沉相位
  var BAIT_BITS = (function () {
    var rnd = makeRand(20613), a = [], i;
    var cols = [['#ff9f43', '#c96a12'], ['#ff7fa8', '#c2416f'], ['#ffd93d', '#c59a0c'], ['#7fdc6f', '#3b9a3a'], ['#ffb86b', '#c9772a']];
    for (i = 0; i < 16; i++) {
      var ang = rnd() * TAU, d = Math.sqrt(rnd()) * 0.74;
      a.push({ x: cos(ang) * d, y: sin(ang) * d * 0.8, s: 0.7 + rnd() * 0.6, c: cols[i % cols.length], p: rnd() * TAU, q: rnd(), k: 0.7 + rnd() * 0.6 });
    }
    return a;
  })();

  function drawBait(ctx, x, y, r, t, alpha) {
    if (!ctx) return;
    r = num(r, 0);
    if (!(r > 1)) return;
    if (r > 4000) r = 4000;
    alpha = clamp(num(alpha, 1), 0, 1);
    if (alpha <= 0) return;
    t = num(t, 0);
    ctx.save();
    try {
      var base = ctx.globalAlpha * alpha;
      ctx.translate(num(x, 0), num(y, 0));
      var pr = clamp(r * 0.075, 2.2, 9);
      ctx.lineWidth = clamp(pr * 0.3, 0.8, 2);
      for (var i = 0; i < BAIT_BITS.length; i++) {
        var b = BAIT_BITS[i];
        // 慢慢往下沉一小段再从上面淡入，全程缓慢，两头渐隐，不会闪
        var u = (t * 0.045 * b.k + b.q) % 1;
        if (u < 0) u += 1;
        var fade = clamp(sin(PI * u) * 2.2, 0, 1);
        var px = b.x * r + sin(t * 0.9 * b.k + b.p) * r * 0.05;
        var py = b.y * r + (u - 0.5) * r * 0.34 + sin(t * 1.3 + b.p) * r * 0.012;
        var s = pr * b.s;
        ctx.globalAlpha = base * fade * 0.9;
        ctx.beginPath();
        ctx.arc(px, py, s, 0, TAU);
        ctx.fillStyle = b.c[0];
        ctx.fill();
        ctx.strokeStyle = b.c[1];
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px - s * 0.3, py - s * 0.32, s * 0.28, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fill();
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── v15：小鱼缸——装饰 / 图标 / 玻璃缸 / 夜色 ───────────── */

  // 装饰都在"单位坐标"里画：原点是底部中心（立在沙地上），y 向上为负，1 = 基准高度 size。
  // t 驱动轻微的常态动画，a 是点击小动画的进度 0~1（0 = 常态）。

  function dkPulse(a) { return a > 0 ? sin(PI * a) : 0; }

  function dkBubble(g, x, y, r, alpha) {
    if (!(alpha > 0.01) || !(r > 0)) return;
    g.save();
    g.globalAlpha *= clamp(alpha, 0, 1);
    circ(g, x, y, r);
    g.fillStyle = 'rgba(214,244,255,0.38)';
    g.fill();
    strokeOnly(g, 'rgba(255,255,255,0.92)', LW * 0.7);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(x, y, r * 0.58, PI * 1.1, PI * 1.45);
    strokeOnly(g, '#ffffff', LW * 0.55);
    g.restore();
  }

  function dkStar(g, x, y, r, alpha) {
    if (!(alpha > 0.01) || !(r > 0)) return;
    g.save();
    g.globalAlpha *= clamp(alpha, 0, 1);
    sparklePath(g, x, y, r);
    g.lineJoin = 'round';
    fillStroke(g, '#fff3a6', '#d99a00', LW * 0.6);
    g.restore();
  }

  // 一串往上飘的泡泡 / 小星星：第 i 个在 a 走到 d0 + i*gap 时出发，飘 rise 高，两头渐隐
  function dkStream(g, a, n, x0, y0, rise, spread, r0, stars) {
    for (var i = 0; i < n; i++) {
      var v = (a - 0.08 - i * (0.34 / n)) / 0.58;
      if (v <= 0 || v >= 1) continue;
      var al = Math.sqrt(sin(PI * v));
      var bx = x0 + ((i * 7) % 5 - 2) * spread * 0.5 * v + sin(v * 5 + i * 2.1) * spread * 0.35;
      var by = y0 - v * rise;
      var rr = r0 * (0.7 + 0.6 * ((i * 3) % 4) / 3) * (0.7 + 0.3 * v);
      if (stars && (i % 2)) dkStar(g, bx, by, rr * 1.25, al);
      else dkBubble(g, bx, by, rr, al);
    }
  }

  function dkSand(g, w) {
    ell(g, 0, 0, w, 0.035);
    g.fillStyle = '#fbdc98';
    g.fill();
  }

  function decoWeed(g, t, a) {
    var B = [-0.17, 0.74, '#2fb67a', 0, 0.03, 0.95, '#3ecf8e', 1.3, 0.19, 0.6, '#7bdc6a', 2.5];
    var amp = 0.075 + 0.1 * dkPulse(a);
    for (var i = 0; i < 3; i++) {
      var bx = B[i * 4], bh = B[i * 4 + 1], col = B[i * 4 + 2], ph = B[i * 4 + 3];
      var lx = bx, ly = -0.045;
      g.beginPath();
      g.moveTo(lx, ly);
      for (var k = 1; k <= 6; k++) {
        var f = k / 6;
        var nx = bx + sin(t * 1.3 + ph + k * 0.65) * amp * f * f;
        var ny = -0.045 - (bh - 0.045) * f;
        if (k < 6) g.quadraticCurveTo(lx, ly, (lx + nx) / 2, (ly + ny) / 2);
        else g.quadraticCurveTo(lx, ly, nx, ny);
        lx = nx; ly = ny;
      }
      tube(g, 0.08, col, darken(col, 0.35));
    }
    dkSand(g, 0.34);
  }

  function decoCoral(g, t, a) {
    var col = '#ff7fa0';
    var rnd = makeRand(4242);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    coralBranch(g, 0, -0.06, -PI / 2 + sin(t * 0.8) * 0.025, 0.33, 3, rnd);
    strokeOnly(g, darken(col, 0.38), 0.105 + LW * 2);
    strokeOnly(g, col, 0.105);
    g.save();
    g.translate(-0.016, -0.012);
    strokeOnly(g, lighten(col, 0.42), 0.028);
    g.restore();
    dkSand(g, 0.26);
  }

  function decoAnemone(g, t, a) {
    var i;
    var wave = 0.05 + 0.09 * dkPulse(a);
    // 触手（在后面）
    for (i = 0; i < 7; i++) {
      var ang = -PI / 2 + (i - 3) * 0.27;
      var sw = sin(t * 1.5 + i * 0.9) * wave;
      var ex = cos(ang + sw) * 0.46;
      var ey = -0.36 + sin(ang + sw) * 0.46;
      var mx = cos(ang) * 0.24 + sw * 0.6;
      var my = -0.36 + sin(ang) * 0.24;
      g.beginPath();
      g.moveTo((i - 3) * 0.045, -0.34);
      g.quadraticCurveTo(mx, my, ex, ey);
      tube(g, 0.075, (i % 2) ? '#ffb8d6' : '#ff9ec4', '#b8527f');
      circ(g, ex, ey, 0.052);
      fillStroke(g, '#fff0a8', '#c9962a', LW * 0.8);
    }
    // 身体
    g.beginPath();
    g.moveTo(-0.17, 0);
    g.bezierCurveTo(-0.24, -0.16, -0.2, -0.36, -0.19, -0.38);
    g.lineTo(0.19, -0.38);
    g.bezierCurveTo(0.2, -0.36, 0.24, -0.16, 0.17, 0);
    g.closePath();
    fillStroke(g, '#b58cff', '#6f4fb8');
    ell(g, 0, -0.38, 0.19, 0.05);
    fillStroke(g, '#9a70f0', '#6f4fb8');
    ell(g, -0.09, -0.2, 0.035, 0.09, 0.1);
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fill();
    dkSand(g, 0.26);
  }

  function decoRock(g, t, a) {
    // 后面的大石头 + 前面的小石头
    g.beginPath();
    g.moveTo(-0.5, 0);
    g.bezierCurveTo(-0.52, -0.56, 0.42, -0.62, 0.46, 0);
    g.closePath();
    fillStroke(g, '#9fb0e0', '#5b6fb0');
    ell(g, -0.2, -0.3, 0.13, 0.05, -0.4);
    g.fillStyle = 'rgba(255,255,255,0.32)';
    g.fill();
    g.beginPath();
    g.moveTo(0.14, 0);
    g.bezierCurveTo(0.14, -0.27, 0.56, -0.29, 0.58, 0);
    g.closePath();
    fillStroke(g, '#b4c2ea', '#5b6fb0');
    // 青苔
    circ(g, -0.4, -0.03, 0.06); g.fillStyle = '#6bd08a'; g.fill();
    circ(g, -0.31, -0.02, 0.045); g.fill();
    // 趴在石头上的小海星
    g.save();
    g.translate(0.02, -0.4);
    g.rotate(-0.25 + sin(t * 0.9) * 0.07 + dkPulse(a) * 0.5);
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var ang = -PI / 2 + i * PI / 5;
      var rr = (i % 2) ? 0.1 : 0.2;
      if (i === 0) g.moveTo(cos(ang) * rr, sin(ang) * rr);
      else g.lineTo(cos(ang) * rr, sin(ang) * rr);
    }
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, '#ffa94d', '#b86a1e');
    g.fillStyle = INK;
    circ(g, -0.04, -0.01, 0.018); g.fill();
    circ(g, 0.04, -0.01, 0.018); g.fill();
    g.beginPath();
    g.arc(0, 0.015, 0.035, PI * 0.15, PI * 0.85);
    strokeOnly(g, INK, LW * 0.7);
    g.restore();
    dkSand(g, 0.56);
  }

  function decoBubbler(g, t, a) {
    var i;
    // 常态：隔一阵冒三颗小泡泡
    if (!(a > 0)) {
      for (i = 0; i < 3; i++) {
        var u = (t * 0.26 + i * 0.1) % 1;
        if (u < 0) u += 1;
        if (u >= 0.5) continue;
        var v = u / 0.5;
        dkBubble(g, (i - 1) * 0.07 + sin(v * 6 + i) * 0.04, -0.36 - v * 0.62, 0.035 + 0.025 * v, Math.sqrt(sin(PI * v)));
      }
    } else {
      dkStream(g, a, 8, 0, -0.36, 1.7, 0.2, 0.085, false);
    }
    // 石头
    g.beginPath();
    g.moveTo(-0.38, 0);
    g.bezierCurveTo(-0.46, -0.3, -0.2, -0.4, 0, -0.38);
    g.bezierCurveTo(0.24, -0.4, 0.46, -0.28, 0.38, 0);
    g.closePath();
    fillStroke(g, '#c4cee0', '#6f7fa3');
    var H = [-0.2, -0.2, 0.05, 0.0, -0.27, 0.06, 0.2, -0.17, 0.045, -0.06, -0.11, 0.04, 0.13, -0.3, 0.035];
    g.fillStyle = '#7f8fb3';
    for (i = 0; i < 5; i++) { ell(g, H[i * 3], H[i * 3 + 1], H[i * 3 + 2], H[i * 3 + 2] * 0.7); g.fill(); }
    ell(g, -0.24, -0.3, 0.07, 0.025, -0.5);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fill();
    dkSand(g, 0.42);
  }

  function decoChest(g, t, a) {
    var open = clamp(dkPulse(a) * 1.7, 0, 1);
    var wood = '#c9833f', woodL = '#7a4a1e', gold = '#ffd24d', goldL = '#b8860b';
    var i;
    // 箱子里面
    if (open > 0) {
      ell(g, 0, -0.4, 0.4, 0.05 + 0.05 * open);
      fillStroke(g, '#5a3414', woodL);
      ell(g, 0, -0.41, 0.3, 0.03 + 0.06 * open);
      g.fillStyle = gold;
      g.fill();
    }
    // 箱盖（绕后面的合页翻起来）
    g.save();
    g.translate(-0.43, -0.4);
    g.rotate(-open * 0.95);
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(0, -0.3, 0.86, -0.3, 0.86, 0);
    g.closePath();
    fillStroke(g, wood, woodL);
    g.beginPath();
    g.moveTo(0.02, -0.07); g.bezierCurveTo(0.1, -0.2, 0.76, -0.2, 0.84, -0.07);
    strokeOnly(g, '#e0a35c', LW * 0.9);
    for (i = -1; i <= 1; i += 2) {
      rrect(g, 0.43 + i * 0.27 - 0.04, -0.215, 0.08, 0.215, 0.02);
      fillStroke(g, gold, goldL, LW * 0.8);
    }
    g.restore();
    // 箱体
    rrect(g, -0.43, -0.4, 0.86, 0.4, 0.05);
    fillStroke(g, wood, woodL);
    g.beginPath();
    g.moveTo(-0.4, -0.2); g.lineTo(0.4, -0.2);
    strokeOnly(g, '#a8672c', LW * 0.8);
    for (i = -1; i <= 1; i += 2) {
      rrect(g, i * 0.27 - 0.04, -0.4, 0.08, 0.4, 0.02);
      fillStroke(g, gold, goldL, LW * 0.8);
    }
    // 锁
    rrect(g, -0.065, -0.44, 0.13, 0.16, 0.04);
    fillStroke(g, gold, goldL, LW * 0.8);
    circ(g, 0, -0.37, 0.022);
    g.fillStyle = goldL;
    g.fill();
    dkSand(g, 0.5);
    // 冒出来的泡泡和小星星
    if (a > 0) dkStream(g, a, 7, 0, -0.5, 1.15, 0.3, 0.07, true);
  }

  function decoCastle(g, t, a) {
    var wall = '#ffd9a0', wallL = '#b8823c', roof = '#ff7fa0', roofL = '#b84a6a';
    var i;
    function cone(cx, y, hw, hh, fill, line) {
      g.beginPath();
      g.moveTo(cx - hw, y); g.lineTo(cx, y - hh); g.lineTo(cx + hw, y);
      g.closePath();
      g.lineJoin = 'round';
      fillStroke(g, fill, line);
    }
    function win(cx, cy, w, h) {
      g.beginPath();
      g.moveTo(cx - w, cy + h); g.lineTo(cx - w, cy - h * 0.2);
      g.arc(cx, cy - h * 0.2, w, PI, TAU);
      g.lineTo(cx + w, cy + h);
      g.closePath();
    }
    // 小旗（常态轻轻摆，点击后用力飘）
    var p = dkPulse(a);
    var fl = 0.15 + 0.06 * p;
    var fw = sin(t * 2.2) * 0.012 + sin(a * TAU * 3) * 0.04 * p;
    g.beginPath();
    g.moveTo(0, -0.84); g.lineTo(0, -0.985);
    strokeOnly(g, wallL, LW * 1.1);
    g.beginPath();
    g.moveTo(0, -0.98);
    g.quadraticCurveTo(fl * 0.5, -0.975 + fw * 1.5, fl, -0.94 + fw);
    g.quadraticCurveTo(fl * 0.5, -0.925 - fw, 0, -0.9);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, '#ffd24d', '#b8860b', LW * 0.8);
    // 中间的高塔
    rrect(g, -0.115, -0.7, 0.23, 0.4, 0.02);
    fillStroke(g, wall, wallL);
    cone(0, -0.69, 0.16, 0.18, '#b58cff', '#6f4fb8');
    win(0, -0.56, 0.04, 0.05);
    fillStroke(g, '#5b7fd6', wallL, LW * 0.8);
    // 两边的塔
    for (i = -1; i <= 1; i += 2) {
      rrect(g, i * 0.31 - 0.12, -0.54, 0.24, 0.54, 0.02);
      fillStroke(g, wall, wallL);
      cone(i * 0.31, -0.53, 0.16, 0.2, roof, roofL);
      win(i * 0.31, -0.36, 0.04, 0.05);
      fillStroke(g, '#5b7fd6', wallL, LW * 0.8);
      g.beginPath();
      g.moveTo(i * 0.31 - 0.11, -0.16); g.lineTo(i * 0.31 + 0.11, -0.16);
      strokeOnly(g, '#e8b878', LW * 0.8);
    }
    // 城墙和垛口
    rrect(g, -0.22, -0.36, 0.44, 0.36, 0.02);
    fillStroke(g, '#ffe4b8', wallL);
    for (i = -1; i <= 1; i++) {
      rrect(g, i * 0.14 - 0.045, -0.42, 0.09, 0.08, 0.015);
      fillStroke(g, '#ffe4b8', wallL);
    }
    // 大门
    win(0, -0.11, 0.085, 0.11);
    fillStroke(g, '#a86a3c', '#6e4220');
    circ(g, 0.04, -0.07, 0.014);
    g.fillStyle = '#ffd24d';
    g.fill();
    dkSand(g, 0.52);
  }

  function decoShip(g, t, a) {
    var wood = '#b9773f', woodL = '#6e4220';
    // 船后面的一小丛海草
    g.beginPath();
    g.moveTo(-0.5, -0.04);
    g.quadraticCurveTo(-0.56 + sin(t * 1.3) * 0.03, -0.2, -0.5 + sin(t * 1.3 + 1) * 0.05, -0.4);
    tube(g, 0.06, '#3ecf8e', '#278a5c');
    g.save();
    g.rotate(-0.13);
    // 桅杆和打了补丁的帆
    g.beginPath();
    g.moveTo(0.0, -0.3); g.lineTo(0.02, -0.88);
    tube(g, 0.05, '#d99a5b', woodL);
    var sw = sin(t * 1.1) * 0.015;
    g.beginPath();
    g.moveTo(0.05, -0.84);
    g.quadraticCurveTo(0.3 + sw, -0.74, 0.4 + sw, -0.5);
    g.quadraticCurveTo(0.2, -0.47 + sw, 0.05, -0.42);
    g.closePath();
    g.lineJoin = 'round';
    fillStroke(g, '#fff3d6', '#b8a070');
    rrect(g, 0.14, -0.62, 0.09, 0.08, 0.015);
    fillStroke(g, '#ff9ec4', '#b8527f', LW * 0.7);
    // 小旗
    g.beginPath();
    g.moveTo(0.02, -0.88); g.lineTo(-0.12, -0.84 + sw); g.lineTo(0.02, -0.79);
    g.closePath();
    fillStroke(g, '#ff7f7f', '#b84a4a', LW * 0.8);
    // 船尾的小舱
    rrect(g, -0.5, -0.47, 0.3, 0.2, 0.03);
    fillStroke(g, '#d99a5b', woodL);
    circ(g, -0.35, -0.38, 0.045);
    fillStroke(g, '#bfe3ff', woodL, LW * 0.8);
    // 船身
    g.beginPath();
    g.moveTo(-0.58, -0.3);
    g.lineTo(0.6, -0.3);
    g.quadraticCurveTo(0.52, -0.04, 0.3, -0.01);
    g.lineTo(-0.36, -0.01);
    g.quadraticCurveTo(-0.56, -0.04, -0.58, -0.3);
    g.closePath();
    fillStroke(g, wood, woodL);
    g.beginPath();
    g.moveTo(-0.52, -0.16); g.quadraticCurveTo(0, -0.12, 0.52, -0.16);
    strokeOnly(g, '#93592a', LW * 0.8);
    rrect(g, -0.6, -0.33, 1.22, 0.07, 0.03);
    fillStroke(g, '#e0a868', woodL);
    // 舷窗
    circ(g, 0.12, -0.17, 0.075);
    fillStroke(g, '#2c4a7a', '#ffd24d', LW * 1.3);
    circ(g, -0.2, -0.17, 0.05);
    fillStroke(g, '#2c4a7a', '#ffd24d', LW * 1.1);
    g.restore();
    dkSand(g, 0.6);
    // 舷窗里探出来的小泡泡
    if (a > 0) dkStream(g, a, 6, 0.1, -0.2, 1.1, 0.16, 0.06, false);
  }

  function decoLighthouse(g, t, a) {
    var p = dkPulse(a);
    var c = sin(t * 0.7);           // 灯慢慢转：投影到左右方向的分量
    var ly = -0.785;
    var i;
    // 光束（在塔后面）
    for (i = -1; i <= 1; i += 2) {
      var len = Math.max(0, c * i) * 0.62 + p * 0.5;
      if (len < 0.02) continue;
      var gr = g.createLinearGradient(0, 0, i * len, 0);
      gr.addColorStop(0, 'rgba(255,244,170,0.6)');
      gr.addColorStop(1, 'rgba(255,244,170,0)');
      g.beginPath();
      g.moveTo(0, ly - 0.03);
      g.lineTo(i * len, ly - 0.03 - len * 0.26);
      g.lineTo(i * len, ly + 0.03 + len * 0.26);
      g.lineTo(0, ly + 0.03);
      g.closePath();
      g.fillStyle = gr;
      g.fill();
    }
    // 礁石底座
    g.beginPath();
    g.moveTo(-0.36, 0);
    g.bezierCurveTo(-0.38, -0.14, 0.38, -0.14, 0.36, 0);
    g.closePath();
    fillStroke(g, '#9fb0e0', '#5b6fb0');
    // 塔身（红白条纹）
    g.beginPath();
    g.moveTo(-0.19, -0.07); g.lineTo(-0.115, -0.68); g.lineTo(0.115, -0.68); g.lineTo(0.19, -0.07);
    g.closePath();
    g.lineJoin = 'round';
    g.fillStyle = '#ffffff';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = '#ff6b6b';
    g.fillRect(-0.3, -0.56, 0.6, 0.12);
    g.fillRect(-0.3, -0.32, 0.6, 0.12);
    g.restore();
    g.beginPath();
    g.moveTo(-0.19, -0.07); g.lineTo(-0.115, -0.68); g.lineTo(0.115, -0.68); g.lineTo(0.19, -0.07);
    g.closePath();
    strokeOnly(g, '#7a84a8');
    // 门和小窗
    g.beginPath();
    g.moveTo(-0.05, -0.07); g.lineTo(-0.05, -0.15); g.arc(0, -0.15, 0.05, PI, TAU); g.lineTo(0.05, -0.07);
    g.closePath();
    fillStroke(g, '#a86a3c', '#6e4220', LW * 0.8);
    circ(g, 0, -0.38, 0.035);
    fillStroke(g, '#bfe3ff', '#7a84a8', LW * 0.8);
    // 平台、灯室、屋顶
    rrect(g, -0.17, -0.72, 0.34, 0.055, 0.02);
    fillStroke(g, '#5b6fb0', '#3d4a80');
    rrect(g, -0.09, -0.86, 0.18, 0.145, 0.02);
    fillStroke(g, '#fff0a0', '#7a84a8');
    g.beginPath();
    g.moveTo(-0.14, -0.855); g.quadraticCurveTo(0, -1.04, 0.14, -0.855);
    g.closePath();
    fillStroke(g, '#ff6b6b', '#b84a4a');
    // 灯光：朝向我们时最亮（缓慢变化，不闪）
    var front = 0.5 + 0.5 * cos(t * 0.7);
    var hr = 0.1 + 0.07 * front + 0.1 * p;
    var hg = g.createRadialGradient(0, ly, 0, 0, ly, hr);
    hg.addColorStop(0, 'rgba(255,252,210,' + (0.55 + 0.35 * Math.max(front, p)).toFixed(3) + ')');
    hg.addColorStop(1, 'rgba(255,244,170,0)');
    g.fillStyle = hg;
    circ(g, 0, ly, hr);
    g.fill();
    dkSand(g, 0.42);
  }

  function decoRainbowArch(g, t, a) {
    var p = dkPulse(a);
    var cy = -0.06, R = 0.7, bw = 0.066;
    var i;
    // 亮一下：背后一圈柔光
    if (p > 0) {
      g.save();
      g.globalAlpha *= 0.5 * p;
      g.beginPath();
      g.arc(0, cy, R - bw * 3, PI, TAU);
      g.lineCap = 'butt';
      strokeOnly(g, '#fff8c4', bw * 6 + 0.16);
      g.restore();
    }
    g.lineCap = 'butt';
    for (i = 0; i < 6; i++) {
      g.beginPath();
      g.arc(0, cy, R - bw * (i + 0.5), PI, TAU);
      strokeOnly(g, RAINBOW[i], bw + 0.004);
    }
    g.beginPath();
    g.arc(0, cy, R, PI, TAU);
    g.arc(0, cy, R - bw * 6, TAU, PI, true);
    g.closePath();
    g.lineJoin = 'round';
    strokeOnly(g, '#8a5fb0');
    if (p > 0) {
      g.save();
      g.globalAlpha *= 0.4 * p;
      g.beginPath();
      g.arc(0, cy, R - bw * 3, PI, TAU);
      strokeOnly(g, '#ffffff', bw * 6);
      g.restore();
    }
    // 两脚的小云朵
    var CL = [-0.16, -0.05, 0.1, 0, -0.1, 0.12, 0.15, -0.045, 0.09];
    for (var side = -1; side <= 1; side += 2) {
      var cx = side * (R - bw * 3);
      var pass;
      for (pass = 0; pass < 2; pass++) {
        g.beginPath();
        for (i = 0; i < 3; i++) {
          g.moveTo(cx + CL[i * 3] + CL[i * 3 + 2], CL[i * 3 + 1] - 0.04);
          g.arc(cx + CL[i * 3], CL[i * 3 + 1] - 0.04, CL[i * 3 + 2], 0, TAU);
        }
        if (pass === 0) strokeOnly(g, '#8fb0de', LW * 2);
        else { g.fillStyle = '#ffffff'; g.fill(); }
      }
    }
    // 小闪光（缓慢变大变小）
    var SP = [-0.42, -0.78, 0.5, -0.66, 0, -0.3, -0.7, -0.5, 0.74, -0.42];
    for (i = 0; i < 5; i++) {
      if (i >= 3 && !(p > 0)) break;
      var k = i < 3 ? (0.75 + 0.25 * sin(t * 1.1 + i * 2.1)) * (1 + 0.5 * p) : p;
      dkStar(g, SP[i * 2], SP[i * 2 + 1], 0.055 * k, i < 3 ? 1 : p);
    }
    dkSand(g, 0.86);
  }

  // 每种装饰：绘制函数、点击时"弹一下"的幅度、常态包围盒 [左, 右, 上]（单位坐标，上为到底部的高度）
  var DECOS = {
    weed: { fn: decoWeed, bounce: 0.1, box: [-0.34, 0.34, 1.0] },
    coral: { fn: decoCoral, bounce: 0.1, box: [-0.47, 0.51, 0.87] },
    anemone: { fn: decoAnemone, bounce: 0.1, box: [-0.41, 0.41, 0.89] },
    rock: { fn: decoRock, bounce: 0.1, box: [-0.56, 0.59, 0.61] },
    bubbler: { fn: decoBubbler, bounce: 0.08, box: [-0.42, 0.42, 0.68] },
    chest: { fn: decoChest, bounce: 0.04, box: [-0.5, 0.5, 0.64] },
    castle: { fn: decoCastle, bounce: 0.04, box: [-0.52, 0.52, 1.0] },
    ship: { fn: decoShip, bounce: 0.04, box: [-0.65, 0.6, 0.93] },
    lighthouse: { fn: decoLighthouse, bounce: 0.04, box: [-0.38, 0.38, 0.97] },
    rainbowarch: { fn: decoRainbowArch, bounce: 0.05, box: [-0.86, 0.86, 0.84] }
  };

  function decoDef(id) {
    if (id && typeof id === 'object') id = id.id;
    return (typeof id === 'string' && Object.prototype.hasOwnProperty.call(DECOS, id)) ? DECOS[id] : null;
  }

  function paintDeco(ctx, d, x, y, size, t, a) {
    var savedLW = LW;
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.scale(size, size);
      if (a > 0) {
        var b = sin(a * PI * 3) * (1 - a) * d.bounce;
        ctx.scale(1 - b * 0.6, 1 + b);
      }
      LW = clamp(size * 0.03, 1.5, 2 + size * 0.012) / size;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      d.fn(ctx, t, a);
    } catch (e) { /* ignore */ }
    LW = savedLW;
    ctx.restore();
  }

  function drawDeco(ctx, id, x, y, size, t, anim) {
    if (!ctx) return;
    var d = decoDef(id);
    if (!d) return;
    size = num(size, 0);
    if (!(size > 1)) return;
    if (size > 4000) size = 4000;
    paintDeco(ctx, d, num(x, 0), num(y, 0), size, num(t, 0), clamp(num(anim, 0), 0, 1));
  }

  // 抽屉里的小图标：把常态的装饰整个缩进半径 r 的圆里（居中）
  function drawDecoIcon(ctx, id, x, y, r) {
    if (!ctx) return;
    var d = decoDef(id);
    if (!d) return;
    r = num(r, 0);
    if (!(r > 1)) return;
    if (r > 4000) r = 4000;
    var bx = d.box;
    var bw = bx[1] - bx[0], bh = bx[2] + 0.04;
    var size = r * 2 / Math.sqrt(bw * bw + bh * bh);
    paintDeco(ctx, d, num(x, 0) - (bx[0] + bx[1]) * 0.5 * size, num(y, 0) + (bh * 0.5 - 0.04) * size, size, 0, 0);
  }

  // 鱼缸在画面里的位置（让出安全区和一点边）：x/y/w/h 是玻璃内侧的水域，floor 是装饰底部该放的 y
  function tankRect(view) {
    var v = (view && typeof view === 'object') ? view : (Game.view || {});
    var w = num(v.w, 0), h = num(v.h, 0);
    var s = num(v.s, 0);
    if (!(s > 0)) s = Math.min(w, h) / 720;
    if (!(s > 0)) s = 1;
    var sf = v.safe || {};
    var m = 14 * s;
    var x0 = Math.max(0, num(sf.left, 0)) + m;
    var y0 = Math.max(0, num(sf.top, 0)) + m;
    var x1 = w - Math.max(0, num(sf.right, 0)) - m;
    var y1 = h - Math.max(0, num(sf.bottom, 0)) - 24 * s;
    if (x1 < x0) x1 = x0;
    if (y1 < y0) y1 = y0;
    var sandH = clamp(h * 0.15, 70 * s, 150 * s);
    if (sandH > h * 0.3) sandH = h * 0.3;
    var floor = Math.min(h - sandH + 48 * s, y1 - 18 * s);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, floor: floor, s: s };
  }

  function drawTankFrame(ctx, view, t) {
    if (!ctx) return;
    var v = (view && typeof view === 'object') ? view : (Game.view || {});
    var W = num(v.w, 0), H = num(v.h, 0);
    if (!(W > 4) || !(H > 4)) return;
    t = num(t, 0);
    ctx.save();
    try {
      var R = tankRect(v);
      var s = R.s;
      if (R.w < 8 || R.h < 8) { ctx.restore(); return; }
      var x0 = R.x, y0 = R.y, x1 = R.x + R.w, y1 = R.y + R.h;
      var rad = Math.min(26 * s, R.w * 0.2, R.h * 0.2);
      var i;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1) 缸里：贴着前玻璃的沙地边沿 + 水面
      ctx.save();
      rrect(ctx, x0, y0, R.w, R.h, rad);
      ctx.clip();
      var sb = 13 * s;
      ctx.fillStyle = '#e3b765';
      ctx.fillRect(x0, y1 - sb, R.w, sb);
      ctx.fillStyle = '#f7d996';
      ctx.fillRect(x0, y1 - sb, R.w, 3.5 * s);
      // 水面：顶上一条浅色的空气层，下沿是慢慢起伏的波浪
      var wy = y0 + 20 * s;
      var step = Math.max(8, R.w / 40);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (i = 0; i <= R.w + step; i += step) {
        ctx.lineTo(x0 + i, wy + sin(i / (70 * s) + t * 0.9) * 3 * s + sin(i / (31 * s) - t * 0.6) * 1.5 * s);
      }
      ctx.lineTo(x1, y0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(236,250,255,0.78)';
      ctx.fill();
      ctx.beginPath();
      for (i = 0; i <= R.w + step; i += step) {
        var yy = wy + sin(i / (70 * s) + t * 0.9) * 3 * s + sin(i / (31 * s) - t * 0.6) * 1.5 * s;
        if (i === 0) ctx.moveTo(x0 + i, yy); else ctx.lineTo(x0 + i, yy);
      }
      ctx.lineWidth = Math.max(1.5, 3 * s);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.stroke();
      // 玻璃高光：左上两道斜的柔光，右下一小道
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      var gw = Math.min(R.w * 0.09, 70 * s), gh = Math.min(R.h * 0.5, 330 * s), gx = x0 + R.w * 0.05, gy = y0 + 34 * s;
      ctx.beginPath();
      ctx.moveTo(gx + gh * 0.32, gy); ctx.lineTo(gx + gh * 0.32 + gw, gy);
      ctx.lineTo(gx + gw, gy + gh); ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(gx + gh * 0.32 + gw * 1.35, gy); ctx.lineTo(gx + gh * 0.32 + gw * 1.75, gy);
      ctx.lineTo(gx + gw * 1.75, gy + gh); ctx.lineTo(gx + gw * 1.35, gy + gh);
      ctx.closePath();
      ctx.fill();
      var hh2 = gh * 0.4, hx = x1 - R.w * 0.05 - gw * 0.6 - hh2 * 0.32, hy = y1 - sb - 20 * s - hh2;
      ctx.beginPath();
      ctx.moveTo(hx + hh2 * 0.32, hy); ctx.lineTo(hx + hh2 * 0.32 + gw * 0.6, hy);
      ctx.lineTo(hx + gw * 0.6, hy + hh2); ctx.lineTo(hx, hy + hh2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 2) 缸外：暖色的房间和放鱼缸的小木架（把缸外的海底盖住）
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      rrect2(ctx, x0, y0, R.w, R.h, rad);
      ctx.fillStyle = '#ffe9c9';
      ctx.fill('evenodd');
      var shelfY = y1 + 7 * s;
      if (shelfY < H) {
        ctx.fillStyle = '#e0a868';
        ctx.fillRect(0, shelfY, W, H - shelfY);
        ctx.fillStyle = '#c98a4b';
        ctx.fillRect(0, shelfY, W, Math.min(5 * s, H - shelfY));
      }

      // 3) 玻璃缸的边：深色外线 + 浅色玻璃 + 内侧一道白色高光
      var ew = Math.max(3, 7 * s);
      rrect(ctx, x0, y0, R.w, R.h, rad);
      ctx.lineWidth = ew + Math.max(2, 3.5 * s);
      ctx.strokeStyle = '#3f86b8';
      ctx.stroke();
      ctx.lineWidth = ew;
      ctx.strokeStyle = '#c9efff';
      ctx.stroke();
      ctx.lineWidth = Math.max(1, ew * 0.3);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.moveTo(x0 - ew * 0.12, y1 - rad - R.h * 0.25);
      ctx.lineTo(x0 - ew * 0.12, y0 + rad);
      ctx.arc(x0 + rad, y0 + rad, rad + ew * 0.12, PI, PI * 1.5);
      ctx.lineTo(x0 + rad + R.w * 0.3, y0 - ew * 0.12);
      ctx.stroke();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  // 追加到当前路径里的圆角矩形（不 beginPath，给 evenodd 挖洞用）
  function rrect2(g, x, y, w, h, rad) {
    g.moveTo(x + rad, y);
    g.lineTo(x + w - rad, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rad);
    g.lineTo(x + w, y + h - rad);
    g.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    g.lineTo(x + rad, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rad);
    g.lineTo(x, y + rad);
    g.quadraticCurveTo(x, y, x + rad, y);
    g.closePath();
  }

  // 晚安的夜色：整屏深蓝叠加 + 月亮 + 慢慢明暗的小星星 + 一道月光
  var NIGHT_STARS = (function () {
    var rnd = makeRand(77031), a = [], i;
    for (i = 0; i < 26; i++) a.push({ x: rnd(), y: rnd() * rnd(), s: 0.6 + rnd() * 0.8, p: rnd() * TAU, k: 0.35 + rnd() * 0.4 });
    return a;
  })();

  function drawNight(ctx, view, t, alpha) {
    if (!ctx) return;
    var v = (view && typeof view === 'object') ? view : (Game.view || {});
    var W = num(v.w, 0), H = num(v.h, 0);
    if (!(W > 4) || !(H > 4)) return;
    alpha = clamp(num(alpha, 1), 0, 1);
    if (alpha <= 0) return;
    t = num(t, 0);
    var s = num(v.s, 0);
    if (!(s > 0)) s = Math.min(W, H) / 720;
    var sf = v.safe || {};
    var top = Math.max(0, num(sf.top, 0)), right = Math.max(0, num(sf.right, 0)), left = Math.max(0, num(sf.left, 0));
    ctx.save();
    try {
      var base = ctx.globalAlpha * alpha;
      var i;
      // 深蓝色的夜：上面深、下面稍浅，留得住生物的轮廓
      ctx.globalAlpha = base;
      var gr = ctx.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, 'rgba(14,24,74,0.78)');
      gr.addColorStop(0.6, 'rgba(18,34,96,0.62)');
      gr.addColorStop(1, 'rgba(22,40,104,0.5)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
      // 月亮的位置：右上角，让出安全区
      var mr = clamp(46 * s, 18, 90);
      var mx = W - right - mr * 2.1, my = top + mr * 1.9;
      // 月光：从月亮往左下的一道很淡的光
      var bl = Math.min(H * 0.75, 620 * s);
      var bg2 = ctx.createLinearGradient(mx, my, mx - bl * 0.45, my + bl);
      bg2.addColorStop(0, 'rgba(255,246,200,0.2)');
      bg2.addColorStop(1, 'rgba(255,246,200,0)');
      ctx.fillStyle = bg2;
      ctx.beginPath();
      ctx.moveTo(mx - mr * 0.7, my); ctx.lineTo(mx + mr * 0.7, my);
      ctx.lineTo(mx - bl * 0.45 + mr * 3.2, my + bl); ctx.lineTo(mx - bl * 0.45 - mr * 3.2, my + bl);
      ctx.closePath();
      ctx.fill();
      // 星星：只有缓慢的明暗和大小变化
      ctx.fillStyle = '#fff6c4';
      for (i = 0; i < NIGHT_STARS.length; i++) {
        var st = NIGHT_STARS[i];
        var sx = left + st.x * (W - left - right);
        var sy = top + 14 * s + st.y * H * 0.5;
        if (Math.abs(sx - mx) < mr * 1.8 && Math.abs(sy - my) < mr * 1.8) continue;
        var tw = 0.5 + 0.5 * sin(t * st.k + st.p);
        ctx.globalAlpha = base * (0.55 + 0.4 * tw);
        sparklePath(ctx, sx, sy, clamp(7 * s * st.s, 2, 16) * (0.8 + 0.25 * tw));
        ctx.fill();
      }
      // 月亮：柔光 + 弯月 + 闭着眼睛的小脸
      ctx.globalAlpha = base;
      var hg = ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 2.3);
      hg.addColorStop(0, 'rgba(255,244,180,0.42)');
      hg.addColorStop(1, 'rgba(255,244,180,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(mx, my, mr * 2.3, 0, TAU);
      ctx.fill();
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(-0.35 + sin(t * 0.5) * 0.04);
      ctx.beginPath();
      ctx.arc(0, 0, mr, PI * 0.28, PI * 1.72);
      ctx.arc(mr * 0.62, 0, mr * 0.84, PI * 1.6, PI * 0.4, true);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.fillStyle = '#ffe58a';
      ctx.fill();
      ctx.lineWidth = clamp(mr * 0.08, 1.5, 5);
      ctx.strokeStyle = '#d9a82a';
      ctx.stroke();
      ctx.lineCap = 'round';
      ctx.lineWidth = clamp(mr * 0.07, 1.2, 4);
      ctx.strokeStyle = '#8a6420';
      ctx.beginPath();
      ctx.arc(-mr * 0.5, -mr * 0.12, mr * 0.13, PI * 0.1, PI * 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-mr * 0.52, mr * 0.3, mr * 0.12, PI * 0.15, PI * 0.85);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,140,150,0.5)';
      ctx.beginPath();
      ctx.ellipse(-mr * 0.74, mr * 0.12, mr * 0.11, mr * 0.075, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ───────────── v17：帽子 ───────────── */

  // 帽子都在自己的小坐标里画：原点是帽子底边中点（扣在头顶上），y 向上为负，帽身宽约 1。lw 是描边宽度。
  function hatBeanie(g, lw) {
    g.beginPath();
    g.moveTo(-0.43, -0.02);
    g.bezierCurveTo(-0.46, -0.66, 0.46, -0.66, 0.43, -0.02);
    g.closePath();
    fillStroke(g, '#ff6b6b', '#b83a3a', lw);
    g.beginPath();
    g.moveTo(-0.2, -0.14); g.lineTo(-0.17, -0.42);
    g.moveTo(0, -0.14); g.lineTo(0, -0.48);
    g.moveTo(0.2, -0.14); g.lineTo(0.17, -0.42);
    strokeOnly(g, '#ff9a9a', lw * 0.9);
    rrect(g, -0.49, -0.15, 0.98, 0.2, 0.09);
    fillStroke(g, '#ffffff', '#b8a0a8', lw);
    circ(g, 0, -0.56, 0.14);
    fillStroke(g, '#ffffff', '#b8a0a8', lw);
  }

  function hatFlower(g, lw) {
    var i;
    g.beginPath();
    g.moveTo(0, 0.04); g.lineTo(0, -0.14);
    strokeOnly(g, '#3fa860', lw * 2.2);
    for (i = 0; i < 5; i++) {
      var a = -PI / 2 + i * TAU / 5;
      circ(g, cos(a) * 0.2, -0.32 + sin(a) * 0.2, 0.17);
      fillStroke(g, '#ff9ec4', '#c2527f', lw);
    }
    for (i = 0; i < 5; i++) {
      var a2 = -PI / 2 + i * TAU / 5;
      circ(g, cos(a2) * 0.17, -0.32 + sin(a2) * 0.17, 0.13);
      g.fillStyle = '#ff9ec4';
      g.fill();
    }
    circ(g, 0, -0.32, 0.13);
    fillStroke(g, '#ffe066', '#c9962a', lw);
  }

  function hatSunhat(g, lw) {
    ell(g, 0, -0.02, 0.64, 0.16);
    fillStroke(g, '#ffe09a', '#b8862e', lw);
    g.beginPath();
    g.moveTo(-0.31, -0.05);
    g.bezierCurveTo(-0.33, -0.56, 0.33, -0.56, 0.31, -0.05);
    g.quadraticCurveTo(0, 0.04, -0.31, -0.05);
    g.closePath();
    fillStroke(g, '#ffe9b0', '#b8862e', lw);
    g.beginPath();
    g.moveTo(-0.3, -0.13);
    g.quadraticCurveTo(0, -0.04, 0.3, -0.13);
    g.lineCap = 'butt';
    strokeOnly(g, '#ff6b6b', 0.09);
    g.lineCap = 'round';
  }

  function hatLeaf(g, lw) {
    g.save();
    g.translate(-0.05, -0.1);
    g.rotate(-0.45);
    g.beginPath();
    g.moveTo(-0.42, 0.04);
    g.quadraticCurveTo(-0.1, -0.42, 0.46, -0.1);
    g.quadraticCurveTo(0.12, 0.22, -0.42, 0.04);
    g.closePath();
    fillStroke(g, '#ff9d3c', '#b85a12', lw);
    g.beginPath();
    g.moveTo(-0.5, 0.08); g.lineTo(-0.3, 0.02);
    g.quadraticCurveTo(0, -0.1, 0.36, -0.09);
    g.moveTo(-0.1, -0.05); g.lineTo(0.0, -0.2);
    g.moveTo(0.08, -0.08); g.lineTo(0.2, 0.04);
    strokeOnly(g, '#b85a12', lw * 0.8);
    g.restore();
  }

  function hatParty(g, lw) {
    g.beginPath();
    g.moveTo(-0.3, 0); g.lineTo(0, -0.8); g.lineTo(0.3, 0);
    g.closePath();
    g.lineJoin = 'round';
    g.fillStyle = '#a98bff';
    g.fill();
    g.save();
    g.clip();
    g.beginPath();
    g.moveTo(-0.4, -0.12); g.lineTo(0.4, -0.3);
    g.moveTo(-0.4, -0.4); g.lineTo(0.4, -0.58);
    g.lineCap = 'butt';
    strokeOnly(g, '#ffd93d', 0.1);
    g.restore();
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-0.3, 0); g.lineTo(0, -0.8); g.lineTo(0.3, 0);
    g.closePath();
    strokeOnly(g, '#6048b8', lw);
    rrect(g, -0.34, -0.08, 0.68, 0.13, 0.06);
    fillStroke(g, '#ff7eb6', '#a8406e', lw);
    circ(g, 0, -0.83, 0.11);
    fillStroke(g, '#ffd93d', '#c9962a', lw);
  }

  var HATS = { beanie: hatBeanie, flower: hatFlower, sunhat: hatSunhat, leaf: hatLeaf, party: hatParty };

  // 帽子戴在哪：以眼睛为基准（眼睛跟着头动，帽子也就跟着头动）。
  // [dx, dy, 宽, 倾斜]，dx / dy / 宽 都以"眼睛半径"为单位，dx 朝前为正，dy 向上为负；从两只眼睛的中点（或唯一那只眼睛）算起。
  var HAT_ONE = [-0.5, -1.9, 3.9, -0.12];    // 侧面的鱼：一只眼睛，头顶在眼睛后上方
  var HAT_TWO = [0, -2.2, 4.2, 0];            // 正脸：两只眼睛
  var HAT_ANCHOR = {
    crab: [0, -1.5, 3.0, 0],                  // 眼睛长在柄上：帽子落在两只眼睛中间
    squid: [0, -6.4, 4.4, 0],                 // 眼睛在下面，头顶（外套膜尖）在很上面
    whale: [-0.8, -2.2, 4.8, -0.12],
    shark: [-0.6, -2.4, 5.6, -0.1],           // 大家伙眼睛小，帽子按眼睛算会太小
    orca: [-0.6, -2.4, 5.6, -0.1],
    bluewhale: [-1.0, -2.6, 6.2, -0.1],
    narwhal: [-1.6, -2.3, 5.0, -0.2],         // 让开前面的长角
    dolphin: [-0.6, -2.0, 4.6, -0.12],
    sword: [-0.6, -2.0, 4.6, -0.12]
  };
  // 没记到眼睛时（比如河豚鼓气时眼睛是另外画的）：按身体坐标里的大概位置戴
  var HAT_FALLBACK = { ex: 0.28, ey: -0.22, er: 0.2 };

  var HAT = null;        // 这次 drawFish 要戴的帽子（绘制函数）
  var HAT_KEY = '';      // 这次的形状名
  var HAT_REC = null;    // 画的过程中记下的眼睛位置和当时的变换

  function hatNote(g, ex, ey, er) {
    try {
      if (typeof g.getTransform !== 'function') return;
      var m = g.getTransform();
      if (!m) return;
      HAT_REC.e.push({ a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f, ex: ex, ey: ey, er: er });
    } catch (e) { /* ignore */ }
  }

  function paintHat(g) {
    var rec = HAT_REC;
    var e0 = rec && rec.e[0];
    if (!e0) {
      try {
        var m0 = g.getTransform();
        e0 = { a: m0.a, b: m0.b, c: m0.c, d: m0.d, e: m0.e, f: m0.f, ex: HAT_FALLBACK.ex, ey: HAT_FALLBACK.ey, er: HAT_FALLBACK.er };
      } catch (e2) { return; }
    }
    var e1 = rec ? rec.e[1] : null;
    var two = !!(e1 && Math.abs(e1.a - e0.a) < 1e-6 && Math.abs(e1.e - e0.e) < 1e-6 && Math.abs(e1.f - e0.f) < 1e-6 && Math.abs(e1.d - e0.d) < 1e-6);
    var A = HAT_ANCHOR[HAT_KEY] || (two ? HAT_TWO : HAT_ONE);
    var er = two ? Math.max(e0.er, e1.er) : e0.er;
    if (!(er > 0)) return;
    var mx = two ? (e0.ex + e1.ex) * 0.5 : e0.ex;
    var my = two ? Math.min(e0.ey, e1.ey) : e0.ey;
    g.save();
    try {
      g.setTransform(e0.a, e0.b, e0.c, e0.d, e0.e, e0.f);
      g.translate(mx + A[0] * er, my + A[1] * er);
      g.rotate(A[3]);
      var sz = A[2] * er;
      g.scale(sz, sz);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      HAT(g, LW / sz);
    } catch (e) { /* ignore */ }
    g.restore();
  }

  /* ───────────── v17：季节粒子（画在背景的动态层） ───────────── */

  var SEASON_BITS = (function () {
    var rnd = makeRand(51717), a = [], i;
    for (i = 0; i < 24; i++) a.push({ x: rnd(), o: rnd(), v: 0.6 + rnd() * 0.8, s: 0.7 + rnd() * 0.6, p: rnd() * TAU, w: 0.5 + rnd() });
    return a;
  })();
  var CONFETTI_COLORS = ['#ff7eb6', '#ffd93d', '#6bd968', '#4dc3ff', '#a78bfa', '#ff9f43'];
  var LEAF_COLORS = ['#ff9d3c', '#ffc94d', '#f2714a'];

  function seasonKind() {
    try {
      if (typeof Game.season !== 'function') return null;
      var se = Game.season();
      var k = se && se.particles;
      return (k === 'snow' || k === 'petal' || k === 'sparkle' || k === 'leaf' || k === 'confetti') ? k : null;
    } catch (e) { return null; }
  }

  function drawSeason(ctx, b, t, kind) {
    var w = b.w, h = b.h, s = b.s;
    var n = isQuiet() ? 12 : 24;
    var a0 = ctx.globalAlpha;
    var span = h + 80 * s;
    var i, p, x, y, u, rot, sz;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (i = 0; i < n; i++) {
      p = SEASON_BITS[i];
      if (kind === 'sparkle') {
        // 水面上慢慢明暗的阳光碎片：只在最上面一条，位置几乎不动
        u = 0.5 + 0.5 * sin(t * 0.55 * p.v + p.p);
        x = p.x * w + sin(t * 0.2 + p.p) * 14 * s;
        y = (0.03 + p.o * 0.2) * h;
        ctx.globalAlpha = a0 * (0.18 + 0.42 * u);
        sparklePath(ctx, x, y, (8 + 8 * p.s) * s * (0.7 + 0.4 * u));
        ctx.fillStyle = '#fffbe0';
        ctx.fill();
        continue;
      }
      var up = kind === 'confetti' && i % 6 === 5;        // 彩纸里夹几只往上飘的小气球
      u = ((t * (up ? 16 : (kind === 'snow' ? 22 : 30)) * p.v * s + p.o * span) % span + span) % span;
      y = up ? h + 40 * s - u : u - 40 * s;
      x = p.x * w + sin(t * 0.7 * p.w + p.p) * (kind === 'snow' ? 14 : 26) * s;
      rot = p.p + t * 0.9 * (p.w - 1) * (kind === 'snow' ? 0.3 : 1) + sin(t * 1.1 + p.p) * 0.5;
      sz = (kind === 'snow' ? 6.5 : 10) * p.s * s;
      ctx.globalAlpha = a0 * (kind === 'snow' ? 0.7 : (up ? 0.85 : 0.62));
      if (kind === 'snow') {
        if (i % 3 === 0) {
          ctx.beginPath();
          for (var k = 0; k < 3; k++) {
            var sa = rot + k * PI / 3;
            ctx.moveTo(x - cos(sa) * sz * 1.5, y - sin(sa) * sz * 1.5);
            ctx.lineTo(x + cos(sa) * sz * 1.5, y + sin(sa) * sz * 1.5);
          }
          ctx.lineWidth = Math.max(1, sz * 0.4);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(x, y, sz * 0.8, 0, TAU);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      } else if (up) {
        ctx.beginPath();
        ctx.moveTo(x, y + sz * 1.5);
        ctx.quadraticCurveTo(x + sz * 0.5, y + sz * 2.6, x, y + sz * 3.6);
        ctx.lineWidth = Math.max(1, 1.2 * s);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(x, y, sz * 1.25, sz * 1.5, 0, 0, TAU);
        ctx.fillStyle = CONFETTI_COLORS[i % 6];
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x - sz * 0.45, y - sz * 0.6, sz * 0.28, sz * 0.4, -0.5, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        if (kind === 'confetti') {
          // 翻转着往下落的小纸片
          ctx.scale(1, 0.35 + 0.65 * Math.abs(cos(t * 1.3 * p.w + p.p)));
          ctx.fillStyle = CONFETTI_COLORS[i % 6];
          ctx.fillRect(-sz * 0.9, -sz * 0.5, sz * 1.8, sz);
        } else {
          ctx.beginPath();
          ctx.moveTo(-sz * 1.2, 0);
          ctx.quadraticCurveTo(0, -sz * (kind === 'petal' ? 1.0 : 0.85), sz * 1.2, 0);
          ctx.quadraticCurveTo(0, sz * (kind === 'petal' ? 1.0 : 0.85), -sz * 1.2, 0);
          ctx.closePath();
          ctx.fillStyle = kind === 'petal' ? (i % 2 ? '#ffc2dc' : '#ff9ec4') : LEAF_COLORS[i % 3];
          ctx.fill();
          if (kind === 'leaf') {
            ctx.beginPath();
            ctx.moveTo(-sz * 1.5, 0); ctx.lineTo(sz * 0.8, 0);
            ctx.lineWidth = Math.max(1, sz * 0.16);
            ctx.strokeStyle = 'rgba(160,80,20,0.7)';
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = a0;
  }

  /* ───────────── v17：贴纸本 ───────────── */

  function stickerPageRect(view) {
    var v = (view && typeof view === 'object') ? view : (Game.view || {});
    var w = num(v.w, 0), h = num(v.h, 0);
    var s = num(v.s, 0);
    if (!(s > 0)) s = Math.min(w, h) / 720;
    if (!(s > 0)) s = 1;
    var sf = v.safe || {};
    var L = Math.max(0, num(sf.left, 0)), T = Math.max(0, num(sf.top, 0));
    var Rt = Math.max(0, num(sf.right, 0)), B = Math.max(0, num(sf.bottom, 0));
    var m = 14 * s, btn = 84 * s;          // btn：给左上角的返回按钮留的位置
    var x0, y0, x1, y1;
    if (h >= w) {
      // 竖屏：返回按钮在页面上方，下面约 30% 留给贴纸托盘
      x0 = L + m; x1 = w - Rt - m;
      y0 = T + btn;
      y1 = T + (h - T - B) * 0.7 - m * 0.5;
    } else {
      // 横屏：返回按钮在页面左边，右边约 32% 留给贴纸托盘
      x0 = L + btn; x1 = L + (w - L - Rt) * 0.68 - m * 0.5;
      y0 = T + m; y1 = h - B - m;
    }
    if (x1 < x0) x1 = x0;
    if (y1 < y0) y1 = y0;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  var pageCache = null;   // { key, layer, pad }

  function paintPage(g, w, h) {
    var u = Math.min(w, h);
    var rad = u * 0.045;
    var lw = clamp(u * 0.006, 1.5, 4);
    var i;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // 纸页和边
    rrect(g, 0, 0, w, h, rad);
    g.fillStyle = '#fff6e0';
    g.fill();
    g.lineWidth = lw;
    g.strokeStyle = '#e3c58f';
    g.stroke();
    // 里面一圈缝线
    var ins = u * 0.035;
    rrect(g, ins, ins, w - ins * 2, h - ins * 2, rad * 0.6);
    g.setLineDash([u * 0.022, u * 0.016]);
    g.lineWidth = lw * 0.8;
    g.strokeStyle = 'rgba(222,190,130,0.75)';
    g.stroke();
    g.setLineDash([]);
    // 淡淡的海洋涂鸦（只在四周，中间留给贴纸）
    var d = u * 0.1;
    g.lineWidth = Math.max(1.2, u * 0.006);
    g.strokeStyle = 'rgba(96,170,214,0.3)';
    g.fillStyle = 'rgba(96,170,214,0.12)';
    // 底边的波浪
    g.beginPath();
    for (var row = 0; row < 2; row++) {
      var wy = h - ins - d * (0.45 + row * 0.42);
      var n = Math.max(3, Math.round((w - ins * 4) / (d * 0.9)));
      var ww = (w - ins * 4) / n;
      g.moveTo(ins * 2, wy);
      for (i = 0; i < n; i++) g.quadraticCurveTo(ins * 2 + (i + 0.5) * ww, wy - d * 0.3 * (row ? -1 : 1), ins * 2 + (i + 1) * ww, wy);
    }
    g.stroke();
    // 小鱼
    function dFish(x, y, k, dir) {
      g.save(); g.translate(x, y); g.scale(dir * k, k);
      g.beginPath();
      g.ellipse(0, 0, 0.5, 0.32, 0, 0, TAU);
      g.moveTo(-0.45, 0); g.lineTo(-0.85, -0.3); g.lineTo(-0.85, 0.3); g.closePath();
      g.lineWidth = Math.max(1.2, u * 0.006) / k;
      g.stroke();
      g.beginPath(); g.arc(0.22, -0.08, 0.05, 0, TAU); g.fill(); g.fill();
      g.restore();
    }
    // 小星星 / 泡泡 / 贝壳
    function dStar(x, y, k) {
      g.beginPath();
      for (var q = 0; q < 10; q++) { var a = -PI / 2 + q * PI / 5, rr = (q % 2) ? k * 0.45 : k; if (q) g.lineTo(x + cos(a) * rr, y + sin(a) * rr); else g.moveTo(x + cos(a) * rr, y + sin(a) * rr); }
      g.closePath(); g.stroke();
    }
    function dBub(x, y, k) { g.beginPath(); g.arc(x, y, k, 0, TAU); g.stroke(); g.beginPath(); g.arc(x, y, k * 0.55, PI * 1.1, PI * 1.45); g.stroke(); }
    function dShell(x, y, k) {
      g.beginPath(); g.moveTo(x - k, y); g.bezierCurveTo(x - k, y - k * 1.5, x + k, y - k * 1.5, x + k, y); g.closePath(); g.stroke();
      g.beginPath(); for (var q = -1; q <= 1; q++) { g.moveTo(x, y); g.lineTo(x + q * k * 0.5, y - k * 0.95); } g.stroke();
    }
    var xr = w - ins - d * 0.9, xl = ins + d * 1.3;
    dFish(xr - d * 0.2, ins + d * 0.8, d * 0.7, -1);
    dFish(xl + d * 0.6, h - ins - d * 1.5, d * 0.55, 1);
    dStar(xr, h - ins - d * 1.55, d * 0.36);
    dStar(xl + d * 2.2, ins + d * 0.6, d * 0.26);
    dBub(xr - d * 1.5, ins + d * 0.5, d * 0.2);
    dBub(xr - d * 1.1, ins + d * 1.0, d * 0.12);
    dBub(xl + d * 0.2, h * 0.5, d * 0.16);
    dBub(xr + d * 0.2, h * 0.52, d * 0.22);
    dShell(xr - d * 1.6, h - ins - d * 1.25, d * 0.34);
    // 装订孔（竖屏、横屏都在左边）
    var holes = Math.max(3, Math.min(9, Math.round(h / (u * 0.2))));
    for (i = 0; i < holes; i++) {
      var hy = h * (i + 0.5) / holes;
      var hx = ins + u * 0.04;
      g.beginPath();
      g.arc(hx, hy, u * 0.022, 0, TAU);
      g.fillStyle = '#d9c7a3';
      g.fill();
      g.lineWidth = lw * 0.8;
      g.strokeStyle = '#b89c6a';
      g.stroke();
      g.beginPath();
      g.arc(hx - u * 0.005, hy - u * 0.005, u * 0.011, 0, TAU);
      g.fillStyle = 'rgba(120,90,50,0.35)';
      g.fill();
    }
  }

  function drawStickerPage(ctx, rect, t) {
    if (!ctx || !rect || typeof rect !== 'object') return;
    var x = num(rect.x, 0), y = num(rect.y, 0), w = num(rect.w, 0), h = num(rect.h, 0);
    if (!(w > 8) || !(h > 8)) return;
    if (w > 8192) w = 8192;
    if (h > 8192) h = 8192;
    ctx.save();
    try {
      var u = Math.min(w, h);
      // 纸页的投影（每帧一个圆角矩形，很便宜）
      rrect(ctx, x + u * 0.008, y + u * 0.018, w, h, u * 0.045);
      ctx.fillStyle = 'rgba(70,50,20,0.22)';
      ctx.fill();
      var sc = clamp(ctxScale(ctx), 0.5, 3);
      var key = Math.round(w * 2) + '|' + Math.round(h * 2) + '|' + Math.round(sc * 100);
      if (!pageCache || pageCache.key !== key) {
        var pad = 3;
        var cw = Math.ceil((w + pad * 2) * sc), ch = Math.ceil((h + pad * 2) * sc);
        var k = Math.max(cw, ch) > 4096 ? 4096 / Math.max(cw, ch) : 1;
        var layer = makeCanvas(Math.ceil(cw * k), Math.ceil(ch * k));
        pageCache = { key: key, layer: null, pad: pad };
        if (layer) {
          try {
            layer.g.setTransform(sc * k, 0, 0, sc * k, pad * sc * k, pad * sc * k);
            paintPage(layer.g, w, h);
            pageCache.layer = layer;
          } catch (e1) { pageCache.layer = null; }
        }
      }
      if (pageCache.layer) {
        ctx.drawImage(pageCache.layer.canvas, x - pageCache.pad, y - pageCache.pad, w + pageCache.pad * 2, h + pageCache.pad * 2);
      } else {
        ctx.translate(x, y);
        paintPage(ctx, w, h);
      }
    } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ── 贴纸图标：单位坐标，内容落在半径 1 以内 ── */

  function skHeart(g, k, fill, line) {
    g.beginPath();
    g.moveTo(0, k * 0.95);
    g.bezierCurveTo(-k * 1.45, k * 0.05, -k * 0.85, -k * 1.05, 0, -k * 0.38);
    g.bezierCurveTo(k * 0.85, -k * 1.05, k * 1.45, k * 0.05, 0, k * 0.95);
    g.closePath();
    fillStroke(g, fill, line);
    ell(g, -k * 0.4, -k * 0.34, k * 0.2, k * 0.11, -0.7);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fill();
  }
  function skSmile(g, x, y, k) {
    g.fillStyle = INK;
    circ(g, x - k, y, k * 0.32); g.fill();
    circ(g, x + k, y, k * 0.32); g.fill();
    g.beginPath();
    g.arc(x, y + k * 0.5, k * 0.7, PI * 0.15, PI * 0.85);
    strokeOnly(g, INK, LW * 0.8);
    g.fillStyle = CHEEK;
    ell(g, x - k * 1.9, y + k * 0.7, k * 0.5, k * 0.32); g.fill();
    ell(g, x + k * 1.9, y + k * 0.7, k * 0.5, k * 0.32); g.fill();
  }

  var STICKER_ICONS = {
    star: function (g) { iconStar(g, 0, 0.04, 1.02, 0); skSmile(g, 0, 0.02, 0.14); },
    trophy: function (g) {
      var gold = '#ffd24d', gl = '#b8860b', i;
      for (i = -1; i <= 1; i += 2) {
        g.beginPath();
        g.arc(i * 0.5, -0.38, 0.24, i < 0 ? PI * 0.5 : -PI * 0.5, i < 0 ? PI * 1.5 : PI * 0.5);
        tube(g, 0.11, gold, gl);
      }
      rrect(g, -0.09, 0.05, 0.18, 0.38, 0.03);
      fillStroke(g, gold, gl);
      rrect(g, -0.42, 0.4, 0.84, 0.3, 0.07);
      fillStroke(g, '#c9833f', '#7a4a1e');
      g.beginPath();
      g.moveTo(-0.52, -0.78); g.lineTo(0.52, -0.78);
      g.quadraticCurveTo(0.5, 0.06, 0, 0.14);
      g.quadraticCurveTo(-0.5, 0.06, -0.52, -0.78);
      g.closePath();
      fillStroke(g, gold, gl);
      ell(g, -0.28, -0.4, 0.07, 0.24, 0.1);
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fill();
      iconStar(g, 0.04, -0.36, 0.3, 0);
    },
    crown: function (g) {
      var i;
      g.beginPath();
      g.moveTo(-0.72, 0.5); g.lineTo(-0.84, -0.32); g.lineTo(-0.38, 0.06); g.lineTo(0, -0.62);
      g.lineTo(0.38, 0.06); g.lineTo(0.84, -0.32); g.lineTo(0.72, 0.5);
      g.closePath();
      fillStroke(g, '#ffd24d', '#b8860b');
      rrect(g, -0.74, 0.3, 1.48, 0.26, 0.08);
      fillStroke(g, '#ffb82e', '#b8860b');
      var J = [-0.84, -0.36, '#ff6b8f', 0, -0.66, '#6fc3ff', 0.84, -0.36, '#ff6b8f'];
      for (i = 0; i < 3; i++) { circ(g, J[i * 3], J[i * 3 + 1], 0.12); fillStroke(g, J[i * 3 + 2], '#b8860b'); }
      for (i = -1; i <= 1; i++) { circ(g, i * 0.4, 0.43, 0.07); g.fillStyle = i ? '#6fe0a8' : '#ff6b8f'; g.fill(); }
    },
    treasure: function (g) {
      g.save(); g.translate(0, 0.62); g.scale(1.55, 1.55);
      var keep = LW; LW = LW / 1.55;
      decoChest(g, 0, 0);
      LW = keep;
      g.restore();
      dkStar(g, -0.5, -0.62, 0.2, 1); dkStar(g, 0.42, -0.7, 0.26, 1); dkStar(g, 0, -0.5, 0.14, 1);
    },
    sparkle: function (g) {
      g.lineJoin = 'round';
      sparklePath(g, -0.08, 0.06, 0.86); fillStroke(g, '#fff3a6', '#d99a00');
      sparklePath(g, 0.62, -0.6, 0.3); fillStroke(g, '#ffffff', '#d99a00');
      sparklePath(g, -0.66, -0.62, 0.2); fillStroke(g, '#ffffff', '#d99a00');
      skSmile(g, -0.08, 0.04, 0.1);
    },
    palette: function (g) {
      g.beginPath();
      g.moveTo(-0.9, 0.05);
      g.bezierCurveTo(-0.92, -0.75, 0.9, -0.85, 0.9, -0.05);
      g.bezierCurveTo(0.9, 0.35, 0.45, 0.2, 0.4, 0.45);
      g.bezierCurveTo(0.36, 0.85, -0.88, 0.8, -0.9, 0.05);
      g.closePath();
      fillStroke(g, '#f2d6a0', '#a87a3c');
      circ(g, 0.02, 0.38, 0.13);
      fillStroke(g, '#fff6e0', '#a87a3c');
      var Dd = [-0.58, 0.12, -0.5, -0.32, -0.1, -0.5, 0.34, -0.42, 0.6, -0.1];
      for (var i = 0; i < 5; i++) { circ(g, Dd[i * 2], Dd[i * 2 + 1], 0.15); fillStroke(g, RAINBOW[i < 3 ? i : i + 1], 'rgba(120,80,40,0.55)', LW * 0.7); }
    },
    heart: function (g) { g.save(); g.translate(0, -0.06); skHeart(g, 0.86, '#ff6f9c', '#c23a69'); g.restore(); },
    gift: function (g) { g.save(); g.translate(0, 0.06); g.scale(1.15, 1.15); iconGift(g, 0); g.restore(); },
    bubbles: function (g) {
      iconSmallBubble(g, -0.26, 0.3, 0.6);
      iconSmallBubble(g, 0.5, -0.2, 0.4);
      iconSmallBubble(g, -0.3, -0.62, 0.27);
    },
    hug: function (g) {
      miniFish(g, -0.36, 0.3, 0.5, 1, '#ff9a3c', '#b8601a', 0);
      miniFish(g, 0.36, 0.3, 0.5, -1, '#6fc3ff', '#2a78b8', 0);
      g.save(); g.translate(0, -0.5); skHeart(g, 0.36, '#ff6f9c', '#c23a69'); g.restore();
    },
    wand: function (g) {
      g.beginPath();
      g.moveTo(-0.66, 0.74); g.lineTo(0.1, -0.02);
      tube(g, 0.14, '#b58cff', '#6f4fb8');
      iconStar(g, 0.3, -0.26, 0.66, 0.25);
      dkStar(g, -0.5, -0.5, 0.17, 1); dkStar(g, 0.74, 0.44, 0.15, 1); dkStar(g, -0.2, 0.1, 0.11, 1);
    },
    bowl: function (g) {
      circ(g, 0, 0.12, 0.78);
      g.fillStyle = '#e6f7ff';
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = '#8fd8ff';
      g.fillRect(-1, -0.22, 2, 1.4);
      ell(g, 0, 0.92, 0.7, 0.2);
      g.fillStyle = '#ffe7a8';
      g.fill();
      g.restore();
      miniFish(g, 0.02, 0.26, 0.3, 1, '#ff9a3c', '#b8601a', 0);
      iconSmallBubble(g, 0.4, -0.02, 0.07);
      circ(g, 0, 0.12, 0.78);
      strokeOnly(g, '#2f8fd6');
      rrect(g, -0.5, -0.8, 1.0, 0.2, 0.09);
      fillStroke(g, '#c4ecff', '#2f8fd6');
      g.beginPath();
      g.arc(0, 0.12, 0.62, PI * 1.08, PI * 1.36);
      strokeOnly(g, 'rgba(255,255,255,0.9)', 0.07);
    },
    sprout: function (g) {
      g.beginPath();
      g.moveTo(0, 0.62); g.quadraticCurveTo(-0.06, 0.2, 0.02, -0.2);
      tube(g, 0.13, '#5fcf80', '#2f8a4c');
      g.save(); g.translate(0, -0.18); g.rotate(-2.5); leaf(g, 0, 0, 0, 0.78, '#7bdc6a', '#2f8a4c'); g.restore();
      g.save(); g.translate(0.02, -0.2); g.rotate(-0.75); leaf(g, 0, 0, 0, 0.82, '#5fcf80', '#2f8a4c'); g.restore();
      g.beginPath();
      g.moveTo(-0.62, 0.8); g.bezierCurveTo(-0.6, 0.36, 0.6, 0.36, 0.62, 0.8);
      g.closePath();
      fillStroke(g, '#ffd98a', '#b8862e');
      dkStar(g, 0.6, -0.5, 0.15, 1);
    },
    castle: function (g) {
      g.save(); g.translate(0, 0.78); g.scale(1.52, 1.52);
      var keep = LW; LW = LW / 1.52;
      decoCastle(g, 0, 0);
      LW = keep;
      g.restore();
    },
    sun: function (g) {
      g.beginPath();
      for (var i = 0; i < 8; i++) {
        var a = i * PI / 4;
        g.moveTo(cos(a) * 0.68, sin(a) * 0.68);
        g.lineTo(cos(a) * 0.86, sin(a) * 0.86);
      }
      tube(g, 0.15, '#ffb82e', '#c97a00');
      circ(g, 0, 0, 0.56);
      fillStroke(g, '#ffd93d', '#c97a00');
      skSmile(g, 0, -0.04, 0.15);
    },
    moon: function (g) {
      g.save();
      g.rotate(-0.35);
      g.beginPath();
      g.arc(0.08, 0, 0.84, PI * 0.28, PI * 1.72);
      g.arc(0.6, 0, 0.7, PI * 1.6, PI * 0.4, true);
      g.closePath();
      fillStroke(g, '#ffe58a', '#d9a82a');
      g.beginPath();
      g.arc(-0.36, -0.1, 0.11, PI * 0.1, PI * 0.9);
      strokeOnly(g, '#8a6420', LW * 0.9);
      g.beginPath();
      g.arc(-0.38, 0.25, 0.1, PI * 0.15, PI * 0.85);
      strokeOnly(g, '#8a6420', LW * 0.9);
      ell(g, -0.56, 0.1, 0.09, 0.06);
      g.fillStyle = 'rgba(255,140,150,0.5)';
      g.fill();
      g.restore();
      dkStar(g, 0.56, -0.5, 0.2, 1); dkStar(g, 0.62, 0.3, 0.13, 1);
    },
    balloon: function (g) {
      g.beginPath();
      g.moveTo(0, 0.42); g.bezierCurveTo(0.2, 0.6, -0.2, 0.74, 0.02, 0.94);
      strokeOnly(g, '#8a94b0', LW * 1.1);
      g.beginPath();
      g.moveTo(-0.1, 0.5); g.lineTo(0, 0.36); g.lineTo(0.1, 0.5);
      g.closePath();
      fillStroke(g, '#ff6b6b', '#b83a3a');
      ell(g, 0, -0.2, 0.56, 0.64);
      fillStroke(g, '#ff6b6b', '#b83a3a');
      ell(g, -0.22, -0.44, 0.1, 0.17, 0.5);
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fill();
    },
    medal: function (g) {
      g.beginPath();
      g.moveTo(-0.5, -0.9); g.lineTo(-0.14, -0.9); g.lineTo(0.12, -0.1); g.lineTo(-0.22, -0.1);
      g.closePath();
      fillStroke(g, '#5b9dff', '#2a5fb8');
      g.beginPath();
      g.moveTo(0.5, -0.9); g.lineTo(0.14, -0.9); g.lineTo(-0.12, -0.1); g.lineTo(0.22, -0.1);
      g.closePath();
      fillStroke(g, '#ff6b8f', '#b83a5c');
      circ(g, 0, 0.32, 0.56);
      fillStroke(g, '#ffd24d', '#b8860b');
      circ(g, 0, 0.32, 0.42);
      strokeOnly(g, '#e0a82a', LW * 0.8);
      iconStar(g, 0, 0.34, 0.36, 0);
    },
    snowflake: function (g) { g.save(); g.scale(1.12, 1.12); iconFreeze(g, 0); g.restore(); },
    flower: function (g) {
      var i, a;
      for (i = 0; i < 6; i++) { a = i * PI / 3 - PI / 2; circ(g, cos(a) * 0.5, sin(a) * 0.5, 0.34); fillStroke(g, '#ff9ec4', '#c2527f'); }
      for (i = 0; i < 6; i++) { a = i * PI / 3 - PI / 2; circ(g, cos(a) * 0.44, sin(a) * 0.44, 0.28); g.fillStyle = '#ff9ec4'; g.fill(); }
      circ(g, 0, 0, 0.34);
      fillStroke(g, '#ffe066', '#c9962a');
      skSmile(g, 0, -0.03, 0.1);
    },
    beachball: function (g) {
      var cols = ['#ff6b6b', '#ffffff', '#ffd93d', '#ffffff', '#4dc3ff', '#ffffff'];
      circ(g, 0, 0, 0.86);
      g.fillStyle = '#ffffff';
      g.fill();
      g.save();
      g.clip();
      for (var i = 0; i < 6; i++) {
        g.beginPath();
        g.moveTo(-0.22, -0.3);
        g.arc(-0.22, -0.3, 2, i * PI / 3 + 0.3, (i + 1) * PI / 3 + 0.3);
        g.closePath();
        g.fillStyle = cols[i];
        g.fill();
      }
      g.restore();
      circ(g, -0.22, -0.3, 0.13);
      fillStroke(g, '#ffffff', '#8a94b0', LW * 0.8);
      circ(g, 0, 0, 0.86);
      strokeOnly(g, '#6f7fa3');
    },
    leaf: function (g) {
      g.save();
      g.rotate(-0.6);
      g.beginPath();
      g.moveTo(-0.95, 0.06); g.lineTo(-0.62, 0.02);
      strokeOnly(g, '#b85a12', LW * 1.6);
      g.beginPath();
      g.moveTo(-0.66, 0.03);
      g.bezierCurveTo(-0.4, -0.8, 0.5, -0.66, 0.92, -0.12);
      g.bezierCurveTo(0.5, 0.5, -0.3, 0.62, -0.66, 0.03);
      g.closePath();
      fillStroke(g, '#ff9d3c', '#b85a12');
      g.beginPath();
      g.moveTo(-0.6, 0.02); g.quadraticCurveTo(0.1, -0.16, 0.8, -0.12);
      g.moveTo(-0.26, -0.06); g.lineTo(-0.08, -0.4);
      g.moveTo(0.12, -0.13); g.lineTo(0.34, -0.42);
      g.moveTo(-0.14, -0.08); g.lineTo(0.06, 0.26);
      g.moveTo(0.26, -0.13); g.lineTo(0.46, 0.14);
      strokeOnly(g, '#b85a12', LW * 0.8);
      g.restore();
    },
    party: function (g) {
      g.save(); g.translate(-0.08, 0.72); g.rotate(-0.12); g.scale(1.75, 1.75);
      hatParty(g, LW / 1.75);
      g.restore();
      var Cc = [-0.72, -0.3, 0.62, -0.5, 0.74, 0.2, -0.7, 0.36, 0.5, 0.62];
      for (var i = 0; i < 5; i++) { circ(g, Cc[i * 2], Cc[i * 2 + 1], 0.09); g.fillStyle = CONFETTI_COLORS[i]; g.fill(); }
      dkStar(g, 0.44, -0.86, 0.14, 1);
    }
  };

  function stickerDef(id) {
    if (id && typeof id === 'object') return id.art ? id : null;
    var L = (Game.CONFIG && Game.CONFIG.STICKERS) || [];
    for (var i = 0; i < L.length; i++) if (L[i] && L[i].id === id) return L[i];
    return null;
  }

  // 把贴纸的图案画进 g：中心 (0,0)，整张贴纸（含白边）落在边长 size 的方框里
  function paintStickerArt(g, def, size) {
    var art = def.art || {};
    if (typeof art.fish === 'string') {
      var types = (Game.CONFIG && Game.CONFIG.FISH_TYPES) || [];
      var ty = null;
      for (var i = 0; i < types.length; i++) if (types[i] && types[i].id === art.fish) ty = types[i];
      if (!ty) ty = { id: art.fish };
      if (art.variant && typeof Game.skin === 'function') ty = Game.skin(ty, art.variant) || ty;
      drawFish(g, ty, 0, 0, size * 0.25, 1, 1.3, { happy: true });
      return;
    }
    var fn = (typeof art.icon === 'string' && Object.prototype.hasOwnProperty.call(STICKER_ICONS, art.icon)) ? STICKER_ICONS[art.icon] : STICKER_ICONS.star;
    var savedLW = LW;
    g.save();
    try {
      var k = size * 0.4;
      g.scale(k, k);
      LW = clamp(k * 0.07, 1.5, 2 + k * 0.035) / k;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      fn(g);
    } catch (e) { /* ignore */ }
    LW = savedLW;
    g.restore();
  }

  var stickerCache = {};
  var stickerCacheN = 0;

  // 生成一张贴纸的两张离屏图：main（白边 + 图案 + 高光，或锁定时的灰色剪影 + 虚线圈）和 shadow（同形状的深色影子）
  function buildSticker(def, size, sc, locked) {
    var side = Math.ceil(size * 1.16 * sc) + 4;
    var a = makeCanvas(side, side), m = makeCanvas(side, side), sh = makeCanvas(side, side);
    if (!a || !m || !sh) return null;
    var c = side / 2;
    var i, ang;
    try {
      // 图案
      a.g.setTransform(sc, 0, 0, sc, c, c);
      paintStickerArt(a.g, def, size);
      var g = m.g;
      if (locked) {
        // 灰色剪影 + 虚线圈
        g.drawImage(a.canvas, 0, 0);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = '#cfc8ba';
        g.fillRect(0, 0, side, side);
        g.globalCompositeOperation = 'source-over';
        g.setTransform(sc, 0, 0, sc, c, c);
        g.beginPath();
        g.arc(0, 0, size * 0.5, 0, TAU);
        g.setLineDash([size * 0.07, size * 0.06]);
        g.lineCap = 'round';
        g.lineWidth = clamp(size * 0.025, 1.2, 4);
        g.strokeStyle = '#bdb4a2';
        g.stroke();
        g.setLineDash([]);
      } else {
        // 模切白边：把图案朝一圈方向各偏移一点叠起来，再整体染成白色（外面再多一圈浅灰做边线）
        var ow = size * 0.05 * sc;
        for (var pass = 0; pass < 2; pass++) {
          var rr = pass === 0 ? ow + Math.max(1, size * 0.008 * sc) : ow;
          var gg = pass === 0 ? sh.g : g;
          if (pass === 1) {
            g.globalCompositeOperation = 'source-over';
            g.drawImage(sh.canvas, 0, 0);
            g.globalCompositeOperation = 'source-in';
            g.fillStyle = '#d6cdbd';
            g.fillRect(0, 0, side, side);
            g.globalCompositeOperation = 'source-over';
            sh.g.clearRect(0, 0, side, side);
            gg = sh.g;
          }
          for (i = 0; i < 20; i++) {
            ang = i * TAU / 20;
            gg.drawImage(a.canvas, cos(ang) * rr, sin(ang) * rr);
          }
          gg.drawImage(a.canvas, 0, 0);
        }
        // sh 里现在是白边范围的形状：染白后盖到 main 上
        sh.g.globalCompositeOperation = 'source-in';
        sh.g.fillStyle = '#ffffff';
        sh.g.fillRect(0, 0, side, side);
        sh.g.globalCompositeOperation = 'source-over';
        g.drawImage(sh.canvas, 0, 0);
        g.drawImage(a.canvas, 0, 0);
        // 一点高光：左上一道斜的柔光，只落在贴纸上
        g.globalCompositeOperation = 'source-atop';
        g.setTransform(sc, 0, 0, sc, c, c);
        g.rotate(-0.6);
        g.fillStyle = 'rgba(255,255,255,0.2)';
        g.beginPath();
        g.ellipse(-size * 0.02, -size * 0.3, size * 0.42, size * 0.1, 0, 0, TAU);
        g.fill();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-over';
      }
      // 影子：同样的形状染成深色
      sh.g.setTransform(1, 0, 0, 1, 0, 0);
      sh.g.globalCompositeOperation = 'source-over';
      sh.g.clearRect(0, 0, side, side);
      if (!locked) {
        sh.g.drawImage(m.canvas, 0, 0);
        sh.g.globalCompositeOperation = 'source-in';
        sh.g.fillStyle = '#4a3618';
        sh.g.fillRect(0, 0, side, side);
        sh.g.globalCompositeOperation = 'source-over';
      }
      return { main: m.canvas, shadow: locked ? null : sh.canvas, side: side / sc };
    } catch (e) {
      return null;
    }
  }

  function drawSticker(ctx, id, x, y, size, t, opts) {
    if (!ctx) return;
    var def = stickerDef(id);
    if (!def) return;
    size = num(size, 0);
    if (!(size > 4)) return;
    if (size > 1200) size = 1200;
    x = num(x, 0); y = num(y, 0); t = num(t, 0);
    var locked = !!(opts && opts.locked);
    var wiggle = opts ? clamp(num(opts.wiggle, 0), 0, 1) : 0;
    var lift = opts ? clamp(num(opts.lift, 0), 0, 1) : 0;
    var glow = !!(opts && opts.glow);
    ctx.save();
    try {
      var a0 = ctx.globalAlpha;
      var sc = clamp(ctxScale(ctx), 0.5, 3);
      var bs = Math.max(8, Math.round(size / 2) * 2);              // 尺寸按 2px 分档，拖动放大时不会不停地重建
      var key = def.id + '|' + bs + '|' + Math.round(sc * 50) + (locked ? '|L' : '');
      var sp = stickerCache[key];
      if (sp === undefined) {
        if (stickerCacheN >= 160) { stickerCache = {}; stickerCacheN = 0; }
        sp = buildSticker(def, bs, sc, locked);
        stickerCache[key] = sp;
        stickerCacheN++;
      }
      if (glow && !locked) {
        // 新贴纸：背后一圈慢慢呼吸的暖光
        var gp = 0.5 + 0.5 * sin(t * 2.2);
        var gr = size * (0.62 + 0.06 * gp);
        var gg = ctx.createRadialGradient(x, y, size * 0.2, x, y, gr);
        gg.addColorStop(0, 'rgba(255,226,120,' + (0.6 + 0.2 * gp).toFixed(3) + ')');
        gg.addColorStop(1, 'rgba(255,226,120,0)');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(x, y, gr, 0, TAU);
        ctx.fill();
      }
      var k = (size / bs) * (1 + 0.14 * lift);
      var rot = wiggle > 0 ? sin(t * 13) * 0.16 * wiggle : 0;
      if (sp) {
        var d = sp.side * k;
        if (sp.shadow) {
          var off = size * (0.022 + 0.07 * lift);
          ctx.globalAlpha = a0 * (0.26 + 0.1 * lift);
          ctx.translate(x + off * 0.35, y + off);
          ctx.rotate(rot);
          ctx.drawImage(sp.shadow, -d / 2, -d / 2, d, d);
          ctx.rotate(-rot);
          ctx.translate(-x - off * 0.35, -y - off);
          ctx.globalAlpha = a0;
        }
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.drawImage(sp.main, -d / 2, -d / 2, d, d);
      } else {
        // 没有离屏画布：直接画图案（没有白边和影子）
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(k, k);
        if (locked) ctx.globalAlpha = a0 * 0.35;
        paintStickerArt(ctx, def, bs);
      }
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
    drawSparkle: drawSparkle,
    drawItemIcon: drawItemIcon,
    drawGear: drawGear,
    drawSnow: drawSnow,
    drawBubbleCracks: drawBubbleCracks,
    drawLock: drawLock,
    drawTargetBadge: drawTargetBadge,
    drawInk: drawInk,
    drawDark: drawDark,
    drawZap: drawZap,
    drawHeart: drawHeart,
    drawEventIcon: drawEventIcon,
    drawWhirl: drawWhirl,
    drawBait: drawBait,
    drawDeco: drawDeco,
    drawDecoIcon: drawDecoIcon,
    drawTankFrame: drawTankFrame,
    tankRect: tankRect,
    drawNight: drawNight,
    poke: poke,
    lastPeek: lastPeek,
    stickerPageRect: stickerPageRect,
    drawStickerPage: drawStickerPage,
    drawSticker: drawSticker
  };
})();
