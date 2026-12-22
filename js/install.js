/*
 * 泡泡海洋 —— "安装到主屏幕"引导（PWA）。
 *
 * 在手机 / 平板的浏览器里打开时：标题页右上角出现"安装"按钮，首次访问自动弹出一次分步教程。
 * 教程按设备给出对应步骤，文字跟随游戏当前语言（Game.i18n.lang）：
 *   - iPhone / iPad：Safari 的"分享 → 添加到主屏幕"
 *   - Android：浏览器支持时直接弹出系统安装框（beforeinstallprompt），否则给出菜单步骤
 *   - 微信、QQ 等 App 内置浏览器：先提示用系统浏览器打开
 *   - 电脑：只有浏览器明确表示可安装时才显示入口
 * 已经装好（以独立窗口 / 全屏方式运行）时什么都不显示。
 *
 * 这是给家长看的说明，用普通 DOM 实现，盖在画布上面，不参与游戏逻辑；任何异常都不影响游戏。
 * 只在通过 http(s) 部署且页面带有应用清单时启用；单文件构建产物不包含本文件。
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});
  var SEEN_KEY = 'bubbleSea.installGuideSeen';

  /* ───────────── 环境判断 ───────────── */

  var nav = window.navigator || {};
  var ua = String(nav.userAgent || '');

  function isStandalone() {
    try {
      if (nav.standalone === true) return true;   // iOS 主屏幕模式
      var modes = ['standalone', 'fullscreen', 'minimal-ui'];
      for (var i = 0; i < modes.length; i++) {
        if (window.matchMedia && window.matchMedia('(display-mode: ' + modes[i] + ')').matches) return true;
      }
    } catch (e) { /* 忽略 */ }
    return false;
  }

  var isIOS = /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);   // 后者是 iPadOS 的桌面 UA
  var isAndroid = /Android/i.test(ua);
  var isMobile = isIOS || isAndroid;
  // App 内置浏览器：没有"添加到主屏幕"，要先换到系统浏览器
  var isInApp = /MicroMessenger|\bQQ\/|QQBrowser\/.*\bTBS\b|Weibo|DingTalk|AlipayClient|aweme|BytedanceWebview|FBAN|FBAV|Instagram|\bLine\//i.test(ua);
  // iOS 上除 Safari 外的浏览器（Chrome、Firefox、Edge 等）：分享菜单的位置不同
  var isIOSOtherBrowser = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);

  var hasManifest = false;
  try { hasManifest = !!document.querySelector('link[rel="manifest"]'); } catch (e) { /* 忽略 */ }
  var servedOverHttp = /^https?:$/.test(String(window.location && window.location.protocol));

  if (!hasManifest || !servedOverHttp || isStandalone()) return;

  /* ───────────── 文案 ───────────── */

  var TEXT = {
    zh: {
      button: '安装',
      title: '把游戏装到主屏幕',
      lead: '装好后像 App 一样全屏运行，没有网络也能玩。',
      iosSteps: [
        ['share', '点 Safari 底部的<b>分享</b>按钮'],
        ['plus', '向下滑，选择<b>添加到主屏幕</b>'],
        ['check', '点右上角的<b>添加</b>']
      ],
      iosOtherSteps: [
        ['share', '点地址栏旁边的<b>分享</b>按钮'],
        ['plus', '选择<b>添加到主屏幕</b>'],
        ['check', '点<b>添加</b>']
      ],
      iosOtherNote: '如果找不到这个选项，请改用 Safari 打开本页面。',
      androidSteps: [
        ['menu', '点浏览器右上角的<b>菜单</b>'],
        ['plus', '选择<b>安装应用</b>或<b>添加到主屏幕</b>'],
        ['check', '点<b>安装</b>']
      ],
      inAppSteps: [
        ['menu', '点右上角的<b>菜单</b>'],
        ['open', isIOS ? '选择<b>在 Safari 中打开</b>' : '选择<b>在浏览器中打开</b>'],
        ['plus', '在浏览器里再点<b>安装</b>按钮，按提示操作']
      ],
      inAppLead: '当前是 App 内置的浏览器，不能安装。请先换到系统浏览器：',
      desktopSteps: [
        ['install', '点地址栏右侧的<b>安装</b>图标'],
        ['check', '点<b>安装</b>']
      ],
      installNow: '立即安装',
      close: '知道了',
      installed: '安装好了！到主屏幕上找"Bubble Sea"图标。'
    },
    en: {
      button: 'Install',
      title: 'Add the game to your home screen',
      lead: 'It then runs full screen like an app and works without a connection.',
      iosSteps: [
        ['share', 'Tap the <b>Share</b> button at the bottom of Safari'],
        ['plus', 'Scroll down and choose <b>Add to Home Screen</b>'],
        ['check', 'Tap <b>Add</b> in the top right']
      ],
      iosOtherSteps: [
        ['share', 'Tap the <b>Share</b> button next to the address bar'],
        ['plus', 'Choose <b>Add to Home Screen</b>'],
        ['check', 'Tap <b>Add</b>']
      ],
      iosOtherNote: 'If that option is missing, open this page in Safari instead.',
      androidSteps: [
        ['menu', 'Tap the browser <b>menu</b> in the top right'],
        ['plus', 'Choose <b>Install app</b> or <b>Add to Home screen</b>'],
        ['check', 'Tap <b>Install</b>']
      ],
      inAppSteps: [
        ['menu', 'Tap the <b>menu</b> in the top right'],
        ['open', isIOS ? 'Choose <b>Open in Safari</b>' : 'Choose <b>Open in browser</b>'],
        ['plus', 'In the browser, tap <b>Install</b> again and follow the steps']
      ],
      inAppLead: 'This is an in-app browser, which cannot install the game. Switch to your regular browser first:',
      desktopSteps: [
        ['install', 'Click the <b>install</b> icon at the right of the address bar'],
        ['check', 'Click <b>Install</b>']
      ],
      installNow: 'Install now',
      close: 'Got it',
      installed: 'Installed! Look for the "Bubble Sea" icon on your home screen.'
    }
  };

  function lang() {
    return Game.i18n && Game.i18n.lang === 'zh' ? 'zh' : 'en';
  }

  /* ───────────── 图标（内联 SVG，不依赖外部资源） ───────────── */

  var SVG_OPEN = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICONS = {
    share: SVG_OPEN + '<path d="M12 15V3"/><path d="M7.5 7.5 12 3l4.5 4.5"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>',
    plus: SVG_OPEN + '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
    check: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/></svg>',
    menu: SVG_OPEN + '<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/></svg>',
    open: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>',
    install: SVG_OPEN + '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 7.5v6M9.5 11l2.5 2.5 2.5-2.5"/><path d="M8 21h8"/></svg>',
    download: SVG_OPEN + '<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>'
  };

  /* ───────────── 样式 ───────────── */

  var CSS = [
    '.bs-install-btn{position:fixed;z-index:20;top:calc(env(safe-area-inset-top,0px) + 12px);right:calc(env(safe-area-inset-right,0px) + 12px);',
    'display:none;align-items:center;gap:6px;height:44px;padding:0 16px 0 12px;border:3px solid #4db8ff;border-radius:22px;background:#fff;color:#0b4f8a;',
    'font:700 17px/1 "Nunito","Arial Rounded MT Bold","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;box-shadow:0 4px 0 rgba(11,79,138,.35);cursor:pointer;',
    '-webkit-tap-highlight-color:transparent;touch-action:manipulation}',
    '.bs-install-btn.bs-show{display:inline-flex}',
    '.bs-install-btn:active{transform:translateY(2px);box-shadow:0 2px 0 rgba(11,79,138,.35)}',
    '.bs-install-btn svg{width:22px;height:22px}',
    '.bs-guide{position:fixed;z-index:30;inset:0;display:none;align-items:center;justify-content:center;background:rgba(6,40,84,.62);',
    'padding:calc(env(safe-area-inset-top,0px) + 12px) calc(env(safe-area-inset-right,0px) + 12px) calc(env(safe-area-inset-bottom,0px) + 12px) calc(env(safe-area-inset-left,0px) + 12px);box-sizing:border-box}',
    '.bs-guide.bs-show{display:flex}',
    '.bs-card{box-sizing:border-box;width:100%;max-width:400px;max-height:100%;overflow-y:auto;background:#fffaf0;border:4px solid #ffb84d;border-radius:24px;padding:18px 18px 16px;color:#5a3a00;',
    'font:500 16px/1.45 "Nunito","Arial Rounded MT Bold","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3);animation:bs-pop .28s cubic-bezier(.2,1.4,.4,1)}',
    '@keyframes bs-pop{from{transform:scale(.85);opacity:0}to{transform:scale(1);opacity:1}}',
    '.bs-head{display:flex;align-items:center;gap:12px;margin-bottom:6px}',
    '.bs-head img{width:52px;height:52px;border-radius:13px;flex:none;box-shadow:0 2px 6px rgba(0,0,0,.2)}',
    '.bs-head h2{margin:0;font-size:20px;line-height:1.25;font-weight:800;color:#7a4a00}',
    '.bs-lead{margin:0 0 10px;font-size:15px;color:#7a5a20}',
    '.bs-steps{list-style:none;margin:0;padding:0;counter-reset:bs}',
    '.bs-steps li{counter-increment:bs;display:flex;align-items:center;gap:10px;padding:8px 10px;margin:6px 0;background:#fff;border:2px solid #ffe2a8;border-radius:14px}',
    '.bs-steps li::before{content:counter(bs);flex:none;width:26px;height:26px;border-radius:50%;background:#ffa726;color:#fff;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center}',
    '.bs-steps .bs-ico{flex:none;width:34px;height:34px;border-radius:9px;background:#e6f4ff;color:#1c7fd6;display:flex;align-items:center;justify-content:center}',
    '.bs-steps b{color:#c75a00}',
    '.bs-note{margin:8px 2px 0;font-size:13.5px;color:#8a6a30}',
    '.bs-actions{display:flex;gap:10px;margin-top:14px}',
    '.bs-actions button{flex:1;height:48px;border:0;border-radius:24px;font-weight:800;font-size:17px;line-height:1;font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}',
    '.bs-primary{background:#62d182;color:#fff;box-shadow:0 4px 0 #3da860}',
    '.bs-secondary{background:#ffe2a8;color:#7a4a00;box-shadow:0 4px 0 #e8c070}',
    '.bs-actions button:active{transform:translateY(2px);box-shadow:none}',
    /* 矮横屏（手机横着拿）：左右两栏 + 更紧凑，保证不需要滚动 */
    '@media (max-height:480px){.bs-card{max-width:640px;padding:12px 16px;font-size:14.5px}.bs-head img{width:40px;height:40px}.bs-head h2{font-size:17px}.bs-lead{margin-bottom:4px;font-size:13.5px}',
    '.bs-steps{display:flex;gap:8px}.bs-steps li{flex:1;flex-direction:column;text-align:center;gap:4px;margin:4px 0;padding:8px 6px;position:relative}',
    '.bs-steps li::before{position:absolute;top:-8px;left:-6px;width:22px;height:22px;font-size:13px}.bs-note{font-size:12.5px;margin-top:4px}.bs-actions{margin-top:8px}.bs-actions button{height:42px}}',
    '@media (max-height:350px){.bs-card{padding:10px 14px;font-size:13.5px;line-height:1.3}.bs-lead{display:none}.bs-head{margin-bottom:10px}.bs-steps li{padding:6px 4px}.bs-steps .bs-ico{width:28px;height:28px}.bs-actions button{height:38px}}',
    '@media (max-width:340px){.bs-card{padding:12px 12px;font-size:14.5px}.bs-head h2{font-size:17px}.bs-head img{width:44px;height:44px}.bs-steps li{padding:6px 8px;margin:5px 0}}'
  ].join('');

  /* ───────────── 界面 ───────────── */

  var deferredPrompt = null;   // Android / 电脑 Chrome 的系统安装框
  var installed = false;
  var btn = null, guide = null, card = null;
  var guideOpen = false;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  /** 这台设备上有没有可给出的安装方式。电脑上只有浏览器明确表示可安装时才提供入口。 */
  function eligible() {
    if (installed || isStandalone()) return false;
    return isMobile || !!deferredPrompt;
  }

  function stepsFor(t) {
    if (isInApp) return { lead: t.inAppLead, steps: t.inAppSteps, note: '' };
    if (isIOS) return isIOSOtherBrowser ? { lead: t.lead, steps: t.iosOtherSteps, note: t.iosOtherNote } : { lead: t.lead, steps: t.iosSteps, note: '' };
    if (isAndroid) return { lead: t.lead, steps: t.androidSteps, note: '' };
    return { lead: t.lead, steps: t.desktopSteps, note: '' };
  }

  function renderGuide() {
    var t = TEXT[lang()];
    var info = stepsFor(t);
    var html = '<div class="bs-head"><img src="icons/icon-192.png" alt=""><h2>' + t.title + '</h2></div>';
    if (installed) {
      html += '<p class="bs-lead">' + t.installed + '</p>';
    } else {
      html += '<p class="bs-lead">' + info.lead + '</p>';
      // 浏览器能直接弹出系统安装框时，一个按钮就够了，不必列步骤
      if (!deferredPrompt || isInApp) {
        html += '<ol class="bs-steps">';
        for (var i = 0; i < info.steps.length; i++) {
          html += '<li><span class="bs-ico">' + ICONS[info.steps[i][0]] + '</span><span>' + info.steps[i][1] + '</span></li>';
        }
        html += '</ol>';
        if (info.note) html += '<p class="bs-note">' + info.note + '</p>';
      }
    }
    html += '<div class="bs-actions">';
    if (deferredPrompt && !installed && !isInApp) html += '<button type="button" class="bs-primary" data-act="install">' + t.installNow + '</button>';
    html += '<button type="button" class="bs-secondary" data-act="close">' + t.close + '</button></div>';
    card.innerHTML = html;
    card.setAttribute('lang', lang() === 'zh' ? 'zh-CN' : 'en');
  }

  function renderButton() {
    btn.innerHTML = ICONS.download + '<span>' + TEXT[lang()].button + '</span>';
    btn.setAttribute('aria-label', TEXT[lang()].title);
  }

  function openGuide() {
    renderGuide();
    guide.classList.add('bs-show');
    guideOpen = true;
    try { window.localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* 忽略 */ }
  }

  function closeGuide() {
    guide.classList.remove('bs-show');
    guideOpen = false;
  }

  function doInstall() {
    var p = deferredPrompt;
    if (!p) return;
    deferredPrompt = null;
    try {
      p.prompt();
      if (p.userChoice && typeof p.userChoice.then === 'function') {
        p.userChoice.then(function (choice) {
          if (choice && choice.outcome === 'accepted') { installed = true; renderGuide(); }
          else closeGuide();
        }, function () { closeGuide(); });
      }
    } catch (e) { closeGuide(); }
  }

  function build() {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    btn = el('button', 'bs-install-btn');
    btn.type = 'button';
    btn.addEventListener('click', function (e) { e.stopPropagation(); openGuide(); });
    document.body.appendChild(btn);

    guide = el('div', 'bs-guide');
    guide.setAttribute('role', 'dialog');
    guide.setAttribute('aria-modal', 'true');
    card = el('div', 'bs-card');
    guide.appendChild(card);
    guide.addEventListener('click', function (e) {
      var node = e.target, act = null;
      while (node && node !== guide) {
        if (node.getAttribute && node.getAttribute('data-act')) { act = node.getAttribute('data-act'); break; }
        node = node.parentNode;
      }
      if (act === 'install') doInstall();
      else if (act === 'close' || e.target === guide) closeGuide();   // 点卡片以外的遮罩也关闭
    });
    document.body.appendChild(guide);
    renderButton();
  }

  /** 入口按钮只在标题页显示，不打扰孩子玩；语言切换后文字跟着变。 */
  var lastLang = null, lastShown = null;
  function sync() {
    var onTitle = !!(Game.state && Game.state.scene === 'title');
    var show = onTitle && eligible();
    if (show !== lastShown) {
      lastShown = show;
      btn.classList.toggle('bs-show', show);
      if (!show && guideOpen && !installed) closeGuide();
    }
    var l = lang();
    if (l !== lastLang) {
      lastLang = l;
      renderButton();
      if (guideOpen) renderGuide();
    }
  }

  function start() {
    try {
      build();
      sync();
      window.setInterval(function () { try { sync(); } catch (e) { /* 忽略 */ } }, 250);

      // 手机上首次访问时自动弹出一次教程；之后只通过右上角的按钮打开
      var seen = false;
      try { seen = window.localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { /* 忽略 */ }
      if (isMobile && !seen) {
        window.setTimeout(function () {
          try { if (eligible() && Game.state && Game.state.scene === 'title' && !guideOpen) openGuide(); } catch (e) { /* 忽略 */ }
        }, 900);
      }
    } catch (e) { /* 引导出错不影响游戏 */ }
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    if (isIOS) return;   // iOS 的浏览器都没有系统安装框，只能走分享菜单
    try { e.preventDefault(); } catch (err) { /* 忽略 */ }   // 不让浏览器自己弹，改由我们的按钮触发
    deferredPrompt = e;
    try { if (btn) { sync(); if (guideOpen) renderGuide(); } } catch (err) { /* 忽略 */ }
  });

  window.addEventListener('appinstalled', function () {
    installed = true;
    deferredPrompt = null;
    try { if (guideOpen) renderGuide(); sync(); } catch (err) { /* 忽略 */ }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
