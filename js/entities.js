/*
 * 泡泡海洋 · 玩法实体与规则 —— Game.Entities
 * 契约见 js/config.js 顶部注释。不处理输入与画布；所有 Game.Art / Game.Audio / Game.actions
 * 调用都经过存在性判断 + try/catch，任一模块缺失或出错时自身不抛异常（Art 缺失时用极简图形兜底）。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});
  var TAU = Math.PI * 2;

  var MAX_ACTIVE_BUBBLES = 4;   // 同时存在的（未包住鱼的）泡泡上限，超出则静默忽略
  var MAX_FLY_TIME = 0.45;      // 泡泡飞行时间上限（高屏上按 BUBBLE_SPEED*s 会太慢，鱼早游走了）
  var GROW_TIME = 0.25;         // 泡泡膨胀时长
  var HOLD_TIME = 0.4;          // 没包到鱼时停留多久再温柔破裂
  var MAX_PARTICLES = 260;
  var HINT_FIRST = 3;           // 进入 play 后首次引导的等待秒数
  var HINT_AGAIN = 8;           // 之后每次无操作多久再出现
  var SPARKLE_COLORS = ['#ffffff', '#fff3a0', '#aee9ff', '#ffc2e0'];
  var RAINBOW_COLORS = ['#ff6fa5', '#ffb347', '#fff36d', '#7be495', '#6ac8ff', '#c9a0ff'];

  /* ───────────── 小工具 ───────────── */

  function cfg() { return Game.CONFIG || {}; }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }

  var warned = {};
  function warnOnce(key, e) {
    if (warned[key]) return;
    warned[key] = true;
    try { if (window.console && console.warn) console.warn('[Entities] ' + key + ' 调用失败', e); } catch (_) { /* ignore */ }
  }

  /** 安全调用 Game.Art[name]；成功返回 true，缺失/抛错返回 false（调用方用兜底图形）。 */
  function art(name, a, b, c, d, e, f, g, h) {
    var A = Game.Art;
    if (!A || typeof A[name] !== 'function') return false;
    try { A[name](a, b, c, d, e, f, g, h); return true; }
    catch (err) { warnOnce('Art.' + name, err); return false; }
  }

  function playSound(name) {
    var A = Game.Audio;
    if (!A || typeof A.play !== 'function') return;
    try { A.play(name); } catch (err) { warnOnce('Audio.play', err); }
  }

  function notifyCatch(type, x, y) {
    var a = Game.actions;
    if (!a || typeof a.onCatch !== 'function') return;
    try { a.onCatch(type, x, y); } catch (err) { warnOnce('actions.onCatch', err); }
  }

  /* ───────────── 布局（全部按 view 实时计算） ───────────── */

  function bandTop(view, r) { return 110 * view.s + r; }
  function bandBottom(view, r) { return view.h - 170 * view.s - r; }

  function fishRadius(f, view) { return f.type.size * view.s * f.rk; }

  /** 鱼的"基准 y"（不含起伏）。swim/float 用区间内的比例 fy，resize 后自动落在新范围里。 */
  function fishBaseY(f, view, r) {
    if (f.type.motion === 'crawl') return view.h - 110 * view.s;
    var top = bandTop(view, r), bot = bandBottom(view, r);
    if (bot <= top) return (top + bot) / 2;
    return top + f.fy * (bot - top);
  }

  /** 同屏上限：按屏幕"设计面积"收缩，竖屏再降一点，下限 4。 */
  function fishLimits(view) {
    var C = cfg();
    var max = num(C.MAX_FISH, 9), min = num(C.MIN_FISH, 5);
    var s = view.s || 1;
    var k = Math.min(1, ((view.w / s) * (view.h / s)) / (1280 * 720));
    if (view.w < view.h) k *= 0.8;
    var m = clamp(Math.round(max * k), Math.min(4, max), max);
    return { max: m, min: Math.min(min, m) };
  }

  function starTarget(view) {
    // HUD 的星星计数在左上角
    return { x: 64 * view.s, y: 56 * view.s };
  }

  /* ───────────── 鱼 ───────────── */

  function pickType() {
    var types = cfg().FISH_TYPES;
    if (!types || !types.length) return null;
    var total = 0, i;
    for (i = 0; i < types.length; i++) total += Math.max(0, num(types[i].weight, 1));
    if (total <= 0) return types[0];
    var roll = Math.random() * total;
    for (i = 0; i < types.length; i++) {
      roll -= Math.max(0, num(types[i].weight, 1));
      if (roll <= 0) return types[i];
    }
    return types[types.length - 1];
  }

  function spawnFish(world, view, onScreen) {
    var type = pickType();
    if (!type) return null;
    var motion = type.motion;
    var f = {
      type: type,
      state: 'swim',
      rk: rand(0.9, 1.1),
      sk: rand(0.8, 1.2),
      dir: Math.random() < 0.5 ? 1 : -1,
      fy: Math.random(),
      phase: rand(0, TAU),
      age: 0,
      rise: 0,          // float 从底部进入时尚未升完的距离（px）
      trail: 0,
      x: 0, y: 0, r: 0,
      // caught 状态用
      ct: 0, bubbleR: 0, ox: 0, oy: 0, tilt: 0
    };
    if (motion === 'float') { f.amp = rand(14, 22); f.freq = rand(0.9, 1.3); }
    else if (motion === 'crawl') { f.amp = rand(2, 4); f.freq = rand(5, 7); }
    else { f.amp = rand(10, 20); f.freq = rand(1.2, 2.0); }

    // 尽量别和已有的鱼挤在同一高度
    if (motion !== 'crawl') {
      for (var tries = 0; tries < 4; tries++) {
        var crowded = false;
        for (var i = 0; i < world.fishes.length; i++) {
          var o = world.fishes[i];
          if (o.state === 'swim' && o.type.motion !== 'crawl' && Math.abs(o.fy - f.fy) < 0.12) { crowded = true; break; }
        }
        if (!crowded) break;
        f.fy = Math.random();
      }
    }

    var r = (f.r = fishRadius(f, view));
    if (onScreen) {
      f.x = rand(0.12, 0.88) * view.w;
    } else if (motion === 'float' && Math.random() < 0.5) {
      // 从底部慢慢浮上来
      f.x = rand(0.15, 0.85) * view.w;
      f.rise = Math.max(0, view.h + r * 1.5 - fishBaseY(f, view, r));
    } else {
      f.x = f.dir > 0 ? -r * 2 : view.w + r * 2;
    }
    f.y = fishBaseY(f, view, r) + f.rise;
    world.fishes.push(f);
    return f;
  }

  function updateFish(world, f, dt, view) {
    var s = view.s;
    f.age += dt;
    f.r = fishRadius(f, view);

    if (f.state === 'caught') {
      // 被泡泡包着，轻轻摇晃着向上飘
      f.ct += dt;
      var up = Math.max(190 * s, view.h / 3.2) * Math.min(1, 0.25 + f.ct * 1.2);
      f.y -= up * dt;
      f.x += Math.cos(f.ct * 4.2) * 26 * s * dt;
      f.tilt = Math.sin(f.ct * 4.2) * 0.16;
      var k = Math.min(1, dt * 10);
      f.bubbleR += (f.r * 1.4 - f.bubbleR) * k;
      f.ox -= f.ox * k;
      f.oy -= f.oy * k;
      return f.y > -f.bubbleR * 1.5 - f.r;
    }

    var speed = num(f.type.speed, 60) * s * f.sk;
    f.x += f.dir * speed * dt;
    if (f.rise > 0) f.rise = Math.max(0, f.rise - Math.max(speed * 1.6, 70 * s) * dt);

    var bob = Math.sin(f.age * f.freq + f.phase) * f.amp * s;
    if (f.type.motion === 'crawl') bob = -Math.abs(bob);   // 小碎步：只往上颠
    f.y = fishBaseY(f, view, f.r) + bob + f.rise;

    // 稀有鱼的闪光拖尾
    if (f.type.rare) {
      f.trail -= dt;
      if (f.trail <= 0) {
        f.trail = 0.05;
        addParticle(world, {
          kind: 'sparkle',
          x: f.x - f.dir * f.r * rand(0.8, 1.2), y: f.y + rand(-0.4, 0.4) * f.r,
          vx: -f.dir * rand(10, 40) * s, vy: rand(-20, 20) * s, g: 0,
          r: rand(5, 10) * s, color: pick(RAINBOW_COLORS),
          age: 0, life: rand(0.45, 0.8)
        });
      }
    }

    var m = f.r * 2.5;
    if (f.dir > 0 ? f.x > view.w + m : f.x < -m) return false;
    return true;
  }

  function countSwimming(world) {
    var n = 0;
    for (var i = 0; i < world.fishes.length; i++) if (world.fishes[i].state === 'swim') n++;
    return n;
  }

  /* ───────────── 粒子 ───────────── */

  function addParticle(world, p) {
    if (world.particles.length >= MAX_PARTICLES) world.particles.shift();
    world.particles.push(p);
  }

  function burstSparkles(world, x, y, n, view, power) {
    var s = view.s;
    for (var i = 0; i < n; i++) {
      var a = rand(0, TAU), v = rand(0.4, 1) * power * s;
      addParticle(world, {
        kind: 'sparkle', x: x, y: y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 60 * s,
        r: rand(6, 12) * s, color: pick(SPARKLE_COLORS),
        age: 0, life: rand(0.4, 0.75)
      });
    }
  }

  function burstStars(world, x, y, n, view) {
    var s = view.s;
    n = clamp(Math.round(num(n, 1)), 1, 12);
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (n > 1 ? (i / (n - 1) - 0.5) * 2.2 : 0) + rand(-0.2, 0.2);
      var d = rand(70, 120) * s;
      addParticle(world, {
        kind: 'star',
        x: x, y: y, x0: x, y0: y,
        cx: x + Math.cos(a) * d * 1.6, cy: y + Math.sin(a) * d * 1.6,   // 先向上散开，再飞向左上角计数处
        r: rand(15, 20) * s, rot: rand(0, TAU), spin: rand(-5, 5),
        age: -i * 0.07, life: rand(0.85, 1.05)
      });
    }
  }

  function updateParticles(world, dt, view) {
    var ps = world.particles, target = starTarget(view), w = 0;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.kind === 'star') {
        if (p.age > 0) {
          var u = p.age / p.life;
          var e = u * u * (3 - 2 * u), q = 1 - e;
          p.x = q * q * p.x0 + 2 * q * e * p.cx + e * e * target.x;
          p.y = q * q * p.y0 + 2 * q * e * p.cy + e * e * target.y;
          p.rot += p.spin * dt;
        }
      } else {
        p.vy += p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      ps[w++] = p;
    }
    ps.length = w;
  }

  /* ───────────── 泡泡 ───────────── */

  function flyRadius(view) { return 15 * view.s; }
  function fullRadius(view) { return num(cfg().BUBBLE_RADIUS, 70) * view.s; }

  /** 与泡泡圆相交的、最近的一只自由的鱼。 */
  function findHit(world, b) {
    var hs = num(cfg().HIT_SCALE, 1.35), best = null, bestD = Infinity;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (f.state !== 'swim') continue;
      var dx = f.x - b.x, dy = f.y - b.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d <= b.r + f.r * hs && d < bestD) { best = f; bestD = d; }
    }
    return best;
  }

  function capture(world, b, f, view) {
    f.state = 'caught';
    f.ct = 0;
    f.rise = 0;
    f.bubbleR = b.r;
    f.ox = b.x - f.x;     // 泡泡从原位置平滑套到鱼身上
    f.oy = b.y - f.y;
    if (world.hintFish === f) world.hintFish = null;
    burstStars(world, f.x, f.y, f.type.stars, view);
    burstSparkles(world, f.x, f.y, 10, view, 260);
    notifyCatch(f.type, f.x, f.y);
  }

  function popBubble(world, b, view) {
    burstSparkles(world, b.x, b.y, 6, view, 170);
    playSound('pop');
  }

  /** 返回 false 表示该泡泡应移除。 */
  function updateBubble(world, b, dt, view) {
    var f;
    if (b.state === 'fly') {
      b.r = flyRadius(view);
      var dx = b.tx - b.x, dy = b.ty - b.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var step = Math.max(num(cfg().BUBBLE_SPEED, 900) * view.s, b.minSpeed || 0) * dt;
      if (dist <= step || dist < 0.5) {
        b.x = b.tx; b.y = b.ty;
        b.state = 'grow'; b.time = 0;
      } else {
        // 分小段前进，速度再快也不会穿过鱼
        var n = Math.max(1, Math.ceil(step / Math.max(4, b.r)));
        var sx = dx / dist * step / n, sy = dy / dist * step / n;
        for (var i = 0; i < n; i++) {
          b.x += sx; b.y += sy;
          if (findHit(world, b)) { b.state = 'grow'; b.time = 0; break; }
        }
      }
      if (b.state === 'fly') return true;
    }

    if (b.state === 'grow') {
      b.time += dt;
      var u = clamp(b.time / GROW_TIME, 0, 1);
      var e = 1 - (1 - u) * (1 - u);
      b.r = flyRadius(view) + (fullRadius(view) - flyRadius(view)) * e;
      f = findHit(world, b);
      if (f) { capture(world, b, f, view); return false; }
      if (u >= 1) { b.state = 'hold'; b.time = 0; }
      return true;
    }

    // hold：停留片刻（期间游进来的鱼也算包住），然后温柔破裂
    b.time += dt;
    b.r = fullRadius(view) * (1 + Math.sin(b.time * 14) * 0.03);
    f = findHit(world, b);
    if (f) { capture(world, b, f, view); return false; }
    if (b.time >= HOLD_TIME) { popBubble(world, b, view); return false; }
    return true;
  }

  /* ───────────── 新手引导 ───────────── */

  function hintUsable(f, view) {
    return !!f && f.state === 'swim' && f.rise <= 0 &&
      f.x > f.r && f.x < view.w - f.r && f.y > 0 && f.y < view.h;
  }

  function updateHint(world, dt, view) {
    var st = Game.state;
    var scene = st ? st.scene : 'play';
    if (scene !== world.scene) {
      world.scene = scene;
      if (scene === 'play') { world.idle = 0; world.hintDelay = HINT_FIRST; }
    }
    var active = scene === 'play' && !(st && (st.restReminder || st.celebration));
    if (!active) {
      world.hintAlpha = Math.max(0, world.hintAlpha - dt * 4);
      if (scene !== 'play') world.idle = 0;
      return;
    }
    world.idle += dt;
    if (world.idle < world.hintDelay) {
      world.hintAlpha = Math.max(0, world.hintAlpha - dt * 4);
      if (world.hintAlpha <= 0) world.hintFish = null;
      return;
    }
    if (!hintUsable(world.hintFish, view)) {
      // 选一只离屏幕中心最近、完全在屏幕内的鱼
      var best = null, bestD = Infinity;
      for (var i = 0; i < world.fishes.length; i++) {
        var f = world.fishes[i];
        if (!hintUsable(f, view)) continue;
        var dx = f.x - view.w / 2, dy = f.y - view.h / 2, d = dx * dx + dy * dy;
        if (d < bestD) { best = f; bestD = d; }
      }
      if (best !== world.hintFish) world.hintAlpha = 0;
      world.hintFish = best;
    }
    if (world.hintFish) world.hintAlpha = Math.min(1, world.hintAlpha + dt * 2.5);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawHint(ctx, world, view, t) {
    var f = world.hintFish;
    if (!f || world.hintAlpha <= 0.01 || f.state !== 'swim') return;
    var s = view.s, a = world.hintAlpha;
    var pulse = 0.5 + 0.5 * Math.sin(t * 5);
    ctx.save();
    try {
      // 脉动光圈
      var rr = f.r * (1.45 + 0.2 * pulse);
      ctx.globalAlpha = a * (0.55 + 0.35 * pulse);
      ctx.lineWidth = Math.max(3, 7 * s);
      ctx.strokeStyle = '#fff6a8';
      ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, TAU); ctx.stroke();
      ctx.globalAlpha = a * 0.35 * (1 - pulse);
      ctx.lineWidth = Math.max(2, 4 * s);
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(f.x, f.y, rr + 16 * s * pulse, 0, TAU); ctx.stroke();

      // 小手：一下一下地点向小鱼
      var u = Math.max(26, 40 * s);
      var off = (1 - pulse) * u * 0.35;
      ctx.globalAlpha = a;
      ctx.translate(f.x + u * 0.45 + off, f.y + u * 0.55 + off);
      ctx.rotate(-0.6);
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, u * 0.09);
      ctx.strokeStyle = '#e8852f';
      ctx.fillStyle = '#fff4dc';
      roundRectPath(ctx, -u * 0.5, u * 0.35, u, u * 0.85, u * 0.3);     // 手掌
      ctx.fill(); ctx.stroke();
      roundRectPath(ctx, -u * 0.2, -u * 0.1, u * 0.4, u * 0.9, u * 0.2); // 食指
      ctx.fill(); ctx.stroke();
      ctx.fillRect(-u * 0.2 + ctx.lineWidth / 2, u * 0.4, u * 0.4 - ctx.lineWidth, u * 0.3); // 盖住指根描边
    } catch (err) { warnOnce('drawHint', err); }
    ctx.restore();
  }

  /* ───────────── Art 缺失时的极简兜底图形 ───────────── */

  function fbCircle(ctx, x, y, r, fill, stroke, alpha) {
    ctx.save();
    try {
      ctx.globalAlpha = alpha;
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.5, r), 0, TAU);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1.5, r * 0.06); ctx.stroke(); }
    } catch (_) { /* ignore */ }
    ctx.restore();
  }

  function paintFish(ctx, f, x, y, t, opts) {
    if (art('drawFish', ctx, f.type, x, y, f.r, f.dir, t, opts)) return;
    fbCircle(ctx, x, y, f.r, f.type.color || '#ff9a3c', null, 1);
    fbCircle(ctx, x + f.dir * f.r * 0.4, y - f.r * 0.2, f.r * 0.2, '#ffffff', null, 1);
    fbCircle(ctx, x + f.dir * f.r * 0.45, y - f.r * 0.2, f.r * 0.1, '#222222', null, 1);
  }

  function paintBubble(ctx, x, y, r, t) {
    if (art('drawBubble', ctx, x, y, r, t)) return;
    fbCircle(ctx, x, y, r, 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0.85)', 1);
  }

  function paintParticle(ctx, p) {
    var u = clamp(p.age / p.life, 0, 1);
    if (p.kind === 'star') {
      if (p.age <= 0) return;
      var a = u > 0.85 ? (1 - u) / 0.15 : 1;
      var r = p.r * (1 - 0.35 * u);
      if (!art('drawStar', ctx, p.x, p.y, r, p.rot, a)) fbCircle(ctx, p.x, p.y, r * 0.7, '#ffd84d', '#f2a400', a);
    } else {
      var alpha = 1 - u, rr = p.r * (1 - 0.5 * u);
      if (!art('drawSparkle', ctx, p.x, p.y, rr, p.color, alpha)) fbCircle(ctx, p.x, p.y, rr * 0.45, p.color, null, alpha);
    }
  }

  /* ───────────── 对外接口 ───────────── */

  function placeLauncher(world, view) {
    world.launcher.x = view.w / 2;
    world.launcher.y = view.h - 60 * view.s;
  }

  /** 窗口尺寸变化：按比例搬移实体并钳制到新范围内（鱼的 y 由比例 fy 每帧重算）。 */
  function handleResize(world, view) {
    if (world.vw === view.w && world.vh === view.h) return;
    if (world.vw > 0 && world.vh > 0) {
      var kx = view.w / world.vw, ky = view.h / world.vh, i, m;
      for (i = 0; i < world.fishes.length; i++) {
        var f = world.fishes[i];
        f.x *= kx;
        if (f.state === 'caught') f.y = Math.min(f.y * ky, view.h);
        else f.rise *= ky;
        m = f.type.size * view.s * 3;
        f.x = clamp(f.x, -m, view.w + m);
      }
      for (i = 0; i < world.bubbles.length; i++) {
        var b = world.bubbles[i];
        b.x = clamp(b.x * kx, 0, view.w); b.y = clamp(b.y * ky, 0, view.h);
        b.tx = clamp(b.tx * kx, 0, view.w); b.ty = clamp(b.ty * ky, 0, view.h);
      }
      for (i = 0; i < world.particles.length; i++) {
        var p = world.particles[i];
        p.x *= kx; p.y *= ky;
        if (p.kind === 'star') { p.x0 *= kx; p.y0 *= ky; p.cx *= kx; p.cy *= ky; }
      }
    }
    world.vw = view.w;
    world.vh = view.h;
  }

  function validView(view) {
    return !!view && view.w > 0 && view.h > 0 && view.s > 0;
  }

  var Entities = {
    create: function () {
      return {
        fishes: [],
        bubbles: [],
        particles: [],
        launcher: { x: 0, y: 0, angle: -Math.PI / 2, recoil: 0 },
        // 以下为内部状态
        spawnTimer: 0,
        seeded: false,
        vw: 0, vh: 0,
        scene: null,
        idle: 0,
        hintDelay: HINT_FIRST,
        hintFish: null,
        hintAlpha: 0
      };
    },

    update: function (world, dt, t, view) {
      if (!world || !validView(view)) return;
      dt = clamp(num(dt, 0), 0, 0.1);
      var i, w;

      handleResize(world, view);
      placeLauncher(world, view);
      world.launcher.recoil = Math.max(0, world.launcher.recoil - dt * 4);

      // 鱼
      var fs = world.fishes;
      for (i = 0, w = 0; i < fs.length; i++) {
        if (updateFish(world, fs[i], dt, view)) fs[w++] = fs[i];
        else if (world.hintFish === fs[i]) world.hintFish = null;
      }
      fs.length = w;

      // 泡泡
      var bs = world.bubbles;
      for (i = 0, w = 0; i < bs.length; i++) {
        if (updateBubble(world, bs[i], dt, view)) bs[w++] = bs[i];
      }
      bs.length = w;

      // 生成（放在碰撞之后：刚被包走的鱼当帧就补上）
      var lim = fishLimits(view), n = countSwimming(world);
      if (!world.seeded) {
        // 开场直接在屏幕里放几只，避免一开始空荡荡
        world.seeded = true;
        while (n < lim.min) { if (!spawnFish(world, view, true)) break; n++; }
      }
      while (n < lim.min) { if (!spawnFish(world, view, false)) break; n++; }
      world.spawnTimer += dt;
      if (world.spawnTimer >= num(cfg().SPAWN_INTERVAL, 1.2)) {
        world.spawnTimer = 0;
        if (n < lim.max) spawnFish(world, view, false);
      }

      updateParticles(world, dt, view);
      updateHint(world, dt, view);
    },

    /** 朝 (tx,ty) 发射一个泡泡。泡泡过多时静默忽略并返回 false，否则返回 true。 */
    shoot: function (world, tx, ty, view) {
      if (!world || !validView(view)) return false;
      if (typeof tx !== 'number' || typeof ty !== 'number' || !isFinite(tx) || !isFinite(ty)) return false;

      // 任何一次点击都让引导消失，之后 8 秒无操作再出现
      world.idle = 0;
      world.hintDelay = HINT_AGAIN;

      if (world.bubbles.length >= MAX_ACTIVE_BUBBLES) return false;

      placeLauncher(world, view);
      var L = world.launcher, s = view.s;
      tx = clamp(tx, 0, view.w);
      ty = clamp(ty, 0, view.h);
      var angle = Math.atan2(ty - L.y, tx - L.x);
      // 贝壳只朝上半圈转；点在它下方时泡泡仍然飞到手指处
      if (angle > -0.15) angle = (tx >= L.x) ? -0.15 : -Math.PI + 0.15;
      else if (angle < -Math.PI + 0.15) angle = -Math.PI + 0.15;
      L.angle = angle;
      L.recoil = 1;

      var mouth = 46 * s;
      var bx = L.x + Math.cos(angle) * mouth, by = L.y + Math.sin(angle) * mouth;
      var far = Math.sqrt((tx - bx) * (tx - bx) + (ty - by) * (ty - by));
      world.bubbles.push({
        state: 'fly',
        x: bx,
        y: by,
        tx: tx, ty: ty,
        minSpeed: far / MAX_FLY_TIME,   // 远处的目标加速飞，保证鱼还没游走泡泡就到了
        r: flyRadius(view),
        time: 0
      });
      return true;
    },

    draw: function (ctx, world, view, t) {
      if (!ctx || !world || !validView(view)) return;
      var i, f, b, L = world.launcher;

      // 自由游动的鱼
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state === 'swim') paintFish(ctx, f, f.x, f.y, t, null);
      }

      // 发射器（标题页不画，避免被开始按钮压住）
      if (Game.state && Game.state.scene === 'title') {
        // 不画
      } else if (!art('drawLauncher', ctx, L.x, L.y, L.angle, t, L.recoil)) {
        fbCircle(ctx, L.x, L.y, 44 * view.s * (1 - 0.12 * L.recoil), '#ffb6c9', '#ffffff', 1);
        fbCircle(ctx, L.x + Math.cos(L.angle) * 34 * view.s, L.y + Math.sin(L.angle) * 34 * view.s, 14 * view.s, '#ffffff', null, 0.9);
      }

      // 泡泡
      for (i = 0; i < world.bubbles.length; i++) {
        b = world.bubbles[i];
        paintBubble(ctx, b.x, b.y, b.r, t);
      }

      // 被包住的鱼：开心表情 + 轻轻摇晃 + 外面的泡泡
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state !== 'caught') continue;
        ctx.save();
        try {
          ctx.translate(f.x, f.y);
          ctx.rotate(f.tilt);
          paintFish(ctx, f, 0, 0, t, { happy: true });
        } catch (err) { warnOnce('drawCaught', err); }
        ctx.restore();
        paintBubble(ctx, f.x + f.ox, f.y + f.oy, f.bubbleR, t);
      }

      // 粒子
      for (i = 0; i < world.particles.length; i++) paintParticle(ctx, world.particles[i]);

      drawHint(ctx, world, view, t);
    }
  };

  Game.Entities = Entities;
})();
