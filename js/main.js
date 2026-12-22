/*
 * 泡泡海洋 · 启动 / 画布 / 输入 / 主循环 / 存档，并定义 Game.state 与 Game.actions
 * 契约见 js/config.js 顶部注释。对 Game.Art / Game.Audio / Game.UI / Game.Entities 的每次调用
 * 都做存在性判断并 try/catch，任一模块缺失或出错时主循环仍然继续。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});
  var SAVE_KEY = 'bubbleSea.save';
  var TAP_SLOP = 12;            // 图鉴里位移小于该值(px)才算点击（鼠标）；触屏按 max(10, 12*s)
  var GHOST_MOUSE_MS = 800;     // 触摸后这段时间内的 mouse 事件视为浏览器合成的"幽灵点击"，忽略
  var STAR_SOUND_DELAY = 0.35;  // 捕获音之后多久播"得星"音

  if (!Game.view) Game.view = { w: 0, h: 0, s: 1 };
  if (!Game.view.safe) Game.view.safe = { top: 0, right: 0, bottom: 0, left: 0 };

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
      requestWakeLock();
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

  /* 安全区：用一个不可见的探针元素把 CSS env(safe-area-inset-*) 换算成像素。不支持 env() 的环境得到全 0。 */
  var safeProbe = null;

  function readSafeArea() {
    var safe = Game.view.safe;
    if (!safe) safe = Game.view.safe = { top: 0, right: 0, bottom: 0, left: 0 };
    var top = 0, right = 0, bottom = 0, left = 0;
    try {
      if (!safeProbe && document.createElement) {
        var el = document.createElement('div');
        el.setAttribute('aria-hidden', 'true');
        el.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;margin:0;border:0;' +
          'visibility:hidden;pointer-events:none;z-index:-1;' +
          'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
          'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
        (document.body || document.documentElement).appendChild(el);
        safeProbe = el;
      }
      if (safeProbe && typeof window.getComputedStyle === 'function') {
        var cs = window.getComputedStyle(safeProbe);
        top = parseFloat(cs.paddingTop);
        right = parseFloat(cs.paddingRight);
        bottom = parseFloat(cs.paddingBottom);
        left = parseFloat(cs.paddingLeft);
      }
    } catch (e) { top = right = bottom = left = 0; }
    // 非法值按 0；单边不超过对应边长的 1/4（防御异常值把界面挤没）
    var w = Game.view.w || 0, h = Game.view.h || 0;
    safe.top = saneInset(top, h);
    safe.bottom = saneInset(bottom, h);
    safe.left = saneInset(left, w);
    safe.right = saneInset(right, w);
  }

  function saneInset(v, size) {
    if (typeof v !== 'number' || !isFinite(v) || v <= 0) return 0;
    return size > 0 ? Math.min(v, size * 0.25) : v;
  }

  /**
   * 真实可视区域的 CSS 尺寸：visualViewport 可用且合理（未被缩放）时优先，
   * 否则 innerWidth/innerHeight，最后才是画布自身的 CSS 尺寸。
   * 手机地址栏伸缩、旋转、全屏 PWA 下都以它为准，并把画布的 CSS 尺寸设成同样的像素值，
   * 保证绘制坐标与指针坐标始终一致。
   */
  function viewportSize() {
    var w = 0, h = 0;
    try {
      var vv = window.visualViewport;
      if (vv && vv.width > 0 && vv.height > 0 && (!(vv.scale > 0) || Math.abs(vv.scale - 1) < 0.01)) {
        w = vv.width; h = vv.height;
      }
    } catch (e) { /* ignore */ }
    if (!(w > 0 && h > 0)) { w = window.innerWidth || 0; h = window.innerHeight || 0; }
    if (!(w > 0 && h > 0)) { w = canvas.clientWidth || 0; h = canvas.clientHeight || 0; }
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  }

  function currentRatio() {
    return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  }

  function resize() {
    if (!canvas) return;
    var size = viewportSize(), w = size.w, h = size.h;
    var ratio = currentRatio();
    var bw = Math.round(w * ratio), bh = Math.round(h * ratio);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    try {
      if (canvas.style) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }
    } catch (e) { /* ignore */ }
    dpr = ratio;
    // 原地更新，其他模块持有的 Game.view 引用保持有效
    var view = Game.view;
    view.w = w;
    view.h = h;
    view.s = Math.min(w, h) / 720;
    readSafeArea();
  }

  function sizeChanged() {
    var size = viewportSize();
    return size.w !== Game.view.w || size.h !== Game.view.h || currentRatio() !== dpr;
  }

  /** resize / 旋转后再补读两次：iOS 上尺寸和安全区的值会晚一两帧才稳定。 */
  function onViewportChange() {
    resize();
    try {
      window.setTimeout(resize, 100);
      window.setTimeout(resize, 400);
    } catch (e) { /* ignore */ }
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

  /** 点击判定的位移阈值：鼠标保持原手感；触屏手指容易抖，按 max(10px, 12*s)。 */
  function tapSlop(isMouse) {
    return isMouse ? TAP_SLOP : Math.max(10, 12 * (Game.view.s || 1));
  }

  function pointerDown(id, x, y, isMouse) {
    call('Audio', 'unlock');   // 必须在用户手势回调里同步调用
    var deferred = state.scene === 'album';   // 图鉴里要区分拖动与点击，点击放到抬起时判定
    pointers[id] = { x0: x, y0: y, lastY: y, moved: 0, deferred: deferred, slop: tapSlop(isMouse) };
    if (!deferred) tap(x, y);
  }

  function pointerMove(id, x, y) {
    var p = pointers[id];
    if (!p || !p.deferred) return;
    var dy = y - p.lastY;
    p.lastY = y;
    p.moved = Math.max(p.moved, Math.abs(x - p.x0), Math.abs(y - p.y0));
    if (p.moved >= p.slop && dy !== 0 && state.scene === 'album') {
      call('UI', 'handleDrag', dy, state, Game.view);
    }
  }

  function pointerUp(id, x, y, cancelled) {
    var p = pointers[id];
    if (!p) return;
    delete pointers[id];
    if (cancelled || !p.deferred) return;
    p.moved = Math.max(p.moved, Math.abs(x - p.x0), Math.abs(y - p.y0));
    if (p.moved < p.slop && state.scene === 'album') tap(x, y);
  }

  /** 取消/失焦/切后台：丢掉所有按下中的指针，后续点击不受影响。 */
  function resetPointers() {
    pointers = {};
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

    // 两个分支互斥：有 Pointer Events 就只用它（不监听 mouse，也不把 touch 当点击），否则回退 touch + mouse
    if (window.PointerEvent) {
      canvas.addEventListener('pointerdown', function (e) {
        stop(e);
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        try { if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        pt = localPoint(e.clientX, e.clientY);
        pointerDown(e.pointerId, pt.x, pt.y, e.pointerType === 'mouse');
      }, active);
      canvas.addEventListener('pointermove', function (e) {
        stop(e);
        pt = localPoint(e.clientX, e.clientY);
        pointerMove(e.pointerId, pt.x, pt.y);
      }, active);
      canvas.addEventListener('pointerup', function (e) {
        stop(e);
        call('Audio', 'unlock');
        pt = localPoint(e.clientX, e.clientY);
        pointerUp(e.pointerId, pt.x, pt.y, false);
      }, active);
      canvas.addEventListener('pointercancel', function (e) {
        pointerUp(e.pointerId, 0, 0, true);   // 手掌误触等：只清理，不算点击
      }, active);
      // 指针捕获失效时（手指滑出画布后在别处抬起/被取消），在 window 上兜底复位；
      // 正常情况下画布上的处理器先执行，这里已无事可做
      window.addEventListener('pointerup', function (e) { pointerUp(e.pointerId, 0, 0, true); }, active);
      window.addEventListener('pointercancel', function (e) { pointerUp(e.pointerId, 0, 0, true); }, active);

      // touch 事件在这里只用来拦默认行为（滚动 / 双击缩放 / 长按菜单 / 多指缩放），绝不当作点击
      canvas.addEventListener('touchstart', stop, active);
      canvas.addEventListener('touchmove', stop, active);
      canvas.addEventListener('touchend', function (e) {
        stop(e);
        call('Audio', 'unlock');   // 老版本 iOS 只认 touchend 为可解锁音频的手势
      }, active);
      canvas.addEventListener('touchcancel', function (e) {
        if (!e || !e.touches || e.touches.length === 0) resetPointers();
      }, active);
    } else {
      var lastTouchAt = -Infinity;
      var eachTouch = function (e, fn) {
        stop(e);   // 同时阻止后续的模拟鼠标事件
        lastTouchAt = Date.now();
        var list = e.changedTouches || [];
        for (var i = 0; i < list.length; i++) {
          var p = localPoint(list[i].clientX, list[i].clientY);
          fn('t' + list[i].identifier, p.x, p.y);
        }
      };
      var ghost = function () { return Date.now() - lastTouchAt < GHOST_MOUSE_MS; };
      canvas.addEventListener('touchstart', function (e) {
        eachTouch(e, function (id, x, y) { pointerDown(id, x, y, false); });
      }, active);
      canvas.addEventListener('touchmove', function (e) { eachTouch(e, pointerMove); }, active);
      canvas.addEventListener('touchend', function (e) {
        call('Audio', 'unlock');
        eachTouch(e, function (id, x, y) { pointerUp(id, x, y, false); });
      }, active);
      canvas.addEventListener('touchcancel', function (e) {
        eachTouch(e, function (id, x, y) { pointerUp(id, x, y, true); });
        if (!e || !e.touches || e.touches.length === 0) resetPointers();
      }, active);

      canvas.addEventListener('mousedown', function (e) {
        stop(e);
        if (e.button !== 0 || ghost()) return;   // 触摸后浏览器合成的延迟 mouse 事件不算第二次点击
        pt = localPoint(e.clientX, e.clientY);
        pointerDown('mouse', pt.x, pt.y, true);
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

    canvas.addEventListener('contextmenu', stop, active);   // 长按 / 右键菜单
    canvas.addEventListener('dblclick', stop, active);
    canvas.addEventListener('selectstart', stop, active);
    canvas.addEventListener('dragstart', stop, active);
    window.addEventListener('blur', resetPointers);
    if (typeof document !== 'undefined' && document.addEventListener) {
      // 页面级兜底：下拉刷新、边缘回弹、双指缩放（iOS 的 gesture* 事件）
      document.addEventListener('touchmove', stop, active);
      document.addEventListener('gesturestart', stop, active);
      document.addEventListener('gesturechange', stop, active);
      document.addEventListener('gestureend', stop, active);
    }
  }

  /* ───────────── 主循环 ───────────── */

  var rafId = 0, lastTs = null, running = false;
  var t = 0;   // 累计游戏时间（秒），切到后台时不前进
  var safeTick = 0;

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
      else if (++safeTick >= 60) { safeTick = 0; readSafeArea(); }   // 约每秒补读一次安全区（廉价）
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

  /* 屏幕常亮：玩的过程中请求 wakeLock（存在才用，失败静默；系统在切后台时会自动释放，回来后重新请求）。 */
  var wakeLock = null, wakePending = false;

  function requestWakeLock() {
    try {
      var nav = window.navigator;
      if (!musicWanted || wakeLock || wakePending) return;
      if (!nav || !nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;
      if (typeof document !== 'undefined' && document.hidden) return;
      var p = nav.wakeLock.request('screen');
      if (!p || typeof p.then !== 'function') return;
      wakePending = true;
      p.then(function (sentinel) {
        wakePending = false;
        wakeLock = sentinel || null;
        try {
          if (sentinel && sentinel.addEventListener) {
            sentinel.addEventListener('release', function () { if (wakeLock === sentinel) wakeLock = null; });
          }
        } catch (e) { /* ignore */ }
      }, function () { wakePending = false; });
    } catch (e) { wakePending = false; }
  }

  /** 切到后台：停循环（所有计时随之暂停）、停语音和音乐、清指针、存档。可重复调用。 */
  function pauseGame() {
    stopLoop();
    resetPointers();
    call('Audio', 'stopVoice');
    call('Audio', 'stopMusic');
    save();
  }

  /** 回到前台：恢复音乐、常亮和循环；startLoop 会把 lastTs 清空，第一帧 dt = 0 不跳变。 */
  function resumeGame() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!running && musicWanted) call('Audio', 'startMusic');
    requestWakeLock();
    onViewportChange();
    startLoop();
  }

  function onVisibility() {
    if (document.hidden) pauseGame();
    else resumeGame();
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
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    try {
      // 手机地址栏伸缩、软键盘、PWA 全屏切换只会触发 visualViewport 的 resize
      if (window.visualViewport && window.visualViewport.addEventListener) {
        window.visualViewport.addEventListener('resize', onViewportChange);
      }
    } catch (e) { /* ignore */ }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pauseGame);
    window.addEventListener('pageshow', resumeGame);

    if (!document.hidden) startLoop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
