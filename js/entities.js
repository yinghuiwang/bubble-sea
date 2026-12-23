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
  var FLEE_TIME = 2;            // 刺破泡泡后多久之内包不住它（秒）
  var STRUGGLE_TAP = 1.25;      // 点击挣扎泡泡的判定圈 = 泡泡半径 × 这个倍数（宽松）
  var SECURE_REFILL = 0.4;      // 每加固一下，限时回满的比例
  var BIG_WARN_TIME = 1;        // 大家伙掉层前多久开始预警（秒）
  var NET_SWEEP = 0.8;          // 彩虹网扫过全屏的时长（秒）
  var NET_GAP = 0.045;          // 彩虹网逐个捕获的间隔（秒）
  var ITEM_FLY_TIME = 0.5;      // 道具图标飞到作用对象上的时长（秒）
  var LAG_TIME = 0.35;          // 点在生物身后这么多秒的路程以内，也算点在它身上（小手指总是慢半拍）
  var MAX_FLY_TIME = 0.45;      // 泡泡飞行时间上限（高屏上按 BUBBLE_SPEED*s 会太慢，鱼早游走了）
  var GROW_TIME = 0.25;         // 泡泡膨胀时长
  var HOLD_TIME = 0.4;          // 没包到鱼时停留多久再温柔破裂
  var WRAP_TIME = 0.3;          // 包住瞬间泡泡回弹（0.9 → 1.05 → 1）的时长
  var SQUASH_TIME = 0.12;       // 空泡泡破之前先扁一下的时长
  var MAX_PARTICLES = 400;      // 粒子总数硬上限（满了就原地复用旧的闪光粒子）
  var HOP_TIME = 0.5;           // 小鱼"开心跳一下"的时长
  var BIG_HOLD = 0.9;           // 大鱼被完全包住后，先停留并轻轻转一下的时长
  var BIG_HINT_IDLE = 4;        // 大鱼在场却这么久没被点到 → 引导优先指向它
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

  function playSound(name, opts) {
    var A = Game.Audio;
    if (!A || typeof A.play !== 'function') return;
    try { if (opts) A.play(name, opts); else A.play(name); } catch (err) { warnOnce('Audio.play', err); }
  }

  /** 通知 main 捕获了一只；返回本次得星数（旧 main 不返回数字时为 0）。info = { variant, shiny }（v14）。 */
  function notifyCatch(f) {
    var a = Game.actions;
    if (!a || typeof a.onCatch !== 'function') return 0;
    try { return num(a.onCatch(f.type, f.x, f.y, { variant: f.variant | 0, shiny: !!f.shiny, visitor: !!f.visitor }), 0); } catch (err) { warnOnce('actions.onCatch', err); }
    return 0;
  }

  /** 把 gain 颗星拆给这一批飞向计数器的星星粒子（每颗落袋时回调 onStarLand）；没有粒子就直接算落袋。 */
  function giveStars(list, gain) {
    gain = Math.floor(num(gain, 0));
    if (!(gain > 0)) return;
    var n = list ? list.length : 0;
    if (!n) { act('onStarLand', gain); return; }
    var base = Math.floor(gain / n), rem = gain - base * n;
    // 余数给最后出发的几颗：先到的少、后到的多，数字一路往上跳
    for (var i = 0; i < n; i++) list[i].amount = base + (i >= n - rem ? 1 : 0);
  }

  /** v14：生成时抽配色 / 闪亮；f.skin 是画它用的"皮肤"（Game.skin 缓存的浅拷贝，不每帧新建）。 */
  function dress(f) {
    f.variant = 0;
    f.shiny = false;
    f.skin = f.type;
    var V = cfg().VARIANTS;
    if (!V || typeof V !== 'object') return;
    var vs = f.type.variants;
    if (Array.isArray(vs) && vs.length && num(V.chance, 0) > 0 && Math.random() < V.chance) f.variant = 1 + Math.min(vs.length - 1, (Math.random() * vs.length) | 0);
    if (!f.big && !f.type.legend && num(V.shinyChance, 0) > 0 && num(level().n, 1) >= num(V.shinyFromLevel, 1) && Math.random() < V.shinyChance) f.shiny = true;
    setSkin(f);
  }

  function setSkin(f) {
    f.skin = f.type;
    if (!(f.variant > 0)) return;
    try { if (typeof Game.skin === 'function') f.skin = Game.skin(f.type, f.variant) || f.type; } catch (err) { warnOnce('skin', err); }
  }

  /* ───────────── 难度与道具（v7）：每次用到都现取，切换后立即生效 ───────────── */

  var DEFAULT_DIFF = { id: 'normal', speed: 1, hit: 1, bubble: 1, bigBubbles: 0 };

  function diff() {
    try {
      if (typeof Game.difficulty === 'function') return Game.difficulty() || DEFAULT_DIFF;
    } catch (err) { warnOnce('difficulty', err); }
    return DEFAULT_DIFF;
  }

  /** 持续型道具 id 正在生效时返回它的定义（取不到定义时返回空对象），否则返回 null。 */
  function fx(id) {
    var st = Game.state;
    if (!st || !st.effects || !st.effects[id]) return null;
    try {
      if (typeof Game.itemById === 'function') return Game.itemById(id) || {};
    } catch (err) { warnOnce('itemById', err); }
    return {};
  }

  /* ───────────── 关卡（v9） ───────────── */

  var DEFAULT_LEVEL = { n: 1, goal: Infinity, speed: 1, pop: 0, rare: 1, fish: [], items: [] };

  function level() {
    try {
      if (typeof Game.level === 'function') return Game.level() || DEFAULT_LEVEL;
    } catch (err) { warnOnce('level', err); }
    return DEFAULT_LEVEL;
  }

  function unlocked(type) {
    try {
      if (typeof Game.isUnlocked === 'function') return !!Game.isUnlocked(type);
    } catch (err) { warnOnce('isUnlocked', err); }
    return true;
  }

  /** "刺破泡泡"的凶猛度 = 关卡 pop × 难度 pop；泡泡护盾生效时为 0。0 表示完全不会刺破（旧行为）。 */
  function ferocity() {
    if (fx('shield')) return 0;
    return Math.max(0, num(level().pop, 0)) * Math.max(0, num(diff().pop, 0));
  }

  /** 挣扎 / 掉层的计时只在真正在玩的时候走（图鉴、休息提醒时不走）。 */
  function playing() {
    var st = Game.state;
    return !st || (st.scene === 'play' && !st.restReminder);
  }

  /** 能被泡泡包住的：自由游动、且不是刚刚刺破泡泡正在溜走的。 */
  function catchable(f) { return f.state === 'swim' && !(f.flee > 0); }

  function notifyAction(name, type, x, y) {
    var a = Game.actions;
    if (!a || typeof a[name] !== 'function') return;
    try { a[name](type, x, y); } catch (err) { warnOnce('actions.' + name, err); }
  }

  /* ───────────── 贝壳与泡泡等级（v10） ───────────── */

  var DEFAULT_SHELL = { id: 'pink', style: 'plain', speed: 1, maxBubbles: MAX_ACTIVE_BUBBLES, shots: 1, starBonus: 0 };
  var DEFAULT_BUBBLE = { size: 1, tough: 1 };

  function shell() {
    try {
      if (typeof Game.shell === 'function') return Game.shell() || DEFAULT_SHELL;
    } catch (err) { warnOnce('shell', err); }
    return DEFAULT_SHELL;
  }

  function bubbleLv() {
    try {
      if (typeof Game.bubbleLevel === 'function') return Game.bubbleLevel() || DEFAULT_BUBBLE;
    } catch (err) { warnOnce('bubbleLevel', err); }
    return DEFAULT_BUBBLE;
  }

  function gearOf(key) {
    var g = Game.state && Game.state.gear;
    return clamp(Math.floor(num(g && g[key], 1)), 1, 5);
  }

  function shellSpeed() { return clamp(num(shell().speed, 1), 0.2, 5); }
  function maxBubbles() { return Math.max(1, Math.round(num(shell().maxBubbles, MAX_ACTIVE_BUBBLES))); }
  function toughness() { return clamp(num(bubbleLv().tough, 1), 0.1, 10); }

  /** 每次点击吐几个泡泡：贝壳自带的 shots 与"三连发"取较大值。 */
  function shotCount() {
    var n = Math.round(num(shell().shots, 1)), tri = fx('triple');
    if (tri) n = Math.max(n, Math.round(num(tri.shots, 3)));
    return clamp(n, 1, 8);
  }

  /* ───────────── 各有脾气的反应（v11） ───────────── */

  /** 正在生效的捣乱（state.debuffs，由 main 维护倒计时）；没有则 null。 */
  function debuff(id) {
    var st = Game.state, d = st && st.debuffs;
    return d && d[id] && d[id].left > 0 ? d[id] : null;
  }

  /** v15：安静海洋（家长区）—— Game.prefs().quiet；main 没提供时为 false。 */
  function quiet() {
    try {
      var p = typeof Game.prefs === 'function' ? Game.prefs() : null;
      return !!(p && p.quiet);
    } catch (err) { return false; }
  }

  function night() {
    var st = Game.state;
    return !!st && st.scene === 'goodnight';
  }

  /** 捣乱类反应的强度：难度的 react 倍率；简单难度（0）、泡泡护盾生效或安静海洋时为 0 → 只播动画。 */
  function reactPower() {
    if (fx('shield') || quiet()) return 0;
    var m = diff().react;
    return typeof m === 'number' && isFinite(m) ? Math.max(0, m) : 1;
  }

  var CHEER_DUR = { wiggle: 0.7, flip: 0.8, spin: 0.9, hop: 0.6, tuck: 1, puff: 0.9, spout: 0.8, flap: 0.8, twirl: 0.9 };
  var DEFAULT_CHEER = { on: 'catch', kind: 'cheer', anim: 'wiggle' };
  var INK_COLOR = '#2b1b3d', STING_COLOR = '#c58bff';

  var VISITOR_NO_REACT = { ink: 1, sting: 1, dark: 1, shock: 1, burst: 1, scare: 1, hide: 1 };

  function notifyReact(type, r, x, y) {
    var a = Game.actions;
    if (!a || typeof a.onReact !== 'function') return;
    try { a.onReact(type, r, x, y); } catch (err) { warnOnce('actions.onReact', err); }
  }

  /** 在某个时机触发这只生物 react 里 on 匹配的所有反应；react 里完全没有 cheer 的，捕获时默认扭一扭。 */
  function triggerReact(world, f, on, view) {
    var list = f.type && f.type.react, hasCheer = false;
    if (Array.isArray(list)) {
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!r) continue;
        if (r.kind === 'cheer') hasCheer = true;
        if (f.visitor && VISITOR_NO_REACT[r.kind]) continue;   // v17：今天的客人不捣乱
        if (r.on === on) doReact(world, f, r, view);
      }
    }
    if (on === 'catch' && !hasCheer) doReact(world, f, DEFAULT_CHEER, view);
  }

  function doReact(world, f, r, view) {
    var s = view.s, L = world.launcher, x = f.x, y = f.y, i, a, v, o;
    var power = reactPower();          // 要在通知 main 之前取（两边看到的是同一个护盾状态）
    notifyReact(f.type, r, x, y);      // main：写 debuffs / 加星 / 播音效

    switch (r.kind) {
      case 'ink':
        if (quiet()) break;            // 安静海洋：不出墨汁
        // 一团墨从它身上喷出来；之后由整屏墨层（state.debuffs.ink）接管
        for (i = 0; i < 12; i++) {
          a = rand(0, TAU); v = rand(120, 420) * s;
          addParticle(world, { kind: 'blob', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 60 * s, r: rand(18, 40) * s, color: INK_COLOR, age: 0, life: rand(0.35, 0.6) });
        }
        break;
      case 'shock':
        world.zaps.push({ f: f, t: 0, dur: power > 0 ? 0.4 : 0.2, small: !(power > 0) });
        L.recoil = Math.max(L.recoil, power > 0 ? 1 : 0.6);     // 贝壳抖一下
        if (power > 0) { world.glow = Math.max(world.glow, 1); world.glowColor = '#fff36d'; }
        break;
      case 'sting':
        addParticle(world, { kind: 'ring', x: x, y: y, r0: f.r * 0.6, r1: f.r * 2.2, lw: Math.max(2, 5 * s), color: STING_COLOR, age: 0, life: 0.5 });
        addParticle(world, { kind: 'ring', x: L.x, y: L.y, r0: 30 * s, r1: 90 * s, lw: Math.max(2, 5 * s), color: STING_COLOR, age: -0.15, life: 0.5 });
        break;
      case 'dark':
        if (!(power > 0) && !quiet()) world.dimT = 0.45;    // 不生效：灯只是闪一下（安静海洋：连闪都不闪）
        break;
      case 'burst':
        var rad = Math.max(0, num(r.radius, 200)) * s;
        // 刺一竖 / 钳子咔嚓：一圈向外的小尖刺
        addParticle(world, { kind: 'ring', x: x, y: y, r0: f.r * 0.8, r1: power > 0 ? Math.max(f.r * 1.5, rad) : f.r * 1.8, lw: Math.max(2, 4 * s), color: '#ffffff', age: 0, life: 0.4 });
        for (i = 0; i < 8; i++) {
          a = TAU * i / 8; v = 260 * s;
          addParticle(world, { kind: 'sparkle', x: x + Math.cos(a) * f.r, y: y + Math.sin(a) * f.r, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0, r: 9 * s, color: '#ffffff', age: 0, life: 0.3 });
        }
        if (power > 0) {
          // 范围内正在飞的泡泡全部破掉（world.bubbles 里只有还没包住谁的；包住别人的、大家伙身上的不在这里）
          for (i = 0; i < world.bubbles.length; i++) {
            o = world.bubbles[i];
            if (o.dead || (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) > rad * rad) continue;
            o.dead = true;
            popBubble(world, o, view);
          }
        }
        break;
      case 'scare':
        for (i = 0; i < world.fishes.length; i++) {
          o = world.fishes[i];
          if (o === f || o.big || o.visitor || o.state !== 'swim' || !onScreenX(o, view)) continue;   // 客人不受惊
          if (power > 0) o.scare = Math.max(num(o.scare, 0), num(r.time, 2) * power);
          else o.shiver = 0.5;       // 简单难度 / 护盾：只是集体抖一下
        }
        break;
      case 'hide':
        f.hideT = power > 0 ? num(r.time, 3) * power : 0.4;
        f.hideAll = f.hideT;
        break;
      case 'bonus':
        burstStars(world, x, y, num(r.stars, 1), view);          // 额外一圈星星雨，飞向星星计数器
        addParticle(world, { kind: 'ring', x: x, y: y, r0: f.r, r1: f.r * 2.6, lw: Math.max(3, 7 * s), color: '#ffe680', age: 0, life: 0.6 });
        break;
      case 'cheer':
        var anim = CHEER_DUR[r.anim] ? r.anim : 'wiggle';
        f.cheer = { anim: anim, t: 0, dur: CHEER_DUR[anim] };
        if (anim === 'spout') {
          for (i = 0; i < 12; i++) {
            addParticle(world, { kind: 'sparkle', x: x + rand(-0.1, 0.1) * f.r, y: y - f.r * 0.8, vx: rand(-45, 45) * s, vy: -rand(260, 420) * s, g: 620 * s, r: rand(8, 13) * s, color: i % 3 ? '#9fe3ff' : '#ffffff', age: 0, life: rand(0.6, 0.9) });
          }
        }
        break;
      default: break;
    }
  }

  function stepCheer(f, dt) {
    var c = f.cheer;
    c.t += dt;
    if (c.anim === 'puff' && f.state === 'struggle') c.t = Math.min(c.t, c.dur * 0.5);   // 挣扎期间一直鼓着
    if (c.t >= c.dur) f.cheer = null;
  }

  /** 表演动画当前的姿势，写进 CH（位移 / 旋转 / 缩放 / puff / tuck）。没有在表演时返回 false。 */
  var CH = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, puff: 0, tuck: 0 };
  function cheerPose(f) {
    CH.dx = 0; CH.dy = 0; CH.rot = 0; CH.sx = 1; CH.sy = 1; CH.puff = 0; CH.tuck = 0;
    var c = f.cheer;
    if (!c) return false;
    var u = clamp(c.t / c.dur, 0, 1), e = u * u * (3 - 2 * u), face = f.face || f.dir || 1;
    var bell = u < 0.25 ? u / 0.25 : (u > 0.7 ? (1 - u) / 0.3 : 1);       // 推上去 → 停一会儿 → 回来
    switch (c.anim) {
      case 'flip': CH.rot = -TAU * e * face; break;
      case 'spin': CH.rot = 2 * TAU * e; break;
      case 'hop': CH.dy = -f.r * 0.9 * Math.sin(Math.PI * u); break;
      case 'tuck': CH.tuck = clamp(bell, 0, 1); break;
      case 'puff': CH.puff = clamp(bell, 0, 1); break;
      case 'spout': CH.dy = -f.r * 0.25 * Math.sin(Math.PI * u); CH.sy = 1 + 0.08 * Math.sin(Math.PI * u); break;
      case 'flap': CH.sy = 1 + 0.35 * Math.sin(u * TAU * 2.5) * (1 - 0.4 * u); break;
      case 'twirl': CH.sx = Math.cos(u * TAU * 2); if (Math.abs(CH.sx) < 0.08) CH.sx = CH.sx < 0 ? -0.08 : 0.08; break;
      default: CH.rot = Math.sin(u * TAU * 3) * 0.38 * (1 - u); CH.dx = Math.sin(u * TAU * 3) * f.r * 0.12 * (1 - u); break;   // wiggle
    }
    return true;
  }

  function updateReacts(world, dt, view) {
    var i, w;
    for (i = 0, w = 0; i < world.zaps.length; i++) {
      world.zaps[i].t += dt;
      if (world.zaps[i].t < world.zaps[i].dur) world.zaps[w++] = world.zaps[i];
    }
    world.zaps.length = w;
    if (world.dimT > 0) world.dimT = Math.max(0, world.dimT - dt);
  }

  /** 贝壳身上的捣乱状态：电麻的剩余时间环、被蜇的紫色小波纹。 */
  function drawLauncherDebuffs(ctx, world, view, t) {
    var L = world.launcher, s = view.s, stun = debuff('stun'), sting = debuff('sting');
    if (!stun && !sting) return;
    ctx.save();
    try {
      ctx.lineCap = 'round';
      if (sting) {
        var k = clamp(sting.left / 0.4, 0, 1);
        for (var i = 0; i < 2; i++) {
          var ph = (t * 1.6 + i * 0.5) % 1;
          ctx.globalAlpha = 0.55 * (1 - ph) * k;
          ctx.strokeStyle = STING_COLOR;
          ctx.lineWidth = Math.max(2, 4 * s);
          ctx.beginPath(); ctx.arc(L.x, L.y, (50 + 34 * ph) * s, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
        }
      }
      if (stun) {
        var cy = L.y - 92 * s, rr = Math.max(11, 16 * s), frac = clamp(stun.left / Math.max(0.01, num(stun.total, stun.left)), 0, 1);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(40,40,70,0.45)';
        ctx.beginPath(); ctx.arc(L.x, cy, rr * 1.25, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = Math.max(3, 5 * s);
        ctx.beginPath(); ctx.arc(L.x, cy, rr, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#fff36d';
        ctx.beginPath(); ctx.arc(L.x, cy, rr, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.001, frac)); ctx.stroke();
        // 中间一个小闪电
        ctx.fillStyle = '#fff36d';
        ctx.beginPath();
        ctx.moveTo(L.x + rr * 0.15, cy - rr * 0.6); ctx.lineTo(L.x - rr * 0.35, cy + rr * 0.1); ctx.lineTo(L.x - rr * 0.02, cy + rr * 0.1);
        ctx.lineTo(L.x - rr * 0.15, cy + rr * 0.6); ctx.lineTo(L.x + rr * 0.35, cy - rr * 0.1); ctx.lineTo(L.x + rr * 0.02, cy - rr * 0.1);
        ctx.closePath(); ctx.fill();
      }
    } catch (err) { warnOnce('drawLauncherDebuffs', err); }
    ctx.restore();
  }

  function drawZaps(ctx, world, view, t) {
    var L = world.launcher, s = view.s;
    for (var i = 0; i < world.zaps.length; i++) {
      var z = world.zaps[i], x1 = z.f.x, y1 = z.f.y, x2 = L.x, y2 = L.y - 20 * s;
      if (z.small) {
        // 不生效：只在它身边闪一道很短的小电火花
        var dx = x2 - x1, dy = y2 - y1, d = Math.sqrt(dx * dx + dy * dy) || 1, len = Math.min(d, z.f.r + 70 * s);
        x2 = x1 + dx / d * len; y2 = y1 + dy / d * len;
      }
      if (art('drawZap', ctx, x1, y1, x2, y2, t)) continue;
      ctx.save();
      try {
        ctx.globalAlpha = 0.9 * (1 - z.t / z.dur * 0.5);
        ctx.strokeStyle = '#fff36d';
        ctx.lineWidth = Math.max(2, 5 * s);
        ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1);
        for (var k = 1; k < 6; k++) {
          var q = k / 6, off = (k % 2 ? 1 : -1) * 16 * s * Math.sin(t * 60 + k);
          ctx.lineTo(x1 + (x2 - x1) * q - (y2 - y1) / 100 * off, y1 + (y2 - y1) * q + (x2 - x1) / 100 * off);
        }
        ctx.lineTo(x2, y2); ctx.stroke();
      } catch (err) { warnOnce('drawZap', err); }
      ctx.restore();
    }
  }

  /** 墨层和黑暗层：盖在整个世界（生物、泡泡、粒子、发射器）之上、UI 之下。 */
  var LIGHTS = [], LIGHT_POOL = [];
  function addLight(x, y, r) {
    var n = LIGHTS.length, o = LIGHT_POOL[n] || (LIGHT_POOL[n] = { x: 0, y: 0, r: 0 });
    o.x = x; o.y = y; o.r = r;
    LIGHTS.push(o);
  }

  function drawOverlays(ctx, world, view, t) {
    var s = view.s, w = view.w, h = view.h, i;
    var ink = debuff('ink');
    if (ink) {
      var el = Math.max(0, num(ink.total, ink.left) - ink.left);
      var amount = clamp(num(ink.area, 0.3), 0, 1) * clamp(el / 0.25, 0, 1) * clamp(ink.left / 0.8, 0, 1);   // 0.25 秒淡入，最后 0.8 秒淡出
      if (amount > 0.003 && !art('drawInk', ctx, w, h, amount, num(ink.seed, 1), t)) {
        // 兜底：几团按 seed 固定位置的深色圆
        var sd = Math.floor(num(ink.seed, 1) * 1000) % 997, n = Math.max(1, Math.round(amount * 14));
        for (i = 0; i < n; i++) {
          sd = (sd * 73 + 41) % 997;
          var ix = (sd / 997) * w; sd = (sd * 73 + 41) % 997;
          var iy = (0.12 + 0.6 * sd / 997) * h;
          fbCircle(ctx, ix, iy, Math.min(w, h) * 0.2, INK_COLOR, null, 0.8 * clamp(amount * 4, 0, 1));
        }
      }
    }

    var dark = debuff('dark'), alpha = 0;
    if (dark) {
      var de = Math.max(0, num(dark.total, dark.left) - dark.left);
      alpha = 0.8 * clamp(de / 0.4, 0, 1) * clamp(dark.left / 0.6, 0, 1);                                   // 0.4 秒淡入，0.6 秒淡出
    } else if (world.dimT > 0) {
      alpha = 0.3 * Math.sin(Math.PI * clamp(world.dimT / 0.45, 0, 1));
    }
    // v15 晚安：慢慢变成夜晚（美术的夜色：深蓝 + 月亮 + 小星星；没有时用下面的黑暗层兜底）
    if (num(world.night, 0) > 0 && night()) {
      var na = smooth01(world.night);
      if (Game.Art && typeof Game.Art.drawNight === 'function') { art('drawNight', ctx, view, t, na); return; }
      alpha = Math.max(alpha, 0.78 * na);
    }
    if (alpha > 0.005) {
      LIGHTS.length = 0;
      var L = world.launcher;
      addLight(L.x, L.y, 150 * s);                                         // 贝壳：大光圈
      for (i = 0; i < world.fishes.length; i++) {
        var f = world.fishes[i];
        addLight(f.x, f.y, Math.max(f.r * 1.8, f.state === 'swim' ? 0 : num(f.bubbleR, 0) * 1.15, f.big ? num(f.bR, 0) * 1.1 : 0));
      }
      for (i = 0; i < world.bubbles.length; i++) {
        var b = world.bubbles[i];
        addLight(b.x, b.y, Math.max(b.r * 1.5, 42 * s));
      }
      if (!art('drawDark', ctx, w, h, alpha, LIGHTS)) {
        ctx.save();
        try { ctx.globalAlpha = alpha * 0.55; ctx.fillStyle = '#061233'; ctx.fillRect(0, 0, w, h); } catch (_) { /* ignore */ }
        ctx.restore();
      }
    }
  }

  /** 受惊的小汗滴。 */
  function drawSweat(ctx, f, t) {
    ctx.save();
    try {
      var r = Math.max(4, f.r * 0.2), x = f.x + (f.face || f.dir) * f.r * 0.5, y = f.y - f.r * (1.15 + 0.12 * Math.sin(t * 14));
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#bfeaff';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, r * 0.25);
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.5);
      ctx.quadraticCurveTo(x + r * 1.1, y + r * 0.2, x, y + r);
      ctx.quadraticCurveTo(x - r * 1.1, y + r * 0.2, x, y - r * 1.5);
      ctx.fill(); ctx.stroke();
    } catch (err) { warnOnce('drawSweat', err); }
    ctx.restore();
  }

  /* ───────────── 节奏导演、鱼群与大鱼吃小鱼（v12） ───────────── */

  var EVENT_CAP = { school: 60, hunt: 45, rare: 40, big: 25 };   // 各事件最长占用导演多久（秒），到点就让位（生物本身照常）
  var EAT_TIME = 0.28;          // 被吞的小鱼缩小飞进嘴里的时长
  var RESCUE_GAP = 0.15;        // 得救的小鱼一条条蹦出来的间隔

  /** 调 Game.actions[name](a, b, c, d, e)；main 缺失或抛错都不影响世界。 */
  function act(name, a, b, c, d, e) {
    var A = Game.actions;
    if (!A || typeof A[name] !== 'function') return;
    try { A[name](a, b, c, d, e); } catch (err) { warnOnce('actions.' + name, err); }
  }

  function pacing() {
    var P = cfg().PACING;
    return P && typeof P === 'object' ? P : null;
  }

  function paceK() {
    try {
      if (typeof Game.pace === 'function') { var p = Game.pace(); if (p > 0 && isFinite(p)) return p; }
    } catch (err) { warnOnce('pace', err); }
    return 1;
  }

  function span(a, lo, hi) {
    if (Array.isArray(a) && a.length >= 2) { lo = num(a[0], lo); hi = num(a[1], hi); }
    return rand(Math.min(lo, hi), Math.max(lo, hi));
  }

  function huntMul() {
    var h = diff().hunt;
    return typeof h === 'number' && isFinite(h) ? Math.max(0, h) : 1;
  }

  function allTypes() {
    var a = cfg().FISH_TYPES;
    return Array.isArray(a) ? a : [];
  }

  function typeById(id) {
    var a = allTypes();
    for (var i = 0; i < a.length; i++) if (a[i] && a[i].id === id) return a[i];
    return null;
  }

  function bigRoom(world) { return countBig(world) < Math.max(0, Math.round(num(cfg().BIG_MAX_ON_SCREEN, 1))); }

  /** 这只捕食者爱吃的、已解锁的小型生物。 */
  function preyTypes(type) {
    var out = [], eats = type.predator && type.predator.eats;
    if (!Array.isArray(eats)) return out;
    for (var i = 0; i < eats.length; i++) {
      var ty = typeById(eats[i]);
      if (ty && !ty.big && !ty.legend && unlocked(ty)) out.push(ty);
    }
    return out;
  }

  /** 某种事件现在可用的素材（已解锁的生物种类）；party 没有素材要求。 */
  function eventTypes(world, kind) {
    var a = allTypes(), out = [], i, ty;
    for (i = 0; i < a.length; i++) {
      ty = a[i];
      if (!ty || !unlocked(ty)) continue;
      if (kind === 'school') { if (ty.school && !ty.big) out.push(ty); }
      else if (kind === 'rare') { if (ty.rare && !ty.big) out.push(ty); }
      else if (kind === 'big') { if (ty.big) out.push(ty); }
      else if (kind === 'hunt') { if (ty.predator && (!ty.big || bigRoom(world)) && preyTypes(ty).length) out.push(ty); }
    }
    return out;
  }

  function eventAvailable(world, kind) {
    if (kind === 'party') return true;
    if (kind === 'school' && world.school) return false;
    if (kind === 'big' && !bigRoom(world)) return false;
    return eventTypes(world, kind).length > 0;
  }

  function newDirector(P) {
    return { phase: 'calm', t: Math.max(0, num(P.firstEvent, 8)), first: true, last: null, ev: null };
  }

  /** 加权随机选下一个事件：需达到 fromLevel、有素材、不和上一个重复（只剩它一种可用时除外）。 */
  function pickEvent(world, P, D) {
    var evs = P.events || {}, n = num(level().n, 1), pool = [], total = 0, k, e, w;
    if (D.first && n <= 1 && evs.school && eventAvailable(world, 'school')) return 'school';   // 第 1 关的第一个事件一定是鱼群
    for (var pass = 0; pass < 2 && !pool.length; pass++) {
      for (k in evs) {
        if (!Object.prototype.hasOwnProperty.call(evs, k)) continue;
        e = evs[k]; w = e ? num(e.weight, 0) : 0;
        if (!(w > 0) || n < num(e.fromLevel, 1)) continue;
        if (pass === 0 && k === D.last) continue;
        if (!eventAvailable(world, k)) continue;
        pool.push(k); total += w;
      }
    }
    if (!pool.length) return null;
    var roll = Math.random() * total;
    for (var i = 0; i < pool.length; i++) {
      roll -= num(evs[pool[i]].weight, 0);
      if (roll <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  function weightedType(types, legendK) {
    var total = 0, i;
    var wOf = function (ty) { return Math.max(0.01, num(ty.weight, 1)) * (ty.legend ? legendK : 1); };
    for (i = 0; i < types.length; i++) total += wOf(types[i]);
    var roll = Math.random() * total;
    for (i = 0; i < types.length; i++) { roll -= wOf(types[i]); if (roll <= 0) return types[i]; }
    return types[types.length - 1];
  }

  /** 开始一个事件；素材不足返回 false。正在进行的事件会先结束。 */
  function startEvent(world, kind, view) {
    var P = pacing();
    if (!P || !P.events || !P.events[kind]) return false;
    var D = world.dir || (world.dir = newDirector(P));
    if (D.phase === 'event') endEvent(world, view);
    if (!eventAvailable(world, kind)) return false;
    var types = kind === 'party' ? null : eventTypes(world, kind);
    var ev = { kind: kind, t: 0, f: null, info: {} }, type, f, i;

    if (kind === 'school') {
      type = pick(types);
      var sc = spawnSchool(world, type, view);
      if (!sc) return false;
      ev.info = { type: type, total: sc.total };
    } else if (kind === 'rare') {
      type = weightedType(types, 0.3);                     // 传说级也可能来，概率低一些
      f = spawnFish(world, view, false, { type: type });
      if (!f) return false;
      f.evRare = true;
      f.slow = 0.8;                                        // 比平时慢一点，给孩子机会
      ev.f = f; ev.info = { type: type };
    } else if (kind === 'big') {
      f = spawnBigFish(world, view);
      if (!f) return false;
      ev.f = f; ev.info = { type: f.type };
    } else if (kind === 'hunt') {
      type = pick(types);
      f = type.big ? spawnBigFish(world, view, type, true) : spawnFish(world, view, false, { type: type });
      if (!f) return false;
      predInit(f);
      f.pd.cd = 0.8;                                       // 进屏后很快开始第一次捕食
      // 补充几条它爱吃的小鱼，从两侧游进来
      var prey = preyTypes(type), n = 3 + Math.floor(Math.random() * 3), lag = [0, 0];
      for (i = 0; i < n && prey.length; i++) {
        var side = i % 2, q = spawnFish(world, view, false, { type: pick(prey), dir: side ? -1 : 1, lag: lag[side] });
        if (q) lag[side] += q.r * 1.6 + rand(10, 50) * view.s;
      }
      ev.f = f; ev.info = { type: type };
    } else if (kind === 'party') {
      var pe = P.events.party;
      ev.dur = Math.max(1, num(pe.duration, 12));
      ev.info = { duration: ev.dur };
      world.party = { maxFish: num(pe.maxFish, 14), interval: Math.max(0.1, num(pe.spawnInterval, 0.45)) };
    } else {
      return false;
    }
    D.phase = 'event'; D.ev = ev; D.last = kind; D.first = false;
    act('onEvent', kind, 'start', ev.info);
    return true;
  }

  function endEvent(world, view) {
    var D = world.dir, P = pacing();
    if (!D || D.phase !== 'event' || !D.ev) return;
    var ev = D.ev;
    if (ev.kind === 'party') world.party = null;           // 上限恢复，多出来的鱼自然游走
    if (ev.kind === 'school' && world.school) dissolveSchool(world, view);
    D.ev = null;
    D.phase = 'rest';
    D.t = span(P && P.rest, 3, 5) * paceK();
    act('onEvent', ev.kind, 'end', ev.info);
  }

  function eventDone(world, ev) {
    if (ev.kind === 'party') return ev.t >= ev.dur;
    if (ev.t >= num(EVENT_CAP[ev.kind], 40)) return true;
    if (ev.kind === 'school') return !world.school;
    return !ev.f || ev.f.out || ev.f.state === 'caught';   // 它游走了或被抓到了
  }

  /** 导演：calm → 事件 → rest → calm → ……；暂停时计时停住。返回 false 表示没有 PACING（走旧的大家伙定时出场）。 */
  function updateDirector(world, dt, view) {
    var P = pacing();
    if (!P) return false;
    var D = world.dir || (world.dir = newDirector(P));
    if (!playing()) return true;
    if (D.phase === 'event') {
      D.ev.t += dt;
      if (eventDone(world, D.ev)) endEvent(world, view);
      return true;
    }
    D.t -= dt;
    if (D.t > 0) return true;
    if (D.phase === 'rest') { D.phase = 'calm'; D.t = span(P.calm, 10, 18) * paceK(); return true; }
    var kind = pickEvent(world, P, D);
    if (!kind || !startEvent(world, kind, view)) D.t = span(P.calm, 10, 18) * paceK() * 0.5;   // 这会儿没有可用的事件：过一阵再看
    return true;
  }

  /* —— 鱼群 —— */

  /** 队形（单位：身体半径）：x 是落在领头后面多远，y 是上下偏移。 */
  function formation(form, n) {
    var out = [], i, k;
    for (i = 0; i < n; i++) {
      if (form === 'line') out.push({ x: i * 2.15, y: Math.sin(i * 1.3) * 0.28 });
      else if (form === 'ball') {
        var rr = 1.3 * Math.sqrt(i + 0.5), a = i * 2.39996;       // 向日葵式排布：一团，但彼此不重叠
        out.push({ x: 5 + Math.cos(a) * rr, y: Math.sin(a) * rr });
      } else {
        k = Math.ceil(i / 2);
        // 人字形：领头在尖上；两条边前后错开半个身位，队形被压扁（矮屏幕）时也不会挤在一起
        out.push({ x: k * 2 + (i % 2 ? 1.1 : 0), y: (i % 2 ? 1 : -1) * k * 1.15 });
      }
    }
    return out;
  }

  function spawnSchool(world, type, view) {
    var S = type.school || {}, s = view.s;
    var lo = Math.max(2, Math.round(num(S.min, 6))), hi = Math.max(lo, Math.round(num(S.max, lo)));
    var n = Math.round(lo + (hi - lo) * clamp((view.w / s - 400) / 880, 0, 1));   // 窄竖屏取小值，宽屏取大值
    var dir = Math.random() < 0.5 ? 1 : -1;
    var lead = {
      type: type, state: 'lead', rk: 1, sk: 1, dir: dir, fy: 0.5, phase: rand(0, TAU),
      age: 0, rise: 0, trail: 0, hop: HOP_TIME, x: 0, y: 0, r: 0
    };
    lead.r = fishRadius(lead, view);
    lead.x = dir > 0 ? -lead.r * 2 : view.w + lead.r * 2;
    initMove(lead);
    moveBand(lead, view, moveAmp(lead, lead.mv, view));
    lead.ybase = YB.base;
    lead.yo = moveYOffset(lead, lead.mv, lead.mt) * YB.amp;
    lead.y = lead.ybase + lead.yo;
    var sc = { id: ++world.schoolSeq, type: type, lead: lead, total: n, caught: 0, t: 0, form: S.form, hs: 1, vs: 1, slots: formation(S.form, n) };
    world.school = sc;
    schoolScale(sc, view);
    for (var i = 0; i < n; i++) {
      var f = spawnFish(world, view, false, { type: type, dir: dir });
      if (!f) continue;
      f.boost = 0;
      f.rk = 1; f.r = fishRadius(f, view);
      f.sch = sc; f.schOf = sc;
      f.so = sc.slots[i];
      f.wob = rand(0, TAU);
      placeMember(f, sc, view, 0);
    }
    return sc;
  }

  /** 队形按屏幕收紧：上下不出活动范围，前后不比屏幕还长。 */
  function schoolScale(sc, view) {
    var L = sc.lead, r = L.r, H = 0, W = 0, i;
    for (i = 0; i < sc.slots.length; i++) { H = Math.max(H, Math.abs(sc.slots[i].y)); W = Math.max(W, sc.slots[i].x); }
    moveBand(L, view, moveAmp(L, L.mv, view));
    var half = (bandBottom(view, r) - bandTop(view, r)) / 2 - YB.amp - r * 0.15;
    sc.vs = H > 0 ? clamp(half / (H * r), 0.35, 1) : 1;
    sc.hs = W > 0 ? clamp(view.w * 0.85 / (W * r), 0.6, 1) : 1;
  }

  function placeMember(f, sc, view, t) {
    var L = sc.lead, r = L.r, o = f.so;
    f.dir = L.dir;
    f.face = L.mv.back ? -L.dir : L.dir;
    f.x = L.x - L.dir * o.x * r * sc.hs + Math.sin(t * 1.7 + f.wob) * r * 0.12;          // 在队形位置附近轻轻摆动，各有各的相位
    f.y = clamp(L.y + o.y * r * sc.vs + Math.cos(t * 2.1 + f.wob * 1.3) * r * 0.12, bandTop(view, f.r), Math.max(bandTop(view, f.r), bandBottom(view, f.r)));
    f.ybase = f.y; f.yo = 0;
    f.effort = L.effort; f.pitch = L.pitch; f.k = L.k; f.vavg = L.vavg;
  }

  function updateSchool(world, dt, view) {
    var sc = world.school;
    if (!sc) return;
    var L = sc.lead, s = view.s;
    L.r = fishRadius(L, view);
    schoolScale(sc, view);
    // 整群共用领头的路线与节奏（它自己的游动方式），速度 × SCHOOL_SPEED
    // 暂停（图鉴 / 休息提醒）时整群原地摆动等着，不让小朋友错过它们
    if (!playing()) { L.age += dt; return; }
    var speed = stepMove(L, dt, view, world.spd * num(cfg().SCHOOL_SPEED, 0.9));
    var tail = L.x - L.dir * sc.slots[sc.slots.length - 1].x * L.r * sc.hs;
    if (L.dir > 0 ? L.x < L.r : L.x > view.w - L.r) speed = Math.max(speed * 2.5, 240 * s * world.freezeK);   // 还没露头：快点游进来
    L.x += L.dir * speed * dt;
    L.y = L.ybase + L.yo;
    L.age += dt;
    sc.t += dt;

    var alive = 0, busy = 0;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (f.sch === sc && f.state === 'swim') alive++;
      else if (f.schOf === sc && f.state === 'struggle') busy++;
    }
    // 全抓到了 / 整群游出去了（挣扎中的等它有结果）→ 鱼群结束
    if (sc.caught >= sc.total || (alive === 0 && busy === 0)) world.school = null;
  }

  /** 鱼群成员：跟着领头走，不走自己的路线。返回 false 表示已游出屏幕。 */
  function updateMember(world, f, dt, view) {
    var sc = f.sch;
    if (world.school !== sc) { leaveSchool(f, view); return true; }
    placeMember(f, sc, view, sc.lead.age);
    if (f.scare > 0) f.scare -= dt;
    if (f.shiver > 0) f.shiver -= dt;
    if (f.hideT > 0) f.hideT -= dt;
    var m = f.r * 2.5;
    return !(sc.lead.dir > 0 ? f.x > view.w + m : f.x < -m);
  }

  /** 离开队形变回普通的鱼（被泡泡包住 / 鱼群解散）：记下高度差，之后慢慢回到自己的路线上，不会跳一下。 */
  function leaveSchool(f, view) {
    if (!f.sch) return;
    f.sch = null;
    moveBand(f, view, moveAmp(f, f.mv, view));
    f.yfix = f.y - (YB.base + moveYOffset(f, f.mv, f.mt) * YB.amp);
  }

  function dissolveSchool(world, view) {
    var sc = world.school;
    world.school = null;
    for (var i = 0; i < world.fishes.length; i++) if (world.fishes[i].sch === sc) leaveSchool(world.fishes[i], view);
  }

  /** 鱼群成员被正式捕获：记一条，通知 main（全抓到的奖励由 main 结算）。 */
  function creditSchool(world, f) {
    var sc = f.schOf;
    if (!sc || world.school !== sc) return;
    f.schOf = null;
    sc.caught = Math.min(sc.total, sc.caught + 1);
    act('onSchool', f.type, sc.caught, sc.total, f.x, f.y);
  }

  /* —— 大鱼吃小鱼 —— */

  function predInit(f) {
    var P = f.type.predator || {};
    f.pd = { st: 'idle', t: 0, prey: null, belly: [], sid: 0, cd: num(P.every, 8) / Math.max(0.25, huntMul()) * rand(0.3, 0.8) };
    return f.pd;
  }

  /** 放弃 / 结束这一次捕食（被泡泡打断、猎物没了、自己离场……）。 */
  function endHunt(f, cd) {
    var pd = f.pd;
    if (!pd) return;
    if (pd.prey && pd.prey.hunted === f) pd.prey.hunted = null;
    pd.prey = null;
    pd.st = 'idle';
    pd.t = 0;
    if (cd !== undefined) pd.cd = Math.max(pd.cd, cd);
    f.bite = 0;
  }

  function findPrey(world, f, view) {
    var P = f.type.predator, eats = P.eats, pd = f.pd, range = num(P.range, 300) * view.s, best = null, bestD = range;
    if (!Array.isArray(eats)) return null;
    var mx = f.x + (f.face || f.dir) * f.r * 0.7;
    for (var i = 0; i < world.fishes.length; i++) {
      var q = world.fishes[i];
      if (q === f || q.big || q.visitor || q.state !== 'swim' || q.flee > 0 || q.hunted || q.type.legend || q.rise > 0) continue;   // 客人不会被吃
      if (eats.indexOf(q.type.id) < 0) continue;
      if (q.sch && q.sch.id === pd.sid) continue;                       // 同一群鱼，这只捕食者一次路过最多吃 1 条
      if (q.x < q.r || q.x > view.w - q.r) continue;                    // 只吃已经在屏幕里的
      var d = Math.sqrt((q.x - mx) * (q.x - mx) + (q.y - f.y) * (q.y - f.y));
      if (d < bestD) { best = q; bestD = d; }
    }
    return best;
  }

  /**
   * 捕食者的状态机：idle（冷却）→ chase（发现并追）→ bite（张嘴预警）→ gulp（吞下）/ miss（扑空）→ idle。
   * 返回这一帧的水平速度。
   */
  function predStep(world, f, dt, view, speed) {
    var P = f.type.predator, pd = f.pd || predInit(f), s = view.s, h = huntMul();
    var every = num(P.every, 8) / (h > 0 ? h : 1);
    var busy = f.big && f.merged > 0;                                   // 身上有泡泡：忙着挣扎，不捕食
    if (busy && pd.st !== 'idle') endHunt(f, every);
    if (pd.st !== 'chase' && pd.st !== 'bite' && f.cy) {               // 不追的时候慢慢回到自己的高度
      f.cy *= Math.max(0, 1 - dt * 1.2);
      if (Math.abs(f.cy) < 0.5) f.cy = 0;
    }
    if (!playing()) return speed;
    if (quiet()) {                                                      // v15 安静海洋：不追不吃
      if (pd.st === 'chase' || pd.st === 'bite') endHunt(f, every);
      if (pd.st === 'idle') return speed;
    }

    if (pd.st === 'idle') {
      if (busy) return speed;
      if (f.x > f.r * 0.3 && f.x < view.w - f.r * 0.3) pd.cd -= dt;     // 进了屏幕才开始算
      if (pd.cd <= 0 && pd.belly.length < Math.max(1, Math.round(num(P.belly, 1)))) {
        var q0 = findPrey(world, f, view);
        if (q0) { pd.st = 'chase'; pd.t = 0; pd.prey = q0; q0.hunted = f; }
        else pd.cd = 0.4;
      }
      return speed;
    }

    if (pd.st === 'gulp' || pd.st === 'miss') {
      pd.t += dt;
      f.bite = Math.max(0, 1 - pd.t / 0.3);
      if (pd.t >= (pd.st === 'gulp' ? 0.5 : 0.7)) { pd.st = 'idle'; pd.t = 0; f.bite = 0; }
      return pd.st === 'miss' ? speed * 0.5 : speed;
    }

    // chase / bite
    var q = pd.prey, face = f.face || f.dir;
    var mx = f.x + face * f.r * 0.7, my = f.y;
    var d = q ? Math.sqrt((q.x - mx) * (q.x - mx) + (q.y - my) * (q.y - my)) : Infinity;
    var ok = q && !q.out && q.state === 'swim' && !(q.flee > 0);
    if (!ok || d > num(P.range, 300) * s * 1.7 || (pd.st === 'chase' && pd.t > num(cfg().PRED_CHASE_TIME, 4))) {
      var saved = q && (q.state === 'struggle' || q.state === 'caught');
      if (pd.st === 'bite' || saved) {
        // 扑空：猎物被泡泡包走了 / 逃出去了 → "咔"的一声，晃晃脑袋
        playSound('chomp');
        endHunt(f, every);
        pd.st = 'miss';
      } else {
        endHunt(f, every * 0.5);                                         // 追不上：放弃，过一会儿再说
      }
      return speed;
    }

    pd.t += dt;
    q.scare = Math.max(num(q.scare, 0), 0.3);                            // 被追的小鱼受惊加速逃，头上冒惊叹号
    if (Math.abs(q.x - f.x) > f.r * 0.35) f.dir = q.x > f.x ? 1 : -1;    // 转向它
    var sp = Math.max(speed, num(f.vavg, speed)) * num(cfg().PRED_CHASE_SPEED, 1.7);
    if (pd.st === 'bite') sp *= clamp(d / (f.r * 0.9), 0.35, 1);         // 张着嘴贴上去，别冲过头
    var want = q.y - (f.ybase + f.yo), vr = 260 * s * world.freezeK * dt;
    f.cy = num(f.cy, 0) + clamp(want - num(f.cy, 0), -vr, vr);
    f.effort = 1;

    if (pd.st === 'chase') {
      if (d < f.r * 0.6 + q.r * 1.2) { pd.st = 'bite'; pd.t = 0; }
    } else {
      var biteT = Math.max(0.1, num(cfg().PRED_BITE_TIME, 0.9));
      f.bite = clamp(pd.t / biteT, 0, 1);                                // 张大嘴：明显的预警
      if (pd.t >= biteT) {
        if (h > 0 && d < f.r + q.r * 1.8) swallow(world, f, q, every);
        else { playSound('chomp'); endHunt(f, every); pd.st = 'miss'; }  // hunt 为 0：只追着玩，不吃
      }
    }
    return sp;
  }

  function swallow(world, f, q, every) {
    var pd = f.pd;
    if (q.sch) { pd.sid = q.sch.id; q.sch = null; }
    q.schOf = null;
    q.hunted = null;
    q.state = 'eaten';                    // 不再是可抓的生物：不触发 onCatch / 反应
    q.eat = { t: 0, by: f };
    if (world.hintFish === q) world.hintFish = null;
    pd.belly.push(q.type);
    pd.prey = null;
    pd.st = 'gulp'; pd.t = 0;
    pd.cd = every;
    act('onEaten', f.type, q.type, q.x, q.y);
  }

  /** 捕食者被抓到：肚子里的小鱼一条条蹦出来。 */
  function startRescue(world, f) {
    var pd = f.pd;
    if (!pd || !pd.belly.length) return;
    var types = pd.belly.slice();
    pd.belly.length = 0;
    world.rescues.push({ f: f, types: types, i: 0, t: 0.3 });
    act('onRescue', types, f.x, f.y);
  }

  function updateRescues(world, dt, view) {
    var s = view.s, i, w;
    for (i = 0, w = 0; i < world.rescues.length; i++) {
      var R = world.rescues[i];
      R.t -= dt;
      if (R.t <= 0) {
        R.t += RESCUE_GAP;
        var type = R.types[R.i], side = R.i % 2 ? -1 : 1;
        R.i++;
        var q = spawnFish(world, view, false, { type: type, dir: side });
        if (q) {
          // 从捕食者的位置蹦出来，带一颗爱心；之后就是普通的可抓生物
          q.boost = 0;
          q.x = clamp(R.f.x + side * R.f.r * 0.4, q.r, Math.max(q.r, view.w - q.r));
          var py = clamp(R.f.y, bandTop(view, q.r), Math.max(bandTop(view, q.r), bandBottom(view, q.r)));
          q.yfix = py - q.y;
          q.y = py;
          q.hop = 0;
          q.flee = 0.6;                   // 蹦出来的一瞬间先别被路过的泡泡顺手包走
          addParticle(world, { kind: 'heart', x: q.x, y: q.y - q.r, vx: rand(-20, 20) * s, vy: -90 * s, g: -30 * s, r: Math.max(10, 20 * s), color: '#ff7aa8', age: 0, life: 1.1 });
          burstSparkles(world, q.x, q.y, 5, view, 180);
        }
      }
      if (R.i < R.types.length) world.rescues[w++] = R;
    }
    world.rescues.length = w;
  }

  /** 被吞的小鱼：缩小着飞进嘴里。 */
  function updateEaten(f, dt) {
    var e = f.eat, by = e.by;
    e.t += dt;
    var k = Math.min(1, dt * 16);
    f.x += (by.x + (by.face || by.dir) * by.r * 0.6 - f.x) * k;
    f.y += (by.y - f.y) * k;
    return e.t < EAT_TIME;
  }

  /** 被追的小鱼头上的惊叹号。 */
  function drawAlert(ctx, f, t) {
    ctx.save();
    try {
      var r = Math.max(5, f.r * 0.24), x = f.x, y = f.y - f.r * (1.5 + 0.12 * Math.sin(t * 16));
      ctx.fillStyle = '#ff5a4d';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, r * 0.3);
      ctx.lineJoin = 'round';
      roundRectPath(ctx, x - r * 0.45, y - r * 2.1, r * 0.9, r * 2.3, r * 0.45);
      ctx.stroke(); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y + r * 0.95, r * 0.5, 0, TAU);
      ctx.stroke(); ctx.fill();
    } catch (err) { warnOnce('drawAlert', err); }
    ctx.restore();
  }

  function hitScale() { return num(cfg().HIT_SCALE, 1.35) * num(diff().hit, 1); }

  /* ───────────── 聚集（v13）：小漩涡 / 小鱼饵 ───────────── */

  var GATHER_FADE = 0.45;                     // 漩涡 / 鱼饵淡入淡出
  var GATHER_SPIN = { whirl: 0.9, bait: 0.3 };   // 聚到一起后整团打转的角速度（弧度 / 秒）
  var GATHER_GAP = 34;                        // 聚集位置之间的疏密（× view.s）：挤成一团但不叠成一点
  var GT = { x: 0, y: 0 }, GC = { x: 0, y: 0 };

  function itemDef(id) {
    try { if (typeof Game.itemById === 'function') return Game.itemById(id) || null; } catch (err) { warnOnce('itemById', err); }
    return null;
  }

  /** 聚集点的位置：游动带中央（漩涡偏上一点），每帧按当前屏幕重算。 */
  function gatherCenter(G, view) {
    var R = G.r * view.s, top = bandTop(view, 0), bot = bandBottom(view, 0);
    var y = top + (bot - top) * (G.kind === 'whirl' ? 0.42 : 0.5);
    if (bot - top > R * 2) y = clamp(y, top + R, bot - R);
    GC.x = view.w / 2;
    GC.y = y;
    G.x = GC.x; G.y = GC.y;
  }

  function startGather(world, kind, radius, duration, view) {
    var G = { x: 0, y: 0, r: clamp(num(radius, 85), 20, 400), time: 0, duration: Math.max(0.1, num(duration, 6)), kind: kind, rot: rand(0, TAU), a: 0 };
    gatherCenter(G, view);
    for (var i = 0; i < world.fishes.length; i++) if (world.fishes[i].gi >= 0) gatherLeave(world.fishes[i]);   // 新的替换旧的：重新排位置
    world.gather = G;
    world.gatherOut = null;
    playSound('gather');
  }

  function endGather(world) {
    var G = world.gather;
    if (!G) return;
    world.gather = null;
    world.gatherOut = G;                      // 只剩画面慢慢淡出
    for (var i = 0; i < world.fishes.length; i++) if (world.fishes[i].gi >= 0) gatherLeave(world.fishes[i]);
  }

  function updateGather(world, dt, view) {
    // 小漩涡：持续型道具，计时在 state.effects；每次（重新）使用时生成聚集点
    var st = Game.state, ef = st && st.effects ? st.effects.whirl : null, left = ef ? num(ef.left, 0) : 0;
    if (left > num(world.whirlLeft, 0) + 0.001) {
      var wd = itemDef('whirl') || {};
      startGather(world, 'whirl', wd.radius, num(ef.total, left), view);
    } else if (!(left > 0) && world.gather && world.gather.kind === 'whirl') {
      endGather(world);
    }
    world.whirlLeft = left;

    var G = world.gather, O = world.gatherOut;
    if (O) {
      O.a -= dt / GATHER_FADE;
      O.rot += GATHER_SPIN[O.kind] * dt * world.freezeK;
      gatherCenter(O, view);
      if (O.a <= 0) world.gatherOut = null;
    }
    if (!G) return;
    gatherCenter(G, view);
    G.a = Math.min(1, G.a + dt / GATHER_FADE);
    G.rot += num(GATHER_SPIN[G.kind], 0.5) * dt * world.freezeK;
    if (!playing()) return;                   // 暂停时计时不走
    G.time += dt;
    if (G.kind !== 'whirl' && G.time >= G.duration) endGather(world);
  }

  /** 这只小型生物受不受聚集点吸引：自由的、已经进屏的；传说、捕食者、鱼群成员、正在被追 / 受惊 / 逃跑的不受。 */
  function gatherable(f, view) {
    if (f.big || f.type.legend || f.type.predator || f.sch || f.hunted || f.flee > 0 || f.scare > 0 || f.rise > 0 || f.boost) return false;
    return f.gi >= 0 || (f.x > -f.r && f.x < view.w + f.r);
  }

  function gatherLeave(f) {
    if (!(f.gi >= 0)) return;
    f.gi = -1;
    f.yfix = num(f.yfix, 0) + num(f.gy, 0);    // 从当前位置出发，慢慢回到自己的路线上
    f.gy = 0;
  }

  /** 第 gi 个位置：向日葵式一圈圈往外排，整团绕着聚集点慢慢转。T：往后预测多少秒。 */
  function gatherTarget(world, f, view, T) {
    var G = world.gather, s = view.s, R = G.r * s;
    var rho = Math.min(R * 1.3, GATHER_GAP * s * Math.sqrt(f.gi + 0.35));
    var a = f.gi * 2.39996 + G.rot + num(GATHER_SPIN[G.kind], 0.5) * world.freezeK * T;
    GT.x = G.x + Math.cos(a) * rho;
    var top = bandTop(view, f.r * 0.5), bot = Math.max(top, bandBottom(view, f.r * 0.5));
    GT.y = clamp(G.y + Math.sin(a) * rho, top, bot);
  }

  /** 朝聚集位置去的速度：离得越远卷得越快（一两秒内到位），到了跟前按自己的节奏靠上去。 */
  function gatherSpeed(world, f, view, d) { return Math.max(num(f.vavg, 0) * 2.4, (230 * view.s + num(d, 0) * 1.8) * world.freezeK); }

  function gatherStep(world, f, dt, view) {
    var G = world.gather, i;
    if (!(f.gi >= 0)) {
      // 占一个最靠里的空位置
      var used = [];
      for (i = 0; i < world.fishes.length; i++) if (world.fishes[i].gi >= 0) used[world.fishes[i].gi] = true;
      for (i = 0; used[i]; i++) { /* 找第一个空的 */ }
      f.gi = i;
      f.gy = 0;
    }
    gatherTarget(world, f, view, 0);
    var base = f.ybase + f.yo + f.rise + (f.cy || 0) + (f.yfix || 0);
    var dx = GT.x - f.x, dy = GT.y - base - num(f.gy, 0);
    var d = Math.sqrt(dx * dx + dy * dy), step = gatherSpeed(world, f, view, d) * dt;
    if (d > step && d > 0) { dx *= step / d; dy *= step / d; f.effort = 1; }
    f.x += dx;
    f.gy = num(f.gy, 0) + dy;
    // 朝向：漩涡里跟着转的方向，鱼饵旁朝着鱼饵
    var want = 0;
    if (d > f.r * 0.6 || G.kind === 'whirl') { if (Math.abs(dx) > 18 * view.s * dt) want = dx > 0 ? 1 : -1; }
    else if (Math.abs(G.x - f.x) > f.r * 0.35) want = G.x > f.x ? 1 : -1;
    if (want) f.dir = f.mv && f.mv.back ? -want : want;
  }

  function drawGather(ctx, world, view, t) {
    for (var k = 0; k < 2; k++) {
      var G = k ? world.gather : world.gatherOut;
      if (!G || !(G.a > 0.01)) continue;
      var r = G.r * view.s;
      if (G.kind === 'whirl') art('drawWhirl', ctx, G.x, G.y, r * 1.25, t, clamp(G.a, 0, 1));    // 美术未就绪时跳过
      else art('drawBait', ctx, G.x, G.y, r * 0.5, t, clamp(G.a, 0, 1));
    }
  }

  /* ───────────── 布局（全部按 view 实时计算） ───────────── */

  var ZERO_SAFE = { top: 0, right: 0, bottom: 0, left: 0 };
  var safeBox = { top: 0, right: 0, bottom: 0, left: 0 };

  /** view.safe 的安全读取：缺失或非法按 0（电脑上全为 0，所有布局与没有安全区时完全一致）。 */
  function safeOf(view) {
    var sf = view && view.safe;
    if (!sf) return ZERO_SAFE;
    safeBox.top = Math.max(0, num(sf.top, 0));
    safeBox.right = Math.max(0, num(sf.right, 0));
    safeBox.bottom = Math.max(0, num(sf.bottom, 0));
    safeBox.left = Math.max(0, num(sf.left, 0));
    return safeBox;
  }

  // 活动范围的上下界让出安全区；左右不让 —— 生物仍从屏幕真实边缘之外游入游出
  function bandTop(view, r) { return safeOf(view).top + 110 * view.s + r; }
  function bandBottom(view, r) { return view.h - safeOf(view).bottom - 170 * view.s - r; }

  function fishRadius(f, view) { return f.type.size * view.s * f.rk; }

  /** 鱼的"基准 y"（不含起伏）。swim/float 用区间内的比例 fy，resize 后自动落在新范围里。 */
  function fishBaseY(f, view, r) {
    if (f.type.motion === 'crawl') return view.h - safeOf(view).bottom - 110 * view.s;
    var top = bandTop(view, r), bot = bandBottom(view, r);
    if (bot <= top) return (top + bot) / 2;
    return top + f.fy * (bot - top);
  }

  /** 同屏上限：按屏幕"设计面积"收缩，竖屏再降一点，下限 4。 */
  function fishLimits(view, partyMax) {
    var C = cfg();
    var max = partyMax > 0 ? partyMax : num(C.MAX_FISH, 9), min = num(C.MIN_FISH, 5);
    var s = view.s || 1;
    var k = Math.min(1, ((view.w / s) * (view.h / s)) / (1280 * 720));
    if (view.w < view.h) k *= 0.8;
    var m = clamp(Math.round(max * k), Math.min(4, max), max);
    return { max: m, min: Math.min(min, m) };
  }

  var STAR_T = { x: 0, y: 0 };
  function starTarget(view) {
    // HUD 的星星计数在左上角；HUD 原点随安全区平移 (safe.left, safe.top)
    // v14：优先用 UI 给的图标中心（它返回的是复用对象，这里只取数）
    var U = Game.UI;
    if (U && typeof U.starTarget === 'function') {
      try {
        var p = U.starTarget(view);
        if (p && typeof p.x === 'number' && typeof p.y === 'number' && isFinite(p.x) && isFinite(p.y)) { STAR_T.x = p.x; STAR_T.y = p.y; return STAR_T; }
      } catch (err) { warnOnce('UI.starTarget', err); }
    }
    var sf = safeOf(view);
    STAR_T.x = sf.left + 64 * view.s; STAR_T.y = sf.top + 56 * view.s;
    return STAR_T;
  }

  /* ───────────── 游动方式（v8） ─────────────
   *
   * 每条鱼有一个自己的"动作时钟" f.mt（出场时随机，所以同种的几条不同步）。时钟按 world.spd（难度 × 冰雪花）
   * 以及大家伙的泡泡减速来走快走慢 —— 也就是整套动作等比例地快放 / 慢放，一个周期里前进的距离不变。
   * 每种方式给出两条周期曲线：
   *   k(u)  瞬时速度 ÷ 平均速度。一个周期内的平均值为 1（所以 speed 就是平均前进速度），最大值不超过 maxBoost
   *   y(u)  竖向偏移（-1 ~ 1，乘振幅 A）。A = bob × 身体半径；zigzag 的 A 由 slope 推出
   * 竖向偏移是围绕"基准高度"的有界曲线，基准高度先被夹到离上下界至少 A 的地方（放不下就把 A 缩小），
   * 所以再大的起伏也不会出界，到边界是顺着曲线自然折返，不会贴边滑行。
   */

  var MOVE_FALLBACK = { swim: 'cruise', float: 'hover', crawl: 'creep' };
  var PULSE_STYLES = { dart: 1, sprint: 1, glide: 1, pulse: 1, backflick: 1 };   // 冲一下、滑一会儿
  var RUN_STYLES = { hover: 1, scuttle: 1 };                                    // 停一会儿、走一段
  var PITCH_STYLES = { wave: 1, leap: 1, zigzag: 1 };                           // 身体跟着路线抬头低头
  var BOB_PERIOD = { dart: 2.4, sprint: 3.2, backflick: 2.0 };                  // 这些方式的轻微起伏另有自己的节奏
  var RUN_EDGE = 0.2;           // "走一段"两头各用多少比例来起步 / 刹车
  var MV = { k: 1, e: 0 };      // styleK 的输出（复用，避免每帧分配）

  function frac(v) { return v - Math.floor(v); }
  function smooth01(v) { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); }

  /** 冲刺曲线 0~1：前 b 段迅速加到 1，其余时间平方衰减到 0。平均值 = b·2/π + (1-b)/3。 */
  function pulseShape(u, b) {
    if (u < b) return Math.sin(Math.PI / 2 * u / b);
    var q = 1 - (u - b) / (1 - b);
    return q * q;
  }

  /** 走停曲线 0~1：前 pause 段为 0（停），之后是两头带缓动的平台（走）。平均值 = (1-pause)(1-RUN_EDGE)。 */
  function runShape(u, pause) {
    if (u < pause) return 0;
    var v = (u - pause) / (1 - pause);
    if (v < RUN_EDGE) return smooth01(v / RUN_EDGE);
    if (v > 1 - RUN_EDGE) return smooth01((1 - v) / RUN_EDGE);
    return 1;
  }

  /** 合并 MOVE_STYLES[move] 与 type.moveOpts，并解出速度曲线的高低两档（保证平均 ≈ 1、最大 ≤ maxBoost）。 */
  function buildMove(type) {
    var S = cfg().MOVE_STYLES || {};
    var name = type.move;
    if (typeof name !== 'string' || !(S[name] || PULSE_STYLES[name] || RUN_STYLES[name] || PITCH_STYLES[name] || name === 'cruise' || name === 'creep')) {
      name = MOVE_FALLBACK[type.motion] || 'cruise';   // 缺失或未知：按水层回退
    }
    var d = S[name] || {}, o = type.moveOpts || {};
    var get = function (key, def) { return num(o[key], num(d[key], def)); };
    var m = {
      name: name,
      period: Math.max(0.4, get('period', 2.6)),
      bob: Math.max(0, get('bob', name === 'cruise' ? 0.18 : 0)),
      burst: clamp(get('burst', 0.25), 0.08, 0.6),
      pause: clamp(get('pause', 0.5), 0.1, 0.85),
      slope: clamp(get('slope', 0.55), 0, 1.2),
      turn: clamp(get('turn', 0.3), 0, 1),
      maxBoost: Math.max(1, get('maxBoost', 1.2)),
      vertical: !!(o.vertical !== undefined ? o.vertical : d.vertical),
      back: name === 'backflick',
      pitch: !!PITCH_STYLES[name],
      prof: null, lo: 1, hi: 1
    };
    m.bobPeriod = name === 'hover' ? m.period * 0.5 : (BOB_PERIOD[name] || m.period);
    if (PULSE_STYLES[name] && !(name === 'pulse' && m.vertical)) m.prof = 'pulse';
    else if (RUN_STYLES[name]) m.prof = 'run';
    if (m.prof) {
      // k = lo + (hi - lo)·shape，平均 = lo + (hi - lo)·mean
      var mean = m.prof === 'pulse' ? (m.burst * 2 / Math.PI + (1 - m.burst) / 3) : (1 - m.pause) * (1 - RUN_EDGE);
      var loMin = m.prof === 'run' ? 0.05 : 0.1;
      var hi = m.maxBoost, lo = (1 - hi * mean) / (1 - mean);
      // maxBoost 太小、停得不像停：允许平均速度低到 0.88（契约容差 ±15% 之内），换来更明显的停顿
      if (m.prof === 'run' && lo > 0.3) lo = Math.max(loMin, (0.88 - hi * mean) / (1 - mean));
      if (lo < loMin) { lo = loMin; hi = Math.min(hi, (1 - lo * (1 - mean)) / mean); }   // maxBoost 用不完：降一点峰值保平均
      m.lo = lo; m.hi = hi;
    }
    return m;
  }

  /** 周期位置 u（0~1）处的 瞬时速度 ÷ 平均速度，结果放在 MV.k，用力程度放在 MV.e。 */
  function styleK(m, u) {
    var p;
    if (m.prof === 'pulse') { p = pulseShape(u, m.burst); MV.k = m.lo + (m.hi - m.lo) * p; MV.e = p; return; }
    if (m.prof === 'run') { p = runShape(u, m.pause); MV.k = m.lo + (m.hi - m.lo) * p; MV.e = p; return; }
    switch (m.name) {
      case 'cruise':
        MV.k = 1 + Math.min(0.1, m.maxBoost - 1) * Math.sin(TAU * u); MV.e = 0.4; return;
      case 'wave':
        // 过中线时快一点，到波峰波谷时慢一点
        MV.k = 1 + Math.min(0.15, m.maxBoost - 1) * Math.cos(2 * TAU * u); MV.e = 0.5 + 0.2 * Math.cos(2 * TAU * u); return;
      case 'leap':
        // 在弧线底部蹬一下最快，到最高点最慢。|sin| 的平均值是 2/π
        p = Math.abs(Math.sin(Math.PI * u));
        MV.k = 1 + Math.min(0.5, m.maxBoost - 1) * (Math.PI / 2) * (2 / Math.PI - p);
        MV.e = 1 - p; return;
      case 'zigzag':
        MV.k = 1; MV.e = 0.65; return;
      case 'pulse':   // 竖向喷射（水母）：水平只是匀速漂
        MV.k = 1; MV.e = pulseShape(u, m.burst); return;
      default:        // creep 等
        MV.k = 1; MV.e = 0.12;
    }
  }

  /** 动作时钟为 mt 时的竖向偏移（-1 ~ 1；负数向上）。 */
  function styleY(f, m, mt) {
    var u = frac(mt / m.period);
    switch (m.name) {
      case 'zigzag': return u < 0.5 ? 1 - 4 * u : 4 * u - 3;                       // 三角波：斜上、斜下，转折干脆
      case 'wave':   return Math.sin(TAU * u);
      case 'leap':   return 1 - 2 * Math.abs(Math.sin(Math.PI * u));               // 一个个跃起的弧线，底部是尖的
      case 'pulse':  return 1 - 2 * pulseShape(u, m.burst);                        // 收缩时向上窜，然后慢慢沉下来
      case 'scuttle':
      case 'creep':  return 0;
      default:       return Math.sin(TAU * mt / m.bobPeriod + f.phase);            // 轻微起伏，各有各的相位
    }
  }

  /** 竖向振幅（px）。 */
  function moveAmp(f, m, view) {
    if (m.name === 'zigzag') return m.slope * num(f.type.speed, 60) * view.s * f.sk * m.period / 4 + m.bob * f.r;
    return m.bob * f.r;
  }

  var YB = { base: 0, amp: 0 };

  /** 基准高度与实际可用振幅：保证 base ± amp 落在活动范围内（结果放在 YB）。 */
  function moveBand(f, view, amp) {
    var r = f.r;
    if (f.type.motion === 'crawl') { YB.base = fishBaseY(f, view, r); YB.amp = amp; return; }
    var top = bandTop(view, r), bot = bandBottom(view, r);
    if (bot <= top) { YB.base = (top + bot) / 2; YB.amp = 0; return; }
    var a = Math.min(amp, (bot - top) / 2);
    YB.base = clamp(top + f.fy * (bot - top), top + a, bot - a);
    YB.amp = a;
  }

  /** 贴底爬行的只往上颠，不会钻进沙子里。 */
  function moveYOffset(f, m, mt) {
    var y = styleY(f, m, mt);
    return f.type.motion === 'crawl' ? -Math.abs(y) : y;
  }

  /**
   * 推进一条自由游动的鱼的动作：返回这一帧的水平速度（px/s，已含 scale），并更新 f.yo / f.effort / f.pitch / f.face。
   * scale：这条鱼的时间倍率（难度 × 冰雪花 ×（大家伙）泡泡减速）。
   */
  function stepMove(f, dt, view, scale) {
    var m = f.mv, s = view.s;
    f.mt += dt * scale;
    var cyc = Math.floor(f.mt / m.period);
    if (cyc !== f.cyc) {
      f.cyc = cyc;
      // scuttle：每次停顿开始时可能掉头（只在屏幕里、且最多 3 次，保证它迟早会走出去，不会来回占着位置）
      if (m.name === 'scuttle' && !f.big && !f.visitor && f.turns < 3 && f.x > f.r * 1.5 && f.x < view.w - f.r * 1.5 && Math.random() < m.turn) {
        f.dir = -f.dir;
        f.turns++;
      }
    }
    styleK(m, frac(f.mt / m.period));
    var v0 = num(f.type.speed, 60) * s * f.sk;
    var speed = v0 * scale * MV.k;
    f.k = MV.k;
    f.effort = MV.e;
    f.vavg = v0 * scale;

    moveBand(f, view, moveAmp(f, m, view));
    var yo = moveYOffset(f, m, f.mt) * YB.amp;
    if (m.pitch && dt > 0) {
      var target = clamp(Math.atan2((yo - f.yo) / dt, Math.max(speed, 20 * s)) * 0.8, -0.5, 0.5);
      f.pitch += (target - f.pitch) * Math.min(1, dt * 12);
    }
    f.yo = yo;
    f.ybase = YB.base;
    return speed;
  }

  /** 预测 T 秒后这条鱼在哪里（泡泡的提前量用）。结果放在 PRED。 */
  var PRED = { x: 0, y: 0 };
  function predictFish(world, f, T, view) {
    if (f.sch) {
      // 鱼群成员：跟着领头的位移走
      var L = f.sch.lead;
      predictFish(world, L, T, view);
      PRED.x = f.x + (PRED.x - L.x);
      PRED.y = f.y + (PRED.y - L.y);
      return;
    }
    if (f.gi >= 0 && world.gather) {
      // 聚集中：朝自己在聚集点的位置去 / 跟着它慢慢转
      gatherTarget(world, f, view, T);
      var gx = GT.x - f.x, gyy = GT.y - f.y, gd = Math.sqrt(gx * gx + gyy * gyy), reach = gatherSpeed(world, f, view, gd) * T;
      var gk = gd > reach && gd > 0 ? reach / gd : 1;
      PRED.x = f.x + gx * gk;
      PRED.y = f.y + gyy * gk;
      return;
    }
    var m = f.mv;
    var scale = world.spd * (f.big ? (1 - 0.45 * f.merged / f.need) : 1);
    PRED.x = f.x + f.dir * num(f.vavg, 0) * (0.5 + 0.5 * num(f.k, 1)) * T * (f.scare > 0 ? num(cfg().SCARE_SPEED, 1.8) : 1);
    moveBand(f, view, moveAmp(f, m, view));
    PRED.y = YB.base + moveYOffset(f, m, f.mt + T * scale) * YB.amp + (f.rise > 0 ? f.rise : 0) + (f.cy || 0) + (f.yfix || 0);
  }

  function initMove(f) {
    f.mv = buildMove(f.type);
    f.mt = rand(0, f.mv.period * 8);   // 随机相位
    f.cyc = Math.floor(f.mt / f.mv.period);
    f.turns = 0;
    f.yo = 0; f.ybase = 0; f.k = 1; f.vavg = 0;
    f.effort = 0; f.pitch = 0;
    f.face = f.mv.back ? -f.dir : f.dir;
    f.opts = { effort: 0 };            // 传给 Art.drawFish 的 opts（复用）
  }

  /* ───────────── 朋友的小请求（v16）：帮孩子遇到、找到要抓的生物 ───────────── */

  var RQ_GROUP = {};

  function reqCfg() {
    var R = cfg().REQUESTS;
    return R && typeof R === 'object' ? R : null;
  }

  /** 正在进行（还没数够）的请求；没有则 null。 */
  function activeRequest() {
    var st = Game.state, rq = st && st.request;
    return rq && !(rq.done > 0) && rq.got < rq.need && reqCfg() ? rq : null;
  }

  function groupOf(hex) {
    if (typeof hex !== 'string') return null;
    if (Object.prototype.hasOwnProperty.call(RQ_GROUP, hex)) return RQ_GROUP[hex];
    var g = null;
    try { if (typeof Game.colorGroup === 'function') g = Game.colorGroup(hex) || null; } catch (err) { warnOnce('colorGroup', err); }
    RQ_GROUP[hex] = g;
    return g;
  }

  /** 这种生物的第 variant 套配色（0 = 原色）属于哪个颜色组。 */
  function typeGroup(type, variant) {
    var vs = type.variants;
    if (variant > 0 && Array.isArray(vs) && vs[variant - 1] && typeof vs[variant - 1].color === 'string') return groupOf(vs[variant - 1].color);
    return groupOf(type.color);
  }

  /** 这种生物（不看具体哪一只的配色）会不会符合请求：color 只看原色（生成权重用）。 */
  function reqTypeMatch(rq, type) {
    if (rq.kind === 'type') return type.id === rq.type;
    if (rq.kind === 'color') return typeGroup(type, 0) === rq.color;
    if (rq.kind === 'size') return rq.size === 'big' ? !!type.big : (!type.big && num(type.size, 99) <= num(reqCfg().smallSize, 40));
    return false;
  }

  /** 这一只符不符合请求（color 按它身上的皮肤）。 */
  function reqFishMatch(rq, f) {
    if (rq.kind === 'color') return typeGroup(f.type, f.variant | 0) === rq.color;
    return reqTypeMatch(rq, f.type);
  }

  /** 哪一套配色符合请求的颜色：0 = 原色，k = 第 k 套变体，-1 = 都不符合。 */
  function reqVariant(rq, type) {
    if (typeGroup(type, 0) === rq.color) return 0;
    var vs = type.variants, list = [];
    for (var i = 0; Array.isArray(vs) && i < vs.length; i++) if (typeGroup(type, i + 1) === rq.color) list.push(i + 1);
    return list.length ? pick(list) : -1;
  }

  /** 屏幕上 ensureEvery 秒都没有符合的自由生物：主动游进来一只。 */
  function updateRequest(world, dt, view) {
    var rq = activeRequest();
    if (!rq) { world.rq = null; return; }
    var R = reqCfg(), every = Math.max(1, num(R.ensureEvery, 8)), i, f;
    if (world.rq !== rq) { world.rq = rq; world.rqT = Math.max(0, every - 2); }   // 新请求：没有的话很快就来一只
    if (!playing()) return;
    for (i = 0; i < world.fishes.length; i++) {
      f = world.fishes[i];
      if (f.state === 'swim' && !(f.flee > 0) && reqFishMatch(rq, f)) { world.rqT = 0; return; }
    }
    world.rqT += dt;
    if (world.rqT < every) return;

    var all = allTypes(), types = [], ty;
    if (rq.kind === 'size' && rq.size === 'big') {
      if (!bigRoom(world)) return;                       // 遵守大家伙同屏上限：等下一次能出场的时候
      for (i = 0; i < all.length; i++) { ty = all[i]; if (ty && ty.big && !ty.legend && num(ty.weight, 1) > 0 && unlocked(ty)) types.push(ty); }
      if (!types.length) { world.rqT = 0; return; }
      if (spawnBigFish(world, view, weightedType(types, 1), false)) { world.rqT = 0; world.bigTimer = Math.max(num(world.bigTimer, 0), num(cfg().BIG_INTERVAL, 20)); }
      return;
    }
    for (i = 0; i < all.length; i++) {
      ty = all[i];
      if (!ty || ty.big || ty.legend || !unlocked(ty)) continue;
      if (rq.kind === 'color' ? reqVariant(rq, ty) >= 0 : reqTypeMatch(rq, ty)) types.push(ty);
    }
    world.rqT = 0;
    if (!types.length) return;
    ty = weightedType(types, 1);
    f = spawnFish(world, view, false, { type: ty, dir: Math.random() < 0.5 ? 1 : -1 });
    if (!f) return;
    f.shiny = false;
    if (rq.kind === 'color') { f.variant = Math.max(0, reqVariant(rq, ty)); setSkin(f); }
  }

  var REQ_HEART = 0.62;         // 目标头顶小爱心的不透明度

  /** 符合请求的自由生物头顶：一个小小的、缓慢上下浮动的半透明爱心（不闪；安静模式照常）。 */
  function drawRequestHearts(ctx, world, view, t) {
    var rq = activeRequest();
    if (!rq || !playing()) return;
    var s = view.s;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (f.state !== 'swim' || f.flee > 0 || f.hideT > 0 || !reqFishMatch(rq, f)) continue;
      if (f.x < -f.r || f.x > view.w + f.r) continue;
      var hr = clamp(f.r * 0.3, 11 * s, 22 * s);
      var top = f.big ? f.r * 0.62 : f.r * 1.05;
      art('drawHeart', ctx, f.x, f.y - top - hr * 1.3 + Math.sin(t * 2.1 + num(f.phase, 0)) * 4 * s, hr, REQ_HEART);
    }
  }

  /* ───────────── 鱼 ───────────── */

  /** 按 weight 加权随机。big=false 只在普通鱼里选，big=true 只在大家伙里选（尽量避开 avoidId）。 */
  function pickType(big, avoidId, rareOnly) {
    var all = cfg().FISH_TYPES;
    if (!all || !all.length) return null;
    var types = [], i;
    for (i = 0; i < all.length; i++) {
      if (!all[i] || !!all[i].big !== !!big) continue;
      if (big && !(num(all[i].weight, 1) > 0)) continue;
      if (rareOnly && !all[i].rare) continue;
      if (!unlocked(all[i])) continue;   // 只生成当前关已解锁的生物
      types.push(all[i]);
    }
    if (big && types.length > 1 && avoidId !== undefined && avoidId !== null) {
      var rest = [];
      for (i = 0; i < types.length; i++) if (types[i].id !== avoidId) rest.push(types[i]);
      if (rest.length) types = rest;
    }
    if (!types.length) return null;
    var rareMul = Math.max(0, num(level().rare, 1)), total = 0;   // 稀有生物的权重随关卡提高
    // v16：有请求时，符合条件的生物更容易出现
    var rq = activeRequest(), boost = rq ? Math.max(1, num(reqCfg().spawnBoost, 1)) : 1;
    var wOf = function (ty) { return Math.max(0, num(ty.weight, 1)) * (ty.rare ? rareMul : 1) * (rq && boost > 1 && reqTypeMatch(rq, ty) ? boost : 1); };
    for (i = 0; i < types.length; i++) total += wOf(types[i]);
    if (total <= 0) return types[0];
    var roll = Math.random() * total;
    for (i = 0; i < types.length; i++) {
      roll -= wOf(types[i]);
      if (roll <= 0) return types[i];
    }
    return types[types.length - 1];
  }

  /** opts（小鱼饵用）：{ type, dir, lag } —— 指定种类、从哪一侧游入、离屏幕边缘多远排队。 */
  function spawnFish(world, view, onScreen, opts) {
    var type = (opts && opts.type) || pickType(false);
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
      hop: HOP_TIME,    // < HOP_TIME 时正在（或即将）开心地跳一下
      boost: 0,         // 非 0：被小鱼饵引来，进屏之前加速游
      x: 0, y: 0, r: 0,
      // caught 状态用
      ct: 0, bubbleR: 0, ox: 0, oy: 0, tilt: 0
    };
    dress(f);           // v14：配色 / 闪亮

    // 尽量别和已有的鱼挤在同一高度
    if (motion !== 'crawl') {
      for (var tries = 0; tries < 4; tries++) {
        var crowded = false;
        for (var i = 0; i < world.fishes.length; i++) {
          var o = world.fishes[i];
          if (o.state === 'swim' && !o.big && o.type.motion !== 'crawl' && Math.abs(o.fy - f.fy) < 0.12) { crowded = true; break; }
        }
        if (!crowded) break;
        f.fy = Math.random();
      }
    }

    var r = (f.r = fishRadius(f, view));
    if (opts) {
      // 小鱼饵：从指定的一侧排着队快快游进来
      if (opts.dir) f.dir = opts.dir;
      f.x = f.dir > 0 ? -r * 2 - num(opts.lag, 0) : view.w + r * 2 + num(opts.lag, 0);
      f.boost = 1;
    } else if (onScreen) {
      f.x = rand(0.12, 0.88) * view.w;
    } else if (motion === 'float' && Math.random() < 0.5) {
      // 从底部慢慢浮上来
      f.x = rand(0.15, 0.85) * view.w;
      f.rise = Math.max(0, view.h + r * 1.5 - fishBaseY(f, view, r));
    } else {
      f.x = f.dir > 0 ? -r * 2 : view.w + r * 2;
    }
    initMove(f);
    moveBand(f, view, moveAmp(f, f.mv, view));
    f.yo = moveYOffset(f, f.mv, f.mt) * YB.amp;
    f.ybase = YB.base;
    f.y = f.ybase + f.yo + f.rise;
    world.fishes.push(f);
    return f;
  }

  function updateFish(world, f, dt, view) {
    var s = view.s;
    f.age += dt;
    var oldR = f.r;
    f.r = fishRadius(f, view);
    if (f.wt < WRAP_TIME) f.wt += dt;
    if (f.flash > 0) f.flash = Math.max(0, f.flash - dt / 0.22);
    if (f.big) return updateBigFish(world, f, dt, view, oldR);
    if (f.visitor && f.state === 'swim' && onScreenX(f, view)) {
      // v17：客人身边偶尔冒一两颗小星星
      f.vst = num(f.vst, 0.4) - dt;
      if (f.vst <= 0) {
        f.vst = rand(0.5, 1.1);
        var va = rand(0, TAU);
        addParticle(world, { kind: 'sparkle', x: f.x + Math.cos(va) * f.r * 1.1, y: f.y + Math.sin(va) * f.r * 0.9, vx: 0, vy: -rand(14, 30) * s, g: 0, r: rand(7, 11) * s, color: pick(SPARKLE_COLORS), age: 0, life: rand(0.5, 0.8) });
      }
    }

    if (f.state === 'caught') {
      if (f.fz > 0) { f.fz -= dt; return true; }   // v14：捕获定格（只有它和它的泡泡停一下，世界照常）
      // 被泡泡包着，轻轻摇晃着向上飘
      f.ct += dt;
      if (f.pk && f.pk.lead !== f) {              // 一泡多鱼：其他成员跟着领头的大泡泡一起飘
        packFollow(f, dt);
        f.tilt = f.pk.lead.tilt;
        return !f.pk.gone;
      }
      var up = Math.max(190 * s, view.h / 3.2) * Math.min(1, 0.25 + f.ct * 1.2);
      f.y -= up * dt;
      f.x += Math.cos(f.ct * 4.2) * 26 * s * dt;
      f.tilt = Math.sin(f.ct * 4.2) * 0.16;
      var k = Math.min(1, dt * 10);
      if (f.pk) {
        packBubble(f, k);
        if (f.y + f.oy > -f.bubbleR * 1.2) return true;
        f.pk.gone = true;
        return false;
      }
      f.bubbleR += (f.r * 1.4 - f.bubbleR) * k;
      f.ox -= f.ox * k;
      f.oy -= f.oy * k;
      return f.y > -f.bubbleR * 1.5 - f.r;
    }

    if (f.state === 'struggle') return updateStruggle(world, f, dt, view);
    if (f.state === 'eaten') return updateEaten(f, dt);
    if (f.sch) return updateMember(world, f, dt, view);       // 鱼群成员跟着领头走（v12）

    var speed = stepMove(f, dt, view, world.spd);   // 按各自的游动方式（v8）
    if (f.slow) speed *= f.slow;                    // "稀有现身"的那一只：慢一点
    if (f.type.predator && !f.visitor) speed = predStep(world, f, dt, view, speed);   // 大鱼吃小鱼（v12）；客人不捕食
    if (f.yfix) {                                   // 刚离开鱼群 / 刚被救出来：慢慢回到自己的路线上
      f.yfix *= Math.max(0, 1 - dt * 0.9);
      if (Math.abs(f.yfix) < 0.5) f.yfix = 0;
    }
    if (f.scare > 0) {                              // 受惊（v11）：加速游一阵
      speed *= num(cfg().SCARE_SPEED, 1.8);
      f.scare -= dt;
      f.effort = 1;
    }
    if (f.shiver > 0) f.shiver -= dt;
    if (f.hideT > 0) f.hideT -= dt;
    if (f.flee > 0) {
      // 刚刺破泡泡：得意地快快溜走一小段，这期间包不住
      // v13：不管它的游动方式这会儿是不是正好在"停顿"，都是干脆地一下冲出去
      speed = Math.max(speed, num(f.vavg, speed)) * (1 + 2.2 * Math.min(1, f.flee / FLEE_TIME));
      f.flee -= dt;
      f.effort = 1;
    }
    if (f.boost) {
      // 被小鱼饵引来的：还在屏幕外时快快游进来，进屏后恢复正常速度
      if (f.x > f.r && f.x < view.w - f.r) f.boost = 0;
      else speed = Math.max(speed * 3, 260 * s * world.freezeK);
    }
    if (world.gather && gatherable(f, view)) gatherStep(world, f, dt, view);   // v13：被聚集点吸过去
    else {
      if (f.gi >= 0) gatherLeave(f);
      f.x += f.dir * speed * dt;
    }
    if (f.rise > 0) f.rise = Math.max(0, f.rise - Math.max(speed * 1.6, 70 * s) * dt);

    f.y = f.ybase + f.yo + f.rise + (f.cy || 0) + (f.yfix || 0) + (f.gy || 0);
    f.face = f.mv.back ? -f.dir : f.dir;   // 朝向跟随实际运动方向；backflick 是倒着弹，朝向相反
    if (f.shiny && !f.shinyIn && f.x > f.r && f.x < view.w - f.r) { f.shinyIn = true; playSound('shiny'); }   // v14：闪亮朋友游进来了

    // 大家伙被捕获时，附近的小鱼开心地跳一下
    if (f.hop < HOP_TIME) {
      f.hop += dt;
      if (f.hop > 0 && f.hop < HOP_TIME) f.y -= Math.sin(f.hop / HOP_TIME * Math.PI) * 34 * s;
    }

    // 稀有鱼的闪光拖尾
    if (f.type.rare) {
      f.trail -= dt;
      if (f.trail <= 0) {
        f.trail = f.evRare ? 0.025 : 0.05;   // "稀有现身"的拖尾更密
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

  /** 自由游动的普通鱼数量（大家伙不占名额）。 */
  function countSwimming(world) {
    var n = 0;
    for (var i = 0; i < world.fishes.length; i++) if ((world.fishes[i].state === 'swim' || world.fishes[i].state === 'struggle') && !world.fishes[i].big && !world.fishes[i].sch) n++;   // 鱼群不占名额
    return n;
  }

  /* ───────────── 大家伙（big:true）：多个泡泡逐渐合成大泡泡 ───────────── */

  function countBig(world) {
    var n = 0;
    for (var i = 0; i < world.fishes.length; i++) if (world.fishes[i].big && world.fishes[i].state === 'swim') n++;
    return n;
  }

  /** 契约公式：融合 k 个后泡泡半径 = r * lerp(BIG_BUBBLE_MIN, BIG_BUBBLE_FULL, k / bubbles)。 */
  function bigTarget(f) {
    var lo = num(cfg().BIG_BUBBLE_MIN, 0.5), hi = num(cfg().BIG_BUBBLE_FULL, 1.5);
    return f.r * (lo + (hi - lo) * clamp(f.merged / f.need, 0, 1));
  }

  function spawnBigFish(world, view, forced, quiet) {
    var type = forced || pickType(true, world.lastBigId);
    if (!type) return null;
    var f = {
      type: type,
      big: true,
      state: 'swim',
      need: clamp(Math.round(num(type.bubbles, 3) + num(diff().bigBubbles, 0)), 2, 9),   // 出场时按当前难度确定
      merged: 0,
      bR: 0, bV: 0, bT: 0,     // 身上泡泡的实际半径 / 弹簧速度 / 目标半径
      mergeT: 99,              // 距上次融合过了多久（进度图标弹跳用）
      idleT: 0,                // 在屏幕里却没被点到的时长（引导用）
      rk: 1, sk: 1,
      dir: Math.random() < 0.5 ? 1 : -1,
      fy: rand(0.35, 0.65),    // 中部安全区域
      phase: rand(0, TAU),
      age: 0, rise: 0, trail: 0, hop: HOP_TIME,
      x: 0, y: 0, r: 0,
      ct: 0, bubbleR: 0, ox: 0, oy: 0, tilt: 0
    };
    dress(f);
    // 语音提示：「大家伙来啦！多吐几个泡泡，把它包起来！」（等它游进屏幕再说）
    try { if (!quiet && Game.Audio && typeof Game.Audio.say === 'function') Game.Audio.say('ui.big', { priority: 1, delay: 1.5 }); } catch (err) { warnOnce('Audio.say', err); }
    var r = (f.r = fishRadius(f, view));
    f.x = f.dir > 0 ? -r * 2.4 : view.w + r * 2.4;
    initMove(f);
    moveBand(f, view, moveAmp(f, f.mv, view));
    f.yo = moveYOffset(f, f.mv, f.mt) * YB.amp;
    f.ybase = YB.base;
    f.y = f.ybase + f.yo;
    world.lastBigId = type.id;
    world.fishes.push(f);
    return f;
  }

  /** 大家伙单独调度：只在 play 场景累计时间；同屏不超过 BIG_MAX_ON_SCREEN。 */
  function updateBigSpawn(world, dt, view) {
    var st = Game.state;
    var scene = st ? st.scene : 'play';
    if (world.bigTimer === null) world.bigTimer = Math.max(0, num(cfg().BIG_FIRST_DELAY, 10));
    if (scene !== 'play' || (st && st.restReminder)) return;
    world.bigTimer = Math.max(0, world.bigTimer - dt);
    if (world.bigTimer > 0) return;
    if (countBig(world) >= Math.max(0, Math.round(num(cfg().BIG_MAX_ON_SCREEN, 1)))) return;
    if (spawnBigFish(world, view)) world.bigTimer = Math.max(0, num(cfg().BIG_INTERVAL, 20));
  }

  function bigGone(world) {
    world.bigTimer = Math.max(0, num(cfg().BIG_INTERVAL, 20));
  }

  function updateBigFish(world, f, dt, view, oldR) {
    var s = view.s, w = view.w;
    if (oldR > 0 && oldR !== f.r) f.bR *= f.r / oldR;   // resize：泡泡跟着鱼一起缩放
    f.mergeT += dt;

    // 泡泡半径：欠阻尼弹簧追目标，融合瞬间"咕咚"弹一下
    if (f.merged > 0) {
      f.bT = bigTarget(f);
      f.bV += ((f.bT - f.bR) * 200 - f.bV * 11) * dt;
      f.bR += f.bV * dt;
      if (f.bR < 1) { f.bR = 1; f.bV = 0; }
    }

    if (f.state === 'caught') {
      if (f.fz > 0) { f.fz -= dt; f.bubbleR = f.bR; return true; }   // v14：捕获定格
      // 完全包住：先停留并轻轻转一下，再带着大泡泡缓缓上浮
      f.ct += dt;
      if (f.ct < BIG_HOLD) {
        f.tilt = Math.sin(f.ct / BIG_HOLD * TAU) * 0.2;
      } else {
        var u = f.ct - BIG_HOLD;
        f.y -= Math.max(110 * s, view.h / 5.5) * Math.min(1, 0.15 + u * 0.8) * dt;
        f.x += Math.cos(u * 2.4) * 14 * s * dt;
        f.tilt = Math.sin(u * 2.4) * 0.1;
      }
      f.bubbleR = f.bR;
      return f.y > -f.bR - f.r;
    }

    updateBigPop(world, f, dt, view);

    // 身上已有泡泡 → 到边缘掉头，绝不游出去（进度永不作废）
    var sf = safeOf(view), sl = sf.left, sr = sf.right;
    var margin = Math.min(f.r, (w - sl - sr) * 0.35);
    if (f.merged > 0) {
      if (f.x < sl + margin) f.dir = 1;
      else if (f.x > w - sr - margin) f.dir = -1;
    }

    // 泡泡越大游得越慢（但不停）；身体还在屏幕外时快一些，别让孩子干等
    // 动作本身按它自己的游动方式（v8），整体随泡泡减速等比例放慢
    var speed = stepMove(f, dt, view, world.spd * (1 - 0.45 * f.merged / f.need));
    var out = Math.max(sl + margin - f.x, f.x - (w - sr - margin), 0) / (2 * f.r);
    speed *= 1 + 2.5 * clamp(out, 0, 1);
    if (f.type.predator) speed = predStep(world, f, dt, view, speed);   // 大家伙也会追小鱼（v12）
    f.x += f.dir * speed * dt;
    f.y = f.ybase + f.yo + (f.cy || 0);
    f.face = f.mv.back ? -f.dir : f.dir;

    if (f.x > sl && f.x < w - sr) f.idleT += dt; else f.idleT = 0;

    var m = f.r * 2.6;
    if (f.merged === 0 && (f.dir > 0 ? f.x > w + m : f.x < -m)) { bigGone(world); return false; }
    return true;
  }

  /** 一个泡泡融合进大家伙身上的泡泡。融合满则捕获。 */
  function mergeInto(world, b, f, view, count) {
    var s = view.s;
    var first = f.merged === 0;   // 第一个泡泡（每次从 0 层重新开始也算）：触发 wrap 反应
    if (first) { f.bR = Math.max(b.r * 0.6, f.r * 0.2); f.bV = 0; }
    var giant = fx('giant');   // 超级泡泡：一次算 mergeCount 个（不超过 need）
    f.merged = Math.min(f.need, f.merged + (count > 0 ? count : (giant ? Math.max(1, Math.round(num(giant.mergeCount, 2))) : 1)));
    f.bT = bigTarget(f);
    f.bV += f.r * 1.8;            // "咕咚"长大一圈
    f.mergeT = 0;
    f.idleT = 0;
    f.popT = 0;                   // 有新泡泡融合：掉层计时重置
    f.warn = 0;
    if (f.pd && f.pd.st !== 'idle') endHunt(f, 2);   // v12：泡泡打到大型捕食者身上，打断这次捕食
    if (first) triggerReact(world, f, 'wrap', view);
    if (world.hintFish === f) world.hintFish = null;

    // 融合点：小泡泡 + 闪光
    var dx = b.x - f.x, dy = b.y - f.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    var reach = Math.min(d, Math.max(f.bT, f.r * 0.5));
    var px = f.x + dx / d * reach, py = f.y + dy / d * reach;
    for (var i = 0; i < 7; i++) {
      var a = rand(0, TAU), v = rand(60, 190) * s;
      addParticle(world, {
        kind: 'bub', x: px, y: py,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * s, g: -220 * s,
        r: rand(5, 11) * s, color: '#ffffff',
        age: 0, life: rand(0.5, 0.9)
      });
    }
    burstSparkles(world, px, py, 8, view, 230);
    playSound('merge', { progress: f.merged / f.need });

    if (f.merged >= f.need) captureBig(world, f, view);
  }

  function captureBig(world, f, view) {
    f.state = 'caught';
    f.ct = 0;
    f.ox = 0; f.oy = 0;
    f.bubbleR = f.bR;
    if (world.hintFish === f) world.hintFish = null;
    bigGone(world);
    var stars = bigCatchFx(world, f, view);
    if (f.pd) endHunt(f);
    f.fz = 0.12;                            // v14：捕获定格 + 白光一闪
    f.flash = 1;
    giveStars(stars, notifyCatch(f));       //      得的星由这串流星带去计数器
    startRescue(world, f);                  // v12：肚子里的小鱼得救
    triggerReact(world, f, 'catch', view);
  }

  /** 捕获大家伙时的世界内特效：冲击波光环、彩虹闪光、小烟花、流星般的一串星星、小鱼跳一下、轻微晃动。 */
  function bigCatchFx(world, f, view) {
    var s = view.s, i, a, v;
    var ringColors = ['#ffffff', '#fff36d', '#ff9ecb', '#8fe3ff'];
    var far = Math.max(view.w, view.h);
    for (i = 0; i < 4; i++) {
      addParticle(world, {
        kind: 'ring', x: f.x, y: f.y,
        r0: f.r * 0.8, r1: Math.min(far, f.r * (2.4 + i * 0.9)),
        lw: Math.max(3, (12 - i * 2) * s), color: ringColors[i],
        age: -i * 0.14, life: 0.95
      });
    }
    for (i = 0; i < 56; i++) {
      a = rand(0, TAU); v = rand(0.35, 1) * 640 * s;
      addParticle(world, {
        kind: 'sparkle', x: f.x + Math.cos(a) * f.r * 0.5, y: f.y + Math.sin(a) * f.r * 0.5,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 90 * s,
        r: rand(8, 17) * s, color: pick(RAINBOW_COLORS),
        age: 0, life: rand(0.7, 1.3)
      });
    }
    for (i = 0; i < 5; i++) {
      world.timers.push({
        t: 0.25 + i * 0.24,
        // 位置存成屏幕比例，等待期间 resize 也不会跑偏
        fx: clamp(f.x + rand(-1, 1) * f.r * 2.4, 50 * s, view.w - 50 * s) / view.w,
        fy: clamp(f.y + rand(-1.7, 0.5) * f.r, 70 * s, Math.max(80 * s, view.h - 220 * s)) / view.h
      });
    }
    // 星星分批出发，像一串流星
    var n = clamp(Math.round(num(f.type.stars, 10)) * (fx('double') ? 2 : 1), 1, 24), stars = [];
    for (i = 0; i < n; i++) {
      a = rand(0, TAU);
      var sx = f.x + Math.cos(a) * f.r * rand(0.1, 0.7), sy = f.y + Math.sin(a) * f.r * rand(0.1, 0.7);
      var ca = -Math.PI / 2 + rand(-1.3, 1.3), cd = rand(140, 260) * s;
      var sp = {
        kind: 'star', trail: true, tt: 0,
        x: sx, y: sy, x0: sx, y0: sy,
        cx: sx + Math.cos(ca) * cd, cy: sy + Math.sin(ca) * cd,
        r: rand(17, 23) * s, rot: rand(0, TAU), spin: rand(-6, 6),
        age: -0.15 - i * 0.09, life: rand(1.0, 1.25), amount: 0
      };
      addParticle(world, sp);
      stars.push(sp);
    }
    // 附近的小鱼像波纹一样依次跳一下
    for (i = 0; i < world.fishes.length; i++) {
      var o = world.fishes[i];
      if (o.big || o.state !== 'swim') continue;
      var d = Math.sqrt((o.x - f.x) * (o.x - f.x) + (o.y - f.y) * (o.y - f.y));
      if (d < 620 * s) o.hop = -d / (1500 * s);
    }
    world.shake = 0.3;
    return stars;
  }

  function firework(world, x, y, view) {
    var s = view.s, color = pick(RAINBOW_COLORS), n = 16, v = rand(210, 300) * s, a0 = rand(0, TAU);
    for (var i = 0; i < n; i++) {
      var a = a0 + i / n * TAU;
      addParticle(world, {
        kind: 'sparkle', x: x, y: y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 150 * s,
        r: rand(8, 13) * s, color: i % 4 === 0 ? '#ffffff' : color,
        age: 0, life: rand(0.6, 0.9)
      });
    }
    addParticle(world, { kind: 'ring', x: x, y: y, r0: 6 * s, r1: 90 * s, lw: Math.max(2, 5 * s), color: color, age: 0, life: 0.5 });
  }

  function updateTimers(world, dt, view) {
    var ts = world.timers, w = 0;
    for (var i = 0; i < ts.length; i++) {
      ts[i].t -= dt;
      if (ts[i].t <= 0) firework(world, ts[i].fx * view.w, ts[i].fy * view.h, view);
      else ts[w++] = ts[i];
    }
    ts.length = w;
    if (world.shake > 0) world.shake = Math.max(0, world.shake - dt);
  }

  /* ───────────── 粒子 ───────────── */

  /** 加入粒子；到达上限时原地复用最旧的闪光粒子（星星尽量保留），数组长度永不超过 MAX_PARTICLES。 */
  function addParticle(world, p) {
    var ps = world.particles;
    // v15 安静海洋：装饰性的粒子（闪光 / 拖尾 / 墨团）隔一个丢一个；星星、圆环、爱心、文字、小泡泡照常
    if ((p.kind === 'sparkle' || p.kind === 'dot' || p.kind === 'blob') && quiet()) {
      world.qn = !world.qn;
      if (world.qn) return;
    }
    if (ps.length < MAX_PARTICLES) { ps.push(p); return; }
    for (var i = 0; i < ps.length; i++) {
      if (ps[i].kind !== 'star') { ps[i] = p; return; }
    }
    if (p.kind === 'star') {
      if (ps[0].amount > 0) act('onStarLand', ps[0].amount);   // 被顶掉的星星：它带的数直接落袋，账不能丢
      ps[0] = p;
    }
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
    var s = view.s, out = [];
    n = clamp(Math.round(num(n, 1)), 1, 12);
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (n > 1 ? (i / (n - 1) - 0.5) * 2.2 : 0) + rand(-0.2, 0.2);
      var d = rand(70, 120) * s;
      var p = {
        kind: 'star',
        x: x, y: y, x0: x, y0: y,
        cx: x + Math.cos(a) * d * 1.6, cy: y + Math.sin(a) * d * 1.6,   // 先向上散开，再飞向左上角计数处
        r: rand(15, 20) * s, rot: rand(0, TAU), spin: rand(-5, 5),
        age: -i * 0.07, life: rand(0.85, 1.05), amount: 0
      };
      addParticle(world, p);
      out.push(p);
    }
    return out;
  }

  function updateParticles(world, dt, view) {
    var ps = world.particles, target = starTarget(view), w = 0, trails = null;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      p.age += dt;
      if (p.age >= p.life) {
        if (p.amount > 0) act('onStarLand', p.amount);   // v14：星星飞到计数器 → 这时才显示入账
        continue;
      }
      if (p.kind === 'star') {
        if (p.age > 0) {
          var u = p.age / p.life;
          var e = u * u * (3 - 2 * u), q = 1 - e;
          p.x = q * q * p.x0 + 2 * q * e * p.cx + e * e * target.x;
          p.y = q * q * p.y0 + 2 * q * e * p.cy + e * e * target.y;
          p.rot += p.spin * dt;
          if (p.trail) {
            p.tt -= dt;
            if (p.tt <= 0) { p.tt = 0.08; (trails = trails || []).push(p.x, p.y); }
          }
        }
      } else if (p.kind === 'ring') {
        // 光环只随时间扩散，位置不动
      } else {
        p.vy += p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      ps[w++] = p;
    }
    ps.length = w;
    if (trails) {
      // 流星尾巴
      for (i = 0; i < trails.length; i += 2) {
        addParticle(world, {
          kind: 'sparkle', x: trails[i], y: trails[i + 1],
          vx: rand(-20, 20) * view.s, vy: rand(-20, 20) * view.s, g: 40 * view.s,
          r: rand(6, 10) * view.s, color: pick(SPARKLE_COLORS),
          age: 0, life: 0.32
        });
      }
    }
  }

  /* ───────────── 泡泡 ───────────── */

  function flyRadius(view) { return 15 * view.s; }
  function fullRadius(view) {
    var giant = fx('giant');
    return num(cfg().BUBBLE_RADIUS, 70) * view.s * num(diff().bubble, 1) * (giant ? Math.max(1, num(giant.bubbleScale, 2)) : 1) * clamp(num(bubbleLv().size, 1), 0.2, 5);
  }

  /**
   * 与泡泡圆相交的、最近的一只自由的鱼（含大家伙；谁的中心近就算谁的）。
   * bigOnly：只看大家伙；only：只看这一只（磁铁 / 泡泡雨锁定的目标，飞行途中不被别的鱼截走）。
   */
  function findHit(world, b, bigOnly, only) {
    var hs = hitScale(), best = null, bestD = Infinity;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (!catchable(f) || (bigOnly && !f.big) || (only && f !== only)) continue;
      var dx = f.x - b.x, dy = f.y - b.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d <= b.r + f.r * hs && d < bestD) { best = f; bestD = d; }
    }
    return best;
  }

  /**
   * 泡泡膨胀 / 停留时包住谁：孩子点的是哪一只（b.aim / 磁铁和泡泡雨的 b.target / 点在大家伙身上的 aimBig）
   * 就优先包哪一只，只要泡泡碰得到它；否则按"最近的目标"。
   */
  function findCatch(world, b) {
    var want = b.target || b.aim;
    if (want && catchable(want)) {
      var f = findHit(world, b, false, want);
      if (f) return f;
    }
    if (b.aimBig) {
      var big = findHit(world, b, true);
      if (big) return big;
    }
    return findHit(world, b);
  }

  /* ───────────── 刺破泡泡（v9）：小型生物的挣扎 ───────────── */

  /** 泡泡包住了一条小型生物：会挣扎的（且凶猛度 > 0）先进入挣扎，否则直接捕获。 */
  function wrapPrep(world, f, view) {
    f.rise = 0;
    if (world.hintFish === f) world.hintFish = null;
    if (f.sch) leaveSchool(f, view);        // v12：被包住的鱼群成员离开队形
    if (f.pd) endHunt(f);                   //      泡泡打中捕食者：打断这次捕食
    if (f.hunted) f.hunted = null;          //      被包住的小鱼安全了（捕食者扑空）
    gatherLeave(f);                         // v13：被包住的不再跟着聚集点转
    triggerReact(world, f, 'wrap', view);   // v11：泡泡刚包住的那一刻（进入挣扎 / 直接捕获之前）
  }

  function capture(world, b, f, view) {
    f.bubbleR = b.r;
    f.ox = b.x - f.x;     // 泡泡从原位置平滑套到鱼身上
    f.oy = b.y - f.y;
    f.wt = 0;             // v14：包住瞬间泡泡回弹一下（只影响画面，见 shownR）
    wrapPrep(world, f, view);

    var pop = f.type.pop, fer = ferocity();
    var taps = pop ? Math.round(num(pop.taps, 0)) - (fx('giant') ? 1 : 0) : 0;   // 超级泡泡：少点一下
    if (fer > 0 && taps > 0 && !f.visitor) {     // v17：今天的客人不挣扎
      var limit = Math.max(num(cfg().POP_MIN_TIME, 1.6), num(pop.time, 3) / fer * toughness());   // 泡泡越高级越结实（v10）
      f.state = 'struggle';
      f.sg = { need: taps, done: 0, limit: limit, left: limit, bounce: 0, snd: 0.15, t: 0 };
      burstSparkles(world, f.x, f.y, 6, view, 200);
      playSound('struggle');
      notifyAction('onStruggle', f.type, f.x, f.y);
      return;
    }
    finishCapture(world, f, view);
  }

  /** 正式捕获（原流程）：开心地带着泡泡上浮，喷星星，通知 main。 */
  function finishCapture(world, f, view) {
    f.state = 'caught';
    f.sg = null;
    f.flee = 0;
    f.ct = 0;
    f.rise = 0;
    if (world.hintFish === f) world.hintFish = null;
    var stars = burstStars(world, f.x, f.y, num(f.type.stars, 1) * (fx('double') ? 2 : 1), view);   // 双倍星星：星星特效也更多
    burstSparkles(world, f.x, f.y, 10, view, 260);
    if (f.sch) leaveSchool(f, view);
    if (f.pd) endHunt(f);
    f.hunted = null;
    f.fz = 0.06;                            // v14：捕获定格（停一下）+ 白光一闪
    f.flash = 1;
    giveStars(stars, notifyCatch(f));       //      得的星由这几颗星星带去计数器
    creditSchool(world, f);                 // v12：鱼群进度
    startRescue(world, f);                  //      肚子里的小鱼得救
    triggerReact(world, f, 'catch', view);
  }

  /** 不经泡泡直接捕获（彩虹网）：自由游动或挣扎中的都行。 */
  function captureNow(world, f, view) {
    if (f.pk) { finishPack(world, f.pk, view); return; }   // 一泡多鱼里的一只：整个泡泡一起算
    if (f.state === 'swim') { f.bubbleR = f.r * 0.5; f.ox = 0; f.oy = 0; f.wt = 0; gatherLeave(f); }
    finishCapture(world, f, view);
  }

  /* ───────────── 一泡多鱼（v13） ───────────── */

  function multiCfg() {
    var M = cfg().MULTI_CATCH;
    if (!M || typeof M !== 'object') return null;
    return Math.round(num(M.max, 1)) >= 2 && num(M.fill, 0) > 0 ? M : null;
  }

  /**
   * 泡泡（按膨胀到位的大小算）除了 first 还能一起装下谁：与泡泡相交的可捕获小型生物，按离泡泡中心从近到远
   * 依次装入，直到 Σ(r²) 超过 fill × 泡泡半径² 或数量到 max。只有 first 一只时返回 null（走原来的单只流程）。
   */
  function packList(world, b, first, view) {
    var M = multiCfg();
    if (!M || first.big) return null;
    var R = fullRadius(view), hs = hitScale(), near = [], i, f;
    for (i = 0; i < world.fishes.length; i++) {
      f = world.fishes[i];
      if (f === first || f.big || !catchable(f)) continue;
      var d = Math.sqrt((f.x - b.x) * (f.x - b.x) + (f.y - b.y) * (f.y - b.y));
      if (d <= R + f.r * hs) { f.pkD = d; near.push(f); }
    }
    if (!near.length) return null;
    near.sort(function (p, q) { return p.pkD - q.pkD; });
    var lim = num(M.fill, 0.9) * R * R, max = Math.round(num(M.max, 5)), sum = first.r * first.r, out = [first];
    for (i = 0; i < near.length && sum <= lim && out.length < max; i++) {
      out.push(near[i]);
      sum += near[i].r * near[i].r;
    }
    return out.length > 1 ? out : null;
  }

  /** 泡泡中心（一泡多鱼时泡泡不在领头那只的正中）。 */
  function bubbleX(f) { return f.x + (f.pk ? -f.sx * f.r : 0); }
  function bubbleY(f) { return f.y + (f.pk ? -f.sy * f.r : 0); }

  /** 几只一起装进一个大泡泡：围成一圈错开排布；有会挣扎的就整个泡泡一起挣扎。 */
  function capturePack(world, b, list, view) {
    var lead = list[0], n = list.length, i, f, avg = 0, maxR = 0, mx = 0, my = 0;
    for (i = 0; i < n; i++) {
      f = list[i];
      avg += f.r / n;
      if (f.r > maxR) maxR = f.r;
      if (i > 0) { mx += f.x / (n - 1); my += f.y / (n - 1); }
    }
    var rho = 1.1 * avg / (2 * Math.sin(Math.PI / n));          // 相邻两只的中心距约 1.1 个身位：挤在一起但不叠成一点
    var a0 = Math.atan2(lead.y - my, lead.x - mx);               // 领头那只留在原地，其余的往它这边靠
    var g = { lead: lead, list: list, n: n, R: (rho + maxR * 1.25) / lead.r, fierce: null, gone: false, done: false };
    for (i = 0; i < n; i++) {
      f = list[i];
      f.pk = g;
      f.sx = Math.cos(a0 + i * TAU / n) * rho / lead.r;          // 槽位：相对泡泡中心，以领头的半径为单位（resize 也不变形）
      f.sy = Math.sin(a0 + i * TAU / n) * rho / lead.r;
      f.bubbleR = 0; f.ox = 0; f.oy = 0;
    }
    for (i = 1; i < n; i++) {
      f = list[i];
      f.px = f.x - (lead.x + (f.sx - lead.sx) * lead.r);         // 还没挪到位的那一段，很快缩到 0
      f.py = f.y - (lead.y + (f.sy - lead.sy) * lead.r);
    }
    lead.bubbleR = b.r;
    lead.wt = 0;
    lead.ox = b.x - lead.x;
    lead.oy = b.y - lead.y;
    for (i = 0; i < n; i++) wrapPrep(world, list[i], view);      // wrap 反应每只各自照常

    var fer = ferocity(), giant = fx('giant') ? 1 : 0, need = 0, limit = Infinity;
    for (i = 0; i < n; i++) if (list[i].visitor) fer = 0;        // v17：和今天的客人包在一起的，整泡都不挣扎
    if (fer > 0) {
      for (i = 0; i < n; i++) {
        var pop = list[i].type.pop, taps = pop ? Math.round(num(pop.taps, 0)) - giant : 0;
        if (!(taps > 0) || list[i].visitor) continue;
        if (taps > need) { need = taps; g.fierce = list[i]; }     // 点击数取最大的
        limit = Math.min(limit, Math.max(num(cfg().POP_MIN_TIME, 1.6), num(pop.time, 3) / fer * toughness()));   // 限时取最短的
      }
    }
    if (need > 0) {
      for (i = 0; i < n; i++) { list[i].state = 'struggle'; list[i].sg = null; }
      lead.sg = { need: need, done: 0, limit: limit, left: limit, bounce: 0, snd: 0.15, t: 0 };
      burstSparkles(world, bubbleX(lead), bubbleY(lead), 8, view, 220);
      playSound('struggle');
      notifyAction('onStruggle', g.fierce.type, bubbleX(lead), bubbleY(lead));
      return;
    }
    finishPack(world, g, view);
  }

  /** 整个泡泡正式捕获：每只照常 onCatch，再通知一次 onMulti 并飘一个"×N"。 */
  function finishPack(world, g, view) {
    if (g.done) return;
    g.done = true;
    var L = g.lead, n = 0, i, f;
    for (i = 0; i < g.list.length; i++) {
      f = g.list[i];
      if (f.pk !== g || f.state === 'caught' || f.out) continue;
      finishCapture(world, f, view);
      n++;
    }
    if (n < 2) return;
    var cx = bubbleX(L), cy = bubbleY(L), R = g.R * L.r, s = view.s;
    act('onMulti', n, cx, cy);
    addParticle(world, {
      kind: 'text', text: '\u00d7' + n, x: clamp(cx + R * 0.75, 30 * s, Math.max(30 * s, view.w - 40 * s)), y: Math.max(40 * s, cy - R * 0.75),
      vx: 0, vy: -70 * s, g: 0, r: Math.max(20, (30 + 4 * Math.min(n, 5)) * s), color: '#ffd84d', age: 0, life: 1.3
    });
    addParticle(world, { kind: 'ring', x: cx, y: cy, r0: R, r1: R * 1.6, lw: Math.max(3, 7 * s), color: '#fff6a8', age: 0, life: 0.45 });
  }

  /** 非领头成员：跟着领头走，待在自己的槽位上。 */
  function packFollow(f, dt) {
    var L = f.pk.lead, k = Math.min(1, dt * 10);
    f.px -= f.px * k;
    f.py -= f.py * k;
    f.x = L.x + (f.sx - L.sx) * L.r + f.px;
    f.y = L.y + (f.sy - L.sy) * L.r + f.py;
  }

  /** 领头身上的大泡泡：半径和偏移慢慢到位。 */
  function packBubble(f, k) {
    var g = f.pk;
    f.bubbleR += (g.R * f.r - f.bubbleR) * k;
    f.ox += (-f.sx * f.r - f.ox) * k;
    f.oy += (-f.sy * f.r - f.oy) * k;
  }

  /** 超时：整个泡泡破掉，全部逃走（onEscape 每只各一次，escape 反应只触发最凶的那一只的）。 */
  function escapePack(world, g, view) {
    var L = g.lead, cx = L.x + L.ox, cy = L.y + L.oy, i, f;
    popFx(world, cx, cy, Math.max(L.bubbleR, L.r), view, 14);
    for (i = 0; i < g.list.length; i++) {
      f = g.list[i];
      if (f.pk !== g || f.state !== 'struggle') continue;
      moveBand(f, view, moveAmp(f, f.mv, view));
      f.yfix = f.y - (YB.base + moveYOffset(f, f.mv, f.mt) * YB.amp);   // 从槽位上原地游走，不跳回原来的高度
      f.pk = null;
      setFree(world, f, view, f === g.fierce);
    }
  }

  function updateStruggle(world, f, dt, view) {
    var sg = f.sg, s = view.s;
    if (f.pk && f.pk.lead !== f) {            // 一泡多鱼里的其他成员：跟着领头，计时都在领头身上
      if (f.pk.lead.out || f.pk.lead.state !== 'struggle') { f.pk = null; f.state = 'swim'; return true; }   // 兜底：不该发生
      packFollow(f, dt);
      f.effort = 1;
      return true;
    }
    // 位置不动（动作时钟停住），只是按当前屏幕重算高度，resize 也不会跑偏
    moveBand(f, view, moveAmp(f, f.mv, view));
    f.ybase = YB.base;
    f.yo = moveYOffset(f, f.mv, f.mt) * YB.amp;
    f.y = f.ybase + f.yo + (f.yfix || 0);
    f.effort = 1;

    var k = Math.min(1, dt * 10);
    if (f.pk) packBubble(f, k);
    else {
      f.bubbleR += (f.r * 1.4 - f.bubbleR) * k;
      f.ox -= f.ox * k;
      f.oy -= f.oy * k;
    }
    sg.bounce = Math.max(0, sg.bounce - dt * 3.5);
    sg.t += dt;

    if (fx('shield')) {                                                  // 泡泡护盾：挣扎中的立即捕获
      if (f.pk) finishPack(world, f.pk, view); else finishCapture(world, f, view);
      return true;
    }
    if (!playing()) return true;

    sg.left -= dt;
    sg.snd -= dt;
    if (sg.snd <= 0) { sg.snd = 0.55; playSound('struggle'); }
    if (sg.left <= 0) escapeBubble(world, f, view);
    return true;
  }

  /** 点了一下挣扎中的泡泡：加固一层；点够了就正式捕获。 */
  function secureTap(world, f, view) {
    var sg = f.sg;
    sg.done++;
    sg.bounce = 1;
    sg.left = Math.min(sg.limit, sg.left + sg.limit * SECURE_REFILL);   // 每加固一下，回一部分时间
    playSound('secure', { progress: clamp(sg.done / sg.need, 0, 1) });
    var bx = f.x + (f.pk ? f.ox : 0), by = f.y + (f.pk ? f.oy : 0);
    burstSparkles(world, bx, by, 5, view, 180);
    addParticle(world, { kind: 'ring', x: bx, y: by, r0: f.bubbleR, r1: f.bubbleR * 1.5, lw: Math.max(2, 5 * view.s), color: '#ffffff', age: 0, life: 0.35 });
    if (sg.done >= sg.need) { if (f.pk) finishPack(world, f.pk, view); else finishCapture(world, f, view); }
  }

  /** 超时：泡泡被刺破，生物得意地溜走（约 2 秒内包不住），没有任何惩罚。 */
  function escapeBubble(world, f, view) {
    if (f.pk) { escapePack(world, f.pk, view); return; }
    popFx(world, f.x, f.y, f.bubbleR, view, 10);
    setFree(world, f, view, true);
  }

  /** 泡泡破掉的碎泡特效 + 音效。 */
  function popFx(world, x, y, R, view, n) {
    var s = view.s, i, a, v;
    for (i = 0; i < n; i++) {
      a = rand(0, TAU); v = rand(90, 260) * s;
      addParticle(world, {
        kind: 'bub', x: x + Math.cos(a) * R * 0.8, y: y + Math.sin(a) * R * 0.8,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40 * s, g: -200 * s,
        r: rand(6, 13) * s, color: '#ffffff', age: 0, life: rand(0.5, 0.9)
      });
    }
    burstSparkles(world, x, y, 8, view, 240);
    playSound('escape');
  }

  /** 恢复自由、马上冲走。 */
  function setFree(world, f, view, react) {
    f.state = 'swim';
    f.sg = null;
    f.flee = FLEE_TIME;
    f.bubbleR = 0; f.ox = 0; f.oy = 0;
    f.rainMark = false;
    notifyAction('onEscape', f.type, f.x, f.y);
    if (react) triggerReact(world, f, 'escape', view);
  }

  /** 点击处是否落在某个挣扎泡泡的（宽松）范围内；返回最近的那只。 */
  function struggleAt(world, x, y, view) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (f.state !== 'struggle' || !f.sg) continue;
      var cx = f.x + (f.pk ? f.ox : 0), cy = f.y + (f.pk ? f.oy : 0);
      var d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
      var reach = Math.max(f.bubbleR, f.r * 1.4) * STRUGGLE_TAP + 14 * view.s;
      if (d <= reach && d < bestD) { best = f; bestD = d; }
    }
    return best;
  }

  /* ───────────── 刺破泡泡（v9）：大家伙掉层 ───────────── */

  function updateBigPop(world, f, dt, view) {
    var pop = f.type.pop, fer = f.merged > 0 && pop && num(pop.idle, 0) > 0 ? ferocity() : 0;
    if (!(fer > 0)) { f.popT = 0; f.warn = 0; return; }
    if (!playing()) return;
    var limit = Math.max(num(cfg().POP_MIN_TIME, 1.6), pop.idle / fer * toughness());
    f.popT += dt;
    f.warn = clamp(1 - (limit - f.popT) / BIG_WARN_TIME, 0, 1);   // 掉层前 1 秒：泡泡抖动 + 裂纹
    if (f.popT < limit) return;

    // 挣破一层
    f.merged -= 1;
    f.popT = 0;
    f.warn = 0;
    f.bV -= f.r * 1.2;
    var s = view.s, R = Math.max(f.bR, f.r * 0.5);
    for (var i = 0; i < 9; i++) {
      var a = rand(0, TAU), v = rand(80, 220) * s;
      addParticle(world, {
        kind: 'bub', x: f.x + Math.cos(a) * R, y: f.y + Math.sin(a) * R,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40 * s, g: -200 * s,
        r: rand(6, 12) * s, color: '#ffffff', age: 0, life: rand(0.5, 0.9)
      });
    }
    playSound('escape');
    if (f.merged <= 0) { f.merged = 0; f.bR = 0; f.bV = 0; f.bT = 0; }   // 掉光了：恢复自由，可以游走
    triggerReact(world, f, 'escape', view);                               // v11：每挣破一层都算一次
  }

  /* ───────────── 彩虹网（v9） ───────────── */

  function updateNet(world, dt, view) {
    var net = world.net;
    if (!net) return;
    var L = world.launcher, i, f;
    net.t += dt;
    var far = Math.sqrt(Math.max(L.x, view.w - L.x) * Math.max(L.x, view.w - L.x) + L.y * L.y) + 60 * view.s;
    net.R = far * clamp(net.t / NET_SWEEP, 0, 1);
    if (net.t <= NET_SWEEP + 0.05) {
      // 网扫到的：屏幕内自由游动 / 挣扎中的小型生物排队直接捕获；大家伙各加 merge 层
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.netted === net.id || !(f.state === 'swim' || f.state === 'struggle')) continue;
        if (!onScreenX(f, view) || f.y < 0 || f.y > view.h) continue;
        if (Math.sqrt((f.x - L.x) * (f.x - L.x) + (f.y - L.y) * (f.y - L.y)) > net.R) continue;
        f.netted = net.id;
        if (f.big) {
          if (f.merged < f.need) mergeInto(world, { x: f.x, y: f.y - f.r * 0.5, r: fullRadius(view) }, f, view, net.merge);
        } else {
          net.queue.push(f);
        }
      }
    }
    // 逐个间隔几十毫秒捕获（onCatch 一个一个来）
    net.gap -= dt;
    while (net.queue.length && net.gap <= 0) {
      f = net.queue.shift();
      net.gap += NET_GAP;
      if (f.state === 'swim' || f.state === 'struggle') captureNow(world, f, view);
    }
    if (!net.queue.length && net.gap < 0) net.gap = 0;
    if (net.t > NET_SWEEP + 0.5 && !net.queue.length) world.net = null;
  }

  function drawNet(ctx, world, view) {
    var net = world.net;
    if (!net || !(net.R > 0)) return;
    var L = world.launcher, s = view.s;
    var alpha = net.t < NET_SWEEP ? 0.8 : clamp(0.8 * (1 - (net.t - NET_SWEEP) / 0.5), 0, 0.8);
    if (alpha <= 0.01) return;
    ctx.save();
    try {
      ctx.lineCap = 'round';
      var i, n = RAINBOW_COLORS.length;
      // 一圈圈彩虹色的网线
      for (i = 0; i < n; i++) {
        var rr = net.R * (1 - i * 0.13);
        if (rr <= 4) break;
        ctx.globalAlpha = alpha * (1 - i * 0.12);
        ctx.strokeStyle = RAINBOW_COLORS[i];
        ctx.lineWidth = Math.max(2, (7 - i) * s);
        ctx.beginPath(); ctx.arc(L.x, L.y, rr, Math.PI, TAU); ctx.stroke();
      }
      // 放射状的网绳
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, 2.5 * s);
      for (i = 0; i <= 12; i++) {
        var a = Math.PI + Math.PI * i / 12;
        ctx.beginPath();
        ctx.moveTo(L.x + Math.cos(a) * net.R * 0.22, L.y + Math.sin(a) * net.R * 0.22);
        ctx.lineTo(L.x + Math.cos(a) * net.R, L.y + Math.sin(a) * net.R);
        ctx.stroke();
      }
    } catch (err) { warnOnce('drawNet', err); }
    ctx.restore();
  }

  /** 泡泡碰到了鱼：大家伙 → 融合（只融合这一次，泡泡随即消失）；普通鱼 → 直接包住。二者只居其一。 */
  function hit(world, b, f, view) {
    if (f.big) { mergeInto(world, b, f, view); return; }
    var list = packList(world, b, f, view);     // v13：装得下就把范围内的几只一起包住
    if (list) capturePack(world, b, list, view);
    else capture(world, b, f, view);
  }

  /** v14：点击处有没有一个正停着的空泡泡可以戳（点击处有可捕获的小型生物时不算，那是要去包它）。 */
  function pokeAt(world, x, y, view) {
    var best = null, bestD = Infinity, i, d;
    for (i = 0; i < world.bubbles.length; i++) {
      var b = world.bubbles[i];
      if (b.dead || b.state !== 'hold') continue;
      d = Math.sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y));
      if (d <= b.r * 1.15 + 6 * view.s && d < bestD) { best = b; bestD = d; }
    }
    if (!best) return null;
    var hs = hitScale();
    for (i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (f.big || !catchable(f)) continue;
      if ((x - f.x) * (x - f.x) + (y - f.y) * (y - f.y) <= f.r * hs * f.r * hs) return null;
    }
    return best;
  }

  function pokeBubble(world, b, view) {
    var s = view.s;
    b.dead = true;
    for (var i = 0; i < 3; i++) {
      addParticle(world, {
        kind: 'bub', x: b.x + (i - 1) * b.r * 0.45, y: b.y - (i === 1 ? b.r * 0.2 : 0),
        vx: (i - 1) * 46 * s, vy: -(110 + (i === 1 ? 50 : 0)) * s, g: -120 * s,
        r: b.r * (i === 1 ? 0.42 : 0.34), color: '#ffffff', age: 0, life: 0.7 + i * 0.08
      });
    }
    addParticle(world, { kind: 'ring', x: b.x, y: b.y, r0: b.r * 0.7, r1: b.r * 1.35, lw: Math.max(2, 4 * s), color: '#ffffff', age: 0, life: 0.3 });
  }

  /** v14：泡泡已到上限时的回应：贝壳口"噗"地冒一个很小的泡泡（不能捕获，0.6 秒内破掉），点击处一圈涟漪。 */
  function fullPuff(world, x, y, view) {
    var s = view.s, L = world.launcher;
    placeLauncher(world, view);
    L.recoil = Math.max(L.recoil, 0.35);
    addParticle(world, {
      kind: 'bub', x: L.x + Math.cos(L.angle) * 46 * s, y: L.y + Math.sin(L.angle) * 46 * s,
      vx: Math.cos(L.angle) * 40 * s, vy: Math.sin(L.angle) * 40 * s - 30 * s, g: -90 * s,
      r: 9 * s, color: '#ffffff', age: 0, life: 0.55
    });
    addParticle(world, { kind: 'ring', x: clamp(x, 0, view.w), y: clamp(y, 0, view.h), r0: 6 * s, r1: 34 * s, lw: Math.max(2, 3.5 * s), color: '#ffffff', age: 0, life: 0.35 });
  }

  function popBubble(world, b, view) {
    burstSparkles(world, b.x, b.y, 6, view, 170);
    playSound('pop');
  }

  /** 返回 false 表示该泡泡应移除。 */
  function updateBubble(world, b, dt, view) {
    var f;
    if (b.dead) return false;   // 被 burst 戳破了
    if (b.state === 'fly') {
      b.r = flyRadius(view);
      b.vr = b.r;
      // v14：飞行中每 0.05 秒掉一颗小拖尾泡泡（便宜的小圆点粒子，走粒子上限；不用随机数）
      b.tr = num(b.tr, 0) + dt;
      if (b.tr >= 0.05) {
        b.tr = 0;
        b.tn = (b.tn | 0) + 1;
        addParticle(world, { kind: 'dot', x: b.x + (b.tn % 2 ? 3 : -3) * view.s, y: b.y, vx: 0, vy: -18 * view.s, g: -50 * view.s, r: (4 + (b.tn % 3)) * view.s, color: '#ffffff', age: 0, life: 0.32 });
      }
      if (b.aim && !catchable(b.aim)) b.aim = null;   // 它已经被别的泡泡包走了：恢复"碰到谁算谁"
      if (b.target) {
        // 磁铁 / 泡泡雨：持续追踪锁定的生物；它被别人包走了就飞向最后的位置
        if (catchable(b.target)) {
          b.tx = clamp(b.target.x, 0, view.w);
          b.ty = clamp(b.target.y, 0, view.h);
        } else {
          b.target = null;
        }
      }
      var dx = b.tx - b.x, dy = b.ty - b.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var step = Math.max(num(cfg().BUBBLE_SPEED, 900) * view.s * (b.spd || 1), b.minSpeed || 0) * dt;
      if (dist <= step || dist < 0.5) {
        b.x = b.tx; b.y = b.ty;
        b.state = 'grow'; b.time = 0;
      } else {
        // 分小段前进，速度再快也不会穿过鱼
        var n = Math.max(1, Math.ceil(step / Math.max(4, b.r)));
        var sx = dx / dist * step / n, sy = dy / dist * step / n;
        for (var i = 0; i < n; i++) {
          b.x += sx; b.y += sy;
          // 瞄着大家伙点的泡泡，飞行途中不会被路过的小鱼截走（到达后仍按"最近的目标"判定）
          if (findHit(world, b, b.aimBig, b.target || b.aim)) { b.state = 'grow'; b.time = 0; break; }
        }
      }
      if (b.state === 'fly') return true;
    }

    if (b.state === 'grow') {
      b.time += dt;
      var u = clamp(b.time / GROW_TIME, 0, 1);
      var e = 1 - (1 - u) * (1 - u);
      b.r = flyRadius(view) + (fullRadius(view) - flyRadius(view)) * e;
      var bo = u - 1;                         // v14：看上去是回弹着鼓起来的（冲到约 1.12 倍再回到 1）；判定半径不变
      b.vr = flyRadius(view) + (fullRadius(view) - flyRadius(view)) * (1 + 3.4 * bo * bo * bo + 2.4 * bo * bo);
      f = findCatch(world, b);
      if (f) { hit(world, b, f, view); return false; }
      if (u >= 1) { b.state = 'hold'; b.time = 0; }
      return true;
    }

    // hold：停留片刻（期间游进来的鱼也算包住），然后温柔破裂
    b.time += dt;
    b.r = fullRadius(view) * (1 + Math.sin(b.time * 14) * 0.03);
    b.vr = b.r;
    f = findCatch(world, b);
    if (f) { hit(world, b, f, view); return false; }
    if (b.time >= HOLD_TIME) { popBubble(world, b, view); return false; }
    return true;
  }

  /* ───────────── 道具（v7） ───────────── */

  function onScreenX(f, view) { return f.x > 0 && f.x < view.w; }

  /** 磁铁：离 (x,y) 最近的、还没被包住的生物（优先已经在屏幕里的）。 */
  function nearestFish(world, x, y, view) {
    var best = null, bestD = Infinity, off = null, offD = Infinity;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (!catchable(f)) continue;
      var d = (f.x - x) * (f.x - x) + (f.y - y) * (f.y - y);
      if (onScreenX(f, view) && f.y > 0 && f.y < view.h) { if (d < bestD) { best = f; bestD = d; } }
      else if (d < offD) { off = f; offD = d; }
    }
    return best || off;
  }

  /**
   * 多发的"其余"泡泡（v10）：各自飞向离点击处最近的其他可捕获生物（互不重复、也不和第一个重复）；
   * 没有目标的在点击处两侧约 1.2 个泡泡半径处散开。磁铁生效时各自追踪自己的目标。
   */
  var stingNow = false;   // 这一次点击吐出的泡泡是不是被蜇慢了的

  function fireExtras(world, view, tapX, tapY, count, mainFish, mainAngle, spd) {
    var L = world.launcher, s = view.s, hs = hitScale(), magnet = !!fx('magnet');
    var cands = [], i, f;
    for (i = 0; i < world.fishes.length; i++) {
      f = world.fishes[i];
      if (f === mainFish || !catchable(f) || !onScreenX(f, view) || f.y <= 0 || f.y >= view.h) continue;
      cands.push({ f: f, d: (f.x - tapX) * (f.x - tapX) + (f.y - tapY) * (f.y - tapY) });
    }
    cands.sort(function (a, b) { return a.d - b.d; });

    var gap = fullRadius(view) * 1.2, px = -Math.sin(mainAngle), py = Math.cos(mainAngle);   // 垂直于发射方向 = "两侧"
    var mouth = 46 * s, side = 0;
    for (i = 0; i < count; i++) {
      var tx, ty, target = null, aim = null, aimBig = false;
      f = i < cands.length ? cands[i].f : null;
      if (f) {
        if (magnet) target = f;
        tx = f.x; ty = f.y;
        if (f.big) aimBig = true;
        else {
          aim = f;
          if (!magnet && f.mv) {
            var d0 = Math.max(0, Math.sqrt((f.x - L.x) * (f.x - L.x) + (f.y - L.y) * (f.y - L.y)) - mouth);
            predictFish(world, f, Math.min(MAX_FLY_TIME, d0 / (num(cfg().BUBBLE_SPEED, 900) * s)) / spd + 0.06, view);
            tx = PRED.x; ty = PRED.y;
          }
        }
      } else {
        var k = Math.floor(side / 2) + 1, sgn = side % 2 === 0 ? 1 : -1;
        side++;
        tx = tapX + px * gap * k * sgn;
        ty = tapY + py * gap * k * sgn;
        for (var j = 0; j < world.fishes.length; j++) {
          var bf = world.fishes[j];
          if (bf.big && bf.state === 'swim' && (tx - bf.x) * (tx - bf.x) + (ty - bf.y) * (ty - bf.y) <= bf.r * hs * bf.r * hs) { aimBig = true; break; }
        }
      }
      tx = clamp(tx, 0, view.w);
      ty = clamp(ty, 0, view.h);
      var a = Math.atan2(ty - L.y, tx - L.x);
      if (a > -0.15) a = (tx >= L.x) ? -0.15 : -Math.PI + 0.15;
      else if (a < -Math.PI + 0.15) a = -Math.PI + 0.15;
      var bx = L.x + Math.cos(a) * mouth, by = L.y + Math.sin(a) * mouth;
      var far = Math.sqrt((tx - bx) * (tx - bx) + (ty - by) * (ty - by));
      world.bubbles.push({
        state: 'fly', extra: true, aimBig: aimBig, target: target, aim: aim,
        x: bx, y: by, tx: tx, ty: ty,
        minSpeed: far / MAX_FLY_TIME * spd, spd: spd, sting: stingNow,
        r: flyRadius(view), time: 0
      });
    }
  }

  /* ───────────── 道具飞向作用对象（v10） ───────────── */

  /** 作用对象的位置：shell → 贝壳；bubble → 贝壳嘴上方冒出的大泡泡；sea → 屏幕中央偏上。 */
  function flightDest(world, item, view, out) {
    var L = world.launcher, s = view.s, sf = safeOf(view);
    if (item.target === 'sea') { out.x = view.w / 2; out.y = sf.top + (view.h - sf.top - sf.bottom) * 0.36; }
    else if (item.target === 'bubble') { out.x = L.x; out.y = Math.max(sf.top + 80 * s, L.y - 165 * s); }
    else { out.x = L.x; out.y = L.y - 8 * s; }
    return out;
  }

  var FD = { x: 0, y: 0 };

  function startFlight(world, item, view, from) {
    var L = world.launcher, s = view.s;
    var fxy = from && typeof from.x === 'number' && typeof from.y === 'number' && isFinite(from.x) && isFinite(from.y)
      ? { x: from.x, y: from.y } : { x: L.x, y: L.y - 260 * s };   // 没给起点：从贝壳上方出现
    world.flights.push({ item: item, from: fxy, t: 0, dur: Math.max(0.05, num(Entities.itemFlyTime, ITEM_FLY_TIME)) });
  }

  /** 图标到达作用对象：先让 main 结算（库存早已扣过；这里开始计时 / 升级 / 播音效），再放到达特效和原有的使用效果。 */
  function arriveItem(world, item, view, plain) {
    notifyAction('onItemArrive', item);
    if (!plain) arriveFx(world, item, view);
    applyItem(world, item, view);
    if (!plain && item.upgrade) upgradeFx(world, item, view);
  }

  function arriveFx(world, item, view) {
    var s = view.s, L = world.launcher, color = item.color || '#ffffff', i, a, v;
    flightDest(world, item, view, FD);
    if (item.target === 'sea') {
      // 散开成一圈圈波纹
      for (i = 0; i < 3; i++) {
        addParticle(world, { kind: 'ring', x: FD.x, y: FD.y, r0: 20 * s, r1: (220 + i * 150) * s, lw: Math.max(3, (9 - i * 2) * s), color: i === 1 ? '#ffffff' : color, age: -i * 0.14, life: 0.9 });
      }
      burstSparkles(world, FD.x, FD.y, 10, view, 300);
    } else if (item.target === 'bubble') {
      // 大泡泡闪一下，散成小泡泡
      addParticle(world, { kind: 'ring', x: FD.x, y: FD.y, r0: 50 * s, r1: 120 * s, lw: Math.max(3, 8 * s), color: '#ffffff', age: 0, life: 0.4 });
      for (i = 0; i < 12; i++) {
        a = rand(0, TAU); v = rand(90, 260) * s;
        addParticle(world, { kind: 'bub', x: FD.x + Math.cos(a) * 30 * s, y: FD.y + Math.sin(a) * 30 * s, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 50 * s, g: -220 * s, r: rand(6, 14) * s, color: i % 3 ? '#ffffff' : color, age: 0, life: rand(0.5, 1) });
      }
    } else {
      // 贝壳弹一下、发光
      L.recoil = 1;
      world.glow = 1;
      world.glowColor = color;
    }
  }

  /** 变身特效：贝壳换新外观 → 一圈光环 + 星星；泡泡升级 → 贝壳连吐几颗新样式的小泡泡做展示。 */
  function upgradeFx(world, item, view) {
    var s = view.s, L = world.launcher, i, a, v;
    if (item.upgrade === 'shell') {
      for (i = 0; i < 2; i++) {
        addParticle(world, { kind: 'ring', x: L.x, y: L.y, r0: 40 * s, r1: (190 + i * 110) * s, lw: Math.max(4, 12 * s), color: i ? '#ffffff' : '#ffe680', age: -i * 0.18, life: 1 });
      }
      for (i = 0; i < 14; i++) {
        a = -Math.PI * (i + 0.5) / 14; v = rand(240, 460) * s;
        addParticle(world, { kind: 'sparkle', x: L.x, y: L.y - 10 * s, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 260 * s, r: rand(10, 18) * s, color: i % 2 ? '#ffe680' : '#ffffff', age: 0, life: rand(0.8, 1.3) });
      }
      world.glow = 1.6;
      world.glowColor = '#ffe680';
    } else {
      for (i = 0; i < 6; i++) world.puffQueue.push(0.08 + i * 0.16);
    }
    L.recoil = 1;
  }

  function updateFlights(world, dt, view) {
    var i, w, fl, on = playing();
    // 图标飞行：只在真正在玩时前进（图鉴 / 休息提醒时停在半空；设置面板打开时整个 update 都不走）
    if (on) {
      for (i = 0, w = 0; i < world.flights.length; i++) {
        fl = world.flights[i];
        fl.t += dt;
        if (fl.t >= fl.dur) arriveItem(world, fl.item, view, false);
        else world.flights[w++] = fl;
      }
      world.flights.length = w;
    }
    if (world.glow > 0) world.glow = Math.max(0, world.glow - dt * 1.6);

    // 泡泡升级的展示：贝壳连吐几颗新样式的小泡泡，慢慢飘上去
    var L = world.launcher, s = view.s;
    for (i = 0, w = 0; i < world.puffQueue.length; i++) {
      world.puffQueue[i] -= dt;
      if (world.puffQueue[i] > 0) { world.puffQueue[w++] = world.puffQueue[i]; continue; }
      if (world.puffs.length < 12) {
        var a = -Math.PI / 2 + rand(-0.9, 0.9), v = rand(170, 300) * s;
        world.puffs.push({ x: L.x + Math.cos(a) * 46 * s, y: L.y + Math.sin(a) * 46 * s, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rand(20, 34) * s, age: 0, life: rand(1.3, 1.9), ph: rand(0, TAU) });
        L.angle = clamp(a, -Math.PI + 0.15, -0.15);
        L.recoil = 1;
      }
    }
    world.puffQueue.length = w;
    for (i = 0, w = 0; i < world.puffs.length; i++) {
      var p = world.puffs[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vx *= Math.max(0, 1 - dt * 1.6);
      p.vy += (-70 * s - p.vy) * Math.min(1, dt * 1.6);
      p.x += (p.vx + Math.sin(p.age * 4 + p.ph) * 18 * s) * dt;
      p.y += p.vy * dt;
      world.puffs[w++] = p;
    }
    world.puffs.length = w;
  }

  function drawFlights(ctx, world, view, t) {
    var s = view.s, i;
    // 贝壳被道具点亮
    if (world.glow > 0.01) {
      var L = world.launcher, g = Math.min(1, world.glow);
      ctx.save();
      try {
        ctx.globalAlpha = 0.55 * g;
        ctx.strokeStyle = world.glowColor || '#ffffff';
        ctx.lineWidth = Math.max(4, 14 * s * g);
        ctx.beginPath(); ctx.arc(L.x, L.y, (62 + 26 * (1 - g)) * s, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.18 * g;
        ctx.fillStyle = world.glowColor || '#ffffff';
        ctx.beginPath(); ctx.arc(L.x, L.y, 74 * s, 0, TAU); ctx.fill();
      } catch (err) { warnOnce('drawGlow', err); }
      ctx.restore();
    }
    for (i = 0; i < world.puffs.length; i++) {
      var p = world.puffs[i], u = p.age / p.life;
      ctx.save();
      try {
        ctx.globalAlpha = u > 0.7 ? clamp((1 - u) / 0.3, 0, 1) : 1;
        paintBubble(ctx, p.x, p.y, p.r * Math.min(1, 0.4 + p.age * 4), t);
      } catch (err) { warnOnce('drawPuff', err); }
      ctx.restore();
    }
    for (i = 0; i < world.flights.length; i++) {
      var fl = world.flights[i], k = clamp(fl.t / fl.dur, 0, 1), e = k * k * (3 - 2 * k);
      flightDest(world, fl.item, view, FD);
      var dx = FD.x - fl.from.x, dy = FD.y - fl.from.y, dist = Math.sqrt(dx * dx + dy * dy);
      // 二次贝塞尔弧线：控制点在中点上方
      var cx = (fl.from.x + FD.x) / 2, cy = Math.min(fl.from.y, FD.y) - Math.max(60 * s, dist * 0.3);
      var x = (1 - e) * (1 - e) * fl.from.x + 2 * (1 - e) * e * cx + e * e * FD.x;
      var y = (1 - e) * (1 - e) * fl.from.y + 2 * (1 - e) * e * cy + e * e * FD.y;
      var r = Math.max(14, 34 * s) * (1 + 0.35 * Math.sin(k * Math.PI)) * (fl.item.target === 'bubble' ? 1 - 0.25 * e : 1);
      if (fl.item.target === 'bubble') paintBubble(ctx, FD.x, FD.y, Math.max(2, 62 * s * Math.min(1, k * 1.8)), t);   // 贝壳嘴上方冒出的大泡泡
      // 小尾迹
      ctx.save();
      try {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = fl.item.color || '#ffffff';
        for (var j = 1; j <= 3; j++) {
          var e2 = Math.max(0, e - j * 0.06);
          ctx.beginPath();
          ctx.arc((1 - e2) * (1 - e2) * fl.from.x + 2 * (1 - e2) * e2 * cx + e2 * e2 * FD.x, (1 - e2) * (1 - e2) * fl.from.y + 2 * (1 - e2) * e2 * cy + e2 * e2 * FD.y, r * (0.5 - j * 0.1), 0, TAU);
          ctx.fill();
        }
      } catch (err) { warnOnce('drawFlight', err); }
      ctx.restore();
      if (!art('drawItemIcon', ctx, fl.item.id, x, y, r, t)) fbCircle(ctx, x, y, r, fl.item.color || '#ffffff', '#ffffff', 1);
    }
  }

  /**
   * 道具真正生效（图标到达之后）。立即型在这里生效：
   *   rain：count 个泡泡约 1.5 秒内从上方依次落下，逐个对准屏幕内的生物，走正常捕获流程；
   *   bait：立即从两侧游进 count 只小型生物；net：彩虹网扫过全屏。
   * 持续型由 update / shoot / draw 读 Game.state.effects 生效。所有道具都在发射器处放一圈使用特效。
   */
  function applyItem(world, item, view) {
    useFx(world, item, view);
    if (item.id === 'rain') {
      var n = clamp(Math.round(num(item.count, 12)), 0, 40);
      for (var i = 0; i < n; i++) world.rain.push(0.15 + (n > 1 ? i / (n - 1) : 0) * 1.35);
    } else if (item.id === 'bait') {
      useBait(world, item, view);
    } else if (item.id === 'net') {
      world.net = {
        id: ++world.netSeq, t: 0, R: 0, gap: 0, queue: [],
        merge: Math.max(1, Math.round(num(item.merge, 3)))
      };
    }
  }

  /** 所有道具使用时：发射器处一圈对应颜色的光环和闪光。 */
  function useFx(world, item, view) {
    var s = view.s, L = world.launcher, color = (item && item.color) || '#ffffff';
    for (var i = 0; i < 3; i++) {
      addParticle(world, {
        kind: 'ring', x: L.x, y: L.y, r0: 30 * s, r1: (130 + i * 70) * s,
        lw: Math.max(3, (10 - i * 2.5) * s), color: i === 1 ? '#ffffff' : color,
        age: -i * 0.12, life: 0.7
      });
    }
    for (i = 0; i < 16; i++) {
      var a = -Math.PI * (i + 0.5) / 16, v = rand(220, 420) * s;
      addParticle(world, {
        kind: 'sparkle', x: L.x, y: L.y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 120 * s,
        r: rand(7, 13) * s, color: i % 3 === 0 ? '#ffffff' : color,
        age: 0, life: rand(0.5, 0.9)
      });
    }
    L.recoil = 1;
  }

  /** 泡泡雨的一滴：先找还没被别的雨滴盯上的小型生物，再找大家伙，都没有就落向随机位置。 */
  function dropRain(world, view) {
    var s = view.s, i, f, pool = [], target = null;
    for (i = 0; i < world.fishes.length; i++) {
      f = world.fishes[i];
      if (catchable(f) && !f.big && !f.rainMark && f.rise <= 0 && onScreenX(f, view)) pool.push(f);
    }
    if (pool.length) {
      target = pick(pool);
      target.rainMark = true;
    } else {
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state === 'swim' && f.big && onScreenX(f, view)) { target = f; break; }
      }
    }
    var tx, ty;
    if (target) { tx = target.x; ty = target.y; }
    else {
      var top = bandTop(view, 30 * s), bot = bandBottom(view, 30 * s);
      tx = rand(0.1, 0.9) * view.w;
      ty = bot > top ? rand(top, bot) : view.h * 0.45;
    }
    var bx = clamp(tx + rand(-50, 50) * s, 0, view.w), by = -24 * s;
    var far = Math.sqrt((tx - bx) * (tx - bx) + (ty - by) * (ty - by));
    world.bubbles.push({
      state: 'fly', rain: true, aimBig: false, target: target,
      x: bx, y: by, tx: tx, ty: ty,
      minSpeed: far / 0.55,
      r: flyRadius(view), time: 0
    });
  }

  function updateRain(world, dt, view) {
    var q = world.rain, w = 0;
    for (var i = 0; i < q.length; i++) {
      q[i] -= dt;
      if (q[i] <= 0) dropRain(world, view);
      else q[w++] = q[i];
    }
    q.length = w;
  }

  /** 小鱼饵：两侧交替游进 count 只小型生物（可暂时超过 MAX_FISH），其中至少 rare 只稀有。 */
  function useBait(world, item, view) {
    var n = clamp(Math.round(num(item.count, 8)), 0, 20);
    var rare = clamp(Math.round(num(item.rare, 1)), 0, n);
    var lag = [0, 0];
    for (var i = 0; i < n; i++) {
      var type = i < rare ? pickType(false, null, true) : null;   // 没有稀有种类时退回普通加权
      var side = i % 2;
      var f = spawnFish(world, view, false, { type: type || pickType(false), dir: side ? -1 : 1, lag: lag[side] });
      if (f) lag[side] += f.r * 1.6 + rand(10, 50) * view.s;
    }
    // v13：鱼饵撒在游动带中央，新来的和原有的小型生物都围过来吃
    if (num(item.gather, 0) > 0) startGather(world, 'bait', item.radius, item.gather, view);
  }

  /** 磁铁生效时发射器上的吸力光效：几圈向内收缩的光环。 */
  function drawMagnetGlow(ctx, world, view, t, item) {
    var L = world.launcher, s = view.s;
    ctx.save();
    try {
      ctx.strokeStyle = item.color || '#ff6b6b';
      for (var i = 0; i < 3; i++) {
        var u = ((t * 0.9 + i / 3) % 1 + 1) % 1;          // 0→1：由外向内
        ctx.globalAlpha = 0.5 * Math.sin(u * Math.PI);
        ctx.lineWidth = Math.max(2, 5 * s);
        ctx.beginPath();
        ctx.arc(L.x, L.y, (110 - 70 * u) * s, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
    } catch (err) { warnOnce('drawMagnetGlow', err); }
    ctx.restore();
  }

  /* ───────────── 新手引导 ───────────── */

  function hintUsable(f, view) {
    if (!f || !catchable(f) || f.rise > 0 || f.y <= 0 || f.y >= view.h) return false;
    var sf = safeOf(view);
    var m = f.big ? Math.min(f.r, (view.w - sf.left - sf.right) * 0.3) : f.r;   // 大家伙可能比窄屏还宽，中心进屏就算
    // 引导只指向安全区里的鱼；有刘海/圆角的一侧多留出光圈的半径，光圈不画进不安全的边缘
    var ml = sf.left > 0 && !f.big ? f.r * 1.7 : m, mr = sf.right > 0 && !f.big ? f.r * 1.7 : m;
    return f.x > sf.left + ml && f.x < view.w - sf.right - mr;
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

    // 大家伙在场、还没包满、4 秒没被点到 → 优先指向它
    var bigOne = null, i, f;
    for (i = 0; i < world.fishes.length; i++) {
      f = world.fishes[i];
      if (f.big && f.idleT >= BIG_HINT_IDLE && hintUsable(f, view) && (!bigOne || f.idleT > bigOne.idleT)) bigOne = f;
    }
    if (bigOne) {
      if (world.hintFish !== bigOne) { world.hintFish = bigOne; world.hintAlpha = 0; }
      world.hintAlpha = Math.min(1, world.hintAlpha + dt * 2.5);
      return;
    }
    if (world.hintFish && world.hintFish.big) { world.hintFish = null; world.hintAlpha = 0; }

    if (world.idle < world.hintDelay) {
      world.hintAlpha = Math.max(0, world.hintAlpha - dt * 4);
      if (world.hintAlpha <= 0) world.hintFish = null;
      return;
    }
    if (!hintUsable(world.hintFish, view)) {
      // 选一只离屏幕中心最近、完全在屏幕内的鱼
      var best = null, bestD = Infinity;
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.big || !hintUsable(f, view)) continue;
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
      var rr = (f.big ? Math.max(f.r * 1.15, f.bR * 1.08) : f.r * 1.45) + f.r * 0.2 * pulse;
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
      var hs = safeOf(view);
      ctx.translate(clamp(f.x + u * 0.45, hs.left + u, Math.max(hs.left + u, view.w - hs.right - u * 1.5)) + off, f.y + u * 0.55 + off);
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

  var HAPPY_OPTS = { happy: true, effort: 0.25 };
  var CHEER_OPTS = { happy: true, effort: 0.25, puff: 0, tuck: 0 };

  /** v17：今天的客人身后一圈柔和的光晕（几层很淡的同心圆，缓慢呼吸；不闪）。 */
  function drawVisitorGlow(ctx, f, t) {
    var k = 1 + 0.06 * Math.sin(t * 1.7 + num(f.phase, 0));
    fbCircle(ctx, f.x, f.y, f.r * 1.9 * k, '#fff6c2', null, 0.10);
    fbCircle(ctx, f.x, f.y, f.r * 1.55 * k, '#fff6c2', null, 0.12);
    fbCircle(ctx, f.x, f.y, f.r * 1.25 * k, '#ffffff', null, 0.12);
  }

  /** 画一条自由游动的鱼：带 effort；wave / leap / zigzag 让身体跟着路线抬头低头。 */
  function paintSwimmer(ctx, f, t) {
    var o = f.opts || null;
    if (f.visitor && !f.nt) drawVisitorGlow(ctx, f, t);
    if (f.nt) t = f.nt.tt;                     // v15 晚安：越睡越慢的自己的钟（鳍也跟着慢下来）
    if (o) {
      o.effort = clamp(num(f.effort, 0), 0, 1);
      if (f.nt) o.sleep = f.nt.k;              // v15 晚安：游到下方后慢慢睡着（0 → 1）
      if (f.flee > 0) o.happy = true;          // 刚刺破泡泡：得意的表情
      else if (o.happy) o.happy = false;
      // 表演（v11）：游动中的只用得上 puff / tuck（大海龟被第一个泡泡碰到时缩一下、河豚逃走后慢慢瘪回去）
      if (f.cheer) { cheerPose(f); o.puff = CH.puff; o.tuck = CH.tuck; f.posed = true; }
      else if (f.posed) { o.puff = 0; o.tuck = 0; f.posed = false; }
      // 捕食者（v12）：张嘴程度、肚子鼓起程度
      if (f.pd) { o.bite = clamp(num(f.bite, 0), 0, 1); o.full = clamp(f.pd.belly.length / Math.max(1, num(f.type.predator.belly, 1)), 0, 1); }
    }
    var rot = f.pitch ? f.pitch * (f.face || f.dir) : 0;
    if (f.pd && f.pd.st === 'miss') rot += Math.sin(t * 34) * 0.22 * Math.max(0, 1 - f.pd.t / 0.7);   // 扑空：晃晃脑袋
    var hidden = f.hideT > 0, shaky = f.scare > 0 || f.shiver > 0;
    if (Math.abs(rot) < 0.02 && !hidden && !shaky) { paintFish(ctx, f, f.x, f.y, t, o); return; }
    ctx.save();
    try {
      if (hidden) {
        // 隐身：几乎透明（仍可被抓），最后 0.5 秒慢慢显形
        var el = num(f.hideAll, f.hideT) - f.hideT;
        ctx.globalAlpha = 1 - 0.75 * clamp(el / 0.2, 0, 1) * clamp(f.hideT / 0.5, 0, 1);
      }
      ctx.translate(f.x + (shaky ? Math.sin(t * 46 + f.cyc) * f.r * 0.07 : 0), f.y);
      if (rot) ctx.rotate(rot);
      paintFish(ctx, f, 0, 0, t, o);
    } catch (err) { warnOnce('paintSwimmer', err); }
    ctx.restore();
    if (f.hunted) drawAlert(ctx, f, t);
    else if (shaky) drawSweat(ctx, f, t);
  }

  function paintFish(ctx, f, x, y, t, opts) {
    var face = f.face || f.dir, type = f.skin || f.type, drawn;
    if (f.hat) {
      // v17：今天的客人戴着季节的小帽子 —— 借用这次的 opts 带上 hat，画完还原（旧版 Art 不认识 hat 就忽略）
      if (!opts) opts = HAT_OPTS;
      opts.hat = f.hat;
      drawn = art('drawFish', ctx, type, x, y, f.r, face, t, opts);
      opts.hat = null;
    } else if (f.shiny) {
      // v14：闪亮朋友 —— 借用这次的 opts 带上 shiny，画完还原（opts 对象是共用的）
      if (!opts) opts = SHINY_OPTS;
      opts.shiny = true;
      drawn = art('drawFish', ctx, type, x, y, f.r, face, t, opts);
      if (opts !== SHINY_OPTS) opts.shiny = false;
    } else {
      drawn = art('drawFish', ctx, type, x, y, f.r, face, t, opts);
    }
    if (drawn) return;
    var col = type.color || '#ff9a3c';
    ctx.save();
    try {   // 兜底：圆身体 + 三角尾巴（大家伙也用它，只是更大）
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x - face * f.r * 0.7, y);
      ctx.lineTo(x - face * f.r * 1.6, y - f.r * 0.6);
      ctx.lineTo(x - face * f.r * 1.6, y + f.r * 0.6);
      ctx.closePath();
      ctx.fill();
    } catch (_) { /* ignore */ }
    ctx.restore();
    fbCircle(ctx, x, y, f.r, col, null, 1);
    if (opts && opts.happy) fbCircle(ctx, x + face * f.r * 0.3, y + f.r * 0.3, f.r * 0.22, '#ffffff', null, 0.9);
    fbCircle(ctx, x + face * f.r * 0.4, y - f.r * 0.2, f.r * 0.2, '#ffffff', null, 1);
    fbCircle(ctx, x + face * f.r * 0.45, y - f.r * 0.2, f.r * 0.1, '#222222', null, 1);
  }

  /** 所有泡泡都走这里：样式跟贝壳、等级跟泡泡等级、护盾金边由 Art 画（旧版 Art 忽略 opts 也没关系）。 */
  function paintBubble(ctx, x, y, r, t) {
    if (!art('drawBubble', ctx, x, y, r, t, BUBBLE_OPTS)) fbCircle(ctx, x, y, r, 'rgba(255,255,255,0.22)', BUBBLE_OPTS.shield ? '#ffd84d' : 'rgba(255,255,255,0.85)', 1);
  }

  /** v14：有弹性的泡泡 —— sx / sy 两个方向的缩放、angle 拉伸方向、flash 白光（旧版 Art 忽略这些也没关系，只是不拉伸）。 */
  function paintBubbleX(ctx, x, y, r, t, sx, sy, angle, flash) {
    var o = BUBBLE_OPTS;
    o.sx = sx; o.sy = sy; o.angle = angle; o.flash = flash;
    paintBubble(ctx, x, y, r, t);
    o.sx = 1; o.sy = 1; o.angle = 0; o.flash = 0;
  }

  /**
   * 画出来的泡泡半径。包住瞬间的回弹只做在画面上（判定用的 bubbleR 不变）：
   * "啪"地从 0.9 倍套上，冲到 1.05 倍，再回到位。
   */
  function shownR(f) {
    if (!(f.wt < WRAP_TIME)) return f.bubbleR;
    var target = f.pk ? f.pk.R * f.r : f.r * 1.4, u = f.wt / WRAP_TIME;
    var c = u < 0.5 ? 0.9 + 0.15 * smooth01(u / 0.5) : 1.05 - 0.05 * smooth01((u - 0.5) / 0.5);
    var w = smooth01((u - 0.5) / 0.5);       // 后半段交还给真实半径，衔接不跳
    return target * c * (1 - w) + f.bubbleR * w;
  }

  var BUBBLE_OPTS = { style: 'plain', level: 1, shield: false, sx: 1, sy: 1, angle: 0, flash: 0 };   // draw 开头每帧更新
  var SHINY_OPTS = { shiny: true };
  var HAT_OPTS = { hat: null };
  var LAUNCHER_OPTS = { tier: 1, effects: [], stunned: 0, sleep: 0 };

  /** 裂纹：美术未就绪时跳过。 */
  function paintCracks(ctx, x, y, r, amount, t) {
    if (amount > 0.02) art('drawBubbleCracks', ctx, x, y, r, clamp(amount, 0, 1), t);
  }

  /** "快点我"的小手（不用文字）：一下一下地点向 (x, y)。 */
  function drawTapHand(ctx, x, y, u, pulse, alpha) {
    ctx.save();
    try {
      var off = (1 - pulse) * u * 0.35;
      ctx.globalAlpha = alpha;
      ctx.translate(x + off, y + off);
      ctx.rotate(-0.6);
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, u * 0.09);
      ctx.strokeStyle = '#e8852f';
      ctx.fillStyle = '#fff4dc';
      roundRectPath(ctx, -u * 0.5, u * 0.35, u, u * 0.85, u * 0.3);
      ctx.fill(); ctx.stroke();
      roundRectPath(ctx, -u * 0.2, -u * 0.1, u * 0.4, u * 0.9, u * 0.2);
      ctx.fill(); ctx.stroke();
      ctx.fillRect(-u * 0.2 + ctx.lineWidth / 2, u * 0.4, u * 0.4 - ctx.lineWidth, u * 0.3);
    } catch (err) { warnOnce('drawTapHand', err); }
    ctx.restore();
  }

  /** 挣扎中的小型生物：在泡泡里晃（越没时间晃得越凶）+ 裂纹 + 剩余时间环 + 还要点几下的小圆点 + 小手。 */
  function paintStruggle(ctx, f, view, t) {
    var member = !!f.pk && f.pk.lead !== f;
    var sg = member ? f.pk.lead.sg : f.sg, s = view.s;
    if (!sg) return;
    var urgency = clamp(1 - sg.left / sg.limit, 0, 1);
    var amp = f.r * (0.08 + 0.2 * urgency);
    var sx = Math.sin(t * 31 + f.cyc) * amp, sy = Math.cos(t * 27 + f.cyc * 2) * amp * 0.6;
    var R = Math.max(1, shownR(f) * (1 + 0.16 * Math.sin(sg.bounce * Math.PI) ));
    var bx = f.x + f.ox + sx * 0.25, by = f.y + f.oy + sy * 0.25;

    ctx.save();
    try {
      ctx.translate(f.x + sx, f.y + sy);
      ctx.rotate(Math.sin(t * 23 + f.cyc) * (0.1 + 0.22 * urgency));
      // 河豚鼓成球：挣扎期间一直鼓着，越没时间抖得越厉害
      STRUGGLE_OPTS.puff = cheerPose(f) ? CH.puff * (1 - 0.1 * urgency * Math.abs(Math.sin(t * 19))) : 0;
      STRUGGLE_OPTS.tuck = CH.tuck;
      paintFish(ctx, f, 0, 0, t, STRUGGLE_OPTS);
    } catch (err) { warnOnce('drawStruggle', err); }
    ctx.restore();
    if (member) return;                       // 泡泡、裂纹、倒计时都画在领头那里
    paintBubble(ctx, bx, by, R, t);
    paintCracks(ctx, bx, by, R, 0.15 + 0.85 * urgency, t);

    var pulse = 0.5 + 0.5 * Math.sin(t * 9);
    ctx.save();
    try {
      // 剩余时间环：从满圈慢慢缩短，颜色由绿变橙红
      var rr = R * 1.16 + 4 * s;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(3, 7 * s);
      ctx.beginPath(); ctx.arc(bx, by, rr, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = urgency < 0.5 ? '#7be495' : (urgency < 0.78 ? '#ffb347' : '#ff6f6f');
      ctx.beginPath(); ctx.arc(bx, by, rr, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(sg.left / sg.limit, 0.001, 1)); ctx.stroke();
      // 脉动的"快点我"光圈
      ctx.globalAlpha = 0.5 * (1 - pulse);
      ctx.strokeStyle = '#fff6a8';
      ctx.lineWidth = Math.max(2, 5 * s);
      ctx.beginPath(); ctx.arc(bx, by, rr + 18 * s * pulse, 0, TAU); ctx.stroke();
      // 还要点几下：一排小圆点（点过的变实心金色）
      var n = sg.need, dr = Math.max(5, 8 * s), gap = dr * 2.8, x0 = bx - gap * (n - 1) / 2, y0 = by - rr - dr * 2.2;
      if (y0 < safeOf(view).top + dr * 2) y0 = by + rr + dr * 2.2;
      for (var i = 0; i < n; i++) {
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(x0 + i * gap, y0, dr, 0, TAU);
        ctx.fillStyle = i < sg.done ? '#ffd84d' : 'rgba(255,255,255,0.35)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, 2.5 * s);
        ctx.stroke();
      }
    } catch (err) { warnOnce('drawStruggleUi', err); }
    ctx.restore();

    var u = Math.max(26, 40 * s), hs = safeOf(view);
    drawTapHand(ctx, clamp(bx + u * 0.3, hs.left + u, Math.max(hs.left + u, view.w - hs.right - u * 1.5)), by + u * 0.35, u, pulse, 0.95);
  }

  var STRUGGLE_OPTS = { effort: 1, puff: 0, tuck: 0 };

  function paintParticle(ctx, p, t) {
    var u = clamp(p.age / p.life, 0, 1);
    if (p.kind === 'star') {
      if (p.age <= 0) return;
      var a = u > 0.85 ? (1 - u) / 0.15 : 1;
      var r = p.r * (1 - 0.35 * u);
      if (!art('drawStar', ctx, p.x, p.y, r, p.rot, a)) fbCircle(ctx, p.x, p.y, r * 0.7, '#ffd84d', '#f2a400', a);
    } else if (p.kind === 'ring') {
      if (p.age <= 0) return;
      var e = 1 - (1 - u) * (1 - u);
      ctx.save();
      try {
        ctx.globalAlpha = (1 - u) * 0.85;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, p.lw * (1 - 0.6 * u));
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.5, p.r0 + (p.r1 - p.r0) * e), 0, TAU); ctx.stroke();
      } catch (_) { /* ignore */ }
      ctx.restore();
    } else if (p.kind === 'dot') {
      fbCircle(ctx, p.x, p.y, Math.max(0.5, p.r * (1 - 0.5 * u)), 'rgba(255,255,255,0.3)', 'rgba(255,255,255,0.85)', 1 - u);   // 泡泡的小拖尾
    } else if (p.kind === 'text') {
      ctx.save();
      try {   // "×N"：弹出来、往上飘、最后淡掉
        var ts = p.r * (u < 0.15 ? 0.5 + u / 0.15 * 0.7 : 1.2 - 0.2 * Math.min(1, (u - 0.15) / 0.2));
        ctx.globalAlpha = u > 0.7 ? (1 - u) / 0.3 : 1;
        ctx.font = 'bold ' + Math.round(ts) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(3, ts * 0.2);
        ctx.strokeStyle = '#ffffff';
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
      } catch (_) { /* ignore */ }
      ctx.restore();
    } else if (p.kind === 'heart') {
      art('drawHeart', ctx, p.x, p.y, p.r * (0.6 + 0.6 * Math.min(1, u * 4)), u > 0.6 ? (1 - u) / 0.4 : 1);   // 美术未就绪时跳过
    } else if (p.kind === 'blob') {
      fbCircle(ctx, p.x, p.y, p.r * (0.6 + 0.9 * u), p.color, null, (1 - u) * 0.85);
    } else if (p.kind === 'bub') {
      paintBubble(ctx, p.x, p.y, Math.max(0.5, p.r * (1 - 0.6 * u)), t);
    } else {
      var alpha = 1 - u, rr = p.r * (1 - 0.5 * u);
      if (!art('drawSparkle', ctx, p.x, p.y, rr, p.color, alpha)) fbCircle(ctx, p.x, p.y, rr * 0.45, p.color, null, alpha);
    }
  }

  /** 大家伙头顶的进度图标：共 need 个小泡泡，已融合的实心亮色，未融合的空心淡色，最新的那个弹一下。 */
  function drawPips(ctx, f, view) {
    var s = view.s, n = f.need;
    var alpha = Math.min(1, f.age * 1.5);
    if (f.state === 'caught') alpha = clamp(1 - (f.ct - 0.5) / 0.5, 0, 1);
    if (alpha <= 0.01 || f.x < -f.r || f.x > view.w + f.r) return;

    var edge = 8 * s + 4;
    var pr = Math.max(8, 13 * s), gap = pr * 2.7;
    var sf = safeOf(view), x0 = sf.left + edge, x1 = view.w - sf.right - edge;   // 图标只画在安全区里
    var maxGap = (x1 - x0 - 2 * pr * 1.6) / Math.max(1, n - 1);
    if (gap > maxGap) { gap = Math.max(pr * 1.2, maxGap); pr = Math.min(pr, gap / 2.2); }
    var half = (n - 1) * gap / 2, padX = pr * 1.6, padY = pr * 1.5;
    var cx = clamp(f.x, x0 + half + padX, Math.max(x0 + half + padX, x1 - half - padX));
    var cy = f.y - Math.max(f.r * 1.05, f.bR * 1.03) - pr * 2.4;
    cy = clamp(cy, sf.top + Math.min(100 * s, view.h * 0.3) + padY, view.h - sf.bottom - padY - edge);

    ctx.save();
    try {
      ctx.globalAlpha = alpha * 0.3;
      ctx.fillStyle = '#0b3f7a';
      roundRectPath(ctx, cx - half - padX, cy - padY, 2 * (half + padX), 2 * padY, padY);
      ctx.fill();
      for (var i = 0; i < n; i++) {
        var x = cx - half + i * gap, y = cy, r = pr;
        if (i < f.merged) {
          if (i === f.merged - 1 && f.mergeT < 0.9) {
            var k = Math.exp(-f.mergeT * 4.5) * Math.abs(Math.cos(f.mergeT * 11));
            r *= 1 + 0.7 * k;
            y -= pr * 1.1 * k;
          }
          ctx.globalAlpha = alpha;
          ctx.fillStyle = '#7fe3ff';
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
          ctx.lineWidth = Math.max(1.5, r * 0.2);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.26, 0, TAU); ctx.fill();
        } else {
          ctx.globalAlpha = alpha * 0.6;
          ctx.lineWidth = Math.max(1.5, r * 0.16);
          ctx.strokeStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(x, y, r * 0.86, 0, TAU); ctx.stroke();
        }
      }
    } catch (err) { warnOnce('drawPips', err); }
    ctx.restore();
  }

  /* ───────────── 对外接口 ───────────── */

  function placeLauncher(world, view) {
    var sf = safeOf(view);
    world.launcher.x = (sf.left + view.w - sf.right) / 2;      // 安全区的水平中点
    world.launcher.y = view.h - sf.bottom - 60 * view.s;       // 底座让出底部手势条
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
        if (f.big && f.merged > 0) {
          // 身上有泡泡的大家伙必须留在屏幕里
          var rs = safeOf(view);
          m = Math.min(f.type.size * view.s, (view.w - rs.left - rs.right) * 0.35);
          f.x = clamp(f.x, rs.left + m, view.w - rs.right - m);
          if (f.state === 'caught') f.y = clamp(f.y, -m, view.h - 60 * view.s);
        }
      }
      if (world.school) world.school.lead.x *= kx;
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

  /* ───────────── 晚安（v15）：海里的生物慢慢游到下方睡着 ───────────── */

  function nightTarget(f, view) {
    var s = view.s, sf = safeOf(view), m = f.r * 1.1 + 16 * s;
    var x = f.x;
    if (x < m || x > view.w - m) x = x < view.w / 2 ? rand(m, view.w * 0.35) : rand(view.w * 0.65, view.w - m);   // 屏幕外的游进来
    var y;
    if (f.type.motion === 'crawl') y = fishBaseY(f, view, f.r);
    else if (f.big) y = view.h - sf.bottom - 120 * s - f.r * 0.45;
    else y = view.h - sf.bottom - rand(100, 235) * s - f.r * 0.3;
    f.nt = { x: clamp(x, Math.min(m, view.w / 2), Math.max(view.w - m, view.w / 2)), y: y, k: 0, tt: num(nightNow, 0) };
  }

  function nightStep(f, dt, view) {
    var s = view.s;
    f.r = fishRadius(f, view);
    if (!f.nt) nightTarget(f, view);
    var nt = f.nt, dx = nt.x - f.x, dy = nt.y - f.y, d = Math.sqrt(dx * dx + dy * dy);
    nt.tt += dt * (1 - 0.65 * nt.k);
    if (d > 2 && nt.k <= 0) {
      var step = Math.min(d, clamp(d * 0.7, 36 * s, 130 * s) * dt);     // 慢慢游，快到了更慢
      f.x += dx / d * step;
      f.y += dy / d * step;
      if (Math.abs(dx) > f.r * 0.3) f.dir = dx > 0 ? 1 : -1;
      f.effort = 0.15;
    } else {
      nt.k = Math.min(1, nt.k + dt / 1.2);                              // 到了：睡着
      f.effort = 0;
    }
    f.face = f.mv && f.mv.back ? -f.dir : f.dir;
    f.pitch = 0; f.flee = 0; f.scare = 0; f.shiver = 0; f.hideT = 0; f.hunted = null; f.bite = 0;
  }

  var nightNow = 0;
  function updateNight(world, dt, view) {
    var fs = world.fishes, i, w, f, keep;
    if (!world.night) {
      // 刚入夜：泡泡、彩虹网、泡泡雨、鱼群队形、聚集点都收掉；事件由 main 清
      world.night = 0.0001;
      world.bubbles.length = 0;
      world.rain.length = 0;
      world.net = null;
      world.shake = 0;
      world.hintFish = null; world.hintAlpha = 0;
      world.zaps.length = 0;
      world.timers.length = 0;
      world.party = null;
      try { if (world.school) dissolveSchool(world, view); } catch (err) { world.school = null; }
      try { if (world.gather) endGather(world); } catch (err2) { world.gather = null; }
      world.gatherOut = null;
    }
    world.night = Math.min(1, world.night + dt / 4);
    if (world.snowA > 0) world.snowA = Math.max(0, world.snowA - dt * 1.5);   // 飘雪跟着淡掉
    world.freezeK = 1;
    updateFlights(world, dt, view);                     // 正在飞的道具图标照常落地（库存已经扣了）
    for (i = 0, w = 0; i < fs.length; i++) {
      f = fs[i];
      if (f.cheer) stepCheer(f, dt);
      keep = true;
      if (f.state === 'struggle') {                     // 挣扎中的：泡泡轻轻散掉，不算逃跑
        f.state = 'swim'; f.sg = null; f.pk = null;
        f.bubbleR = 0; f.ox = 0; f.oy = 0; f.rainMark = false;
      }
      if (f.state === 'swim') {
        if (f.big) { f.merged = 0; f.bR = 0; f.warn = 0; }
        if (f.pd) endHunt(f);
        f.sch = null;
        nightStep(f, dt, view);
      } else {
        keep = updateFish(world, f, dt, view);          // 已经包住正在飘走的 / 被吞的：走完
      }
      if (keep) fs[w++] = f;
      else f.out = true;
    }
    fs.length = w;
    updateParticles(world, dt, view);
  }

  /** 从晚安回来（main 通常会直接重建 world；这里是不重建时的兜底）。 */
  function wakeWorld(world) {
    world.night = 0;
    for (var i = 0; i < world.fishes.length; i++) {
      var f = world.fishes[i];
      if (f.nt) { f.nt = null; if (f.opts) f.opts.sleep = 0; }
    }
  }

  /* ───────────── 小鱼缸（v15）：与海里的 world 完全分开 ───────────── */

  var TANK_SCALE = 0.95;        // 缸里的生物比海里略小一点（长大后正好）
  // 装饰的尺寸（× view.s，按价位从小到大）和它的 高 × 宽（× size，与美术 drawDeco 的实际外形一致，命中判定用）
  var TANK_DECO = {
    weed: [150, 1.0, 0.68], coral: [120, 0.9, 0.96], anemone: [115, 0.89, 0.82], rock: [110, 0.61, 1.15],
    bubbler: [100, 0.42, 0.84], chest: [105, 0.64, 1.0], castle: [200, 1.0, 1.04], ship: [185, 0.93, 1.25],
    lighthouse: [210, 0.96, 0.4], rainbowarch: [170, 0.84, 1.72]
  };
  var TANK_DECO_DEF = [120, 0.9, 0.9];
  function decoDim(id) { return Object.prototype.hasOwnProperty.call(TANK_DECO, id) ? TANK_DECO[id] : TANK_DECO_DEF; }
  /** 装饰的缩放倍率（乘在 view.s 上）：竖屏缸窄时把宽装饰缩小，单个装饰最宽占水域的 30%。 */
  function decoS(id, R, s) {
    var dm = decoDim(id), w = dm[0] * dm[2] * s;
    return w > 0 && R && R.w > 0 ? s * Math.min(1, R.w * 0.3 / w) : s;
  }
  var TANK_FOOD_MAX = 3;        // 同一时刻最多几撮鱼食
  var TANK_FULL_AFTER = 3;      // 连吃几撮算吃饱
  var TANK_FULL_TIME = 10;      // 吃饱后转圈多久（秒），之后又会饿
  var TANK_FX_MAX = 90;
  var TR = { x: 0, y: 0, w: 0, h: 0, floor: 0 };
  var TANK_OPTS_DEF = { slots: 6, maxDecos: 8, speed: 0.45, grow: [8, 20, 40], growSize: [1, 1.12, 1.24, 1.36] };

  function tankCfg() {
    var T = cfg().TANK;
    return T && typeof T === 'object' ? T : TANK_OPTS_DEF;
  }

  function tankState() {
    var st = Game.state, tk = st && st.tank;
    return tk && typeof tk === 'object' ? tk : null;
  }

  /** 缸内水域（结果放在 TR，复用）：x/y/w/h 为生物能游的范围，floor 为缸底（装饰的落脚线）。 */
  function tankRect(view) {
    var s = view.s, A = Game.Art, r = null;
    if (A && typeof A.tankRect === 'function') {
      try { r = A.tankRect(view); } catch (err) { warnOnce('Art.tankRect', err); r = null; }
    }
    if (r && r.w > 0 && r.h > 0 && isFinite(r.x) && isFinite(r.y) && isFinite(r.floor)) {
      // 美术的约定：x/y/w/h 是玻璃内侧水域，生物在 y + 40×s … floor 之间活动
      TR.x = r.x; TR.w = r.w; TR.floor = r.floor;
      TR.y = Math.min(r.y + 40 * s, r.floor - 100 * s);
      TR.h = TR.floor - TR.y;
      return TR;
    }
    var sf = safeOf(view);
    var x0 = sf.left + 26 * s, x1 = view.w - sf.right - 26 * s;
    var y0 = sf.top + 104 * s, y1 = view.h - sf.bottom - 120 * s;
    if (x1 - x0 < 120 * s) { x0 = view.w / 2 - 60 * s; x1 = view.w / 2 + 60 * s; }
    if (y1 - y0 < 140 * s) y0 = y1 - 140 * s;
    TR.x = x0; TR.y = y0; TR.w = x1 - x0; TR.h = y1 - y0; TR.floor = y1;
    return TR;
  }

  function tankLevel(love) {
    var g = tankCfg().grow, lv = 0;
    love = num(love, 0);
    for (var i = 0; Array.isArray(g) && i < g.length; i++) if (love >= num(g[i], Infinity)) lv = i + 1;
    return lv;
  }

  function tankSize(lv) {
    var gs = tankCfg().growSize;
    return clamp(num(Array.isArray(gs) ? gs[Math.min(lv, gs.length - 1)] : NaN, 1 + 0.12 * lv), 0.3, 3);
  }

  function tankFx(tank, p) {
    if ((p.kind === 'sparkle') && quiet()) { tank.qn = !tank.qn; if (tank.qn) return; }
    if (tank.fx.length >= TANK_FX_MAX) tank.fx.shift();
    tank.fx.push(p);
  }

  function tankHeart(tank, f, s) {
    tankFx(tank, { kind: 'heart', x: f.x + rand(-0.2, 0.2) * f.r, y: f.y - f.r * 0.9, vx: rand(-12, 12) * s, vy: -rand(60, 85) * s, g: 0, r: Math.max(14 * s, f.r * 0.42), age: 0, life: 1.1 });
  }

  function tankBubble(tank, x, y, s, delay) {
    tankFx(tank, { kind: 'bub', x: x + rand(-8, 8) * s, y: y, vx: rand(-14, 14) * s, vy: -rand(70, 120) * s, g: -20 * s, r: rand(6, 12) * s, age: -num(delay, 0), life: rand(1.1, 1.7) });
  }

  function tankMake(ent, type, view) {
    var R = tankRect(view), s = view.s;
    var f = {
      ent: ent, type: type, state: 'swim', big: false,
      rk: 1, sk: rand(0.85, 1.15),
      dir: Math.random() < 0.5 ? 1 : -1,
      phase: rand(0, TAU),
      x: R.x + rand(0.15, 0.85) * R.w, y: 0, by: 0, ty: 0, yo: 0,
      r: num(type.size, 40) * s * TANK_SCALE,
      sz: tankSize(tankLevel(ent.love)), lv: -1,
      pop: 0,                    // 刚放进来：从小变大
      wander: rand(1, 5), turnT: rand(4, 9),
      fed: 0, fullT: 0, ang: 0, spin: 1,
      happyT: 0, cheer: null,
      variant: 0, shiny: false, skin: type
    };
    initMove(f);
    f.opts = { effort: 0, happy: false, puff: 0, tuck: 0 };
    f.by = f.ty = f.type.motion === 'crawl' ? R.floor - f.r * 0.6 : R.y + rand(0.15, 0.8) * R.h;
    f.y = f.by;
    return f;
  }

  function tankDress(f) {
    var ent = f.ent, vs = f.type.variants, vn = Array.isArray(vs) ? vs.length : 0;
    var v = clamp(Math.floor(num(ent.variant, 0)), 0, vn);
    if (v === f.variant && f.skinOk) return;
    f.variant = v;
    f.skinOk = true;
    setSkin(f);
  }

  function tankSync(tank, view) {
    var tk = tankState(), list = tk && Array.isArray(tk.fish) ? tk.fish : [];
    var old = tank.fish, next = [], i, j, ent, f, type;
    for (i = 0; i < list.length; i++) {
      ent = list[i];
      f = null;
      if (!ent) { next.push(null); continue; }
      for (j = 0; j < old.length; j++) if (old[j] && old[j].ent === ent) { f = old[j]; old[j] = null; break; }
      if (!f) {
        // 存档重新载入后对象换了：同一种的沿用（位置不变）
        for (j = 0; j < old.length; j++) {
          if (old[j] && old[j].type.id === ent.id && list.indexOf(old[j].ent) < 0) { f = old[j]; old[j] = null; f.ent = ent; break; }
        }
      }
      if (!f) {
        type = typeById(ent.id);
        if (!type) { next.push(null); continue; }
        f = tankMake(ent, type, view);
      }
      tankDress(f);
      next.push(f);
    }
    tank.fish = next;
    tank.n = list.length;
  }

  function tankStale(tank) {
    var tk = tankState(), list = tk && Array.isArray(tk.fish) ? tk.fish : null;
    if (!list) return tank.fish.length > 0;
    if (list.length !== tank.fish.length) return true;
    for (var i = 0; i < list.length; i++) {
      var f = tank.fish[i];
      if (f ? f.ent !== list[i] : (list[i] && typeById(list[i].id))) return true;
    }
    return false;
  }

  function tankNearestFood(tank, f, crawl) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < tank.food.length; i++) {
      var q = tank.food[i];
      if (q.fade > 0) continue;
      var dx = q.x - f.x, dy = crawl ? 0 : q.y - f.y, d = dx * dx + dy * dy;
      if (d < bestD) { best = q; bestD = d; }
    }
    return best;
  }

  function tankEat(tank, f, index, q, view) {
    var s = view.s, i;
    i = tank.food.indexOf(q);
    if (i >= 0) tank.food.splice(i, 1);
    f.fed++;
    f.happyT = 0.9;
    if (f.fed >= TANK_FULL_AFTER) { f.fullT = TANK_FULL_TIME; f.ang = rand(0, TAU); f.spin = Math.random() < 0.5 ? 1 : -1; }
    for (i = 0; i < 5; i++) {
      tankFx(tank, { kind: 'sparkle', x: q.x, y: q.y, vx: rand(-70, 70) * s, vy: rand(-90, 20) * s, g: 120 * s, r: rand(5, 9) * s, color: i % 2 ? '#ffd9a0' : '#ffffff', age: 0, life: rand(0.3, 0.5) });
    }
    tankHeart(tank, f, s);
    playSound('eat');
    act('onTankEat', index);
  }

  function tankStep(tank, f, index, dt, view, R) {
    var s = view.s, K = clamp(num(tankCfg().speed, 0.45), 0.05, 3), m = f.mv;
    var crawl = f.type.motion === 'crawl';

    // 成长：love 过了门槛 → 慢慢变大 + 一圈闪光（音效和语音由 main 播）
    var lv = tankLevel(f.ent.love);
    if (f.lv >= 0 && lv > f.lv) {
      tankFx(tank, { kind: 'ring', x: f.x, y: f.y, r0: f.r * 0.7, r1: f.r * 2.4, lw: Math.max(3, 6 * s), color: '#fff3a0', age: 0, life: 0.7 });
      for (var gi = 0; gi < 10; gi++) {
        var ga = TAU * gi / 10;
        tankFx(tank, { kind: 'sparkle', x: f.x + Math.cos(ga) * f.r, y: f.y + Math.sin(ga) * f.r, vx: Math.cos(ga) * 150 * s, vy: Math.sin(ga) * 150 * s, g: 0, r: rand(8, 13) * s, color: pick(SPARKLE_COLORS), age: 0, life: rand(0.5, 0.8) });
      }
      f.cheer = { anim: 'hop', t: 0, dur: CHEER_DUR.hop };
      f.happyT = 1.5;
    }
    f.lv = lv;
    f.sz += (tankSize(lv) - f.sz) * Math.min(1, dt * 2.5);
    if (f.pop < 1) f.pop = Math.min(1, f.pop + dt / 0.4);
    f.r = num(f.type.size, 40) * s * f.sz * TANK_SCALE;
    if (f.cheer) stepCheer(f, dt);
    if (f.happyT > 0) f.happyT -= dt;
    if (f.fullT > 0) { f.fullT -= dt; if (!(f.fullT > 0)) { f.fullT = 0; f.fed = 0; } }

    var left = R.x + f.r, right = R.x + R.w - f.r, top = R.y + f.r, bot = R.floor - f.r * 1.15;
    if (right < left) left = right = R.x + R.w / 2;
    if (bot < top) top = bot = (R.y + R.floor) / 2;
    var floorY = R.floor - f.r * 0.6;

    f.mt += dt * K;
    styleK(m, frac(f.mt / m.period));
    var v0 = num(f.type.speed, 60) * s * f.sk * K;
    var food = f.fullT > 0 ? null : tankNearestFood(tank, f, crawl);
    var vx = 0, vy = 0, bobK = 1;

    if (food) {
      // 看见鱼食：游过去吃（贴底爬的只会横着走到它下面，等它沉下来）
      var dx = food.x - f.x, dy = crawl ? 0 : food.y - f.by, d = Math.sqrt(dx * dx + dy * dy);
      var sp = Math.max(v0 * 2.4, 120 * s);
      var reach = f.r * 0.55 + 12 * s;
      if (d > 1) { var stp = Math.min(1, d / (sp * Math.max(dt, 0.001))); vx = dx / d * sp * stp; vy = dy / d * sp * stp; }
      if (Math.abs(dx) > f.r * 0.25) f.dir = dx > 0 ? 1 : -1;
      f.effort = 0.8;
      bobK = 0.25;
      if (d <= reach && (!crawl || food.y >= f.y - f.r * 1.6)) { tankEat(tank, f, index, food, view); vx = 0; vy = 0; }
      f.ty = f.by;
    } else if (f.fullT > 0 && !crawl) {
      // 吃饱了：慢悠悠地转圈
      f.ang += dt * 0.9 * f.spin;
      var rr = f.r * 1.3;
      vx = -Math.sin(f.ang) * rr * 0.9 * f.spin;
      vy = Math.cos(f.ang) * rr * 0.9 * f.spin * 0.6;
      if (Math.abs(vx) > rr * 0.25) f.dir = vx > 0 ? 1 : -1;
      f.effort = 0.12;
      f.ty = f.by;
    } else {
      vx = f.dir * v0 * MV.k;
      f.effort = MV.e;
      f.turnT -= dt;
      if (f.turnT <= 0) { f.turnT = rand(5, 11); if (Math.random() < 0.45) f.dir = -f.dir; }
      f.wander -= dt;
      if (f.wander <= 0) { f.wander = rand(4, 9); f.ty = rand(top, bot); }
      var want = (crawl ? floorY : clamp(f.ty, top, bot)) - f.by, vm = Math.max(14 * s, v0 * 0.5) * dt;
      f.by += clamp(want, -vm, vm);
    }
    f.x += vx * dt;
    f.by += vy * dt;
    if (f.x < left) { f.x = left; if (!food && f.dir < 0) f.dir = 1; }
    else if (f.x > right) { f.x = right; if (!food && f.dir > 0) f.dir = -1; }
    // 追鱼食时可以再往下探一点（够得着沉在缸底的那一撮）
    f.by = clamp(f.by, top, crawl ? Math.max(top, floorY) : Math.max(bot, R.floor - f.r * 0.7));   // 平时的目标高度不超过 bot，吃完会自己慢慢游回来

    var amp = crawl ? f.r * 0.08 : Math.min(f.r * 0.35, Math.max(m.bob, m.pitch ? 0.3 : 0.12) * f.r);
    f.yo = moveYOffset(f, m, f.mt) * amp * bobK;
    f.y = f.by + f.yo;
    f.face = m.back ? -f.dir : f.dir;
  }

  function tankDecoX(d, R) { return R.x + R.w * (0.06 + 0.88 * clamp(num(d && d.x, 0.5), 0, 1)); }

  function tankUpdate(tank, dt, t, view) {
    var s = view.s, R = tankRect(view), i, w, q, p;
    if (tankStale(tank)) tankSync(tank, view);

    // 鱼食：慢慢沉下去，落到缸底待一会儿再化掉
    var restY = R.floor - 9 * s;
    for (i = 0, w = 0; i < tank.food.length; i++) {
      q = tank.food[i];
      q.t += dt;
      if (q.y < restY) {
        q.y = Math.min(restY, q.y + 46 * s * dt);
        q.x = clamp(q.x + Math.sin(q.t * 2.3 + q.seed * 9) * 10 * s * dt, R.x + 8 * s, R.x + R.w - 8 * s);
      } else {
        q.rest += dt;
        if (q.rest > 10) q.fade += dt;
      }
      if (q.fade < 1) tank.food[w++] = q;
    }
    tank.food.length = w;

    for (i = 0; i < tank.fish.length; i++) if (tank.fish[i]) tankStep(tank, tank.fish[i], i, dt, view, R);

    // 装饰的小动画；气泡石平时也会自己冒泡泡
    var tk = tankState(), decos = tk && Array.isArray(tk.decos) ? tk.decos : [];
    for (var id in tank.anims) {
      if (!Object.prototype.hasOwnProperty.call(tank.anims, id)) continue;
      var an = tank.anims[id];
      an.t += dt;
      if (an.t >= an.dur) delete tank.anims[id];
    }
    tank.bubT -= dt;
    if (tank.bubT <= 0) {
      tank.bubT = rand(0.9, 1.6);
      for (i = 0; i < decos.length; i++) {
        if (decos[i] && decos[i].id === 'bubbler') tankBubble(tank, tankDecoX(decos[i], R), R.floor - decoDim('bubbler')[0] * decoDim('bubbler')[1] * decoS('bubbler', R, s) * 0.9, s, 0);
      }
    }

    for (i = 0, w = 0; i < tank.fx.length; i++) {
      p = tank.fx[i];
      p.age += dt;
      if (p.age > 0) {
        if (p.vx) p.x += p.vx * dt;
        if (p.vy) p.y += p.vy * dt;
        if (p.g) p.vy += p.g * dt;
        if (p.kind === 'bub' && p.y < R.y - 20 * s) p.age = p.life;      // 泡泡升到水面就没了
      }
      if (p.age < p.life) tank.fx[w++] = p;
    }
    tank.fx.length = w;
  }

  function tankDraw(ctx, tank, view, t) {
    var s = view.s, R = tankRect(view), i, f, q, p;
    BUBBLE_OPTS.style = 'plain'; BUBBLE_OPTS.level = 1; BUBBLE_OPTS.shield = false;

    // 鱼食：一小撮颗粒
    for (i = 0; i < tank.food.length; i++) {
      q = tank.food[i];
      var fa = (1 - clamp(q.fade, 0, 1)) * clamp(q.t / 0.15, 0, 1);
      for (var g = 0; g < 5; g++) {
        var ga = q.seed * 20 + g * 2.4, gr = (g ? 7 : 0) * s * (1 + 0.25 * Math.sin(q.t * 3 + g));
        fbCircle(ctx, q.x + Math.cos(ga) * gr, q.y + Math.sin(ga) * gr * 0.7, (g % 2 ? 3.2 : 4) * s, g % 2 ? '#ffb86b' : '#e8894a', null, fa);
      }
    }

    // 装饰：在生物后面
    var tk = tankState(), decos = tk && Array.isArray(tk.decos) ? tk.decos : [];
    for (i = 0; i < decos.length; i++) {
      var d = decos[i];
      if (!d || d.id === undefined) continue;
      var an = tank.anims[d.id];
      art('drawDeco', ctx, d.id, tankDecoX(d, R), R.floor, decoDim(d.id)[0] * decoS(d.id, R, s), t, an ? clamp(an.t / an.dur, 0, 1) : 0);   // 美术未就绪时跳过
    }

    // 生物
    for (i = 0; i < tank.fish.length; i++) {
      f = tank.fish[i];
      if (!f) continue;
      var o = f.opts, posing = cheerPose(f), k = f.pop < 1 ? 0.3 + 0.7 * smooth01(f.pop) : 1;
      o.effort = clamp(num(f.effort, 0), 0, 1);
      o.happy = f.happyT > 0 || posing;
      o.puff = CH.puff; o.tuck = CH.tuck;
      ctx.save();
      try {
        ctx.translate(f.x + CH.dx, f.y + CH.dy);
        if (CH.rot) ctx.rotate(CH.rot);
        if (CH.sx !== 1 || CH.sy !== 1 || k !== 1) ctx.scale(CH.sx * k, CH.sy * k);
        paintFish(ctx, f, 0, 0, t, o);
      } catch (err) { warnOnce('tankDraw', err); }
      ctx.restore();
    }

    // 爱心、闪光、小泡泡
    for (i = 0; i < tank.fx.length; i++) {
      p = tank.fx[i];
      if (p.age <= 0) continue;
      if (p.kind === 'heart' && !(Game.Art && typeof Game.Art.drawHeart === 'function')) {
        var hu = clamp(p.age / p.life, 0, 1);
        fbCircle(ctx, p.x, p.y, p.r * 0.5, '#ff7fa8', null, hu > 0.6 ? (1 - hu) / 0.4 : 1);
      } else paintParticle(ctx, p, t);
    }
  }

  function tankFishAt(tank, x, y, view) {
    var best = -1, bestD = Infinity, s = view.s;
    for (var i = 0; i < tank.fish.length; i++) {
      var f = tank.fish[i];
      if (!f) continue;
      var d = Math.sqrt((x - f.x) * (x - f.x) + (y - f.y) * (y - f.y)), reach = Math.max(f.r * 1.3, 46 * s);
      if (d <= reach && d < bestD) { best = i; bestD = d; }
    }
    return best;
  }

  function tankDecoAt(tank, x, y, view) {
    var tk = tankState(), decos = tk && Array.isArray(tk.decos) ? tk.decos : [];
    var R = tankRect(view), s = view.s;
    for (var i = decos.length - 1; i >= 0; i--) {
      var d = decos[i];
      if (!d) continue;
      var ds = decoS(d.id, R, s), dm = decoDim(d.id), hh = dm[0] * dm[1] * ds, hw = Math.max(dm[0] * dm[2] * ds * 0.5, 36 * s);
      if (Math.abs(x - tankDecoX(d, R)) <= hw && y <= R.floor + 14 * s && y >= R.floor - Math.max(hh, 60 * s)) return d.id;
    }
    return null;
  }

  function tankDrop(tank, x, y, view) {
    if (tank.food.length >= TANK_FOOD_MAX) return false;
    var R = tankRect(view), s = view.s;
    tank.food.push({
      x: clamp(num(x, R.x + R.w / 2), R.x + 12 * s, R.x + R.w - 12 * s),
      y: clamp(num(y, R.y), R.y + 6 * s, R.floor - 14 * s),
      t: 0, rest: 0, fade: 0, seed: Math.random()
    });
    return true;
  }

  function tankTrick(tank, index, view) {
    var f = tank.fish[index];
    if (!f) return false;
    var anim = 'wiggle', list = f.type.react;
    for (var i = 0; Array.isArray(list) && i < list.length; i++) {
      var r = list[i];
      if (r && r.kind === 'cheer' && r.on === 'catch' && CHEER_DUR[r.anim]) { anim = r.anim; break; }
    }
    f.cheer = { anim: anim, t: 0, dur: CHEER_DUR[anim] };
    f.happyT = Math.max(f.happyT, 1.2);
    var s = validView(view) ? view.s : (validView(Game.view) ? Game.view.s : 1);
    tankHeart(tank, f, s);
    if (anim === 'spout') {
      for (i = 0; i < 8; i++) {
        tankFx(tank, { kind: 'sparkle', x: f.x + rand(-0.1, 0.1) * f.r, y: f.y - f.r * 0.8, vx: rand(-40, 40) * s, vy: -rand(220, 340) * s, g: 620 * s, r: rand(7, 11) * s, color: i % 3 ? '#9fe3ff' : '#ffffff', age: 0, life: rand(0.5, 0.8) });
      }
    }
    return true;
  }

  function tankDecoAnim(tank, decoId, view) {
    var tk = tankState(), decos = tk && Array.isArray(tk.decos) ? tk.decos : [], d = null, i;
    for (i = 0; i < decos.length; i++) if (decos[i] && decos[i].id === decoId) { d = decos[i]; break; }
    if (!d) return false;
    tank.anims[decoId] = { t: 0, dur: decoId === 'chest' ? 1.6 : (decoId === 'bubbler' ? 1.8 : 1.1) };
    var v = validView(view) ? view : Game.view;
    if (!validView(v)) return true;
    var R = tankRect(v), s = v.s, x = tankDecoX(d, R), dm = decoDim(decoId), ds = decoS(decoId, R, s), hh = dm[0] * dm[1] * ds, ww = dm[0] * dm[2] * ds;
    if (decoId === 'bubbler') for (i = 0; i < 9; i++) tankBubble(tank, x, R.floor - hh * 0.9, s, i * 0.12);
    else if (decoId === 'chest') for (i = 0; i < 4; i++) tankBubble(tank, x, R.floor - hh * 0.8, s, 0.25 + i * 0.15);
    else {
      for (i = 0; i < 5; i++) {
        tankFx(tank, { kind: 'sparkle', x: x + rand(-0.4, 0.4) * ww, y: R.floor - rand(0.4, 0.95) * hh, vx: rand(-30, 30) * s, vy: -rand(30, 80) * s, g: 0, r: rand(7, 11) * s, color: pick(SPARKLE_COLORS), age: -i * 0.05, life: rand(0.4, 0.7) });
      }
    }
    return true;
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
        hintAlpha: 0,
        bigTimer: null,     // 距下一只大家伙出场的秒数（只在 play 场景里走）
        lastBigId: null,
        timers: [],         // 延迟的小烟花
        shake: 0,
        rain: [],           // 泡泡雨：每一滴还要等多少秒
        freezeK: 1,         // 冰雪花的速度倍率（平滑过渡）
        snowA: 0,           // 飘雪层的不透明度（平滑过渡）
        spd: 1,             // 本帧所有生物的速度倍率 = 难度 × 关卡 × freezeK
        net: null,          // 正在扫过的彩虹网
        netSeq: 0,
        flights: [],        // 正在飞向作用对象的道具图标（v10）
        glow: 0,            // 贝壳被道具点亮的余辉
        glowColor: '#ffffff',
        dir: null,          // 节奏导演（v12；没有 CONFIG.PACING 时不用）
        school: null,       // 正在过境的鱼群
        schoolSeq: 0,
        party: null,        // 热闹期的放宽参数
        rescues: [],        // 正在从捕食者肚子里蹦出来的小鱼
        gather: null,       // 聚集点（v13）：{ x, y, r, time, duration, kind }
        gatherOut: null,    // 刚结束、画面还在淡出的聚集点
        whirlLeft: 0,
        zaps: [],           // 正在闪的电（v11）
        dimT: 0,            // 熄灯不生效时的那一下闪
        puffs: [],          // 泡泡升级时贝壳吐出来展示的小泡泡
        puffQueue: []
      };
    },

    update: function (world, dt, t, view) {
      if (!world || !validView(view)) return;
      dt = clamp(num(dt, 0), 0, 0.1);
      var i, w;

      handleResize(world, view);
      placeLauncher(world, view);
      world.launcher.recoil = Math.max(0, world.launcher.recoil - dt * 4);

      if (night()) { nightNow = num(t, 0); updateNight(world, dt, view); return; }   // v15 晚安：只剩"游到下方睡着"
      if (world.night) wakeWorld(world);

      // 速度倍率：难度立即生效；冰雪花平滑地慢下来 / 恢复
      var frozen = fx('freeze');
      var fzTarget = frozen ? clamp(num(frozen.speedMul, 0.25), 0.05, 1) : 1;
      world.freezeK += (fzTarget - world.freezeK) * Math.min(1, dt * 3);
      if (Math.abs(fzTarget - world.freezeK) < 0.003) world.freezeK = fzTarget;
      world.snowA += ((frozen ? 1 : 0) - world.snowA) * Math.min(1, dt * 2.5);
      if (Math.abs((frozen ? 1 : 0) - world.snowA) < 0.01) world.snowA = frozen ? 1 : 0;
      world.spd = Math.max(0, num(diff().speed, 1)) * Math.max(0, num(level().speed, 1)) * world.freezeK;

      updateFlights(world, dt, view);
      updateReacts(world, dt, view);
      updateRain(world, dt, view);
      updateNet(world, dt, view);

      updateGather(world, dt, view);                    // v13：聚集点
      var directed = updateDirector(world, dt, view);   // v12：节奏导演（可能生成鱼群 / 捕食者 / 稀有 / 大家伙）
      updateSchool(world, dt, view);
      updateRequest(world, dt, view);                   // v16：请求要的生物太久没出现就主动来一只

      // 鱼
      var fs = world.fishes;
      for (i = 0, w = 0; i < fs.length; i++) {
        if (fs[i].cheer) stepCheer(fs[i], dt);
        if (updateFish(world, fs[i], dt, view)) fs[w++] = fs[i];
        else {
          fs[i].out = true;                               // 离场了（导演 / 捕食者据此收尾）
          if (fs[i].visitor && fs[i].state === 'swim') act('onVisitorLeave');   // v17：客人没被抓到、游走了
          if (fs[i].pd) endHunt(fs[i]);
          if (world.hintFish === fs[i]) world.hintFish = null;
        }
      }
      fs.length = w;
      if (world.rescues.length) updateRescues(world, dt, view);

      // 泡泡
      var bs = world.bubbles;
      for (i = 0, w = 0; i < bs.length; i++) {
        if (updateBubble(world, bs[i], dt, view)) bs[w++] = bs[i];
        else if (bs[i].rain && bs[i].target) bs[i].target.rainMark = false;   // 这一滴没包住它：放回候选
      }
      bs.length = w;

      // 生成（放在碰撞之后：刚被包走的鱼当帧就补上）
      var party = world.party;                            // 热闹期：同屏上限提高、生成间隔缩短
      var lim = fishLimits(view, party ? party.maxFish : 0), n = countSwimming(world);
      if (!world.seeded) {
        // 开场直接在屏幕里放几只，避免一开始空荡荡
        world.seeded = true;
        while (n < lim.min) { if (!spawnFish(world, view, true)) break; n++; }
      }
      while (n < lim.min) { if (!spawnFish(world, view, false)) break; n++; }
      world.spawnTimer += dt;
      if (world.spawnTimer >= (party ? party.interval : num(cfg().SPAWN_INTERVAL, 1.2))) {
        world.spawnTimer = 0;
        if (n < lim.max) spawnFish(world, view, false);
      }

      if (!directed) updateBigSpawn(world, dt, view);     // 有导演时，大家伙由 big 事件安排
      updateTimers(world, dt, view);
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

      // 点在挣扎中的泡泡上：加固一次，不发射新泡泡（返回 false，main 不播发射音）
      var sf0 = struggleAt(world, tx, ty, view);
      if (sf0) { secureTap(world, sf0, view); return false; }

      // v14：点中一个停着的空泡泡（点击处没有可捕获的小型生物）：戳破它，碎成 3 个小泡泡往上飘，不发射
      var pb = pokeAt(world, tx, ty, view);
      if (pb) { pokeBubble(world, pb, view); return 'poke'; }

      // 被电麻了（v11）：贝壳吐不出泡泡，只是抖一下；返回 'stunned'，由 main 播提示音
      if (debuff('stun')) {
        world.launcher.recoil = Math.max(world.launcher.recoil, 0.5);
        return 'stunned';
      }

      var active = 0, i;
      for (i = 0; i < world.bubbles.length; i++) if (!world.bubbles[i].rain) active++;   // 泡泡雨不占名额
      var cap = maxBubbles();                    // 贝壳等级决定同时在飞的上限（v10）
      if (active >= cap) { fullPuff(world, tx, ty, view); return 'full'; }   // v14：也给个回应

      placeLauncher(world, view);
      var L = world.launcher, s = view.s;
      tx = clamp(tx, 0, view.w);
      ty = clamp(ty, 0, view.h);
      var tapX = tx, tapY = ty, spd = shellSpeed();
      var sting = debuff('sting');               // 被蜇了（v11）：泡泡飞得慢
      stingNow = !!sting;
      if (sting) spd *= clamp(num(sting.slow, 0.5), 0.1, 1);
      // 小磁铁：点哪里都自动瞄准离点击处最近的生物；没有生物就照常飞向点击处
      var target = fx('magnet') ? nearestFish(world, tx, ty, view) : null;
      if (target) { tx = clamp(target.x, 0, view.w); ty = clamp(target.y, 0, view.h); }
      // 提前量：点在一条小鱼身上时，泡泡飞向它在泡泡到达那一刻所在的位置（起伏再大、游得再快也点得中）
      var lagK = num(diff().hit, 1); lagK *= lagK;
      var hs = hitScale(), lead = null, leadD = Infinity, bigUnder = false, i2, lf, ld, lagged = false, leadLag = false;
      if (!target) {
        for (i2 = 0; i2 < world.fishes.length; i2++) {
          lf = world.fishes[i2];
          if (!catchable(lf)) continue;
          ld = Math.sqrt((tx - lf.x) * (tx - lf.x) + (ty - lf.y) * (ty - lf.y));
          if (lf.big) { if (ld <= lf.r * hs) bigUnder = true; continue; }
          if (ld > lf.r * hs) {
            // 手指慢半拍：点在它刚刚游过的地方（身后 LAG_TIME 秒的路程以内）也算点在它身上
            // 沿它刚才的实际路线（含起伏）往回找几个点；越难的难度，容许的"慢半拍"越短
            if (!lf.mv) continue;
            var lagMax = LAG_TIME * lagK, best = Infinity, bestBack = 0;
            for (var q = 1; q <= 5; q++) {
              predictFish(world, lf, -lagMax * q / 5, view);
              var dq = Math.sqrt((tx - PRED.x) * (tx - PRED.x) + (ty - PRED.y) * (ty - PRED.y));
              if (dq < best) { best = dq; bestBack = Math.abs(PRED.x - lf.x); }
            }
            if (best > lf.r * hs) continue;
            ld = best + bestBack + lf.r;      // 真正点在身上的优先
            lagged = true;
          } else {
            lagged = false;
          }
          if (ld < leadD) { lead = lf; leadD = ld; leadLag = lagged; }
        }
        if (lead && !bigUnder && lead.mv) {
          var mouth0 = 46 * s;
          var d0 = Math.max(0, Math.sqrt((tx - L.x) * (tx - L.x) + (ty - L.y) * (ty - L.y)) - mouth0);
          var T = Math.min(MAX_FLY_TIME, d0 / (num(cfg().BUBBLE_SPEED, 900) * s)) / spd + 0.06;
          predictFish(world, lead, T, view);
          if (leadLag) {
            tx = clamp(PRED.x, 0, view.w);                   // 点在身后：直接飞向它届时的位置
            ty = clamp(PRED.y, 0, view.h);
          } else {
            tx = clamp(tx + (PRED.x - lead.x), 0, view.w);   // 保留手指相对鱼的偏移，只加上鱼的位移
            ty = clamp(ty + (PRED.y - lead.y), 0, view.h);
          }
        }
      }
      var angle = Math.atan2(ty - L.y, tx - L.x);
      // 贝壳只朝上半圈转；点在它下方时泡泡仍然飞到手指处
      if (angle > -0.15) angle = (tx >= L.x) ? -0.15 : -Math.PI + 0.15;
      else if (angle < -Math.PI + 0.15) angle = -Math.PI + 0.15;
      L.angle = angle;
      L.recoil = 1;

      var mouth = 46 * s;
      var bx = L.x + Math.cos(angle) * mouth, by = L.y + Math.sin(angle) * mouth;
      var far = Math.sqrt((tx - bx) * (tx - bx) + (ty - by) * (ty - by));
      var aimBig = false, bigHit = null;
      for (i = 0; i < world.fishes.length; i++) {
        var bf = world.fishes[i];
        if (!bf.big || bf.state !== 'swim') continue;
        if ((tx - bf.x) * (tx - bf.x) + (ty - bf.y) * (ty - bf.y) <= bf.r * hs * bf.r * hs) { aimBig = true; bigHit = bf; break; }
      }
      world.bubbles.push({
        state: 'fly',
        aimBig: aimBig,
        target: target,
        aim: (lead && !bigUnder) ? lead : null,   // 点在哪条鱼身上就去包哪条：飞行途中不被路过的别的鱼截走

        x: bx,
        y: by,
        tx: tx, ty: ty,
        minSpeed: far / MAX_FLY_TIME * spd,   // 远处的目标加速飞，保证鱼还没游走泡泡就到了
        spd: spd,                             // 贝壳越高级泡泡飞得越快（v10）
        sting: stingNow,
        r: flyRadius(view),
        time: 0
      });

      // 多发（v10）：多出来的泡泡各找各的目标，占用名额，名额不够就少发
      var extra = Math.min(shotCount() - 1, cap - active - 1);
      if (extra > 0) {
        fireExtras(world, view, tapX, tapY, extra, target || ((lead && !bigUnder) ? lead : bigHit), Math.atan2(ty - L.y, tx - L.x), spd);
      }
      return true;
    },

    /**
     * 使用道具（由 Game.actions.useItem 调用，v10）：道具图标从 from（省略时从贝壳上方）沿弧线飞到作用对象，
     * 约 0.5 秒，到达后才真正生效：通知 Game.actions.onItemArrive(item)，再放原有的使用特效和立即效果。
     * 返回 true 表示"到达时我会（或已经）通知 onItemArrive"。
     */
    useItem: function (world, item, view, from) {
      if (!world || !item || !validView(view)) return false;
      world.idle = 0;
      placeLauncher(world, view);
      if (!(num(Entities.itemFlyTime, ITEM_FLY_TIME) > 0)) { arriveItem(world, item, view, true); return true; }   // 关掉飞行：立即生效
      startFlight(world, item, view, from);
      return true;
    },

    /** 图标飞行时长（秒）。设为 0 则不飞、立即生效（调试 / 自动化测试用）。 */
    itemFlyTime: ITEM_FLY_TIME,

    draw: function (ctx, world, view, t) {
      if (!ctx || !world || !validView(view)) return;
      var i, f, b, L = world.launcher;
      BUBBLE_OPTS.style = shell().style || 'plain';
      BUBBLE_OPTS.level = gearOf('bubble');
      BUBBLE_OPTS.shield = !!fx('shield');

      // 捕获大家伙后的极轻微镜头晃动（≤ 6*s 像素、0.3 秒）
      var shaking = world.shake > 0 && !quiet(), asleep = night();   // 安静海洋：不晃屏幕
      if (shaking) {
        var amp = Math.min(6 * view.s, 6) * (world.shake / 0.3);
        ctx.save();
        try { ctx.translate(Math.sin(t * 70) * amp, Math.cos(t * 83) * amp); } catch (_) { /* ignore */ }
      }

      if (world.gather || world.gatherOut) drawGather(ctx, world, view, t);   // v13：漩涡 / 鱼饵画在生物后面

      // 自由游动的普通鱼
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state === 'swim' && !f.big) paintSwimmer(ctx, f, t);
      }

      // 被吞的小鱼：缩小着飞进嘴里（v12）
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state !== 'eaten') continue;
        var ek = clamp(1 - f.eat.t / EAT_TIME, 0.05, 1);
        ctx.save();
        try {
          ctx.translate(f.x, f.y);
          ctx.scale(ek, ek);
          paintFish(ctx, f, 0, 0, t, null);
        } catch (err) { warnOnce('drawEaten', err); }
        ctx.restore();
      }

      // 大家伙 + 它身上正在长大的泡泡（没包满时头尾会露在外面）
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state !== 'swim' || !f.big) continue;
        paintSwimmer(ctx, f, t);
        if (f.merged > 0) {
          // 快要挣破一层时：泡泡抖动 + 裂纹（预警）
          var wv = f.warn > 0 ? f.warn : 0, wamp = wv * Math.min(9 * view.s, f.r * 0.08);
          var wx = f.x + Math.sin(t * 43) * wamp, wy = f.y + Math.cos(t * 37) * wamp;
          var wr = Math.max(1, f.bR * (1 + 0.025 * Math.sin(t * 2.3)));
          paintBubble(ctx, wx, wy, wr, t);
          if (wv > 0) paintCracks(ctx, wx, wy, wr, wv, t);
        }
      }

      if (!asleep) drawRequestHearts(ctx, world, view, t);   // v16：请求要的生物头顶的小爱心

      // 发射器（标题页不画，避免被开始按钮压住）
      if (Game.state && Game.state.scene === 'title') {
        // 不画
      } else {
        var magnet = asleep ? null : fx('magnet');
        if (magnet) drawMagnetGlow(ctx, world, view, t, magnet);
        // 贝壳外观跟等级；生效中的"作用于贝壳"的持续型道具挂在贝壳上（v10）
        LAUNCHER_OPTS.tier = gearOf('shell');
        LAUNCHER_OPTS.effects.length = 0;
        var efs = Game.state && Game.state.effects;
        if (efs) {
          for (var ek in efs) {
            if (!Object.prototype.hasOwnProperty.call(efs, ek) || !efs[ek]) continue;
            var edef = fx(ek);
            if (edef && edef.target === 'shell') LAUNCHER_OPTS.effects.push(ek);
          }
        }
        var stunD = debuff('stun');
        LAUNCHER_OPTS.stunned = stunD ? clamp(stunD.left / 0.3, 0, 1) : 0;   // 被电麻：最后 0.3 秒渐渐恢复
        LAUNCHER_OPTS.sleep = asleep ? clamp(num(world.night, 0) * 2.5, 0, 1) : 0;   // v15 晚安：贝壳慢慢闭眼
        if (!art('drawLauncher', ctx, L.x, L.y, L.angle, t, L.recoil, LAUNCHER_OPTS)) {
          fbCircle(ctx, L.x, L.y, 44 * view.s * (1 - 0.12 * L.recoil), '#ffb6c9', '#ffffff', 1);
          fbCircle(ctx, L.x + Math.cos(L.angle) * 34 * view.s, L.y + Math.sin(L.angle) * 34 * view.s, 14 * view.s, '#ffffff', null, 0.9);
        }
      }

      if (!asleep && !(Game.state && Game.state.scene === 'title')) drawLauncherDebuffs(ctx, world, view, t);

      // 泡泡
      for (i = 0; i < world.bubbles.length; i++) {
        b = world.bubbles[i];
        if (b.state === 'fly') {
          // 飞行中沿方向拉长（面积大致不变）
          paintBubbleX(ctx, b.x, b.y, b.r, t, 1.25, 0.8, Math.atan2(b.ty - b.y, b.tx - b.x), 0);
        } else if (b.state === 'hold' && b.time > HOLD_TIME - SQUASH_TIME) {
          // 没包到、快要破了：先扁一下
          var sq = smooth01((b.time - (HOLD_TIME - SQUASH_TIME)) / SQUASH_TIME);
          paintBubbleX(ctx, b.x, b.y, b.r, t, 1 + 0.2 * sq, 1 - 0.28 * sq, 0, 0);
        } else {
          paintBubble(ctx, b.x, b.y, num(b.vr, b.r), t);
        }
        if (b.sting) {   // 被蜇慢了的泡泡：一圈紫色麻麻的小波纹
          ctx.save();
          try {
            ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 18 + i);
            ctx.strokeStyle = STING_COLOR;
            ctx.lineWidth = Math.max(1.5, 3 * view.s);
            ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (1.2 + 0.12 * Math.sin(t * 12 + i)), 0, TAU); ctx.stroke();
          } catch (_) { /* ignore */ }
          ctx.restore();
        }
      }
      drawZaps(ctx, world, view, t);

      drawNet(ctx, world, view);
      if (Game.state && Game.state.scene !== 'title') drawFlights(ctx, world, view, t);

      // 被包住的鱼：开心表情 + 轻轻摇晃 + 外面的泡泡；挣扎中的另画
      for (i = 0; i < world.fishes.length; i++) {
        f = world.fishes[i];
        if (f.state === 'struggle') { paintStruggle(ctx, f, view, t); continue; }
        if (f.state !== 'caught') continue;
        ctx.save();
        try {
          // 在泡泡里表演（v11）：位移 / 旋转 / 缩放，puff / tuck 交给 Art
          var posing = cheerPose(f);
          ctx.translate(f.x + CH.dx, f.y + CH.dy);
          ctx.rotate(f.tilt + CH.rot);
          if (CH.sx !== 1 || CH.sy !== 1) ctx.scale(CH.sx, CH.sy);
          if (posing) { CHEER_OPTS.puff = CH.puff; CHEER_OPTS.tuck = CH.tuck; }
          paintFish(ctx, f, 0, 0, t, posing ? CHEER_OPTS : HAPPY_OPTS);
        } catch (err) { warnOnce('drawCaught', err); }
        ctx.restore();
        if (!f.pk || f.pk.lead === f) paintBubbleX(ctx, f.x + f.ox, f.y + f.oy, shownR(f), t, 1, 1, 0, quiet() ? 0 : clamp(num(f.flash, 0), 0, 1));   // 一泡多鱼：只有领头身上画那个大泡泡
      }

      // 粒子
      for (i = 0; i < world.particles.length; i++) paintParticle(ctx, world.particles[i], t);

      // 冰雪花：盖一层很淡的飘雪（美术未就绪时跳过）
      if (world.snowA > 0.01) art('drawSnow', ctx, view.w, view.h, t, world.snowA);

      // 大家伙的进度图标
      for (i = 0; !asleep && i < world.fishes.length; i++) {
        if (world.fishes[i].big) drawPips(ctx, world.fishes[i], view);
      }

      if (!asleep) drawHint(ctx, world, view, t);
      if (shaking) ctx.restore();

      // 墨和黑暗：盖在整个世界之上、UI 之下（v11）
      drawOverlays(ctx, world, view, t);
    },

    /**
     * 直接在 (x, y) 处触发某种生物某个时机（'wrap' | 'catch' | 'escape'，省略则三个都触发）的全部反应。
     * 调试 / 自动化测试用（Game.debug.react）。
     */
    /** 立刻触发一个导演事件（调试 / Game.debug.event）；素材不足或没有 PACING 时返回 false。 */
    event: function (world, kind, view) {
      if (!world || !validView(view)) return false;
      return startEvent(world, kind, view);
    },

    /** 导演重置（跳关后）：结束当前事件，回到"第一个事件之前"。 */
    resetDirector: function (world, view) {
      if (!world) return;
      if (world.dir && world.dir.phase === 'event' && validView(view)) endEvent(world, view);
      var P = pacing();
      world.dir = P ? newDirector(P) : null;
      world.party = null;
      if (world.gather && world.gather.kind !== 'whirl') endGather(world);   // 小漩涡跟着 state.effects 走
    },

    /** v14：从 (x, y) 放 min(n, 6) 颗星星飞向计数器，合计带 n 颗（奖励星、道具溢出用）；每颗落袋时回调 onStarLand。 */
    flyStars: function (world, n, x, y, view) {
      n = Math.floor(num(n, 0));
      if (!world || !validView(view) || !(n > 0)) return false;
      giveStars(burstStars(world, clamp(num(x, view.w / 2), 0, view.w), clamp(num(y, view.h / 2), 0, view.h), Math.min(n, 6), view), n);
      return true;
    },

    /** v14：在屏幕中央游出一只指定的生物（调试用）。opts = { variant, shiny }。返回这只生物。 */
    spawn: function (world, type, opts, view) {
      if (!world || !type || !validView(view)) return null;
      var f = type.big ? spawnBigFish(world, view, type, true) : spawnFish(world, view, false, { type: type, dir: Math.random() < 0.5 ? 1 : -1 });
      if (!f) return null;
      f.x = view.w / 2;
      f.boost = 0;
      f.rise = 0;
      // 没指定的就是原色、不闪亮（调试时要的是确定的结果）
      var vs = type.variants, vn = Array.isArray(vs) ? vs.length : 0;
      f.variant = opts && opts.variant !== undefined ? clamp(Math.floor(num(opts.variant, 0)), 0, vn) : 0;
      f.shiny = !!(opts && opts.shiny);
      setSkin(f);
      return f;
    },

    /* ── v15 小鱼缸：tank 为 tankCreate() 的运行时对象（main 持有，Game.tankWorld），内容跟着 Game.state.tank ── */
    tankCreate: function () {
      return { fish: [], food: [], fx: [], anims: {}, bubT: 1, n: 0 };
    },
    tankSync: function (tank, view) { if (tank && validView(view)) tankSync(tank, view); },
    tankUpdate: function (tank, dt, t, view) {
      if (!tank || !validView(view)) return;
      tankUpdate(tank, clamp(num(dt, 0), 0, 0.1), t, view);
    },
    tankDraw: function (ctx, tank, view, t) { if (ctx && tank && validView(view)) tankDraw(ctx, tank, view, t); },
    tankFishAt: function (tank, x, y, view) { return tank && validView(view) && isFinite(x) && isFinite(y) ? tankFishAt(tank, x, y, view) : -1; },
    tankDecoAt: function (tank, x, y, view) { return tank && validView(view) && isFinite(x) && isFinite(y) ? tankDecoAt(tank, x, y, view) : null; },
    tankDrop: function (tank, x, y, view) { return tank && validView(view) ? tankDrop(tank, x, y, view) : false; },
    tankTrick: function (tank, index, view) { return tank ? tankTrick(tank, index, view) : false; },
    tankDecoAnim: function (tank, decoId, view) { return tank ? tankDecoAnim(tank, decoId, view) : false; },
    /** 缸内水域 { x, y, w, h, floor }（复用对象，别长期持有）：装饰的屏幕位置 = (x + deco.x × w, floor)。 */
    tankRect: function (view) { return validView(view) ? tankRect(view) : null; },
    /** 某个装饰画出来的尺寸（传给 Art.drawDeco 的 size，已乘 view.s）；UI 拖动时自己画"跟手"的那个可以用。 */
    tankDecoSize: function (id, view) { return validView(view) ? decoDim(id)[0] * decoS(id, tankRect(view), view.s) : decoDim(id)[0]; },
    /** 装饰的屏幕 x ↔ 存档里的 0~1。 */
    tankDecoX: function (frac, view) { return validView(view) ? tankDecoX({ x: frac }, tankRect(view)) : 0; },
    tankDecoFrac: function (x, view) {
      if (!validView(view)) return 0.5;
      var R = tankRect(view);
      return clamp(((num(x, 0) - R.x) / Math.max(1, R.w) - 0.06) / 0.88, 0, 1);
    },

    /* ── v17 今天的客人 ── */
    /** 场上（还没被抓到、没离场）有没有客人。 */
    hasVisitor: function (world) {
      if (!world) return false;
      for (var i = 0; i < world.fishes.length; i++) if (world.fishes[i].visitor && !world.fishes[i].out) return true;
      return false;
    },
    /**
     * 让今天的客人从一侧慢慢游进来：opts = { id, variant, hat }。同屏只有一位，已经有了 / 种类不对返回 null。
     * 客人不挣扎、不受惊、不会被吃、不进鱼群、不捣乱；游出屏幕时回调 Game.actions.onVisitorLeave()。
     */
    spawnVisitor: function (world, view, opts) {
      if (!world || !opts || !validView(view) || Entities.hasVisitor(world)) return null;
      var type = typeById(opts.id);
      if (!type || type.big) return null;
      var f = spawnFish(world, view, false, { type: type, dir: Math.random() < 0.5 ? 1 : -1 });
      if (!f) return null;
      var V = cfg().VISITOR, vs = type.variants, vn = Array.isArray(vs) ? vs.length : 0;
      f.visitor = true;
      f.hat = typeof opts.hat === 'string' && opts.hat ? opts.hat : null;
      f.boost = 0;                                     // 不冲，慢慢游进来
      f.rise = 0;
      f.sk = clamp(num(V && V.speed, 0.7), 0.2, 2);    // 比平时慢一点，好抓
      f.rk = 1.08;                                     // 稍微大一点点，好认
      f.r = fishRadius(f, view);
      f.x = f.dir > 0 ? -f.r * 2 : view.w + f.r * 2;
      if (type.motion !== 'crawl') f.fy = rand(0.25, 0.65);
      f.variant = clamp(Math.floor(num(opts.variant, 0)), 0, vn);
      f.shiny = false;
      setSkin(f);
      moveBand(f, view, moveAmp(f, f.mv, view));
      f.ybase = YB.base;
      f.y = f.ybase + f.yo;
      return f;
    },

    react: function (world, type, on, x, y, view) {
      if (!world || !type || !validView(view)) return false;
      var f = { type: type, x: num(x, view.w / 2), y: num(y, view.h / 2), r: num(type.size, 40) * view.s, dir: 1, face: 1, cyc: 0, state: 'ghost', big: !!type.big };
      var ons = on ? [on] : ['wrap', 'catch', 'escape'];
      for (var i = 0; i < ons.length; i++) triggerReact(world, f, ons[i], view);
      return true;
    }
  };

  Game.Entities = Entities;
})();
