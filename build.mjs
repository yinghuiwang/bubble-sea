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

// 1. 按 index.html 中的顺序收集并移除外部脚本
const sources = [];
html = html.replace(/<script\s+src="([^"]+)"\s*><\/script>\s*/g, (_, src) => { sources.push(src); return ''; });
if (!sources.length) throw new Error('index.html 中没有找到任何 <script src>');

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
