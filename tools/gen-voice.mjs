// 生成语音播报数据 js/voice-data.js（需要 macOS 的 say 和 ffmpeg）
// 用法：node tools/gen-voice.mjs            可用环境变量调音色：
//   VOICE=Tingting  系统语音      PITCH=1.35  音高/共振峰上移倍数（越大越像小小孩，过大像花栗鼠）
//   RATE=150        say 的语速    TEMPO=0.92  变调后的语速修正（<1 更慢）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VOICE = process.env.VOICE || 'Tingting';
const PITCH = Number(process.env.PITCH || 1.35);
const RATE = String(process.env.RATE || 150);
const TEMPO = Number(process.env.TEMPO || 0.92);
const SR = 22050;

globalThis.window = {};
await import(path.join(root, 'js/config.js'));
const C = window.Game.CONFIG;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bubblesea-voice-'));
// 语音清单：捕获播报（key = 生物 id）、自我介绍（'intro.' + id）、界面语音（'ui.*'）
const lines = [];
for (const t of C.FISH_TYPES) lines.push([t.id, (t.big ? C.VOICE_PHRASE_BIG : C.VOICE_PHRASE).replace('{name}', t.name)]);
for (const t of C.FISH_TYPES) if (t.intro) lines.push(['intro.' + t.id, t.intro]);
for (const k of Object.keys(C.UI_VOICE || {})) lines.push([k, C.UI_VOICE[k]]);

const out = {}, texts = {};
let total = 0;
for (const [key, text] of lines) {
  texts[key] = text;
  const wav = path.join(tmp, key + '.wav'), mp3 = path.join(tmp, key + '.mp3');
  execFileSync('say', ['-v', VOICE, '-r', RATE, '-o', wav, `--data-format=LEI16@${SR}`, text]);
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02';
  const af = [
    `asetrate=${Math.round(SR * PITCH)}`, `aresample=${SR}`, `atempo=${TEMPO}`,   // 同时抬高音高和共振峰 → 童声
    trim, 'areverse', trim, 'areverse',                                            // 去掉首尾静音
    'highpass=f=120', 'loudnorm=I=-15:TP=-1.5:LRA=7', `aresample=${SR}`,
    'afade=t=in:d=0.01'
  ].join(',');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', af, '-ac', '1', '-ar', String(SR), '-c:a', 'libmp3lame', '-b:a', '32k', mp3]);
  const buf = fs.readFileSync(mp3);
  total += buf.length;
  out[key] = 'data:audio/mpeg;base64,' + buf.toString('base64');
  console.log(`${key.padEnd(16)} ${text}  ${(buf.length / 1024).toFixed(1)} KB`);
}
fs.rmSync(tmp, { recursive: true, force: true });

const js = `/* 语音播报数据 —— 由 tools/gen-voice.mjs 自动生成，请勿手改。语音=${VOICE} 音高×${PITCH} */
(function () {
  'use strict';
  var Game = (window.Game = window.Game || {});
  Game.VOICE_TEXT = ${JSON.stringify(texts, null, 2).replace(/\n/g, '\n  ')};
  Game.VOICE_DATA = ${JSON.stringify(out, null, 2).replace(/\n/g, '\n  ')};
})();
`;
fs.writeFileSync(path.join(root, 'js/voice-data.js'), js);
console.log(`\n共 ${Object.keys(out).length} 段，MP3 合计 ${(total / 1024).toFixed(1)} KB → js/voice-data.js ${(js.length / 1024).toFixed(1)} KB`);
