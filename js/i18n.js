/*
 * 泡泡海洋 —— 中英文双语。契约见 js/config.js 顶部注释「中英文双语（v5）」。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});
  var KEY = 'bubbleSea.lang';
  var DEFAULT_LANG = 'en';

  var STR = {
    en: {
      title: 'Bubble Sea',
      subtitle: 'Little Fisher',
      album: 'My Friends',
      newFriend: 'New Friend!',
      newBadge: 'New Friend',
      great: 'Awesome!',
      bigCatch: 'Wow! A Big One!',
      rest: 'Time to rest your eyes',
      langButton: '中文',
      settings: 'Settings',
      difficulty: 'Difficulty',
      'diff.easy': 'Easy',
      'diff.normal': 'Normal',
      'diff.hard': 'Challenge',
      'diffHint.easy': 'Slow fish, big bubbles, more items',
      'diffHint.normal': 'Just right for most children',
      'diffHint.hard': 'Fast fish, small bubbles, more stars',
      sound: 'Sound',
      language: 'Language',
      on: 'On',
      off: 'Off',
      itemGet: 'New item!',
      newColor: 'New color!',
      tank: 'My Fish Tank', friends: 'Friends', decos: 'Decorate', tankFull: 'The tank is full',
      parent: 'Grown-ups', holdToOpen: 'Hold for 3 seconds', playToday: 'Played today', last7: 'Last 7 days',
      newToday: 'New friends today', restTime: 'Break time', restMode: 'When time is up', remind: 'Remind',
      goodnight: 'Say good night', music: 'Music', sfx: 'Sound effects', voiceLabel: 'Voice', quiet: 'Calm sea',
      quietHint: 'No mischief, no hunting, fewer flashes', minutes: '{n} min', restOff: 'Off', place: 'Place', remove: 'Put away',
      wakeHint: 'Grown-ups: hold the moon for 3 seconds',
      stickers: 'Stickers',
      newSticker: 'New sticker!',
      visitorThanks: 'Thank you for finding me!',
      level: 'Level {n}',
      shellUp: 'Shell Upgrade!',
      'event.school': 'A school of fish!',
      'event.hunt': 'Protect the little fish!',
      'event.rare': 'A rare friend!',
      'event.party': 'Fish party!',
      'event.big': 'A big one is coming!',
      bubbleUp: 'Bubble Upgrade!',
      levelUp: 'Level Up!',
      unlocked: 'New!',
      reset: 'Start over',
      resetConfirm: 'Tap again to erase',
      close: 'OK',
      docTitle: 'Bubble Sea · Little Fisher',
      htmlLang: 'en'
    },
    zh: {
      title: '泡泡海洋',
      subtitle: '小小渔夫',
      album: '我的好朋友',
      newFriend: '新朋友！',
      newBadge: '新朋友',
      great: '太棒了！',
      bigCatch: '哇！大家伙！',
      rest: '休息一下眼睛吧',
      langButton: 'EN',
      settings: '设置',
      difficulty: '难度',
      'diff.easy': '简单',
      'diff.normal': '普通',
      'diff.hard': '挑战',
      'diffHint.easy': '小鱼游得慢，泡泡大，道具多',
      'diffHint.normal': '适合大多数小朋友',
      'diffHint.hard': '小鱼游得快，泡泡小，星星多',
      sound: '声音',
      language: '语言',
      on: '开',
      off: '关',
      itemGet: '得到道具！',
      newColor: '新颜色！',
      tank: '我的鱼缸', friends: '朋友', decos: '装饰', tankFull: '鱼缸住满啦',
      parent: '家长', holdToOpen: '按住 3 秒', playToday: '今天玩了', last7: '最近 7 天',
      newToday: '今天认识的新朋友', restTime: '休息时间', restMode: '到点之后', remind: '提醒一下',
      goodnight: '说晚安', music: '音乐', sfx: '音效', voiceLabel: '语音', quiet: '安静海洋',
      quietHint: '不捣乱、不捕食、少闪光', minutes: '{n} 分钟', restOff: '不提醒', place: '摆上', remove: '收起',
      wakeHint: '家长：按住月亮 3 秒',
      stickers: '贴纸本',
      newSticker: '新贴纸！',
      visitorThanks: '谢谢你来找我！',
      level: '第 {n} 关',
      shellUp: '贝壳升级！',
      'event.school': '鱼群来啦！',
      'event.hunt': '保护小鱼！',
      'event.rare': '稀有的朋友！',
      'event.party': '好热闹！',
      'event.big': '大家伙来啦！',
      bubbleUp: '泡泡升级！',
      levelUp: '过关啦！',
      unlocked: '新解锁',
      reset: '重新开始',
      resetConfirm: '再点一次清空进度',
      close: '好的',
      docTitle: '泡泡海洋 · 小小渔夫',
      htmlLang: 'zh-CN'
    }
  };

  function valid(lang) { return lang === 'en' || lang === 'zh'; }

  /** 按浏览器语言判断：首选语言是中文（zh、zh-CN、zh-TW…）用中文，其余一律用默认的英文。 */
  function detect() {
    try {
      var nav = window.navigator || {};
      var first = (nav.languages && nav.languages.length ? nav.languages[0] : nav.language || nav.userLanguage) || '';
      if (/^zh\b/i.test(String(first))) return 'zh';
    } catch (e) { /* 读不到浏览器语言时用默认语言 */ }
    return DEFAULT_LANG;
  }

  /** 用户手动切换过就用保存的选择，否则跟随浏览器语言。 */
  function load() {
    try {
      var v = window.localStorage.getItem(KEY);
      if (valid(v)) return v;
    } catch (e) { /* 存储不可用时跟随浏览器语言 */ }
    return detect();
  }

  var i18n = (Game.i18n = {
    lang: DEFAULT_LANG,

    /** 切换语言。persist 为 false 时不保存（启动时自动判断的语言不算用户的选择）。 */
    set: function (lang, persist) {
      if (!valid(lang)) lang = DEFAULT_LANG;
      i18n.lang = lang;
      var all = Game.VOICE_ALL && Game.VOICE_ALL[lang];
      Game.VOICE_DATA = (all && all.data) || {};
      Game.VOICE_TEXT = (all && all.text) || {};
      if (persist !== false) {
        try { window.localStorage.setItem(KEY, lang); } catch (e) { /* 忽略 */ }
      }
      return lang;
    },

    t: function (key) {
      var table = STR[i18n.lang] || STR[DEFAULT_LANG];
      var v = table[key];
      if (v === undefined) v = STR[DEFAULT_LANG][key];
      return v === undefined ? '' : v;
    },

    name: function (type) {
      if (!type) return '';
      return (i18n.lang === 'en' ? type.nameEn : type.name) || type.name || type.nameEn || '';
    },

    intro: function (type) {
      if (!type) return '';
      return (i18n.lang === 'en' ? type.introEn : type.intro) || type.intro || type.introEn || '';
    },

    /** 道具名字（v7）。 */
    itemName: function (item) {
      if (!item) return '';
      return (i18n.lang === 'en' ? item.nameEn : item.name) || item.name || item.nameEn || '';
    },

    /** 贝壳名字（v10）。 */
    shellName: function (shell) {
      if (!shell) return '';
      return (i18n.lang === 'en' ? shell.nameEn : shell.name) || shell.name || shell.nameEn || '';
    },

    isCJK: function () { return i18n.lang === 'zh'; }
  });

  i18n.set(load(), false);
})();
