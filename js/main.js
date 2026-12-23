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
    albumVariant: 0,
    // v15：小鱼缸 { fish: [{ id, variant, love }], decos: [{ id, x }], owned: { [decoId]: true } }，随存档保存
    tank: { fish: [], decos: [], owned: {} },
    // v15：游玩记录 { 'YYYY-MM-DD': 秒 }（最近 14 天）、每天认识的新朋友 { 日期: [typeId...] }（最近 7 天）
    playLog: {},
    dayFriends: {},
    // v15：家长区的选项（quiet 在这里永远是布尔：没有手动选过时跟随系统的"减少动态效果"）
    prefs: prefsDefault(),
    parentOpen: false,
    // v16：朋友的小请求 null | { kind, host, type?, color?, size?, need, got, time, done }（不存档）；完成过几个（存档）
    request: null,
    requestsDone: 0,
    // v17：贴纸 { [id]: 得到的日期 }、还没看过的 { [id]: true }、贴在本子上的 [{ id, x, y, rot }]、统计、今天的客人；都存档
    stickers: {},
    stickersNew: {},
    stickerPage: [],
    counters: { multiMax: 0, schools: 0, rescues: 0, items: 0, days: 0, lastDay: '', visitors: 0, bookSeen: false },
    visitor: null
  });
  Game.prefs = function () { return state.prefs; };
  /** 今天的日期 'YYYY-MM-DD'（本地），state.playLog / state.dayFriends 的 key。 */
  Game.today = function () { return todayKey(); };   // v17：Game.dateOverride 不为空时返回它（todayKey 里判断）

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
  // v15：小鱼缸、家长区、晚安
  var tankWorld = null;           // 鱼缸的运行时对象（Entities.tankCreate()），与 world 分开，切场景时保留
  var tankFrom = 'title';         // 进鱼缸之前的场景
  var tankSeen = false;           // 存档里是否进过鱼缸（第一次进入说 'ui.tank'）
  var tankMem = {};               // 每种生物攒下的 love（移出鱼缸再放回来不清零）
  var tankDirty = false, tankSaveT = 0;
  var lastFeedAt = -99, lastGrowSay = -99;
  var petAt = {}, introAt = {};   // 每种生物上一次"摸摸加 love" / 说自我介绍的游戏时间
  var quietChosen = null;         // 家长手动选的安静海洋（null = 跟随系统）
  var dayKey = '';                // 今天的日期（每秒刷新一次）
  var dayTick = 0, logSaveT = 0;
  // v16：朋友的小请求
  // v17：贴纸本、今天的客人、四季
  var stickersFrom = 'title';     // 进贴纸本之前的场景
  var lastStickerSay = -99;
  var stickerTapAt = {};          // 每张贴纸上一次说自我介绍的游戏时间（10 秒节流）
  var seasonId = null;            // 上一次通知 Audio 的季节
  var visWait = null;             // 距今天的客人出场还有多少秒（null = 还没开始，用 first）
  var dateTick = 0;
  var reqWait = null;             // 距下一个请求出现还有多少秒（只在真正在玩时走；null = 还没开始，用 first）
  var REQ_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];
  var groupCache = {};
  var reqFinish = null;           // 这一次捕获刚好数够的请求（onCatch 结尾发奖励）
  var countQueue = [];            // 排队等着说的数数（数字 n；0 = 完成的小号角和语音），相邻两次至少隔 COUNT_GAP 秒
  var countCool = 0;
  var COUNT_GAP = 0.45;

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

  /* ───────────── 家长区的选项（v15） ───────────── */

  function restOptions() {
    var o = Game.CONFIG && Game.CONFIG.REST_OPTIONS;
    return Array.isArray(o) && o.length ? o : [0, 10, 15, 20, 30];
  }

  function validRest(v) { return typeof v === 'number' && isFinite(v) && restOptions().indexOf(v) >= 0; }

  function prefsDefault() {
    var d = Game.CONFIG && Game.CONFIG.PREFS_DEFAULT;
    if (!d || typeof d !== 'object') d = {};
    return {
      restMinutes: validRest(d.restMinutes) ? d.restMinutes : cfgNum('REST_REMINDER_MINUTES', 15),
      restMode: d.restMode === 'goodnight' ? 'goodnight' : 'remind',
      music: d.music !== false, sfx: d.sfx !== false, voice: d.voice !== false,
      quiet: d.quiet === true
    };
  }

  /** 系统的"减少动态效果"。 */
  function systemQuiet() {
    try {
      if (typeof window.matchMedia !== 'function') return false;
      var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      return !!(mq && mq.matches);
    } catch (e) { return false; }
  }

  /** quietChosen 为 null（没手动选过）时跟随系统。 */
  function applyQuiet() { state.prefs.quiet = quietChosen === null ? systemQuiet() : quietChosen; }

  function pushVolumes() {
    call('Audio', 'setVolumes', { music: state.prefs.music, sfx: state.prefs.sfx, voice: state.prefs.voice });
  }

  /** 校验并写入一个选项；非法返回 false（不存档、不通知 Audio）。 */
  function assignPref(key, value) {
    var p = state.prefs;
    if (key === 'restMinutes') { if (!validRest(value)) return false; p.restMinutes = value; }
    else if (key === 'restMode') { if (value !== 'remind' && value !== 'goodnight') return false; p.restMode = value; }
    else if (key === 'music' || key === 'sfx' || key === 'voice') { if (typeof value !== 'boolean') return false; p[key] = value; }
    else if (key === 'quiet') { if (value !== null && typeof value !== 'boolean') return false; quietChosen = value; applyQuiet(); }
    else return false;
    return true;
  }

  function loadSettings() {
    var def = Game.CONFIG && Game.CONFIG.PREFS_DEFAULT;
    quietChosen = def && typeof def.quiet === 'boolean' ? def.quiet : null;
    try {
      var raw = window.localStorage.getItem(SETTINGS_KEY);
      var data = raw ? JSON.parse(raw) : null;
      if (data && typeof data === 'object') {
        if (validDifficulty(data.difficulty)) state.difficulty = data.difficulty;
        var pr = data.prefs;
        if (pr && typeof pr === 'object') {
          var keys = ['restMinutes', 'restMode', 'music', 'sfx', 'voice', 'quiet'];
          for (var i = 0; i < keys.length; i++) if (Object.prototype.hasOwnProperty.call(pr, keys[i])) assignPref(keys[i], pr[keys[i]]);
        }
      }
    } catch (e) { /* 损坏或不可用：用默认值 */ }
    applyQuiet();
  }

  function saveSettings() {
    try {
      var p = state.prefs;
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        difficulty: state.difficulty,
        prefs: { restMinutes: p.restMinutes, restMode: p.restMode, music: p.music, sfx: p.sfx, voice: p.voice, quiet: quietChosen }
      }));
    } catch (e) { /* ignore */ }
  }

  /* ───────────── 日期、游玩记录（v15） ───────────── */

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function todayKey() {
    var o = Game.dateOverride;                 // v17：调试用的日期（Game.debug.setDate）
    return typeof o === 'string' && DATE_RE.test(o) ? o : dateKey(new Date());
  }
  /** 'YYYY-MM-DD' 往前 / 往后 n 天。 */
  function shiftDay(key, n) {
    var p = key.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }

  /** 只保留最近 days 天（含今天）的记录。 */
  function pruneDays(map, days) {
    var cut = shiftDay(todayKey(), -(days - 1));
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k) && (!DATE_RE.test(k) || k < cut)) delete map[k];
  }

  function refreshDay(force) {
    var k = todayKey();
    if (k === dayKey && !force) return;
    dayKey = k;
    pruneDays(state.playLog, 14);
    pruneDays(state.dayFriends, 7);
    ensureVisitor();                           // v17：换了一天就换客人、换季
    pushSeason();
  }

  /* ───────────── 四季、今天的客人（v17） ───────────── */

  function currentSeason() {
    try { if (typeof Game.season === 'function') return Game.season() || null; } catch (e) { warnOnce('season', e); }
    return null;
  }

  function pushSeason() {
    var se = currentSeason(), id = se && se.id !== undefined ? se.id : null;
    if (id === seasonId) return;
    seasonId = id;
    if (id !== null) call('Audio', 'setSeason', id);      // 可选接口：没有就跳过
  }

  function visitorCfg() {
    var V = Game.CONFIG && Game.CONFIG.VISITOR;
    return V && typeof V === 'object' ? V : {};
  }

  /** FNV-1a：同一个字符串永远得到同一个数。 */
  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
    return h >>> 0;
  }

  /** 能当客人的：当前关已解锁、非 big、非 rare、非 legend。 */
  function visitorPool() {
    var list = (Game.CONFIG && Game.CONFIG.FISH_TYPES) || [], out = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d && d.id !== undefined && !d.big && !d.rare && !d.legend && unlockedNow(d)) out.push(d);
    }
    return out;
  }

  /** 'YYYY-MM-DD' 是第几天（从 1970-01-01 起）。 */
  function dayNumber(key) {
    var p = key.split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }

  /** 第 block 轮的出场顺序：n 位候选按这一轮的哈希洗牌（同样的 n 和 block 永远得到同一个顺序）。 */
  function visitorOrder(n, block) {
    var a = [], i, j, tmp, h = hashStr('visitor|' + n + '|' + block);
    for (i = 0; i < n; i++) a.push(i);
    for (i = n - 1; i > 0; i--) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      j = h % (i + 1);
      tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  /**
   * 这一天的客人：只由日期（和候选名单）决定，同一天永远是同一位。
   * 候选按"每 n 天一轮、每轮用哈希洗一次牌"轮流出场；一轮的第一位如果和上一轮的最后一位相同，就顺延一位（和第二位对调），
   * 所以相邻两天不会是同一位。
   */
  function pickVisitor(date) {
    var pool = visitorPool(), n = pool.length;
    if (!n) return null;
    var day = dayNumber(date), block = Math.floor(day / n), pos = ((day % n) + n) % n, idx = 0;
    if (n === 2) idx = pos;
    else if (n > 2) {
      var order = visitorOrder(n, block);
      if (pos <= 1) {
        var prev = visitorOrder(n, block - 1);
        if (order[0] === prev[n - 1]) { var sw = order[0]; order[0] = order[1]; order[1] = sw; }
      }
      idx = order[pos];
    }
    var type = pool[idx], vs = Array.isArray(type.variants) ? type.variants.length : 0, variant = 0;
    var chance = visitorCfg().variantChance;
    chance = typeof chance === 'number' && isFinite(chance) ? chance : 0;
    if (vs > 0 && (hashStr('variant|' + date) % 1000) / 1000 < chance) variant = 1 + hashStr('which|' + date) % vs;
    return { date: date, id: type.id, variant: variant, caught: false };
  }

  /** 客人不是今天的（或还没有）：换一位，出场计时重来。 */
  function ensureVisitor() {
    var v = state.visitor, k = dayKey || todayKey();
    if (v && v.date === k && fishDef(v.id)) return;
    state.visitor = pickVisitor(k);
    visWait = null;
  }

  function visitorOnStage() {
    return !!world && call('Entities', 'hasVisitor', world) === true;
  }

  /** 让今天的客人出场；返回生物或 null。 */
  function spawnVisitorNow() {
    var v = state.visitor, E = Game.Entities;
    if (!v || !world || !E || typeof E.spawnVisitor !== 'function') return null;
    var se = currentSeason(), f = null;
    try { f = E.spawnVisitor(world, Game.view, { id: v.id, variant: v.variant, hat: se && se.hat ? se.hat : null }) || null; }
    catch (e) { warnOnce('Entities.spawnVisitor', e); }
    if (f) {
      call('Audio', 'play', 'visitor');
      call('Audio', 'say', 'ui.visitorHere', { priority: 1 });
    }
    return f;
  }

  /** 每帧（只在真正在玩时）：今天还没抓到、没有事件、场上没有客人 → 到点就出场。 */
  function tickVisitor(dt) {
    var v = state.visitor;
    if (!v || v.caught || !has('Entities', 'spawnVisitor')) return;
    if (visWait === null) visWait = posNum(visitorCfg().first, 20);
    if (visitorOnStage()) return;
    visWait -= dt;
    if (visWait > 0) return;
    if (state.event) { visWait = 0; return; }
    visWait = spawnVisitorNow() ? posNum(visitorCfg().retry, 40) : 5;
  }

  /* ───────────── 贴纸（v17） ───────────── */

  function stickerDefs() {
    var L = Game.CONFIG && Game.CONFIG.STICKERS;
    return Array.isArray(L) ? L : [];
  }

  function stickerDef(id) {
    var L = stickerDefs();
    for (var i = 0; i < L.length; i++) if (L[i] && L[i].id === id) return L[i];
    return null;
  }

  function stickerPageMax() {
    var P = Game.CONFIG && Game.CONFIG.STICKER_PAGE;
    return Math.max(1, Math.floor(posNum(P && P.max, 40)));
  }

  function ownKeys(o) {
    var out = [];
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out.push(k);
    return out;
  }

  /** 某项统计现在的数值（贴纸的发放条件；season 类不走这里，恒为 0）。 */
  function stickerStat(stat) {
    var c = state.counters, n = 0, i, k, ks, d;
    switch (stat) {
      case 'caught':   ks = ownKeys(state.caught); for (i = 0; i < ks.length; i++) n += state.caught[ks[i]] > 0 ? state.caught[ks[i]] : 0; return n;
      case 'kinds':    ks = ownKeys(state.caught); for (i = 0; i < ks.length; i++) if (state.caught[ks[i]] > 0 && fishDef(ks[i])) n++; return n;
      case 'bigKinds': ks = ownKeys(state.caught); for (i = 0; i < ks.length; i++) { d = fishDef(ks[i]); if (state.caught[ks[i]] > 0 && d && d.big) n++; } return n;
      case 'shiny':    ks = ownKeys(state.shiny); for (i = 0; i < ks.length; i++) n += state.shiny[ks[i]] > 0 ? state.shiny[ks[i]] : 0; return n;
      case 'colors':
        ks = ownKeys(state.variants);
        for (i = 0; i < ks.length; i++) { k = (state.variants[ks[i]] | 0) >>> 1; while (k) { n += k & 1; k >>>= 1; } }   // 第 0 位是原色，不算
        return n;
      case 'requests': return state.requestsDone || 0;
      case 'multiMax': return c.multiMax || 0;
      case 'schools':  return c.schools || 0;
      case 'rescues':  return c.rescues || 0;
      case 'items':    return c.items || 0;
      case 'level':    return state.level.n;
      case 'tankFish': return state.tank.fish.length;
      case 'grown':    for (i = 0; i < state.tank.fish.length; i++) if (state.tank.fish[i]) n = Math.max(n, tankLevelOf(state.tank.fish[i].love || 0)); return n;
      case 'decos':    return ownKeys(state.tank.owned).length;
      case 'days':     return c.days || 0;
      case 'visitors': return c.visitors || 0;
      default:         return 0;
    }
  }
  Game.stickerStat = stickerStat;

  /** 记上新得到的贴纸；silent（旧存档补发）时不庆祝、不出声，只记 new。 */
  function grantStickers(ids, silent) {
    var got = [], i;
    for (i = 0; i < ids.length; i++) {
      if (state.stickers[ids[i]] || !stickerDef(ids[i])) continue;
      state.stickers[ids[i]] = dayKey || todayKey();
      state.stickersNew[ids[i]] = true;
      got.push(ids[i]);
    }
    if (!got.length) return 0;
    if (!silent) {
      call('Audio', 'play', 'sticker');
      if (t - lastStickerSay >= 20) { lastStickerSay = t; call('Audio', 'say', 'ui.sticker', { priority: 0, delay: 0.5 }); }
      if (state.scene === 'play') {
        // 排队规则同 newFriend：不打断正在播的任何庆祝；一次得到多张时最多排 3 个，其余只记 new
        for (i = 0; i < got.length && i < 3; i++) {
          var cel = { kind: 'sticker', id: got[i], time: 0, duration: 2.2 };
          if (!state.celebration && !celQueue.length) state.celebration = cel;
          else if (queuedCount('sticker') < 3) celQueue.push(cel);
        }
      }
    }
    save();
    return got.length;
  }

  /** 按现在的统计发贴纸；返回新得到几张。 */
  function checkStickers(silent) {
    var L = stickerDefs(), ids = [], memo = {};
    for (var i = 0; i < L.length; i++) {
      var d = L[i];
      if (!d || d.id === undefined || state.stickers[d.id] || d.stat === 'season' || typeof d.n !== 'number') continue;
      if (memo[d.stat] === undefined) memo[d.stat] = stickerStat(d.stat);
      if (memo[d.stat] >= d.n) ids.push(d.id);
    }
    return ids.length ? grantStickers(ids, silent) : 0;
  }

  /** 抓到这个季节的客人：得到季节贴纸。 */
  function seasonSticker() {
    var se = currentSeason(), L = stickerDefs(), ids = [];
    if (!se || se.sticker === undefined) return;
    for (var i = 0; i < L.length; i++) if (L[i] && L[i].stat === 'season' && L[i].n === se.sticker) ids.push(L[i].id);
    grantStickers(ids, false);
  }

  function loadStickers(data) {
    var k, i, e, c = state.counters, src;
    src = data.stickers;
    if (src && typeof src === 'object' && !Array.isArray(src)) {
      for (k in src) if (Object.prototype.hasOwnProperty.call(src, k) && stickerDef(k) && src[k]) state.stickers[k] = typeof src[k] === 'string' && DATE_RE.test(src[k]) ? src[k] : todayKey();
    }
    src = data.stickersNew;
    if (src && typeof src === 'object' && !Array.isArray(src)) {
      for (k in src) if (Object.prototype.hasOwnProperty.call(src, k) && src[k] === true && state.stickers[k]) state.stickersNew[k] = true;
    }
    src = data.stickerPage;
    for (i = 0; Array.isArray(src) && i < src.length && state.stickerPage.length < stickerPageMax(); i++) {
      e = src[i];
      if (!e || typeof e !== 'object' || !state.stickers[e.id] || pageIndex(e.id) >= 0) continue;
      state.stickerPage.push({ id: e.id, x: clamp01(e.x, 0.5), y: clamp01(e.y, 0.5), rot: typeof e.rot === 'number' && isFinite(e.rot) ? Math.max(-0.6, Math.min(0.6, e.rot)) : 0 });
    }
    src = data.counters;
    if (src && typeof src === 'object') {
      var keys = ['multiMax', 'schools', 'rescues', 'items', 'days', 'visitors'];
      for (i = 0; i < keys.length; i++) if (typeof src[keys[i]] === 'number' && isFinite(src[keys[i]]) && src[keys[i]] > 0) c[keys[i]] = Math.min(1e9, Math.floor(src[keys[i]]));
      if (typeof src.lastDay === 'string' && DATE_RE.test(src.lastDay)) c.lastDay = src.lastDay;
      c.bookSeen = src.bookSeen === true;
    }
    src = data.visitor;
    if (src && typeof src === 'object' && typeof src.date === 'string' && DATE_RE.test(src.date)) {
      var vd = fishDef(src.id);
      if (vd && !vd.big) {
        var vn = Array.isArray(vd.variants) ? vd.variants.length : 0;
        state.visitor = { date: src.date, id: src.id, variant: typeof src.variant === 'number' && src.variant >= 1 && src.variant <= vn ? Math.floor(src.variant) : 0, caught: src.caught === true };
      }
    }
  }

  function clamp01(v, d) { return typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : d; }

  function pageIndex(id) {
    var p = state.stickerPage;
    for (var i = 0; i < p.length; i++) if (p[i] && p[i].id === id) return i;
    return -1;
  }

  /** 第一次抓到某种生物：记到今天的新朋友里。 */
  function noteFriend(id) {
    refreshDay();
    var list = state.dayFriends[dayKey];
    if (!Array.isArray(list)) list = state.dayFriends[dayKey] = [];
    if (list.indexOf(id) < 0) list.push(id);
  }

  /* ───────────── 小鱼缸的数据（v15） ───────────── */

  function tankCfg() {
    var T = Game.CONFIG && Game.CONFIG.TANK;
    return T && typeof T === 'object' ? T : {};
  }
  function tankSlots() { return Math.max(1, Math.floor(posNum(tankCfg().slots, 6))); }
  function tankMaxDecos() { return Math.max(1, Math.floor(posNum(tankCfg().maxDecos, 8))); }

  function decoDef(id) {
    try { if (typeof Game.decoById === 'function') return Game.decoById(id) || null; } catch (e) { warnOnce('decoById', e); }
    var d = tankCfg().decos;
    for (var i = 0; Array.isArray(d) && i < d.length; i++) if (d[i] && d[i].id === id) return d[i];
    return null;
  }

  /** 能放进鱼缸的：已收集、非 big。 */
  function tankable(id) {
    var d = fishDef(id);
    return !!d && !d.big && state.caught[id] > 0;
  }

  function tankIndex(id) {
    var f = state.tank.fish;
    for (var i = 0; i < f.length; i++) if (f[i] && f[i].id === id) return i;
    return -1;
  }

  function decoIndex(id) {
    var d = state.tank.decos;
    for (var i = 0; i < d.length; i++) if (d[i] && d[i].id === id) return i;
    return -1;
  }

  function tankLevelOf(love) {
    var g = tankCfg().grow, lv = 0;
    for (var i = 0; Array.isArray(g) && i < g.length; i++) if (love >= g[i]) lv = i + 1;
    return lv;
  }

  /** 从见过的颜色里随机取一套（没有记录时为原色）。 */
  function randomSeenVariant(id) {
    var mask = state.variants[id] || 1, list = [];
    for (var v = 0; v <= 30; v++) if (mask & (1 << v)) list.push(v);
    return list.length ? list[(Math.random() * list.length) | 0] : 0;
  }

  /** 新装饰自动找个空一点的位置。 */
  function freeDecoX() {
    var d = state.tank.decos, best = 0.5, bestGap = -1;
    var cand = [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6, 0.22, 0.78, 0.08, 0.92];
    for (var i = 0; i < cand.length; i++) {
      var gap = 1;
      for (var j = 0; j < d.length; j++) if (d[j]) gap = Math.min(gap, Math.abs(d[j].x - cand[i]));
      if (gap > bestGap + 1e-9) { bestGap = gap; best = cand[i]; }
    }
    return best;
  }

  function clampDecoX(x) { return Math.max(0.05, Math.min(0.95, x)); }

  function syncTank() {
    if (!tankWorld) tankWorld = Game.tankWorld = call('Entities', 'tankCreate') || null;
    if (tankWorld) call('Entities', 'tankSync', tankWorld, Game.view);
  }

  /** 鱼缸有改动：最多每 2 秒存一次（切后台 / 离开鱼缸时立即存）。 */
  function tankTouched() {
    if (!tankDirty) { tankDirty = true; tankSaveT = 2; }
  }

  function tankActive() { return state.scene === 'tank' && !state.settingsOpen && !state.restReminder; }

  /** love 加 1，长大一级时播音效 / 语音（闪光由 Entities 自己发现并播放）。 */
  function addLove(ent) {
    var before = tankLevelOf(ent.love || 0);
    ent.love = Math.min(9999, (ent.love || 0) + 1);
    tankMem[ent.id] = ent.love;
    checkStickers();                           // v17：grown
    if (tankLevelOf(ent.love) > before) {
      call('Audio', 'play', 'grow');
      if (t - lastGrowSay >= 20) { lastGrowSay = t; call('Audio', 'say', 'ui.grow', { priority: 0, delay: 0.3 }); }
    }
    tankTouched();
  }

  function loadTank(data) {
    var tk = data.tank, i, k, e;
    if (tk && typeof tk === 'object') {
      var ow = tk.owned;
      if (ow && typeof ow === 'object') for (k in ow) if (Object.prototype.hasOwnProperty.call(ow, k) && ow[k] === true && decoDef(k)) state.tank.owned[k] = true;
      var mem = tk.mem;
      if (mem && typeof mem === 'object') for (k in mem) if (Object.prototype.hasOwnProperty.call(mem, k) && fishDef(k) && typeof mem[k] === 'number' && mem[k] >= 1 && isFinite(mem[k])) tankMem[k] = Math.min(9999, Math.floor(mem[k]));
      for (i = 0; Array.isArray(tk.fish) && i < tk.fish.length && state.tank.fish.length < tankSlots(); i++) {
        e = tk.fish[i];
        if (!e || typeof e !== 'object' || !tankable(e.id) || tankIndex(e.id) >= 0) continue;
        var v = typeof e.variant === 'number' && e.variant >= 1 && e.variant <= 30 ? Math.floor(e.variant) : 0;
        if (v > 0 && !((state.variants[e.id] || 0) & (1 << v))) v = 0;     // 只能是见过的颜色
        var love = typeof e.love === 'number' && isFinite(e.love) && e.love > 0 ? Math.min(9999, Math.floor(e.love)) : 0;
        state.tank.fish.push({ id: e.id, variant: v, love: love });
      }
      for (i = 0; Array.isArray(tk.decos) && i < tk.decos.length && state.tank.decos.length < tankMaxDecos(); i++) {
        e = tk.decos[i];
        if (!e || typeof e !== 'object' || !state.tank.owned[e.id] || decoIndex(e.id) >= 0) continue;
        state.tank.decos.push({ id: e.id, x: clampDecoX(typeof e.x === 'number' && isFinite(e.x) ? e.x : 0.5) });
      }
      if (tk.seen === true) tankSeen = true;
    }
    var pl = data.playLog;
    if (pl && typeof pl === 'object' && !Array.isArray(pl)) {
      for (k in pl) if (Object.prototype.hasOwnProperty.call(pl, k) && DATE_RE.test(k) && typeof pl[k] === 'number' && isFinite(pl[k]) && pl[k] > 0) state.playLog[k] = Math.min(86400, pl[k]);
    }
    var df = data.dayFriends;
    if (df && typeof df === 'object' && !Array.isArray(df)) {
      for (k in df) {
        if (!Object.prototype.hasOwnProperty.call(df, k) || !DATE_RE.test(k) || !Array.isArray(df[k])) continue;
        var list = [];
        for (i = 0; i < df[k].length; i++) if (fishDef(df[k][i]) && list.indexOf(df[k][i]) < 0) list.push(df[k][i]);
        if (list.length) state.dayFriends[k] = list;
      }
    }
    pruneDays(state.playLog, 14);
    pruneDays(state.dayFriends, 7);
  }

  function tankSaveData() {
    var f = [], d = [], i, e;
    for (i = 0; i < state.tank.fish.length; i++) { e = state.tank.fish[i]; if (e) f.push({ id: e.id, variant: e.variant || 0, love: e.love || 0 }); }
    for (i = 0; i < state.tank.decos.length; i++) { e = state.tank.decos[i]; if (e) d.push({ id: e.id, x: Math.round(e.x * 1000) / 1000 }); }
    return { fish: f, decos: d, owned: state.tank.owned, mem: tankMem, seen: tankSeen };
  }

  function playLogData() {
    var o = {};
    for (var k in state.playLog) if (Object.prototype.hasOwnProperty.call(state.playLog, k)) o[k] = Math.round(state.playLog[k]);
    return o;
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
      // v15：小鱼缸、游玩记录、每天的新朋友；旧存档没有时为空
      loadTank(data);
      // v16：完成过几个小请求
      if (typeof data.requestsDone === 'number' && isFinite(data.requestsDone) && data.requestsDone > 0) state.requestsDone = Math.min(1e9, Math.floor(data.requestsDone));
      // v17：贴纸、贴纸本、统计、今天的客人；旧存档没有时为默认值（init 里再按现有数据静默补发贴纸）
      loadStickers(data);
    } catch (e) { /* 存档损坏或不可用：忽略 */ }
  }

  function save() {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify({
        stars: state.stars, caught: state.caught, items: state.items, itemDropped: everDropped,
        level: { n: state.level.n, stars: state.level.stars },
        gear: { shell: gearAfterPending('shell'), bubble: gearAfterPending('bubble') },
        variants: state.variants, shiny: state.shiny,
        tank: tankSaveData(), playLog: playLogData(), dayFriends: state.dayFriends,
        requestsDone: state.requestsDone,
        stickers: state.stickers, stickersNew: state.stickersNew, stickerPage: state.stickerPage,
        counters: state.counters, visitor: state.visitor
      }));
      tankDirty = false;
      logSaveT = 0;
    } catch (e) { /* 隐私模式 / 配额：忽略 */ }
  }

  /* ───────────── 朋友的小请求（v16） ───────────── */

  function reqCfg() {
    var R = Game.CONFIG && Game.CONFIG.REQUESTS;
    return R && typeof R === 'object' ? R : null;
  }

  function randSpan(a, d0, d1) {
    var lo = Array.isArray(a) && a[0] >= 0 ? a[0] : d0, hi = Array.isArray(a) && a[1] >= 0 ? a[1] : d1;
    if (hi < lo) hi = lo;
    return lo + Math.random() * (hi - lo);
  }

  function colorGroupOf(hex) {
    if (typeof hex !== 'string') return null;
    if (Object.prototype.hasOwnProperty.call(groupCache, hex)) return groupCache[hex];
    var g = null;
    try { if (typeof Game.colorGroup === 'function') g = Game.colorGroup(hex) || null; } catch (e) { warnOnce('colorGroup', e); }
    groupCache[hex] = g;
    return g;
  }

  /** 这只生物（某套配色）的颜色组。 */
  function skinGroup(type, variant) {
    var col = type.color;
    if (variant > 0) {
      var vs = type.variants;
      if (Array.isArray(vs) && vs[variant - 1] && typeof vs[variant - 1].color === 'string') col = vs[variant - 1].color;
    }
    return colorGroupOf(col);
  }

  function reqSmallSize() { var R = reqCfg(); return posNum(R && R.smallSize, 40); }

  /** 现在抓得到的普通生物：当前关已解锁、非 big、非传说。 */
  function reqPool() {
    var list = (Game.CONFIG && Game.CONFIG.FISH_TYPES) || [], out = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d && d.id !== undefined && !d.big && !d.legend && unlockedNow(d)) out.push(d);
    }
    return out;
  }

  function reqHasBig() {
    var list = (Game.CONFIG && Game.CONFIG.FISH_TYPES) || [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d && d.big && !d.legend && unlockedNow(d) && !(d.weight <= 0)) return true;
    }
    return false;
  }

  /** 已解锁的普通生物（含变体配色）里有哪些颜色。 */
  function reqColors(pool) {
    var seen = {}, out = [], i, j, g;
    for (i = 0; i < pool.length; i++) {
      var vs = Array.isArray(pool[i].variants) ? pool[i].variants.length : 0;
      for (j = 0; j <= vs; j++) {
        g = skinGroup(pool[i], j);
        if (g && REQ_COLORS.indexOf(g) >= 0 && !seen[g]) { seen[g] = true; out.push(g); }
      }
    }
    return out;
  }

  function reqHasSmall(pool) {
    var lim = reqSmallSize();
    for (var i = 0; i < pool.length; i++) if (pool[i].size <= lim) return true;
    return false;
  }

  function reqNeed(kind, value, forced) {
    if (kind === 'size' && value === 'big') return 1;
    if (typeof forced === 'number' && isFinite(forced)) return Math.max(1, Math.min(5, Math.floor(forced)));
    var R = reqCfg(), tb = R && R.needByLevel, span = null;
    if (Array.isArray(tb) && tb.length) span = tb[Math.min(tb.length - 1, Math.max(0, state.level.n - 1))];
    var lo = Array.isArray(span) && span[0] >= 1 ? Math.floor(span[0]) : 2, hi = Array.isArray(span) && span[1] >= lo ? Math.floor(span[1]) : lo;
    return Math.max(1, Math.min(5, lo + Math.floor(Math.random() * (hi - lo + 1))));
  }

  /** 来点单的朋友：已收集的普通生物里随机一位（尽量不是要抓的那一种）；一个都没有时用 'orange'。 */
  function reqHost(avoid) {
    var ids = [], k, d;
    for (k in state.caught) {
      if (!Object.prototype.hasOwnProperty.call(state.caught, k) || !(state.caught[k] > 0)) continue;
      d = fishDef(k);
      if (d && !d.big) ids.push(k);
    }
    if (ids.length > 1 && avoid !== undefined) ids = ids.filter(function (id) { return id !== avoid; });
    return ids.length ? ids[(Math.random() * ids.length) | 0] : 'orange';
  }

  /** 让一个请求上场（已校验过抓得到）。 */
  function showRequest(kind, value, need) {
    var rq = { kind: kind, host: reqHost(kind === 'type' ? value : undefined), need: reqNeed(kind, value, need), got: 0, time: 0, done: 0 };
    rq[kind] = value;
    state.request = rq;
    call('Audio', 'play', 'request');
    call('Audio', 'say', kind === 'type' ? 'req.type' : (kind === 'color' ? 'req.color.' + value : (value === 'big' ? 'req.big' : 'req.small')), { priority: 1 });
  }

  /** 某个请求现在抓不抓得到。 */
  function reqValid(kind, value) {
    var pool = reqPool(), i;
    if (kind === 'type') { for (i = 0; i < pool.length; i++) if (pool[i].id === value) return true; return false; }
    if (kind === 'color') return reqColors(pool).indexOf(value) >= 0;
    if (kind === 'size') return value === 'big' ? reqHasBig() : (value === 'small' ? reqHasSmall(pool) : false);
    return false;
  }

  /** 按权重抽一个现在抓得到的请求；什么都出不了返回 false。 */
  function rollRequest() {
    var R = reqCfg();
    if (!R) return false;
    var pool = reqPool(), colors = reqColors(pool), sizes = [];
    if (reqHasBig()) sizes.push('big');
    if (reqHasSmall(pool)) sizes.push('small');
    var W = R.weights && typeof R.weights === 'object' ? R.weights : {};
    var opts = [];
    if (pool.length) opts.push(['type', posNum(W.type, 0)]);
    if (colors.length) opts.push(['color', posNum(W.color, 0)]);
    if (sizes.length) opts.push(['size', posNum(W.size, 0)]);
    var total = 0, i;
    for (i = 0; i < opts.length; i++) total += opts[i][1];
    if (!(total > 0)) return false;
    var roll = Math.random() * total, kind = opts[opts.length - 1][0];
    for (i = 0; i < opts.length; i++) { roll -= opts[i][1]; if (roll <= 0) { kind = opts[i][0]; break; } }
    var value = kind === 'type' ? pool[(Math.random() * pool.length) | 0].id
      : (kind === 'color' ? colors[(Math.random() * colors.length) | 0] : sizes[(Math.random() * sizes.length) | 0]);
    showRequest(kind, value);
    return true;
  }

  /** 清掉请求（过关 / 晚安 / 重置）；keepDone：已经完成、正在庆祝的让它播完。 */
  function clearRequest(wait, keepDone) {
    if (state.request && !(keepDone && state.request.done > 0)) { state.request = null; countQueue.length = 0; }
    reqWait = wait;
  }

  function reqEvery() { var R = reqCfg(); return randSpan(R && R.every, 35, 60); }

  /** 请求卡片中心（奖励星星从这里飞出）：UI.requestCenter()；没有卡片 / 接口时按"星星计数下方"估一个位置。 */
  function reqAnchor() {
    var v = Game.view, s = v.s || 1, p = null;
    try {
      if (has('UI', 'requestCenter')) p = Game.UI.requestCenter(v);
      if (p && isFinite(p.x) && isFinite(p.y)) return { x: p.x, y: p.y };   // 复用对象：拷一份
      p = has('UI', 'starTarget') ? Game.UI.starTarget(v) : null;
      if (p && isFinite(p.x) && isFinite(p.y)) return { x: p.x + 40 * s, y: p.y + 110 * s };
    } catch (e) { warnOnce('UI.requestAnchor', e); }
    return { x: ((v.safe && v.safe.left) || 0) + 100 * s, y: ((v.safe && v.safe.top) || 0) + 170 * s };
  }

  /** onCatch 里：这一只符不符合请求；符合就数数，数够了就完成。返回是否符合。 */
  function requestCatch(type, variant) {
    var rq = state.request;
    if (!rq || rq.done > 0 || !(rq.got < rq.need)) return false;
    var hit = false;
    if (rq.kind === 'type') hit = type.id === rq.type;
    else if (rq.kind === 'color') hit = skinGroup(type, variant) === rq.color;
    else if (rq.kind === 'size') hit = rq.size === 'big' ? !!type.big : (!type.big && type.size <= reqSmallSize());
    if (!hit) return false;
    rq.got += 1;
    queueCount(rq.got);
    if (rq.got >= rq.need) reqFinish = rq;       // 奖励放到 onCatch 的最后发（这一只自己的过关 / 庆祝先排好）
    return true;
  }

  /** 数数的声音：一个泡泡包住好几只时逐个说，每个数字都说完整（相邻至少隔 COUNT_GAP 秒）。 */
  function emitCount(n) {
    if (n > 0) {
      call('Audio', 'say', 'num.' + n, { priority: 1 });
      call('Audio', 'play', 'count', { n: n });
    } else {
      call('Audio', 'play', 'requestDone');
      call('Audio', 'say', 'req.done', { priority: 1, delay: 0.3 });
    }
    countCool = COUNT_GAP;
  }

  function queueCount(n) {
    if (!countQueue.length && countCool <= 0) emitCount(n);
    else if (countQueue.length < 12) countQueue.push(n);
  }

  function tickCounts(dt) {
    if (countCool > 0) countCool -= dt;
    if (countQueue.length && countCool <= 0) emitCount(countQueue.shift());
  }

  function finishRequest(rq) {
    if (state.request !== rq || rq.done > 0) return;
    rq.done = 0.0001;
    reqWait = reqEvery();
    state.requestsDone += 1;
    checkStickers();                           // v17：requests
    queueCount(0);                           // 小号角和 'req.done' 排在最后一个数字之后
    var R = reqCfg(), a = reqAnchor();
    addBonusStars(Math.floor(posNum(R && R.stars, 2)) * rq.need, a.x, a.y);   // 走 flyStars；里面会存档
    save();
  }

  /** 每帧（只在真正在玩时）：请求的计时、过期、完成后的收尾、下一个的出现。 */
  function tickRequest(dt) {
    var R = reqCfg();
    if (!R) return;
    var rq = state.request;
    if (rq) {
      if (rq.done > 0) {
        rq.done += dt;
        if (rq.done >= 2.4) state.request = null;
        return;
      }
      rq.time += dt;
      if (rq.time >= posNum(R.expire, 75)) { state.request = null; reqWait = reqEvery(); }   // 悄悄淡出，没有负面提示
      return;
    }
    if (reqWait === null) reqWait = posNum(R.first, 25);
    reqWait -= dt;
    if (reqWait > 0) return;
    // 事件进行中、过关庆祝正在播时不出新的：等它结束
    var cel = state.celebration;
    if (state.event || (cel && (cel.kind === 'levelUp' || cel.kind === 'bigCatch'))) { reqWait = 0; return; }
    if (!rollRequest()) reqWait = 10;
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
    if (state.request && !(state.request.done > 0) && reqFinish !== state.request) clearRequest(reqEvery(), true);   // v16：过关清空请求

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

    /* ── v17：贴纸本、今天的客人 ── */

    openStickers: function () {
      if (state.scene === 'stickers' || state.scene === 'goodnight') return;
      stickersFrom = state.scene;
      state.scene = 'stickers';
      // 本子里新贴纸自己会发光，排着的庆祝卡片不再盖在页面上
      state.celebration = null;
      celQueue.length = 0;
      pushIntensity(0);
      resetPointers();
      call('Audio', 'play', 'page');
      if (!state.counters.bookSeen) {
        state.counters.bookSeen = true;
        call('Audio', 'say', 'ui.stickerBook', { priority: 1, delay: 0.3 });
        save();
      }
    },

    /** 回到进来前的场景；看过了，new 标记清空。 */
    closeStickers: function () {
      if (state.scene !== 'stickers') return;
      state.scene = (stickersFrom === 'play' || stickersFrom === 'album' || stickersFrom === 'tank') ? stickersFrom : 'title';
      for (var k in state.stickersNew) if (Object.prototype.hasOwnProperty.call(state.stickersNew, k)) delete state.stickersNew[k];
      resetPointers();
      call('Audio', 'stopVoice');
      call('Audio', 'play', 'page');
      save();
    },

    /** 把一张已得到的贴纸贴到本子上（x / y 为 0~1 的页面比例）：没贴过 → 新增（随机歪一点），贴过 → 移动；满了返回 false。 */
    stickerPlace: function (id, x, y) {
      if (!state.stickers[id] || !stickerDef(id)) return false;
      if (!(typeof x === 'number' && isFinite(x) && typeof y === 'number' && isFinite(y))) return false;
      var i = pageIndex(id);
      if (i >= 0) { state.stickerPage[i].x = clamp01(x, 0.5); state.stickerPage[i].y = clamp01(y, 0.5); }
      else {
        if (state.stickerPage.length >= stickerPageMax()) return false;
        state.stickerPage.push({ id: id, x: clamp01(x, 0.5), y: clamp01(y, 0.5), rot: Math.round((Math.random() * 0.5 - 0.25) * 1000) / 1000 });
      }
      save();
      return true;
    },

    stickerRemove: function (id) {
      var i = pageIndex(id);
      if (i < 0) return false;
      state.stickerPage.splice(i, 1);
      save();
      return true;
    },

    /** 点了一张贴纸：软软的一声；画着生物的再说它的自我介绍（同一张 10 秒内不重复）。 */
    stickerTap: function (id) {
      var d = stickerDef(id);
      if (!d || !state.stickers[id]) return false;
      call('Audio', 'play', 'stickerTap', { id: id });
      var fish = d.art && d.art.fish;
      if (fish !== undefined && fish !== null && !(t - stickerTapAt[id] < 10)) {
        stickerTapAt[id] = t;
        call('Audio', 'say', 'intro.' + fish, { priority: 0, delay: 0.2 });
      }
      return true;
    },

    /** Entities 通知：客人没被抓到、游走了 → 隔 retry 秒再来。 */
    onVisitorLeave: function () {
      visWait = posNum(visitorCfg().retry, 40);
    },

    /* ── v15：家长区 ── */

    /** 进入家长面板（盖在设置面板上；UI 负责"按住 3 秒"的门）。 */
    openParent: function () {
      if (!state.settingsOpen) Game.actions.openSettings();
      if (state.parentOpen) return;
      state.parentOpen = true;
      refreshDay();
      resetPointers();
      call('Audio', 'play', 'page');
    },

    closeParent: function () {
      if (!state.parentOpen) return;
      state.parentOpen = false;
      resetPointers();
      call('Audio', 'play', 'page');
    },

    /** key ∈ restMinutes | restMode | music | sfx | voice | quiet；非法值忽略（返回 false）；立即生效并存档。 */
    setPref: function (key, value) {
      var before = state.prefs.restMinutes;
      if (!assignPref(key, value)) return false;
      saveSettings();
      if (key === 'music' || key === 'sfx' || key === 'voice') pushVolumes();
      if (key === 'restMinutes' && value !== before) playTime = 0;   // 改了休息时间：从现在重新计时
      call('Audio', 'play', 'tap');
      return true;
    },

    /** 晚安画面里家长按住月亮 3 秒（UI 负责计时）：回到标题页，重新计时，停摇篮曲、恢复音乐。 */
    wakeUp: function () {
      if (state.scene !== 'goodnight') return;
      state.scene = 'title';
      playTime = 0;
      call('Audio', 'stopVoice');
      call('Audio', 'stopLullaby');
      if (musicWanted) call('Audio', 'startMusic');
      visWait = null;                              // v17：今天的客人重新按 first 计时
      var fresh = call('Entities', 'create');      // 睡着的生物不带回来：海里重新开始
      if (fresh) { world = fresh; Game.world = world; }
      resetPointers();
      call('Audio', 'play', 'page');
    },

    /* ── v15：小鱼缸 ── */

    openTank: function () {
      if (state.scene === 'tank' || state.scene === 'goodnight') return;
      tankFrom = state.scene;
      state.scene = 'tank';
      pushIntensity(0);
      resetPointers();
      syncTank();
      musicWanted = true;
      call('Audio', 'startMusic');
      requestWakeLock();
      call('Audio', 'play', 'page');
      if (!tankSeen) {
        tankSeen = true;
        call('Audio', 'say', 'ui.tank', { priority: 1, delay: 0.3 });
        save();
      }
    },

    closeTank: function () {
      if (state.scene !== 'tank') return;
      state.scene = (tankFrom === 'play' || tankFrom === 'album') ? tankFrom : 'title';
      resetPointers();
      call('Audio', 'stopVoice');
      call('Audio', 'play', 'page');
      if (tankDirty) save();
    },

    /** 加入 / 移出鱼缸。已在缸里 → 移出；不在且没满 → 加入（颜色随机取一套见过的）。返回是否有变化。 */
    tankToggle: function (id) {
      var i = tankIndex(id);
      if (i >= 0) {
        state.tank.fish.splice(i, 1);
        call('Audio', 'play', 'tap');
      } else {
        if (!tankable(id) || state.tank.fish.length >= tankSlots()) return false;
        state.tank.fish.push({ id: id, variant: randomSeenVariant(id), love: tankMem[id] > 0 ? tankMem[id] : 0 });
        call('Audio', 'play', 'place');
      }
      syncTank();
      checkStickers();                         // v17：tankFish
      save();
      return true;
    },

    /** 在 (x, y) 撒一小撮鱼食：同一时刻最多 3 撮（Entities 管）、间隔 ≥ 0.8 秒。 */
    tankFeed: function (x, y) {
      if (!tankActive() || !tankWorld || t - lastFeedAt < 0.8) return false;
      if (call('Entities', 'tankDrop', tankWorld, x, y, Game.view) !== true) return false;
      lastFeedAt = t;
      call('Audio', 'play', 'feed');
      return true;
    },

    /** 摸了第 index 只：小动作 + 爱心 + love（同一只每 2 秒最多加一次）；每 30 秒最多说一次自我介绍。 */
    tankPet: function (index) {
      var ent = state.tank.fish[index];
      if (!ent || !tankActive()) return false;
      if (tankWorld) call('Entities', 'tankTrick', tankWorld, index, Game.view);
      call('Audio', 'play', 'pet');
      if (!(t - petAt[ent.id] < 2)) { petAt[ent.id] = t; addLove(ent); }
      if (!(t - introAt[ent.id] < 30)) { introAt[ent.id] = t; call('Audio', 'say', 'intro.' + ent.id, { priority: 0, delay: 0.2 }); }
      return true;
    },

    /** Entities 通知：第 index 只吃到了一撮鱼食。 */
    onTankEat: function (index) {
      var ent = state.tank.fish[index];
      if (ent) addLove(ent);
    },

    /** 买装饰：星星够 → 扣星星（本关进度不变）、永久拥有、放得下就自动摆上。 */
    tankBuy: function (decoId) {
      var def = decoDef(decoId);
      if (!def || state.tank.owned[decoId]) return false;
      var price = Math.max(0, Math.floor(Number(def.price) || 0));
      if (state.stars < price) return false;
      state.stars -= price;
      syncShown();
      state.tank.owned[decoId] = true;
      checkStickers();                         // v17：decos
      if (state.tank.decos.length < tankMaxDecos()) state.tank.decos.push({ id: decoId, x: freeDecoX() });
      call('Audio', 'play', 'buy');
      call('Audio', 'say', 'ui.deco', { priority: 0, delay: 0.3 });
      save();
      return true;
    },

    /** 摆放或移动一个已拥有的装饰（x 为 0~1；省略时自动找位置）。 */
    tankPlace: function (decoId, x) {
      if (!state.tank.owned[decoId] || !decoDef(decoId)) return false;
      var i = decoIndex(decoId), ok = typeof x === 'number' && isFinite(x);
      if (i >= 0) {
        if (ok) state.tank.decos[i].x = clampDecoX(x);
      } else {
        if (state.tank.decos.length >= tankMaxDecos()) return false;
        state.tank.decos.push({ id: decoId, x: ok ? clampDecoX(x) : freeDecoX() });
      }
      call('Audio', 'play', 'place');
      save();
      return true;
    },

    tankRemove: function (decoId) {
      var i = decoIndex(decoId);
      if (i < 0) return false;
      state.tank.decos.splice(i, 1);
      call('Audio', 'play', 'tap');
      save();
      return true;
    },

    /** 点了缸里的装饰：它自己的小动画 + 音效。 */
    tankTapDeco: function (decoId) {
      if (decoIndex(decoId) < 0 || !tankActive()) return false;
      if (tankWorld) call('Entities', 'tankDecoAnim', tankWorld, decoId, Game.view);
      call('Audio', 'play', 'decoTap', { id: decoId });
      return true;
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
      state.parentOpen = false;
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
      state.counters.items += 1;               // v17：用过的道具次数
      checkStickers();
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
      if (isNew) noteFriend(type.id);          // v15：今天认识的新朋友
      // v16：朋友的小请求 —— 符合就数数（数数的语音代替这一只的普通播报）
      var isVisitor = !!(info && info.visitor) && !type.big;   // v17：今天的客人
      if (state.counters.multiMax < 1) state.counters.multiMax = 1;
      var counted = requestCatch(type, info && typeof info.variant === 'number' && info.variant >= 1 ? Math.floor(info.variant) : 0);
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
        if (isNew || (!chained && !counted && !isVisitor)) call('Audio', 'say', type.id, { priority: isNew ? 1 : 0, delay: counted ? 0.7 : 0.15 });

        if (isNew || isVisitor) {
          // v17：抓到今天的客人 —— 庆祝优先级同 newFriend；同一次捕获若是新朋友，用 visitor 代替
          var friend = isVisitor ? { kind: 'visitor', type: type, variant: variant, time: 0, duration: 2.6 }
            : { kind: 'newFriend', type: type, time: 0, duration: 2.2 };
          if (bigPlaying || lvPlaying) {
            if (isVisitor || queuedCount('newFriend') < 3) celQueue.push(friend);   // 不打断 bigCatch / levelUp，排在它后面
          } else if (chained && cur && cur.kind === 'newFriend' && cur.time < 1) {
            // 连击里上一位新朋友才刚亮相：别一闪而过，排到后面缩短播放；最多排 3 位，再多的不排（图鉴里照样记上了）
            if (!isVisitor) friend.duration = 1.4;
            if (isVisitor || queuedCount('newFriend') < 3) celQueue.push(friend);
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
      if (reqFinish) { var fin = reqFinish; reqFinish = null; finishRequest(fin); }   // v16：请求完成的奖励
      if (isVisitor) {
        // v17：客人的礼物 —— 额外的星星、谢谢的语音、季节贴纸
        if (state.visitor) state.visitor.caught = true;
        state.counters.visitors += 1;
        call('Audio', 'play', 'visitorCatch');
        call('Audio', 'say', 'ui.visitorThanks', { priority: 1, delay: 0.4 });
        addBonusStars(Math.floor(posNum(visitorCfg().stars, 0)), x, y);
        seasonSticker();
      }
      checkStickers();                         // v17：caught / kinds / shiny / colors / level / visitors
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
      var active = m > 0 && !state.effects.shield && !state.prefs.quiet, took = false;   // v15 安静海洋：只播动画不生效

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
        if (kind === 'school' && state.event && state.event.kind === 'school' && state.event.caught >= 1) {
          state.counters.schools += 1;         // v17：抓完（至少抓到 1 条）的鱼群次数
          checkStickers();
        }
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
      state.counters.rescues += 1;             // v17
      checkStickers();
      call('Audio', 'play', 'rescue');
      if (t - lastRescueSay >= 20) { lastRescueSay = t; call('Audio', 'say', 'ui.rescue', { priority: 0, delay: 0.6 }); }
      addBonusStars(Math.floor(posNum(Game.CONFIG && Game.CONFIG.RESCUE_STARS, 2)) * n, x, y);
    },

    /** v13：一个泡泡一次包住了 count 只（≥ 2）：每多一只额外奖励 MULTI_CATCH.bonus 颗星（不乘倍率）。 */
    onMulti: function (count, x, y) {
      if (typeof count === 'number' && isFinite(count) && count >= 1 && count > state.counters.multiMax) {
        state.counters.multiMax = Math.floor(count);   // v17：一个泡泡最多装过几只
        checkStickers();
      }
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
      // v15：鱼缸跟着图鉴一起清空（朋友、装饰、成长）；游玩记录和今天的新朋友是给家长看的，保留
      state.tank.fish.length = 0;
      state.tank.decos.length = 0;
      for (k in state.tank.owned) if (Object.prototype.hasOwnProperty.call(state.tank.owned, k)) delete state.tank.owned[k];
      for (k in tankMem) if (Object.prototype.hasOwnProperty.call(tankMem, k)) delete tankMem[k];
      tankSeen = false;
      syncTank();
      state.request = null; reqWait = null; reqFinish = null; countQueue.length = 0; countCool = 0;      // v16
      state.requestsDone = 0;
      // v17：贴纸、本子、统计、客人一起清空（同图鉴）
      for (k in state.stickers) if (Object.prototype.hasOwnProperty.call(state.stickers, k)) delete state.stickers[k];
      for (k in state.stickersNew) if (Object.prototype.hasOwnProperty.call(state.stickersNew, k)) delete state.stickersNew[k];
      state.stickerPage.length = 0;
      var cn = state.counters;
      cn.multiMax = 0; cn.schools = 0; cn.rescues = 0; cn.items = 0; cn.days = 0; cn.lastDay = ''; cn.visitors = 0; cn.bookSeen = false;
      state.visitor = null;                  // 关卡回到 1：客人按第 1 关的候选重新选
      ensureVisitor();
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
    if (levelUp) checkStickers();              // v17：level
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
  /** v17：调试用的日期（'YYYY-MM-DD' 或 null 恢复真实日期）：立即换季、换客人。返回现在的"今天"。 */
  debug.setDate = function (str) {
    Game.dateOverride = typeof str === 'string' && DATE_RE.test(str) ? str : null;
    refreshDay(true);
    return todayKey();
  };
  /** v17：马上让今天的客人出场，返回这只生物（场上已经有客人 / 出不了时返回 null）。 */
  debug.visitor = function () {
    ensureVisitor();
    var f = spawnVisitorNow();
    if (f) visWait = posNum(visitorCfg().retry, 40);
    return f;
  };
  /** v17：立即得到一张贴纸（已有 / 不存在返回 false）。 */
  debug.sticker = function (id) { return grantStickers([id], false) > 0; };
  /** v17：得到全部贴纸，返回新得到几张。 */
  debug.stickersAll = function () {
    var L = stickerDefs(), ids = [];
    for (var i = 0; i < L.length; i++) if (L[i] && L[i].id !== undefined) ids.push(L[i].id);
    return grantStickers(ids, false);
  };
  /** v16：立即出一个指定的请求（value 为 type id / 颜色 / 'big' | 'small'）；现在抓不到的返回 false。 */
  debug.request = function (kind, value, need) {
    if (!reqCfg() || !reqValid(kind, value)) return false;
    showRequest(kind, value, need);
    return true;
  };
  /** v16：设置距下一个请求出现的秒数（测试用）。 */
  debug.setRequestWait = function (sec) { reqWait = Math.max(0, Number(sec) || 0); return reqWait; };
  /** v15：把已收集的前几种小型生物放进鱼缸（放满为止），返回 state.tank.fish。 */
  debug.tankFill = function () {
    var list = (Game.CONFIG && Game.CONFIG.FISH_TYPES) || [];
    for (var i = 0; i < list.length && state.tank.fish.length < tankSlots(); i++) {
      var d = list[i];
      if (d && tankable(d.id) && tankIndex(d.id) < 0) Game.actions.tankToggle(d.id);
    }
    return state.tank.fish;
  };
  /** v15：直接设置"已经连续玩了多少秒"（快速触发休息到点）。 */
  debug.setPlayTime = function (sec) {
    playTime = Math.max(0, Number(sec) || 0);
    return playTime;
  };
  /** v15：加 n 颗星星（不计入本关进度、不触发过关）。 */
  debug.giveStars = function (n) {
    state.stars = Math.max(0, state.stars + Math.floor(Number(n) || 0));
    syncShown();
    save();
    return state.stars;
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

    tickCounts(dt);
    // v17：每 10 秒看一眼日期（换天就换客人、换季）；今天的客人只在真正在玩时计时
    dateTick += dt;
    if (dateTick >= 10) { dateTick = 0; refreshDay(); }
    if (state.scene === 'play' && !state.restReminder) tickVisitor(dt);
    // v16：朋友的小请求（只在真正在玩时计时）
    if (state.scene === 'play' && !state.restReminder) tickRequest(dt);
    else if (state.scene === 'title' && state.request) state.request = null;

    // v15：鱼缸的改动节流存档
    if (tankDirty) {
      tankSaveT -= dt;
      if (tankSaveT <= 0) save();
    }

    // v15：游玩计时 —— 只在 play / tank 且没有暂停时走；记到今天的游玩记录里（每 10 秒最多存一次）
    if ((state.scene === 'play' || state.scene === 'tank') && !state.restReminder) {
      playTime += dt;
      dayTick += dt;
      if (dayTick >= 1 || !dayKey) { dayTick = 0; refreshDay(); }
      if (state.counters.lastDay !== dayKey) {
        // v17：在 play / tank 里换到新的一天 → 玩过的日子 +1
        state.counters.lastDay = dayKey;
        state.counters.days += 1;
        if (!checkStickers()) save();
      }
      state.playLog[dayKey] = (state.playLog[dayKey] || 0) + dt;
      logSaveT += dt;
      if (logSaveT >= 10) save();

      // 休息到点：restMinutes 为 0 不触发；'remind' 是原来的休息提醒，'goodnight' 切到晚安画面
      var limit = state.prefs.restMinutes * 60;
      if (limit > 0 && playTime >= limit) {
        if (state.prefs.restMode === 'goodnight') enterGoodnight();
        else {
          call('Audio', 'say', 'ui.rest', { priority: 1, delay: 0.3 });
          state.restReminder = true;
        }
      }
    }
  }

  /** v15 晚安：切到 'goodnight' 场景（海里的生物游到下方睡着由 Entities 做），摇篮曲替代背景音乐。 */
  function enterGoodnight() {
    if (state.scene === 'goodnight') return;
    var k;
    state.scene = 'goodnight';
    state.restReminder = false;
    state.celebration = null;
    celQueue.length = 0;
    soundQueue.length = 0;
    state.itemDrop = null;
    for (k in state.effects) if (Object.prototype.hasOwnProperty.call(state.effects, k)) delete state.effects[k];
    clearDebuffs();
    if (state.event && (state.event.kind === 'party' || state.event.kind === 'hunt')) call('Audio', 'setMood', 'calm');
    state.event = null;
    clearRequest(null, false);               // v16
    pushIntensity(0);
    resetPointers();
    call('Audio', 'stopVoice');
    call('Audio', 'startLullaby');
    call('Audio', 'say', 'ui.goodnight', { priority: 1, delay: 0.6 });
    save();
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

  /** v16 会回应的海底：背景里的海草 / 小气泡 / 珊瑚 / 沙地对点击的回应（Art 管画面，这里只播音效）。 */
  function pokeBackground(x, y) {
    if (!has('Art', 'poke')) return;
    var hit = call('Art', 'poke', x, y, t);
    if (hit === 'weed') call('Audio', 'play', 'swish');
    else if (hit === 'bubble') call('Audio', 'play', 'poke', { pitch: Math.max(0, Math.min(1, 1 - y / Math.max(1, Game.view.h))) });
    else if (hit === 'coral') call('Audio', 'play', 'boing');
    else if (hit === 'sand') {
      call('Audio', 'play', 'sand');
      if (call('Art', 'lastPeek') === true) call('Audio', 'play', 'peek');
    }
  }

  function tap(x, y) {
    var view = Game.view, wasTitle = state.scene === 'title';
    if (state.settingsOpen || state.parentOpen) {
      // 设置 / 家长面板打开：点击全部交给 UI（静音、语言、难度都在面板里），绝不发射泡泡
      if (has('UI', 'handleTap')) call('UI', 'handleTap', x, y, state, view);
      else Game.actions.closeSettings();
      return;
    }
    if (has('UI', 'handleTap')) {
      if (call('UI', 'handleTap', x, y, state, view) === true) {
        // 标题页的点击 UI 全部消费；还留在标题页（没点到开始 / 设置 / 鱼缸）时背景也回应一下
        if (wasTitle && state.scene === 'title' && !state.settingsOpen && !state.restReminder) pokeBackground(x, y);
        return;
      }
    } else {
      // UI 模块缺失时的兜底，保证游戏仍能进入和继续
      if (state.restReminder) { Game.actions.dismissRest(); return; }
      if (state.scene === 'title') { Game.actions.startPlay(); return; }
      if (state.scene === 'album') { Game.actions.closeAlbum(); return; }
    }
    // v15：鱼缸里 UI 没有消费的点击 —— 点装饰 = 它的小动画，点生物 = 摸它，点水里 = 撒鱼食
    if (state.scene === 'tank') {
      if (state.restReminder || !tankWorld) return;
      var E = Game.Entities, hitDeco = null, hitFish = -1;
      try {
        if (E && typeof E.tankFishAt === 'function') hitFish = E.tankFishAt(tankWorld, x, y, view);
        if (!(hitFish >= 0) && E && typeof E.tankDecoAt === 'function') hitDeco = E.tankDecoAt(tankWorld, x, y, view);
      } catch (e) { warnOnce('Entities.tankHit', e); }
      if (hitFish >= 0) Game.actions.tankPet(hitFish);
      else if (hitDeco !== null && hitDeco !== undefined) Game.actions.tankTapDeco(hitDeco);
      else Game.actions.tankFeed(x, y);
      return;
    }
    if (state.scene === 'title' && !state.restReminder) pokeBackground(x, y);   // UI 没消费的标题页点击
    if (state.scene !== 'play' || state.restReminder || !world) return;   // 晚安画面：孩子点哪里都没有反应
    pokeBackground(x, y);                    // v16：与发射互不影响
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

  /**
   * v15：UI 可以接管一根手指（按住 3 秒的家长按钮 / 月亮按钮、家长面板和鱼缸面板的滚动、拖动鱼缸里的装饰）：
   *   UI.handlePointer('down', x, y, state, view, id) 返回 true → 这根手指归 UI：main 不调 handleTap、不发射，
   *   之后它的 'move' / 'up' / 'cancel' 都转发给 handlePointer。返回 false（或 UI 没有这个接口）按原流程走：
   *   图鉴和鱼缸里抬起时位移小于阈值才算点击（handleTap），其余场景按下即点击。
   */
  function uiPointer(phase, x, y, id) {
    var m = Game.UI;
    if (!m || typeof m.handlePointer !== 'function') return undefined;
    try { return m.handlePointer(phase, x, y, state, Game.view, id); }
    catch (e) { warnOnce('UI.handlePointer', e); return undefined; }
  }

  function pointerDown(id, x, y, isMouse) {
    call('Audio', 'unlock');   // 必须在用户手势回调里同步调用
    if (pointers[id] && pointers[id].captured) uiPointer('cancel', x, y, id);   // 同一根手指没等到抬起又按下：先收尾
    var captured = uiPointer('down', x, y, id) === true;
    // 图鉴 / 鱼缸里要区分拖动与点击，点击放到抬起时判定
    var deferred = !captured && (state.scene === 'album' || state.scene === 'tank') && !state.settingsOpen;
    pointers[id] = { id: id, x0: x, y0: y, lastY: y, moved: 0, deferred: deferred, captured: captured, scene: state.scene, slop: tapSlop(isMouse) };
    if (!deferred && !captured) tap(x, y);
  }

  function pointerMove(id, x, y) {
    var p = pointers[id];
    if (p && p.captured) { uiPointer('move', x, y, id); return; }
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
    if (p.captured) { uiPointer(cancelled ? 'cancel' : 'up', x, y, id); return; }
    if (cancelled || !p.deferred) return;
    p.moved = Math.max(p.moved, Math.abs(x - p.x0), Math.abs(y - p.y0));
    if (p.moved < p.slop && state.scene === p.scene && !state.settingsOpen) tap(x, y);
  }

  /** 取消/失焦/切后台/切场景：丢掉所有按下中的指针（UI 接管着的通知它"取消"），后续点击不受影响。 */
  function resetPointers() {
    var old = pointers;
    pointers = {};
    for (var id in old) {
      if (Object.prototype.hasOwnProperty.call(old, id) && old[id] && old[id].captured) uiPointer('cancel', old[id].x0, old[id].y0, old[id].id);
    }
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

  var TANK_BG = { bare: true };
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
      // v15：鱼缸场景只更新鱼缸（海里的 world、事件导演整个停住）；休息提醒盖着时鱼缸也停
      var inTank = state.scene === 'tank';
      if (!state.settingsOpen) {
        tickState(dt);
        inTank = state.scene === 'tank';
        if (inTank) {
          if (!tankWorld) syncTank();
          if (tankWorld && !state.restReminder) call('Entities', 'tankUpdate', tankWorld, dt, t, view);
        } else if (world) call('Entities', 'update', world, dt, t, view);
      }

      // 每帧复位，防止某个模块出错后泄漏 transform / alpha
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      var drewBg = false;
      if (has('Art', 'drawBackground')) {
        try { Game.Art.drawBackground(ctx, w, h, t, inTank ? TANK_BG : undefined); drewBg = true; }   // 鱼缸：只要水和沙
        catch (e) { warnOnce('Art.drawBackground', e); }
      }
      if (!drewBg) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = 1;
        drawFallbackBackground(w, h);
      }

      if (inTank) {
        if (tankWorld) call('Entities', 'tankDraw', ctx, tankWorld, view, t);
        call('Art', 'drawTankFrame', ctx, view, t);          // 玻璃缸：必须在生物之后，它负责盖住缸外
      }
      else if (world) call('Entities', 'draw', ctx, world, view, t);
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
    if (state.scene === 'goodnight') call('Audio', 'stopLullaby');
    save();
  }

  /** 回到前台：恢复音乐、常亮和循环；startLoop 会把 lastTs 清空，第一帧 dt = 0 不跳变。 */
  function resumeGame() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!running && state.scene === 'goodnight') call('Audio', 'startLullaby');   // 晚安画面：回来还是摇篮曲
    else if (!running && musicWanted) call('Audio', 'startMusic');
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
    refreshDay(true);                          // v17：今天的客人、季节（Audio.setSeason）
    checkStickers(true);                       // v17：旧存档按现有数据静默补发贴纸（不庆祝、不出声，只记 new）
    pushVolumes();
    try {
      // 没有手动选过安静海洋时，系统的"减少动态效果"一变就跟着变
      var mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
      if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', applyQuiet);
      else if (mq && typeof mq.addListener === 'function') mq.addListener(applyQuiet);
    } catch (e) { /* ignore */ }
    var m = call('Audio', 'isMuted');
    state.muted = m === true;

    canvas = document.getElementById('stage');
    if (!canvas || typeof canvas.getContext !== 'function') return;
    ctx = canvas.getContext('2d');
    if (!ctx) return;

    resize();
    world = call('Entities', 'create') || null;
    Game.world = world;   // 仅供调试，其他模块不应依赖
    syncTank();           // v15：Game.tankWorld（鱼缸的运行时对象）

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
