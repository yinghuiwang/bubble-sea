/*
 * 泡泡海洋 · 启动 / 画布 / 输入 / 主循环 / 存档，并定义 Game.state 与 Game.actions
 * 契约见 js/config.js 顶部注释。对 Game.Art / Game.Audio / Game.UI / Game.Entities 的每次调用
 * 都做存在性判断并 try/catch，任一模块缺失或出错时主循环仍然继续。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});
  var SAVE_KEY = 'bubbleSea.save';
  var SETTINGS_KEY = 'bubbleSea.settings';
  var TAP_SLOP = 12;            // 图鉴里位移小于该值(px)才算点击（鼠标）；触屏按 max(10, 12*s)
  var GHOST_MOUSE_MS = 800;     // 触摸后这段时间内的 mouse 事件视为浏览器合成的"幽灵点击"，忽略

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
    lang: (Game.i18n && Game.i18n.lang) || 'en',
    // v7：设置、难度与道具
    difficulty: defaultDifficulty(),
    settingsOpen: false,
    items: {},          // 道具库存 { [itemId]: 数量 }，随存档保存
    effects: {},        // 正在生效的持续型道具 { [itemId]: { left, total } }，不存档
    itemDrop: null,     // 刚爆出的道具 { item, x, y, time, duration }
    // v9：关卡
    level: { n: 1, stars: 0, goal: levelDefOf(1).goal },
    // v10：贝壳等级、泡泡等级（各 1 ~ 上限）
    gear: { shell: 1, bubble: 1 },
    // v11：正在生效的捣乱 { ink?, stun?, sting?, dark? }，每项 { left, total, ... }；不进存档
    debuffs: {},
    // v12：导演正在进行的事件 null | { kind, time, duration, type?, total?, caught? }；不进存档
    event: null,
    // v14：界面上显示的星星数（飞到计数器才加上）= stars - 还在飞的；starPop 落袋时置 1，每帧衰减到 0
    starsShown: 0,
    starPop: 0,
    // v14：见过的配色 { [typeId]: 位掩码 }（第 0 位 = 原色）、抓到闪亮版的次数 { [typeId]: n }；都存档
    variants: {},
    shiny: {},
    albumVariant: 0
  });

  /** 贝壳 / 泡泡的最高等级（CONFIG.SHELLS / BUBBLE_LEVELS 的长度，缺省 5）。 */
  function gearMax(what) {
    var list = Game.CONFIG && (what === 'shell' ? Game.CONFIG.SHELLS : Game.CONFIG.BUBBLE_LEVELS);
    return Array.isArray(list) && list.length ? list.length : 5;
  }

  function gearValue(what, v) {
    return Math.max(1, Math.min(gearMax(what), Math.floor(Number(v) || 1)));
  }

  /** 已经用掉、图标还在飞的升级也算上：判断满级、存档都按"飞到之后"的等级。 */
  function gearAfterPending(what) {
    return Math.min(gearMax(what), state.gear[what] + (pendingUp[what] || 0));
  }

  function currentShell() {
    try {
      if (typeof Game.shell === 'function') return Game.shell() || null;
    } catch (e) { warnOnce('shell', e); }
    return null;
  }

  /** 升级道具（pearl / soap）现在还有没有用：对应等级未满。普通道具恒为 true。 */
  function upgradeUseful(def) {
    if (!def || !def.upgrade) return true;
    if (def.upgrade !== 'shell' && def.upgrade !== 'bubble') return false;
    return gearAfterPending(def.upgrade) < gearMax(def.upgrade);
  }

  /** 第 n 关的定义（config 的 Game.levelDef）；取不到时给一个永远过不了关的兜底，其余逻辑照常。 */
  function levelDefOf(n) {
    try {
      if (typeof Game.levelDef === 'function') {
        var d = Game.levelDef(n);
        if (d && typeof d.goal === 'number' && d.goal > 0) return d;
      }
    } catch (e) { warnOnce('levelDef', e); }
    return { n: n, goal: Infinity, speed: 1, pop: 0, rare: 1, fish: [], items: [] };
  }

  function unlockedNow(def) {
    try {
      if (typeof Game.isUnlocked === 'function') return !!Game.isUnlocked(def);
    } catch (e) { warnOnce('isUnlocked', e); }
    return true;
  }

  function setLevel(n, stars) {
    var lv = state.level;
    lv.n = Math.max(1, Math.floor(Number(n) || 1));
    lv.goal = levelDefOf(lv.n).goal;
    lv.stars = Math.max(0, Math.floor(Number(stars) || 0));
    if (isFinite(lv.goal) && lv.stars > lv.goal - 1) lv.stars = Math.max(0, lv.goal - 1);
  }

  function fishDef(id) {
    var list = Game.CONFIG && Game.CONFIG.FISH_TYPES;
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function difficultyLevels() {
    var D = Game.CONFIG && Game.CONFIG.DIFFICULTY;
    return (D && D.levels) || {};
  }

  function validDifficulty(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(difficultyLevels(), id);
  }

  function defaultDifficulty() {
    var D = Game.CONFIG && Game.CONFIG.DIFFICULTY;
    return (D && typeof D.default === 'string') ? D.default : 'normal';
  }

  function currentDifficulty() {
    try {
      if (typeof Game.difficulty === 'function') return Game.difficulty() || {};
    } catch (e) { warnOnce('difficulty', e); }
    return {};
  }

  function itemDefs() {
    var list = Game.CONFIG && Game.CONFIG.ITEMS;
    return Array.isArray(list) ? list : [];
  }

  function itemDef(id) {
    var list = itemDefs();
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function maxStack() { return Math.max(1, Math.floor(cfgNum('ITEM_MAX_STACK', 9))); }

  function mulOr1(v) { return typeof v === 'number' && isFinite(v) && v > 0 ? v : 1; }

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
  var celQueue = [];              // 排队等着播的庆祝（levelUp 排最前；newFriend 最多排 3 个）
  var pendingUp = { shell: 0, bubble: 0 };   // 已用掉、图标还没飞到的升级数
  var lastEventSay = {};          // 各种事件上一次语音播报的游戏时间（至少间隔 45 秒）
  var saidEaten = false;          // 本次打开游戏后是否已经说过 'ui.eaten'
  var lastRescueSay = -99;
  var lastMultiSay = -99;
  var saidReact = {};             // 本次打开游戏后哪些捣乱已经用语音解释过
  var lastStunnedAt = -99;        // 上一次播 'stunned' 提示音的游戏时间
  var saidStruggle = false;       // 本次打开游戏后是否已经说过 'ui.struggle'
  var lastEscapeSay = -99;        // 上一次说 'ui.escape' 的游戏时间（限流）
  var soundQueue = [];            // 延迟音效 [{ name, delay }]
  var musicWanted = false;
  var albumFrom = 'play';
  var everDropped = false;        // 存档里是否掉过道具（首掉必中用）
  var saidItemHint = false;       // 本次打开游戏后是否已经说过 'ui.item'
  var lastCatchAt = -99;          // 上一次捕获的游戏时间（连锁捕获时给语音 / 庆祝限流）
  var catchBurst = 0;             // 短时间内连续捕获的次数（泡泡雨）
  // v14
  var inFlight = 0;               // 已入账、星星还在飞向计数器的数量
  var flightIdle = 0;             // 有星星在飞、却多久没有落袋了（2 秒保险）
  var landStep = 0, lastLandAt = -99;        // 1.5 秒内第几次落袋（'star' 音逐级上行）
  var catchCombo = 0, lastComboAt = -99;     // 2 秒内连续捕获的序号（'catch' 音逐级上行）
  var lastFullAt = -99;           // 上一次播 'full' 的时间（限流 0.25 秒）
  var lastVariantSay = -99;
  var catchTimes = [];            // 最近几秒的捕获时刻（音乐的热闹程度用）
  var intensityTick = 0;

  /** v14：音乐里的铃片对位层 —— 每秒按最近 5 秒的捕获数设一次；不在玩时为 0。 */
  function pushIntensity(force) {
    var w = 0;
    for (var i = 0; i < catchTimes.length; i++) if (t - catchTimes[i] <= 5) catchTimes[w++] = catchTimes[i];
    catchTimes.length = w;
    var on = state.scene === 'play' && !state.restReminder && !state.settingsOpen && force !== 0;
    call('Audio', 'setIntensity', on ? Math.min(1, w / 6) : 0);
  }

  function syncShown() { state.starsShown = Math.max(0, state.stars - inFlight); }

  /** 让 n 颗已入账的星星从 (x, y) 飞向计数器；没有位置 / 不在游戏里 / Entities 不支持时直接显示。 */
  function flyOrShow(n, x, y) {
    if (!(n > 0)) return;
    var E = Game.Entities;
    if (world && state.scene === 'play' && E && typeof E.flyStars === 'function' &&
        typeof x === 'number' && typeof y === 'number' && isFinite(x) && isFinite(y)) {
      var ok = false;
      try { ok = E.flyStars(world, n, x, y, Game.view) === true; } catch (e) { warnOnce('Entities.flyStars', e); }
      if (ok) { if (!(inFlight > 0)) flightIdle = 0; inFlight += n; }
    }
    syncShown();
  }

  function slotCount() { return Math.max(1, Math.floor(cfgNum('ITEM_SLOTS', 99))); }

  /** 手里拿着几种普通道具（升级道具不占格）。 */
  function slotsUsed() {
    var n = 0;
    for (var k in state.items) {
      if (!Object.prototype.hasOwnProperty.call(state.items, k) || !(state.items[k] >= 1)) continue;
      var d = itemDef(k);
      if (d && !d.upgrade) n++;
    }
    return n;
  }

  function variantsCfg() {
    var V = Game.CONFIG && Game.CONFIG.VARIANTS;
    return V && typeof V === 'object' ? V : null;
  }

  function loadSettings() {
    try {
      var raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && typeof data === 'object' && validDifficulty(data.difficulty)) state.difficulty = data.difficulty;
    } catch (e) { /* 损坏或不可用：用默认难度 */ }
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ difficulty: state.difficulty }));
    } catch (e) { /* ignore */ }
  }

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
      // v7：道具库存 —— 只保留 CONFIG.ITEMS 里有的 id，取整并夹到 0~ITEM_MAX_STACK；旧存档没有 items 时为 {}
      var it = data.items;
      if (it && typeof it === 'object' && !Array.isArray(it)) {
        var defs = itemDefs(), cap = maxStack();
        for (var j = 0; j < defs.length; j++) {
          var id = defs[j] && defs[j].id;
          var q = Object.prototype.hasOwnProperty.call(it, id) ? it[id] : 0;
          if (typeof q === 'number' && isFinite(q) && q >= 1) state.items[id] = Math.min(cap, Math.floor(q));
        }
      }
      // 过关会送道具，所以"有库存"不再代表"掉过"；只认存档里的标记
      if (data.itemDropped === true) everDropped = true;
      // v9：关卡 —— n 为 ≥1 的整数，stars 夹到 0~goal-1；旧存档没有 level 时从第 1 关开始（图鉴和星星保留）
      var lv = data.level;
      if (lv && typeof lv === 'object' && typeof lv.n === 'number' && isFinite(lv.n) && lv.n >= 1) {
        setLevel(lv.n, typeof lv.stars === 'number' && isFinite(lv.stars) ? lv.stars : 0);
      }
      // v10：贝壳 / 泡泡等级 —— 取整并夹到 1~上限；旧存档没有 gear 时为 1 / 1
      var g = data.gear;
      if (g && typeof g === 'object') {
        state.gear.shell = gearValue('shell', g.shell);
        state.gear.bubble = gearValue('bubble', g.bubble);
      }
      // v14：见过的配色、闪亮次数 —— 只认 FISH_TYPES 里有的 id；旧存档没有时为空
      var maps = [['variants', 0x7fffffff], ['shiny', 1e9]];
      for (var mi = 0; mi < maps.length; mi++) {
        var src = data[maps[mi][0]];
        if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
        for (var vk in src) {
          if (!Object.prototype.hasOwnProperty.call(src, vk) || !fishDef(vk)) continue;
          var vv = src[vk];
          if (typeof vv === 'number' && isFinite(vv) && vv >= 1) state[maps[mi][0]][vk] = Math.min(maps[mi][1], Math.floor(vv));
        }
      }
    } catch (e) { /* 存档损坏或不可用：忽略 */ }
  }

  function save() {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify({
        stars: state.stars, caught: state.caught, items: state.items, itemDropped: everDropped,
        level: { n: state.level.n, stars: state.level.stars },
        gear: { shell: gearAfterPending('shell'), bubble: gearAfterPending('bubble') },
        variants: state.variants, shiny: state.shiny
      }));
    } catch (e) { /* 隐私模式 / 配额：忽略 */ }
  }

  /* ───────────── 庆祝 ───────────── */

  /** 让一个庆祝上场；levelUp 的号角和语音在它真正亮相的那一刻播（排在 bigCatch 后面时不会抢话）。 */
  function showCelebration(c) {
    state.celebration = c;
    if (c && c.kind === 'levelUp') {
      call('Audio', 'play', 'levelUp');
      call('Audio', 'say', 'ui.levelup', { priority: 1, delay: 0.8 });
    } else if (c && c.kind === 'upgrade') {
      call('Audio', 'play', 'upgrade');
      call('Audio', 'say', c.what === 'shell' ? 'ui.shellup' : 'ui.bubbleup', { priority: 1, delay: 0.5 });
    }
  }

  function queuedCount(kind) {
    var n = 0;
    for (var i = 0; i < celQueue.length; i++) if (celQueue[i].kind === kind) n++;
    return n;
  }

  /** levelUp 永远排在所有非 levelUp 的前面（多个 levelUp 之间按先后）。 */
  function queueLevelUp(c) {
    var i = 0;
    while (i < celQueue.length && celQueue[i].kind === 'levelUp') i++;
    celQueue.splice(i, 0, c);
  }

  /**
   * 本关星星攒够了 → 进入下一关（一次捕获最多过一关，溢出的星星不带入）。
   * 返回 levelUp 庆祝对象；没过关返回 null。
   */
  function advanceLevel(gain) {
    var lv = state.level;
    lv.stars += gain;
    if (!(lv.stars >= lv.goal)) return null;

    var def = levelDefOf(lv.n + 1);
    lv.n = def.n;
    lv.stars = 0;
    lv.goal = def.goal;

    var fish = [], items = [], i, d, cap = maxStack();
    for (i = 0; def.fish && i < def.fish.length; i++) { d = fishDef(def.fish[i]); if (d) fish.push(d); }
    for (i = 0; def.items && i < def.items.length; i++) {
      d = itemDef(def.items[i]);
      if (!d) continue;
      items.push(d);
      state.items[d.id] = Math.min(cap, (state.items[d.id] || 0) + 1);   // 新解锁的道具每种送 1 个
    }
    // v10：升到这一关的赠品（升级珍珠 / 泡泡水等）各 1 个；对应等级已满的不送；庆祝里和新解锁的合并去重
    for (i = 0; def.gifts && i < def.gifts.length; i++) {
      d = itemDef(def.gifts[i]);
      if (!d) continue;
      // 满级的不送；手里攒着的加上去已经够升满的也不送（送了也用不上）
      if (d.upgrade && !(gearAfterPending(d.upgrade) + (state.items[d.id] || 0) < gearMax(d.upgrade))) continue;
      state.items[d.id] = Math.min(cap, (state.items[d.id] || 0) + 1);
      if (items.indexOf(d) < 0) items.push(d);
    }
    return {
      kind: 'levelUp', level: lv.n, fish: fish, items: items,
      time: 0, duration: (fish.length || items.length) ? 5 : 3.2
    };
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

    openSettings: function () {
      if (state.settingsOpen) return;
      state.settingsOpen = true;     // 打开期间世界暂停更新（主循环里判断）
      pushIntensity(0);
      resetPointers();
      call('Audio', 'play', 'page');
    },

    closeSettings: function () {
      if (!state.settingsOpen) return;
      state.settingsOpen = false;
      resetPointers();
      call('Audio', 'play', 'page');
    },

    setDifficulty: function (id) {
      if (!validDifficulty(id)) return;
      state.difficulty = id;         // Entities 每次现取，立即生效
      saveSettings();
      call('Audio', 'play', 'tap');
      call('Audio', 'say', 'ui.diff.' + id, { priority: 1 });
    },

    /**
     * 使用道具：仅 play 场景且库存 > 0 时有效，返回是否使用成功。
     * v10：扣库存后道具图标先飞向作用对象（Entities.useItem），约 0.5 秒后到达时才真正生效（onItemArrive）。
     */
    useItem: function (id) {
      if (state.scene !== 'play' || state.settingsOpen || state.restReminder) return false;
      var item = itemDef(id);
      var have = state.items[id];
      if (!item || !(typeof have === 'number' && have >= 1)) return false;
      if (!upgradeUseful(item)) {          // 升级道具：已满级 → 不消耗，轻轻响一下
        call('Audio', 'play', 'tap');
        return false;
      }

      // 起点：道具栏里这个按钮的位置（要在扣库存之前取，扣完按钮可能就不在了）
      var from = call('UI', 'itemSlotCenter', id, Game.view);
      if (!from || typeof from.x !== 'number' || typeof from.y !== 'number' || !isFinite(from.x) || !isFinite(from.y)) from = undefined;

      if (have - 1 > 0) state.items[id] = have - 1;
      else delete state.items[id];
      if (item.upgrade) pendingUp[item.upgrade] = (pendingUp[item.upgrade] || 0) + 1;

      call('Audio', 'play', 'itemFly');
      save();   // 升级按"飞到之后"的等级存，这半秒里关掉游戏也不会白丢一颗珍珠

      // Entities 负责飞行动画（暂停时一起暂停），到达时回调 onItemArrive；Entities 不可用就立即生效
      var handled = !!world && call('Entities', 'useItem', world, item, Game.view, from) === true;
      if (!handled) Game.actions.onItemArrive(item);
      return true;
    },

    /** v10：道具图标飞到了作用对象上（Entities 通知）—— 这时才开始计时 / 升级，播使用音效和语音。 */
    onItemArrive: function (item) {
      if (!item || item.id === undefined) return;
      var id = item.id;
      var dur = item.duration;
      if (typeof dur === 'number' && isFinite(dur) && dur > 0) {
        state.effects[id] = { left: dur, total: dur };   // 已在生效则重新计满
      }
      call('Audio', 'play', 'itemUse', { id: id });

      var what = item.upgrade;
      if (what === 'shell' || what === 'bubble') {
        if (pendingUp[what] > 0) pendingUp[what]--;
        if (state.gear[what] < gearMax(what)) {
          state.gear[what] += 1;
          var up = { kind: 'upgrade', what: what, level: state.gear[what], shell: currentShell(), time: 0, duration: 3 };
          var cur = state.celebration;
          // 过关庆祝不打断：排在它后面；其余情况立刻亮相
          if ((cur && cur.kind === 'levelUp') || (celQueue.length > 0 && celQueue[0].kind === 'levelUp')) celQueue.push(up);
          else showCelebration(up);
        }
        save();
        return;
      }
      call('Audio', 'say', 'item.' + id, { priority: 1 });
    },

    onCatch: function (type, x, y, info) {
      if (!type || type.id === undefined || type.id === null) return 0;
      var base = typeof type.stars === 'number' && isFinite(type.stars) && type.stars > 0 ? type.stars : 1;
      var dbl = state.effects.double ? itemDef('double') : null;
      // 得星 = ceil(stars × 难度倍率 × 双倍星星倍率)；减一个极小量防止 3×1.5×2 这类浮点误差多进一位
      var gain = Math.max(1, Math.ceil(base * mulOr1(currentDifficulty().starMul) * (dbl ? mulOr1(dbl.starMul) : 1) - 1e-9));
      // v10：高级贝壳每次捕获额外加星（加在倍率之后）
      var sh = currentShell(), bonus = sh && typeof sh.starBonus === 'number' && isFinite(sh.starBonus) && sh.starBonus > 0 ? Math.floor(sh.starBonus) : 0;
      gain += bonus;
      var isNew = !state.caught[type.id];

      state.stars += gain;
      state.caught[type.id] = (state.caught[type.id] || 0) + 1;
      if (catchTimes.length < 64) catchTimes.push(t);
      // v14：星星飞到计数器才显示（Entities 会让 gain 颗星飞过去，每颗落袋时回调 onStarLand）
      if (world && state.scene === 'play' && has('Entities', 'flyStars')) { if (!(inFlight > 0)) flightIdle = 0; inFlight += gain; }
      syncShown();

      // v14：配色与闪亮
      var variant = info && typeof info.variant === 'number' && isFinite(info.variant) && info.variant >= 1 && info.variant <= 30 ? Math.floor(info.variant) : 0;
      var shiny = !!(info && info.shiny);
      var mask = state.variants[type.id] || 0, bit = 1 << variant;
      var newColor = variant > 0 && !(mask & bit);
      state.variants[type.id] = mask | bit;
      var firstShiny = false;
      if (shiny) {
        firstShiny = true;
        for (var sk in state.shiny) if (Object.prototype.hasOwnProperty.call(state.shiny, sk) && state.shiny[sk] > 0) { firstShiny = false; break; }
        state.shiny[type.id] = (state.shiny[type.id] || 0) + 1;
      }

      var levelUp = advanceLevel(gain);   // v9：本关进度；过关了就返回 levelUp 庆祝

      var cur = state.celebration;
      var bigPlaying = !!cur && cur.kind === 'bigCatch';
      // 过关庆祝正在播、或已经排在队首马上要播：谁也不能打断 / 插到它前面
      var lvPlaying = (!!cur && cur.kind === 'levelUp') || (celQueue.length > 0 && celQueue[0].kind === 'levelUp');
      var own = null;                                    // 这一次捕获自己立刻上场的庆祝

      // 连锁捕获（泡泡雨一次包住很多只）：1 秒内的第 2 只起算"连击"，语音和庆祝都限流
      catchBurst = (t - lastCatchAt < 1) ? catchBurst + 1 : 0;
      lastCatchAt = t;
      var chained = catchBurst > 0;

      if (type.big) {
        // 大家伙：一律播 bigCatch，优先级最高（打断正在播的任何庆祝），不再另播 newFriend
        call('Audio', 'play', 'bigCatch');
        var bigCel = { kind: 'bigCatch', type: type, isNew: isNew, time: 0, duration: 4 };
        if (lvPlaying) { if (queuedCount('bigCatch') < 2) celQueue.push(bigCel); }
        else { state.celebration = bigCel; own = bigCel; }
        call('Audio', 'say', type.id, { priority: 1, delay: 0.5 });   // 语音播报：「哇！抓到大鲨鱼啦！」
      } else {
        // v14：2 秒内连续捕获，根音逐级上行（封顶 4）
        catchCombo = (t - lastComboAt < 2) ? Math.min(4, catchCombo + 1) : 0;
        lastComboAt = t;
        call('Audio', 'play', type.rare ? 'rare' : 'catch', { combo: catchCombo });
        // 语音播报：「抓到小橙鱼啦！」连击中只为新朋友播报，其余的省掉，免得一长串排队
        if (isNew || !chained) call('Audio', 'say', type.id, { priority: isNew ? 1 : 0, delay: 0.15 });

        if (isNew) {
          var friend = { kind: 'newFriend', type: type, time: 0, duration: 2.2 };
          if (bigPlaying || lvPlaying) {
            if (queuedCount('newFriend') < 3) celQueue.push(friend);   // 不打断 bigCatch / levelUp，排在它后面
          } else if (chained && cur && cur.kind === 'newFriend' && cur.time < 1) {
            // 连击里上一位新朋友才刚亮相：别一闪而过，排到后面缩短播放；最多排 3 位，再多的不排（图鉴里照样记上了）
            friend.duration = 1.4;
            if (queuedCount('newFriend') < 3) celQueue.push(friend);
          } else {
            state.celebration = friend;
            own = friend;
          }
        }
      }

      // v14：第一次抓到这种生物的一套新颜色（同一次已经是 newFriend 就不再另加）；排队规则同 newFriend
      if (newColor && !isNew) {
        var colorCel = { kind: 'newColor', type: type, variant: variant, time: 0, duration: 1.8 };
        if (own || bigPlaying || lvPlaying || (cur && cur.kind === 'newFriend' && cur.time < 1) || (cur && cur.kind === 'newColor' && cur.time < 1)) {
          if (queuedCount('newColor') + queuedCount('newFriend') < 3) celQueue.push(colorCel);
        } else {
          state.celebration = colorCel;
          own = colorCel;
        }
        if (t - lastVariantSay >= 20) { lastVariantSay = t; call('Audio', 'say', 'ui.variant', { priority: 0, delay: 0.4 }); }
      }
      // v14：闪亮朋友：额外的星星、闪光音；存档里第一次时说一句
      if (shiny) {
        call('Audio', 'play', 'shiny');
        if (firstShiny) call('Audio', 'say', 'ui.shiny', { priority: 1, delay: 0.4 });
      }

      if (levelUp) {
        // 过关庆祝优先级最高、绝不丢：这一次捕获自己的 bigCatch / newFriend 先亮相，紧接着就是它；
        // 否则立刻上场（顶掉正在播的普通庆祝）；上一个 levelUp 还在播 / 还在排队（彩虹网连过两关）就排在它后面
        if (own || lvPlaying) queueLevelUp(levelUp);
        else showCelebration(levelUp);
      }

      rollItemDrop(type, x, y);
      if (shiny) {
        var V = variantsCfg();
        addBonusStars(Math.floor(posNum(V && V.shinyStars, 0)), x, y);
      }
      save();
      return gain;
    },

    /** v14：一颗（合计 amount 颗星的）星星飞到了计数器：界面数字加上、弹一下、"叮"逐级上行。 */
    onStarLand: function (amount) {
      var a = typeof amount === 'number' && isFinite(amount) && amount > 0 ? amount : 0;
      inFlight = Math.max(0, inFlight - a);
      flightIdle = 0;
      syncShown();
      landStep = (t - lastLandAt < 1.5) ? Math.min(4, landStep + 1) : 0;
      lastLandAt = t;
      call('Audio', 'play', 'star', { step: landStep });
      state.starPop = 1;
    },

    /** v9：有生物开始在泡泡里挣扎（Entities 通知）。本次启动内第一次时用语音教一下"快点它"。 */
    onStruggle: function (type, x, y) {
      if (saidStruggle) return;
      saidStruggle = true;
      call('Audio', 'say', 'ui.struggle');
    },

    /** v9：泡泡被刺破、生物溜走了。不扣星星，只说一句轻松的话（至少间隔 8 秒）。 */
    onEscape: function (type, x, y) {
      if (!saidStruggle) { saidStruggle = true; call('Audio', 'say', 'ui.struggle'); return; }
      if (t - lastEscapeSay < 8) return;
      lastEscapeSay = t;
      call('Audio', 'say', 'ui.escape', { priority: 0 });
    },

    /**
     * v11：某只生物做出了反应（Entities 在 wrap / catch / escape 时通知）。
     * 捣乱类按难度倍率写 state.debuffs（简单难度或护盾生效时不写）；bonus 直接加星；都播 'react' 音效。
     */
    onReact: function (type, reaction, x, y) {
      if (!reaction || typeof reaction.kind !== 'string') return;
      var kind = reaction.kind;
      var m = currentDifficulty().react;
      m = typeof m === 'number' && isFinite(m) ? Math.max(0, m) : 1;
      var active = m > 0 && !state.effects.shield, took = false;

      if (kind === 'ink' && active) {
        took = setDebuff('ink', posNum(reaction.time, 3) * m);
        var ink = state.debuffs.ink, area = Math.max(0, Math.min(1, posNum(reaction.area, 0.3)));
        if (ink) {
          ink.area = Math.max(typeof ink.area === 'number' ? ink.area : 0, area);   // 重复喷墨：不叠加，取大的那片
          if (typeof ink.seed !== 'number') ink.seed = Math.random();
        }
      } else if (kind === 'shock' && active) {
        took = setDebuff('stun', posNum(reaction.stun, 2) * m);
      } else if (kind === 'sting' && active) {
        took = setDebuff('sting', posNum(reaction.time, 3) * m);
        var st = state.debuffs.sting, slow = Math.max(0.1, Math.min(1, posNum(reaction.slow, 0.5)));
        if (st) st.slow = typeof st.slow === 'number' ? Math.min(st.slow, slow) : slow;
      } else if (kind === 'dark' && active) {
        took = setDebuff('dark', posNum(reaction.time, 3) * m);
      } else if (kind === 'bonus') {
        addBonusStars(Math.floor(posNum(reaction.stars, 0)), x, y);
      }

      call('Audio', 'play', 'react', { kind: kind, anim: reaction.anim });
      // 有语音的捣乱：本次启动内第一次真正生效时解释一句
      if (took && !saidReact[kind]) {
        saidReact[kind] = true;
        call('Audio', 'say', 'ui.react.' + kind, { priority: 0, delay: 0.4 });
      }
    },

    /** v12：导演的事件开始 / 结束（Entities 通知）。 */
    onEvent: function (kind, phase, info) {
      if (typeof kind !== 'string') return;
      if (phase === 'start') {
        info = info || {};
        var ev = { kind: kind, time: 0, duration: posNum(info.duration, 0) };
        if (info.type) ev.type = info.type;
        if (typeof info.total === 'number') { ev.total = info.total; ev.caught = 0; }
        state.event = ev;
        call('Audio', 'play', 'event', { kind: kind });
        if (kind === 'school' || kind === 'hunt' || kind === 'rare') {
          var last = lastEventSay[kind];
          if (last === undefined || t - last >= 45) {
            lastEventSay[kind] = t;
            call('Audio', 'say', 'ui.event.' + kind, { priority: 0, delay: 0.3 });
          }
        }
        if (kind === 'party' || kind === 'hunt') call('Audio', 'setMood', kind);
      } else {
        if (state.event && state.event.kind === kind) state.event = null;
        if (kind === 'party' || kind === 'hunt') call('Audio', 'setMood', 'calm');
      }
    },

    /** v12：鱼群里每抓到一条。全抓到时额外奖励 SCHOOL_CLEAR_STARS × total 颗星（向上取整，不乘倍率）。 */
    onSchool: function (type, caught, total, x, y) {
      var ev = state.event;
      if (ev && ev.kind === 'school') { ev.caught = caught; if (typeof total === 'number') ev.total = total; }
      if (typeof total === 'number' && total > 0 && caught === total) {
        call('Audio', 'play', 'schoolClear');
        call('Audio', 'say', 'ui.school.clear', { priority: 1, delay: 0.3 });
        addBonusStars(Math.ceil(posNum(Game.CONFIG && Game.CONFIG.SCHOOL_CLEAR_STARS, 0.5) * total - 1e-9), x, y);
      }
    },

    /** v12：小鱼被捕食者吞了。没有任何惩罚。 */
    onEaten: function (predType, preyType, x, y) {
      call('Audio', 'play', 'gulp');
      if (!saidEaten) { saidEaten = true; call('Audio', 'say', 'ui.eaten', { priority: 0, delay: 0.3 }); }
    },

    /** v12：捕食者被抓、肚子里的小鱼得救：每条加 RESCUE_STARS 颗星（不乘倍率、不计入图鉴）。 */
    onRescue: function (preyTypes, x, y) {
      var n = Array.isArray(preyTypes) ? preyTypes.length : 0;
      if (!(n > 0)) return;
      call('Audio', 'play', 'rescue');
      if (t - lastRescueSay >= 20) { lastRescueSay = t; call('Audio', 'say', 'ui.rescue', { priority: 0, delay: 0.6 }); }
      addBonusStars(Math.floor(posNum(Game.CONFIG && Game.CONFIG.RESCUE_STARS, 2)) * n, x, y);
    },

    /** v13：一个泡泡一次包住了 count 只（≥ 2）：每多一只额外奖励 MULTI_CATCH.bonus 颗星（不乘倍率）。 */
    onMulti: function (count, x, y) {
      if (!(typeof count === 'number' && isFinite(count) && count >= 2)) return;
      call('Audio', 'play', 'multi', { count: count });
      if (t - lastMultiSay >= 20) { lastMultiSay = t; call('Audio', 'say', 'ui.multi', { priority: 0, delay: 0.5 }); }
      var M = Game.CONFIG && Game.CONFIG.MULTI_CATCH;
      var n = Math.floor(posNum(M && M.bonus, 0) * (count - 1) + 1e-9);
      if (n > 0) addBonusStars(n, x, y);
    },

    /** v9：重新开始 —— 清空关卡、星星、图鉴、道具，回到第 1 关。难度、语言、静音不动。 */
    resetProgress: function () {
      var k;
      state.stars = 0;
      for (k in state.caught) if (Object.prototype.hasOwnProperty.call(state.caught, k)) delete state.caught[k];
      for (k in state.items) if (Object.prototype.hasOwnProperty.call(state.items, k)) delete state.items[k];
      for (k in state.effects) if (Object.prototype.hasOwnProperty.call(state.effects, k)) delete state.effects[k];
      clearDebuffs();
      if (state.event && (state.event.kind === 'party' || state.event.kind === 'hunt')) call('Audio', 'setMood', 'calm');
      state.event = null;
      setLevel(1, 0);
      state.gear.shell = 1;
      state.gear.bubble = 1;
      pendingUp.shell = 0;
      pendingUp.bubble = 0;
      everDropped = false;
      state.itemDrop = null;
      state.celebration = null;
      celQueue.length = 0;
      soundQueue.length = 0;
      catchBurst = 0;
      lastCatchAt = -99;
      for (k in state.variants) if (Object.prototype.hasOwnProperty.call(state.variants, k)) delete state.variants[k];
      for (k in state.shiny) if (Object.prototype.hasOwnProperty.call(state.shiny, k)) delete state.shiny[k];
      state.albumVariant = 0;
      inFlight = 0; flightIdle = 0; catchCombo = 0; landStep = 0;
      state.starPop = 0;
      syncShown();
      call('Audio', 'stopVoice');
      // 重建世界：清掉所有生物 / 泡泡 / 特效，让第 1 关的生物重新出现
      var fresh = call('Entities', 'create');
      if (fresh) { world = fresh; Game.world = world; }
      resetPointers();
      save();
    }
  };

  /** 奖励星星（反应的 bonus、鱼群全抓、救援）：不乘任何倍率；计入总星星和本关进度，可以过关；存档。 */
  function addBonusStars(n, x, y) {
    if (!(n > 0)) return;
    state.stars += n;
    flyOrShow(n, x, y);                   // v14：有位置时星星飞过去才显示，否则直接计入
    var levelUp = advanceLevel(n);
    if (levelUp) {
      var cur = state.celebration;
      // 这次捕获自己的庆祝刚刚上场（或已有 levelUp）：排在后面；否则立刻亮相
      if ((cur && (cur.kind === 'levelUp' || cur.time < 0.05)) || (celQueue.length > 0 && celQueue[0].kind === 'levelUp')) queueLevelUp(levelUp);
      else showCelebration(levelUp);
    }
    save();
  }

  function posNum(v, d) { return typeof v === 'number' && isFinite(v) && v > 0 ? v : d; }

  /**
   * 写入一个捣乱：重复触发时取较长的剩余时间，不叠加。
   * 续时的时候把"已经过去的时间"留在 total 里，这样墨 / 黑暗不会重新淡入闪一下。返回是否生效。
   */
  function setDebuff(id, seconds) {
    if (!(seconds > 0)) return false;
    var d = state.debuffs[id];
    if (d && d.left > 0) {
      if (seconds > d.left) {
        var elapsed = Math.max(0, d.total - d.left);
        d.left = seconds;
        d.total = seconds + elapsed;
      }
    } else {
      state.debuffs[id] = { left: seconds, total: seconds };
    }
    return true;
  }

  function clearDebuffs() {
    for (var k in state.debuffs) if (Object.prototype.hasOwnProperty.call(state.debuffs, k)) delete state.debuffs[k];
  }

  /** 道具掉落结算（在加星之后）。 */
  function rollItemDrop(type, x, y) {
    var base = 0;
    if (type.legend) base = cfgNum('ITEM_DROP_LEGEND', 1);        // v9：传说级
    else if (type.big) base = cfgNum('ITEM_DROP_BIG', 0);
    else if (type.rare) base = cfgNum('ITEM_DROP_RARE', 0);
    else if (typeof type.stars === 'number' && type.stars >= cfgNum('ITEM_DROP_SPECIAL_STARS', Infinity)) base = cfgNum('ITEM_DROP_SPECIAL', 0);
    var d = currentDifficulty().itemDrop;
    var p = Math.min(1, base * (typeof d === 'number' && isFinite(d) && d >= 0 ? d : 1));
    var sure = !everDropped && (type.big || type.rare || type.legend);   // 从没掉过：第一只大家伙或稀有生物必掉
    if (!sure && !(p > 0)) return;

    // 候选：当前关已解锁的道具（第 1 关什么都没解锁时不掉，也不消耗"首掉必中"）；v14：存满的也在候选里，抽中了改成撒星星
    var defs = itemDefs(), cap = maxStack(), pool = [], total = 0, i, wgt;
    for (i = 0; i < defs.length; i++) {
      if (!defs[i] || defs[i].id === undefined) continue;
      if (!unlockedNow(defs[i])) continue;
      // v10：升级道具只在对应等级未满、且库存里没有同种时才可能掉
      if (defs[i].upgrade && (!upgradeUseful(defs[i]) || (state.items[defs[i].id] || 0) > 0)) continue;
      wgt = typeof defs[i].weight === 'number' && defs[i].weight > 0 ? defs[i].weight : 0;
      if (wgt <= 0) continue;
      pool.push(defs[i]);
      total += wgt;
    }
    if (!pool.length) return;                 // 没有可掉的道具
    if (!sure && !(Math.random() < p)) return;

    var roll = Math.random() * total, item = pool[pool.length - 1];
    for (i = 0; i < pool.length; i++) {
      roll -= pool[i].weight;
      if (roll <= 0) { item = pool[i]; break; }
    }
    var dx = typeof x === 'number' && isFinite(x) ? x : Game.view.w / 2, dy = typeof y === 'number' && isFinite(y) ? y : Game.view.h / 2;
    var have = state.items[item.id] || 0;
    // v14 道具格：该种已满；或是新的一种普通道具而格子已满；或过关赠送让手里的种类已经超过格数（用到不超过为止）
    //   → 放不下，改成从掉落处撒星星
    var used = item.upgrade ? 0 : slotsUsed();
    if (have >= cap || (!item.upgrade && (used > slotCount() || (!(have > 0) && used >= slotCount())))) {
      everDropped = true;
      call('Audio', 'play', 'itemDrop');
      addBonusStars(Math.floor(cfgNum('ITEM_OVERFLOW_STARS', 3)), dx, dy);
      return;
    }
    state.items[item.id] = Math.min(cap, have + 1);
    state.itemDrop = {
      item: item,
      x: typeof x === 'number' && isFinite(x) ? x : Game.view.w / 2,
      y: typeof y === 'number' && isFinite(y) ? y : Game.view.h / 2,
      time: 0, duration: cfgNum('ITEM_DROP_ANIM', 2.2)
    };
    everDropped = true;
    call('Audio', 'play', 'itemDrop');
    if (!saidItemHint) {
      saidItemHint = true;
      call('Audio', 'say', 'ui.item', { priority: 0, delay: 2.2 });   // 优先级低：被庆祝语音挤掉也没关系
    }
  }

  /** 调试 / 自动化测试用的小入口，不参与正式逻辑。 */
  var debug = (Game.debug = Game.debug || {});
  debug.giveItem = function (id, n) {
    if (!itemDef(id)) return 0;
    var add = typeof n === 'number' && isFinite(n) ? Math.floor(n) : 1;
    var v = Math.max(0, Math.min(maxStack(), (state.items[id] || 0) + add));
    if (v > 0) state.items[id] = v; else delete state.items[id];
    save();
    return v;
  };
  debug.giveAll = function (n) {
    var defs = itemDefs();
    for (var i = 0; i < defs.length; i++) debug.giveItem(defs[i].id, n === undefined ? 1 : n);
    return state.items;
  };
  debug.startEffect = function (id, seconds) {
    var item = itemDef(id);
    if (!item || !(item.duration > 0)) return false;
    var dur = seconds > 0 ? seconds : item.duration;
    state.effects[id] = { left: dur, total: dur };
    return true;
  };
  /** 直接跳到第 n 关：同步 goal、本关星星清零、不触发庆祝。 */
  debug.setLevel = function (n) {
    setLevel(n, 0);
    if (world) call('Entities', 'resetDirector', world, Game.view);   // 跳关后导演重置
    save();
    return state.level.n;
  };
  /** v14：在屏幕中央游出一只指定的生物（可指定配色 / 闪亮），返回它；失败返回 null。 */
  debug.spawn = function (id, opts) {
    var type = fishDef(id), E = Game.Entities;
    if (!type || !world || !E || typeof E.spawn !== 'function') return null;
    try { return E.spawn(world, type, opts || null, Game.view) || null; } catch (e) { warnOnce('Entities.spawn', e); }
    return null;
  };
  /** v14：直接设置星星总数（界面数字同步，不触发过关）。 */
  debug.setStars = function (n) {
    state.stars = Math.max(0, Math.floor(Number(n) || 0));
    inFlight = 0;
    syncShown();
    save();
    return state.stars;
  };
  /** 直接设置贝壳 / 泡泡等级（省略的那个不变），不触发庆祝。 */
  debug.setGear = function (shell, bubble) {
    if (shell !== undefined && shell !== null) state.gear.shell = gearValue('shell', shell);
    if (bubble !== undefined && bubble !== null) state.gear.bubble = gearValue('bubble', bubble);
    save();
    return { shell: state.gear.shell, bubble: state.gear.bubble };
  };
  /**
   * 直接对屏幕中央触发某种生物某个时机（'wrap' | 'catch' | 'escape'，省略则全部）的反应。
   * 返回触发了的反应列表。
   */
  debug.react = function (typeId, on) {
    var type = fishDef(typeId);
    if (!type) return [];
    var list = Array.isArray(type.react) ? type.react.filter(function (r) { return r && (!on || r.on === on); }) : [];
    var x = Game.view.w / 2, y = Game.view.h * 0.42;
    var done = false;
    if (world && has('Entities', 'react')) {
      try { done = Game.Entities.react(world, type, on, x, y, Game.view) === true; } catch (e) { warnOnce('Entities.react', e); }
    }
    if (!done) for (var i = 0; i < list.length; i++) Game.actions.onReact(type, list[i], x, y);
    return list;
  };
  debug.clearDebuffs = function () { clearDebuffs(); };
  /** 立刻触发指定的导演事件（'school' | 'hunt' | 'rare' | 'party' | 'big'）；素材不足时返回 false。 */
  debug.event = function (kind) {
    if (!world || !has('Entities', 'event')) return false;
    return call('Entities', 'event', world, kind, Game.view) === true;
  };
  debug.clearEffects = function () {
    for (var k in state.effects) if (Object.prototype.hasOwnProperty.call(state.effects, k)) delete state.effects[k];
  };

  /** 每帧推进与画面无关的状态：庆祝计时、延迟音效、休息提醒。 */
  function tickState(dt) {
    var cel = state.celebration;
    if (cel) {
      cel.time += dt;
      if (cel.time >= cel.duration) {
        state.celebration = null;
        if (celQueue.length) showCelebration(celQueue.shift());
      }
    } else if (celQueue.length) {
      showCelebration(celQueue.shift());
    }

    intensityTick += dt;
    if (intensityTick >= 1) { intensityTick = 0; pushIntensity(); }

    // v14：星星落袋的弹跳衰减；有星星在飞却 2 秒没有任何落袋（粒子被清掉、切场景等）→ 直接显示
    if (state.starPop > 0) state.starPop = Math.max(0, state.starPop - dt / 0.25);
    if (inFlight > 0) {
      flightIdle += dt;
      if (flightIdle >= 2) { inFlight = 0; flightIdle = 0; syncShown(); }
    } else if (state.starsShown !== state.stars) syncShown();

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

    // 持续型道具倒计时：只在 play 场景、未显示休息提醒时走（设置面板打开 / 切后台时整个 tickState 都不走）
    if (state.scene === 'play' && !state.restReminder) {
      for (var id in state.effects) {
        if (!Object.prototype.hasOwnProperty.call(state.effects, id)) continue;
        var ef = state.effects[id];
        if (ef && typeof ef.left === 'number') ef.left -= dt;
        if (!ef || !(ef.left > 0)) {
          delete state.effects[id];
          call('Audio', 'play', 'effectEnd');
        }
      }
    }

    // v11：捣乱的倒计时 —— 只在真正在玩时走；回到标题页就清空
    if (state.scene === 'play' && !state.restReminder) {
      for (var dk in state.debuffs) {
        if (!Object.prototype.hasOwnProperty.call(state.debuffs, dk)) continue;
        var db = state.debuffs[dk];
        if (db && typeof db.left === 'number') db.left -= dt;
        if (!db || !(db.left > 0)) delete state.debuffs[dk];
      }
    } else if (state.scene === 'title') {
      clearDebuffs();
    }

    // v12：事件已进行的时间（暂停时停）
    if (state.event && state.scene === 'play' && !state.restReminder) state.event.time += dt;

    // 道具爆出动画
    var drop = state.itemDrop;
    if (drop) {
      drop.time += dt;
      if (!(drop.time < drop.duration)) state.itemDrop = null;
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
    if (state.settingsOpen) {
      // 设置面板打开：点击全部交给 UI（静音、语言、难度都在面板里），绝不发射泡泡
      if (has('UI', 'handleTap')) call('UI', 'handleTap', x, y, state, view);
      else Game.actions.closeSettings();
      return;
    }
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
    if (fired === 'stunned') {
      // 被电麻了：没吐出泡泡，只有"麻麻"的提示音（最小间隔 0.3 秒）
      if (t - lastStunnedAt >= 0.3) { lastStunnedAt = t; call('Audio', 'play', 'stunned'); }
      return;
    }
    if (fired === 'full') {
      // v14：泡泡已到上限：贝壳"噗"地吐个小泡泡（Entities 画），软软的低音（限流 0.25 秒）
      if (t - lastFullAt >= 0.25) { lastFullAt = t; call('Audio', 'play', 'full'); }
      return;
    }
    if (fired === 'poke') {
      // v14：戳破了一个空泡泡：越高音越高，像敲木琴
      call('Audio', 'play', 'poke', { pitch: Math.max(0, Math.min(1, 1 - y / Math.max(1, view.h))) });
      return;
    }
    if (fired !== false) {
      call('Audio', 'play', 'shoot');   // 泡泡太多被忽略时不出声，也不提示
      // 墨还在：每成功发射一次（多发也算一次点击）擦掉一点
      var ink = state.debuffs.ink;
      if (ink && ink.left > 0) ink.left = Math.max(0, ink.left - cfgNum('INK_WIPE', 0.35));
    }
  }

  /** 点击判定的位移阈值：鼠标保持原手感；触屏手指容易抖，按 max(10px, 12*s)。 */
  function tapSlop(isMouse) {
    return isMouse ? TAP_SLOP : Math.max(10, 12 * (Game.view.s || 1));
  }

  function pointerDown(id, x, y, isMouse) {
    call('Audio', 'unlock');   // 必须在用户手势回调里同步调用
    var deferred = state.scene === 'album' && !state.settingsOpen;   // 图鉴里要区分拖动与点击，点击放到抬起时判定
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

      // 设置面板打开时世界暂停：不推进状态、不更新实体，只照常绘制（背景动画继续）
      if (!state.settingsOpen) {
        tickState(dt);
        if (world) call('Entities', 'update', world, dt, t, view);
      }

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
    loadSettings();
    loadSave(); syncShown();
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
