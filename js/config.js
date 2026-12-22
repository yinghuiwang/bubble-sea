/*
 * 泡泡海洋 · 小小渔夫 —— 共享配置与模块契约（所有模块必须遵守，不得修改本文件）
 *
 * 面向 3~6 岁儿童的原创捕鱼类游戏：
 *   - 点屏幕任意位置 → 底部的小贝壳吐出泡泡飞向该点 → 泡泡包住小鱼 → 小鱼成为"好朋友"并得到星星
 *   - 没有失败、没有倒计时、没有金币消耗、泡泡无限；没打中也只有温柔的反馈
 *   - 不依赖文字（孩子不识字）：用图形、颜色、动画、声音表达；仅少量大号中文
 *   - 无广告、无外链、无联网、无第三方库；纯 Canvas 2D + WebAudio，双击 index.html 即可运行（file://）
 *
 * 技术约定：
 *   - 普通 <script>，不用 ES module / import / export；所有东西挂在全局 window.Game 上
 *   - 每个文件用 IIFE 包裹，'use strict'
 *   - 坐标单位一律是 CSS 像素；main.js 负责 devicePixelRatio 缩放，其他模块不要碰 DPR
 *   - Game.view = { w, h, s }：w/h 为当前画布 CSS 尺寸，s = Math.min(w, h) / 720 为统一缩放系数
 *     所有尺寸都应乘以 s，横屏竖屏、手机平板桌面都要可用
 *   - t 一律是"秒"（游戏开始后的累计时间），dt 也是秒
 *   - 绘制函数必须自己 ctx.save()/ctx.restore()，不得泄漏 transform / alpha / 样式
 *
 * ───────────── 模块契约 ─────────────
 *
 * js/art.js  →  Game.Art（纯绘制，无状态或仅有内部缓存）
 *   drawBackground(ctx, w, h, t)              海底背景：渐变海水、光束、沙地、海草、珊瑚、缓慢上升的小气泡
 *   drawFish(ctx, type, x, y, r, dir, t, opts) 画一只生物。type 为 FISH_TYPES 的元素；(x,y) 中心；r 身体半径(px)；
 *                                             dir = 1 朝右, -1 朝左；opts 可选 { silhouette:bool 剪影(图鉴未收集),
 *                                             happy:bool 开心表情(被泡泡包住时), alpha:number }
 *                                             需按 type.shape 分别绘制，带游动动画(尾巴摆动/眨眼)，大眼睛、圆润、可爱
 *   drawBubble(ctx, x, y, r, t)               半透明带高光的泡泡
 *   drawLauncher(ctx, x, y, angle, t, recoil) 底部的小贝壳发射器。(x,y) 为底座中心；angle 为朝向弧度(-PI/2 朝上)；
 *                                             recoil 0~1 表示刚发射后的后坐/张嘴动画
 *   drawStar(ctx, x, y, r, rotation, alpha)   五角星（黄色、圆角、带描边）
 *   drawSparkle(ctx, x, y, r, color, alpha)   小闪光粒子
 *
 * js/audio.js  →  Game.Audio（WebAudio 合成，不使用任何音频文件）
 *   unlock()            必须在首次用户手势里调用，创建/恢复 AudioContext；可重复调用
 *   play(name)          name ∈ 'tap' | 'shoot' | 'catch' | 'pop' | 'star' | 'rare' | 'cheer' | 'page'
 *                       未解锁或静音时静默返回，绝不抛异常
 *   startMusic() / stopMusic()   轻柔循环的背景旋律
 *   setMuted(bool) / isMuted()   静音状态存 localStorage('bubbleSea.muted')
 *
 * js/ui.js  →  Game.UI（界面层，画在最上面）
 *   draw(ctx, state, view, t)     按 state.scene 画：标题页 / 游戏 HUD / 图鉴 / 庆祝层 / 休息提醒
 *   handleTap(x, y, state, view)  返回 true 表示点击被 UI 消费（main 就不再发射泡泡）；
 *                                 UI 通过调用 Game.actions.* 改变状态，不直接改 state
 *   handleDrag(dy, state, view)   可选：图鉴内容较多时纵向滚动
 *
 * js/entities.js  →  Game.Entities（玩法实体与规则，不处理输入与画布）
 *   create()                       返回 world = { fishes:[], bubbles:[], particles:[], launcher:{x,y,angle,recoil} }
 *   update(world, dt, t, view)     生成/移动鱼、泡泡飞行与膨胀、碰撞、粒子；捕获时调用 Game.actions.onCatch(type, x, y)
 *   shoot(world, tx, ty, view)     朝 (tx,ty) 发射一个泡泡
 *   draw(ctx, world, view, t)      调用 Game.Art 画鱼、泡泡、发射器、粒子（不画背景、不画 UI）
 *
 * js/main.js  →  启动、画布/DPR/resize、输入、主循环、存档，并定义 Game.state 与 Game.actions
 *   Game.state = {
 *     scene: 'title' | 'play' | 'album',
 *     stars: number,                    累计星星
 *     caught: { [typeId]: number },     每种生物捕获次数（图鉴用）
 *     celebration: null | { kind:'milestone'|'newFriend', type?:FishType, time:number(已播放秒), duration:number },
 *     restReminder: boolean,            连续玩 REST_REMINDER_MINUTES 分钟后为 true
 *     muted: boolean
 *   }
 *   Game.actions = {
 *     startPlay(), openAlbum(), closeAlbum(), toggleMute(), dismissRest(),
 *     onCatch(type, x, y)               由 Entities 调用：加星、记图鉴、触发庆祝、存档、播放音效
 *   }
 *   每帧绘制顺序：Art.drawBackground → Entities.draw → UI.draw
 *   存档 key：localStorage('bubbleSea.save')，内容 { stars, caught }
 *
 * ───────────── 大型鱼扩展（v2） ─────────────
 *
 * FISH_TYPES 中 big:true 的是"大家伙"，一个泡泡包不住，需要 type.bubbles 个泡泡逐渐合成一个大泡泡：
 *   - 每个打中大鱼的泡泡都会"融合"进它身上的泡泡，泡泡随之长大一圈；
 *     第 k 个泡泡融合后半径 = r * lerp(BIG_BUBBLE_MIN, BIG_BUBBLE_FULL, k / type.bubbles)，r 为鱼的身体半径
 *     → 体型越大的鱼，最终需要的泡泡越大、需要的泡泡个数也越多
 *   - 融合满 type.bubbles 个时大泡泡完全包住大鱼 → 捕获，调用 Game.actions.onCatch(type, x, y)
 *   - 进度永不倒退、不衰减；身上已有泡泡的大鱼不会游出屏幕（到边缘掉头），保证孩子一定能完成
 *   - 大鱼不参与普通加权生成：同屏最多 BIG_MAX_ON_SCREEN 只，按 BIG_FIRST_DELAY / BIG_INTERVAL 单独出场
 *
 * Art.drawFish 新增 shape：'shark' | 'manta' | 'squid' | 'bluewhale'（同样要可爱、友善，不能吓人）
 * Art.drawBubble(ctx, x, y, r, t) 要能画得很大（r 可达 250px 以上）仍然好看
 *
 * Audio.play 新增：
 *   play('merge', { progress })   泡泡融合声，progress 0~1（已融合数/所需数），音高随 progress 逐级升高；opts 可省略
 *   play('bigCatch')              捕获大家伙的华丽号角 + 琶音，比 'rare' 和 'cheer' 更隆重（约 2 秒）
 *
 * Game.state.celebration 新增 kind:'bigCatch'：
 *   { kind:'bigCatch', type:FishType, isNew:boolean(该物种首次捕获), time, duration }
 *   捕获大鱼时一律播放 bigCatch（优先级高于 newFriend / milestone，不再另播 newFriend；跨过的里程碑仍在其后补播）
 *   UI 负责全屏的绚丽庆祝层；Entities 负责捕获点处的世界内特效（冲击波光环、烟花、彩虹闪光、大量星星）
 */
(function () {
  'use strict';

  var Game = (window.Game = window.Game || {});

  Game.view = { w: 0, h: 0, s: 1 };

  Game.CONFIG = {
    TITLE: '泡泡海洋',
    SUBTITLE: '小小渔夫',

    MAX_FISH: 9,                 // 同屏最多生物数
    MIN_FISH: 5,                 // 少于该数立即补充
    SPAWN_INTERVAL: 1.2,         // 秒
    BUBBLE_SPEED: 900,           // 泡泡飞行速度，px/s（需乘 view.s）
    BUBBLE_RADIUS: 70,           // 泡泡到达后膨胀到的半径（需乘 view.s）——故意很大，方便小手指
    HIT_SCALE: 1.35,             // 鱼的命中半径 = r * HIT_SCALE，故意宽松
    MILESTONE_EVERY: 20,         // 每累计多少颗星触发一次大庆祝
    REST_REMINDER_MINUTES: 15,   // 护眼休息提醒

    // 大型鱼（big:true）相关
    BIG_FIRST_DELAY: 10,         // 进入游戏后多少秒出现第一只大家伙
    BIG_INTERVAL: 20,            // 上一只大家伙离场/被捕获后，隔多少秒再来一只
    BIG_MAX_ON_SCREEN: 1,        // 同屏最多几只大家伙
    BIG_BUBBLE_MIN: 0.5,         // 融合进度为 0 时泡泡半径（× 鱼身体半径 r）
    BIG_BUBBLE_FULL: 1.5,        // 融合满时泡泡半径（× r），此时完全包住大鱼

    /*
     * shape：决定 Art.drawFish 的造型分支
     * size：身体半径（需乘 view.s）；speed：px/s（需乘 view.s）；stars：捕获得星；weight：出现权重
     * motion：'swim' 横向游动带轻微上下起伏 | 'float' 缓慢漂浮(水母/海马) | 'crawl' 贴近海底(螃蟹/海星)
     */
    FISH_TYPES: [
      { id: 'orange',   name: '小橙鱼', shape: 'fish',     color: '#ff9a3c', color2: '#fff3d6', size: 38, speed: 90,  stars: 1, weight: 10, motion: 'swim'  },
      { id: 'blue',     name: '小蓝鱼', shape: 'fish',     color: '#4db8ff', color2: '#ffe66d', size: 36, speed: 110, stars: 1, weight: 10, motion: 'swim'  },
      { id: 'pink',     name: '粉粉鱼', shape: 'fish',     color: '#ff8fb8', color2: '#ffd9e8', size: 40, speed: 80,  stars: 1, weight: 8,  motion: 'swim'  },
      { id: 'puffer',   name: '河豚',   shape: 'puffer',   color: '#ffd84d', color2: '#fff8d9', size: 46, speed: 60,  stars: 2, weight: 6,  motion: 'swim'  },
      { id: 'jelly',    name: '水母',   shape: 'jelly',    color: '#c9a0ff', color2: '#f3e8ff', size: 44, speed: 40,  stars: 2, weight: 6,  motion: 'float' },
      { id: 'crab',     name: '小螃蟹', shape: 'crab',     color: '#ff6b5e', color2: '#ffc2b8', size: 42, speed: 55,  stars: 2, weight: 5,  motion: 'crawl' },
      { id: 'seahorse', name: '海马',   shape: 'seahorse', color: '#ffb347', color2: '#ffe2a8', size: 44, speed: 45,  stars: 2, weight: 5,  motion: 'float' },
      { id: 'octopus',  name: '小章鱼', shape: 'octopus',  color: '#ff7eb6', color2: '#ffd0e4', size: 50, speed: 55,  stars: 3, weight: 4,  motion: 'swim'  },
      { id: 'turtle',   name: '海龟',   shape: 'turtle',   color: '#5fcf80', color2: '#c8f2a8', size: 56, speed: 45,  stars: 3, weight: 4,  motion: 'swim'  },
      { id: 'starfish', name: '海星',   shape: 'starfish', color: '#ffa94d', color2: '#ffe0b0', size: 40, speed: 25,  stars: 3, weight: 3,  motion: 'crawl' },
      { id: 'whale',    name: '小鲸鱼', shape: 'whale',    color: '#6aa9ff', color2: '#e6f2ff', size: 78, speed: 50,  stars: 5, weight: 2,  motion: 'swim'  },
      { id: 'rainbow',  name: '彩虹鱼', shape: 'rainbow',  color: '#ff6fa5', color2: '#ffffff', size: 48, speed: 140, stars: 8, weight: 1,  motion: 'swim', rare: true },

      // ── 大家伙：big:true，需要 bubbles 个泡泡合成大泡泡才能捕获；weight 仅用于大鱼之间的相对出场概率 ──
      { id: 'shark',     name: '大鲨鱼', shape: 'shark',     color: '#8fb4d9', color2: '#f2f8ff', size: 96,  speed: 55, stars: 10, weight: 4, motion: 'swim', big: true, bubbles: 3 },
      { id: 'manta',     name: '魔鬼鱼', shape: 'manta',     color: '#5b7fd6', color2: '#eef3ff', size: 108, speed: 45, stars: 12, weight: 3, motion: 'swim', big: true, bubbles: 4 },
      { id: 'squid',     name: '大乌贼', shape: 'squid',     color: '#ff8a70', color2: '#ffe1d6', size: 120, speed: 40, stars: 15, weight: 3, motion: 'swim', big: true, bubbles: 5 },
      { id: 'bluewhale', name: '大蓝鲸', shape: 'bluewhale', color: '#3f7fd9', color2: '#dcecff', size: 150, speed: 32, stars: 20, weight: 2, motion: 'swim', big: true, bubbles: 6 }
    ]
  };
})();
