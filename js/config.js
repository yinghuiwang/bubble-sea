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
 *
 * ───────────── 语音播报与更多生物（v3） ─────────────
 *
 * 捕获时用小女孩音色播报抓到的是什么：小鱼「抓到小橙鱼啦！」，大家伙「哇！抓到大鲨鱼啦！」
 *
 * js/voice-data.js（由 tools/gen-voice.mjs 生成，不要手改；在 config.js 之后、audio.js 之前加载）
 *   Game.VOICE_DATA = { [typeId]: 'data:audio/mpeg;base64,...' }   每种生物一段预先合成好的 MP3（单声道）
 *
 * Audio.say(typeId, opts)   播报某种生物；opts 可省略：{ priority: 0 普通 | 1 重要(大家伙/新朋友), delay: 秒 }
 *   - 从 Game.VOICE_DATA[typeId] 懒解码（decodeAudioData）并缓存 AudioBuffer；走独立的语音总线，音量高于音效
 *   - 播报期间背景音乐和音效自动压低（ducking），播完恢复
 *   - 孩子连续快速捕获时不能越说越滞后：正在播报时，新的同级播报只保留"最新的一条"等当前说完再播
 *     （等待超过约 1.2 秒就丢弃）；priority 更高的播报会柔和地打断当前这条
 *   - 没有该 id 的数据但浏览器支持 speechSynthesis 时，回退为朗读
 *     CONFIG.VOICE_PHRASE / VOICE_PHRASE_BIG（lang zh-CN，调高 pitch）；都没有就静默
 *   - 受静音开关控制；未 unlock、任何异常都静默返回
 *
 * main.js 的 onCatch 里调用 Audio.say(type.id, { priority, delay })
 *
 * Art.drawFish 新增 shape：
 *   小型：'clown' 小丑鱼 | 'shrimp' 小虾 | 'angel' 神仙鱼 | 'snail' 海螺 | 'hermit' 寄居蟹 | 'lobster' 小龙虾 | 'eel' 小海鳗
 *         | 'lantern' 灯笼鱼 | 'penguin' 小企鹅 | 'seal' 小海豹 | 'sword' 小剑鱼 | 'dolphin' 小海豚 | 'golden' 金闪闪(稀有)
 *   大型：'bigturtle' 大海龟 | 'narwhal' 独角鲸 | 'orca' 虎鲸
 *
 * ───────────── 更多语音播报（v4） ─────────────
 *
 * Audio.say(key, opts) 的第一个参数从"生物 id"推广为"语音 key"，共三类：
 *   typeId              捕获播报，如 'orange' →「抓到小橙鱼啦！」
 *   'intro.' + typeId   生物的自我介绍（FISH_TYPES[i].intro），如 'intro.orange' →「我是小橙鱼，我最喜欢和朋友们一起游泳。」
 *   'ui.*'              界面语音，见 CONFIG.UI_VOICE
 * js/voice-data.js 同时提供：
 *   Game.VOICE_DATA[key]   预合成的 MP3 data URI
 *   Game.VOICE_TEXT[key]   对应的文字（speechSynthesis 回退时朗读它；也可用于界面显示）
 *
 * Audio.stopVoice()   立即柔和停止当前语音并清空排队（关闭介绍卡片、关闭图鉴时调用）
 * Audio.say 的 priority: 1 会立即打断正在播的任何语音（含同级）；priority 0 之间只保留最新一条、过期丢弃
 *
 * 图鉴「我的好朋友」里点击生物：
 *   已收集 → 弹出介绍卡片：大图（会动、开心表情）+ 名字 + type.intro 文字，并 Audio.say('intro.' + id, { priority: 1 })
 *   未收集 → 格子晃一晃，Audio.say('ui.unknown')
 * 其他语音时机（由 main / entities 触发）：开始游戏 'ui.start'、打开图鉴 'ui.album'、里程碑 'ui.great'、
 *   大家伙出场 'ui.big'、休息提醒 'ui.rest'
 *
 * ───────────── 中英文双语（v5） ─────────────
 *
 * js/i18n.js（在 voice-data.js 之后、art.js 之前加载）→ Game.i18n
 *   Game.i18n.lang            当前语言 'en' | 'zh'。首次打开跟随浏览器语言（首选语言为中文用 zh，其余用 en）；
 *                             用户手动切换后存 localStorage('bubbleSea.lang')，之后以保存的选择为准
 *   Game.i18n.set(lang)       切换语言：更新 lang，并把 Game.VOICE_DATA / Game.VOICE_TEXT 指向该语言的语音表
 *   Game.i18n.t(key)          界面文案。key：title | subtitle | album | newFriend | newBadge | great | bigCatch | rest | langButton
 *                             （langButton 是"切到另一种语言"的按钮文字：英文界面下为 '中文'，中文界面下为 'EN'）
 *   Game.i18n.name(type)      生物名字（en 取 type.nameEn，zh 取 type.name）
 *   Game.i18n.intro(type)     生物自我介绍（en 取 type.introEn，zh 取 type.intro）
 *   Game.i18n.isCJK()         当前语言是否按"逐字"排版（zh 为 true；en 需按单词折行、标题按整词绘制）
 * 界面上所有文字都必须通过 Game.i18n 取，不得再写死中文；也不要再直接读 CONFIG.TITLE / type.name / type.intro。
 *
 * js/voice-data.js：Game.VOICE_ALL = { zh: { data:{key:dataURI}, text:{key:文字} }, en: { data, text } }
 *   Game.VOICE_DATA / Game.VOICE_TEXT 由 i18n 指向当前语言的 data / text（key 不变：typeId、'intro.'+typeId、'ui.*'）
 *   → Audio 的解码缓存必须按语言区分；语言切换后 say 同一个 key 要播新语言的语音；
 *     speechSynthesis 回退的 lang 随 Game.i18n.lang 取 'en-US' / 'zh-CN'
 *
 * Game.state.lang 与 Game.i18n.lang 同步；Game.actions.toggleLang() 在 en / zh 之间切换（main 实现：
 *   i18n.set → 同步 state.lang → Audio.stopVoice() → 更新 document.title 和 <html lang>）
 * UI：标题页放一个语言切换按钮（显示 i18n.t('langButton')）→ Game.actions.toggleLang()
 *
 * ───────────── 触屏设备与安全区（v6） ─────────────
 *
 * 同一份代码同时用于电脑浏览器和手机/平板（含"添加到主屏幕"后的全屏 PWA）。不做设备判断分支：
 * 输入统一走 Pointer Events，布局统一按安全区计算；电脑上安全区全为 0，行为与之前完全一致。
 *   Game.view.safe = { top, right, bottom, left }   各边的安全区内边距（CSS 像素，≥ 0）
 *   由 main.js 在启动、resize、横竖屏切换时从 CSS env(safe-area-inset-*) 读出并原地更新。
 * 规则（画布铺满整个屏幕，包括刘海、圆角和底部手势条区域）：
 *   - 背景、遮罩、庆祝特效照常铺满整个画布（0,0,w,h）
 *   - 所有可点击的按钮、HUD、文字、面板/卡片的内容必须落在安全区内：
 *       左右各让出 safe.left / safe.right，顶部让出 safe.top，底部让出 safe.bottom
 *   - 发射器底座上移 safe.bottom；贴底爬行的生物、鱼的活动范围的上下界也相应让出 safe.top / safe.bottom
 *   - Game.view.safe 缺失时按全 0 处理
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

    // 语音播报（v3）：{name} 会被替换成生物名字
    VOICE_PHRASE: '抓到{name}啦！',
    VOICE_PHRASE_BIG: '哇！抓到{name}啦！',

    // 英文播报（v5）：{a} 会被替换成 a / an（nameEn 以元音开头用 an；专有名字如 Goldie 不加冠词），{name} 为小写的 nameEn
    VOICE_PHRASE_EN: 'You caught {a}{name}!',
    VOICE_PHRASE_BIG_EN: 'Wow! You caught {a}{name}!',
    NO_ARTICLE_EN: ['golden'],
    UI_VOICE_EN: {
      'ui.start':   "Let's go find our ocean friends!",
      'ui.album':   'These are all my friends. Tap one to hear it talk!',
      'ui.unknown': "We haven't found this friend yet. Let's look for it in the sea!",
      'ui.great':   "Awesome! You're amazing!",
      'ui.big':     'Here comes a big one! Blow lots of bubbles to wrap it up!',
      'ui.rest':    "You've played for a while. Time to rest your eyes!"
    },

    // 界面语音（v4）：key 即 Game.VOICE_DATA / Audio.say 用的 key
    UI_VOICE: {
      'ui.start':   '我们一起去找海洋朋友吧！',
      'ui.album':   '这些都是我的好朋友，点一点，听它们说话吧！',
      'ui.unknown': '这个朋友还没找到，快去大海里找找吧！',
      'ui.great':   '太棒了！你真厉害！',
      'ui.big':     '大家伙来啦！多吐几个泡泡，把它包起来！',
      'ui.rest':    '玩了好久啦，休息一下眼睛吧！'
    },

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
      { id: 'orange',   name: '小橙鱼', intro: '我是小橙鱼，我最喜欢和朋友们一起游泳。', nameEn: "Orange Fish", introEn: "I'm an orange fish. I love swimming with my friends.", shape: 'fish',     color: '#ff9a3c', color2: '#fff3d6', size: 38, speed: 90,  stars: 1, weight: 10, motion: 'swim'  },
      { id: 'blue',     name: '小蓝鱼', intro: '我是小蓝鱼，我游得可快啦。', nameEn: "Blue Fish", introEn: "I'm a blue fish. I can swim really fast!", shape: 'fish',     color: '#4db8ff', color2: '#ffe66d', size: 36, speed: 110, stars: 1, weight: 10, motion: 'swim'  },
      { id: 'pink',     name: '粉粉鱼', intro: '我是粉粉鱼，我喜欢在珊瑚旁边玩。', nameEn: "Pink Fish", introEn: "I'm a pink fish. I like to play by the coral.", shape: 'fish',     color: '#ff8fb8', color2: '#ffd9e8', size: 40, speed: 80,  stars: 1, weight: 8,  motion: 'swim'  },
      { id: 'puffer',   name: '河豚', intro: '我是河豚，一生气就会鼓成一个圆球。', nameEn: "Pufferfish", introEn: "I'm a pufferfish. When I get mad, I puff up like a ball!",   shape: 'puffer',   color: '#ffd84d', color2: '#fff8d9', size: 46, speed: 60,  stars: 2, weight: 6,  motion: 'swim'  },
      { id: 'jelly',    name: '水母', intro: '我是水母，我的身体软软的，像一把小雨伞。', nameEn: "Jellyfish", introEn: "I'm a jellyfish. My body is soft, like a little umbrella.",   shape: 'jelly',    color: '#c9a0ff', color2: '#f3e8ff', size: 44, speed: 40,  stars: 2, weight: 6,  motion: 'float' },
      { id: 'crab',     name: '小螃蟹', intro: '我是小螃蟹，我喜欢横着走路。', nameEn: "Crab", introEn: "I'm a crab. I like to walk sideways.", shape: 'crab',     color: '#ff6b5e', color2: '#ffc2b8', size: 42, speed: 55,  stars: 2, weight: 5,  motion: 'crawl' },
      { id: 'seahorse', name: '海马', intro: '我是海马，我的尾巴可以卷住海草。', nameEn: "Seahorse", introEn: "I'm a seahorse. My tail can hold on to seaweed.",   shape: 'seahorse', color: '#ffb347', color2: '#ffe2a8', size: 44, speed: 45,  stars: 2, weight: 5,  motion: 'float' },
      { id: 'octopus',  name: '小章鱼', intro: '我是小章鱼，我有八条长长的手臂。', nameEn: "Octopus", introEn: "I'm an octopus. I have eight long arms.", shape: 'octopus',  color: '#ff7eb6', color2: '#ffd0e4', size: 50, speed: 55,  stars: 3, weight: 4,  motion: 'swim'  },
      { id: 'turtle',   name: '海龟', intro: '我是海龟，我背着硬硬的壳慢慢游。', nameEn: "Sea Turtle", introEn: "I'm a sea turtle. I swim slowly with my hard shell.",   shape: 'turtle',   color: '#5fcf80', color2: '#c8f2a8', size: 56, speed: 45,  stars: 3, weight: 4,  motion: 'swim'  },
      { id: 'starfish', name: '海星', intro: '我是海星，我有五个角，像天上的星星。', nameEn: "Starfish", introEn: "I'm a starfish. I have five arms, like a star in the sky.",   shape: 'starfish', color: '#ffa94d', color2: '#ffe0b0', size: 40, speed: 25,  stars: 3, weight: 3,  motion: 'crawl' },
      { id: 'whale',    name: '小鲸鱼', intro: '我是小鲸鱼，我会从头顶喷出水花。', nameEn: "Baby Whale", introEn: "I'm a baby whale. I can spray water from the top of my head.", shape: 'whale',    color: '#6aa9ff', color2: '#e6f2ff', size: 78, speed: 50,  stars: 5, weight: 2,  motion: 'swim'  },
      { id: 'rainbow',  name: '彩虹鱼', intro: '我是彩虹鱼，我的身上有七种颜色。', nameEn: "Rainbow Fish", introEn: "I'm a rainbow fish. I have seven colors on my body.", shape: 'rainbow',  color: '#ff6fa5', color2: '#ffffff', size: 48, speed: 140, stars: 8, weight: 1,  motion: 'swim', rare: true },

      // ── v3 新增的小伙伴 ──
      { id: 'clown',    name: '小丑鱼', intro: '我是小丑鱼，我住在海葵里面。', nameEn: "Clownfish", introEn: "I'm a clownfish. I live inside a sea anemone.", shape: 'clown',    color: '#ff7a2f', color2: '#ffffff', size: 38, speed: 95,  stars: 1, weight: 9, motion: 'swim'  },
      { id: 'shrimp',   name: '小虾', intro: '我是小虾，我会一弹一弹地往后游。', nameEn: "Shrimp", introEn: "I'm a shrimp. I flick my tail to swim backwards.",   shape: 'shrimp',   color: '#ff9e8a', color2: '#ffe3dc', size: 34, speed: 85,  stars: 1, weight: 8, motion: 'swim'  },
      { id: 'angel',    name: '神仙鱼', intro: '我是神仙鱼，我的鳍又长又漂亮。', nameEn: "Angelfish", introEn: "I'm an angelfish. My fins are long and pretty.", shape: 'angel',    color: '#ffd23f', color2: '#5b6ee1', size: 42, speed: 70,  stars: 2, weight: 7, motion: 'swim'  },
      { id: 'snail',    name: '海螺', intro: '我是海螺，把我放在耳边，能听到大海的声音。', nameEn: "Sea Snail", introEn: "I'm a sea snail. Hold my shell to your ear, and you can hear the sea.",   shape: 'snail',    color: '#f4a6c0', color2: '#fff0c9', size: 38, speed: 20,  stars: 2, weight: 5, motion: 'crawl' },
      { id: 'hermit',   name: '寄居蟹', intro: '我是寄居蟹，我把贝壳当成我的家。', nameEn: "Hermit Crab", introEn: "I'm a hermit crab. A seashell is my home.", shape: 'hermit',   color: '#ff8c5a', color2: '#d9b38c', size: 42, speed: 40,  stars: 2, weight: 5, motion: 'crawl' },
      { id: 'lobster',  name: '小龙虾', intro: '我是小龙虾，我有两只大钳子。', nameEn: "Lobster", introEn: "I'm a lobster. I have two big claws.", shape: 'lobster',  color: '#e8503a', color2: '#ffb3a3', size: 46, speed: 45,  stars: 2, weight: 4, motion: 'crawl' },
      { id: 'eel',      name: '小海鳗', intro: '我是小海鳗，我的身体长长的，喜欢躲在洞里。', nameEn: "Eel", introEn: "I'm an eel. My body is long, and I like to hide in holes.", shape: 'eel',      color: '#7ed6a5', color2: '#eaffd9', size: 46, speed: 75,  stars: 2, weight: 5, motion: 'swim'  },
      { id: 'lantern',  name: '灯笼鱼', intro: '我是灯笼鱼，我头上有一盏小灯，可以照亮黑黑的深海。', nameEn: "Lantern Fish", introEn: "I'm a lantern fish. The little light on my head lights up the dark, deep sea.", shape: 'lantern',  color: '#7a6ad8', color2: '#ffe66d', size: 44, speed: 55,  stars: 3, weight: 4, motion: 'swim'  },
      { id: 'penguin',  name: '小企鹅', intro: '我是小企鹅，我不会飞，可是我游泳很厉害。', nameEn: "Penguin", introEn: "I'm a penguin. I can't fly, but I'm a great swimmer.", shape: 'penguin',  color: '#3d4a66', color2: '#ffffff', size: 48, speed: 100, stars: 3, weight: 4, motion: 'swim'  },
      { id: 'seal',     name: '小海豹', intro: '我是小海豹，我喜欢躺着晒太阳。', nameEn: "Seal", introEn: "I'm a seal. I love lying in the sun.", shape: 'seal',     color: '#b8c4d6', color2: '#f4f7fb', size: 54, speed: 65,  stars: 3, weight: 4, motion: 'swim'  },
      { id: 'sword',    name: '小剑鱼', intro: '我是小剑鱼，我游得像箭一样快。', nameEn: "Swordfish", introEn: "I'm a swordfish. I swim as fast as an arrow.", shape: 'sword',    color: '#5aa0e6', color2: '#eaf4ff', size: 50, speed: 150, stars: 3, weight: 3, motion: 'swim'  },
      { id: 'dolphin',  name: '小海豚', intro: '我是小海豚，我很聪明，喜欢跳出水面。', nameEn: "Dolphin", introEn: "I'm a dolphin. I'm very smart, and I love jumping out of the water.", shape: 'dolphin',  color: '#6fc3e8', color2: '#f0faff', size: 64, speed: 120, stars: 5, weight: 3, motion: 'swim'  },
      { id: 'golden',   name: '金闪闪', intro: '我是金闪闪，我全身金灿灿的，很难遇到我哦。', nameEn: "Goldie", introEn: "I'm Goldie. I shine like gold, and I'm very hard to find!", shape: 'golden',   color: '#ffc93c', color2: '#fff6c9', size: 46, speed: 150, stars: 8, weight: 1, motion: 'swim', rare: true },

      // ── 大家伙：big:true，需要 bubbles 个泡泡合成大泡泡才能捕获；weight 仅用于大鱼之间的相对出场概率 ──
      { id: 'shark',     name: '大鲨鱼', intro: '我是大鲨鱼，别害怕，我是你的好朋友。', nameEn: "Shark", introEn: "I'm a shark. Don't be scared, I'm your friend.", shape: 'shark',     color: '#8fb4d9', color2: '#f2f8ff', size: 96,  speed: 55, stars: 10, weight: 4, motion: 'swim', big: true, bubbles: 3 },
      { id: 'manta',     name: '魔鬼鱼', intro: '我是魔鬼鱼，我游泳的时候，像在水里飞。', nameEn: "Manta Ray", introEn: "I'm a manta ray. When I swim, it looks like I'm flying.", shape: 'manta',     color: '#5b7fd6', color2: '#eef3ff', size: 108, speed: 45, stars: 12, weight: 3, motion: 'swim', big: true, bubbles: 4 },
      { id: 'squid',     name: '大乌贼', intro: '我是大乌贼，遇到危险，我会喷出黑黑的墨汁。', nameEn: "Giant Squid", introEn: "I'm a giant squid. When I'm in danger, I squirt black ink.", shape: 'squid',     color: '#ff8a70', color2: '#ffe1d6', size: 120, speed: 40, stars: 15, weight: 3, motion: 'swim', big: true, bubbles: 5 },
      { id: 'bluewhale', name: '大蓝鲸', intro: '我是大蓝鲸，我是世界上最大的动物。', nameEn: "Blue Whale", introEn: "I'm a blue whale. I'm the biggest animal in the world.", shape: 'bluewhale', color: '#3f7fd9', color2: '#dcecff', size: 150, speed: 32, stars: 20, weight: 2, motion: 'swim', big: true, bubbles: 6 },
      { id: 'bigturtle', name: '大海龟', intro: '我是大海龟，我可以活很久很久。', nameEn: "Giant Turtle", introEn: "I'm a giant turtle. I can live for a very, very long time.", shape: 'bigturtle', color: '#4fb87a', color2: '#d8f5b8', size: 100, speed: 40, stars: 10, weight: 4, motion: 'swim', big: true, bubbles: 3 },
      { id: 'narwhal',   name: '独角鲸', intro: '我是独角鲸，我头上有一根长长的角，其实那是我的牙齿。', nameEn: "Narwhal", introEn: "I'm a narwhal. I have a long horn on my head. It's really a tooth!", shape: 'narwhal',   color: '#9fb8e8', color2: '#f5f8ff', size: 112, speed: 48, stars: 12, weight: 3, motion: 'swim', big: true, bubbles: 4 },
      { id: 'orca',      name: '虎鲸', intro: '我是虎鲸，我的身上黑白相间，像穿了一件礼服。', nameEn: "Orca", introEn: "I'm an orca. I'm black and white, like I'm wearing a fancy suit.",   shape: 'orca',      color: '#2f3a52', color2: '#ffffff', size: 128, speed: 42, stars: 16, weight: 3, motion: 'swim', big: true, bubbles: 5 }
    ]
  };
})();
