/*
 * 泡泡海洋 · 启动 / 画布 / 输入 / 主循环 / 存档，并定义 Game.state 与 Game.actions
 * 契约见 js/config.js 顶部注释。对 Game.Art / Game.Audio / Game.UI / Game.Entities 的每次调用
 * 都做存在性判断并 try/catch，任一模块缺失或出错时主循环仍然继续。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});
  var SAVE_KEY = 'bubbleSea.save';
  var TAP_SLOP = 12;            // 图鉴里位移小于该值(px)才算点击
  var STAR_SOUND_DELAY = 0.35;  // 捕获音之后多久播"得星"音

  if (!Game.view) Game.view = { w: 0, h: 0, s: 1 };

  /* ───────────── 安全调用 ───────────── */

  var warned = {};
  function warnOnce(key, e) {
    if (warned[key]) return;
    warned[key] = true;
    try { if (window.console && console.warn) console.warn('[Main] ' + key + ' 调用失败', e); } catch (_) { /* ignore */ }
  }

  function has(modName, fn) {
    var m = Game[modName];
    return !!m && typeof m[fn] === 'function';
  }

  /** 调用 Game[modName][fn](...)；模块/方法缺失或抛错时返回 undefined。 */
  function call(modName, fn, a, b, c, d) {
    var m = Game[modName];
    if (!m || typeof m[fn] !== 'function') return undefined;
    try { return m[fn](a, b, c, d); }
    catch (e) { warnOnce(modName + '.' + fn, e); return undefined; }
  }

  function cfgNum(key, d) {
    var v = Game.CONFIG ? Game.CONFIG[key] : undefined;
    return typeof v === 'number' && isFinite(v) && v > 0 ? v : d;
  }

  /* ───────────── 状态与存档 ───────────── */

  var state = (Game.state = {
    scene: 'title',
    stars: 0,
    caught: {},
    celebration: null,
    restReminder: false,
    muted: false,
    lang: (Game.i18n && Game.i18n.lang) || 'en'
  });

  /** 让页面标题和 <html lang> 跟随当前语言。 */
  function applyDocLang() {
    try {
      if (!Game.i18n || typeof document === 'undefined') return;
      document.title = Game.i18n.t('docTitle');
      if (document.documentElement) document.documentElement.lang = Game.i18n.t('htmlLang');
    } catch (e) { warnOnce('applyDocLang', e); }
  }
  applyDocLang();

  var playTime = 0;               // scene==='play' 的累计秒数（休息提醒用）
  var pendingMilestone = false;   // newFriend / bigCatch 播完后接着播的里程碑
  var pendingFriends = [];        // bigCatch 播放期间捕到的新朋友，排在它后面播
  var soundQueue = [];            // 延迟音效 [{ name, delay }]
  var musicWanted = false;
  var albumFrom = 'play';

  function loadSave() {
    try {
      var raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;
      if (typeof data.stars === 'number' && isFinite(data.stars) && data.stars >= 0) {
        state.stars = Math.floor(data.stars);
      }
      var c = data.caught;
      if (c && typeof c === 'object' && !Array.isArray(c)) {
        for (var k in c) {
          if (!Object.prototype.hasOwnProperty.call(c, k)) continue;
          var n = c[k];
          if (typeof n === 'number' && isFinite(n) && n > 0) state.caught[k] = Math.floor(n);
        }
      }
    } catch (e) { /* 存档损坏或不可用：忽略 */ }
  }

  function save() {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify({ stars: state.stars, caught: state.caught }));
    } catch (e) { /* 隐私模式 / 配额：忽略 */ }
  }

  function startMilestone() {
    state.celebration = { kind: 'milestone', time: 0, duration: 3 };
    call('Audio', 'play', 'cheer');
    call('Audio', 'say', 'ui.great', { delay: 0.9 });
  }

  Game.actions = {
    startPlay: function () {
      state.scene = 'play';
      musicWanted = true;
      call('Audio', 'startMusic');
      call('Audio', 'say', 'ui.start', { priority: 1, delay: 0.3 });
    },

    openAlbum: function () {
      if (state.scene !== 'album') albumFrom = state.scene;
      state.scene = 'album';
      call('Audio', 'play', 'page');
      call('Audio', 'say', 'ui.album', { priority: 1, delay: 0.25 });
    },

    closeAlbum: function () {
      state.scene = albumFrom === 'title' ? 'title' : 'play';
      call('Audio', 'stopVoice');
      call('Audio', 'play', 'page');
    },

    toggleMute: function () {
      var next = !state.muted;
      call('Audio', 'setMuted', next);
      var actual = call('Audio', 'isMuted');
      state.muted = typeof actual === 'boolean' ? actual : next;
    },

    toggleLang: function () {
      if (!Game.i18n) return;
      var next = Game.i18n.lang === 'en' ? 'zh' : 'en';
      state.lang = call('i18n', 'set', next) || next;
      call('Audio', 'stopVoice');
      applyDocLang();
    },

    dismissRest: function () {
      state.restReminder = false;
      playTime = 0;
    },

    onCatch: function (type, x, y) {
      if (!type || type.id === undefined || type.id === null) return;
      var gain = typeof type.stars === 'number' && isFinite(type.stars) && type.stars > 0 ? type.stars : 1;
      var every = cfgNum('MILESTONE_EVERY', 20);
      var before = state.stars;
      var isNew = !state.caught[type.id];

      state.stars = before + gain;
      state.caught[type.id] = (state.caught[type.id] || 0) + 1;

      var crossed = Math.floor(state.stars / every) > Math.floor(before / every);

      var cur = state.celebration;
      var bigPlaying = !!cur && cur.kind === 'bigCatch';

      if (type.big) {
        // 大家伙：一律播 bigCatch，优先级最高（打断正在播的任何庆祝），不再另播 newFriend
        call('Audio', 'play', 'bigCatch');
        for (var i = 0; i < 4; i++) soundQueue.push({ name: 'star', delay: 0.7 + i * 0.35 });   // 随流星分几次响
        state.celebration = { kind: 'bigCatch', type: type, isNew: isNew, time: 0, duration: 4 };
        call('Audio', 'say', type.id, { priority: 1, delay: 0.5 });   // 语音播报：「哇！抓到大鲨鱼啦！」
        if (crossed) pendingMilestone = true;
      } else {
        call('Audio', 'play', type.rare ? 'rare' : 'catch');
        soundQueue.push({ name: 'star', delay: STAR_SOUND_DELAY });
        call('Audio', 'say', type.id, { priority: isNew ? 1 : 0, delay: 0.15 });   // 语音播报：「抓到小橙鱼啦！」

        if (isNew) {
          var friend = { kind: 'newFriend', type: type, time: 0, duration: 2.2 };
          if (bigPlaying) {
            if (pendingFriends.length < 3) pendingFriends.push(friend);   // 不打断 bigCatch，排在它后面
          } else {
            state.celebration = friend;   // 新朋友优先；同时跨过的里程碑排到它后面
          }
          if (crossed) pendingMilestone = true;
        } else if (crossed) {
          if (cur && (cur.kind === 'newFriend' || bigPlaying)) pendingMilestone = true;
          else startMilestone();
        }
      }

      save();
    }
  };

  /** 每帧推进与画面无关的状态：庆祝计时、延迟音效、休息提醒。 */
  function tickState(dt) {
    var cel = state.celebration;
    if (cel) {
      cel.time += dt;
      if (cel.time >= cel.duration) {
        state.celebration = null;
        if (pendingFriends.length) state.celebration = pendingFriends.shift();
        else if (pendingMilestone) { pendingMilestone = false; startMilestone(); }
      }
    } else if (pendingFriends.length) {
      state.celebration = pendingFriends.shift();
    } else if (pendingMilestone) {
      pendingMilestone = false;
      startMilestone();
    }

    if (soundQueue.length) {
      var w = 0;
      for (var i = 0; i < soundQueue.length; i++) {
        var q = soundQueue[i];
        q.delay -= dt;
        if (q.delay <= 0) call('Audio', 'play', q.name);
        else soundQueue[w++] = q;
      }
      soundQueue.length = w;
    }

    if (state.scene === 'play' && !state.restReminder) {
      playTime += dt;
      if (playTime >= cfgNum('REST_REMINDER_MINUTES', 15) * 60) {
        if (!state.restReminder) call('Audio', 'say', 'ui.rest', { priority: 1, delay: 0.3 });
        state.restReminder = true;
      }
    }
  }

  /* ───────────── 画布 ───────────── */

  var canvas = null, ctx = null, world = null;
  var dpr = 1;

  function resize() {
    if (!canvas) return;
    var w = canvas.clientWidth || window.innerWidth || 0;
    var h = canvas.clientHeight || window.innerHeight || 0;
    w = Math.max(1, Math.floor(w));
    h = Math.max(1, Math.floor(h));
    var ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    var bw = Math.round(w * ratio), bh = Math.round(h * ratio);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    dpr = ratio;
    // 原地更新，其他模块持有的 Game.view 引用保持有效
    var view = Game.view;
    view.w = w;
    view.h = h;
    view.s = Math.min(w, h) / 720;
  }

  function sizeChanged() {
    var w = Math.floor(canvas.clientWidth || window.innerWidth || 0);
    var h = Math.floor(canvas.clientHeight || window.innerHeight || 0);
    var ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    return w > 0 && h > 0 && (w !== Game.view.w || h !== Game.view.h || ratio !== dpr);
  }

  /* ───────────── 输入 ───────────── */

  var pointers = {};

  function tap(x, y) {
    var view = Game.view;
    if (has('UI', 'handleTap')) {
      if (call('UI', 'handleTap', x, y, state, view) === true) return;
    } else {
      // UI 模块缺失时的兜底，保证游戏仍能进入和继续
      if (state.restReminder) { Game.actions.dismissRest(); return; }
      if (state.scene === 'title') { Game.actions.startPlay(); return; }
      if (state.scene === 'album') { Game.actions.closeAlbum(); return; }
    }
    if (state.scene !== 'play' || state.restReminder || !world) return;
    if (!has('Entities', 'shoot')) return;
    var fired = call('Entities', 'shoot', world, x, y, view);
    if (fired !== false) call('Audio', 'play', 'shoot');   // 泡泡太多被忽略时不出声，也不提示
  }

  function pointerDown(id, x, y) {
    call('Audio', 'unlock');
    var deferred = state.scene === 'album';   // 图鉴里要区分拖动与点击，点击放到抬起时判定
    pointers[id] = { x0: x, y0: y, lastY: y, moved: 0, deferred: deferred };
    if (!deferred) tap(x, y);
  }

  function pointerMove(id, x, y) {
    var p = pointers[id];
    if (!p || !p.deferred) return;
    var dy = y - p.lastY;
    p.lastY = y;
    p.moved = Math.max(p.moved, Math.abs(x - p.x0), Math.abs(y - p.y0));
    if (p.moved >= TAP_SLOP && dy !== 0 && state.scene === 'album') {
      call('UI', 'handleDrag', dy, state, Game.view);
    }
  }

  function pointerUp(id, x, y, cancelled) {
    var p = pointers[id];
    if (!p) return;
    delete pointers[id];
    if (cancelled || !p.deferred) return;
    p.moved = Math.max(p.moved, Math.abs(x - p.x0), Math.abs(y - p.y0));
    if (p.moved < TAP_SLOP && state.scene === 'album') tap(x, y);
  }

  function stop(e) {
    if (e && e.cancelable !== false && typeof e.preventDefault === 'function') e.preventDefault();
  }

  function localPoint(clientX, clientY) {
    var left = 0, top = 0;
    try {
      var rect = canvas.getBoundingClientRect();
      left = rect.left || 0; top = rect.top || 0;
    } catch (e) { /* ignore */ }
    return { x: clientX - left, y: clientY - top };
  }

  function bindInput() {
    var active = { passive: false };
    var pt;

    if (window.PointerEvent) {
      canvas.addEventListener('pointerdown', function (e) {
        stop(e);
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        try { if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        pt = localPoint(e.clientX, e.clientY);
        pointerDown(e.pointerId, pt.x, pt.y);
      }, active);
      canvas.addEventListener('pointermove', function (e) {
        stop(e);
        pt = localPoint(e.clientX, e.clientY);
        pointerMove(e.pointerId, pt.x, pt.y);
      }, active);
      canvas.addEventListener('pointerup', function (e) {
        stop(e);
        pt = localPoint(e.clientX, e.clientY);
        pointerUp(e.pointerId, pt.x, pt.y, false);
      }, active);
      canvas.addEventListener('pointercancel', function (e) {
        pointerUp(e.pointerId, 0, 0, true);
      }, active);
      // 仍然拦掉触摸默认行为（滚动 / 双击缩放 / 长按菜单）；不会影响 pointer 事件
      canvas.addEventListener('touchstart', stop, active);
      canvas.addEventListener('touchmove', stop, active);
      canvas.addEventListener('touchend', stop, active);
    } else {
      var eachTouch = function (e, fn) {
        stop(e);   // 同时阻止后续的模拟鼠标事件
        var list = e.changedTouches || [];
        for (var i = 0; i < list.length; i++) {
          var p = localPoint(list[i].clientX, list[i].clientY);
          fn('t' + list[i].identifier, p.x, p.y);
        }
      };
      canvas.addEventListener('touchstart', function (e) { eachTouch(e, pointerDown); }, active);
      canvas.addEventListener('touchmove', function (e) { eachTouch(e, pointerMove); }, active);
      canvas.addEventListener('touchend', function (e) {
        eachTouch(e, function (id, x, y) { pointerUp(id, x, y, false); });
      }, active);
      canvas.addEventListener('touchcancel', function (e) {
        eachTouch(e, function (id, x, y) { pointerUp(id, x, y, true); });
      }, active);

      canvas.addEventListener('mousedown', function (e) {
        stop(e);
        if (e.button !== 0) return;
        pt = localPoint(e.clientX, e.clientY);
        pointerDown('mouse', pt.x, pt.y);
      }, active);
      window.addEventListener('mousemove', function (e) {
        if (!pointers.mouse) return;
        pt = localPoint(e.clientX, e.clientY);
        pointerMove('mouse', pt.x, pt.y);
      }, active);
      window.addEventListener('mouseup', function (e) {
        if (!pointers.mouse) return;
        pt = localPoint(e.clientX, e.clientY);
        pointerUp('mouse', pt.x, pt.y, false);
      }, active);
    }

    canvas.addEventListener('contextmenu', stop, active);
    canvas.addEventListener('dblclick', stop, active);
    canvas.addEventListener('selectstart', stop, active);
    canvas.addEventListener('dragstart', stop, active);
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('gesturestart', stop, active);   // iOS Safari 双指缩放
    }
  }

  /* ───────────── 主循环 ───────────── */

  var rafId = 0, lastTs = null, running = false;
  var t = 0;   // 累计游戏时间（秒），切到后台时不前进

  function drawFallbackBackground(w, h) {
    try {
      ctx.save();
      var g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#5fd0f5');
      g.addColorStop(1, '#0b6fb8');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } catch (e) {
      try { ctx.restore(); ctx.fillStyle = '#0b6fb8'; ctx.fillRect(0, 0, w, h); } catch (_) { /* ignore */ }
    }
  }

  function frame(ts) {
    if (!running) return;
    rafId = window.requestAnimationFrame(frame);   // 先预约下一帧：本帧任何错误都不会让循环停下

    try {
      if (typeof ts !== 'number' || !isFinite(ts)) ts = Date.now();
      var dt = lastTs === null ? 0 : (ts - lastTs) / 1000;
      lastTs = ts;
      if (!(dt > 0)) dt = 0;
      if (dt > 0.05) dt = 0.05;
      t += dt;

      if (sizeChanged()) resize();
      var view = Game.view, w = view.w, h = view.h;

      tickState(dt);
      if (world) call('Entities', 'update', world, dt, t, view);

      // 每帧复位，防止某个模块出错后泄漏 transform / alpha
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      var drewBg = false;
      if (has('Art', 'drawBackground')) {
        try { Game.Art.drawBackground(ctx, w, h, t); drewBg = true; }
        catch (e) { warnOnce('Art.drawBackground', e); }
      }
      if (!drewBg) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = 1;
        drawFallbackBackground(w, h);
      }

      if (world) call('Entities', 'draw', ctx, world, view, t);
      call('UI', 'draw', ctx, state, view, t);
    } catch (e) {
      warnOnce('frame', e);
    }
  }

  function startLoop() {
    if (running) return;
    running = true;
    lastTs = null;   // 恢复后的第一帧 dt = 0，不会跳变
    rafId = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    running = false;
    lastTs = null;
    try { if (window.cancelAnimationFrame) window.cancelAnimationFrame(rafId); } catch (e) { /* ignore */ }
  }

  function onVisibility() {
    if (document.hidden) {
      stopLoop();
      pointers = {};
      call('Audio', 'stopMusic');
    } else {
      if (musicWanted) call('Audio', 'startMusic');
      startLoop();
    }
  }

  /* ───────────── 启动 ───────────── */

  function init() {
    loadSave();
    var m = call('Audio', 'isMuted');
    state.muted = m === true;

    canvas = document.getElementById('stage');
    if (!canvas || typeof canvas.getContext !== 'function') return;
    ctx = canvas.getContext('2d');
    if (!ctx) return;

    resize();
    world = call('Entities', 'create') || null;
    Game.world = world;   // 仅供调试，其他模块不应依赖

    bindInput();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () {
      resize();
      window.setTimeout(resize, 250);   // 部分 iOS 版本旋转后尺寸稍后才稳定
    });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', save);

    if (!document.hidden) startLoop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
