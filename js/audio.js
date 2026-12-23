/*
 * 泡泡海洋 · 音效模块 —— Game.Audio
 *
 * 全部用 WebAudio 实时合成（振荡器 + 增益包络 + 少量噪声），不使用任何音频文件。
 *
 * 信号链：
 *   音效 → sfxBus → sfxDip ─┐   （sfxDip：过关号角响起时把其他音效临时压低）
 *   过关号角 → fanfareBus ──┤
 *                  ├→ master(0.5，静音时平滑到 0) → DynamicsCompressor → destination
 *   音乐 → musicBus┤
 *   语音 → voiceBus┘   （语音播报期间 sfxBus / musicBus 自动压低）
 *
 * 对外接口（与 config.js 契约一致）：
 *   unlock() / play(name, opts) / say(key, opts) / stopVoice() / startMusic() / stopMusic() / setMood(name)
 *   / setIntensity(0~1) / setVolumes({ music, sfx, voice }) / startLullaby() / stopLullaby() / setSeason(id)
 * 三路开关（v15）：音效 / 音乐 / 语音各自在进主增益之前再过一个 0/1 的开关节点，与总静音叠加。
 *   / setMuted(bool) / isMuted()
 * 所有接口在任何环境下都不抛异常。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});

  var STORAGE_KEY = 'bubbleSea.muted';
  var MASTER_VOLUME = 0.5;   // 主音量
  var SFX_VOLUME = 0.9;      // 音效总线
  var MUSIC_VOLUME = 0.2;    // 音乐总线：明显低于音效
  var VOICE_VOLUME = 1.3;    // 语音总线：明显高于音效，让名字听得清
  var DUCK_SFX = 0.55;       // 播报期间音效总线压到的比例
  var DUCK_MUSIC = 0.35;     // 播报期间音乐总线压到的比例

  var ctx = null;            // AudioContext（unlock 时创建）
  var master = null;
  var sfxBus = null;
  var sfxDip = null;         // 串在 sfxBus 后面，只由 levelUp 自动压低/恢复（与语音 ducking 互不干扰）
  var fanfareBus = null;     // levelUp 专用总线：不受 sfxDip 影响，但同样被语音压低
  var musicBus = null;
  var voiceBus = null;
  // v15：三路开关。各自是一个 0/1 的增益节点，串在各路总线和主增益之间；
  // 独立于语音 ducking 和 levelUp 的压低（那些动的是总线自己的增益），互不干扰
  var vol = { music: true, sfx: true, voice: true };
  var sfxSwitch = null, musicSwitch = null, voiceSwitch = null;
  var noiseBuffer = null;
  var unlocked = false;      // unlock() 是否被调用过（即使没有 AudioContext）

  var muted = false;
  var pageHidden = false;
  var suspendedByHide = false;
  var lastUnlockAt = 0;      // 最近一次 unlock 的墙上时间(ms)，用于容忍 resume 尚未完成的瞬间

  /* ───────────── 工具 ───────────── */

  function nowMs() {
    return Date.now();
  }

  function readMuted() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function writeMuted(v) {
    try {
      window.localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
    } catch (e) { /* 隐私模式等：忽略 */ }
  }

  function midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // resume/suspend 在旧版 Safari 上可能不返回 Promise，也可能 reject，统一吞掉
  function safeCall(obj, method) {
    try {
      var p = obj[method]();
      if (p && typeof p.then === 'function') {
        p.then(null, function () {});
      }
    } catch (e) { /* ignore */ }
  }

  function applyMasterGain(immediate) {
    if (!ctx || !master) return;
    var target = muted ? 0 : MASTER_VOLUME;
    var g = master.gain;
    try {
      var t = ctx.currentTime;
      g.cancelScheduledValues(t);
      if (immediate) {
        g.setValueAtTime(target, t);
      } else {
        // 约 60ms 内平滑到目标，避免咔哒声
        g.setTargetAtTime(target, t, 0.015);
      }
    } catch (e) {
      try { g.value = target; } catch (e2) { /* ignore */ }
    }
  }

  /* ───────────── 建立音频图 ───────────── */

  function ensureContext() {
    if (ctx) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;

    var c;
    try {
      c = new AC();
    } catch (e) {
      return false;
    }

    try {
      var m = c.createGain();
      m.gain.value = muted ? 0 : MASTER_VOLUME;

      var tail = c.destination;
      try {
        var comp = c.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 24;
        comp.ratio.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.2;
        comp.connect(c.destination);
        tail = comp;
      } catch (e) {
        tail = c.destination; // 没有压缩器也能工作
      }
      m.connect(tail);

      var sSw = c.createGain();
      sSw.gain.value = vol.sfx ? 1 : 0;
      sSw.connect(m);
      var muSw = c.createGain();
      muSw.gain.value = vol.music ? 1 : 0;
      muSw.connect(m);
      var voSw = c.createGain();
      voSw.gain.value = vol.voice ? 1 : 0;
      voSw.connect(m);

      var s = c.createGain();
      s.gain.value = SFX_VOLUME;
      var dip = c.createGain();
      dip.gain.value = 1;
      dip.connect(sSw);
      s.connect(dip);

      var fan = c.createGain();
      fan.gain.value = SFX_VOLUME;
      fan.connect(sSw);

      var mu = c.createGain();
      mu.gain.value = MUSIC_VOLUME;
      mu.connect(muSw);

      var vo = c.createGain();
      vo.gain.value = VOICE_VOLUME;
      vo.connect(voSw);

      ctx = c;
      sfxSwitch = sSw;
      musicSwitch = muSw;
      voiceSwitch = voSw;
      voiceBus = vo;
      master = m;
      sfxBus = s;
      sfxDip = dip;
      fanfareBus = fan;
      musicBus = mu;
      return true;
    } catch (e) {
      try { if (c.close) safeCall(c, 'close'); } catch (e2) { /* ignore */ }
      ctx = master = sfxBus = sfxDip = fanfareBus = musicBus = voiceBus = null;
      sfxSwitch = musicSwitch = voiceSwitch = null;
      return false;
    }
  }

  function getNoiseBuffer() {
    if (noiseBuffer) return noiseBuffer;
    var len = Math.floor(ctx.sampleRate * 0.5);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buf;
    return buf;
  }

  /* ───────────── 合成基元 ───────────── */

  /*
   * 一个带包络的振荡器音符。
   *   dest   目标节点          type  波形
   *   f0     起始频率          f1    结束频率（可选，做滑音）
   *   start  开始时间(ctx 秒)  dur   时长
   *   vol    峰值音量          attack 淡入时间（默认 8ms）
   */
  function tone(dest, type, f0, f1, start, dur, vol, attack) {
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    var a = Math.min(attack || 0.008, dur * 0.4);
    var end = start + dur;

    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    if (f1 && f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(f1, end);
    }

    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(vol, start + a);
    g.gain.exponentialRampToValueAtTime(0.0008, end);
    g.gain.linearRampToValueAtTime(0, end + 0.02);

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(end + 0.05);
    osc.onended = function () {
      try { osc.disconnect(); g.disconnect(); } catch (e) { /* ignore */ }
    };
  }

  /*
   * 一小段带通滤波的噪声（"噗""唰"）。fc0→fc1 为滤波中心频率滑动。
   */
  function noise(dest, start, dur, vol, fc0, fc1, q, attack) {
    var src = ctx.createBufferSource();
    var filter = ctx.createBiquadFilter();
    var g = ctx.createGain();
    var a = Math.min(attack || 0.01, dur * 0.5);
    var end = start + dur;

    src.buffer = getNoiseBuffer();
    src.loop = true;

    filter.type = 'bandpass';
    filter.Q.value = q || 1;
    filter.frequency.setValueAtTime(fc0, start);
    if (fc1 && fc1 !== fc0) {
      filter.frequency.exponentialRampToValueAtTime(fc1, end);
    }

    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(vol, start + a);
    g.gain.exponentialRampToValueAtTime(0.0008, end);
    g.gain.linearRampToValueAtTime(0, end + 0.02);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(start);
    src.stop(end + 0.05);
    src.onended = function () {
      try { src.disconnect(); filter.disconnect(); g.disconnect(); } catch (e) { /* ignore */ }
    };
  }

  /* ───────────── 音效定义 ─────────────
   * 每个音效：gap = 同名音效最小触发间隔(秒)；make(t, k, opts) 在时间 t 排好声音，
   * k 为叠加衰减系数(0~1)，opts 为 play 的第二个参数（可能为任意值），返回该音效的总时长(秒)。
   */

  var N = { // 常用音高(Hz)
    G3: 196.0, C4: 261.63, G4: 392.0, A4: 440.0, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0,
    C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, C7: 2093.0
  };

  // merge 用的五声音阶阶梯：progress 0→1 对应从低到高
  var MERGE_LADDER = [N.G4, N.A4, N.C5, N.D5, N.E5, N.G5, N.A5, N.C6];

  function clamp01(v) {
    return typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }

  /*
   * 六种道具各自的使用音效：fn(t, k) → 时长(秒)。
   * 紧接着会有一句 say('item.'+id) 把音效总线压低，所以每个音都把"辨识度"放在开头 0.2 秒。
   */
  var ITEM_USE = {
    // 超级泡泡：厚实的"啵"+ 鼓起来的低"嗡"
    giant: function (t, k) {
      tone(sfxBus, 'sine', 170, 430, t, 0.13, 0.3 * k, 0.01);
      tone(sfxBus, 'sine', 98, 131, t + 0.09, 0.6, 0.24 * k, 0.12);
      tone(sfxBus, 'triangle', 196, 262, t + 0.09, 0.55, 0.09 * k, 0.14);
      return 0.72;
    },

    // 冰雪花：玻璃般的高音叮咚 + 一点冷冽的"嘶"
    freeze: function (t, k) {
      var pings = [[2093.0, 0], [1567.98, 0.08], [2637.02, 0.16], [2093.0, 0.27]];
      for (var i = 0; i < pings.length; i++) {
        var f = pings[i][0], st = t + pings[i][1];
        tone(sfxBus, 'sine', f, 0, st, 0.32, 0.085 * k, 0.003);
        tone(sfxBus, 'sine', f * 1.5, 0, st, 0.1, 0.018 * k, 0.003); // 高五度泛音：冰晶感
      }
      noise(sfxBus, t, 0.3, 0.035 * k, 6500, 5000, 1.2, 0.04);
      return 0.62;
    },

    // 小磁铁：两个略微失谐的音一起上滑 → "嗡嗡"拍音，末尾"叮"地吸住
    magnet: function (t, k) {
      tone(sfxBus, 'triangle', 110, 330, t, 0.5, 0.15 * k, 0.05);
      tone(sfxBus, 'triangle', 116, 342, t, 0.5, 0.13 * k, 0.05);
      tone(sfxBus, 'sine', 220, 660, t, 0.5, 0.05 * k, 0.05);
      tone(sfxBus, 'sine', N.A5, 0, t + 0.48, 0.2, 0.1 * k, 0.005);
      return 0.7;
    },

    // 双倍星星：闪亮的"叮-叮"，每一下都是两个音
    double: function (t, k) {
      var hits = [[N.C6, N.E6, 0], [N.E6, N.G6, 0.14]];
      for (var i = 0; i < hits.length; i++) {
        var st = t + hits[i][2];
        tone(sfxBus, 'sine', hits[i][0], 0, st, 0.4, 0.13 * k, 0.004);
        tone(sfxBus, 'sine', hits[i][1], 0, st, 0.4, 0.11 * k, 0.004);
        tone(sfxBus, 'sine', hits[i][1] * 2, 0, st, 0.12, 0.025 * k, 0.004);
      }
      return 0.56;
    },

    // 泡泡雨：一串从高到低落下来的小"啵"（约 1.2 秒）
    rain: function (t, k) {
      var drops = [1760.0, N.G6, N.E6, N.D6, N.C6, N.A5, N.G5, N.E5, N.D5, N.C5];
      var step = 0.115;
      for (var i = 0; i < drops.length; i++) {
        // 轻微错落，不像机关枪
        var st = t + i * step + (i % 3 === 1 ? 0.02 : 0);
        tone(sfxBus, 'sine', drops[i] * 0.7, drops[i], st, 0.075, 0.13 * k, 0.006);
      }
      return drops.length * step + 0.1;
    },

    // 小鱼饵：三声俏皮的"咕噜"+ 撒料的沙沙 + 一个上翘的尾音
    bait: function (t, k) {
      var gulps = [[230, 460], [270, 540], [210, 420]];
      for (var i = 0; i < gulps.length; i++) {
        tone(sfxBus, 'sine', gulps[i][0], gulps[i][1], t + i * 0.09, 0.075, 0.24 * k, 0.008);
      }
      for (var j = 0; j < 4; j++) {
        noise(sfxBus, t + 0.3 + j * 0.055, 0.04, 0.05 * k, 3200 + j * 300, 0, 1.5, 0.004);
      }
      tone(sfxBus, 'triangle', 392, 660, t + 0.5, 0.13, 0.14 * k, 0.01);
      return 0.66;
    }
  };

  // v9：泡泡护盾 —— 厚实的五度"嗡" + 带金属光泽的"叮"（非整数倍泛音）
  ITEM_USE.shield = function (t, k) {
    tone(sfxBus, 'sine', 110, 0, t, 0.62, 0.17 * k, 0.1);
    tone(sfxBus, 'sine', 165, 0, t, 0.62, 0.09 * k, 0.1);
    tone(sfxBus, 'triangle', 220, 0, t, 0.55, 0.05 * k, 0.12);
    var d = t + 0.1;
    tone(sfxBus, 'sine', N.C6, 0, d, 0.5, 0.1 * k, 0.003);
    tone(sfxBus, 'sine', N.C6 * 2.76, 0, d, 0.28, 0.03 * k, 0.003);
    tone(sfxBus, 'sine', N.C6 * 5.4, 0, d, 0.12, 0.012 * k, 0.003);
    return 0.66;
  };

  // v9：彩虹网 —— 像织网一样"进两步退一步"的上行琶音（约 1 秒）
  ITEM_USE.net = function (t, k) {
    var notes = [N.C5, N.E5, N.D5, N.G5, N.E5, N.A5, N.G5, N.C6, N.A5, N.D6, N.C6, N.E6];
    var step = 0.07;
    for (var i = 0; i < notes.length; i++) {
      var st = t + i * step;
      tone(sfxBus, i % 2 ? 'sine' : 'triangle', notes[i], 0, st, 0.2, 0.12 * k, 0.006);
      tone(sfxBus, 'sine', notes[i] * 2, 0, st, 0.1, 0.02 * k, 0.006);
    }
    tone(sfxBus, 'sine', N.G6, 0, t + notes.length * step, 0.3, 0.07 * k, 0.005);
    return notes.length * step + 0.32;
  };

  // v10：三连发 —— "啵啵啵"，一声比一声高
  ITEM_USE.triple = function (t, k) {
    var notes = [N.C5, N.E5, N.G5];
    for (var i = 0; i < notes.length; i++) {
      var st = t + i * 0.1;
      tone(sfxBus, 'sine', notes[i] * 0.6, notes[i], st, 0.08, 0.25 * k, 0.008);
      tone(sfxBus, 'triangle', notes[i], 0, st + 0.04, 0.1, 0.07 * k, 0.008);
    }
    return 0.36;
  };

  // v10：升级珍珠 —— 清亮的珍珠"叮" + 往上"注入"的滑音。故意短、收在上行处，后面由 upgrade 接上
  ITEM_USE.pearl = function (t, k) {
    tone(sfxBus, 'sine', N.E6, 0, t, 0.3, 0.14 * k, 0.003);
    tone(sfxBus, 'sine', N.E6 * 2, 0, t, 0.12, 0.03 * k, 0.003);
    tone(sfxBus, 'sine', 420, 1400, t + 0.06, 0.3, 0.1 * k, 0.03);
    return 0.4;
  };

  // v10：泡泡水 —— 三声"咕嘟"的倒水 + 两个冒上来的小泡泡。同样短，后面由 upgrade 接上
  ITEM_USE.soap = function (t, k) {
    var glugs = [[200, 340], [180, 320], [220, 390]];
    for (var i = 0; i < glugs.length; i++) {
      tone(sfxBus, 'sine', glugs[i][0], glugs[i][1], t + i * 0.085, 0.065, 0.2 * k, 0.008);
    }
    tone(sfxBus, 'sine', 900, 1400, t + 0.27, 0.04, 0.09 * k, 0.005);
    tone(sfxBus, 'sine', 1100, 1700, t + 0.33, 0.045, 0.08 * k, 0.005);
    return 0.4;
  };

  /*
   * v11：生物的反应音 react。REACT[kind] = { gap, make(t, k, opts) → 时长 }。
   * 它们会和 catch / escape / rare / bigCatch 同时或紧接着响，所以都短、音量克制；
   * 每个 kind 各自限流（泡泡雨一次抓很多时 cheer 会密集触发）。
   */
  // cheer 的各种表演：都很轻（峰值约 0.07），起音略晚于 catch 的第一个音，只是点缀
  var CHEER_ANIM = {
    wiggle: function (t, k) { // 扭一扭：三下左右摆
      tone(sfxBus, 'sine', 700, 0, t, 0.045, 0.07 * k, 0.006);
      tone(sfxBus, 'sine', 880, 0, t + 0.06, 0.045, 0.07 * k, 0.006);
      tone(sfxBus, 'sine', 700, 0, t + 0.12, 0.05, 0.07 * k, 0.006);
      return 0.18;
    },
    flip: function (t, k) { // 翻跟头：上去再下来
      tone(sfxBus, 'sine', 500, 1000, t, 0.1, 0.07 * k, 0.01);
      tone(sfxBus, 'sine', 1000, 620, t + 0.1, 0.1, 0.06 * k, 0.01);
      return 0.22;
    },
    spin: function (t, k) { // 转圈：一串越转越高
      var f = [600, 750, 900, 1050];
      for (var i = 0; i < f.length; i++) tone(sfxBus, 'sine', f[i], 0, t + i * 0.045, 0.045, 0.065 * k, 0.006);
      return 0.2;
    },
    hop: function (t, k) { // 蹦一下
      tone(sfxBus, 'triangle', 400, 820, t, 0.09, 0.07 * k, 0.008);
      return 0.11;
    },
    tuck: function (t, k) { // 缩进去……再探出来
      tone(sfxBus, 'sine', 720, 400, t, 0.07, 0.07 * k, 0.008);
      tone(sfxBus, 'sine', 500, 920, t + 0.15, 0.06, 0.07 * k, 0.008);
      return 0.23;
    },
    puff: function (t, k) { // 鼓成球：一口气
      noise(sfxBus, t, 0.2, 0.05 * k, 800, 1400, 1, 0.08);
      tone(sfxBus, 'sine', 300, 460, t, 0.2, 0.06 * k, 0.06);
      return 0.22;
    },
    spout: function (t, k) { // 喷水柱：往上的小哨音
      tone(sfxBus, 'sine', 800, 1800, t, 0.2, 0.06 * k, 0.03);
      noise(sfxBus, t + 0.03, 0.17, 0.03 * k, 4000, 5000, 1.5, 0.04);
      return 0.22;
    },
    flap: function (t, k) { // 扇翅膀：三下软软的"扑"
      for (var i = 0; i < 3; i++) noise(sfxBus, t + i * 0.07, 0.045, 0.07 * k, 1000, 700, 1, 0.01);
      return 0.2;
    },
    twirl: function (t, k) { // 优雅转身：两个轻轻的高音
      tone(sfxBus, 'sine', N.E6, 0, t, 0.12, 0.05 * k, 0.01);
      tone(sfxBus, 'sine', N.G6, 0, t + 0.09, 0.14, 0.05 * k, 0.01);
      return 0.24;
    }
  };

  var REACT = {
    // 喷墨：湿湿的"噗嗤" + 往下一滑 + 冒一个小泡
    ink: {
      gap: 0.25,
      make: function (t, k) {
        noise(sfxBus, t, 0.22, 0.14 * k, 1300, 420, 0.7, 0.01);
        tone(sfxBus, 'sine', 300, 110, t, 0.2, 0.16 * k, 0.01);
        tone(sfxBus, 'sine', 500, 820, t + 0.26, 0.06, 0.08 * k, 0.008);
        return 0.34;
      }
    },
    // 电击：卡通的"滋滋滋"——两个音快速交替形成颤音（不用刺耳的锯齿波/高频），末尾往上一挑
    shock: {
      gap: 0.3,
      make: function (t, k) {
        for (var i = 0; i < 8; i++) {
          tone(sfxBus, 'triangle', i % 2 ? 660 : 520, 0, t + i * 0.045, 0.04, 0.075 * k, 0.005);
        }
        noise(sfxBus, t, 0.36, 0.025 * k, 3000, 3400, 2, 0.03);
        tone(sfxBus, 'sine', 700, 1050, t + 0.37, 0.07, 0.07 * k, 0.008);
        return 0.46;
      }
    },
    // 蜇一下：小小的"叮"
    sting: {
      gap: 0.25,
      make: function (t, k) {
        tone(sfxBus, 'sine', 1200, 1760, t, 0.03, 0.06 * k, 0.004);
        tone(sfxBus, 'sine', 1760, 0, t + 0.03, 0.26, 0.09 * k, 0.004);
        return 0.3;
      }
    },
    // 熄灯：往下滑的"咻——"，末尾眨一下眼的小高音（不让它听着像"失败"）
    dark: {
      gap: 0.3,
      make: function (t, k) {
        tone(sfxBus, 'sine', 880, 230, t, 0.42, 0.13 * k, 0.02);
        tone(sfxBus, 'sine', N.E6, 0, t + 0.46, 0.12, 0.04 * k, 0.006);
        return 0.6;
      }
    },
    // 戳破：四个泡泡接连"啵"掉
    burst: {
      gap: 0.25,
      make: function (t, k) {
        var f = [700, 920, 640, 1020];
        for (var i = 0; i < f.length; i++) {
          var st = t + i * 0.09;
          noise(sfxBus, st, 0.03, 0.07 * k, 2200, 3000, 0.8, 0.003);
          tone(sfxBus, 'sine', f[i], f[i] * 1.6, st, 0.045, 0.11 * k, 0.004);
        }
        return 0.34;
      }
    },
    // 吓跑：尾巴拍水——低低的"咚" + "哗" + 两滴水珠
    scare: {
      gap: 0.3,
      make: function (t, k) {
        tone(sfxBus, 'sine', 170, 90, t, 0.1, 0.18 * k, 0.006);
        noise(sfxBus, t + 0.01, 0.3, 0.15 * k, 600, 1900, 0.7, 0.012);
        tone(sfxBus, 'sine', 1200, 1650, t + 0.24, 0.04, 0.05 * k, 0.005);
        tone(sfxBus, 'sine', 1400, 1900, t + 0.32, 0.04, 0.045 * k, 0.005);
        return 0.38;
      }
    },
    // 隐身："嗖"地往上飘走
    hide: {
      gap: 0.25,
      make: function (t, k) {
        noise(sfxBus, t, 0.3, 0.06 * k, 2500, 6000, 1.2, 0.06);
        tone(sfxBus, 'sine', 900, 2400, t, 0.28, 0.06 * k, 0.05);
        return 0.32;
      }
    },
    // 奖励星星：一串上行的叮当
    bonus: {
      gap: 0.25,
      make: function (t, k) {
        var f = [N.E6, N.G6, 1760.0, N.C7];
        for (var i = 0; i < f.length; i++) {
          tone(sfxBus, 'sine', f[i], 0, t + i * 0.08, 0.26, 0.095 * k, 0.004);
        }
        tone(sfxBus, 'sine', N.G6, 0, t + 0.34, 0.3, 0.04 * k, 0.006);
        return 0.65;
      }
    },
    // 表演：按 anim 选一个很轻的俏皮短音；缺省 / 未知 anim 用通用的一下
    cheer: {
      gap: 0.2,
      make: function (t, k, opts) {
        var anim = opts && typeof opts === 'object' ? opts.anim : null;
        var st = t + 0.1; // 让开 catch 的第一个音
        if (typeof anim === 'string' && Object.prototype.hasOwnProperty.call(CHEER_ANIM, anim)) {
          return 0.1 + CHEER_ANIM[anim](st, k);
        }
        tone(sfxBus, 'sine', 660, 880, st, 0.08, 0.07 * k, 0.008);
        return 0.2;
      }
    }
  };

  /*
   * v12：事件开始的提示音 event。EVENT_CUE[kind](t, k) → 时长。0.3 秒后会有语音把它压低，
   * 所以每个提示音都把"性格"放在开头。
   */
  var EVENT_CUE = {
    // 鱼群过境：一串欢快的泡泡琶音
    school: function (t, k) {
      var f = [N.C5, N.E5, N.G5, N.C6, N.E6];
      for (var i = 0; i < f.length; i++) {
        tone(sfxBus, 'sine', f[i] * 0.7, f[i], t + i * 0.085, 0.07, 0.15 * k, 0.006);
      }
      tone(sfxBus, 'triangle', N.E6, 0, t + 0.4, 0.25, 0.07 * k, 0.006);
      return 0.68;
    },
    // 捕食者出没：俏皮的"噔-噔"——孩子说"呃哦"的那个下行小三度，音区不低，不阴森
    hunt: function (t, k) {
      tone(sfxBus, 'sine', N.G5 * 0.85, N.G5, t, 0.03, 0.1 * k, 0.004);
      tone(sfxBus, 'triangle', N.G5, 0, t + 0.02, 0.13, 0.16 * k, 0.006);
      tone(sfxBus, 'sine', N.G5 / 2, 0, t + 0.02, 0.12, 0.08 * k, 0.006);
      tone(sfxBus, 'sine', N.E5 * 0.85, N.E5, t + 0.2, 0.03, 0.1 * k, 0.004);
      tone(sfxBus, 'triangle', N.E5, 0, t + 0.22, 0.26, 0.16 * k, 0.006);
      tone(sfxBus, 'sine', N.E5 / 2, 0, t + 0.22, 0.22, 0.08 * k, 0.006);
      return 0.5;
    },
    // 稀有现身：一闪一闪
    rare: function (t, k) {
      tone(sfxBus, 'sine', 1000, 2000, t, 0.12, 0.05 * k, 0.02);
      tone(sfxBus, 'sine', N.E6, 0, t + 0.08, 0.2, 0.1 * k, 0.004);
      tone(sfxBus, 'sine', N.G6, 0, t + 0.18, 0.2, 0.1 * k, 0.004);
      tone(sfxBus, 'sine', N.C7, 0, t + 0.28, 0.4, 0.08 * k, 0.004);
      tone(sfxBus, 'sine', N.C7 + 6, 0, t + 0.28, 0.4, 0.05 * k, 0.004);
      return 0.7;
    },
    // 热闹期：短号角"哒啦哒 哒——"
    party: function (t, k) {
      var seq = [[N.G5, 0, 0.08], [N.E5, 0.1, 0.08], [N.G5, 0.2, 0.08], [N.C6, 0.31, 0.42]];
      for (var i = 0; i < seq.length; i++) {
        tone(sfxBus, 'triangle', seq[i][0], 0, t + seq[i][1], seq[i][2], 0.15 * k, 0.012);
        tone(sfxBus, 'sine', seq[i][0] / 2, 0, t + seq[i][1], seq[i][2], 0.07 * k, 0.012);
      }
      tone(sfxBus, 'sine', N.E5, 0, t + 0.31, 0.42, 0.07 * k, 0.02);
      tone(sfxBus, 'sine', N.G6, 0, t + 0.5, 0.25, 0.04 * k, 0.005);
      return 0.76;
    },
    // 大家伙登场：低沉但友好的"咚——"，上面垫一个温暖的大三和弦
    big: function (t, k) {
      tone(sfxBus, 'sine', 200, 130.81, t, 0.09, 0.2 * k, 0.006);
      tone(sfxBus, 'sine', 130.81, 0, t + 0.05, 0.8, 0.24 * k, 0.03);
      tone(sfxBus, 'triangle', N.C4, 0, t + 0.05, 0.55, 0.09 * k, 0.03);
      tone(sfxBus, 'sine', 329.63, 0, t + 0.08, 0.6, 0.06 * k, 0.05);
      tone(sfxBus, 'sine', N.G4, 0, t + 0.08, 0.6, 0.05 * k, 0.05);
      return 0.88;
    }
  };

  // rescue：一条条蹦出来时一条比一条高
  var RESCUE_LADDER = [N.C5, N.E5, N.G5, N.C6];
  var rescueLast = { time: -1e9, index: -1 }; // 没给 index 时，短时间内连续触发自动往上数

  // v13：小漩涡 —— 旋转的"呼——"水声：三圈一圈比一圈快的扫频噪声 + 跟着转的柔和正弦
  ITEM_USE.whirl = function (t, k) {
    var starts = [0, 0.22, 0.4];
    var durs = [0.26, 0.22, 0.2];
    for (var i = 0; i < starts.length; i++) {
      var st = t + starts[i];
      noise(sfxBus, st, durs[i], 0.1 * k, 450 + i * 80, 1500 + i * 250, 1, durs[i] * 0.45);
      tone(sfxBus, 'sine', 280 + i * 40, 430 + i * 70, st, durs[i], 0.075 * k, durs[i] * 0.4);
    }
    return 0.64;
  };

  // v13：一泡多鱼 multi 用的音阶
  var MULTI_LADDER = [N.C5, N.E5, N.G5, N.C6, N.E6];

  // v14：连击 / 连续落袋的五声音阶阶梯
  var PENTA_SEMIS = [0, 2, 4, 7, 9];   // catch 的根音：C D E G A
  var STAR_SEMIS = [0, 3, 5, 8, 10];   // star 的主音：E G A C D
  var POKE_LADDER = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6];

  // 把 combo / step 钳成 0~4 的整数；缺省、非数字按 0
  function ladderIndex(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    return Math.max(0, Math.min(4, Math.round(v)));
  }

  function pentaShift(v) {
    return Math.pow(2, PENTA_SEMIS[ladderIndex(v)] / 12);
  }

  // secure 用的音阶：加固得越多，音越高
  var SECURE_LADDER = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6];

  // 未知道具 / 没给 id：通用的魔法音（上滑 + 三颗小闪光）
  function itemUseGeneric(t, k) {
    tone(sfxBus, 'sine', 440, 990, t, 0.18, 0.2 * k, 0.01);
    var sp = [N.C6, N.E6, N.G6];
    for (var i = 0; i < sp.length; i++) {
      tone(sfxBus, 'sine', sp[i], 0, t + 0.14 + i * 0.07, 0.25, 0.08 * k, 0.004);
    }
    return 0.55;
  }

  // v15：小鱼缸里装饰被点到时的"叮"按 id 稍有变化
  var DECO_DING = [N.C6, N.D6, N.E6, N.G6, 1760.0];

  function decoKind(opts) {
    var id = opts && typeof opts === 'object' ? opts.id : null;
    return id === 'chest' || id === 'bubbler' ? id : 'ding';
  }

  // v16：数数用的音阶，n = 1~5
  var COUNT_LADDER = [N.C6, N.D6, N.E6, N.G6, 1760.0];

  // v17：按 id 的哈希给贴纸挑音高和音色
  var STICKER_LADDER = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6];

  function idHash(id) {
    var h = 0;
    if (typeof id !== 'string') return 0;
    for (var i = 0; i < id.length && i < 48; i++) h = (h * 31 + id.charCodeAt(i)) % 9973;
    return h;
  }

  var SFX = {
    // v17 贴纸本 —— 得到贴纸：撕下的"嘶" → 贴上的"啪" → 两颗闪光
    sticker: {
      gap: 0.3,
      make: function (t, k) {
        noise(sfxBus, t, 0.09, 0.08 * k, 1300, 3600, 1, 0.02);
        noise(sfxBus, t + 0.11, 0.03, 0.1 * k, 1500, 0, 1.2, 0.002);
        tone(sfxBus, 'sine', 420, 300, t + 0.11, 0.06, 0.14 * k, 0.004);
        tone(sfxBus, 'sine', N.E6, 0, t + 0.19, 0.22, 0.07 * k, 0.005);
        tone(sfxBus, 'sine', N.G6, 0, t + 0.27, 0.26, 0.07 * k, 0.005);
        return 0.55;
      }
    },

    // 点贴纸：软软的"吱"或弹一下。同一张贴纸每次都是同一个声音，不同贴纸音高（六级五声音阶）和音色（两种）不同
    stickerTap: {
      gap: 0.12,
      duck: 0.5,
      make: function (t, k, opts) {
        var h = idHash(opts && typeof opts === 'object' ? opts.id : '');
        var f = STICKER_LADDER[h % STICKER_LADDER.length];
        if (Math.floor(h / STICKER_LADDER.length) % 2 === 0) {
          // 吱：上去一点再回来
          tone(sfxBus, 'sine', f, f * 1.25, t, 0.06, 0.1 * k, 0.01);
          tone(sfxBus, 'sine', f * 1.25, f * 1.05, t + 0.06, 0.09, 0.08 * k, 0.01);
        } else {
          // 弹一下
          tone(sfxBus, 'triangle', f * 0.75, f, t, 0.05, 0.1 * k, 0.006);
          tone(sfxBus, 'triangle', f, f * 0.9, t + 0.05, 0.1, 0.07 * k, 0.006);
        }
        return 0.17;
      }
    },

    // 撕起贴纸：短短的"嘶"往上
    peel: {
      gap: 0.15,
      make: function (t, k) {
        noise(sfxBus, t, 0.12, 0.09 * k, 1200, 3600, 1, 0.03);
        tone(sfxBus, 'sine', 500, 900, t, 0.1, 0.04 * k, 0.03);
        return 0.14;
      }
    },

    // 贴上贴纸：软软的一拍
    stick: {
      gap: 0.15,
      make: function (t, k) {
        noise(sfxBus, t, 0.03, 0.09 * k, 1300, 0, 1.2, 0.002);
        tone(sfxBus, 'sine', 390, 285, t, 0.07, 0.13 * k, 0.004);
        return 0.09;
      }
    },

    // 今天的客人来了：上行的"叮-咚"门铃 + 一串竖琴滑音 + 一点余韵
    visitor: {
      gap: 1,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.C6, 0, t, 0.2, 0.12 * k, 0.004);
        tone(sfxBus, 'sine', N.G6, 0, t + 0.13, 0.3, 0.12 * k, 0.004);
        var harp = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6, N.D6, N.E6];
        for (var i = 0; i < harp.length; i++) {
          tone(sfxBus, 'triangle', harp[i], 0, t + 0.32 + i * 0.045, 0.22, 0.075 * k, 0.004);
        }
        tone(sfxBus, 'sine', N.G6, 0, t + 0.7, 0.28, 0.05 * k, 0.01);
        tone(sfxBus, 'sine', N.G6 + 6, 0, t + 0.7, 0.28, 0.03 * k, 0.01);
        return 1.0;
      }
    },

    // 抓到客人：礼物"啵"地打开 + 小小的"哒-哒——" + 闪光
    visitorCatch: {
      gap: 1,
      make: function (t, k) {
        tone(sfxBus, 'sine', 300, 720, t, 0.07, 0.16 * k, 0.006);
        tone(sfxBus, 'triangle', N.G5, 0, t + 0.09, 0.09, 0.12 * k, 0.01);
        tone(sfxBus, 'triangle', N.C6, 0, t + 0.09, 0.09, 0.09 * k, 0.01);
        var d = t + 0.21;
        tone(sfxBus, 'triangle', N.C6, 0, d, 0.45, 0.12 * k, 0.012);
        tone(sfxBus, 'sine', N.E5, 0, d, 0.45, 0.08 * k, 0.015);
        tone(sfxBus, 'sine', N.G5, 0, d, 0.45, 0.08 * k, 0.015);
        tone(sfxBus, 'sine', N.C4, 0, d, 0.35, 0.09 * k, 0.02);
        tone(sfxBus, 'sine', N.E6, 0, d + 0.14, 0.25, 0.05 * k, 0.005);
        tone(sfxBus, 'sine', N.G6, 0, d + 0.24, 0.3, 0.05 * k, 0.005);
        return 0.78;
      }
    },

    // v16 朋友的小请求 —— 来客提示：门铃似的"叮-咚"。后面紧跟一句语音，所以不到半秒
    request: {
      gap: 0.5,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.E6, 0, t, 0.2, 0.14 * k, 0.004);
        tone(sfxBus, 'sine', N.E6 * 2, 0, t, 0.07, 0.02 * k, 0.004);
        tone(sfxBus, 'sine', N.C6, 0, t + 0.15, 0.3, 0.14 * k, 0.004);
        tone(sfxBus, 'sine', N.C6 * 2, 0, t + 0.15, 0.09, 0.02 * k, 0.004);
        return 0.47;
      }
    },

    // 数数：随 n（1~5）升高的一声清脆"叮"。和"一！二！"的语音同时响，所以很短很轻，只做陪衬。
    // 一个泡泡包住好几只时会在同一帧连数几下：不丢弃，往后排成间隔 0.1 秒的"叮叮叮"（最多排 0.45 秒）
    count: {
      gap: 0.1,
      defer: 0.45,
      duck: 0.4,
      make: function (t, k, opts) {
        var n = opts && typeof opts === 'object' ? opts.n : 1;
        if (typeof n !== 'number' || !isFinite(n)) n = 1;
        n = Math.max(1, Math.min(COUNT_LADDER.length, Math.round(n)));
        var f = COUNT_LADDER[n - 1];
        tone(sfxBus, 'sine', f, 0, t, 0.18, 0.11 * k, 0.003);
        tone(sfxBus, 'sine', f * 2, 0, t, 0.05, 0.015 * k, 0.003);
        return 0.2;
      }
    },

    // 请求完成：欢快的小号角"哒哒-哒 哒——"（不到 1 秒，比 levelUp 短得多，也不压别的音效）
    requestDone: {
      gap: 1,
      make: function (t, k) {
        var seq = [[N.G5, 0, 0.07], [N.G5, 0.09, 0.07], [N.A5, 0.18, 0.1], [N.C6, 0.3, 0.5]];
        for (var i = 0; i < seq.length; i++) {
          tone(sfxBus, 'triangle', seq[i][0], 0, t + seq[i][1], seq[i][2], 0.15 * k, 0.012);
          tone(sfxBus, 'sine', seq[i][0] / 2, 0, t + seq[i][1], seq[i][2], 0.07 * k, 0.012);
        }
        tone(sfxBus, 'sine', N.E5, 0, t + 0.3, 0.5, 0.07 * k, 0.02);
        tone(sfxBus, 'sine', N.C4, 0, t + 0.3, 0.45, 0.1 * k, 0.02);
        tone(sfxBus, 'sine', N.G6, 0, t + 0.48, 0.3, 0.045 * k, 0.005);
        return 0.85;
      }
    },

    // v16 会回应的海底：下面四个和发射音同时响，都很轻（峰值不到发射音的三分之一），各自限流
    // 海草摆动：一下柔和的水声
    swish: {
      gap: 0.25,
      make: function (t, k) {
        noise(sfxBus, t, 0.26, 0.12 * k, 500, 1200, 0.9, 0.1);
        tone(sfxBus, 'sine', 330, 420, t + 0.03, 0.2, 0.03 * k, 0.08);
        return 0.28;
      }
    },

    // 珊瑚弹一下：上去再晃回来
    boing: {
      gap: 0.2,
      make: function (t, k) {
        tone(sfxBus, 'triangle', 290, 560, t, 0.06, 0.08 * k, 0.006);
        tone(sfxBus, 'triangle', 560, 430, t + 0.06, 0.13, 0.06 * k, 0.006);
        return 0.2;
      }
    },

    // 小扬沙：沙沙两三粒
    sand: {
      gap: 0.25,
      make: function (t, k) {
        noise(sfxBus, t, 0.14, 0.09 * k, 2400, 1800, 1, 0.02);
        for (var i = 0; i < 3; i++) {
          noise(sfxBus, t + 0.02 + i * 0.04, 0.025, 0.1 * k, 3200 + i * 500, 0, 2, 0.003);
        }
        return 0.17;
      }
    },

    // 小海星探头：俏皮的"咻-叮"
    peek: {
      gap: 0.3,
      make: function (t, k) {
        tone(sfxBus, 'sine', 700, 1050, t, 0.07, 0.08 * k, 0.008);
        tone(sfxBus, 'sine', 1320, 0, t + 0.1, 0.1, 0.07 * k, 0.005);
        return 0.21;
      }
    },

    // v15 小鱼缸 —— 撒鱼食：一小把颗粒落水的沙沙声
    feed: {
      gap: 0.3,
      make: function (t, k) {
        noise(sfxBus, t, 0.26, 0.06 * k, 2600, 3400, 0.8, 0.05);
        for (var i = 0; i < 6; i++) {
          var st = t + 0.02 + i * 0.045 + Math.random() * 0.02;
          noise(sfxBus, st, 0.03, 0.14 * k, 3400 + Math.random() * 1600, 0, 2, 0.003);
        }
        return 0.36;
      }
    },

    // 小口吃东西：很轻的一声"啵"，每次音高略有不同。多条鱼同时吃：最密每 0.12 秒一声，叠着的更轻
    eat: {
      gap: 0.12,
      make: function (t, k) {
        var j = 0.92 + Math.random() * 0.16;
        tone(sfxBus, 'sine', 500 * j, 760 * j, t, 0.045, 0.09 * k, 0.006);
        return 0.07;
      }
    },

    // 摸摸：两个柔和、慢起音的音叠在一起
    pet: {
      gap: 0.2,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.E5, 0, t, 0.26, 0.1 * k, 0.04);
        tone(sfxBus, 'sine', N.G5, 0, t + 0.09, 0.3, 0.09 * k, 0.04);
        tone(sfxBus, 'sine', N.E6, 0, t + 0.09, 0.14, 0.02 * k, 0.04);
        return 0.42;
      }
    },

    // 长大：一个上滑 + 四颗上行的闪光
    grow: {
      gap: 0.5,
      make: function (t, k) {
        tone(sfxBus, 'sine', 400, 1200, t, 0.34, 0.1 * k, 0.04);
        var f = [N.C6, N.E6, N.G6, N.C7];
        for (var i = 0; i < f.length; i++) {
          tone(sfxBus, 'sine', f[i], 0, t + 0.2 + i * 0.085, 0.3, 0.09 * k, 0.005);
        }
        return 0.8;
      }
    },

    // 买东西：硬币似的"叮-当"，带一点金属泛音
    buy: {
      gap: 0.2,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.E6, 0, t, 0.16, 0.12 * k, 0.003);
        tone(sfxBus, 'sine', N.E6 * 2.4, 0, t, 0.06, 0.02 * k, 0.003);
        tone(sfxBus, 'sine', N.G6, 0, t + 0.1, 0.4, 0.12 * k, 0.003);
        tone(sfxBus, 'sine', N.G6 * 2, 0, t + 0.1, 0.1, 0.02 * k, 0.003);
        return 0.52;
      }
    },

    // 放下装饰：轻轻的"咚"
    place: {
      gap: 0.1,
      make: function (t, k) {
        tone(sfxBus, 'sine', 310, 235, t, 0.11, 0.16 * k, 0.006);
        tone(sfxBus, 'triangle', 620, 470, t, 0.05, 0.04 * k, 0.006);
        return 0.13;
      }
    },

    // 点缸里的装饰：chest 吱呀地开合，bubbler 咕噜噜冒一串泡泡，其他是一声"叮"（音高按 id 稍有变化）
    decoTap: {
      gap: 0.2,
      sub: function (opts) {
        return { id: decoKind(opts), gap: 0.2 };
      },
      make: function (t, k, opts) {
        var kind = decoKind(opts);
        var i;
        if (kind === 'chest') {
          tone(sfxBus, 'triangle', 330, 430, t, 0.16, 0.07 * k, 0.03);        // 吱——
          tone(sfxBus, 'triangle', 430, 300, t + 0.17, 0.15, 0.07 * k, 0.03); // 呀
          tone(sfxBus, 'sine', 300, 230, t + 0.33, 0.08, 0.1 * k, 0.006);     // 合上的"咚"
          return 0.43;
        }
        if (kind === 'bubbler') {
          for (i = 0; i < 6; i++) {
            var f = 520 + i * 70 + Math.random() * 60;
            tone(sfxBus, 'sine', f, f * 1.45, t + i * 0.06, 0.045, 0.09 * k, 0.006);
          }
          return 0.42;
        }
        var id = opts && typeof opts === 'object' && typeof opts.id === 'string' ? opts.id : '';
        var h = 0;
        for (i = 0; i < id.length && i < 32; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
        var d = DECO_DING[h % DECO_DING.length];
        tone(sfxBus, 'sine', d, 0, t, 0.3, 0.11 * k, 0.004);
        tone(sfxBus, 'sine', d * 2, 0, t, 0.1, 0.02 * k, 0.004);
        return 0.32;
      }
    },

    // 家长门按住时的滴答：很轻
    gate: {
      gap: 0.08,
      make: function (t, k) {
        tone(sfxBus, 'sine', 1200, 0, t, 0.03, 0.05 * k, 0.002);
        return 0.04;
      }
    },

    // 一个泡泡一次包住多只：一连串上行的"啵啵啵"，count（2~5）只就是几声，越多越高。
    // 同一瞬间还会有 catch / star，所以每声都轻，并稍微错后一点起音
    multi: {
      gap: 0.3,
      make: function (t, k, opts) {
        var c = opts && typeof opts === 'object' ? opts.count : 2;
        if (typeof c !== 'number' || !isFinite(c)) c = 2;
        c = Math.max(2, Math.min(MULTI_LADDER.length, Math.round(c)));
        var st = t + 0.05, step = 0.075;
        for (var i = 0; i < c; i++) {
          var f = MULTI_LADDER[i];
          tone(sfxBus, 'sine', f * 0.6, f, st + i * step, 0.06, 0.15 * k, 0.006);
          tone(sfxBus, 'triangle', f, 0, st + i * step + 0.04, 0.09, 0.05 * k, 0.006);
        }
        var end = st + c * step;
        if (c >= 4) { // 四只以上：顶上再加一颗小闪光
          tone(sfxBus, 'sine', MULTI_LADDER[c - 1] * 2, 0, end, 0.22, 0.045 * k, 0.005);
          return 0.05 + c * step + 0.24;
        }
        return 0.05 + c * step + 0.1;
      }
    },

    // 生物聚到一起：四声很轻的"咕噜"。音量低于道具音，至少隔 1 秒
    gather: {
      gap: 1,
      make: function (t, k) {
        var g = [[260, 340], [230, 300], [290, 380], [250, 330]];
        for (var i = 0; i < g.length; i++) {
          tone(sfxBus, 'sine', g[i][0], g[i][1], t + i * 0.1 + (i % 2 ? 0.015 : 0), 0.06, 0.075 * k, 0.01);
        }
        return 0.4;
      }
    },

    // 事件开始的提示音：按 opts.kind 分派，各 kind 各自限流；kind 缺省 / 未知时静默
    event: {
      gap: 1,
      sub: function (opts) {
        var kind = opts && typeof opts === 'object' ? opts.kind : null;
        if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(EVENT_CUE, kind)) return null;
        return { id: kind, gap: 1 };
      },
      make: function (t, k, opts) {
        return EVENT_CUE[opts.kind](t, k);
      }
    },

    // 大鱼一口吞下小鱼：滑稽的"啊——呜"(上去再掉下来) + 肚子里"咕咚"一下
    gulp: {
      gap: 0.2,
      make: function (t, k) {
        tone(sfxBus, 'sine', 300, 520, t, 0.12, 0.17 * k, 0.015);
        tone(sfxBus, 'sine', 520, 140, t + 0.12, 0.1, 0.2 * k, 0.008);
        tone(sfxBus, 'sine', 150, 250, t + 0.25, 0.07, 0.18 * k, 0.008);
        return 0.34;
      }
    },

    // 捕食者扑空：很轻很短的"咔"
    chomp: {
      gap: 0.2,
      make: function (t, k) {
        noise(sfxBus, t, 0.03, 0.07 * k, 1800, 0, 1.5, 0.002);
        tone(sfxBus, 'triangle', 520, 360, t, 0.04, 0.06 * k, 0.003);
        return 0.07;
      }
    },

    // 小鱼从大鱼肚子里蹦出来："啵" + 开心的上行两个音。opts.index（第几条，从 0 起）越大音越高；
    // 没给 index 时，0.5 秒内连续触发自动逐条升高
    rescue: {
      gap: 0.1,
      make: function (t, k, opts) {
        var idx = opts && typeof opts === 'object' ? opts.index : undefined;
        if (typeof idx !== 'number' || !isFinite(idx)) {
          idx = t - rescueLast.time < 0.5 ? rescueLast.index + 1 : 0;
        }
        idx = Math.max(0, Math.min(RESCUE_LADDER.length - 1, Math.floor(idx)));
        rescueLast.time = t;
        rescueLast.index = idx;
        var f = RESCUE_LADDER[idx];
        tone(sfxBus, 'sine', f * 0.6, f, t, 0.06, 0.2 * k, 0.006);           // 啵
        tone(sfxBus, 'triangle', f, 0, t + 0.06, 0.1, 0.11 * k, 0.006);      // 上行
        tone(sfxBus, 'triangle', f * 1.5, 0, t + 0.15, 0.34, 0.11 * k, 0.006);
        tone(sfxBus, 'sine', f * 3, 0, t + 0.15, 0.12, 0.02 * k, 0.006);
        return 0.5;
      }
    },

    // 整群鱼都抓到：小型庆祝号角（约 1 秒）——三个快速上行的音 + 一个带和弦的长音 + 两颗闪光。
    // 比 cheer 隆重（有和弦、有低音），比 levelUp 轻（不到一半长，不压别的音效）
    schoolClear: {
      gap: 1,
      make: function (t, k) {
        var up = [N.G4, N.C5, N.E5];
        for (var i = 0; i < up.length; i++) {
          tone(sfxBus, 'triangle', up[i], 0, t + i * 0.085, 0.08, 0.19 * k, 0.012);
          tone(sfxBus, 'sine', up[i] / 2, 0, t + i * 0.085, 0.08, 0.08 * k, 0.012);
        }
        var d = t + 0.27;
        var chord = [N.C5, N.E5, N.G5];
        for (var j = 0; j < chord.length; j++) {
          tone(sfxBus, 'triangle', chord[j], 0, d, 0.7, 0.13 * k, 0.015);
        }
        tone(sfxBus, 'sine', N.C4, 0, d, 0.65, 0.16 * k, 0.02);
        tone(sfxBus, 'sine', N.E6, 0, d + 0.18, 0.25, 0.05 * k, 0.005);
        tone(sfxBus, 'sine', N.G6, 0, d + 0.3, 0.3, 0.05 * k, 0.005);
        return 1.0;
      }
    },

    // 生物的反应音：按 opts.kind 分派，各 kind 各自限流；kind 缺省 / 未知时静默
    react: {
      gap: 0.2,
      sub: function (opts) {
        var kind = opts && typeof opts === 'object' ? opts.kind : null;
        if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(REACT, kind)) return null;
        return { id: kind, gap: REACT[kind].gap };
      },
      make: function (t, k, opts) {
        return REACT[opts.kind].make(t, k, opts);
      }
    },

    // 贝壳被电麻时点屏幕："麻麻"的一小下——两个相差十几 Hz 的音形成嗡嗡的拍音。
    // 孩子可能狂点：很短、很轻，最小间隔 0.3 秒
    stunned: {
      gap: 0.3,
      make: function (t, k) {
        tone(sfxBus, 'triangle', 220, 0, t, 0.14, 0.08 * k, 0.015);
        tone(sfxBus, 'triangle', 236, 0, t, 0.14, 0.07 * k, 0.015);
        return 0.16;
      }
    },

    // 道具图标飞向贝壳/泡泡：很轻的"咻"。约 0.38 秒就收干净，0.5 秒后的 itemUse 进来时它已经没声了
    itemFly: {
      gap: 0.15,
      make: function (t, k) {
        noise(sfxBus, t, 0.34, 0.07 * k, 900, 3600, 1.1, 0.1);
        tone(sfxBus, 'sine', 520, 1250, t + 0.02, 0.3, 0.04 * k, 0.08);
        return 0.38;
      }
    },

    // 贝壳 / 泡泡升级（约 1.2 秒）：一串上行的魔法音阶 → 结实的"叮"（和弦 + 低音身体）→ 一颗闪光。
    // 比 itemDrop 隆重（有和弦、有低音），比 levelUp 轻（没有号角、不压别的音效）
    upgrade: {
      gap: 0.8,
      make: function (t, k) {
        var scale = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6, N.D6, N.E6];
        var step = 0.058;
        for (var i = 0; i < scale.length; i++) {
          var st = t + i * step;
          tone(sfxBus, i % 2 ? 'triangle' : 'sine', scale[i], 0, st, 0.16, 0.11 * k, 0.006);
          tone(sfxBus, 'sine', scale[i] * 2, 0, st, 0.08, 0.02 * k, 0.006);
        }
        var d = t + scale.length * step + 0.04; // ≈ 0.5 秒处落下"叮"
        tone(sfxBus, 'sine', N.C6, 0, d, 0.65, 0.12 * k, 0.004);
        tone(sfxBus, 'sine', N.E6, 0, d, 0.6, 0.08 * k, 0.004);
        tone(sfxBus, 'sine', N.G6, 0, d, 0.6, 0.07 * k, 0.004);
        tone(sfxBus, 'triangle', N.C5, 0, d, 0.4, 0.09 * k, 0.006);
        tone(sfxBus, 'sine', N.C4, 0, d, 0.35, 0.13 * k, 0.008);
        tone(sfxBus, 'sine', N.C7, 0, d + 0.2, 0.3, 0.04 * k, 0.005);
        return 1.2;
      }
    },

    // 生物在泡泡里挣扎：三下很轻的橡皮"吱扭"。挣扎期间约每 0.5 秒响一次，所以要轻、短
    struggle: {
      gap: 0.3,
      make: function (t, k) {
        tone(sfxBus, 'sine', 600, 790, t, 0.06, 0.09 * k, 0.008);
        tone(sfxBus, 'sine', 720, 560, t + 0.075, 0.06, 0.08 * k, 0.008);
        tone(sfxBus, 'sine', 640, 830, t + 0.15, 0.07, 0.09 * k, 0.008);
        return 0.24;
      }
    },

    // 加固泡泡成功：一点"咔"+ 结实饱满的"啵"，带低八度的身体感；progress 越大音越高
    secure: {
      gap: 0.07,
      make: function (t, k, opts) {
        var p = clamp01(opts && typeof opts === 'object' ? opts.progress : 0);
        var f = SECURE_LADDER[Math.round(p * (SECURE_LADDER.length - 1))];
        noise(sfxBus, t, 0.025, 0.07 * k, 2600, 0, 1.2, 0.002);            // 咔
        tone(sfxBus, 'sine', f * 0.5, f, t + 0.01, 0.07, 0.26 * k, 0.006);  // 啵
        tone(sfxBus, 'triangle', f, 0, t + 0.06, 0.16, 0.15 * k, 0.006);
        tone(sfxBus, 'sine', f * 0.5, 0, t + 0.06, 0.14, 0.12 * k, 0.006);  // 身体
        if (p >= 1) {
          tone(sfxBus, 'sine', f * 2, 0, t + 0.12, 0.25, 0.07 * k, 0.005); // 全部加固好：小闪光
          return 0.4;
        }
        return 0.24;
      }
    },

    // 泡泡被刺破、生物溜走："啵"一声破掉 → 滑稽的滑哨往下溜 → 末尾调皮地往上"哟"一下。
    // 不用低沉的错误音；结尾上翘，听起来是好笑而不是挫败
    escape: {
      gap: 0.25,
      make: function (t, k) {
        noise(sfxBus, t, 0.05, 0.09 * k, 2200, 3200, 0.8, 0.004);
        tone(sfxBus, 'sine', 800, 1300, t, 0.045, 0.16 * k, 0.004);
        tone(sfxBus, 'sine', 1150, 420, t + 0.06, 0.3, 0.15 * k, 0.02);
        tone(sfxBus, 'sine', 2300, 840, t + 0.06, 0.3, 0.025 * k, 0.02);
        tone(sfxBus, 'triangle', 390, 620, t + 0.4, 0.13, 0.13 * k, 0.01);
        return 0.56;
      }
    },

    // 过关号角（约 2.2 秒）：号角上行 → 下属-属-主的收束和弦（"升级"感）→ 闪光。
    // 它常紧跟在 bigCatch / rare 后面：自己走 fanfareBus，并把其他音效临时压到 35%，起音延后 0.12 秒，不糊成一片
    levelUp: {
      gap: 1.5,
      make: function (t, k) {
        var out = fanfareBus;
        var total = 2.25;
        try {
          var g = sfxDip.gain;
          g.cancelScheduledValues(t);
          g.setTargetAtTime(0.35, t, 0.04);
          g.setTargetAtTime(1, t + total - 0.35, 0.15);
        } catch (e) { /* 压不了就算了 */ }

        var t0 = t + 0.12;
        var horn = function (freqs, st, d, v) {
          for (var j = 0; j < freqs.length; j++) {
            tone(out, 'triangle', freqs[j], 0, st, d, v * k, 0.018);
            tone(out, 'sine', freqs[j] / 2, 0, st, d, v * 0.45 * k, 0.018);
          }
        };
        // 1) 号角上行："哒哒 哒— 哒 哒——"
        horn([N.G4], t0, 0.08, 0.2);
        horn([N.G4], t0 + 0.1, 0.08, 0.2);
        horn([N.C5], t0 + 0.2, 0.2, 0.2);
        horn([N.E5], t0 + 0.42, 0.13, 0.2);
        horn([N.G5], t0 + 0.57, 0.3, 0.2);
        // 2) 收束：F → G → 高位 C
        horn([349.23, N.A4, N.C5], t0 + 0.9, 0.16, 0.11);
        horn([N.G4, 493.88, N.D5], t0 + 1.08, 0.16, 0.11);
        horn([N.C5, N.E5, N.G5, N.C6], t0 + 1.26, 0.8, 0.11);
        tone(out, 'sine', N.C4, 0, t0 + 1.26, 0.8, 0.14 * k, 0.03);
        tone(out, 'sine', N.C4 / 2, 0, t0 + 1.26, 0.8, 0.12 * k, 0.03);
        // 3) 闪光
        var tw = [[N.E6, 1.42], [N.G6, 1.52], [N.C7, 1.62]];
        for (var i = 0; i < tw.length; i++) {
          tone(out, 'sine', tw[i][0], 0, t0 + tw[i][1], 0.28, 0.055 * k, 0.005);
        }
        tone(out, 'sine', N.G6, 0, t0 + 1.74, 0.36, 0.04 * k, 0.01);
        tone(out, 'sine', N.C7, 0, t0 + 1.74, 0.36, 0.03 * k, 0.01);
        return total;
      }
    },

    // 道具爆出：清脆的"叮铃"上行，三个音 + 一点铃铛颤音。
    // 故意只用很少的声部、音量也轻：它常和 bigCatch / rare 同时响，不能糊成一片
    itemDrop: {
      gap: 0.3,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.G5, 0, t, 0.16, 0.13 * k, 0.004);
        tone(sfxBus, 'sine', N.D6, 0, t + 0.09, 0.2, 0.13 * k, 0.004);
        // 最后一个音：两个差 7Hz 的正弦 → 铃铛般的轻微颤动
        tone(sfxBus, 'sine', N.G6, 0, t + 0.18, 0.42, 0.1 * k, 0.004);
        tone(sfxBus, 'sine', N.G6 + 7, 0, t + 0.18, 0.42, 0.07 * k, 0.004);
        tone(sfxBus, 'sine', N.G6 * 2, 0, t + 0.18, 0.1, 0.02 * k, 0.004);
        return 0.62;
      }
    },

    // 使用道具：按 opts.id 选各自的音；缺省 / 未知 id 用通用魔法音
    itemUse: {
      gap: 0.15,
      make: function (t, k, opts) {
        var id = opts && typeof opts === 'object' ? opts.id : null;
        if (typeof id === 'string' && Object.prototype.hasOwnProperty.call(ITEM_USE, id)) {
          return ITEM_USE[id](t, k);
        }
        return itemUseGeneric(t, k);
      }
    },

    // 持续型道具结束：两个轻轻往下落的音，像"拜拜"
    effectEnd: {
      gap: 0.1,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.E5, 0, t, 0.2, 0.12 * k, 0.02);
        tone(sfxBus, 'sine', N.C5, 0, t + 0.13, 0.26, 0.11 * k, 0.02);
        return 0.41;
      }
    },

    // 轻柔的界面点击：短促的小木琴一点
    tap: {
      gap: 0.04,
      make: function (t, k) {
        tone(sfxBus, 'triangle', 700, 620, t, 0.07, 0.2 * k, 0.004);
        return 0.09;
      }
    },

    // 吐泡泡"啵"：音高上滑
    shoot: {
      gap: 0.06,
      make: function (t, k) {
        var j = 1 + (Math.random() * 2 - 1) * 0.03; // v14：每次 ±3% 音高，连发不呆板
        tone(sfxBus, 'sine', 260 * j, 760 * j, t, 0.13, 0.32 * k, 0.01);
        tone(sfxBus, 'sine', 520 * j, 1300 * j, t, 0.09, 0.06 * k, 0.01);
        return 0.15;
      }
    },

    // 抓到小鱼：欢快的三音上行 do-mi-sol
    catch: {
      gap: 0.08,
      make: function (t, k, opts) {
        // v14：combo（0~4）让根音沿五声音阶 C D E G A 逐级上行；0 = 原来的 do-mi-sol
        var r = pentaShift(opts && typeof opts === 'object' ? opts.combo : 0);
        var notes = [N.C5 * r, N.E5 * r, N.G5 * r];
        for (var i = 0; i < notes.length; i++) {
          var st = t + i * 0.085;
          var d = i === notes.length - 1 ? 0.28 : 0.14;
          tone(sfxBus, 'triangle', notes[i], 0, st, d, 0.22 * k, 0.008);
          tone(sfxBus, 'sine', notes[i] * 2, 0, st, d * 0.7, 0.05 * k, 0.008);
        }
        return 0.47;
      }
    },

    // 泡泡没包到鱼：温柔的"噗"一下 + 一颗小水珠音，不带下行/失败感
    pop: {
      gap: 0.06,
      make: function (t, k) {
        noise(sfxBus, t, 0.07, 0.1 * k, 1800, 2600, 0.8, 0.006);
        tone(sfxBus, 'sine', 480, 820, t, 0.07, 0.14 * k, 0.006);
        tone(sfxBus, 'sine', N.E6, 0, t + 0.05, 0.14, 0.05 * k, 0.01);
        return 0.21;
      }
    },

    // 得到星星：清脆的"叮"
    // v14：step（0~4）沿五声音阶 E G A C D 逐级上行。星星会一颗颗落袋、0.1 秒内可能连响好几次：
    //   - 过密的不丢弃，往后排成间隔 0.07 秒的一串（最多排 0.36 秒，即一口气最多 6 颗，再多的丢弃）
    //   - 连响时（前一颗还在响，或 step > 0）每颗的余音缩短、叠加衰减放缓 → 清楚的"叮叮叮"而不是一片
    //   - 越高的音越轻，只有最低一级带高八度泛音，避免发尖
    star: {
      gap: 0.07,
      defer: 0.36,
      duck: 0.2,
      make: function (t, k, opts, active) {
        var step = ladderIndex(opts && typeof opts === 'object' ? opts.step : 0);
        var f = N.E6 * Math.pow(2, STAR_SEMIS[step] / 12);
        var run = step > 0 || active > 0;            // 正在连响
        var v = k * (1 - step * 0.05);
        var d1 = run ? 0.24 : 0.45, d2 = run ? 0.2 : 0.4;
        tone(sfxBus, 'sine', f, 0, t, d1, 0.2 * v, 0.004);
        if (step === 0) tone(sfxBus, 'sine', f * 2, 0, t, run ? 0.1 : 0.2, 0.04 * v, 0.004);
        tone(sfxBus, 'sine', f * 1.1892, 0, t + 0.07, d2, (run ? 0.06 : 0.1) * v, 0.004); // 上方小三度
        return run ? 0.3 : 0.5;
      }
    },

    // v14：泡泡满额时点击——软软的一声"噗"。微微上扬、很轻，不是报错音
    full: {
      gap: 0.25,
      make: function (t, k) {
        tone(sfxBus, 'sine', 215, 265, t, 0.1, 0.11 * k, 0.02);
        tone(sfxBus, 'triangle', 430, 520, t, 0.07, 0.03 * k, 0.02);
        noise(sfxBus, t, 0.07, 0.035 * k, 600, 450, 0.8, 0.02);
        return 0.12;
      }
    },

    // v14：点破空泡泡——清脆的"啵"，像敲小木琴：pitch（0~1）量化到一个八度的五声音阶 C5~C6
    poke: {
      gap: 0.05,
      duck: 0.4,
      make: function (t, k, opts) {
        var p = clamp01(opts && typeof opts === 'object' ? opts.pitch : 0.5);
        if (!opts || typeof opts !== 'object' || typeof opts.pitch !== 'number' || !isFinite(opts.pitch)) p = 0.5;
        var f = POKE_LADDER[Math.round(p * (POKE_LADDER.length - 1))];
        tone(sfxBus, 'sine', f * 0.8, f, t, 0.02, 0.12 * k, 0.003);   // 啵
        tone(sfxBus, 'sine', f, 0, t + 0.015, 0.17, 0.2 * k, 0.003);  // 木琴主音：衰减快
        tone(sfxBus, 'sine', f * 4, 0, t + 0.015, 0.035, 0.03 * k, 0.002); // 敲击的"木头"泛音
        return 0.2;
      }
    },

    // v14：闪亮朋友出现 / 被抓——轻柔的三颗闪光，慢起音，带一点颤动
    shiny: {
      gap: 0.4,
      make: function (t, k) {
        var f = [N.E6, N.G6, N.C7];
        for (var i = 0; i < f.length; i++) {
          tone(sfxBus, 'sine', f[i], 0, t + i * 0.1, 0.45, 0.06 * k, 0.03);
          tone(sfxBus, 'sine', f[i] + 5, 0, t + i * 0.1, 0.45, 0.035 * k, 0.03);
        }
        return 0.68;
      }
    },

    // 稀有彩虹鱼：华丽的上行琶音 + 尾部闪光和弦
    rare: {
      gap: 0.5,
      make: function (t, k) {
        var notes = [N.C5, N.E5, N.G5, N.A5, N.C6, N.D6, N.E6, N.G6];
        var step = 0.07;
        for (var i = 0; i < notes.length; i++) {
          var st = t + i * step;
          tone(sfxBus, 'triangle', notes[i], 0, st, 0.3, 0.15 * k, 0.006);
          tone(sfxBus, 'sine', notes[i] * 2, 0, st, 0.18, 0.03 * k, 0.006);
        }
        var ce = t + notes.length * step + 0.02;
        tone(sfxBus, 'sine', N.C6, 0, ce, 0.8, 0.1 * k, 0.02);
        tone(sfxBus, 'sine', N.E6, 0, ce, 0.8, 0.08 * k, 0.02);
        tone(sfxBus, 'sine', N.G6, 0, ce, 0.8, 0.06 * k, 0.02);
        return notes.length * step + 0.85;
      }
    },

    // 里程碑庆祝：小号角式"哒哒哒-哒—哒——"
    cheer: {
      gap: 1.0,
      make: function (t, k) {
        // [频率, 开始, 时长]
        var seq = [
          [N.C5, 0.00, 0.11],
          [N.C5, 0.13, 0.11],
          [N.C5, 0.26, 0.11],
          [N.E5, 0.39, 0.24],
          [N.G5, 0.66, 0.2],
          [N.C6, 0.88, 0.75]
        ];
        for (var i = 0; i < seq.length; i++) {
          var f = seq[i][0], st = t + seq[i][1], d = seq[i][2];
          tone(sfxBus, 'triangle', f, 0, st, d, 0.2 * k, 0.015);
          tone(sfxBus, 'sine', f / 2, 0, st, d, 0.1 * k, 0.015);
        }
        // 结尾和弦托底
        tone(sfxBus, 'sine', N.E5, 0, t + 0.88, 0.75, 0.09 * k, 0.03);
        tone(sfxBus, 'sine', N.G5, 0, t + 0.88, 0.75, 0.09 * k, 0.03);
        // 两颗小闪光
        tone(sfxBus, 'sine', N.E6, 0, t + 1.05, 0.3, 0.05 * k, 0.005);
        tone(sfxBus, 'sine', N.G6, 0, t + 1.2, 0.35, 0.05 * k, 0.005);
        return 1.65;
      }
    },

    // 泡泡融合："咕噜"上滑 + 一个随 progress 沿五声音阶升高的音
    merge: {
      gap: 0.07,
      make: function (t, k, opts) {
        var p = clamp01(opts && typeof opts === 'object' ? opts.progress : 0);
        var last = MERGE_LADDER.length - 1;
        var idx = Math.round(p * last);
        var f = MERGE_LADDER[idx];

        // 咕噜：低处滑到目标音
        tone(sfxBus, 'sine', f * 0.55, f, t, 0.11, 0.26 * k, 0.012);
        // 落在音阶上的"啵"
        tone(sfxBus, 'triangle', f, 0, t + 0.05, 0.22, 0.16 * k, 0.01);
        tone(sfxBus, 'sine', f * 2, 0, t + 0.05, 0.12, 0.03 * k, 0.01);

        if (p >= 1) {
          // 融合完成：补一个高八度的小闪光，把话"说完"
          tone(sfxBus, 'sine', f * 2, 0, t + 0.13, 0.3, 0.08 * k, 0.006);
          return 0.45;
        }
        if (p >= 0.6) {
          // 快满了：再往上"问"一声并悬在那里，越接近越明显 —— 期待感
          var a = 0.5 + (p - 0.6) / 0.4 * 0.5; // 0.5~1
          var up = MERGE_LADDER[Math.min(last, idx + 1)];
          tone(sfxBus, 'sine', f, up, t + 0.15, 0.1, 0.12 * a * k, 0.015);
          tone(sfxBus, 'sine', up, up * 1.03, t + 0.25, 0.3, 0.1 * a * k, 0.03);
          return 0.57;
        }
        return 0.29;
      }
    },

    // 捕获大家伙：上行琶音 → 号角式和弦"哒-哒 哒——" → 结尾高音闪光（约 2.2 秒）
    bigCatch: {
      gap: 1.5,
      make: function (t, k) {
        var i;
        // 1) 低音铺底，慢慢鼓起来
        tone(sfxBus, 'sine', N.C4 / 2, 0, t, 0.6, 0.16 * k, 0.15);
        tone(sfxBus, 'sine', N.G3, 0, t, 0.6, 0.1 * k, 0.15);

        // 2) 上行琶音
        var arp = [N.G4, N.C5, N.E5, N.G5, N.A5, N.C6, N.E6];
        var step = 0.07;
        for (i = 0; i < arp.length; i++) {
          var st = t + i * step;
          tone(sfxBus, 'triangle', arp[i], 0, st, 0.3, 0.14 * k, 0.006);
          tone(sfxBus, 'sine', arp[i] * 2, 0, st, 0.16, 0.025 * k, 0.006);
        }

        // 3) 号角式和弦：两个短的(A 小调色彩) + 一个明亮的长 C 大和弦
        var horn = function (freqs, st, d, v) {
          for (var j = 0; j < freqs.length; j++) {
            tone(sfxBus, 'triangle', freqs[j], 0, st, d, v * k, 0.02);
            tone(sfxBus, 'sine', freqs[j] / 2, 0, st, d, v * 0.45 * k, 0.02);
          }
        };
        horn([N.A4, N.C5, N.E5], t + 0.56, 0.12, 0.11);
        horn([N.A4, N.D5, N.G5], t + 0.72, 0.12, 0.11);
        horn([N.C5, N.E5, N.G5, N.C6], t + 0.9, 1.0, 0.11);
        tone(sfxBus, 'sine', N.C4, 0, t + 0.9, 1.0, 0.14 * k, 0.03);
        tone(sfxBus, 'sine', N.G3, 0, t + 0.9, 1.0, 0.08 * k, 0.03);

        // 4) 结尾闪亮的高音点缀
        var tw = [[N.E6, 1.3], [N.G6, 1.42], [N.E6, 1.54], [N.C7, 1.66]];
        for (i = 0; i < tw.length; i++) {
          tone(sfxBus, 'sine', tw[i][0], 0, t + tw[i][1], 0.3, 0.055 * k, 0.005);
        }
        tone(sfxBus, 'sine', N.G6, 0, t + 1.8, 0.45, 0.04 * k, 0.01);
        tone(sfxBus, 'sine', N.C7, 0, t + 1.8, 0.45, 0.03 * k, 0.01);
        return 2.25;
      }
    },

    // 翻页：柔和的"唰"
    page: {
      gap: 0.15,
      make: function (t, k) {
        noise(sfxBus, t, 0.2, 0.16 * k, 700, 2800, 0.9, 0.05);
        tone(sfxBus, 'sine', 440, 660, t + 0.02, 0.12, 0.05 * k, 0.02);
        return 0.24;
      }
    }
  };

  // 契约 v13 里写的是 play('item', { id })，v7 起的名字是 'itemUse'：两个名字都认，是同一个音效
  SFX.item = SFX.itemUse;

  // 每个音效名的触发记录：{ last: 上次触发时间, ends: [仍在发声的结束时间...] }
  var sfxState = {};

  function canScheduleNow() {
    if (!ctx || pageHidden) return false;
    if (ctx.state === 'running') return true;
    // 刚在手势里 unlock、resume 还没完成的一瞬间：允许排音，恢复后即刻播放
    return nowMs() - lastUnlockAt < 400;
  }

  function playSfx(name, opts) {
    if (muted || !vol.sfx || typeof name !== 'string') return;
    if (!Object.prototype.hasOwnProperty.call(SFX, name)) return;
    if (!canScheduleNow()) return;

    var def = SFX[name];
    var now = ctx.currentTime;

    // 有"子类"的音效（react 按 kind）各自限流；sub 返回 null 表示这次不出声
    var stKey = name, gap = def.gap;
    if (def.sub) {
      var sub = def.sub(opts);
      if (!sub) return;
      stKey = name + ':' + sub.id;
      gap = sub.gap;
    }
    var st = sfxState[stKey] || (sfxState[stKey] = { last: -1e9, ends: [] });

    // 1) 同名（同子类）音效的最小间隔：过密的触发直接丢弃。
    //    有 defer 的音效（star）改为往后排到"上一份 + gap"，排队最多 defer 秒，这样一帧里落袋的几颗星
    //    会变成一串等间隔的叮叮叮，而不是被吞掉
    var at = now;
    if (now - st.last < gap) {
      if (!def.defer || st.last + gap - now > def.defer) return;
      at = st.last + gap;
    }

    // 2) 同名音效仍在发声的越多，新的一份越轻，避免越叠越响（duck 越小衰减越缓，默认 0.8）
    var active = 0, alive = [];
    for (var i = 0; i < st.ends.length; i++) {
      if (st.ends[i] > at) { active++; alive.push(st.ends[i]); }
    }
    var k = 1 / (1 + active * (def.duck === undefined ? 0.8 : def.duck));

    var dur = def.make(at + 0.005, k, opts, active);
    alive.push(at + dur);
    st.ends = alive;
    st.last = at;
  }

  /* ───────────── 背景音乐 ─────────────
   * 原创 C 大调五声音阶小旋律（C D E G A），8 小节 4/4，八分音符为一步，循环播放。
   * 数字为 MIDI 音高，0 为休止。
   */

  var STEP = 0.36;                 // 一个八分音符的秒数（约 83 BPM）
  var LOOKAHEAD = 0.4;             // 预排窗口(秒)
  var TICK_MS = 80;                // 调度器轮询间隔

  var MELODY = [
    64, 0, 67, 69, 67, 0, 64, 0,   // 1
    62, 0, 64, 0, 60, 0, 0, 0,     // 2
    62, 64, 67, 0, 72, 0, 69, 0,   // 3
    67, 0, 0, 64, 67, 0, 0, 0,     // 4
    72, 0, 69, 67, 69, 0, 72, 0,   // 5
    74, 0, 72, 0, 69, 0, 0, 0,     // 6
    67, 69, 72, 0, 69, 0, 67, 64,  // 7
    62, 0, 64, 0, 60, 0, 0, 0      // 8
  ];
  // 每小节两个低音（每 4 步一个）
  var BASS = [
    48, 55, 45, 52, 48, 55, 43, 50,
    45, 52, 50, 57, 48, 55, 43, 48
  ];

  var musicWanted = false;   // 调用方是否希望音乐在播
  var musicTimer = null;
  var musicStep = 0;
  var musicNextTime = 0;
  var musicGain = null;      // 本次播放会话的增益节点（停止时淡出并丢弃）

  /*
   * 音乐情绪（v12）：setMood('calm' | 'party' | 'hunt')。旋律不变，只改速度并加一层很轻的打击感，
   * 下一个音符起生效（最多滞后一个预排窗口，约 0.4 秒）。
   *   party  快约 12%，每个八分音符一下沙锤，二、四拍一下小木鱼
   *   hunt   快约 6%，每拍一下"踮脚尖"的短拨弦（高低交替）——俏皮，不阴森
   */
  var MOODS = { calm: 1, party: 0.88, hunt: 0.94 }; // 值 = 每步时长的倍率
  var musicMood = 'calm';

  /*
   * 季节音色（v17）：setSeason(id)。不改旋律、速度和主旋律音量，只在主旋律上叠一层很轻的点缀
   * （每个点缀音的音量不超过主旋律音符的三成），下一个音符起生效。未知 id 恢复默认（没有点缀）。
   *   winter   每小节第二、四拍一下轻柔的小铃铛
   *   spring   旋律音上方高八度跟一支慢起音的"笛子"
   *   summer   旋律音上叠一下短促的木琴敲击
   *   autumn   旋律音下方低八度跟一下温暖的拨弦
   *   newyear  节庆：每拍一下小鼓点，后半拍一下小镲似的高音
   *   kidsday  节庆：后半拍蹦蹦跳跳的小钟琴（'party' 同它）
   * 摇篮曲走另一套排音函数，不受影响；与 setMood / setIntensity 的层互相独立，可以同时存在。
   */
  var SEASON_LAYERS = { winter: 1, spring: 1, summer: 1, autumn: 1, newyear: 1, kidsday: 1, party: 1 };
  var musicSeason = null;
  var KIDS_SPARKLE = [N.C6, N.E6, N.G6, N.E6];

  function scheduleSeasonLayer(step, t, stepDur, melodyFreq) {
    switch (musicSeason) {
      case 'winter':
        if (step % 4 === 2) {
          tone(musicGain, 'sine', step % 8 === 2 ? N.C7 : N.G6, 0, t, 0.22, 0.1, 0.003);
          tone(musicGain, 'sine', (step % 8 === 2 ? N.C7 : N.G6) * 1.5, 0, t, 0.08, 0.03, 0.003);
          noise(musicGain, t, 0.05, 0.08, 6500, 0, 3, 0.004);
        }
        break;
      case 'spring':
        if (melodyFreq) {
          tone(musicGain, 'sine', melodyFreq * 2, 0, t + 0.02, stepDur * 1.8, 0.13, 0.07);
          noise(musicGain, t + 0.02, 0.09, 0.03, 2800, 0, 1.5, 0.03); // 一点气声
        }
        break;
      case 'summer':
        if (melodyFreq) {
          tone(musicGain, 'triangle', melodyFreq, 0, t, 0.13, 0.15, 0.003);
          tone(musicGain, 'sine', melodyFreq * 4, 0, t, 0.03, 0.04, 0.002);
        }
        break;
      case 'autumn':
        if (melodyFreq) {
          tone(musicGain, 'triangle', melodyFreq / 2, 0, t, 0.55, 0.15, 0.004);
        }
        break;
      case 'newyear':
        if (step % 2 === 0) tone(musicGain, 'sine', 210, 150, t, 0.08, 0.15, 0.004);
        else tone(musicGain, 'sine', N.G6, 0, t, 0.05, 0.07, 0.003);
        break;
      case 'kidsday':
      case 'party':
        if (step % 2 === 1) {
          tone(musicGain, 'sine', KIDS_SPARKLE[((step - 1) / 2) % KIDS_SPARKLE.length], 0, t, 0.16, 0.09, 0.003);
        }
        break;
      default:
        break;
    }
  }

  /*
   * 音乐强度（v14）：setIntensity(0~1)。命中密集时淡入一个铃片对位声部——只在主旋律休止的空当里
   * 轻轻应答，高一个八度、同一五声音阶，最响也不到主旋律的一半；强度每步最多变 0.06，约 6 秒淡入淡出。
   */
  var COUNTER = [
    0, 76, 0, 0, 0, 79, 0, 76,
    0, 74, 0, 72, 0, 76, 79, 0,
    0, 0, 0, 79, 0, 81, 0, 79,
    0, 76, 79, 0, 0, 81, 79, 0,
    0, 84, 0, 0, 0, 81, 0, 79,
    0, 81, 0, 79, 0, 76, 79, 0,
    0, 0, 0, 84, 0, 81, 0, 0,
    0, 79, 0, 76, 0, 72, 76, 0
  ];
  var intensityTarget = 0;   // setIntensity 给的目标
  var intensityNow = 0;      // 实际用的值，逐步靠近目标

  function scheduleMusicStep(step, t) {
    var stepDur = STEP * MOODS[musicMood];
    var m = MELODY[step % MELODY.length];
    if (m) {
      var f = midiToFreq(m);
      // 像小音乐盒：正弦主音 + 很轻的高八度
      tone(musicGain, 'sine', f, 0, t, stepDur * 2.6, 0.5, 0.02);
      tone(musicGain, 'sine', f * 2, 0, t, stepDur * 1.2, 0.07, 0.02);
    }
    if (step % 4 === 0) {
      var b = BASS[(step / 4) % BASS.length];
      if (b) tone(musicGain, 'triangle', midiToFreq(b), 0, t, stepDur * 3.8, 0.28, 0.05);
    }
    // 季节点缀
    if (musicSeason) scheduleSeasonLayer(step, t, stepDur, m ? midiToFreq(m) : 0);

    // 铃片对位声部
    if (intensityNow < intensityTarget) intensityNow = Math.min(intensityTarget, intensityNow + 0.06);
    else if (intensityNow > intensityTarget) intensityNow = Math.max(intensityTarget, intensityNow - 0.06);
    var c = COUNTER[step % COUNTER.length];
    if (c && intensityNow > 0.03) {
      var cf = midiToFreq(c);
      tone(musicGain, 'sine', cf, 0, t, stepDur * 1.6, 0.22 * intensityNow, 0.006);
      tone(musicGain, 'sine', cf * 3, 0, t, 0.08, 0.03 * intensityNow, 0.004); // 铃片的一点金属光
    }
    if (musicMood === 'party') {
      noise(musicGain, t, 0.05, step % 2 ? 0.2 : 0.12, 5200, 0, 2, 0.004);            // 沙锤，弱拍略重
      if (step % 4 === 2) tone(musicGain, 'sine', 880, 0, t, 0.06, 0.22, 0.003);      // 小木鱼
    } else if (musicMood === 'hunt') {
      if (step % 2 === 0) {
        tone(musicGain, 'triangle', step % 4 === 0 ? 196 : 293.66, 0, t, 0.09, 0.3, 0.004); // 踮脚尖
      }
    }
  }

  /*
   * 摇篮曲（v15）：startLullaby() / stopLullaby()。原创的 3/4 拍五声音阶小曲，约 66 BPM，8 小节循环（约 22 秒）。
   * 它"替代"背景音乐：开着的时候调度器排它而不是主旋律（情绪层、铃片层都不加）；
   * 关掉后如果调用方原本要音乐（musicWanted），主旋律淡入接上。受 music 开关、总静音、页面隐藏控制。
   */
  var LULL_STEP = 0.4545;          // 一个八分音符（66 BPM）
  var LULL_MELODY = [
    67, 0, 64, 0, 67, 0,
    69, 0, 0, 0, 67, 0,
    64, 0, 62, 0, 64, 0,
    60, 0, 0, 0, 0, 0,
    62, 0, 64, 0, 67, 0,
    69, 0, 0, 0, 72, 0,
    69, 0, 67, 0, 64, 0,
    62, 0, 60, 0, 0, 0
  ];
  var LULL_BASS = [[48, 55], [45, 52], [48, 55], [48, 55], [43, 50], [45, 52], [48, 55], [48, 55]]; // 每小节：根音 + 第三拍的五度
  var lullabyOn = false;
  var lullStep = 0;
  var musicGainMode = null;        // 当前这份 musicGain 在放什么：'main' | 'lullaby'

  function scheduleLullabyStep(step, t) {
    var m = LULL_MELODY[step % LULL_MELODY.length];
    if (m) {
      var f = midiToFreq(m);
      tone(musicGain, 'sine', f, 0, t, LULL_STEP * 3.6, 0.42, 0.06);       // 慢起音、长余音
      tone(musicGain, 'sine', f * 2, 0, t, LULL_STEP * 1.5, 0.035, 0.06);
    }
    var beat = step % 6;
    if (beat === 0 || beat === 4) {
      var b = LULL_BASS[Math.floor(step / 6) % LULL_BASS.length][beat === 0 ? 0 : 1];
      tone(musicGain, 'sine', midiToFreq(b), 0, t, LULL_STEP * (beat === 0 ? 5 : 2.2), beat === 0 ? 0.3 : 0.16, 0.08);
      if (beat === 0) tone(musicGain, 'triangle', midiToFreq(b + 12), 0, t, LULL_STEP * 3, 0.06, 0.08);
    }
  }

  // 现在该放什么：摇篮曲优先；都不要时为 null
  function musicMode() {
    return lullabyOn ? 'lullaby' : (musicWanted ? 'main' : null);
  }

  function musicTick() {
    try {
      var mode = musicMode();
      if (!mode || muted || !vol.music || pageHidden) return;
      if (!ctx || ctx.state !== 'running') return;

      var now = ctx.currentTime;

      // 主旋律 ↔ 摇篮曲切换：旧的淡出，新的另起一份淡入
      if (musicGain && musicGainMode !== mode) dropMusicGain();

      if (!musicGain) {
        musicGain = ctx.createGain();
        musicGain.gain.setValueAtTime(0, now);
        musicGain.gain.linearRampToValueAtTime(1, now + (mode === 'lullaby' ? 1.5 : 0.8)); // 淡入
        musicGain.connect(musicBus);
        musicGainMode = mode;
        musicNextTime = now + (mode === 'lullaby' ? 0.3 : 0.08);
        if (mode === 'lullaby') lullStep = 0;
      }

      // 被挂起/静音/定时器卡顿后：从"现在"接着排，不补排过期音符
      if (musicNextTime < now + 0.02) musicNextTime = now + 0.08;

      var guard = 0;
      while (musicNextTime < now + LOOKAHEAD && guard++ < 16) {
        if (mode === 'lullaby') {
          scheduleLullabyStep(lullStep, musicNextTime);
          lullStep = (lullStep + 1) % LULL_MELODY.length;
          musicNextTime += LULL_STEP;
        } else {
          scheduleMusicStep(musicStep, musicNextTime);
          musicStep = (musicStep + 1) % MELODY.length;
          musicNextTime += STEP * MOODS[musicMood];
        }
      }
    } catch (e) { /* 绝不向外抛 */ }
  }

  function startMusicTimer() {
    if (musicTimer !== null) return;
    musicTimer = setInterval(musicTick, TICK_MS);
    musicTick();
  }

  function stopMusicTimer() {
    if (musicTimer !== null) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  // 根据当前状态决定调度器开/关
  function syncMusicTimer() {
    if (musicMode() && !muted && vol.music && !pageHidden) startMusicTimer();
    else stopMusicTimer();
  }

  function dropMusicGain() {
    var g = musicGain;
    musicGain = null;
    if (!g || !ctx) return;
    try {
      var t = ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, 0.04); // 约 0.2s 淡出
    } catch (e) { /* ignore */ }
    // 淡出后断开：已预排的音符落在断开的节点上，自然结束
    setTimeout(function () {
      try { g.disconnect(); } catch (e) { /* ignore */ }
    }, 400);
  }

  /* ───────────── 语音播报 ─────────────
   * say(key, { priority, delay })：播放 Game.VOICE_DATA[key] 里预先合成好的 MP3。
   *   key 不做解析，三类：生物 id（捕获播报）/ 'intro.'+id（自我介绍）/ 'ui.*'（界面语音）
   *   Game.VOICE_DATA / VOICE_TEXT 每次现取（i18n 切换语言时会改指向），缓存键 = 语言 + '|' + key
   *   - base64 → ArrayBuffer → decodeAudioData，懒解码并按"语言|key"缓存；
   *     unlock 后空闲时分批预解码捕获播报和 ui.*，较长的 intro.* 留到首次点击时再解
   *   - 同一时刻只有一条在说
   *   - priority 0（捕获播报）：正在说时只占"等待位"，只保留最新的一条，等太久就丢弃
   *   - priority 1（图鉴点击/大家伙/新朋友）：立即柔和打断当前任何一条，包括上一条 priority 1
   *   - 没有数据/解码失败 → speechSynthesis 朗读 Game.VOICE_TEXT[key]（没有则按生物 id 拼）；都没有 → 静默
   * stopVoice()：柔和停止当前语音并清空排队
   */

  var VOICE_DEDUPE_MS = 400;     // 同一 id 在这段时间内重复请求只播一次
  var VOICE_QUEUE_MAX_MS = 1200; // 等待位里的播报最多等这么久
  var VOICE_FADE_TC = 0.025;     // 打断/停止时淡出的时间常数（约 80ms 淡完）
  var VOICE_DECODE_TIMEOUT_MS = 5000;
  var DUCK_RELEASE_MS = 280;     // 说完后隔一小会儿再恢复音量，连续播报之间不抽动

  // 缓存的 AudioBuffer 段数上限。常驻的是"当前语言里除 intro.* 以外的全部"（捕获播报 / ui.* / item.* / req.* / num.*，v17 为 102 段）；
  // 超限时先淘汰最久未用的其他语言缓存，再淘汰最久未用的当前语言 intro.*。
  // 150 = 当前语言全部 139 段（含 37 段介绍）都放得下，还剩 11 段余量给刚切走的语言。
  var VOICE_CACHE_MAX = 150;

  // 以下几张表的键都是 ck = 语言 + '|' + key（同一个 key 在 zh / en 下是不同的音频）
  var voiceCache = {};       // ck → AudioBuffer
  var voiceUsed = {};        // ck → 最近一次使用的序号（淘汰用）
  var voiceUseTick = 0;
  var voiceCacheCount = 0;
  var voicePending = {};     // ck → [回调...]（正在解码）
  var voiceFailed = {};      // ck → true（解码失败，不再重试）
  var voiceLastSay = {};     // ck → 上次请求的墙上时间(ms)
  var voiceCurrent = null;   // 正在说（或正在为它解码）的那条 { id, lang, ck, priority, src, gain, tts, timer }
  var voiceQueued = null;    // 等待位 { id, lang, priority, at }
  var voiceDelayTimers = []; // say 的 delay 定时器
  var voiceDelayDue = [];    // 与 voiceDelayTimers 一一对应：各自到期的墙上时间(ms)
  var DUCK_HOLD_MS = 800;    // 这么久之内还有一条 delay 语音要来，就先不恢复音量（避免两句之间抽动）
  var ducked = false;
  var duckTimer = null;
  var predecodeLang = null;  // 已经为哪种语言启动过预解码
  var predecodeGen = 0;      // 语言一变就 +1，让旧语言的预解码定时器自己退出

  // 当前语言：Game.i18n 缺失时按 zh 处理
  function currentLang() {
    var i18n = Game.i18n;
    return i18n && i18n.lang === 'en' ? 'en' : 'zh';
  }

  function cacheKey(lang, key) {
    return lang + '|' + key;
  }

  function touchVoice(ck) {
    voiceUsed[ck] = ++voiceUseTick;
  }

  // 超过上限时淘汰：先是"不是当前语言"的（最久未用优先），都没有了再淘汰当前语言的 intro.*。
  // 当前语言的捕获播报 / ui.* / item.* 常驻，不淘汰。
  function trimVoiceCache() {
    var prefix = currentLang() + '|';
    while (voiceCacheCount > VOICE_CACHE_MAX) {
      var other = null, otherTick = Infinity;
      var intro = null, introTick = Infinity;
      for (var ck in voiceCache) {
        if (!hasOwn(voiceCache, ck)) continue;
        var tick = voiceUsed[ck] || 0;
        if (ck.indexOf(prefix) !== 0) {
          if (tick < otherTick) { otherTick = tick; other = ck; }
        } else if (ck.indexOf('|intro.') >= 0) {
          if (tick < introTick) { introTick = tick; intro = ck; }
        }
      }
      var victim = other !== null ? other : intro;
      if (victim === null) return;
      delete voiceCache[victim];
      delete voiceUsed[victim];
      voiceCacheCount--;
    }
  }

  function hasOwn(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function voiceUri(id) {
    var data = Game.VOICE_DATA;
    if (!data || typeof data !== 'object' || !hasOwn(data, id)) return null;
    var uri = data[id];
    return typeof uri === 'string' && uri ? uri : null;
  }

  function findType(id) {
    var cfg = Game.CONFIG;
    var list = cfg && cfg.FISH_TYPES;
    if (!list || !list.length) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function dataUriToArrayBuffer(uri) {
    var marker = 'base64,';
    var at = uri.indexOf(marker);
    if (at < 0) throw new Error('not base64');
    var bin = window.atob(uri.slice(at + marker.length));
    var len = bin.length;
    if (!len) throw new Error('empty');
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  /*
   * 解码一段语音，cb(AudioBuffer | null)。ck 为"语言|key"，uri 为调用时现取的 data URI。
   * 同一 ck 并发只解一次；失败记入 voiceFailed。
   * decodeAudioData 同时兼容 Promise 形式和旧版 Safari 的回调形式。
   */
  function decodeVoice(ck, uri, cb) {
    if (hasOwn(voiceCache, ck)) { touchVoice(ck); cb(voiceCache[ck]); return; }
    if (hasOwn(voiceFailed, ck) || !ctx || !uri) { cb(null); return; }
    if (hasOwn(voicePending, ck)) { voicePending[ck].push(cb); return; }

    voicePending[ck] = [cb];
    var settled = false;
    var timer = null;

    function settle(buf) {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (buf) {
        if (!hasOwn(voiceCache, ck)) voiceCacheCount++;
        voiceCache[ck] = buf;
        touchVoice(ck);
        trimVoiceCache();
      } else {
        voiceFailed[ck] = true;
      }
      var cbs = voicePending[ck] || [];
      delete voicePending[ck];
      for (var i = 0; i < cbs.length; i++) {
        try { cbs[i](buf || null); } catch (e) { /* ignore */ }
      }
    }
    function onOk(buf) { settle(buf || null); }
    function onErr() { settle(null); }

    try {
      var ab = dataUriToArrayBuffer(uri);
      timer = setTimeout(onErr, VOICE_DECODE_TIMEOUT_MS);
      var p = ctx.decodeAudioData(ab, onOk, onErr);
      if (p && typeof p.then === 'function') p.then(onOk, onErr);
    } catch (e) {
      settle(null); // 坏的 base64、没有 atob、decodeAudioData 同步抛错
    }
  }

  function voiceText(key) {
    var texts = Game.VOICE_TEXT; // 每次现取：i18n 切换语言时会改指向
    if (texts && typeof texts === 'object' && hasOwn(texts, key) &&
        typeof texts[key] === 'string' && texts[key]) {
      return texts[key];
    }
    // 没有现成文字：key 是生物 id 时按模板拼
    var type = findType(key);
    if (!type) return null;
    var cfg = Game.CONFIG || {};
    var tpl;

    if (currentLang() === 'en') {
      var nameEn = type.nameEn;
      if (typeof nameEn !== 'string' || !nameEn) return null;
      tpl = type.big ? cfg.VOICE_PHRASE_BIG_EN : cfg.VOICE_PHRASE_EN;
      if (typeof tpl !== 'string' || !tpl) tpl = '{a}{name}';
      var noArticle = cfg.NO_ARTICLE_EN;
      var article = '';
      var shown = nameEn; // 专有名字（如 Goldie）：不加冠词，保留大小写
      if (!(noArticle && typeof noArticle.indexOf === 'function' && noArticle.indexOf(type.id) >= 0)) {
        article = /^[aeiou]/i.test(nameEn) ? 'an ' : 'a ';
        shown = nameEn.toLowerCase();
      }
      return tpl.replace('{a}', article).replace('{name}', shown);
    }

    if (!type.name) return null;
    tpl = type.big ? cfg.VOICE_PHRASE_BIG : cfg.VOICE_PHRASE;
    if (typeof tpl !== 'string' || !tpl) tpl = '{name}';
    return tpl.replace('{name}', type.name);
  }

  // unlock 之后分批预解码（每批 2 段，错开），首次播报就不用等。
  // 只预解码当前语言的较短的捕获播报和 ui.*；intro.* 较长、数量多，首次点击时再解（省内存）。
  // 语言变了（unlock / say / stopVoice / 预解码定时器里都会检查）就为新语言重新分批预解码。
  function startPredecode() {
    if (!ctx) return;
    var lang = currentLang();
    if (predecodeLang === lang) return;
    var data = Game.VOICE_DATA;
    if (!data || typeof data !== 'object') return; // 语音表还没准备好：下次再试
    predecodeLang = lang;
    var gen = ++predecodeGen;

    var ids = [];
    for (var key in data) {
      if (hasOwn(data, key) && key.indexOf('intro.') !== 0) ids.push(key);
    }
    var pos = 0;

    function batch() {
      try {
        if (gen !== predecodeGen || !ctx) return;       // 已为别的语言重启：这一轮作废
        if (currentLang() !== lang) { startPredecode(); return; } // 语言变了：为新语言重新开始
        if (pos >= ids.length) return;
        if (pageHidden) { setTimeout(batch, 1000); return; }
        var n = 0;
        while (pos < ids.length && n < 2) {
          var id = ids[pos++];
          var ck = cacheKey(lang, id);
          var uri = data[id];
          if (typeof uri === 'string' && uri && !hasOwn(voiceCache, ck) &&
              !hasOwn(voiceFailed, ck) && !hasOwn(voicePending, ck)) {
            decodeVoice(ck, uri, function () {});
            n++;
          }
        }
        if (pos < ids.length) setTimeout(batch, 250);
      } catch (e) { /* ignore */ }
    }
    setTimeout(batch, 600);
  }

  /* —— ducking —— */

  function setBusGain(bus, value) {
    if (!ctx || !bus) return;
    try {
      var t = ctx.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(value, t, 0.06);
    } catch (e) { /* ignore */ }
  }

  function duckOn() {
    if (duckTimer !== null) { clearTimeout(duckTimer); duckTimer = null; }
    if (ducked) return;
    ducked = true;
    setBusGain(sfxBus, SFX_VOLUME * DUCK_SFX);
    setBusGain(fanfareBus, SFX_VOLUME * DUCK_SFX);
    setBusGain(musicBus, MUSIC_VOLUME * DUCK_MUSIC);
  }

  function duckOffNow() {
    if (duckTimer !== null) { clearTimeout(duckTimer); duckTimer = null; }
    if (!ducked) return;
    ducked = false;
    setBusGain(sfxBus, SFX_VOLUME);
    setBusGain(fanfareBus, SFX_VOLUME);
    setBusGain(musicBus, MUSIC_VOLUME);
  }

  function duckOffSoon() {
    if (!ducked || duckTimer !== null) return;
    duckTimer = setTimeout(function () {
      duckTimer = null;
      try {
        if (voiceCurrent) return;
        // 马上还有一条 delay 语音要说（如 itemUse 的介绍之后紧跟升级播报）：先压着，稍后再看
        var now = nowMs();
        for (var i = 0; i < voiceDelayDue.length; i++) {
          if (voiceDelayDue[i] - now <= DUCK_HOLD_MS) { duckOffSoon(); return; }
        }
        duckOffNow();
      } catch (e) { /* ignore */ }
    }, DUCK_RELEASE_MS);
  }

  /* —— 播放 —— */

  function getSynth() {
    try {
      var synth = window.speechSynthesis;
      if (synth && typeof synth.speak === 'function' &&
          typeof window.SpeechSynthesisUtterance === 'function') {
        return synth;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  // 停掉某一条（柔和淡出），不触发后续排队
  function silenceVoice(item) {
    if (!item) return;
    if (item.timer !== null) { clearTimeout(item.timer); item.timer = null; }
    if (item.src) {
      try { item.src.onended = null; } catch (e) { /* ignore */ }
      try {
        var t = ctx.currentTime;
        item.gain.gain.cancelScheduledValues(t);
        item.gain.gain.setTargetAtTime(0, t, VOICE_FADE_TC);
        item.src.stop(t + 0.1);
      } catch (e) {
        try { item.src.stop(); } catch (e2) { /* ignore */ }
      }
      var src = item.src, g = item.gain;
      item.src = item.gain = null;
      setTimeout(function () {
        try { src.disconnect(); g.disconnect(); } catch (e) { /* ignore */ }
      }, 300);
    }
    if (item.tts) {
      item.tts = false;
      try {
        var synth = getSynth();
        if (synth) synth.cancel();
      } catch (e) { /* ignore */ }
    }
  }

  // 当前这条说完（或没法说）之后：看等待位
  function voiceFinished(item) {
    if (voiceCurrent !== item) return;
    if (item.timer !== null) { clearTimeout(item.timer); item.timer = null; }
    if (item.src) {
      try { item.src.onended = null; item.src.disconnect(); item.gain.disconnect(); } catch (e) { /* ignore */ }
      item.src = item.gain = null;
    }
    item.tts = false;
    voiceCurrent = null;

    var q = voiceQueued;
    voiceQueued = null;
    if (q && !muted && !pageHidden && q.lang === currentLang() &&
        nowMs() - q.at <= VOICE_QUEUE_MAX_MS) {
      voiceStart(q.id, q.priority);
    } else {
      duckOffSoon();
    }
  }

  function playVoiceBuffer(item, buf) {
    var t = ctx.currentTime + (item.interrupting ? 0.06 : 0.01);
    var src = ctx.createBufferSource();
    var g = ctx.createGain();
    src.buffer = buf;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.015);
    src.connect(g);
    g.connect(voiceBus);
    item.src = src;
    item.gain = g;
    src.onended = function () {
      try { voiceFinished(item); } catch (e) { /* ignore */ }
    };
    // 兜底：万一 onended 没触发，也不能把后面的播报堵死
    var dur = typeof buf.duration === 'number' && isFinite(buf.duration) ? buf.duration : 2;
    item.timer = setTimeout(function () {
      item.timer = null;
      try { silenceVoice(item); voiceFinished(item); } catch (e) { /* ignore */ }
    }, (dur + 0.6) * 1000);
    duckOn();
    src.start(t);
  }

  // 回退：用系统语音朗读。成功开始返回 true
  function speakFallback(item) {
    var synth = getSynth();
    var text = voiceText(item.id);
    if (!synth || !text) return false;

    var u = new window.SpeechSynthesisUtterance(text);
    var en = item.lang === 'en';
    var want = en ? 'en' : 'zh';          // 语音的语言前缀
    var best = en ? 'en-us' : 'zh-cn';    // 最想要的地区
    u.lang = en ? 'en-US' : 'zh-CN';
    u.pitch = 1.6;
    u.rate = 0.95;
    u.volume = 1;
    try {
      var voices = synth.getVoices ? synth.getVoices() : null;
      var pick = null;
      for (var i = 0; voices && i < voices.length; i++) {
        var lang = String(voices[i] && voices[i].lang || '').toLowerCase().replace('_', '-');
        if (lang.indexOf(want) !== 0) continue;
        if (!pick) pick = voices[i];
        if (lang === best) { pick = voices[i]; break; }
      }
      if (pick) u.voice = pick;
    } catch (e) { /* 用默认语音 */ }

    var done = function () {
      try { voiceFinished(item); } catch (e) { /* ignore */ }
    };
    u.onend = done;
    u.onerror = done;
    item.tts = true;
    item.timer = setTimeout(function () {
      item.timer = null;
      try { silenceVoice(item); voiceFinished(item); } catch (e) { /* ignore */ }
    }, Math.max(4000, 2000 + text.length * (en ? 130 : 450))); // 兜底时长随文字长度放宽（自我介绍较长）
    duckOn();
    synth.speak(u);
    return true;
  }

  function voiceStart(id, priority, interrupting) {
    var lang = currentLang();
    var ck = cacheKey(lang, id);
    var uri = voiceUri(id); // 现取当前语言的数据
    var item = {
      id: id, lang: lang, ck: ck, priority: priority, interrupting: !!interrupting,
      src: null, gain: null, tts: false, timer: null, at: nowMs()
    };
    voiceCurrent = item;

    function fallback() {
      var ok = false;
      try { ok = speakFallback(item); } catch (e) { ok = false; }
      if (!ok) voiceFinished(item);
    }

    if (ctx && voiceBus && uri && !hasOwn(voiceFailed, ck)) {
      decodeVoice(ck, uri, function (buf) {
        if (voiceCurrent !== item) return;            // 期间被打断/静音/隐藏/stopVoice
        if (muted || pageHidden || currentLang() !== lang) { voiceFinished(item); return; } // 解码期间切了语言：不播旧的
        if (!buf) { fallback(); return; }
        if (!canScheduleNow() || nowMs() - item.at > 1500) { voiceFinished(item); return; }
        try {
          playVoiceBuffer(item, buf);
        } catch (e) {
          silenceVoice(item);
          voiceFinished(item);
        }
      });
    } else {
      fallback();
    }
  }

  function voiceRequest(id, priority) {
    if (muted || !vol.voice || pageHidden || !unlocked) return;

    var cur = voiceCurrent;
    if (!cur) {
      voiceQueued = null;
      voiceStart(id, priority, false);
      return;
    }
    if (priority >= 1 && priority >= cur.priority) {
      // 重要播报（图鉴点击等）：立即柔和打断当前这条 —— 同为 priority 1 也是新的打断旧的；
      // 等待位一并作废（孩子点了新的，就该马上只听到新的）
      voiceCurrent = null; // 先摘掉，再停：防止 cancel() 同步触发 onend 时误播等待位
      silenceVoice(cur);
      voiceQueued = null;
      voiceStart(id, priority, true);
      return;
    }
    // priority 0：只占"等待位"，新的顶掉旧的
    if (!voiceQueued || priority >= voiceQueued.priority) {
      voiceQueued = { id: id, lang: currentLang(), priority: priority, at: nowMs() };
    }
  }

  // 柔和停掉所有语音并清空排队（静音 / 页面隐藏 / stopVoice）
  function stopAllVoice() {
    voiceLastSay = {}; // 停掉之后马上再点同一个，应当能重新播
    // 正在解码的那条随 voiceCurrent 置空而作废（解码回调里会比对），delay / 等待位在下面清掉
    for (var i = 0; i < voiceDelayTimers.length; i++) clearTimeout(voiceDelayTimers[i]);
    voiceDelayTimers = [];
    voiceDelayDue = [];
    voiceQueued = null;
    var cur = voiceCurrent;
    voiceCurrent = null;
    silenceVoice(cur);
    duckOffNow();
  }

  function sayVoice(typeId, opts) {
    if (typeof typeId !== 'string' || !typeId) return;
    if (muted || !vol.voice || pageHidden || !unlocked) return; // 语音关掉时：不排队、不压低别的声音
    startPredecode(); // 语言变了的话，顺便为新语言重启预解码
    var uri = voiceUri(typeId);
    if (!uri && !voiceText(typeId)) return; // 未知 key：既没有数据也没有文字

    var o = opts && typeof opts === 'object' ? opts : {};
    var priority = o.priority === 1 || o.priority === true ? 1 : 0;
    var delay = typeof o.delay === 'number' && isFinite(o.delay) ? Math.max(0, Math.min(5, o.delay)) : 0;

    var lang = currentLang();
    var ck = cacheKey(lang, typeId);
    var now = nowMs();
    if (hasOwn(voiceLastSay, ck) && now - voiceLastSay[ck] < VOICE_DEDUPE_MS) return;
    voiceLastSay[ck] = now;

    if (delay <= 0) {
      voiceRequest(typeId, priority);
      return;
    }
    // 先开始解码，等 delay 到了就能直接播
    if (ctx && uri) decodeVoice(ck, uri, function () {});
    var timer = setTimeout(function () {
      try {
        var at = voiceDelayTimers.indexOf(timer);
        if (at >= 0) { voiceDelayTimers.splice(at, 1); voiceDelayDue.splice(at, 1); }
        if (currentLang() !== lang) return; // 等待期间切了语言：这条作废
        voiceRequest(typeId, priority);
      } catch (e) { /* ignore */ }
    }, delay * 1000);
    voiceDelayTimers.push(timer);
    voiceDelayDue.push(now + delay * 1000);
  }

  /* ───────────── 页面可见性 ───────────── */

  function onVisibilityChange() {
    try {
      pageHidden = !!document.hidden;
      if (pageHidden) {
        stopAllVoice();
        stopMusicTimer();
        if (ctx && ctx.state === 'running') {
          suspendedByHide = true;
          safeCall(ctx, 'suspend');
        }
      } else {
        if (ctx && (suspendedByHide || ctx.state !== 'running')) {
          safeCall(ctx, 'resume'); // iOS 上可能要等下一次手势，见 onUserGesture
        }
        suspendedByHide = false;
        syncMusicTimer();
      }
    } catch (e) { /* ignore */ }
  }

  // 兜底：回到页面后 iOS 可能拒绝非手势的 resume，下一次触摸时再恢复。
  // 只恢复已存在的 context，不在这里创建（创建只发生在 unlock）。
  function onUserGesture() {
    try {
      if (ctx && !pageHidden && ctx.state !== 'running') {
        safeCall(ctx, 'resume');
      }
    } catch (e) { /* ignore */ }
  }

  /* ───────────── 对外接口 ───────────── */

  function unlock() {
    try {
      unlocked = true;
      if (!ensureContext()) return;
      lastUnlockAt = nowMs();

      if (ctx.state !== 'running' && !pageHidden) {
        safeCall(ctx, 'resume');
      }

      // iOS Safari：在手势里播一个无声 buffer 才能真正"解锁"出声
      try {
        var src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        src.connect(ctx.destination);
        src.start(0);
      } catch (e) { /* ignore */ }

      syncMusicTimer();
      startPredecode();
    } catch (e) { /* ignore */ }
  }

  function say(typeId, opts) {
    try {
      sayVoice(typeId, opts);
    } catch (e) { /* ignore */ }
  }

  function stopVoice() {
    try {
      stopAllVoice();
      startPredecode(); // main 切换语言后会调 stopVoice：借这个时机为新语言启动预解码
    } catch (e) { /* ignore */ }
  }

  function play(name, opts) {
    try {
      playSfx(name, opts);
    } catch (e) { /* ignore */ }
  }

  function startMusic() {
    try {
      if (!musicWanted) {
        musicWanted = true;
        musicStep = 0;
        musicNextTime = 0;
      }
      // 未 unlock 时只记下意愿，unlock 之后自动开始；重复调用不会叠加
      syncMusicTimer();
    } catch (e) { /* ignore */ }
  }

  function setIntensity(v) {
    try {
      intensityTarget = clamp01(v);
    } catch (e) { /* ignore */ }
  }

  function setSeason(id) {
    try {
      musicSeason = typeof id === 'string' && Object.prototype.hasOwnProperty.call(SEASON_LAYERS, id) ? id : null;
    } catch (e) { /* ignore */ }
  }

  function setMood(name) {
    try {
      musicMood = typeof name === 'string' && Object.prototype.hasOwnProperty.call(MOODS, name) ? name : 'calm';
    } catch (e) { /* ignore */ }
  }

  function stopMusic() {
    try {
      musicWanted = false;
      if (lullabyOn) return; // 摇篮曲在放：它不归 stopMusic 管，只是记下"之后不用恢复主旋律"
      stopMusicTimer();
      dropMusicGain();
    } catch (e) { /* ignore */ }
  }

  function startLullaby() {
    try {
      lullabyOn = true; // 重复调用不会叠加；未 unlock 时只记下意愿
      syncMusicTimer();
    } catch (e) { /* ignore */ }
  }

  function stopLullaby() {
    try {
      if (!lullabyOn) return;
      lullabyOn = false;
      if (musicWanted) {
        syncMusicTimer();   // 调度器发现模式变了：摇篮曲淡出、主旋律淡入
        musicTick();
      } else {
        stopMusicTimer();
        dropMusicGain();
      }
    } catch (e) { /* ignore */ }
  }

  // 平滑地开/关某一路（约 60ms），不爆音
  function applySwitch(node, on) {
    if (!ctx || !node) return;
    try {
      var t = ctx.currentTime;
      node.gain.cancelScheduledValues(t);
      node.gain.setTargetAtTime(on ? 1 : 0, t, 0.015);
    } catch (e) {
      try { node.gain.value = on ? 1 : 0; } catch (e2) { /* ignore */ }
    }
  }

  function setVolumes(o) {
    try {
      if (!o || typeof o !== 'object') return;
      // 只动给了的键；undefined / 没给的保持不变
      if (o.music !== undefined) vol.music = !!o.music;
      if (o.sfx !== undefined) vol.sfx = !!o.sfx;
      if (o.voice !== undefined) vol.voice = !!o.voice;

      if (!vol.voice) stopAllVoice(); // 正在说的柔和停掉，排队 / delay 清空，被压低的音乐音效恢复
      applySwitch(sfxSwitch, vol.sfx);
      applySwitch(musicSwitch, vol.music);
      applySwitch(voiceSwitch, vol.voice);
      syncMusicTimer();               // 音乐关着时不排音符，开回来从当前位置接着放
    } catch (e) { /* ignore */ }
  }

  function setMuted(v) {
    try {
      muted = !!v;
      writeMuted(muted);
      if (muted) stopAllVoice();
      applyMasterGain(false);
      syncMusicTimer();
    } catch (e) { /* ignore */ }
  }

  function isMuted() {
    return muted;
  }

  /* ───────────── 初始化 ───────────── */

  muted = readMuted();

  try {
    if (typeof document !== 'undefined' && document && document.addEventListener) {
      pageHidden = !!document.hidden;
      document.addEventListener('visibilitychange', onVisibilityChange, false);
      var gestureEvents = ['touchend', 'pointerup', 'mouseup', 'keydown'];
      for (var i = 0; i < gestureEvents.length; i++) {
        document.addEventListener(gestureEvents[i], onUserGesture, true);
      }
    }
  } catch (e) { /* ignore */ }

  Game.Audio = {
    unlock: unlock,
    play: play,
    say: say,
    stopVoice: stopVoice,
    startMusic: startMusic,
    stopMusic: stopMusic,
    setMood: setMood,
    setIntensity: setIntensity,
    setVolumes: setVolumes,
    setSeason: setSeason,
    startLullaby: startLullaby,
    stopLullaby: stopLullaby,
    setMuted: setMuted,
    isMuted: isMuted
  };
})();
