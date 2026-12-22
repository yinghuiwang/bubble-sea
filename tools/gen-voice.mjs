// 生成语音播报数据 js/voice-data.js（需要 macOS 的 say 和 ffmpeg），中英文各一套
// 用法：node tools/gen-voice.mjs            可用环境变量调音色：
//   VOICE_ZH=Tingting  VOICE_EN=Samantha   系统语音
//   PITCH=1.35   音高/共振峰上移倍数（越大越像小小孩，过大像花栗鼠）；也可分别设 PITCH_ZH / PITCH_EN
//   RATE=150     say 的语速（英文默认 165）      TEMPO=0.92  变调后的语速修正（<1 更慢）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const TEMPO = Number(env.TEMPO || 0.92);
const SR = 22050;
const LANGS = {
  zh: { voice: env.VOICE_ZH || env.VOICE || 'Tingting', pitch: Number(env.PITCH_ZH || env.PITCH || 1.35), rate: String(env.RATE_ZH || env.RATE || 150) },
  en: { voice: env.VOICE_EN || 'Samantha', pitch: Number(env.PITCH_EN || env.PITCH || 1.35), rate: String(env.RATE_EN || env.RATE || 165) }
};

globalThis.window = {};
await import(path.join(root, 'js/config.js'));
const C = window.Game.CONFIG;

// 英文冠词：专有名字不加；元音开头用 an
function articleEn(t) {
  if ((C.NO_ARTICLE_EN || []).includes(t.id)) return '';
  return /^[aeiou]/i.test(t.nameEn) ? 'an ' : 'a ';
}

// 语音清单：捕获播报（key = 生物 id）、自我介绍（'intro.' + id）、界面语音（'ui.*'）
function linesFor(lang) {
  const lines = [];
  for (const t of C.FISH_TYPES) {
    if (lang === 'zh') lines.push([t.id, (t.big ? C.VOICE_PHRASE_BIG : C.VOICE_PHRASE).replace('{name}', t.name)]);
    else lines.push([t.id, (t.big ? C.VOICE_PHRASE_BIG_EN : C.VOICE_PHRASE_EN).replace('{a}', articleEn(t)).replace('{name}', articleEn(t) ? t.nameEn.toLowerCase() : t.nameEn)]);
  }
  for (const t of C.FISH_TYPES) { const intro = lang === 'zh' ? t.intro : t.introEn; if (intro) lines.push(['intro.' + t.id, intro]); }
  const ui = (lang === 'zh' ? C.UI_VOICE : C.UI_VOICE_EN) || {};
  for (const k of Object.keys(ui)) lines.push([k, ui[k]]);
  return lines;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bubblesea-voice-'));
const all = {};
let total = 0, count = 0;
for (const lang of Object.keys(LANGS)) {
  const { voice, pitch, rate } = LANGS[lang];
  const data = {}, text = {};
  for (const [key, line] of linesFor(lang)) {
    text[key] = line;
    const wav = path.join(tmp, `${lang}-${key}.wav`), mp3 = path.join(tmp, `${lang}-${key}.mp3`);
    // 系统的 say 偶尔会卡住不返回：单段限时，超时就重试
    for (let attempt = 1; ; attempt++) {
      try {
        execFileSync('say', ['-v', voice, '-r', rate, '-o', wav, `--data-format=LEI16@${SR}`, line], { timeout: 20000, killSignal: 'SIGKILL' });
        break;
      } catch (e) {
        if (attempt >= 5) throw e;
        console.warn(`say 超时，重试第 ${attempt} 次：${line}`);
      }
    }
    const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02';
    const af = [
      `asetrate=${Math.round(SR * pitch)}`, `aresample=${SR}`, `atempo=${TEMPO}`,   // 同时抬高音高和共振峰 → 童声
      trim, 'areverse', trim, 'areverse',                                            // 去掉首尾静音
      'highpass=f=120', 'loudnorm=I=-15:TP=-1.5:LRA=7', `aresample=${SR}`,
      'afade=t=in:d=0.01'
    ].join(',');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', af, '-ac', '1', '-ar', String(SR), '-c:a', 'libmp3lame', '-b:a', '32k', mp3]);
    const buf = fs.readFileSync(mp3);
    total += buf.length; count++;
    data[key] = 'data:audio/mpeg;base64,' + buf.toString('base64');
    console.log(`${lang} ${key.padEnd(16)} ${line}  ${(buf.length / 1024).toFixed(1)} KB`);
  }
  all[lang] = { data, text };
}
fs.rmSync(tmp, { recursive: true, force: true });

const desc = Object.keys(LANGS).map(l => `${l}=${LANGS[l].voice}×${LANGS[l].pitch}`).join(' ');
const js = `/* 语音播报数据 —— 由 tools/gen-voice.mjs 自动生成，请勿手改。${desc} */
(function () {
  'use strict';
  var Game = (window.Game = window.Game || {});
  Game.VOICE_ALL = ${JSON.stringify(all, null, 1)};
})();
`;
fs.writeFileSync(path.join(root, 'js/voice-data.js'), js);
console.log(`\n共 ${count} 段，MP3 合计 ${(total / 1024).toFixed(1)} KB → js/voice-data.js ${(js.length / 1024).toFixed(1)} KB`);
