/*
 * 泡泡海洋 · 音效模块 —— Game.Audio
 *
 * 全部用 WebAudio 实时合成（振荡器 + 增益包络 + 少量噪声），不使用任何音频文件。
 *
 * 信号链：
 *   音效 → sfxBus ─┐
 *                  ├→ master(0.5，静音时平滑到 0) → DynamicsCompressor → destination
 *   音乐 → musicBus┘
 *
 * 对外接口（与 config.js 契约一致）：
 *   unlock() / play(name, opts) / startMusic() / stopMusic() / setMuted(bool) / isMuted()
 * 所有接口在任何环境下都不抛异常。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});

  var STORAGE_KEY = 'bubbleSea.muted';
  var MASTER_VOLUME = 0.5;   // 主音量
  var SFX_VOLUME = 0.9;      // 音效总线
  var MUSIC_VOLUME = 0.2;    // 音乐总线：明显低于音效

  var ctx = null;            // AudioContext（unlock 时创建）
  var master = null;
  var sfxBus = null;
  var musicBus = null;
  var noiseBuffer = null;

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

      var s = c.createGain();
      s.gain.value = SFX_VOLUME;
      s.connect(m);

      var mu = c.createGain();
      mu.gain.value = MUSIC_VOLUME;
      mu.connect(m);

      ctx = c;
      master = m;
      sfxBus = s;
      musicBus = mu;
      return true;
    } catch (e) {
      try { if (c.close) safeCall(c, 'close'); } catch (e2) { /* ignore */ }
      ctx = master = sfxBus = musicBus = null;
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

  var SFX = {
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
        tone(sfxBus, 'sine', 260, 760, t, 0.13, 0.32 * k, 0.01);
        tone(sfxBus, 'sine', 520, 1300, t, 0.09, 0.06 * k, 0.01);
        return 0.15;
      }
    },

    // 抓到小鱼：欢快的三音上行 do-mi-sol
    catch: {
      gap: 0.08,
      make: function (t, k) {
        var notes = [N.C5, N.E5, N.G5];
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
    star: {
      gap: 0.05,
      make: function (t, k) {
        tone(sfxBus, 'sine', N.E6, 0, t, 0.45, 0.2 * k, 0.004);
        tone(sfxBus, 'sine', N.E6 * 2, 0, t, 0.2, 0.04 * k, 0.004);
        tone(sfxBus, 'sine', N.G6, 0, t + 0.07, 0.4, 0.1 * k, 0.004);
        return 0.5;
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

  // 每个音效名的触发记录：{ last: 上次触发时间, ends: [仍在发声的结束时间...] }
  var sfxState = {};

  function canScheduleNow() {
    if (!ctx || pageHidden) return false;
    if (ctx.state === 'running') return true;
    // 刚在手势里 unlock、resume 还没完成的一瞬间：允许排音，恢复后即刻播放
    return nowMs() - lastUnlockAt < 400;
  }

  function playSfx(name, opts) {
    if (muted || typeof name !== 'string') return;
    if (!Object.prototype.hasOwnProperty.call(SFX, name)) return;
    if (!canScheduleNow()) return;

    var def = SFX[name];
    var now = ctx.currentTime;
    var st = sfxState[name] || (sfxState[name] = { last: -1e9, ends: [] });

    // 1) 同名音效的最小间隔：过密的触发直接丢弃
    if (now - st.last < def.gap) return;

    // 2) 同名音效仍在发声的越多，新的一份越轻，避免越叠越响
    var active = 0, alive = [];
    for (var i = 0; i < st.ends.length; i++) {
      if (st.ends[i] > now) { active++; alive.push(st.ends[i]); }
    }
    var k = 1 / (1 + active * 0.8);

    var dur = def.make(now + 0.005, k, opts);
    alive.push(now + dur);
    st.ends = alive;
    st.last = now;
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

  function scheduleMusicStep(step, t) {
    var m = MELODY[step % MELODY.length];
    if (m) {
      var f = midiToFreq(m);
      // 像小音乐盒：正弦主音 + 很轻的高八度
      tone(musicGain, 'sine', f, 0, t, STEP * 2.6, 0.5, 0.02);
      tone(musicGain, 'sine', f * 2, 0, t, STEP * 1.2, 0.07, 0.02);
    }
    if (step % 4 === 0) {
      var b = BASS[(step / 4) % BASS.length];
      if (b) tone(musicGain, 'triangle', midiToFreq(b), 0, t, STEP * 3.8, 0.28, 0.05);
    }
  }

  function musicTick() {
    try {
      if (!musicWanted || muted || pageHidden) return;
      if (!ctx || ctx.state !== 'running') return;

      var now = ctx.currentTime;

      if (!musicGain) {
        musicGain = ctx.createGain();
        musicGain.gain.setValueAtTime(0, now);
        musicGain.gain.linearRampToValueAtTime(1, now + 0.8); // 淡入
        musicGain.connect(musicBus);
        musicNextTime = now + 0.08;
      }

      // 被挂起/静音/定时器卡顿后：从"现在"接着排，不补排过期音符
      if (musicNextTime < now + 0.02) musicNextTime = now + 0.08;

      var guard = 0;
      while (musicNextTime < now + LOOKAHEAD && guard++ < 16) {
        scheduleMusicStep(musicStep, musicNextTime);
        musicStep = (musicStep + 1) % MELODY.length;
        musicNextTime += STEP;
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
    if (musicWanted && !muted && !pageHidden) startMusicTimer();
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

  /* ───────────── 页面可见性 ───────────── */

  function onVisibilityChange() {
    try {
      pageHidden = !!document.hidden;
      if (pageHidden) {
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

  function stopMusic() {
    try {
      musicWanted = false;
      stopMusicTimer();
      dropMusicGain();
    } catch (e) { /* ignore */ }
  }

  function setMuted(v) {
    try {
      muted = !!v;
      writeMuted(muted);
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
    startMusic: startMusic,
    stopMusic: stopMusic,
    setMuted: setMuted,
    isMuted: isMuted
  };
})();
