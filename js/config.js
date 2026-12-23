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
 *
 * ───────────── 游戏设置、难度与道具（v7） ─────────────
 *
 * 仍然没有失败、没有倒计时惩罚。难度只改变"好不好抓"，道具只带来额外的惊喜。
 *
 * 【难度】CONFIG.DIFFICULTY = { default, order:[id...], levels:{ [id]: 等级 } }
 *   Game.difficulty() 返回当前等级对象（读 Game.state.difficulty，缺省用 default），字段：
 *     id          'easy' | 'normal' | 'hard'
 *     speed       生物游动速度倍率（小型和大型都乘）
 *     hit         命中半径倍率：命中半径 = r * HIT_SCALE * hit
 *     bubble      泡泡半径倍率：BUBBLE_RADIUS * bubble
 *     bigBubbles  大家伙所需泡泡数的增减：need = clamp(type.bubbles + bigBubbles, 2, 9)（只对之后出场的大家伙生效）
 *     starMul     得星倍率（main 在 onCatch 里结算，向上取整）
 *     itemDrop    道具掉落概率倍率
 *   Entities 每次用到这些量时都现取 Game.difficulty()，切换难度后立即生效，不需要重开。
 *
 * 【道具】CONFIG.ITEMS = [{ id, name, nameEn, color, weight, duration?, ...参数 }]；Game.itemById(id) 取定义
 *   有 duration 的是"持续型"，没有的是"立即型"。六种：
 *     giant   超级泡泡（持续）：泡泡半径再 × item.bubbleScale；打中大家伙一次算 item.mergeCount 个泡泡
 *     freeze  冰雪花（持续）：所有生物速度 × item.speedMul，世界里飘雪花/冰晶
 *     magnet  小磁铁（持续）：点哪里都自动瞄准离点击处最近的生物，泡泡飞行中持续追踪它
 *     double  双倍星星（持续）：得星 × item.starMul（main 结算；Entities 的星星特效可以更多）
 *     rain    泡泡雨（立即）：item.count 个泡泡在约 1.5 秒内从上方落下，逐个对准屏幕上的生物
 *             （先小型生物，多余的落到大家伙身上各算一次融合），照常经 onCatch 捕获
 *     bait    小鱼饵（立即）：马上从两侧游进 item.count 只小型生物（可暂时超过 MAX_FISH），其中至少 item.rare 只稀有生物
 *
 * Game.state 新增（main 维护）：
 *   difficulty: 'easy' | 'normal' | 'hard'      存 localStorage('bubbleSea.settings') = { difficulty }
 *   settingsOpen: boolean                        设置面板是否打开（任何 scene 都可以打开；打开时世界暂停更新）
 *   items: { [itemId]: number }                  道具库存（每种最多 ITEM_MAX_STACK），随存档保存（save 里加 items）
 *   effects: { [itemId]: { left, total } }       正在生效的持续型道具，left 为剩余秒数；到 0 即删除该键
 *                                                只在 scene === 'play' 且未暂停、设置未打开时倒计时
 *   itemDrop: null | { item, x, y, time, duration }   刚爆出的道具（用于"弹出 → 飞进道具栏"动画），time 由 main 推进，播完置 null
 * Game.actions 新增（main 实现）：
 *   openSettings() / closeSettings()
 *   setDifficulty(id)        更新 state.difficulty、保存、Audio.play('tap')、Audio.say('ui.diff.' + id, { priority: 1 })
 *   useItem(id)              仅 scene === 'play' 且库存 > 0 时有效，返回是否使用成功：库存 -1；
 *                            持续型 → effects[id] = { left: duration, total: duration }（已在生效则重新计满）；
 *                            然后 Entities.useItem(world, item, view)、Audio.play('itemUse', { id })、
 *                            Audio.say('item.' + id, { priority: 1 })、存档
 * 道具掉落（main.onCatch 内结算，在加星之后）：
 *   概率 = 基础概率 × Game.difficulty().itemDrop，上限 1；基础概率：大家伙 ITEM_DROP_BIG、稀有 ITEM_DROP_RARE、
 *   stars ≥ ITEM_DROP_SPECIAL_STARS 的其他生物 ITEM_DROP_SPECIAL，其余为 0。
 *   存档里从未掉过道具时，第一只大家伙或稀有生物必掉（让孩子尽早发现这个玩法）。
 *   掉落时按 item.weight 加权随机（已满 ITEM_MAX_STACK 的不参与；全满则不掉）→ items[id] += 1 →
 *   state.itemDrop = { item, x, y, time: 0, duration: ITEM_DROP_ANIM } → Audio.play('itemDrop') →
 *   本次打开游戏后的第一次掉落再说一句 Audio.say('ui.item', { priority: 0, delay: 2.2 }) → 存档
 *
 * Entities 新增：
 *   useItem(world, item, view)   立即型道具在这里生效（rain / bait）；所有道具都在发射器处放一圈使用特效
 *   持续型效果由 Entities 在 update / shoot / draw 中自行读取 Game.state.effects[id] 是否存在
 *
 * Art 新增：
 *   drawItemIcon(ctx, itemId, x, y, r, t, opts)   画道具图标，(x,y) 中心，r 为外接半径；圆润、鲜艳、一眼能认出，
 *                                                 不带底板（底板由 UI 画）；opts 可选 { alpha }；未知 id 画一个礼物盒
 *   drawGear(ctx, x, y, r, color)                 设置按钮用的圆润齿轮
 *   drawSnow(ctx, w, h, t, alpha)                 冰雪花生效时盖在世界上的飘雪层（很淡，不遮挡生物）
 *
 * Audio.play 新增：
 *   'itemDrop'                道具爆出的清脆"叮铃"上行音（约 0.6 秒）
 *   'itemUse', { id }         使用道具，六种各不相同、符合各自气质（giant 厚实的"啵嗡"，freeze 冰晶叮咚，
 *                             magnet 嗡嗡上滑，double 闪亮双音，rain 一串下落的泡泡声，bait 俏皮的"咕噜"）；id 缺省时用通用音
 *   'effectEnd'               持续型道具结束时的轻柔提示音（main 在效果到期时播放）
 *
 * UI 新增：
 *   设置按钮（齿轮）：标题页放在语言按钮右侧；游戏中放在右上角按钮组里 → Game.actions.openSettings()
 *   设置面板（state.settingsOpen 时画在最上层，带半透明遮罩，点遮罩或关闭按钮 → closeSettings()）：
 *     标题 i18n.t('settings')；
 *     难度：CONFIG.DIFFICULTY.order 的三个大按钮并排，当前项高亮，每项用图形表达难度（如 1 / 2 / 3 条小鱼或星星）
 *           + i18n.t('diff.' + id) 文字，下方一行 i18n.t('diffHint.' + state.difficulty) 说明 → setDifficulty(id)
 *     声音：开关 → toggleMute()；语言：按钮 → toggleLang()
 *   道具栏（仅 scene === 'play'）：库存 > 0 或正在生效的道具各显示一个圆形按钮（Art.drawItemIcon + 数量角标），
 *     放在左下角、发射器左侧的安全区内横向排开，放不下时向上折行；按钮直径不小于 56px，方便小手指。
 *     点击 → Game.actions.useItem(id)（handleTap 返回 true，不发射泡泡）。
 *     正在生效的道具：按钮外圈画剩余时间的环形进度（effects[id].left / total），并轻轻发光。
 *     库存为 0 且未生效的道具不显示。
 *   道具爆出动画（state.itemDrop 非空时，画在庆祝层之上）：图标在 (x,y) 处放大弹出、带光芒和 i18n.t('itemGet')
 *     与 Game.i18n.itemName(item)，随后沿弧线飞进道具栏里它的位置，落位时按钮弹一下。
 *
 * i18n 新增：t('settings' | 'difficulty' | 'diff.easy' | 'diff.normal' | 'diff.hard' | 'diffHint.easy' | 'diffHint.normal'
 *   | 'diffHint.hard' | 'sound' | 'language' | 'on' | 'off' | 'itemGet' | 'close')；Game.i18n.itemName(item)
 * 语音新增 key（已在 UI_VOICE / UI_VOICE_EN 中）：'ui.item'、'ui.diff.easy|normal|hard'、'item.' + itemId
 *
 * ───────────── 各有特点的游动方式（v8） ─────────────
 *
 * 每种生物多一个字段 move（游动方式），Entities 按它决定"怎么动"；speed 仍是该生物的平均前进速度（px/s，乘 view.s），
 * 难度倍率、冰雪花减速、小鱼饵进场加速照常叠加在上面。motion（swim/float/crawl）仍决定活动的水层，不变。
 * 方式的默认参数在 CONFIG.MOVE_STYLES[move]，单个生物可用 moveOpts 覆盖其中的字段。
 *   cruise    匀速巡游，轻微上下起伏（普通小鱼）
 *   dart      冲一下、滑一会儿：短促加速后减速滑行，循环（小蓝鱼、小丑鱼这类灵活的小鱼）
 *   sprint    直线快冲，几乎不起伏，偶尔一次更快的冲刺（剑鱼）
 *   zigzag    之字形：斜上、斜下交替折线前进，转折干脆（彩虹鱼、金闪闪、小企鹅）
 *   wave      大幅度正弦路线，身体跟着路线抬头低头（海鳗、魔鬼鱼）
 *   leap      连续的跃起弧线：向上跃起再俯冲，像在跳出水面（海豚、虎鲸、小海豹幅度小一些）
 *   glide     慢而稳：划一下水、滑行很久，速度缓慢起伏，上下几乎不动（海龟、鲸、鲨鱼）
 *   pulse     喷射式：一收一放。收缩时向前（水母是向上）窜一段，然后慢慢滑行/下沉（水母、章鱼、乌贼）
 *   hover     悬停漂移：大部分时间慢慢漂，原地小幅上下浮动，偶尔换个方向挪一小段（海马、河豚、神仙鱼、灯笼鱼）
 *   backflick 倒着弹：身体朝一个方向，却一弹一弹地向后退着走（小虾；小龙虾偶尔也这样）
 *   scuttle   横着急走急停：快速小跑一段、停一下、可能掉头再跑（螃蟹、寄居蟹、小龙虾）
 *   creep     极慢的匀速爬行，几乎看不出起伏（海螺、海星）
 * 要求：
 *   - 一眼能看出不同生物动法不同，但都必须抓得住：任何方式的瞬时速度不超过 speed 的 maxBoost 倍，
 *     停顿/滑行阶段要足够长；简单难度下尤其要从容
 *   - 朝向（dir）跟随实际水平运动方向；backflick 例外（朝向与前进方向相反）
 *   - 大家伙被泡泡包住后的减速、到边缘掉头、不游出屏幕等既有规则保持不变
 *   - 进出屏幕、补充生成、数量上下限等既有规则保持不变；不同方式不能让生物卡在屏幕外或长时间出不来
 *   - Art.drawFish 的 opts 新增可选字段 effort（0~1，当前用力程度：冲刺/收缩时接近 1，滑行/停顿时接近 0），
 *     Entities 每帧传入；Art 可以用它加快或放慢尾巴摆动，未使用也不影响
 *
 * ───────────── 关卡、解锁与"刺破泡泡"（v9） ─────────────
 *
 * 【关卡】CONFIG.LEVELS[n-1] 是第 n 关的定义；超过最后一关进入"无尽"关（Game.levelDef(n) 会按规则推算）。
 *   Game.levelDef(n) → { n, goal, speed, pop, rare, fish:[本关新解锁的生物 id], items:[本关新解锁的道具 id] }
 *     goal   本关需要攒到的星星数（只算本关内得到的）
 *     speed  生物速度倍率（与难度倍率相乘）
 *     pop    "刺破泡泡"的凶猛程度（0 = 本关不会刺破；与难度的 pop 相乘）
 *     rare   稀有生物（rare:true）出现权重的倍率
 *   Game.level() → 当前关的 levelDef（读 Game.state.level.n，缺省第 1 关）
 *   Game.unlockLevel(idOrObj) → 该生物 / 道具在第几关解锁（没列在任何关里的为 1）
 *   Game.isUnlocked(idOrObj) → 当前关是否已解锁
 *   Game.state.level = { n, stars, goal }   n 当前关（从 1 起），stars 本关已得星星，goal 本关目标；随存档保存 n 和 stars
 *   过关：onCatch 加星后若 level.stars ≥ goal → n += 1、stars = 0（溢出不带入下一关）、goal 取新关的 →
 *     本关新解锁的道具每种送 1 个 → 触发庆祝 { kind:'levelUp', level:n, fish:[FishType...], items:[Item...], time, duration }
 *     → Audio.play('levelUp')、Audio.say('ui.levelup', { priority: 1, delay: 0.8 }) → 存档
 *     levelUp 庆祝的优先级高于其他庆祝；原来"每 MILESTONE_EVERY 颗星"的里程碑庆祝取消（改由过关承担）。
 *   生成：只生成已解锁的生物（小型、大型都是）；速度再乘 level.speed；rare 生物的权重乘 level.rare。
 *   道具掉落：只掉已解锁的道具。旧存档没有关卡信息时从第 1 关开始，图鉴和星星保留。
 *   Game.actions.resetProgress()：清空关卡、星星、图鉴、道具，回到第 1 关（设置面板里的"重新开始"，需二次确认）。
 *
 * 【刺破泡泡】生物定义里的 pop 字段表示它会挣扎：
 *   小型生物 pop: { taps, time }：被泡泡包住后不立即算捕获，而是进入"挣扎"状态（state:'struggle'）：
 *     生物在泡泡里使劲晃、泡泡出现裂纹；孩子要在限时内再点它 taps 下（每点一下泡泡加固一层、裂纹消退、播 'secure'），
 *     点够 → 正式捕获（onCatch）；超时 → 泡泡被刺破（'escape' 音 + 碎泡特效），生物快速游走（约 2 秒内不能再被包住），
 *     调用 Game.actions.onEscape(type, x, y)。
 *     限时 = max(POP_MIN_TIME, type.pop.time / 凶猛度)，凶猛度 = level.pop × difficulty.pop；凶猛度为 0 时不挣扎，直接捕获。
 *   大型生物 pop: { idle }：身上已有融合泡泡时，若连续 idle / 凶猛度 秒没有新泡泡融合，就挣破一层（merged -= 1，
 *     播 'escape'，泡泡缩小一圈）；减到 0 后恢复自由，可以游出屏幕。凶猛度为 0 时保持原规则（进度永不倒退）。
 *   道具：giant（超级泡泡）生效时小型生物所需的 taps 减 1（最少 0）；shield（泡泡护盾）生效时任何生物都不能刺破泡泡。
 *   磁铁、泡泡雨打中会挣扎的生物同样进入挣扎；彩虹网直接捕获、不挣扎。
 *   点击挣扎中的生物：由 Entities 在 shoot / 输入入口处判断（点在挣扎泡泡范围内 → 记一次加固，不再发射新泡泡）。
 *   绘制（Entities）：挣扎中的泡泡用 Art.drawBubbleCracks 画裂纹，外圈画剩余时间环和"快点我"的脉动提示（手指/箭头图形，不用文字）。
 *   Game.actions.onEscape(type, x, y)（main）：不扣星星；本次启动内第一次有生物挣扎时 Audio.say('ui.struggle')，
 *     逃走时 Audio.say('ui.escape', { priority: 0 })（限流：至少间隔 8 秒）。
 *
 * 【新道具】ITEMS 增加 tier（1 铜 / 2 银 / 3 金，越高级越稀有）：
 *   shield 泡泡护盾（持续）：生效期间泡泡不会被刺破（挣扎中的立即捕获，大家伙不掉层），泡泡带金色光边
 *   net    彩虹网（立即）：一张彩虹大网从发射器扫过全屏，直接捕获屏幕内所有小型生物（不挣扎），大家伙各融合 item.merge 个泡泡
 *
 * 【新生物】shape：'sunfish' 翻车鱼（圆扁、上下两片长鳍）| 'seadragon' 叶海龙（像海马，身上长满叶片）
 *   | 'hammerhead' 锤头鲨（大型）| 'crystal' 水晶水母（传说：半透明、带彩虹光泽和星光）
 *   FISH_TYPES 新增字段 legend:true（传说级，比 rare 更稀有；掉落道具概率按 ITEM_DROP_LEGEND）
 *
 * Art 新增：drawFish 的四个新 shape；drawItemIcon 新增 'shield'、'net'；
 *   drawBubbleCracks(ctx, x, y, r, amount, t)   在半径 r 的泡泡上画裂纹，amount 0~1 越大裂得越厉害
 *   drawLock(ctx, x, y, r)                       圆润的小锁（图鉴里未解锁的生物用）
 * Audio.play 新增：'struggle'（挣扎时的吱吱晃动声，短）| 'secure'（加固成功的结实"咔啵"声）
 *   | 'escape'（泡泡被刺破 + 滑稽的溜走音，不能有挫败感）| 'levelUp'（过关号角，约 2 秒，比 bigCatch 更完整）
 *   | 'itemUse' 的 id 新增 'shield'（厚实的护盾嗡鸣）、'net'（一串上行的彩虹琶音）
 * UI 新增：
 *   HUD：星星旁显示关卡徽章（i18n.t('level') 把 {n} 换成数字），原来的里程碑进度条改为本关进度（level.stars / level.goal）
 *   标题页：显示当前关卡徽章
 *   levelUp 庆祝层：大字 i18n.t('levelUp') + 第 N 关徽章，下面一排"新解锁"的生物（Art.drawFish 开心表情 + 名字）和道具图标（+ 名字），
 *     东西多时自动缩小或分两行；无尽关没有新解锁时只显示关卡
 *   图鉴：尚未解锁的生物格子画剪影 + Art.drawLock + 解锁关卡数字；点它播 'ui.unknown'
 *   道具栏：按钮外圈按 item.tier 用铜 / 银 / 金三种颜色
 *   设置面板：增加"重新开始"按钮（i18n.t('reset')），点一次变成确认态（i18n.t('resetConfirm')，3 秒后恢复），再点 → resetProgress()
 * i18n 新增：t('level' | 'levelUp' | 'unlocked' | 'reset' | 'resetConfirm')
 * 语音新增 key：'ui.levelup'、'ui.struggle'、'ui.escape'、'item.shield'、'item.net'，以及四种新生物的捕获播报和自我介绍
 *
 * ───────────── 贝壳升级、泡泡升级与道具的作用对象（v10） ─────────────
 *
 * Game.state.gear = { shell, bubble }   贝壳等级、泡泡等级，都是 1 ~ 5，随存档保存（save 里加 gear）；resetProgress 回到 1 / 1
 * Game.shell()  → 当前贝壳定义 CONFIG.SHELLS[gear.shell - 1]：
 *     { id, name, nameEn, style, speed, maxBubbles, shots, starBonus }
 *     style       这种贝壳吐出的泡泡样式：'plain' | 'pearl' | 'rainbow' | 'gold' | 'star' —— 贝壳升级后泡泡的样子跟着变
 *     speed       泡泡飞行速度倍率（× BUBBLE_SPEED）
 *     maxBubbles  同时在飞的泡泡上限（原来固定为 4）
 *     shots       每次点击吐出的泡泡数：> 1 时，多出来的泡泡自动飞向离点击处最近的"其他"生物（没有就散开落在旁边）
 *     starBonus   每次捕获额外加的星星
 * Game.bubbleLevel() → 当前泡泡等级定义 CONFIG.BUBBLE_LEVELS[gear.bubble - 1]：{ size, tough }
 *     size   泡泡半径倍率（与难度、超级泡泡的倍率相乘）
 *     tough  结实程度：挣扎限时 × tough，大家伙掉层间隔 × tough
 * 升级只能通过两种道具（立即型，用掉才生效）：
 *   pearl 升级珍珠（作用于贝壳）：gear.shell += 1；soap 泡泡水（作用于泡泡）：gear.bubble += 1
 *   已满级时 useItem 返回 false、不消耗；满级后不再掉落、过关也不再赠送。
 *   使用成功 → 庆祝 { kind:'upgrade', what:'shell'|'bubble', level:新等级, shell:当前贝壳定义, time, duration:3 }
 *     → Audio.play('upgrade')、Audio.say(what === 'shell' ? 'ui.shellup' : 'ui.bubbleup', { priority: 1, delay: 0.5 })、存档
 *   来源：CONFIG.LEVELS[n-1].gifts 是"升到这一关时赠送"的道具 id（每次过关都送，与 items 的"新解锁送 1 个"并列；
 *     levelUp 庆祝的 items 数组里也要包含它们）；另外可以随机掉落（weight 很低，且库存里已有同种时不掉）。
 *   Game.unlockLevel('pearl' | 'soap') 取第一次出现在 gifts 里的关卡。
 *
 * 【道具的作用对象】ITEMS 每项新增 target：'shell' 作用于贝壳 | 'bubble' 作用于泡泡 | 'sea' 作用于整片海
 *   shell ：magnet 小磁铁、rain 泡泡雨、net 彩虹网、triple 三连发、pearl 升级珍珠
 *   bubble：giant 超级泡泡、shield 泡泡护盾、soap 泡泡水
 *   sea   ：freeze 冰雪花、double 双倍星星、bait 小鱼饵、whirl 小漩涡（v13）
 *   使用道具时（Entities.useItem）：道具图标从道具栏位置飞到作用对象上（shell → 贝壳；bubble → 贝壳嘴上方冒出的一个大泡泡；
 *   sea → 屏幕中央散开），约 0.5 秒，到达后才播放原有的使用特效。起点由 main 传入：useItem(world, item, view, from)，
 *   from = { x, y } 可省略（省略时从贝壳上方出现）。UI 提供 Game.UI.itemSlotCenter(itemId, view) → { x, y } | null 供 main 取起点。
 *   持续型道具生效期间，效果要"看得见地"挂在对象上：
 *     shell 类 → Art.drawLauncher 的 opts.effects（生效中的 shell 类道具 id 数组），如磁铁吸在贝壳上、三连发时贝壳嘴变成三个
 *     bubble 类 → Art.drawBubble 的 opts（giant 更大、shield 金色护盾边）
 *   新道具 triple 三连发（持续，作用于贝壳）：每次点击吐 item.shots 个泡泡（与贝壳自带的 shots 取较大值），扇形飞向点击处及其两侧最近的生物
 *
 * Art 变更（旧调用方式必须继续可用）：
 *   drawLauncher(ctx, x, y, angle, t, recoil, opts)   opts 可选 { tier: 1~5 贝壳等级, effects: [道具 id...] }
 *       五级外观：1 粉色小贝壳（现状）| 2 珍珠贝（珠光白 + 一颗珍珠）| 3 彩虹贝（彩虹条纹）| 4 黄金贝（金色 + 小皇冠）| 5 星光贝（深蓝星空 + 星光环绕）
 *   drawBubble(ctx, x, y, r, t, opts)                 opts 可选 { style: 'plain'|'pearl'|'rainbow'|'gold'|'star', level: 1~5 泡泡等级, shield: bool }
 *       style 决定色泽与点缀；level 越高高光与小闪光越多（不改变半径，半径由调用方算好）；都要保持半透明、看得清里面的生物
 *   drawItemIcon 新增 'pearl'（发光的珍珠，带向上的小箭头）、'soap'（一瓶泡泡水 + 吹泡泡圈，带向上的小箭头）、'triple'（三个并排的泡泡/三叉喷口）
 *   drawTargetBadge(ctx, target, x, y, r)             道具按钮上的作用对象小角标：'shell' 小贝壳 | 'bubble' 小泡泡 | 'sea' 小波浪
 * Audio.play 新增：'upgrade'（升级：上行的魔法音阶 + 结实的"叮"，约 1.2 秒）；'itemUse' 的 id 新增 'triple'（三连"啵啵啵"）、
 *   'pearl' 和 'soap'（短促的"注入"音，随后由 'upgrade' 接上）；'itemFly'（道具飞向对象的轻快"咻"，约 0.4 秒）
 * UI 新增：
 *   道具按钮左上角画作用对象角标（Art.drawTargetBadge，缺失时自己画兜底）
 *   HUD 或发射器附近显示贝壳等级与泡泡等级（图形化：小贝壳图标 + 小泡泡图标，各带 1~5 颗小点/星；不挡发射器和道具栏）
 *   upgrade 庆祝层：中央画升级后的贝壳（Art.drawLauncher，tier）正在吐出新样式的泡泡（Art.drawBubble，style / level），
 *     大字 i18n.t('shellUp') 或 i18n.t('bubbleUp')，下方贝壳名 Game.i18n.shellName(shell) 和等级星；比 levelUp 短小，不拦截点击
 *   Game.UI.itemSlotCenter(itemId, view)
 * i18n 新增：t('shellUp' | 'bubbleUp')；Game.i18n.shellName(shell)
 * 语音新增 key：'ui.shellup'、'ui.bubbleup'、'item.triple'、'item.pearl'、'item.soap'
 *
 * ───────────── 各有脾气的反应（v11） ─────────────
 *
 * 每种生物可以有 react: [{ on, kind, ...参数 }]，在特定时机做出自己的反应：
 *   on   'wrap'   泡泡刚包住它的那一刻（小型：进入挣扎或被直接捕获之前；大型：第一个泡泡融合时）
 *        'catch'  正式被捕获时
 *        'escape' 挣脱时（小型刺破泡泡逃走；大型挣破一层也算）
 *   kind 分三类：
 *   【捣乱】会短暂影响玩家；乘以 Game.difficulty().react（简单为 0 → 只播动画和音效，不产生影响）；
 *           泡泡护盾（shield）生效时同样只播动画不产生影响；同种捣乱重复触发时取较长的剩余时间，不叠加
 *     ink    { area, time }   喷墨：墨团盖住约 area（0~1）比例的画面（只盖海里，不盖 HUD / 道具栏 / 设置），time 秒后淡出；
 *                             墨还在时每发射一个泡泡，剩余时间减少 INK_WIPE 秒（"擦一擦"）
 *     shock  { stun }         电击：贝壳被电麻 stun 秒，期间不能吐泡泡（点击只有麻麻的提示音，不发射）；
 *                             加固挣扎中的泡泡、点道具、点界面按钮不受影响
 *     sting  { slow, time }   蜇：time 秒内泡泡飞行速度 × slow
 *     dark   { time }         熄灯：time 秒内海底变暗，只有生物和贝壳周围有一圈光
 *     burst  { radius }       戳破：以它为中心 radius（× view.s）内正在飞的泡泡全部破掉（不影响已包住别的生物的泡泡）
 *     scare  { time }         吓跑：time 秒内屏幕上的小型生物受惊加速游动（速度 × SCARE_SPEED）
 *     hide   { time }         隐身：逃走后 time 秒内自己变得几乎透明（仍可被抓）
 *   【奖励】
 *     bonus  { stars }        额外洒出 stars 颗星星（直接加到得星里，不乘倍率），捕获处多一圈星星雨
 *   【表演】纯动画，anim 取：
 *     cheer  { anim }         'wiggle' 扭一扭 | 'flip' 翻跟头 | 'spin' 转圈 | 'hop' 蹦一下 | 'tuck' 缩进壳里再探头
 *                             | 'puff' 鼓成球 | 'spout' 喷水柱 | 'flap' 扇翅膀 | 'twirl' 优雅转身
 *   一个生物可以有多条反应；没有 react 的生物默认 catch 时 wiggle。
 * Game.state.debuffs = { ink?, stun?, sting?, dark? }，每项 { left, total, ...参数 }，由 main 维护倒计时
 *   （只在 play、未暂停时走；到 0 删除）。Entities / UI 只读。resetProgress、离开 play 回标题时清空。
 * Game.actions.onReact(type, reaction, x, y)（main 实现，由 Entities 在触发时调用）：
 *   按 kind 更新 debuffs / 加星，播放 Audio.play('react', { kind, anim })，
 *   每种捣乱在本次启动内第一次发生时说一句 Audio.say('ui.react.' + kind, { priority: 0, delay: 0.4 })
 *   （有语音的 kind：ink、shock、sting、dark）。
 * Entities：触发时机判断、表演动画（对 drawFish 做位移/旋转/缩放即可；'puff' 和 'tuck' 通过 drawFish 的
 *   opts.puff / opts.tuck（0~1）交给 Art）、burst / scare / hide 的效果、被电麻时拒绝发射并让贝壳显示麻痹状态、
 *   sting 的减速；在世界之上画墨和黑暗：Art.drawInk / Art.drawDark。
 * Art 新增：
 *   drawFish 新 shape 'eleceel'（电鳗：比小海鳗粗壮，黄黑相间或带闪电纹，身边有小电火花，可爱不吓人）
 *   drawFish opts 新增 puff（0~1，河豚鼓起的程度；其他 shape 可忽略）、tuck（0~1，缩进壳里的程度：海龟、大海龟、海螺、寄居蟹）
 *   drawInk(ctx, w, h, amount, seed, t)     卡通墨团层：amount 0~1 为盖住画面的比例和浓度（淡入淡出由调用方给），
 *                                           seed 决定墨团位置；深紫黑色、圆润、带高光和滴落感，不恐怖；中间留些缝隙能隐约看到鱼
 *   drawDark(ctx, w, h, alpha, lights)      黑暗层：整屏深蓝黑（alpha 0~1，上限约 0.8），lights 是 [{x,y,r}] 的光圈数组，圈内保持明亮
 *   drawLauncher opts 新增 stunned（0~1）：贝壳被电麻——眼睛变成转圈、身上冒小电火花、微微发抖
 *   drawZap(ctx, x1, y1, x2, y2, t)         一道卡通闪电（电鳗电击贝壳时从它连到贝壳）
 * Audio.play 新增：
 *   'react', { kind, anim }   kind：'ink' 噗嗤一声喷墨 | 'shock' 滋滋的卡通电击（不刺耳）| 'sting' 小小的"叮"蜇一下
 *                             | 'dark' 灯灭的下滑音 | 'burst' 一串泡泡破裂 | 'scare' 尾巴拍水的"哗" | 'hide' 嗖的隐身音
 *                             | 'bonus' 一串星星叮当 | 'cheer'（按 anim 给出略有不同的俏皮短音，缺省通用）
 *   'stunned'                 被电麻时点击的"麻麻"提示音（很短，最小间隔 0.3 秒）
 * UI：state.debuffs.stun 存在时，在发射器上方画一个小的倒计时环（可选）；其余无需改动。
 * 语音新增 key：'ui.react.ink'、'ui.react.shock'、'ui.react.sting'、'ui.react.dark'，以及电鳗的捕获播报和自我介绍
 *
 * ───────────── 贴纸本、今天的客人与四季（v17） ─────────────
 * 【贴纸】CONFIG.STICKERS = [{ id, art, stat, n }]：art = { fish: typeId, variant? } 或 { icon: 图标名 }；stat 达到 n 就得到这张贴纸。
 *   stat 的含义（main 提供 Game.stickerStat(stat) → number）：
 *     caught 累计捕获只数 | kinds 认识的种类数 | bigKinds 认识的大家伙种类数 | shiny 抓到闪亮朋友的次数 | colors 见过的变体配色套数（不含原色）
 *     requests 完成的小请求数 | multiMax 一个泡泡最多装过几只 | schools 抓完的鱼群次数（onSchool 结束且 caught ≥ 1 记一次）| rescues 救回小鱼的次数
 *     items 用过的道具次数 | level 当前关卡号 | tankFish 鱼缸里的生物数 | grown 鱼缸里长得最大的那只到了第几级（0~3）| decos 买过的装饰数
 *     days 玩过的不同日子数 | visitors 抓到"今天的客人"的次数 | season（特殊：n 是季节 sticker 键，见下，抓到该季节的客人时得到）
 *   state.stickers = { [id]: 得到的日期 }、state.stickersNew = { [id]: true }（还没在贴纸本里看过的）、
 *   state.stickerPage = [{ id, x, y, rot }]（贴在本子上的，x/y 为 0~1 的页面比例，每张最多贴一次，最多 CONFIG.STICKER_PAGE.max 张）、
 *   state.counters = { multiMax, schools, rescues, items, days, lastDay, visitors, bookSeen }，都随存档保存。
 *   main：checkStickers() 在捕获、onMulti、鱼群结束、救援、请求完成、用道具、过关、鱼缸操作、换日、抓到客人之后调用；新得到的贴纸：
 *     记入 stickers + stickersNew；在 play 场景时排一个庆祝 { kind:'sticker', id, time, duration: 2.2 }（排队规则同 newFriend，不打断 levelUp / bigCatch；
 *     一次得到多张时最多排 3 个庆祝，其余只记 new）；Audio.play('sticker')；Audio.say('ui.sticker', { priority: 0, delay: 0.5 })（20 秒节流）。
 *     旧存档第一次载入时，按现有数据静默补发（不庆祝、不出声，但记 new）。resetProgress 时贴纸、本子、计数、客人一起清空（同图鉴）。
 * 【贴纸本】新场景 state.scene = 'stickers'。标题页加"贴纸本"按钮（有 new 时按钮上一个小红点）。
 *   Game.actions：openStickers()（第一次打开说 'ui.stickerBook'，counters.bookSeen 记上）、closeStickers()（回到进来前的场景，清空 stickersNew）、
 *     stickerPlace(id, x, y) → bool（已得到才行；没贴过 → 新增，rot 随机 ±0.25 弧度；贴过 → 移动；满了返回 false）、
 *     stickerRemove(id)、stickerTap(id)（Audio.play('stickerTap', { id })；art 为 fish 的再说 Audio.say('intro.' + fish)，同一张 10 秒内不重复）。
 *   Art：stickerPageRect(view) → { x, y, w, h }（竖屏：上方大部分，下方留约 30% 给贴纸托盘；横屏：左侧约 68%，右侧留给托盘）、
 *     drawStickerPage(ctx, rect, t)（奶油色的剪贴本纸页，边上淡淡的海洋涂鸦和装订孔；静态部分要缓存）、
 *     drawSticker(ctx, id, x, y, size, t, opts)：一张模切贴纸（白色粗描边 + 小投影 + 一点高光），opts = { locked, wiggle 0~1, lift 0~1（拖起时放大 + 阴影加深）, glow }；
 *       locked：灰色剪影 + 虚线圈，不画细节。art.fish 用 Art.drawFish（skin + variant）画；art.icon 是下面这些图标之一：
 *       star trophy crown treasure sparkle palette heart gift bubbles hug wand bowl sprout castle sun moon balloon medal snowflake flower beachball leaf party。
 *   UI：贴纸本场景 —— 左上返回；页面（Art.drawStickerPage）上画已贴的贴纸（大小约页面短边的 0.17）；托盘里按 STICKERS 顺序排所有贴纸：
 *     已得到且没贴的是彩色的可以拖、已贴的变淡、没得到的 locked，new 的带 glow；放不下时托盘可以左右滑动（或两个翻页箭头）。
 *     从托盘拖到页面 = stickerPlace（拖起时 Audio.play('peel')，松手贴上时 Audio.play('stick')）；页面上拖动 = 移动；拖回托盘 = stickerRemove；
 *     点一下 = stickerTap + 摇一摇。不用文字。
 *   UI 庆祝卡片 kind 'sticker'：一张贴纸从卡片上"啪"地贴下去（形式同 newFriend 但更短），文字用 i18n 'newSticker'。
 * 【今天的客人】CONFIG.VISITOR；每天（Game.today()）一位特别的客人，state.visitor = { date, id, variant, caught }（存档）。
 *   main：载入和每 10 秒检查一次日期，变了就换新客人：候选 = 已解锁（unlockLevel ≤ 当前关）、非 big、非 rare、非 legend 的生物，
 *     用日期算一个稳定的哈希选出（和前一天的相同就顺延一位）；该生物有 variants 时以 VISITOR.variantChance 取一套（也由哈希决定），否则 0。
 *   在 play 里：今天还没抓到、没有事件、没有暂停时，进入后 VISITOR.first 秒（之后每次没抓到离场再隔 retry 秒）调用
 *     Entities.spawnVisitor(world, view, { id, variant, hat }) → 生物或 null；同屏只有一位客人。出场时 Audio.play('visitor')、Audio.say('ui.visitorHere', { priority: 1 })。
 *   Entities：客人 f.visitor = true，从一侧慢慢游进（速度 × VISITOR.speed）、穿过屏幕后离开（离场调 Game.actions.onVisitorLeave()）；
 *     不挣扎（无视 pop）、不受惊、不会被吃、不参与鱼群、不触发负面反应（ink / sting / dark / shock / burst / scare / hide），catch 的 cheer 照常；
 *     绘制时传 opts.hat = hat，外加柔和的光晕和偶尔一两颗小星星；可以和别的生物一起被包住。
 *     onCatch 的 info 带 visitor: true。
 *   main 收到 visitor 捕获：visitor.caught = true，counters.visitors += 1，额外 VISITOR.stars 颗星（flyStars），
 *     庆祝 { kind:'visitor', type, variant, time, duration: 2.6 }（优先级同 newFriend；同一次捕获若是 newFriend 则用 visitor 代替），
 *     Audio.play('visitorCatch')、Audio.say('ui.visitorThanks', { priority: 1, delay: 0.4 })，然后 checkStickers（季节贴纸）。其他统计照常。
 *   UI 标题页：在标题旁画今天的客人（Art.drawFish + hat，轻轻游动）；没抓到时头顶一个小小的礼物盒 / 问号泡泡，点它说 'ui.visitor'；
 *     抓到了就开心地转圈，点它说 'intro.' + id。庆祝卡片 kind 'visitor'：客人戴着帽子 + 一个礼物盒打开，文字用 i18n 'visitorThanks'。
 * 【四季】CONFIG.SEASONS（按顺序匹配，节日在前）每项 { id, from: 'MM-DD', to: 'MM-DD', hat, particles, sticker }（from > to 表示跨年）。
 *   Game.season() → 当前季节项（按 Game.today()；config.js 末尾实现，按日期缓存）。Game.dateOverride = 'YYYY-MM-DD' | null（调试用），
 *   main 的 Game.today() 在它不为空时直接返回它；Game.debug.setDate(str | null) 设置它并立即换季、换客人。
 *   Art：drawBackground（非 opts.bare 时）在动态层画季节粒子 particles：'snow' 慢慢飘落的小雪花 | 'petal' 粉色花瓣 | 'sparkle' 水面闪烁的阳光
 *     | 'leaf' 飘落的小叶子 | 'confetti' 彩纸和小气球；最多 24 个（安静模式 12 个），半透明、在生物后面、不挡视线。
 *     drawFish 新增 opts.hat：'beanie'（毛线帽）| 'flower'（头上一朵小花）| 'sunhat'（草帽）| 'leaf'（一片小叶子）| 'party'（派对尖帽），
 *     按各形状的头部位置画、跟着身体朝向和动画走。
 *   Audio.setSeason(id)（可选）：背景音乐换一点点音色（winter 加轻柔的铃铛、spring 笛音、summer 木琴、autumn 温暖的拨弦、party 更欢快），不改旋律和音量。
 *     main 在启动和换季时调用。
 * Audio.play 新增：'sticker'（撕下贴上的"啪"+ 闪光）、'stickerTap' { id }（软软的吱吱 / 弹一下，按 id 稍有不同）、'peel'（撕起）、'stick'（贴上）、
 *   'visitor'（神奇的门铃 + 竖琴滑音）、'visitorCatch'（打开礼物的小欢呼）。
 * i18n 新增 key：stickers（贴纸本）、newSticker（新贴纸！）、visitorThanks（谢谢你来找我！）。
 * 语音新增 key：'ui.sticker'、'ui.stickerBook'、'ui.visitor'、'ui.visitorHere'、'ui.visitorThanks'。
 * Game.debug 新增：setDate(str | null)、visitor()（马上出客人，返回生物）、sticker(id)（立即得到一张）、stickersAll()（得到全部）。
 *
 * ───────────── 朋友的小请求与会回应的海底（v16） ─────────────
 * 【小请求】游戏中（scene 'play'）时不时有一位朋友来"点单"，把数数、颜色、大小自然地融进玩法。state.request = null | {
 *     kind: 'type' | 'color' | 'size',
 *     host: typeId,               来点单的朋友（从已收集的生物里随机选；一个都没有时用 'orange'），UI 画它
 *     type?: typeId,              kind 'type'：要抓哪一种
 *     color?: 'red'|'orange'|'yellow'|'green'|'blue'|'purple'|'pink'，kind 'color'：要什么颜色（按皮肤颜色算，见 Game.colorGroup）
 *     size?: 'big' | 'small',     kind 'size'：big = 大家伙（type.big），small = size ≤ CONFIG.REQUESTS.smallSize 的非 big 生物
 *     need: 1~5, got: 0~need, time: 已出现秒数, done: 秒数 | 0（完成后的庆祝计时）
 *   }
 *   规则（main）：CONFIG.REQUESTS = { first, every, expire, needByLevel, weights, smallSize, stars, spawnBoost, ensureEvery }：
 *     · 进入游戏 first 秒后出第一个；完成或过期后隔 every=[min,max] 秒再出下一个；事件（state.event）进行中不出新的，暂停时不计时。
 *     · kind 按 weights 加权；只出"现在抓得到"的：type 只从当前关已解锁的非 big、非 legend 生物里选；color 只选已解锁生物（含它们的变体配色）
 *       里存在的颜色；size big 需要已解锁大家伙。need 从 needByLevel[关卡-1]（之后用最后一项）= [min,max] 里取；size big 的 need 固定 1。
 *     · onCatch 时判断是否符合（type：id 相同；color：Game.colorGroup(本只皮肤的 color) 相同；size：见上），符合则 got += 1，
 *       并 Audio.say('num.' + got, { priority: 1 })（数数："一！""二！"…），Audio.play('count', { n: got })；同一个泡泡包住的多只逐只计数；
 *       同一时刻有多次计数时，main 把数数语音和 'count' 音错开排队（相邻两次至少间隔 0.45 秒），保证每个数字都完整说出来。
 *     · got 达到 need → 完成：done 开始计时（2.4 秒后清空 request），奖励 stars × need 颗星（走 flyStars，从卡片附近飞出），
 *       Audio.play('requestDone')、Audio.say('req.done', { priority: 1, delay: 0.3 })，state.requestsDone += 1（存档）。
 *     · 出现时：Audio.play('request')、Audio.say(语音 key, { priority: 1 })，语音 key：type → 'req.type'，color → 'req.color.' + color，
 *       size → 'req.big' / 'req.small'。
 *     · 出现后 expire 秒还没完成就悄悄淡出（没有任何负面提示），算作过期。过关、进入晚安、resetProgress 时清空。
 *   Entities：有请求时，符合条件的生物生成权重 × spawnBoost；若屏幕上 ensureEvery 秒都没有符合的自由生物，就主动游进来一只
 *     （size big 时遵守大家伙同屏上限，排在下一次可出场时）；符合条件的自由生物头顶画一个小小的、缓慢上下浮动的爱心
 *     （Art.drawHeart，半透明，不闪），帮孩子找到目标；安静模式下照常。
 *   UI：请求卡片 —— 左侧、HUD 星星计数下方（避开顶部中间的事件横幅和鱼群计数），一个对话气泡：左边画 host（Art.drawFish，happy），
 *     右边画目标图示（type：那种生物；color：一个该颜色的小鱼剪影；size big：大鲸鱼剪影 / small：小虾剪影，可用 drawFish 的 silhouette 加着色），
 *     下面一排 need 个空心圆点，got 个点亮（亮起时弹一下）。出现时从左侧滑入；完成时 host 跳一下、圆点变星星，随 done 淡出；过期时淡出。
 *     卡片不拦截点击（点在上面照常发射）。不用文字（孩子不识字），只用图形和数字。
 *   Game.colorGroup(hex) → 颜色组或 null（灰、白、黑这类低饱和颜色返回 null），定义在 config.js 末尾。
 *   Game.debug.request(kind, value, need) 立即出一个指定的请求（value 为 type / color / size），返回是否成功。
 * 【会回应的海底】（C2）游戏中和标题页点任何地方，除了照常发射泡泡，背景也会回应。由 Art 管理背景里会动的东西：
 *   Art.poke(x, y, t) → 'weed' | 'bubble' | 'coral' | 'sand' | null（命中优先级按这个顺序，只返回一个）：
 *     weed：点中的海草大幅摆动后阻尼回落（约 1.5 秒）；bubble：点中背景里上升的小气泡，它破掉（一个小圆环）；
 *     coral：珊瑚轻轻缩一下再弹开，冒两三颗小泡泡；sand：点在沙地上扬起一小撮沙，约 1/6 的概率沙里探出一只小海星眨眨眼再缩回去（同时只有一只）。
 *     这些效果由 Art 在 drawBackground 的动态层里自己画和计时（t 为当前时间），不能重建静态缓存，不能每帧做命中检测（只在 poke 时检测）。
 *     安静模式下（Game.prefs && Game.prefs().quiet）幅度减半、不出小海星。
 *   main：play 场景（且没有面板、暂停、晚安）和 title 场景的每次点击都调一次 Art.poke（与发射互不影响）；按返回值播音效：
 *     weed → Audio.play('swish')、bubble → Audio.play('poke', { pitch: 1 - y / view.h })、coral → Audio.play('boing')、
 *     sand → Audio.play('sand')；探出小海星时 Art.poke 返回 'sand' 并在 Art.lastPeek() 返回 true，此时再播 Audio.play('peek')。
 * Audio.play 新增：'request'（叮咚的门铃 / 来客提示）、'count' { n }（随 n 升高的清脆"叮"，配合数数语音）、'requestDone'（欢快的完成小号角，
 *   比 levelUp 短）、'swish'（海草摆动的柔和水声）、'boing'（珊瑚弹一下）、'sand'（沙沙的小扬沙）、'peek'（小海星探头的俏皮音）。
 * i18n：无新增（请求卡片不用文字）。语音新增 key：'req.type'、'req.color.red|orange|yellow|green|blue|purple|pink'、'req.big'、'req.small'、
 *   'req.done'、'num.1' ~ 'num.5'。
 *
 * ───────────── 小鱼缸与家长区（v15） ─────────────
 * 【小鱼缸】新场景 state.scene = 'tank'。标题页加一个"我的鱼缸"按钮（UI 画，调用 Game.actions.openTank()），图鉴标题栏也加一个入口；
 *   closeTank() 回到进来前的场景。第一次进入说 'ui.tank'（存档里记一次）。
 *   state.tank = {
 *     fish:  [{ id, variant, love }],  最多 CONFIG.TANK.slots 只；只能放已收集（caught > 0）、非 big 的生物；variant 只能是见过的颜色
 *     decos: [{ id, x }],              已摆放的装饰，x 为 0~1（缸内水平位置），最多 CONFIG.TANK.maxDecos 个；都放在缸底
 *     owned: { [decoId]: true }        买过的装饰（买一次永久拥有，摆放 / 收起免费）
 *   }，随存档保存（旧存档没有时为空）。
 *   Game.actions：
 *     openTank()、closeTank()
 *     tankToggle(id)        加入 / 移出鱼缸（已在缸里 → 移出；不在且没满 → 加入，颜色随机取一套见过的颜色）；返回 true/false
 *     tankFeed(x, y)        在 (x,y) 撒一小撮鱼食（同一时刻最多 3 撮，间隔 ≥ 0.8 秒）；Audio.play('feed')
 *     tankPet(index)        摸了第 index 只：它做一个小动作（type.react 里 catch 的 cheer anim，没有就 'wiggle'）+ 冒一颗爱心 + love += 1，
 *                           Audio.play('pet')；同一只每 30 秒最多说一次它的自我介绍（Audio.say('intro.' + id)）
 *     tankBuy(decoId)       星星够 → state.stars -= price（本关进度不变），owned 记上，并自动摆放（放得下时）；Audio.play('buy')；返回 true/false
 *     tankPlace(decoId, x)  摆放或移动一个已拥有的装饰（同一种可以只摆一个）；Audio.play('place')
 *     tankRemove(decoId)    收起
 *     tankTapDeco(decoId)   点了缸里的装饰：装饰自己的小动画（宝箱开合冒泡泡、气泡石喷一串泡泡、城堡小旗飘等）+ Audio.play('decoTap')
 *   成长：每吃到一撮鱼食 love += 1；love 达到 CONFIG.TANK.grow 里的门槛时长大一级（体型倍率 CONFIG.TANK.growSize[级]），
 *     播 Audio.play('grow') + Audio.say('ui.grow')（20 秒节流）+ 一圈闪光。
 *   Entities 新增鱼缸的模拟（与海里的 world 完全分开，不影响海里的任何东西）：
 *     Entities.tankSync(tank, view)                 按 state.tank.fish 建立 / 增减缸里的生物对象（保持已有的位置）
 *     Entities.tankUpdate(tank, dt, t, view)        游动（用各自的 move 游法，速度 × CONFIG.TANK.speed，限制在缸内水域）、
 *                                                   看见鱼食就游过去吃（吃到调 Game.actions.onTankEat(index)）、吃饱后慢悠悠转圈
 *     Entities.tankDraw(ctx, tank, view, t)          画鱼食、装饰（Art.drawDeco，画在生物后面）、生物（Game.skin + 成长倍率）、爱心
 *     Entities.tankFishAt(tank, x, y, view) → index | -1，Entities.tankDecoAt(tank, x, y, view) → decoId | null
 *     Entities.tankDrop(tank, x, y, view)（鱼食）、Entities.tankTrick(tank, index)（小动作 + 爱心）、Entities.tankDecoAnim(tank, decoId)
 *     tank 的运行时对象由 main 持有（world 之外的 Game.tankWorld），场景切换时保留。
 *   main 新增 Game.actions.onTankEat(index)：love += 1，检查成长，存档（节流到每 2 秒最多存一次）。
 *   UI：鱼缸场景的界面层 —— 左上返回、上方星星数、底部两个大按钮"朋友"（打开挑选面板：已收集的小型生物网格，缸里的打勾，点击切换）
 *     和"装饰"（打开装饰抽屉：每种装饰的图标 + 价格；没买的显示价格，星星不够时变灰；买过的显示"摆上 / 收起"状态）。
 *     点水里的空白处 = 撒鱼食；点生物 = 摸它；拖动缸底的装饰 = 移动它（松手时 tankPlace）；点装饰 = tankTapDeco。
 *     这些命中判定由 UI.handleTap / 拖动处理，调用上面的 actions；背景用 Art.drawBackground，外加 Art.drawTankFrame（玻璃缸的边框和高光）。
 *   Art 新增：drawDeco(ctx, id, x, y, size, t, anim)（anim 0~1 为点击后小动画的进度）、drawDecoIcon(ctx, id, x, y, r)（抽屉里的图标）、
 *     drawTankFrame(ctx, view, t)；drawFish 新增 opts.sleep（闭眼、慢慢起伏，晚安时用）。
 *   CONFIG.TANK 见下方数值。
 *
 * 【家长区】设置面板加一个"家长"按钮：要按住 3 秒（按钮上画一圈进度，松手即取消）才进入 —— 孩子不识字，但很少会按住不放这么久。
 *   state.parentOpen = true 时显示家长面板（盖在设置面板上，关闭回到设置）。UI 画、调用下面的 actions；所有选项改完立即生效并存档。
 *   原设置面板保留：声音开关、语言、家长按钮；难度和"重新开始"移到家长面板。
 *   家长面板内容：
 *     · 今天玩了多久、最近 7 天的小柱状图（state.playLog）
 *     · 今天认识的新朋友（state.dayFriends[今天] 的图标，点一下说它的自我介绍；下面用小字显示自我介绍原文，方便家长和孩子聊）
 *     · 休息时间：不提醒 / 10 / 15 / 20 / 30 分钟（state.prefs.restMinutes，默认 15）
 *       到点之后：提醒一下（原来的休息提醒）/ 说晚安（state.prefs.restMode = 'remind' | 'goodnight'，默认 'remind'）
 *     · 声音：音乐 / 音效 / 语音三个开关（state.prefs.music / sfx / voice，默认全开；总静音按钮仍然有效）
 *     · 安静海洋（state.prefs.quiet，默认跟随系统 prefers-reduced-motion）：捣乱反应只播动画不生效（同"简单"难度的规则）、
 *       捕食者不追不吃、不晃屏幕、捕获时不闪白光、粒子数量减半、不出熄灯和墨汁；其他玩法不变
 *     · 难度、重新开始（原样搬过来）
 *   Game.actions.setPref(key, value)：key ∈ restMinutes | restMode | music | sfx | voice | quiet；非法值忽略；
 *     存到 localStorage('bubbleSea.settings')（和 difficulty 放在一起）；声音类调用 Audio.setVolumes({ music, sfx, voice })。
 *   Game.actions.openParent() / closeParent()；Game.prefs() → 当前 prefs（其他模块读安静模式用：Game.prefs().quiet）。
 *   游玩记录：只在 scene 为 play / tank 且没有暂停时计时，state.playLog = { 'YYYY-MM-DD'（本地日期）: 秒 } 只保留最近 14 天；
 *     state.dayFriends = { 日期: [typeId...] } 只保留最近 7 天，第一次抓到某种生物时记上。都随存档保存（每 10 秒最多存一次）。
 * 【晚安】restMode 为 'goodnight' 且到点：state.scene 切到 'goodnight'：画面慢慢变成夜晚（Art.drawDark 或深蓝色调），
 *   海里的生物慢慢游回画面下方并睡着（opts.sleep），贝壳闭眼，Audio.startLullaby()（轻柔的摇篮曲，替代背景音乐），
 *   Audio.say('ui.goodnight', { priority: 1 })。这个画面孩子点哪里都不会离开；右下角一个小月亮按钮，按住 3 秒（家长）才回到标题页
 *   并重新计时（Game.actions.wakeUp()，停摇篮曲、恢复音乐）。
 *   restMode 为 'remind' 时保持原来的休息提醒行为。restMinutes 为 0 时都不触发。
 * Audio 新增：setVolumes({ music, sfx, voice })（布尔，false 的那一路静音；与总静音叠加）、startLullaby() / stopLullaby()、
 *   play 'feed'（撒鱼食的沙沙声）、'eat'（小口吃东西的"啵"，限流）、'pet'（摸摸的柔和音）、'grow'（长大的上行闪光）、
 *   'buy'（买东西的叮当）、'place'（放下的轻"咚"）、'decoTap'（{ id }，按装饰不同：宝箱"吱呀"、气泡石"咕噜噜"、其他通用的"叮"）、
 *   'gate'（按住家长按钮时每 0.5 秒一下很轻的滴答，可选）。
 * Entities：安静模式下按上面的规则降级（读 Game.prefs && Game.prefs().quiet）。
 * i18n 新增 key：tank、friends、decos、tankFull、parent、holdToOpen、playToday、last7、newToday、restTime、restMode、
 *   remind、goodnight、music、sfx、voiceLabel、quiet、quietHint、minutes（'{n}'）、restOff、place、remove、wakeHint。
 * 语音新增 key：'ui.tank'、'ui.grow'、'ui.goodnight'、'ui.deco'（买到新装饰时）。
 *
 * ───────────── 手感、道具格与彩色变体（v14） ─────────────
 * 【星星飞到才入账】state.stars 仍在捕获瞬间加上并存档（过关判定不变）；界面上的数字改为 state.starsShown（只用于显示）：
 *   Game.actions.onCatch(type, x, y, info) 现在返回本次得星数 gain（number）。Entities 把 gain 拆给飞向计数器的星星粒子
 *   （每颗带 amount，合计 = gain；大家伙的流星同理），每颗到达计数器时调用 Game.actions.onStarLand(amount)。
 *   onCatch 没返回数字时（旧 main），每颗 amount 视为 0、不回调。
 *   Entities.flyStars(world, n, x, y, view)：从 (x,y) 放 min(n, 6) 颗星星飞向计数器，合计 amount = n（奖励星、道具溢出用）。
 *   main：inFlight += gain（或 n）；onStarLand(a)：inFlight -= a，starsShown = stars - inFlight，
 *     Audio.play('star', { step })（step = 1.5 秒内第几次落袋，0 起，到 4 封顶，之后停在 4），并置 state.starPop = 1（UI 用来弹一下）。
 *     保险：2 秒内没有任何落袋而 inFlight > 0 时把 inFlight 清零（粒子被清掉、切场景等）。原来"捕获后 0.35 秒播 star"的队列去掉。
 *   addBonusStars / onMulti / onSchool / onRescue 的奖励星：有位置时走 flyStars，没有位置时直接计入。
 *   UI：HUD 显示 state.starsShown（缺省时用 stars）；starsShown 增加时数字弹跳一下（state.starPop 由 main 每帧衰减到 0）。
 *   标题页、过关面板等仍显示 state.stars。
 * 【每次点击都有回应】Entities.shoot 新增返回值：
 *   'full'：同时在飞的泡泡已到上限。Entities 自己在贝壳口吐一个很小的泡泡（不能捕获、0.6 秒内破掉）并在点击处放一个涟漪；
 *     main 播 Audio.play('full')（软软的低音"噗"，限流 0.25 秒）。
 *   'poke'：点中了一个没包住任何东西、正在停留的空泡泡，并且点击处没有可捕获的小型生物 → 这个泡泡碎成 3 个小泡泡往上飘、不再发射新泡泡；
 *     main 播 Audio.play('poke', { pitch })，pitch = 1 - y / view.h（0~1，越高音越高，像敲木琴）。
 *   被电击（stunned）时仍返回 'stunned'，表现不变。
 * 【泡泡有弹性】（Entities + Art）飞行中沿方向拉长（长轴约 1.25 倍、短轴相应变窄，面积大致不变），每 0.05 秒掉一颗小拖尾泡泡（粒子，走上限）；
 *   膨胀改为回弹缓动（冲到 1.12 倍再回到 1）；包住瞬间做一次 0.9 → 1.05 → 1 的回弹；
 *   捕获定格：被包住的那只（和它的泡泡）停住 0.06 秒（大家伙 0.12 秒）并白光一闪，整个世界不暂停。
 *   没打中而自然破掉的空泡泡破之前先扁一下。
 *   Art.drawBubble 新增 opts.sx / opts.sy（两个方向的缩放，缺省 1）与 opts.angle（拉伸方向，弧度）；opts.flash（0~1 白光）。
 * 【音效层次】Audio.play('catch', { combo })：combo = 2 秒内连续捕获的序号（0 起，封顶 4），根音沿五声音阶逐级上行；
 *   'shoot' 每次随机 ±3% 音高；'star' { step } 同理逐级上行；新增 'full'、'poke'、'shiny'（闪亮朋友出现 / 被抓时轻柔的闪光音）。
 *   Audio.setIntensity(x)（0~1，可选）：音乐的铃片对位层强度。main 每秒按最近 5 秒的捕获数设置：min(1, 次数 / 6)；不在玩、暂停时设 0。
 * 【道具格】CONFIG.ITEM_SLOTS（4）：最多同时持有几种普通道具（带 upgrade 的升级道具不占格）；每种最多 ITEM_MAX_STACK（3）个。
 *   掉落：候选 = 已解锁的道具（升级道具规则不变）；抽中的道具若放不下（该种已满，或是新的一种而格子已满）→
 *     不给道具，改为 flyStars(ITEM_OVERFLOW_STARS) 从掉落处撒星星，并播 Audio.play('itemDrop')。
 *   过关赠送（新解锁的道具、gifts）不受格数限制，保证孩子能试到新道具。手里的种类因此超过格数时，掉落一律变成撒星星，直到用到不超过格数为止。旧存档里超过格数的道具保留，用完为止；数量夹到 ITEM_MAX_STACK。
 * 【彩色变体与闪亮朋友】CONFIG.VARIANTS = { chance, shinyChance, shinyFromLevel, shinyStars }；FISH_TYPES 里多数生物有
 *   variants: [{ color, color2? }, ...]（传说生物没有）。
 *   Entities 生成生物时：以 chance 概率取一套 variants（均匀随机），f.variant = 1..n（0 为原色）；
 *     另以 shinyChance 概率（当前关 ≥ shinyFromLevel，大家伙和传说除外）设 f.shiny = true（颜色可以是任意一套）。
 *   绘制时把 type 换成"皮肤"：variant > 0 时传给 Art.drawFish 一个浅拷贝的 type（只替换 color / color2，按 id+variant 缓存，不要每帧新建）；
 *     shiny 时传 opts.shiny = true（Art 画柔和的金色光晕和缓慢环绕的小星星，不闪烁）。
 *   onCatch(type, x, y, info)：info = { variant, shiny }（被一起包住、泡泡雨、网等所有捕获方式都要带上）。
 *   main：state.variants = { [typeId]: 位掩码 }（第 k 位 = 见过第 k 套，第 0 位 = 原色），state.shiny = { [typeId]: 次数 }，都存档；
 *     第一次抓到某种生物的某套新颜色（原色之外）→ 庆祝 { kind:'newColor', type, variant, time, duration: 1.8 }（不打断 levelUp / bigCatch，
 *     排队规则同 newFriend；同一次捕获若已是 newFriend 则不再另加）+ Audio.say('ui.variant', { priority: 0, delay: 0.4 })（20 秒节流）；
 *     抓到闪亮朋友：额外 shinyStars 颗星（走 flyStars）、Audio.play('shiny')、第一次时 Audio.say('ui.shiny', { priority: 1, delay: 0.4 })。
 *   Game.skin(type, variant) → 该套颜色的浅拷贝 type（variant 为 0 或越界时返回 type 本身；结果缓存）。UI、Entities 都用它。
 *   UI 图鉴：已收集生物的卡片下方一排小圆点（原色 + 每套变体，用该套的 color 填充；没见过的为空心灰圈），抓到过闪亮版时右上角一颗小金星。
 *     介绍页里点亮着的圆点可以切换展示的颜色（state.albumVariant，切换介绍时复位为 0）。newColor 庆祝：小卡片"新颜色！"+ 该颜色的生物，形式同 newFriend 但更短。
 * Game.debug 新增：spawn(id, { variant, shiny })（在屏幕中央游出一只指定的生物，返回它）、setStars(n)。
 * i18n 新增 key：newColor（"新颜色！" / "New color!"）。语音新增 key：'ui.variant'、'ui.shiny'。
 *
 * ───────────── 聚集与一泡多鱼（v13） ─────────────
 * 【一泡多鱼】一个泡泡只要装得下，就把有效范围内的多只小型生物一起包住（CONFIG.MULTI_CATCH）：
 *   泡泡膨胀到位时，候选 = 所有与泡泡相交的、可捕获的小型生物（判定同单只：圆心距 ≤ 泡泡半径 + r × 命中倍率），
 *   孩子点中的那只（b.aim / b.target）排第一，其余按离泡泡中心的距离从近到远；依次装入，直到
 *   Σ(r²) > MULTI_CATCH.fill × 泡泡半径² 或数量达到 MULTI_CATCH.max 为止（第一只总能装入）。
 *   所以泡泡越大（泡泡等级、超级泡泡、轻松难度）一次能装的越多；大型生物（big）不参与，规则不变。
 *   装入的生物挤在同一个大泡泡里一起上浮（泡泡半径按装入的总面积适当放大，成员在里面错开排布、各自保留表情和反应）。
 *   每只照常走 onCatch（星星、图鉴、掉落、catch 反应都照常）；装入 2 只及以上时再调用一次
 *   Game.actions.onMulti(count, x, y)：额外奖励 MULTI_CATCH.bonus × (count - 1) 颗星（不乘倍率）、
 *   Audio.play('multi', { count })、Audio.say('ui.multi', { priority: 0, delay: 0.5 })（至少间隔 20 秒），
 *   Entities 在泡泡旁飘一个"×count"的数字。播报捕获语音只播第一只的（避免叠在一起）。
 *   挣扎：同一个泡泡里只要有会挣扎的成员，整个泡泡进入挣扎，所需点击数取成员中最大的 taps、限时取最短的；
 *   点够 → 全部捕获；超时 → 泡泡破掉，全部逃走（每只各调一次 onEscape，escape 反应只触发最凶的那一只的）。
 *   wrap 反应（如电鳗的电击）每只各自照常触发。彩虹网、泡泡雨、磁铁打出的泡泡同样适用一泡多鱼。
 *   鱼群成员被一起包住时 onSchool 的 caught 逐只累加。被捕食者追的小鱼被一起包住同样算获救。
 * 【聚集】world.gather = { x, y, r, time, duration, kind:'bait'|'whirl' } | null（Entities 维护）：
 *   存在聚集点时，屏幕上自由的小型生物（不含 big、legend、正在被追 / 逃跑 / 挣扎的）转向游到聚集点附近（半径 r × view.s 内）
 *   并在那里慢慢打转、挤成一团，方便一个泡泡包住好几只；结束后各自按原来的方式游走。捕食者不受吸引。
 *   道具 whirl 小漩涡（新，持续型，target:'sea'）：在游动带中央偏上生成一个漩涡，duration 秒内把小型生物卷到一起
 *     （item.radius 为聚集半径）。计时走 state.effects（与其他持续道具一样，UI 已有倒计时显示）。
 *   道具 bait 小鱼饵（改）：除了原来的"游进 count 只"，鱼饵撒在游动带中央，新来的和原有的小型生物都会围过来吃，
 *     持续 item.gather 秒（item.radius 为聚集半径）。bait 仍是立即型道具，聚集计时由 Entities 自己管。
 *   同时只有一个聚集点，新的替换旧的。暂停（设置 / 图鉴 / 休息提醒）时聚集计时不走。
 * 【挣脱更快】POP_MIN_TIME、各生物 pop.time / pop.idle 都已调短；超时后泡泡应立刻破、生物马上冲走，不要有拖沓的过渡。
 * Art 新增：drawItemIcon 支持 'whirl'（蓝绿色小漩涡）；drawWhirl(ctx, x, y, r, t, alpha)：水里的漩涡（旋转的螺旋水纹加小泡泡，
 *   半透明、不遮挡生物，alpha 用于淡入淡出）；drawBait(ctx, x, y, r, t, alpha)：一小撮飘着的彩色鱼饵颗粒。
 * Audio.play 新增：'multi', { count }（一连串上行的"啵啵啵"，count 越大音越多越高，上限 5）；'itemUse', { id:'whirl' }（旋转的"呼——"水声）；
 *   'gather'（可选：生物聚到一起时轻轻的"咕噜咕噜"，由 Entities 在聚集开始时播一次）。
 * 语音新增 key：'item.whirl'、'ui.multi'
 *
 * ───────────── 游戏节奏、鱼群与大鱼吃小鱼（v12） ─────────────
 *
 * 【节奏导演】Entities 内部的"导演"按 CONFIG.PACING 在几种阶段之间循环，让游戏有张有弛：
 *   calm（平静）→ 一个事件 → rest（喘息）→ calm → ……
 *   事件按 PACING.events 里各自的 weight 加权随机，且需当前关 ≥ 该事件的 fromLevel；同一事件不连续出现两次：
 *     school  鱼群过境：一群同种小鱼（type.school 为真、已解锁）排着队形从一侧游到另一侧
 *     hunt    捕食者出没：立刻来一只已解锁的捕食者（type.predator），并额外补充几条它爱吃的小鱼
 *     rare    稀有现身：一只已解锁的 rare 生物带着闪光拖尾游过（速度略慢于平时，给孩子机会）
 *     party   热闹期：持续 duration 秒，同屏上限提高到 maxFish、生成间隔缩短
 *     big     大家伙登场：原来的大家伙出场改由导演安排（BIG_FIRST_DELAY / BIG_INTERVAL 不再使用）
 *   阶段时长：calm 取 PACING.calm 的 [最短, 最长] 随机并乘 Game.pace()；rest 同理。
 *   Game.pace() = 当前关的节奏系数（越高关越小 → 事件越密），见 PACING.levelPace。
 *   进入游戏后的第一个事件固定在 PACING.firstEvent 秒后，且第 1 关的第一个事件一定是 school（让孩子尽早看到鱼群）。
 *   暂停（图鉴、设置、休息提醒）时导演的计时停住。
 * Game.state.event = null | { kind, time, duration, type?:FishType, total?:数量, caught?:已抓数量 }
 *   由 main 在 actions.onEvent 里设置和清除；UI 据此画提示。
 * Game.actions（main 实现，Entities 调用）：
 *   onEvent(kind, phase, info)   phase 'start' | 'end'；start 时设置 state.event、Audio.play('event', { kind })，
 *                                Audio.say('ui.event.' + kind, { priority: 0, delay: 0.3 })（kind 为 school / hunt / rare 时；
 *                                同一种事件的语音至少间隔 45 秒）；end 时清除 state.event
 *   onSchool(type, caught, total, x, y)   鱼群里每抓到一条时调用（更新 state.event.caught）；caught === total 时算"全抓到"：
 *                                额外加 SCHOOL_CLEAR_STARS × total 颗星（向上取整，不乘倍率）、Audio.play('schoolClear')、
 *                                Audio.say('ui.school.clear', { priority: 1, delay: 0.3 })
 *   onEaten(predType, preyType, x, y)     小鱼被吞时调用：Audio.play('gulp')；本次启动内第一次时说 'ui.eaten'
 *   onRescue(preyTypes, x, y)             捕食者被抓、肚子里的小鱼得救时调用：每条加 RESCUE_STARS 颗星（不乘倍率、不计入图鉴），
 *                                Audio.play('rescue')、Audio.say('ui.rescue', { priority: 0, delay: 0.6 })（至少间隔 20 秒）
 *
 * 【鱼群】type.school = { min, max, form }：form 取 'v'（人字形）| 'line'（一条线）| 'ball'（一团）
 *   一群 min~max 条（按屏幕宽度适当增减），整群共用一条路线和节奏，各自在队形位置附近轻微摆动；速度为该生物速度 × SCHOOL_SPEED。
 *   鱼群成员照常可抓、照常触发反应；鱼群不占 MAX_FISH 名额；一次只有一群。
 *   鱼群经过时不会被捕食者一口全吃掉（见下），抓到的进度显示在 state.event.caught / total。
 *
 * 【大鱼吃小鱼】type.predator = { eats, every, range, belly }：
 *     eats   它吃的生物 id 数组（只吃其中已在屏幕上、state 为 swim、没被泡泡包住的）
 *     every  两次捕食之间至少间隔的秒数（× 1 / Game.difficulty().hunt；hunt 为 0 时这只捕食者不吃，只追着玩）
 *     range  发现猎物的距离（× view.s）
 *     belly  肚子里最多装几条
 *   行为：发现猎物 → 转向并加速追（PRED_CHASE_SPEED 倍）→ 靠近时张大嘴（Art.drawFish 的 opts.bite 从 0 到 1）→
 *     一口吞下（猎物缩小飞进嘴里，'gulp'）→ 肚子鼓一点（opts.full = 已吞数 / belly）、得意地继续游。
 *     追逐最多持续 PRED_CHASE_TIME 秒，追不上就放弃；被追的小鱼会受惊加速逃（SCARE_SPEED），头上冒惊叹号。
 *     张嘴到吞下之间有 PRED_BITE_TIME 秒的明显预警，孩子可以在这期间用泡泡包住小鱼（被包住的小鱼安全，捕食者扑空、晃晃脑袋）
 *     或者把泡泡打到捕食者身上（大型：融合一层并打断这次捕食；小型捕食者：直接被包住）。
 *   捕食者被抓到时：肚子里的小鱼一条条蹦出来（带爱心），调用 onRescue；它们随后正常游走（可以再抓）。
 *   捕食者带着满肚子游出屏幕：小鱼就被带走了（没有惩罚）。
 *   大家伙身上已有融合泡泡时不再捕食（忙着挣扎）。鱼群成员每只捕食者一次路过最多吃 1 条。传说生物（legend）不会被吃。
 *
 * Art 新增：drawFish opts.bite（0~1 张嘴程度）与 opts.full（0~1 肚子鼓起程度），至少支持 shark、hammerhead、orca、squid、
 *   sword、seal、octopus；其他 shape 忽略。drawHeart(ctx, x, y, r, alpha) 小爱心。
 *   drawEventIcon(ctx, kind, x, y, r, t)：事件提示图标 —— school 三条小鱼排成人字、hunt 张嘴的大鱼追小鱼、rare 带星光的鱼、
 *   party 彩带和泡泡、big 大鱼剪影加感叹号。
 * Audio.play 新增：'event', { kind }（school 欢快的泡泡琶音 | hunt 俏皮的"噔噔"提示，不吓人 | rare 闪亮的提示音 | party 热闹的短号角
 *   | big 低沉但友好的"咚——"）、'gulp'（滑稽的"啊呜/咕咚"）、'rescue'（"啵"地蹦出来 + 开心的上行音）、'schoolClear'（小型庆祝号角，约 1 秒）、
 *   'chomp'（扑空的"咔"，很轻）
 * UI 新增：
 *   事件提示条：state.event 的前 2.5 秒在屏幕上方中央（HUD 下面）滑入一个胶囊：Art.drawEventIcon + i18n.t('event.' + kind)，随后滑出
 *   鱼群进度：state.event.kind === 'school' 期间，在提示条位置保留一个小计数（该鱼的小图标 + caught / total），抓完时闪一下
 *   不拦截点击。
 * i18n 新增：t('event.school' | 'event.hunt' | 'event.rare' | 'event.party' | 'event.big')
 * 语音新增 key：'ui.event.school'、'ui.event.hunt'、'ui.event.rare'、'ui.school.clear'、'ui.eaten'、'ui.rescue'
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
    BUBBLE_RADIUS: 48,           // 泡泡到达后膨胀到的半径（需乘 view.s）。原来是 70，太容易包到；想更宽松可调回去或选"轻松"难度
    HIT_SCALE: 1.15,             // 鱼的命中半径 = r * HIT_SCALE（原来 1.35）：要点得更准才算点在它身上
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
      'ui.rest':    "You've played for a while. Time to rest your eyes!",
      // v7：道具与难度
      'ui.item':        'Wow, a magic item! Tap it to try it out!',
      'ui.diff.easy':   'Easy mode. The fish swim nice and slow.',
      'ui.diff.normal': "Normal mode. Let's go!",
      'ui.diff.hard':   'Challenge mode. The fish are fast, so watch closely!',
      'item.giant':     'Super bubble! Our bubbles are huge!',
      'item.freeze':    'Snowflake! Everyone is swimming slowly.',
      'item.magnet':    'Magnet! The bubbles find the fish by themselves.',
      'item.double':    'Double stars! Twice as many stars!',
      'item.rain':      "Bubble rain! Here come lots of bubbles!",
      'item.bait':      'Yummy fish treats! Here come more friends!',
      // v9：关卡与刺破泡泡
      'item.shield':    'Bubble shield! Nobody can pop our bubbles now!',
      'item.net':       'Rainbow net! Catch them all!',
      'ui.levelup':     'Level up! New friends and new items are here!',
      'ui.struggle':    "It's wiggling! Quick, tap the bubble again!",
      'ui.escape':      'Oops, it popped the bubble! Try again!',
      // v10：贝壳与泡泡升级
      'ui.shellup':     'The shell leveled up! Look, the bubbles changed too!',
      'ui.bubbleup':    'The bubbles leveled up! Bigger and stronger!',
      'item.triple':    'Triple shot! Three bubbles at a time!',
      'item.pearl':     'A magic pearl for our shell!',
      'item.soap':      'Bubble soap! Pour it in!',
      // v11：生物的反应
      'ui.react.ink':   "Oh no, ink everywhere! I can't see! Blow bubbles to wipe it away!",
      'ui.react.shock': 'Zap! The shell feels all tingly. Wait a moment!',
      'ui.react.sting': 'Ouch, a little sting! The bubbles are slow now.',
      'ui.react.dark':  'Who turned off the lights? Look for the glowing spots!',
      // v12：节奏、鱼群、大鱼吃小鱼
      'ui.event.school': 'Look! A whole school of fish is coming!',
      'ui.event.hunt':   'Uh-oh, a big fish is hungry! Quick, wrap the little fish in bubbles to keep them safe!',
      'ui.event.rare':   'Wow, look! A very rare friend is swimming by!',
      'ui.school.clear': 'Amazing! You caught the whole school!',
      'ui.eaten':        'Oh no, it swallowed a little fish! Catch the big fish to get it back!',
      'ui.rescue':       'Hooray! The little fish are safe! Thank you!',
      // v13：聚集与一泡多鱼
      'item.whirl':      'Whirlpool! Everyone is swirling together!',
      'ui.multi':        'Wow! So many in one bubble!',
      // v14：彩色变体
      'ui.variant':      'Wow, this one is a different color!',
      'ui.shiny':        'A sparkly friend! How special!',
      // v16：朋友的小请求
      'req.type':        'Can you find friends like this for me?',
      'req.color.red':   "I'd like some red friends!",
      'req.color.orange':"I'd like some orange friends!",
      'req.color.yellow':"I'd like some yellow friends!",
      'req.color.green': "I'd like some green friends!",
      'req.color.blue':  "I'd like some blue friends!",
      'req.color.purple':"I'd like some purple friends!",
      'req.color.pink':  "I'd like some pink friends!",
      'req.big':         "I'd like a great big friend!",
      'req.small':       "I'd like some teeny tiny friends!",
      'req.done':        "Thank you! Let's have a party!",
      'num.1': 'One!', 'num.2': 'Two!', 'num.3': 'Three!', 'num.4': 'Four!', 'num.5': 'Five!',
      // v15：小鱼缸与晚安
      'ui.tank':         'This is my little fish tank! Tap the water to feed my friends.',
      'ui.grow':         'Look, it grew bigger!',
      'ui.goodnight':    "It's getting dark. The little fish are going to sleep. Let's play again tomorrow. Good night!",
      'ui.deco':         'Ooh, something new for the tank!',
      // v17：贴纸本与今天的客人
      'ui.sticker':      'You got a new sticker!',
      'ui.stickerBook':  'This is my sticker book. Drag a sticker onto the page!',
      'ui.visitor':      "We have a special guest today! It's wearing a little hat. Let's find it in the sea!",
      'ui.visitorHere':  "Look! Today's special guest is here!",
      'ui.visitorThanks':'Thank you for finding me! Here is a present for you!'
    },

    // 界面语音（v4）：key 即 Game.VOICE_DATA / Audio.say 用的 key
    UI_VOICE: {
      'ui.start':   '我们一起去找海洋朋友吧！',
      'ui.album':   '这些都是我的好朋友，点一点，听它们说话吧！',
      'ui.unknown': '这个朋友还没找到，快去大海里找找吧！',
      'ui.great':   '太棒了！你真厉害！',
      'ui.big':     '大家伙来啦！多吐几个泡泡，把它包起来！',
      'ui.rest':    '玩了好久啦，休息一下眼睛吧！',
      // v7：道具与难度
      'ui.item':        '哇，得到神奇道具啦！点一点，试试看！',
      'ui.diff.easy':   '简单模式，小鱼游得慢慢的。',
      'ui.diff.normal': '普通模式，出发吧！',
      'ui.diff.hard':   '挑战模式，小鱼游得很快，要看准哦！',
      'item.giant':     '超级泡泡！泡泡变得好大好大！',
      'item.freeze':    '冰雪花！大家都游得慢慢的。',
      'item.magnet':    '小磁铁！泡泡自己会找小鱼。',
      'item.double':    '双倍星星！星星变成两倍啦！',
      'item.rain':      '泡泡雨！好多好多泡泡来啦！',
      'item.bait':      '香香的小鱼饵！更多朋友游过来啦！',
      // v9：关卡与刺破泡泡
      'item.shield':    '泡泡护盾！谁也戳不破我们的泡泡啦！',
      'item.net':       '彩虹网！把它们全都网起来！',
      'ui.levelup':     '过关啦！新的朋友和新的道具来啦！',
      'ui.struggle':    '它在挣扎！快再点一点泡泡！',
      'ui.escape':      '哎呀，泡泡被戳破啦！再试一次吧！',
      // v10：贝壳与泡泡升级
      'ui.shellup':     '贝壳升级啦！你看，泡泡也变样啦！',
      'ui.bubbleup':    '泡泡升级啦！又大又结实！',
      'item.triple':    '三连发！一次吐三个泡泡！',
      'item.pearl':     '神奇的珍珠，送给小贝壳！',
      'item.soap':      '泡泡水，倒进去！',
      // v11：生物的反应
      'ui.react.ink':   '哎呀，喷墨啦，什么都看不见了！快吐泡泡把它擦掉！',
      'ui.react.shock': '滋滋！小贝壳被电得麻麻的，等一下下！',
      'ui.react.sting': '哎哟，被蜇了一下！泡泡飞得慢慢的。',
      'ui.react.dark':  '谁把灯关啦？找一找亮亮的地方！',
      // v12：节奏、鱼群、大鱼吃小鱼
      'ui.event.school': '快看！一大群小鱼游过来啦！',
      'ui.event.hunt':   '糟糕，大鱼肚子饿啦！快用泡泡把小鱼包起来，保护它们！',
      'ui.event.rare':   '哇，快看！稀有的朋友游过来啦！',
      'ui.school.clear': '太厉害啦！一整群都抓到啦！',
      'ui.eaten':        '哎呀，小鱼被吞掉啦！快抓住大鱼，把小鱼救出来！',
      'ui.rescue':       '太好啦！小鱼得救啦！谢谢你！',
      // v13：聚集与一泡多鱼
      'item.whirl':      '小漩涡！大家转到一起啦！',
      'ui.multi':        '哇！一个泡泡抓到好多！',
      // v14：彩色变体
      'ui.variant':      '哇，这只的颜色不一样！',
      'ui.shiny':        '亮闪闪的朋友！好特别呀！',
      // v16：朋友的小请求
      'req.type':        '帮我找到这样的朋友吧！',
      'req.color.red':   '我想要红色的朋友！',
      'req.color.orange':'我想要橙色的朋友！',
      'req.color.yellow':'我想要黄色的朋友！',
      'req.color.green': '我想要绿色的朋友！',
      'req.color.blue':  '我想要蓝色的朋友！',
      'req.color.purple':'我想要紫色的朋友！',
      'req.color.pink':  '我想要粉色的朋友！',
      'req.big':         '我想要一个大大的朋友！',
      'req.small':       '我想要小小的朋友！',
      'req.done':        '谢谢你！我们一起开派对吧！',
      'num.1': '一！', 'num.2': '二！', 'num.3': '三！', 'num.4': '四！', 'num.5': '五！',
      // v15：小鱼缸与晚安
      'ui.tank':         '这是我的小鱼缸！点一点水面，给朋友们喂好吃的吧。',
      'ui.grow':         '看，它长大啦！',
      'ui.goodnight':    '天黑啦，小鱼们要睡觉啦。我们明天再来玩吧，晚安！',
      'ui.deco':         '哇，鱼缸里有新东西啦！',
      // v17：贴纸本与今天的客人
      'ui.sticker':      '你得到了一张新贴纸！',
      'ui.stickerBook':  '这是我的贴纸本，把贴纸拖到本子上吧！',
      'ui.visitor':      '今天来了一位特别的客人！它戴着小帽子，快去海里找找它吧！',
      'ui.visitorHere':  '看！今天的特别客人来啦！',
      'ui.visitorThanks':'谢谢你找到我！送你一份礼物！'
    },

    // 大型鱼（big:true）相关
    BIG_FIRST_DELAY: 10,         // 进入游戏后多少秒出现第一只大家伙
    BIG_INTERVAL: 20,            // 上一只大家伙离场/被捕获后，隔多少秒再来一只
    BIG_MAX_ON_SCREEN: 1,        // 同屏最多几只大家伙
    BIG_BUBBLE_MIN: 0.5,         // 融合进度为 0 时泡泡半径（× 鱼身体半径 r）
    BIG_BUBBLE_FULL: 1.5,        // 融合满时泡泡半径（× r），此时完全包住大鱼

    // ── 难度（v7）：字段含义见顶部契约 ──
    DIFFICULTY: {
      default: 'normal',
      order: ['easy', 'normal', 'hard'],
      levels: {
        easy:   { id: 'easy',   speed: 0.65, hit: 1.15, bubble: 1.15, bigBubbles: -1, starMul: 1,   itemDrop: 1.3, pop: 0, react: 0, hunt: 0.5 },
        normal: { id: 'normal', speed: 1,    hit: 1,    bubble: 1,    bigBubbles: 0,  starMul: 1,   itemDrop: 1, pop: 1, react: 1, hunt: 1   },
        hard:   { id: 'hard',   speed: 1.5,  hit: 0.8,  bubble: 0.78, bigBubbles: 2,  starMul: 1.5, itemDrop: 0.85, pop: 1.4, react: 1.3, hunt: 1.4 }
      }
    },


    // ── 关卡（v9）：字段含义见顶部契约。fish / items 是"这一关新解锁"的 ──
    INK_WIPE: 0.35,              // 墨还在时每发射一个泡泡，墨的剩余时间减少多少秒（v11）
    SCARE_SPEED: 1.8,            // 受惊的小型生物的速度倍率（v11）
    POP_MIN_TIME: 1.2,           // 挣扎限时的下限（秒），再凶也给孩子这么多时间
    LEVELS: [
      { goal: 20,  speed: 0.85, pop: 0,    rare: 1,   fish: ['orange', 'blue', 'pink', 'clown', 'shrimp', 'starfish'], items: [], gifts: [] },
      { goal: 30,  speed: 0.9,  pop: 0,    rare: 1,   fish: ['crab', 'snail', 'puffer', 'jelly'],                     items: ['giant'], gifts: ['soap'] },
      { goal: 45,  speed: 0.95, pop: 0.6,  rare: 1,   fish: ['seahorse', 'angel', 'hermit', 'turtle', 'bigturtle'],   items: ['freeze', 'whirl'], gifts: ['pearl'] },
      { goal: 60,  speed: 1,    pop: 0.8,  rare: 1.2, fish: ['octopus', 'eel', 'lobster', 'shark'],                   items: ['shield'], gifts: ['soap'] },
      { goal: 80,  speed: 1.05, pop: 1,    rare: 1.5, fish: ['lantern', 'penguin', 'whale', 'rainbow'],               items: ['magnet'], gifts: ['pearl'] },
      { goal: 100, speed: 1.1,  pop: 1.1,  rare: 1.8, fish: ['seal', 'sword', 'eleceel', 'manta'],                               items: ['double', 'triple'], gifts: ['soap'] },
      { goal: 120, speed: 1.15, pop: 1.2,  rare: 2,   fish: ['dolphin', 'sunfish', 'narwhal'],                        items: ['rain'], gifts: ['pearl'] },
      { goal: 170, speed: 1.2,  pop: 1.35, rare: 2.3, fish: ['golden', 'squid'],                                      items: ['bait'], gifts: ['soap'] },
      { goal: 210, speed: 1.25, pop: 1.5,  rare: 2.6, fish: ['seadragon', 'orca', 'hammerhead'],                      items: ['net'], gifts: ['pearl'] },
      { goal: 250, speed: 1.3,  pop: 1.7,  rare: 3,   fish: ['crystal', 'bluewhale'],                                 items: [], gifts: [] }
    ],
    // 无尽关：最后一关之后每关在上一关基础上递增，直到封顶
    LEVEL_ENDLESS: { goal: 15, speed: 0.03, speedMax: 1.6, pop: 0.05, popMax: 2.2 },

    // ── 一泡多鱼（v13）：fill 泡泡面积里最多用掉多少来装生物；max 一个泡泡最多几只；bonus 每多装一只额外奖励几颗星 ──
    // ── 贴纸本、今天的客人与四季（v17）──
    STICKERS: [
      { id: 'first',     art: { fish: 'orange' },    stat: 'caught',   n: 1 },
      { id: 'catch50',   art: { icon: 'star' },      stat: 'caught',   n: 50 },
      { id: 'catch200',  art: { icon: 'trophy' },    stat: 'caught',   n: 200 },
      { id: 'catch500',  art: { icon: 'crown' },     stat: 'caught',   n: 500 },
      { id: 'kinds5',    art: { fish: 'clown' },     stat: 'kinds',    n: 5 },
      { id: 'kinds12',   art: { fish: 'turtle' },    stat: 'kinds',    n: 12 },
      { id: 'kinds24',   art: { fish: 'octopus' },   stat: 'kinds',    n: 24 },
      { id: 'kindsAll',  art: { icon: 'treasure' },  stat: 'kinds',    n: 37 },
      { id: 'big1',      art: { fish: 'whale' },     stat: 'bigKinds', n: 1 },
      { id: 'big5',      art: { fish: 'bluewhale' }, stat: 'bigKinds', n: 5 },
      { id: 'shiny1',    art: { icon: 'sparkle' },   stat: 'shiny',    n: 1 },
      { id: 'colors10',  art: { icon: 'palette' },   stat: 'colors',   n: 10 },
      { id: 'req1',      art: { icon: 'heart' },     stat: 'requests', n: 1 },
      { id: 'req10',     art: { icon: 'gift' },      stat: 'requests', n: 10 },
      { id: 'multi3',    art: { icon: 'bubbles' },   stat: 'multiMax', n: 3 },
      { id: 'multi5',    art: { fish: 'pink', variant: 2 }, stat: 'multiMax', n: 5 },
      { id: 'school1',   art: { fish: 'blue' },      stat: 'schools',  n: 1 },
      { id: 'rescue1',   art: { icon: 'hug' },       stat: 'rescues',  n: 1 },
      { id: 'items10',   art: { icon: 'wand' },      stat: 'items',    n: 10 },
      { id: 'level3',    art: { fish: 'seahorse' },  stat: 'level',    n: 3 },
      { id: 'level6',    art: { fish: 'penguin' },   stat: 'level',    n: 6 },
      { id: 'level10',   art: { fish: 'dolphin' },   stat: 'level',    n: 10 },
      { id: 'tank1',     art: { icon: 'bowl' },      stat: 'tankFish', n: 1 },
      { id: 'grow3',     art: { icon: 'sprout' },    stat: 'grown',    n: 3 },
      { id: 'deco3',     art: { icon: 'castle' },    stat: 'decos',    n: 3 },
      { id: 'days3',     art: { icon: 'sun' },       stat: 'days',     n: 3 },
      { id: 'days7',     art: { icon: 'moon' },      stat: 'days',     n: 7 },
      { id: 'visitor1',  art: { icon: 'balloon' },   stat: 'visitors', n: 1 },
      { id: 'visitor7',  art: { icon: 'medal' },     stat: 'visitors', n: 7 },
      { id: 'winter',    art: { icon: 'snowflake' }, stat: 'season',   n: 'winter' },
      { id: 'spring',    art: { icon: 'flower' },    stat: 'season',   n: 'spring' },
      { id: 'summer',    art: { icon: 'beachball' }, stat: 'season',   n: 'summer' },
      { id: 'autumn',    art: { icon: 'leaf' },      stat: 'season',   n: 'autumn' },
      { id: 'party',     art: { icon: 'party' },     stat: 'season',   n: 'party' }
    ],
    STICKER_PAGE: { max: 40 },
    VISITOR: {
      first: 20,                   // 进入游戏后多少秒出现
      retry: 40,                   // 没抓到、离场后隔多少秒再来
      stars: 5,                    // 抓到的额外奖励
      speed: 0.7,                  // 游动速度倍率（慢一点，好抓）
      variantChance: 0.6           // 穿变体配色的概率
    },
    // 按顺序匹配，节日在前；sticker 是抓到该季节的客人时得到的季节贴纸（对应 STICKERS 里 stat 'season' 的 n）
    SEASONS: [
      { id: 'newyear', from: '12-31', to: '01-02', hat: 'party',  particles: 'confetti', sticker: 'party' },
      { id: 'kidsday', from: '06-01', to: '06-01', hat: 'party',  particles: 'confetti', sticker: 'party' },
      { id: 'winter',  from: '12-01', to: '02-29', hat: 'beanie', particles: 'snow',     sticker: 'winter' },
      { id: 'spring',  from: '03-01', to: '05-31', hat: 'flower', particles: 'petal',    sticker: 'spring' },
      { id: 'summer',  from: '06-01', to: '08-31', hat: 'sunhat', particles: 'sparkle',  sticker: 'summer' },
      { id: 'autumn',  from: '09-01', to: '11-30', hat: 'leaf',   particles: 'leaf',     sticker: 'autumn' }
    ],
    // ── 朋友的小请求（v16）──
    REQUESTS: {
      first: 25,                  // 进入游戏后多少秒出第一个
      every: [35, 60],            // 完成或过期后隔多少秒出下一个
      expire: 75,                 // 多久没完成就悄悄淡出
      needByLevel: [[1, 2], [2, 3], [2, 3], [2, 4], [3, 4], [3, 5]],   // 第 1~6 关要几只（之后沿用最后一项）
      weights: { type: 4, color: 4, size: 2 },
      smallSize: 36,              // size 不超过这个的非 big 生物算"小小的"
      stars: 2,                   // 完成奖励：每只 2 颗星
      spawnBoost: 3,              // 符合条件的生物生成权重倍率
      ensureEvery: 8              // 屏幕上这么多秒都没有符合的，就主动游进来一只
    },
    // ── 小鱼缸（v15）──
    TANK: {
      slots: 6,                    // 缸里最多几只
      maxDecos: 8,                 // 最多摆几个装饰
      speed: 0.45,                 // 缸里的游动速度倍率（比海里慢，悠闲）
      grow: [8, 20, 40],           // love 达到这些值时各长大一级
      growSize: [1, 1.12, 1.24, 1.36],
      decos: [
        { id: 'weed',     name: '海草',     nameEn: 'Seaweed',      price: 10 },
        { id: 'coral',    name: '粉珊瑚',   nameEn: 'Pink Coral',   price: 20 },
        { id: 'anemone',  name: '海葵',     nameEn: 'Anemone',      price: 30 },
        { id: 'rock',     name: '海星石',   nameEn: 'Starfish Rock', price: 40 },
        { id: 'bubbler',  name: '气泡石',   nameEn: 'Bubbler',      price: 60 },
        { id: 'chest',    name: '宝箱',     nameEn: 'Treasure Chest', price: 80 },
        { id: 'castle',   name: '小城堡',   nameEn: 'Little Castle', price: 120 },
        { id: 'ship',     name: '小沉船',   nameEn: 'Little Shipwreck', price: 160 },
        { id: 'lighthouse', name: '小灯塔', nameEn: 'Little Lighthouse', price: 220 },
        { id: 'rainbowarch', name: '彩虹拱门', nameEn: 'Rainbow Arch', price: 300 }
      ]
    },
    // ── 家长区（v15）：默认值 ──
    PREFS_DEFAULT: { restMinutes: 15, restMode: 'remind', music: true, sfx: true, voice: true, quiet: null },   // quiet 为 null 表示跟随系统
    REST_OPTIONS: [0, 10, 15, 20, 30],
    PARENT_HOLD: 3,                // 家长按钮要按住几秒
    // ── 彩色变体（v14）：chance 出现备选配色的概率；shinyChance 闪亮版的概率；shinyFromLevel 第几关起会出现闪亮版 ──
    VARIANTS: { chance: 0.18, shinyChance: 0.03, shinyFromLevel: 2, shinyStars: 1 },
    MULTI_CATCH: { fill: 1.3, max: 5, bonus: 1 },
    // ── 节奏、鱼群、大鱼吃小鱼（v12）：字段含义见顶部契约 ──
    PACING: {
      firstEvent: 5,                       // 进入游戏后多少秒出现第一个事件
      calm: [10, 18],                      // 平静期时长范围（秒），再乘 Game.pace()
      rest: [3, 5],                        // 事件结束后的喘息时长范围（秒）
      levelPace: [1.1, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7],   // 第 1~10 关的节奏系数，之后沿用最后一个
      events: {
        school: { weight: 5, fromLevel: 1 },
        big:    { weight: 4, fromLevel: 3 },
        hunt:   { weight: 3, fromLevel: 4 },
        party:  { weight: 2, fromLevel: 1, duration: 12, maxFish: 14, spawnInterval: 0.45 },
        rare:   { weight: 2, fromLevel: 5 }
      }
    },
    SCHOOL_SPEED: 0.9,           // 鱼群的速度倍率
    SCHOOL_CLEAR_STARS: 0.5,     // 整群抓完时每条鱼额外奖励的星星
    RESCUE_STARS: 1,             // 从捕食者肚子里救出一条小鱼的奖励星星
    PRED_CHASE_SPEED: 1.7,       // 捕食者追逐时的速度倍率
    PRED_CHASE_TIME: 4,          // 一次追逐最长持续几秒
    PRED_BITE_TIME: 0.9,         // 张嘴到吞下之间的预警时间（秒）

    // ── 贝壳与泡泡的等级（v10）：字段含义见顶部契约 ──
    SHELLS: [
      { id: 'pink',    name: '小贝壳', nameEn: 'Little Shell',  style: 'plain',   speed: 1,    maxBubbles: 4, shots: 1, starBonus: 0 },
      { id: 'pearl',   name: '珍珠贝', nameEn: 'Pearl Shell',   style: 'pearl',   speed: 1.15, maxBubbles: 5, shots: 1, starBonus: 0 },
      { id: 'rainbow', name: '彩虹贝', nameEn: 'Rainbow Shell', style: 'rainbow', speed: 1.3,  maxBubbles: 6, shots: 1, starBonus: 0 },
      { id: 'gold',    name: '黄金贝', nameEn: 'Golden Shell',  style: 'gold',    speed: 1.4,  maxBubbles: 6, shots: 1, starBonus: 0 },
      { id: 'star',    name: '星光贝', nameEn: 'Star Shell',    style: 'star',    speed: 1.5,  maxBubbles: 6, shots: 2, starBonus: 1 }
    ],
    BUBBLE_LEVELS: [
      { size: 1,    tough: 1 },
      { size: 1.08, tough: 1.15 },
      { size: 1.16, tough: 1.3 },
      { size: 1.24, tough: 1.5 },
      { size: 1.32, tough: 1.75 }
    ],

    // ── 道具（v7）──
    ITEM_DROP_BIG: 0.4,          // 捕获大家伙时爆出道具的基础概率
    ITEM_DROP_LEGEND: 1,         // 捕获传说生物（legend:true）时
    ITEM_DROP_RARE: 0.5,         // 捕获稀有生物（rare:true）时
    ITEM_DROP_SPECIAL: 0.1,     // 捕获 stars ≥ ITEM_DROP_SPECIAL_STARS 的其他生物时
    ITEM_DROP_SPECIAL_STARS: 5,
    ITEM_MAX_STACK: 3,           // 每种道具最多存几个
    ITEM_DROP_ANIM: 2.2,
    ITEM_SLOTS: 4,               // v14：最多同时拿着几种普通道具（升级道具不占格）
    ITEM_OVERFLOW_STARS: 3,      // v14：掉落的道具放不下时，改成撒这么多颗星星         // 道具爆出动画时长（秒）
    ITEMS: [
      { id: 'giant',  name: '超级泡泡', nameEn: 'Super Bubble', tier: 1, target: 'bubble', color: '#5ec8ff', weight: 5, duration: 12, bubbleScale: 2, mergeCount: 2 },
      { id: 'freeze', name: '冰雪花',   nameEn: 'Snowflake', tier: 1, target: 'sea',    color: '#9fe3ff', weight: 4, duration: 10, speedMul: 0.25 },
      { id: 'magnet', name: '小磁铁',   nameEn: 'Magnet', tier: 2, target: 'shell',       color: '#ff6b6b', weight: 4, duration: 12 },
      { id: 'double', name: '双倍星星', nameEn: 'Double Stars', tier: 2, target: 'sea', color: '#ffd23f', weight: 4, duration: 12, starMul: 2 },
      { id: 'rain',   name: '泡泡雨',   nameEn: 'Bubble Rain', tier: 3, target: 'shell',  color: '#7fb6ff', weight: 3, count: 12 },
      { id: 'bait',   name: '小鱼饵',   nameEn: 'Fish Treats', tier: 3, target: 'sea',  color: '#ff9f43', weight: 3, count: 8, rare: 1, gather: 7, radius: 90 },
      { id: 'whirl',  name: '小漩涡',   nameEn: 'Whirlpool', tier: 2, target: 'sea',    color: '#3fc1c9', weight: 4, duration: 8, radius: 80 },
      { id: 'shield', name: '泡泡护盾', nameEn: 'Bubble Shield', tier: 2, target: 'bubble', color: '#ffcf5c', weight: 4, duration: 15 },
      { id: 'net',    name: '彩虹网',   nameEn: 'Rainbow Net',   tier: 3, target: 'shell', color: '#c58bff', weight: 2, merge: 3 },
      { id: 'triple', name: '三连发',   nameEn: 'Triple Shot',   tier: 2, target: 'shell',  color: '#4fd1c5', weight: 2, duration: 8, shots: 3 },
      { id: 'pearl',  name: '升级珍珠', nameEn: 'Upgrade Pearl', tier: 3, target: 'shell',  color: '#f6e7ff', weight: 1, upgrade: 'shell' },
      { id: 'soap',   name: '泡泡水',   nameEn: 'Bubble Soap',   tier: 3, target: 'bubble', color: '#8fe3d0', weight: 1, upgrade: 'bubble' }
    ],

    // ── 游动方式（v8）：各方式的默认参数，生物可用 moveOpts 覆盖 ──
    //   bob 上下起伏幅度（× 身体半径）；period 一个动作周期的秒数；maxBoost 瞬时速度上限（× speed）
    MOVE_STYLES: {
      cruise:    { bob: 0.18, period: 2.6, maxBoost: 1.15 },
      dart:      { bob: 0.10, period: 1.5, burst: 0.3, maxBoost: 2.2 },          // burst：周期中用于加速的比例
      sprint:    { bob: 0.04, period: 4.0, burst: 0.2, maxBoost: 1.6 },
      zigzag:    { bob: 0,    period: 1.6, slope: 0.55, maxBoost: 1.2 },          // slope：折线的斜率（竖直速度 / 水平速度）
      wave:      { bob: 1.1,  period: 3.2, maxBoost: 1.2 },
      leap:      { bob: 1.6,  period: 2.8, maxBoost: 1.5 },
      glide:     { bob: 0.08, period: 4.5, burst: 0.25, maxBoost: 1.35 },
      pulse:     { bob: 0.5,  period: 2.2, burst: 0.25, maxBoost: 2.4 },
      hover:     { bob: 0.3,  period: 3.0, pause: 0.6, maxBoost: 1.6 },           // pause：周期中近乎不前进的比例
      backflick: { bob: 0.12, period: 1.3, burst: 0.22, maxBoost: 2.6 },
      scuttle:   { bob: 0,    period: 2.4, pause: 0.4, turn: 0.3, maxBoost: 1.9 }, // turn：每次停顿后掉头的概率
      creep:     { bob: 0,    period: 6.0, maxBoost: 1.05 }
    },

    /*
     * shape：决定 Art.drawFish 的造型分支
     * size：身体半径（需乘 view.s）；speed：px/s（需乘 view.s）；stars：捕获得星；weight：出现权重
     * motion：活动的水层 'swim' 水中 | 'float' 缓慢漂浮(水母/海马) | 'crawl' 贴近海底(螃蟹/海星)
     * move / moveOpts：游动方式（v8），见顶部契约与 MOVE_STYLES
     */
    FISH_TYPES: [
      { id: 'orange',   name: '小橙鱼', intro: '我是小橙鱼，我最喜欢和朋友们一起游泳。', nameEn: "Orange Fish", introEn: "I'm an orange fish. I love swimming with my friends.", shape: 'fish',     color: '#ff9a3c', color2: '#fff3d6', size: 38, speed: 90,  stars: 1, weight: 10, motion: 'swim', move: 'cruise' , react: [{ on: 'catch', kind: 'cheer', anim: 'wiggle' }], school: { min: 8, max: 12, form: 'v' }, variants: [{ color: '#ff6259', color2: '#ffe6d6' }, { color: '#ffd23f', color2: '#fff8d6' }] },
      { id: 'blue',     name: '小蓝鱼', intro: '我是小蓝鱼，我游得可快啦。', nameEn: "Blue Fish", introEn: "I'm a blue fish. I can swim really fast!", shape: 'fish',     color: '#4db8ff', color2: '#ffe66d', size: 36, speed: 110, stars: 1, weight: 10, motion: 'swim', move: 'dart' , react: [{ on: 'catch', kind: 'cheer', anim: 'flip' }], school: { min: 8, max: 12, form: 'line' }, variants: [{ color: '#4ccf7a', color2: '#ffe66d' }, { color: '#8f6bff', color2: '#ffe66d' }] },
      { id: 'pink',     name: '粉粉鱼', intro: '我是粉粉鱼，我喜欢在珊瑚旁边玩。', nameEn: "Pink Fish", introEn: "I'm a pink fish. I like to play by the coral.", shape: 'fish',     color: '#ff8fb8', color2: '#ffd9e8', size: 40, speed: 80,  stars: 1, weight: 8,  motion: 'swim', move: 'cruise', moveOpts: { bob: 0.3, period: 3.2 } , react: [{ on: 'catch', kind: 'cheer', anim: 'twirl' }], school: { min: 7, max: 10, form: 'ball' }, variants: [{ color: '#86e0c6', color2: '#e3fff6' }, { color: '#c4a8ff', color2: '#f1e8ff' }] },
      { id: 'puffer',   name: '河豚', intro: '我是河豚，一生气就会鼓成一个圆球。', nameEn: "Pufferfish", introEn: "I'm a pufferfish. When I get mad, I puff up like a ball!",   shape: 'puffer',   color: '#ffd84d', color2: '#fff8d9', size: 46, speed: 60,  stars: 2, weight: 6,  motion: 'swim', move: 'hover' , pop: { taps: 1, time: 2 }, react: [{ on: 'wrap', kind: 'cheer', anim: 'puff' }, { on: 'escape', kind: 'burst', radius: 260 }], variants: [{ color: '#ffa860', color2: '#fff0dc' }, { color: '#8fdc7a', color2: '#f0ffd9' }] },
      { id: 'jelly',    name: '水母', intro: '我是水母，我的身体软软的，像一把小雨伞。', nameEn: "Jellyfish", introEn: "I'm a jellyfish. My body is soft, like a little umbrella.",   shape: 'jelly',    color: '#c9a0ff', color2: '#f3e8ff', size: 44, speed: 40,  stars: 2, weight: 6,  motion: 'float', move: 'pulse', moveOpts: { vertical: true }, react: [{ on: 'catch', kind: 'sting', slow: 0.5, time: 4 }], variants: [{ color: '#ffc7a0', color2: '#fff3e8' }, { color: '#a0ffae', color2: '#e8ffed' }] },
      { id: 'crab',     name: '小螃蟹', intro: '我是小螃蟹，我喜欢横着走路。', nameEn: "Crab", introEn: "I'm a crab. I like to walk sideways.", shape: 'crab',     color: '#ff6b5e', color2: '#ffc2b8', size: 42, speed: 55,  stars: 2, weight: 5,  motion: 'crawl', move: 'scuttle', pop: { taps: 1, time: 2 }, react: [{ on: 'escape', kind: 'burst', radius: 200 }, { on: 'catch', kind: 'cheer', anim: 'hop' }], variants: [{ color: '#5b9dff', color2: '#c9e0ff' }, { color: '#ffab3d', color2: '#ffe3b0' }] },
      { id: 'seahorse', name: '海马', intro: '我是海马，我的尾巴可以卷住海草。', nameEn: "Seahorse", introEn: "I'm a seahorse. My tail can hold on to seaweed.",   shape: 'seahorse', color: '#ffb347', color2: '#ffe2a8', size: 44, speed: 45,  stars: 2, weight: 5,  motion: 'float', move: 'hover', moveOpts: { pause: 0.75 }, react: [{ on: 'catch', kind: 'cheer', anim: 'twirl' }], variants: [{ color: '#ff8fb0', color2: '#ffd6e2' }, { color: '#4fcfc0', color2: '#c4f5ec' }] },
      { id: 'octopus',  name: '小章鱼', intro: '我是小章鱼，我有八条长长的手臂。', nameEn: "Octopus", introEn: "I'm an octopus. I have eight long arms.", shape: 'octopus',  color: '#ff7eb6', color2: '#ffd0e4', size: 50, speed: 55,  stars: 3, weight: 4,  motion: 'swim', move: 'pulse' , react: [{ on: 'catch', kind: 'ink', area: 0.22, time: 2.5 }], predator: { eats: ['shrimp', 'crab', 'hermit'], every: 10, range: 260, belly: 1 }, variants: [{ color: '#b08cff', color2: '#e6dcff' }, { color: '#ffa05c', color2: '#ffe0c4' }] },
      { id: 'turtle',   name: '海龟', intro: '我是海龟，我背着硬硬的壳慢慢游。', nameEn: "Sea Turtle", introEn: "I'm a sea turtle. I swim slowly with my hard shell.",   shape: 'turtle',   color: '#5fcf80', color2: '#c8f2a8', size: 56, speed: 45,  stars: 3, weight: 4,  motion: 'swim', move: 'glide' , react: [{ on: 'wrap', kind: 'cheer', anim: 'tuck' }], variants: [{ color: '#4fbfd0', color2: '#c4f0e8' }, { color: '#c9c04f', color2: '#f5eeb0' }] },
      { id: 'starfish', name: '海星', intro: '我是海星，我有五个角，像天上的星星。', nameEn: "Starfish", introEn: "I'm a starfish. I have five arms, like a star in the sky.",   shape: 'starfish', color: '#ffa94d', color2: '#ffe0b0', size: 40, speed: 25,  stars: 3, weight: 3,  motion: 'crawl', move: 'creep', react: [{ on: 'catch', kind: 'cheer', anim: 'spin' }], variants: [{ color: '#ff7fa8', color2: '#ffd4e2' }, { color: '#a98cff', color2: '#e2d8ff' }] },
      { id: 'whale',    name: '小鲸鱼', intro: '我是小鲸鱼，我会从头顶喷出水花。', nameEn: "Baby Whale", introEn: "I'm a baby whale. I can spray water from the top of my head.", shape: 'whale',    color: '#6aa9ff', color2: '#e6f2ff', size: 78, speed: 50,  stars: 5, weight: 2,  motion: 'swim', move: 'glide', moveOpts: { period: 5.5 } , react: [{ on: 'catch', kind: 'cheer', anim: 'spout' }, { on: 'catch', kind: 'bonus', stars: 1 }], variants: [{ color: '#ff9cc4', color2: '#fff0f6' }, { color: '#4fc9c0', color2: '#e3fbf7' }] },
      { id: 'rainbow',  name: '彩虹鱼', intro: '我是彩虹鱼，我的身上有七种颜色。', nameEn: "Rainbow Fish", introEn: "I'm a rainbow fish. I have seven colors on my body.", shape: 'rainbow',  color: '#ff6fa5', color2: '#ffffff', size: 48, speed: 140, stars: 8, weight: 1,  motion: 'swim', move: 'zigzag', rare: true, pop: { taps: 2, time: 2.2 }, react: [{ on: 'catch', kind: 'bonus', stars: 2 }, { on: 'catch', kind: 'cheer', anim: 'twirl' }] },

      // ── v3 新增的小伙伴 ──
      { id: 'clown',    name: '小丑鱼', intro: '我是小丑鱼，我住在海葵里面。', nameEn: "Clownfish", introEn: "I'm a clownfish. I live inside a sea anemone.", shape: 'clown',    color: '#ff7a2f', color2: '#ffffff', size: 38, speed: 95,  stars: 1, weight: 9, motion: 'swim', move: 'dart', moveOpts: { period: 1.1, maxBoost: 1.8 } , react: [{ on: 'catch', kind: 'cheer', anim: 'wiggle' }], school: { min: 7, max: 10, form: 'ball' }, variants: [{ color: '#ff6f9c', color2: '#ffffff' }, { color: '#f2b92c', color2: '#ffffff' }] },
      { id: 'shrimp',   name: '小虾', intro: '我是小虾，我会一弹一弹地往后游。', nameEn: "Shrimp", introEn: "I'm a shrimp. I flick my tail to swim backwards.",   shape: 'shrimp',   color: '#ff9e8a', color2: '#ffe3dc', size: 34, speed: 85,  stars: 1, weight: 8, motion: 'swim', move: 'backflick' , react: [{ on: 'catch', kind: 'cheer', anim: 'hop' }], school: { min: 9, max: 14, form: 'ball' }, variants: [{ color: '#7fb4ff', color2: '#dceaff' }, { color: '#ffc45c', color2: '#fff0cc' }] },
      { id: 'angel',    name: '神仙鱼', intro: '我是神仙鱼，我的鳍又长又漂亮。', nameEn: "Angelfish", introEn: "I'm an angelfish. My fins are long and pretty.", shape: 'angel',    color: '#ffd23f', color2: '#5b6ee1', size: 42, speed: 70,  stars: 2, weight: 7, motion: 'swim', move: 'hover', moveOpts: { pause: 0.35, bob: 0.5 } , react: [{ on: 'catch', kind: 'cheer', anim: 'twirl' }], school: { min: 6, max: 9, form: 'v' }, variants: [{ color: '#eef1fa', color2: '#3d4a66' }, { color: '#ff9ec4', color2: '#8a5be1' }] },
      { id: 'snail',    name: '海螺', intro: '我是海螺，把我放在耳边，能听到大海的声音。', nameEn: "Sea Snail", introEn: "I'm a sea snail. Hold my shell to your ear, and you can hear the sea.",   shape: 'snail',    color: '#f4a6c0', color2: '#fff0c9', size: 38, speed: 20,  stars: 2, weight: 5, motion: 'crawl', move: 'creep', react: [{ on: 'wrap', kind: 'cheer', anim: 'tuck' }], variants: [{ color: '#c2f4a6', color2: '#c9ffef' }, { color: '#a6d6f4', color2: '#e1c9ff' }] },
      { id: 'hermit',   name: '寄居蟹', intro: '我是寄居蟹，我把贝壳当成我的家。', nameEn: "Hermit Crab", introEn: "I'm a hermit crab. A seashell is my home.", shape: 'hermit',   color: '#ff8c5a', color2: '#d9b38c', size: 42, speed: 40,  stars: 2, weight: 5, motion: 'crawl', move: 'scuttle', moveOpts: { pause: 0.6, turn: 0.15 }, react: [{ on: 'wrap', kind: 'cheer', anim: 'tuck' }], variants: [{ color: '#ff6f8f', color2: '#9cc9e8' }, { color: '#f2b33d', color2: '#b7dc9c' }] },
      { id: 'lobster',  name: '小龙虾', intro: '我是小龙虾，我有两只大钳子。', nameEn: "Lobster", introEn: "I'm a lobster. I have two big claws.", shape: 'lobster',  color: '#e8503a', color2: '#ffb3a3', size: 46, speed: 45,  stars: 2, weight: 4, motion: 'crawl', move: 'scuttle', moveOpts: { period: 3.2, pause: 0.5 }, pop: { taps: 2, time: 2.4 }, react: [{ on: 'escape', kind: 'burst', radius: 240 }, { on: 'catch', kind: 'cheer', anim: 'hop' }], variants: [{ color: '#4a8ce8', color2: '#b8d4ff' }, { color: '#ff9a3c', color2: '#ffdcae' }] },
      { id: 'eel',      name: '小海鳗', intro: '我是小海鳗，我的身体长长的，喜欢躲在洞里。', nameEn: "Eel", introEn: "I'm an eel. My body is long, and I like to hide in holes.", shape: 'eel',      color: '#7ed6a5', color2: '#eaffd9', size: 46, speed: 75,  stars: 2, weight: 5, motion: 'swim', move: 'wave' , react: [{ on: 'catch', kind: 'cheer', anim: 'wiggle' }], variants: [{ color: '#a37ed6', color2: '#d9ebff' }, { color: '#d68c7e', color2: '#ffd9f5' }] },
      { id: 'lantern',  name: '灯笼鱼', intro: '我是灯笼鱼，我头上有一盏小灯，可以照亮黑黑的深海。', nameEn: "Lantern Fish", introEn: "I'm a lantern fish. The little light on my head lights up the dark, deep sea.", shape: 'lantern',  color: '#7a6ad8', color2: '#ffe66d', size: 44, speed: 55,  stars: 3, weight: 4, motion: 'swim', move: 'hover', moveOpts: { pause: 0.5 } , react: [{ on: 'catch', kind: 'dark', time: 3.5 }], school: { min: 6, max: 9, form: 'line' }, variants: [{ color: '#3f9fc9', color2: '#ffe66d' }, { color: '#c9609f', color2: '#ffe66d' }] },
      { id: 'penguin',  name: '小企鹅', intro: '我是小企鹅，我不会飞，可是我游泳很厉害。', nameEn: "Penguin", introEn: "I'm a penguin. I can't fly, but I'm a great swimmer.", shape: 'penguin',  color: '#3d4a66', color2: '#ffffff', size: 48, speed: 100, stars: 3, weight: 4, motion: 'swim', move: 'zigzag', moveOpts: { slope: 0.8, period: 1.2 } , react: [{ on: 'catch', kind: 'cheer', anim: 'flip' }], school: { min: 6, max: 8, form: 'v' }, variants: [{ color: '#4a86c9', color2: '#ffffff' }, { color: '#6b5ba8', color2: '#ffffff' }] },
      { id: 'seal',     name: '小海豹', intro: '我是小海豹，我喜欢躺着晒太阳。', nameEn: "Seal", introEn: "I'm a seal. I love lying in the sun.", shape: 'seal',     color: '#b8c4d6', color2: '#f4f7fb', size: 54, speed: 65,  stars: 3, weight: 4, motion: 'swim', move: 'leap', moveOpts: { bob: 0.8, period: 3.4 } , react: [{ on: 'catch', kind: 'cheer', anim: 'spin' }], predator: { eats: ['shrimp', 'orange', 'blue', 'pink', 'clown'], every: 9, range: 300, belly: 2 }, variants: [{ color: '#c9a888', color2: '#f7efe6' }, { color: '#f4f6fa', color2: '#ffffff' }] },
      { id: 'sword',    name: '小剑鱼', intro: '我是小剑鱼，我游得像箭一样快。', nameEn: "Swordfish", introEn: "I'm a swordfish. I swim as fast as an arrow.", shape: 'sword',    color: '#5aa0e6', color2: '#eaf4ff', size: 50, speed: 150, stars: 3, weight: 3, motion: 'swim', move: 'sprint' , pop: { taps: 2, time: 2.2 }, react: [{ on: 'escape', kind: 'burst', radius: 420 }, { on: 'catch', kind: 'cheer', anim: 'wiggle' }], predator: { eats: ['shrimp', 'orange', 'blue'], every: 9, range: 320, belly: 1 }, variants: [{ color: '#3fc9b8', color2: '#e6fbf7' }, { color: '#8f7fe6', color2: '#f0edff' }] },
      { id: 'dolphin',  name: '小海豚', intro: '我是小海豚，我很聪明，喜欢跳出水面。', nameEn: "Dolphin", introEn: "I'm a dolphin. I'm very smart, and I love jumping out of the water.", shape: 'dolphin',  color: '#6fc3e8', color2: '#f0faff', size: 64, speed: 120, stars: 5, weight: 3, motion: 'swim', move: 'leap' , react: [{ on: 'catch', kind: 'cheer', anim: 'flip' }], variants: [{ color: '#ff9ec0', color2: '#fff0f6' }, { color: '#a8a0f0', color2: '#f2f0ff' }] },
      { id: 'golden',   name: '金闪闪', intro: '我是金闪闪，我全身金灿灿的，很难遇到我哦。', nameEn: "Goldie", introEn: "I'm Goldie. I shine like gold, and I'm very hard to find!", shape: 'golden',   color: '#ffc93c', color2: '#fff6c9', size: 46, speed: 150, stars: 8, weight: 1, motion: 'swim', move: 'zigzag', moveOpts: { period: 1.1 }, rare: true, pop: { taps: 3, time: 2.6 }, react: [{ on: 'catch', kind: 'bonus', stars: 2 }, { on: 'catch', kind: 'cheer', anim: 'spin' }] },

      // ── v9 新增：高关卡才出现的稀有 / 传说生物与大家伙 ──
      { id: 'sunfish',    name: '翻车鱼', intro: '我是翻车鱼，我圆圆扁扁的，最喜欢躺在海面上晒太阳。', nameEn: "Sunfish", introEn: "I'm a sunfish. I'm round and flat, and I love to float in the sun.", shape: 'sunfish',    color: '#a9b8cc', color2: '#f3f6fa', size: 62, speed: 70,  stars: 9,  weight: 1, motion: 'swim', move: 'hover', moveOpts: { pause: 0.3 }, rare: true, pop: { taps: 2, time: 2.2 }, react: [{ on: 'catch', kind: 'bonus', stars: 2 }, { on: 'catch', kind: 'cheer', anim: 'flap' }], variants: [{ color: '#d9c0a0', color2: '#faf5ec' }, { color: '#c4b0e0', color2: '#f6f2fb' }] },
      { id: 'seadragon',  name: '叶海龙', intro: '我是叶海龙，我身上长着像树叶一样的小叶片，躲在海草里谁也找不到。', nameEn: "Leafy Seadragon", introEn: "I'm a leafy seadragon. I look like seaweed, so nobody can find me!", shape: 'seadragon',  color: '#b7c95a', color2: '#f2e9a8', size: 50, speed: 120, stars: 10, weight: 1, motion: 'float', move: 'wave', moveOpts: { bob: 0.6, period: 2.6 }, rare: true, pop: { taps: 2, time: 2.2 }, react: [{ on: 'escape', kind: 'hide', time: 3 }, { on: 'catch', kind: 'cheer', anim: 'twirl' }], variants: [{ color: '#e89a5a', color2: '#f7dfa8' }, { color: '#c97fc0', color2: '#f2c8e6' }] },
      { id: 'crystal',    name: '水晶水母', intro: '我是水晶水母，我像水晶一样会发光，只有最厉害的小渔夫才能遇到我。', nameEn: "Crystal Jelly", introEn: "I'm a crystal jelly. I glow like a crystal, and only the best little fishers ever meet me!", shape: 'crystal',    color: '#bfe9ff', color2: '#ffd6f5', size: 52, speed: 90,  stars: 15, weight: 1, motion: 'float', move: 'pulse', moveOpts: { vertical: true, period: 1.8 }, rare: true, legend: true, pop: { taps: 3, time: 2.6 }, react: [{ on: 'catch', kind: 'bonus', stars: 3 }, { on: 'escape', kind: 'dark', time: 3 }] },
      { id: 'eleceel',    name: '电鳗', intro: '我是电鳗，我的身体会放电，碰到我会麻麻的哦。', nameEn: "Electric Eel", introEn: "I'm an electric eel. My body makes electricity, so touching me feels tingly!", shape: 'eleceel',    color: '#f2c230', color2: '#3a3f5c', size: 54, speed: 85,  stars: 6,  weight: 3, motion: 'swim', move: 'wave', moveOpts: { bob: 0.7, period: 2.8 }, react: [{ on: 'wrap', kind: 'shock', stun: 2.5 }], variants: [{ color: '#4fd0f0', color2: '#3a3f5c' }, { color: '#a8e04a', color2: '#3a3f5c' }] },
      { id: 'hammerhead', name: '锤头鲨', intro: '我是锤头鲨，我的头像一把大锤子，眼睛长在两边。', nameEn: "Hammerhead Shark", introEn: "I'm a hammerhead shark. My head looks like a hammer, with eyes on both sides.", shape: 'hammerhead', color: '#93a7bd', color2: '#f4f7fa', size: 116, speed: 60, stars: 18, weight: 3, motion: 'swim', move: 'wave', moveOpts: { bob: 0.35, period: 3.6 }, big: true, bubbles: 5, pop: { idle: 2.8 }, react: [{ on: 'escape', kind: 'scare', time: 2.5 }, { on: 'catch', kind: 'cheer', anim: 'wiggle' }], predator: { eats: ['orange', 'blue', 'pink', 'clown', 'shrimp', 'angel', 'crab', 'lobster', 'eel', 'eleceel'], every: 5, range: 480, belly: 3 }, variants: [{ color: '#c2aa90', color2: '#faf5ee' }, { color: '#6f8fd0', color2: '#f0f4ff' }] },

      // ── 大家伙：big:true，需要 bubbles 个泡泡合成大泡泡才能捕获；weight 仅用于大鱼之间的相对出场概率 ──
      { id: 'shark',     name: '大鲨鱼', intro: '我是大鲨鱼，别害怕，我是你的好朋友。', nameEn: "Shark", introEn: "I'm a shark. Don't be scared, I'm your friend.", shape: 'shark',     color: '#8fb4d9', color2: '#f2f8ff', size: 96,  speed: 55, stars: 10, weight: 4, motion: 'swim', move: 'glide', moveOpts: { period: 3.5 }, big: true, bubbles: 3, pop: { idle: 3.5 }, react: [{ on: 'escape', kind: 'scare', time: 2.5 }, { on: 'catch', kind: 'cheer', anim: 'wiggle' }], predator: { eats: ['orange', 'blue', 'pink', 'clown', 'shrimp', 'angel', 'puffer', 'eel', 'lantern'], every: 6, range: 460, belly: 3 }, variants: [{ color: '#6fc0c0', color2: '#f0fbfb' }, { color: '#a8a0d9', color2: '#f5f2ff' }] },
      { id: 'manta',     name: '魔鬼鱼', intro: '我是魔鬼鱼，我游泳的时候，像在水里飞。', nameEn: "Manta Ray", introEn: "I'm a manta ray. When I swim, it looks like I'm flying.", shape: 'manta',     color: '#5b7fd6', color2: '#eef3ff', size: 108, speed: 45, stars: 12, weight: 3, motion: 'swim', move: 'wave', moveOpts: { bob: 0.5, period: 5 }, big: true, bubbles: 4, react: [{ on: 'catch', kind: 'cheer', anim: 'flap' }], variants: [{ color: '#4a5578', color2: '#eef3ff' }, { color: '#9a6fd6', color2: '#f5eeff' }] },
      { id: 'squid',     name: '大乌贼', intro: '我是大乌贼，遇到危险，我会喷出黑黑的墨汁。', nameEn: "Giant Squid", introEn: "I'm a giant squid. When I'm in danger, I squirt black ink.", shape: 'squid',     color: '#ff8a70', color2: '#ffe1d6', size: 120, speed: 40, stars: 15, weight: 3, motion: 'swim', move: 'pulse', moveOpts: { period: 3.2 }, big: true, bubbles: 5, pop: { idle: 3.5 }, react: [{ on: 'escape', kind: 'ink', area: 0.6, time: 5 }, { on: 'catch', kind: 'ink', area: 0.3, time: 2.5 }], predator: { eats: ['shrimp', 'orange', 'blue', 'pink', 'clown', 'crab'], every: 7, range: 420, belly: 3 }, variants: [{ color: '#d080e8', color2: '#f5dcff' }, { color: '#f2b84d', color2: '#fff0cc' }] },
      { id: 'bluewhale', name: '大蓝鲸', intro: '我是大蓝鲸，我是世界上最大的动物。', nameEn: "Blue Whale", introEn: "I'm a blue whale. I'm the biggest animal in the world.", shape: 'bluewhale', color: '#3f7fd9', color2: '#dcecff', size: 150, speed: 32, stars: 20, weight: 2, motion: 'swim', move: 'glide', moveOpts: { period: 7 }, big: true, bubbles: 6, react: [{ on: 'catch', kind: 'cheer', anim: 'spout' }, { on: 'catch', kind: 'bonus', stars: 3 }], variants: [{ color: '#2fa8b8', color2: '#d8f7f7' }, { color: '#5a5fd9', color2: '#e2e3ff' }] },
      { id: 'bigturtle', name: '大海龟', intro: '我是大海龟，我可以活很久很久。', nameEn: "Giant Turtle", introEn: "I'm a giant turtle. I can live for a very, very long time.", shape: 'bigturtle', color: '#4fb87a', color2: '#d8f5b8', size: 100, speed: 40, stars: 10, weight: 4, motion: 'swim', move: 'glide', moveOpts: { period: 5 }, big: true, bubbles: 3, react: [{ on: 'wrap', kind: 'cheer', anim: 'tuck' }], variants: [{ color: '#3fb0b8', color2: '#c4f0e0' }, { color: '#b8a84f', color2: '#f2ebb8' }] },
      { id: 'narwhal',   name: '独角鲸', intro: '我是独角鲸，我头上有一根长长的角，其实那是我的牙齿。', nameEn: "Narwhal", introEn: "I'm a narwhal. I have a long horn on my head. It's really a tooth!", shape: 'narwhal',   color: '#9fb8e8', color2: '#f5f8ff', size: 112, speed: 48, stars: 12, weight: 3, motion: 'swim', move: 'sprint', moveOpts: { burst: 0.3, period: 5 }, big: true, bubbles: 4, pop: { idle: 3.2 }, react: [{ on: 'escape', kind: 'burst', radius: 420 }, { on: 'catch', kind: 'cheer', anim: 'spin' }], variants: [{ color: '#e89fb9', color2: '#fff5f8' }, { color: '#cce89f', color2: '#fbfff5' }] },
      { id: 'orca',      name: '虎鲸', intro: '我是虎鲸，我的身上黑白相间，像穿了一件礼服。', nameEn: "Orca", introEn: "I'm an orca. I'm black and white, like I'm wearing a fancy suit.",   shape: 'orca',      color: '#2f3a52', color2: '#ffffff', size: 128, speed: 42, stars: 16, weight: 3, motion: 'swim', move: 'leap', moveOpts: { bob: 0.5, period: 4.5 }, big: true, bubbles: 5, pop: { idle: 2.8 }, react: [{ on: 'escape', kind: 'scare', time: 3 }, { on: 'catch', kind: 'cheer', anim: 'flip' }], predator: { eats: ['orange', 'blue', 'pink', 'clown', 'angel', 'penguin', 'seal', 'sword', 'dolphin'], every: 5, range: 520, belly: 4 } }
    ]
  };

  /** 当前难度等级对象（v7）。 */
  Game.difficulty = function () {
    var D = Game.CONFIG.DIFFICULTY;
    var id = Game.state && Game.state.difficulty;
    return D.levels[id] || D.levels[D.default];
  };

  /** 第 n 关的定义（v9）。超过最后一关时按 LEVEL_ENDLESS 推算，没有新解锁。 */
  Game.levelDef = function (n) {
    var C = Game.CONFIG, L = C.LEVELS, E = C.LEVEL_ENDLESS;
    n = Math.max(1, Math.floor(Number(n) || 1));
    var base = L[Math.min(n, L.length) - 1], extra = Math.max(0, n - L.length);
    return {
      n: n,
      goal: base.goal + extra * E.goal,
      speed: Math.min(E.speedMax, base.speed + extra * E.speed),
      pop: Math.min(E.popMax, base.pop + extra * E.pop),
      rare: base.rare,
      fish: extra ? [] : base.fish,
      items: extra ? [] : base.items,
      gifts: extra ? [] : (base.gifts || [])
    };
  };

  /** 当前关的定义（v9）。 */
  Game.level = function () {
    var lv = Game.state && Game.state.level;
    return Game.levelDef(lv && lv.n);
  };

  /** 生物 / 道具在第几关解锁（v9）；参数可以是 id 或定义对象。没列在任何关里的为 1。 */
  Game.unlockLevel = function (idOrObj) {
    var id = idOrObj && typeof idOrObj === 'object' ? idOrObj.id : idOrObj;
    var L = Game.CONFIG.LEVELS;
    for (var i = 0; i < L.length; i++) {
      if (L[i].fish.indexOf(id) >= 0 || L[i].items.indexOf(id) >= 0 || (L[i].gifts || []).indexOf(id) >= 0) return i + 1;
    }
    return 1;
  };

  /** 当前关是否已解锁该生物 / 道具（v9）。 */
  Game.isUnlocked = function (idOrObj) {
    var lv = Game.state && Game.state.level;
    return Game.unlockLevel(idOrObj) <= Math.max(1, (lv && lv.n) || 1);
  };

  /** v17：当前季节（CONFIG.SEASONS 里按顺序第一个匹配今天的项）。按日期缓存。 */
  Game.dateOverride = null;
  var seasonCache = { key: '', value: null };
  Game.season = function () {
    var d = Game.dateOverride || (Game.today ? Game.today() : null);
    if (!d) { var n = new Date(); d = n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2); }
    if (seasonCache.key === d && seasonCache.value) return seasonCache.value;
    var md = String(d).slice(5), list = Game.CONFIG.SEASONS || [], hit = null;
    for (var i = 0; i < list.length && !hit; i++) {
      var s = list[i];
      if (s.from <= s.to ? (md >= s.from && md <= s.to) : (md >= s.from || md <= s.to)) hit = s;
    }
    seasonCache = { key: d, value: hit || list[list.length - 1] || null };
    return seasonCache.value;
  };
  /** v17：按 id 取贴纸定义。 */
  Game.stickerById = function (id) {
    var L = Game.CONFIG.STICKERS || [];
    for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i];
    return null;
  };

  /** v16：颜色分组（小请求用）。按色相分成 7 组；饱和度低（灰、白、黑）返回 null。 */
  Game.colorGroup = function (hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
    if (!m) return null;
    var r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (d < 0.001) return null;
    var sat = d / (1 - Math.abs(2 * l - 1));
    if (sat < 0.35 || l > 0.9 || l < 0.12) return null;
    var h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    if (h >= 18 && h < 68 && sat < 0.45) return null;   // 棕、米、驼色：孩子不会叫它橙色或黄色
    if (h < 12 || h >= 345) return (l > 0.72 ? 'pink' : 'red');
    if (h < 40) return 'orange';
    if (h < 68) return 'yellow';
    if (h < 165) return 'green';
    if (h < 240) return 'blue';
    if (h < 290) return 'purple';
    return 'pink';
  };

  /** v15：装饰定义。 */
  Game.decoById = function (id) {
    var d = Game.CONFIG.TANK && Game.CONFIG.TANK.decos;
    for (var i = 0; d && i < d.length; i++) if (d[i].id === id) return d[i];
    return null;
  };

  /** v14：某种生物某套配色的"皮肤"（浅拷贝，只换 color / color2；结果缓存）。variant 为 0 或越界时返回 type 本身。 */
  var skinCache = {};
  Game.skin = function (type, variant) {
    var v = type && type.variants, k = Math.floor(Number(variant) || 0);
    if (!v || k < 1 || k > v.length || !v[k - 1]) return type;
    var key = type.id + '#' + k;
    if (skinCache[key] && skinCache[key].__base === type) return skinCache[key];
    var o = {};
    for (var f in type) if (Object.prototype.hasOwnProperty.call(type, f)) o[f] = type[f];
    if (v[k - 1].color) o.color = v[k - 1].color;
    if (v[k - 1].color2) o.color2 = v[k - 1].color2;
    Object.defineProperty(o, '__base', { value: type, enumerable: false });
    skinCache[key] = o;
    return o;
  };

  /** 当前关的节奏系数（v12）：越小事件越密。 */
  Game.pace = function () {
    var P = Game.CONFIG.PACING.levelPace, lv = Game.state && Game.state.level;
    var n = Math.max(1, Math.floor(Number(lv && lv.n) || 1));
    return P[Math.min(n, P.length) - 1];
  };

  /** 当前贝壳定义（v10）。 */
  Game.shell = function () {
    var S = Game.CONFIG.SHELLS, g = Game.state && Game.state.gear;
    var n = Math.floor(Number(g && g.shell) || 1);
    return S[Math.max(1, Math.min(S.length, n)) - 1];
  };

  /** 当前泡泡等级定义（v10）。 */
  Game.bubbleLevel = function () {
    var B = Game.CONFIG.BUBBLE_LEVELS, g = Game.state && Game.state.gear;
    var n = Math.floor(Number(g && g.bubble) || 1);
    return B[Math.max(1, Math.min(B.length, n)) - 1];
  };

  /** 按 id 取道具定义（v7），没有则返回 null。 */
  Game.itemById = function (id) {
    var list = Game.CONFIG.ITEMS;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  };
})();
