# Bubble Sea · Little Fisher

**English** | [简体中文](README.zh-CN.md)

An original fishing-style game for children aged 3–6. Tap the screen and a little seashell blows a bubble; wrap a sea creature in it and it becomes a friend who moves into your album. Clear levels to meet rarer creatures, collect items, and upgrade the shell and its bubbles.

**Play it now: https://yinghuiwang.github.io/bubble-sea/**

Built with plain Canvas 2D and WebAudio. No third-party runtime libraries, no network access, and it can be packed into a single HTML file to play offline.

## Designed for young children

- **Gentle by design**: no timer, no game over, no coins to spend, unlimited bubbles. A miss is just a soft pop, and a creature that gets away can simply be caught again.
- **A mode that never fails**: on the Easy setting no creature can ever pop a bubble, so the youngest players always succeed.
- **Easy to hit**: bubbles are large and hit detection is deliberately generous, sized for small fingers.
- **No reading required**: every button is a large icon, and a glowing hint appears after a few idle seconds.
- **It talks**: a little-girl voice announces what was caught, and creatures in the album introduce themselves.
- **English and Chinese**: interface text, creature names, introductions and voice all come in both languages, switchable at any time.
- **Levels that grow with the child**: ten levels and an endless mode; each level adds new creatures and new items.
- **A shell and bubbles that level up**: the seashell grows through five forms, and its bubbles change with it.
- **Easy on the eyes**: by default a rest reminder appears after 15 minutes of play; grown-ups can change the time or end with a good-night scene instead. Celebration effects never strobe.
- **Safe**: no ads, no external links, no network requests. Progress is stored only in the local browser.

## How to play

| Action | What happens |
|---|---|
| Tap anywhere | The seashell blows a bubble toward that spot; wrapping a creature earns stars |
| Keep tapping a "big one" | Bubbles merge and grow one by one until the creature is fully wrapped |
| Tap a wriggling creature again | Reinforces its bubble before it pops (see "Popping bubbles") |
| Item buttons (bottom left while playing) | Uses that item; the number shows how many are left |
| Book button (top right) | Opens the album, "My Friends" |
| Tap a creature in the album | Opens its card and it introduces itself |
| Speaker button (top right) | Mute / unmute |
| Gear button (next to the language button, and top right while playing) | Opens the settings: sound, language, and the grown-ups area (difficulty, start over and more), opened by holding for 3 seconds |
| Language button (top left of the title screen) | Switches between English and Chinese (also in the album header) |

The game follows your browser language on first launch: Chinese if the browser's preferred language is Chinese, English otherwise. Once you switch manually, your choice is remembered.

The first catch of each species pops up "New Friend!".

### Levels

Each level has a star goal, shown as the progress bar under the star counter. Reaching it starts the next level with a celebration that shows everything newly unlocked. Creatures swim faster, rare ones appear more often, and bubbles get popped more eagerly as the levels go up. After level 10 the game continues endlessly, a little harder each level.

| Level | Stars needed | New creatures | New item | Gift |
|---|---|---|---|---|
| 1 | 20 | Orange Fish, Blue Fish, Pink Fish, Clownfish, Shrimp, Starfish | | |
| 2 | 30 | Crab, Sea Snail, Pufferfish, Jellyfish | Super Bubble | Bubble Soap |
| 3 | 45 | Seahorse, Angelfish, Hermit Crab, Sea Turtle, Giant Turtle | Snowflake, Whirlpool | Upgrade Pearl |
| 4 | 60 | Octopus, Eel, Lobster, Shark | Bubble Shield | Bubble Soap |
| 5 | 80 | Lantern Fish, Penguin, Baby Whale, Rainbow Fish | Magnet | Upgrade Pearl |
| 6 | 100 | Seal, Swordfish, Electric Eel, Manta Ray | Double Stars, Triple Shot | Bubble Soap |
| 7 | 120 | Dolphin, Sunfish, Narwhal | Bubble Rain | Upgrade Pearl |
| 8 | 150 | Goldie, Giant Squid | Fish Treats | Bubble Soap |
| 9 | 180 | Leafy Seadragon, Orca, Hammerhead Shark | Rainbow Net | Upgrade Pearl |
| 10 | 220 | Crystal Jelly, Blue Whale | | |

One of each newly unlocked item is handed out when the level starts. In the album, creatures that are not unlocked yet show a lock and the level that unlocks them. "Start over" in the grown-ups area (tap twice to confirm) erases stars, album, items and levels.

### Several in one bubble

If they fit, a bubble wraps every small creature it touches: a plain bubble holds about two or three small fish, and a higher bubble level or Super Bubble holds more, up to five. Each one earns its usual stars, plus one extra star for every additional creature. If any of them is a struggler, the whole bubble needs the extra taps, and if time runs out they all escape. Big creatures are not included and still need several bubbles merged together. Whirlpool and Fish Treats bring small fish together, which pairs well with this.

### Popping bubbles

From level 3 on, spiky, clawed, horned or especially clever creatures do not give up at once:

- **Small ones** (Pufferfish, Crab, Lobster, Swordfish, Rainbow Fish, Goldie, Sunfish, Leafy Seadragon, Crystal Jelly) wriggle inside the bubble. Cracks appear, a ring counts down, and a little hand asks for more taps. Tap the bubble one to three more times in time and the catch is safe; otherwise the bubble pops and the creature darts away. No stars are lost, and it can be caught again.
- **Big ones** (Shark, Narwhal, Giant Squid, Orca, Hammerhead Shark) burst one merged bubble if no new bubble arrives for a while, with a wobble and cracks as a one-second warning.

The time allowed shrinks with the level and the difficulty setting, but never below 1.2 seconds. A higher bubble level gives more time, Super Bubble takes one tap off, and Bubble Shield stops all popping while it lasts. On Easy, and on levels 1 and 2, nothing pops at all.

### The shell and its bubbles

The seashell and its bubbles each have five levels, shown as two rows of dots at the bottom right. An Upgrade Pearl raises the shell by one, a Bubble Soap raises the bubbles by one. Levels 2 to 9 each hand out one of the two, so a child who uses them all reaches the top of both by level 9; they also drop now and then.

| Shell | Bubbles it blows | Bubble speed | Bubbles in flight | Per tap | Bonus |
|---|---|---|---|---|---|
| Little Shell | plain | ×1 | 4 | 1 | |
| Pearl Shell | pearly | ×1.15 | 5 | 1 | |
| Rainbow Shell | rainbow | ×1.3 | 6 | 1 | |
| Golden Shell | golden | ×1.4 | 6 | 1 | — |
| Star Shell | starry | ×1.5 | 6 | 2 | +1 star per catch |

Upgrading the shell changes how its bubbles look. The bubble level makes them bigger (up to ×1.32) and tougher (up to 75% more time before a creature can pop one).

### Difficulty

Difficulty is in the grown-ups area (gear button, then hold "Grown-ups" for 3 seconds). It changes immediately, with no restart, and is remembered. It multiplies with the level.

| Setting | Fish speed | Bubble size | Hit area | Bubbles for a big one | Stars | Item drops | Popping |
|---|---|---|---|---|---|---|---|
| Easy | ×0.65 | ×1.15 | ×1.15 | one fewer | ×1 | ×1.3 | never |
| Normal | ×1 | ×1 | ×1 | as listed | ×1 | ×1 | normal |
| Challenge | ×1.5 | ×0.78 | ×0.8 | two more | ×1.5 | ×0.85 | 40% fiercer |

### Items

Catching a big one (40%), a rare creature (50%), the legendary Crystal Jelly (always) or another creature worth 5 stars or more (10%) may pop out an item, which flies into the item bar at the bottom left. Only unlocked items drop. Tap an item to use it: its icon flies to whatever it works on, the shell, the bubbles or the whole sea, and takes effect on arrival. A small badge on each button shows which of the three it is, and the ring colour shows its grade (bronze, silver, gold). You can hold up to 4 kinds of ordinary items and 3 of each (Upgrade Pearl and Bubble Soap do not take a slot), saved with your progress. A drop that does not fit turns into a shower of stars instead. New items given on levelling up ignore this limit so every new item can be tried; if that leaves you holding more than 4 kinds, later drops turn into stars until a few have been used.

| Item | Works on | Effect |
|---|---|---|
| Super Bubble | Bubbles | For 12 seconds bubbles are twice as big, each hit on a big one counts as two, and wriggling creatures need one tap fewer |
| Bubble Shield | Bubbles | For 15 seconds no bubble can be popped |
| Bubble Soap | Bubbles | Raises the bubble level by one, permanently |
| Magnet | Shell | For 12 seconds bubbles aim themselves at the creature nearest to the tap and follow it |
| Triple Shot | Shell | For 12 seconds every tap blows three bubbles |
| Bubble Rain | Shell | Twelve bubbles fall from above, each aimed at a creature on screen |
| Rainbow Net | Shell | Sweeps the screen and catches every small creature at once; big ones get three bubbles each |
| Upgrade Pearl | Shell | Raises the shell level by one, permanently |
| Snowflake | Sea | For 10 seconds every creature swims at a quarter of its speed |
| Whirlpool | Sea | For 8 seconds small creatures are swirled together into one spot, so a single bubble can wrap several |
| Double Stars | Sea | For 20 seconds every catch gives twice the stars |
| Fish Treats | Sea | Eight more creatures swim in at once, at least one of them rare; the treats float mid-water and small creatures gather round them for 7 seconds |

### Reactions

Every creature reacts in its own way when a bubble wraps it, when it is caught, or when it breaks free.

| Reaction | Who | What happens |
|---|---|---|
| Ink | Giant Squid (breaking free, and when caught), Octopus (when caught) | Ink blots cover part of the sea for a few seconds; every bubble blown wipes some away |
| Electric shock | Electric Eel (the moment it is wrapped) | The shell is stunned for 2.5 seconds and cannot blow bubbles; reinforcing a wriggling bubble and using items still work |
| Sting | Jellyfish (when caught) | Bubbles fly at half speed for 4 seconds |
| Lights out | Lantern Fish (when caught), Crystal Jelly (breaking free) | The sea goes dark for about 3 seconds; creatures, bubbles and the shell each keep a circle of light |
| Bubble burst | Pufferfish, Crab, Lobster, Swordfish, Narwhal (breaking free) | Pops the bubbles flying nearby |
| Scare | Shark, Hammerhead Shark, Orca (breaking free) | Small creatures dart about faster for a few seconds |
| Vanish | Leafy Seadragon (breaking free) | Turns almost invisible for 3 seconds |
| Bonus stars | Baby Whale, Blue Whale, Rainbow Fish, Goldie, Sunfish, Crystal Jelly (when caught) | 2 to 5 extra stars |
| A little show | Everyone else | A flip, a spin, a hop, a twirl, tucking into the shell, puffing up, a water spout |

On Easy, and while Bubble Shield is active, the mischievous reactions are played as animation only and have no effect. A repeated reaction never stacks; the longer remaining time wins.

### Pacing: schools, big fish eating little fish, and other events

The sea does not stay the same. After a calm stretch an event arrives, then there is a short rest before calm returns; the higher the level, the more often events come. A banner at the top announces each one.

| Event | What happens | From level |
|---|---|---|
| A school arrives | A whole school of one kind of small fish swims past in formation (a line, a V or a ball), with a "caught / total" counter above. Catching all of them earns extra stars | 1 |
| Bubble party | For a while there are more fish and they arrive faster, and the music picks up | 2 |
| A big one arrives | One of the big creatures appears | 3 |
| Protect the little fish | A predator shows up together with a few of the fish it likes to eat | 4 |
| A rare visitor | A rare creature glides past slowly, sparkling | 5 |

**Big fish eat little fish.** The swordfish, seal, octopus, shark, hammerhead, orca and giant squid chase small fish: first the chase, then a wide-open mouth, then one gulp and a round belly. The fish being chased gets an exclamation mark and speeds away. Wrap it in a bubble while the mouth is open and the predator misses. Catch a predator with a full belly and the fish it swallowed pop back out one by one, each worth extra stars. It all stays cartoonish, with nothing frightening; legendary creatures are never eaten. On Easy, predators hunt half as often.

### Different colours and sparkly friends

Most creatures sometimes turn up in another colour (about 18% of the time), such as a blue lobster, a brown seal or a pink dolphin, with two alternatives each. The first catch of a new colour shows "New color!". From level 2 you may also meet a sparkly friend with a golden glow and little stars circling it (about 3%), worth one extra star. The dots under each album card show which colours you have seen, and a small gold star in the corner means you have caught the sparkly version; on the detail page, tap a lit dot to see that colour. The Rainbow Fish, Goldie, the orca and the Crystal Jelly come in one look only.

### Every tap gets an answer

- Stars count in one by one as they reach the counter at the top left, which bounces each time, and a run of stars chimes higher and higher.
- Bubbles stretch and leave a little trail as they fly and bounce as they inflate; the moment one wraps a creature, it freezes for an instant with a white flash.
- Catches in quick succession climb in pitch, and when catches come thick and fast a soft layer of bells joins the music.
- When all the bubbles are already out, the shell answers with a tiny puff of a bubble.
- An empty bubble still floating in the water can be tapped to pop it, higher up for a higher note, like a xylophone.

### Little requests from friends

Every so often a friend swims in from the left with an order: the bubble next to it shows what it wants, with a row of empty dots below.

- **A particular kind**: a picture of one creature, say two crabs.
- **A colour**: red, orange, yellow, green, blue, purple or pink. Colour variants count; browns, greys, whites and black do not.
- **Big or small**: a big friend is one of the big creatures, small friends are the shrimp and the blue fish.

Each matching catch is counted out loud ("One! Two! Three!") and lights up a dot; when they are all caught the friend says "Thank you! Let's have a party!" and you get 2 stars for each. Matching creatures have a little heart floating over them, and if none are around one soon swims in. The number asked for grows with the level, from 1–2 up to 3–5. Unfinished requests are fine: after a while the friend quietly leaves, with no message and no penalty.

### A sea that answers back

While playing and on the title screen, tapping anywhere also makes the sea floor react (a bubble is blown as usual): seaweed sways, background bubbles pop, coral shrinks and springs back with a few bubbles, sand puffs up, and now and then a little starfish peeks out and blinks.

### Big ones

A large creature does not fit in one bubble. Several bubbles have to merge into one big bubble, and the larger the creature, the more bubbles it takes and the bigger the final bubble. A row of small bubble icons above it shows how many are still needed. Once a big one has a bubble on it, it turns around at the screen edge instead of swimming away.

| Big one | Bubbles needed | Stars |
|---|---|---|
| Shark, Giant Turtle | 3 | 10 |
| Manta Ray, Narwhal | 4 | 12 |
| Giant Squid | 5 | 15 |
| Orca | 5 | 16 |
| Hammerhead Shark | 5 | 18 |
| Blue Whale | 6 | 20 |

### All 37 creatures

- **Little friends (29)**: Orange Fish, Blue Fish, Pink Fish, Pufferfish, Jellyfish, Crab, Seahorse, Octopus, Sea Turtle, Starfish, Baby Whale, Clownfish, Shrimp, Angelfish, Sea Snail, Hermit Crab, Lobster, Eel, Lantern Fish, Penguin, Seal, Swordfish, Dolphin, Electric Eel, the rare Rainbow Fish, Goldie, Sunfish and Leafy Seadragon, and the legendary Crystal Jelly.
- **Big ones (8)**: Shark, Manta Ray, Giant Squid, Blue Whale, Giant Turtle, Narwhal, Orca, Hammerhead Shark.

Each creature moves in its own way: the jellyfish pulses upward and sinks, the shrimp flicks itself backwards, crabs scuttle and stop, the eel swims in big waves, the penguin zigzags, the dolphin leaps in arcs, the swordfish sprints in a straight line, turtles and whales glide slowly, and the seahorse hovers in place. A bubble aimed at a creature leads it slightly, so a tap on the creature still lands.

## My fish tank

The fish tank button on the title screen (and in the album header) opens a little tank that belongs to the child.

- **Moving in**: tap "Friends" at the top right and choose from the small creatures you have already caught, up to six; each one comes in a random colour you have seen. Tap it again to move it out.
- **Feeding**: tap the water to sprinkle some food; your friends swim over to eat and, once full, circle lazily.
- **Petting**: tap a friend and it does a little trick, shows a heart and sometimes introduces itself.
- **Growing**: friends that are fed and petted grow, in three steps. Moving a friend out and back in keeps its growth.
- **Decorating**: tap "Decorate" to buy seaweed, coral, an anemone, a starfish rock, a bubbler, a treasure chest, a little castle, a little shipwreck, a little lighthouse or a rainbow arch with stars (10 to 300). Each is yours for good and can be placed or put away at any time, up to eight at once; drag one to move it, and tap it for a little animation, such as the chest opening and letting out bubbles.

Buying decorations lowers your star total but does not affect level progress.

## Sticker book

The pink button on the left of the title screen opens the sticker book; a little red dot shows when there are new stickers.

There are 34 stickers, earned just by playing: the first catch; 50, 200 and 500 catches; meeting 5, 12, 24 and all kinds of friends; catching big ones; catching a sparkly friend; seeing 10 new colours; finishing requests; fitting 3 or 5 friends in one bubble; catching a whole school; rescuing little fish; using 10 items; reaching levels 3, 6 and 10; keeping, growing and decorating friends in the fish tank; playing on 3 and 7 different days; finding today's guest; and 5 seasonal stickers. A small "New sticker!" card pops up when one is earned.

In the book, the tray at the bottom (on the right in landscape) holds every sticker: earned ones in colour, the rest as grey silhouettes. Drag a sticker onto the page to stick it, drag it around to move it, or drag it back to the tray to put it away. Tapping a sticker makes it wiggle, and friend stickers also introduce themselves.

## Today's guest and the seasons

Each day a special guest wearing a little hat comes to visit. It is picked from the date, stays the same all day, and is never the same two days in a row. It swims next to the title (tap it for a hint), and about 20 seconds into play it slowly swims into the sea. The guest is slow, never struggles and causes no mischief, so it is easy to catch; catching it gives 5 extra stars, a thank-you and a present. If it gets away, it comes back a little later.

The sea follows the calendar too: snowflakes drift in winter and the guest wears a knitted hat; spring brings petals and a flower, summer brings sunlight sparkles and a straw hat, and autumn brings falling leaves and a leaf on the head. New Year's Day and Children's Day (June 1) have confetti and party hats. The background music picks up a seasonal touch as well, such as little bells in winter. Finding the guest in each season earns a matching seasonal sticker.

## For grown-ups

The **Grown-ups** button in the settings opens only after being held for 3 seconds (a ring fills up), which young children rarely do. Inside:

- **Time played today**, a chart of the last 7 days, and **new friends today**: tap an icon to hear it introduce itself, with the text shown below so you can talk about it together.
- **Break time**: off, or 10, 15, 20 or 30 minutes. **When time is up** can be "Remind" (the original rest reminder) or "Say good night": the sea slowly turns to night, the creatures settle on the sea floor and fall asleep, the shell closes its eyes and a lullaby plays. Tapping does nothing on this screen; a grown-up holds the moon at the bottom right for 3 seconds to return to the title screen.
- Separate switches for **music, sound effects and voice**.
- **Calm sea**: mischievous reactions play as animation only, predators do not chase, the screen does not shake or flash white, and sparkle effects are halved. It follows the system "reduce motion" setting by default.
- **Difficulty** and **Start over** live here too, out of reach of little fingers.

The play log is stored only in this browser on this device and is never uploaded.

## Install on a phone or tablet

The game is a Progressive Web App. Open https://yinghuiwang.github.io/bubble-sea/ once, add it to the home screen, and it runs full screen like an app and works offline.

| Device | How to install |
|---|---|
| iPhone / iPad | Open the link in Safari, tap the Share button, then "Add to Home Screen" |
| Android | Open the link in Chrome, open the menu, then "Install app" or "Add to Home screen" |
| Desktop Chrome / Edge | Click the install icon at the right of the address bar |

You do not have to remember this: opened in a phone or tablet browser, the game shows these steps itself. The guide pops up once on the first visit and stays available behind the **Install** button at the top right of the title screen. It picks the steps for the device (Safari, other iOS browsers, Android, or an in-app browser such as WeChat, which first has to hand over to the regular browser), and where the browser offers a native install prompt it shows a single "Install now" button instead. The button disappears once the game runs from the home screen.

The first visit downloads about 4.3 MB (mostly voice clips), with a loading screen and progress bar while it does. After that the game starts from the local cache and picks up new versions in the background; an update takes effect the next time the game is opened.

Progress is stored per browser. On iOS the home-screen app keeps its own storage, separate from Safari.

## Touch and mouse

The same code runs on desktop and on touch devices, with no separate mobile version.

- Input goes through Pointer Events, so mouse, finger and stylus all work, and several fingers can tap at once.
- Page scrolling, pinch zoom, double-tap zoom, pull-to-refresh and the long-press menu are disabled inside the game.
- Buttons and text stay clear of the notch, rounded corners and the home indicator; the background still fills the whole screen. On desktop these margins are zero and nothing changes.
- Landscape and portrait are both supported, and the layout follows rotation.
- The screen is kept awake while playing, where the browser supports it.

## Running it locally

Open `index.html` in a browser. No server and nothing to install.

To try the PWA features (install, offline) locally, serve the folder over HTTP, for example `python3 -m http.server`, and open `http://localhost:8000/`.

## Building a single file

```bash
npm install      # one dev dependency, esbuild, used for minification
npm run build
```

This produces `dist/BubbleSea.html` (about 3.7 MB, including both voice sets). All scripts, styles and voice clips are minified and inlined, with no external resources, so the file can be sent to someone or copied onto a tablet as is.

The file name comes from the English game title in `js/i18n.js`. Each build empties `dist/` first.

## Project layout

```
index.html            Page entry
js/
  config.js           Gameplay parameters, creature list, voice lines, and the interface
                      contract between modules (the comment block at the top, in Chinese)
  voice-data.js       Pre-synthesised voice clips in both languages (generated; do not edit)
  i18n.js             Interface strings in both languages, current language and switching
  art.js              Drawing: seabed background, 37 creatures, bubbles, the seashell, item icons
  audio.js            Sound: synthesised effects, background melody, voice playback
  ui.js               Interface: title screen, star counter, album, creature cards,
                      celebrations, rest reminder,
                      settings panel, item bar,
                      level and upgrade celebrations
  entities.js         Gameplay: spawning and swimming, bubbles, collisions, bubble merging
                      for big ones, struggling and popping, reactions, item effects,
                      shell and bubble levels, particle effects
  main.js             Startup, canvas, input, main loop, save data, levels, item drops
  install.js          "Add to home screen" guide shown in mobile browsers (PWA only)
manifest.webmanifest  PWA manifest: app name, icons, full-screen display
sw.js                 Service worker: caches the game files so it works offline
icons/                App icons (generated)
tools/gen-voice.mjs   Generates the voice data
tools/icon.html       Source of the app icon, drawn with the game's own art
tools/gen-icons.sh    Renders tools/icon.html into icons/
build.mjs             Single-file build script
```

Every module is a plain script attached to the global `window.Game`. No ES modules are used, so the game also runs when opened straight from `file://`.

Code comments are written in Chinese.

## Tuning the game

Gameplay parameters live in `js/config.js`:

| To change | Edit |
|---|---|
| Number of creatures on screen | `MAX_FISH`, `MIN_FISH` |
| Bubble size and hit generosity | `BUBBLE_RADIUS`, `HIT_SCALE` |
| Colour variants and sparkly friends | `VARIANTS`, and `variants` on each creature |
| How often requests come, how many, and the reward | `REQUESTS` |
| Stickers and what earns them; how many fit on the page | `STICKERS`, `STICKER_PAGE` |
| When today's guest comes and its reward; seasons and their dates | `VISITOR`, `SEASONS` |
| Item slots and stars for a drop that does not fit | `ITEM_SLOTS`, `ITEM_OVERFLOW_STARS` |
| How much fits in one bubble | `MULTI_CATCH` |
| Event pacing, kinds and weights | `PACING` |
| Which creatures school and which hunt | `school` and `predator` in `FISH_TYPES` |
| Levels: star goals, speed, popping, what unlocks and what is given | `LEVELS`, `LEVEL_ENDLESS` |
| Which creatures struggle, and how hard | `pop` in `FISH_TYPES`, `POP_MIN_TIME` |
| How a creature reacts | `react` in `FISH_TYPES`; `INK_WIPE`, `SCARE_SPEED` |
| Shell and bubble levels | `SHELLS`, `BUBBLE_LEVELS` |
| Grown-ups defaults (break time, what happens, sound, calm sea) and hold time | `PREFS_DEFAULT`, `REST_OPTIONS`, `PARENT_HOLD` |
| Fish tank: capacity, growth steps, decorations and prices | `TANK` |
| How often big ones appear | `BIG_FIRST_DELAY`, `BIG_INTERVAL` |
| A creature's size, speed, stars, spawn weight, bubbles needed | `size`, `speed`, `stars`, `weight`, `bubbles` in `FISH_TYPES` |
| How a creature swims | `move` and `moveOpts` in `FISH_TYPES`; the twelve styles and their defaults are in `MOVE_STYLES` |
| Creature names and introductions | `nameEn` / `introEn` (English) and `name` / `intro` (Chinese) in `FISH_TYPES`; regenerate the voice afterwards |
| Difficulty levels | `DIFFICULTY.levels` (speed, hit area, bubble size, bubbles for big ones, stars, item drops) |
| Item drop chances and stack limit | `ITEM_DROP_BIG`, `ITEM_DROP_RARE`, `ITEM_DROP_SPECIAL`, `ITEM_MAX_STACK` |
| Item durations and strength | `duration`, `bubbleScale`, `speedMul`, `starMul`, `count` in `ITEMS` |
| Catch phrases and interface voice lines | `VOICE_PHRASE*`, `UI_VOICE_EN`, `UI_VOICE`; regenerate the voice afterwards |
| Interface text and the fallback language | `STR` and `DEFAULT_LANG` in `js/i18n.js` |

Adding a creature takes four steps: add an entry to `FISH_TYPES` with names and introductions in both languages, list its id under the level that unlocks it in `LEVELS`, add a drawing branch for its `shape` in `js/art.js`, then regenerate the voice.

## Publishing your own copy

The repository root is the website: GitHub Pages serves `index.html`, `js/`, `manifest.webmanifest`, `sw.js` and `icons/` as they are, with no build step. Fork the repository, then enable Pages for the `main` branch and the `/` folder under Settings → Pages.

When you add or remove a game file, update the `FILES` list in `sw.js` and bump `VERSION` there, so installed copies fetch the new file set.

The single-file build (`dist/BubbleSea.html`) leaves out the manifest, icons, service worker and install guide; it is meant to be opened directly from disk.

## Regenerating the voice

The voice is pre-synthesised MP3, 139 clips per language (37 catch announcements, 37 self-introductions, 65 lines for the interface, items, levels, upgrades and events), stored as base64 in `js/voice-data.js`.

```bash
node tools/gen-voice.mjs
npm run build
```

This needs macOS (it uses the built-in `say` command) and [ffmpeg](https://ffmpeg.org/).

The child-like voice is made by synthesising with a system female voice (Samantha for English, Tingting for Chinese) and then raising pitch and formants together. Environment variables adjust it:

| Variable | Default | Effect |
|---|---|---|
| `VOICE_EN` / `VOICE_ZH` | `Samantha` / `Tingting` | System voice |
| `PITCH` (or `PITCH_EN` / `PITCH_ZH`) | `1.35` | Pitch multiplier. Higher sounds younger; too high sounds like a chipmunk |
| `RATE` (or `RATE_EN` / `RATE_ZH`) | `165` / `150` | Synthesis speaking rate |
| `TEMPO` | `0.92` | Speed correction after pitch shifting; below 1 is slower |

For example: `PITCH=1.25 node tools/gen-voice.mjs`

If a clip is missing, the game falls back to the browser's built-in speech synthesis.

## Good to know

- **Voice licensing**: the clips in this repository are synthesised with macOS system voices and then pitch-shifted. Whether system voice output may be used for public or commercial distribution is governed by Apple's licence terms; check them yourself, or replace the clips with voice work you have clear rights to before publishing.
- **Save data**: stars, the album, items, levels and upgrades are kept in the browser's `localStorage`. Switching browsers or clearing site data loses them.
- **iOS silent switch**: with the side switch set to silent the game makes no sound. That is system behaviour.
- **Narrow phones in portrait**: everything scales with the shorter screen edge, so creatures are small on small screens. Increase `size` in `FISH_TYPES` if they are hard to tap.

## License

The code is released under the [MIT License](LICENSE).

The voice clips in `js/voice-data.js` are synthesised with macOS system voices, and their use is additionally subject to Apple's system voice licence terms (see "Voice licensing" above). Check those terms before redistributing or using them commercially, or use `tools/gen-voice.mjs` to replace them with voice work you are licensed to use.

## About

This is an original game. The mechanics belong to the fishing-game genre, but the name, characters, artwork, music and voice were all made for this project.
