// 构建：把 index.html 引用的全部 JS 和内联 CSS 压缩后打进单个 dist/<游戏名>.html（如 dist/BubbleSea.html）（无任何外部依赖资源）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

let html = read('index.html');

// 0. 去掉 PWA 相关的片段（清单、图标、Service Worker 注册）：单文件产物是离线直接打开用的，不带这些外部文件
html = html.replace(/<!-- pwa:start[\s\S]*?<!-- pwa:end -->\s*/g, '');

// 1. 脚本清单写在 index.html 的加载器里（loader:start ~ loader:end 之间的 FILES）。
//    单文件产物不需要加载画面：去掉整段加载器，把清单里的脚本按顺序直接内联。
const loader = html.match(/<!-- loader:start[\s\S]*?<!-- loader:end -->\s*/);
if (!loader) throw new Error('index.html 中没有找到加载器（loader:start ~ loader:end）');
const sources = [], declared = {};
for (const m of loader[0].matchAll(/\['(js\/[^']+)',\s*(\d+)\]/g)) { sources.push(m[1]); declared[m[1]] = Number(m[2]); }
if (!sources.length) throw new Error('加载器里没有找到脚本清单 FILES');
html = html.replace(loader[0], '');
// 加载器里的大小只用于分配进度条比例，偏差太大时提醒更新
for (const f of sources) {
  const actual = fs.statSync(path.join(root, f)).size / 1024;
  if (Math.abs(actual - declared[f]) > Math.max(20, declared[f] * 0.3)) {
    console.warn(`提示：index.html 加载器里 ${f} 的大小写的是 ${declared[f]} KB，实际约 ${Math.round(actual)} KB，建议更新（只影响进度条是否匀速）`);
  }
}

// 2. 合并并压缩 JS（各文件都是挂在 window.Game 上的 IIFE，按顺序拼接即可）
const js = sources.map(read).join('\n;\n');
const minJs = (await transform(js, { minify: true, target: 'es2017', legalComments: 'none', charset: 'utf8' })).code
  .trim().replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// 3. 压缩内联 CSS
const styles = [];
html = html.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => { styles.push(css); return '<style>\u0000</style>'; });
const minCss = [];
for (const css of styles) minCss.push((await transform(css, { loader: 'css', minify: true, charset: 'utf8' })).code.trim());

// 4. 压缩 HTML：去注释、去标签间空白
html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s*\n\s*/g, '').trim();
let i = 0;
html = html.replace(/\u0000/g, () => minCss[i++]);
html = html.replace('</body>', () => `<script>${minJs}</script></body>`);

// 5. 自检：产物里不能再有任何外部资源引用
const external = html.match(/<(?:script|link|img|audio|video|source|iframe)\b[^>]*\b(?:src|href)=/gi);
if (external) throw new Error('产物中仍有外部资源引用：' + external.join(', '));

// 6. 产物以游戏名命名（取默认语言的游戏名，即 js/i18n.js 里的英文 title，去掉空格）
globalThis.window = {};
await import(path.join(root, 'js/config.js'));
await import(path.join(root, 'js/i18n.js'));
const outName = window.Game.i18n.t('title').replace(/[\\/:*?"<>|\s]/g, '') + '.html';
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', outName), html);

const kb = n => (n / 1024).toFixed(1) + ' KB';
const srcBytes = Buffer.byteLength(read('index.html')) + sources.reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
console.log(`dist/${outName}  ${kb(Buffer.byteLength(html))}（源码 ${kb(srcBytes)}，${sources.length} 个脚本已内联）`);
