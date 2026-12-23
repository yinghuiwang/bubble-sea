/*
 * 泡泡海洋 —— Service Worker：让游戏装到主屏幕后可以完全离线运行。
 *
 * 策略：先用缓存、后台更新（stale-while-revalidate）。
 *   - 安装时预缓存全部游戏文件；
 *   - 之后每次请求立即返回缓存里的版本，同时在后台从网络取最新的写回缓存，下次打开生效；
 *   - 没有网络时一切照常。
 * 只处理本站的 GET 请求。新增或删除游戏文件时更新 FILES，并把 VERSION 加一（旧缓存会被清掉）。
 */
'use strict';

var VERSION = 'v11';
var CACHE = 'bubble-sea-' + VERSION;
var FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'js/config.js',
  'js/voice-data.js',
  'js/i18n.js',
  'js/art.js',
  'js/audio.js',
  'js/ui.js',
  'js/entities.js',
  'js/main.js',
  'js/install.js',
  'icons/icon-32.png',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // cache: 'reload' 绕过 HTTP 缓存，保证预缓存到的是服务器上的当前版本
      return Promise.all(FILES.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' })).then(function (res) {
          if (!res.ok) throw new Error('precache failed: ' + url + ' ' + res.status);
          return cache.put(url, res);
        });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf('bubble-sea-') === 0 && key !== CACHE) return caches.delete(key);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (cached) {
        var refresh = fetch(req).then(function (res) {
          if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
          return res;
        });
        if (cached) {
          event.waitUntil(refresh.catch(function () { /* 离线：继续用缓存 */ }));
          return cached;
        }
        return refresh.catch(function () {
          // 离线且没缓存：页面导航退回到首页，其余返回错误
          if (req.mode === 'navigate') return cache.match('index.html');
          return Response.error();
        });
      });
    })
  );
});
