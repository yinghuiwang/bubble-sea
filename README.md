# Bubble Sea · Little Fisher

**English** | [简体中文](README.zh-CN.md)

An original fishing-style game for children aged 3–6. Tap the screen and a little seashell blows a bubble; wrap a sea creature in it and it becomes a friend who moves into your album.

**Play it now: https://yinghuiwang.github.io/bubble-sea/**

Built with plain Canvas 2D and WebAudio. No third-party runtime libraries, no network access, and it can be packed into a single HTML file to play offline.

## Designed for young children

- **No way to fail**: no timer, no coins to spend, unlimited bubbles. A miss is just a gentle pop.
- **Easy to hit**: bubbles are large and hit detection is deliberately generous, sized for small fingers.
- **No reading required**: every button is a large icon, and a glowing hint appears after a few idle seconds.
- **It talks**: a little-girl voice announces what was caught, and creatures in the album introduce themselves.
- **English and Chinese**: interface text, creature names, introductions and voice all come in both languages, switchable at any time.
- **Adjustable difficulty**: three levels in the settings panel, from slow fish and big bubbles to fast fish and small bubbles.
- **Surprise items**: rare creatures and big ones sometimes drop an item, such as a bubble rain or a snowflake that slows everyone down.
- **Easy on the eyes**: a rest reminder appears after 15 minutes of play, and celebration effects never strobe.
- **Safe**: no ads, no external links, no network requests. Progress is stored only in the local browser.

## How to play

| Action | What happens |
|---|---|
| Tap anywhere | The seashell blows a bubble toward that spot; wrapping a creature earns stars |
| Keep tapping a "big one" | Bubbles merge and grow one by one until the creature is fully wrapped |
| Book button (top right) | Opens the album, "My Friends" |
| Tap a creature in the album | Opens its card and it introduces itself |
| Speaker button (top right) | Mute / unmute |
| Language button (top left of the title screen) | Switches between English and Chinese (also in the album header) |
| Gear button (next to the language button, and top right while playing) | Opens the settings: difficulty, sound, language |
| Item buttons (bottom left while playing) | Uses that item; the number shows how many are left |

The game follows your browser language on first launch: Chinese if the browser's preferred language is Chinese, English otherwise. Once you switch manually, your choice is remembered.

Every 20 stars triggers a celebration, and the first catch of each species pops up "New Friend!".

### Big ones

A large creature does not fit in one bubble. Several bubbles have to merge into one big bubble, and the larger the creature, the more bubbles it takes and the bigger the final bubble. A row of small bubble icons above it shows how many are still needed.

Progress never goes backwards: once a big one has a bubble on it, it turns around at the screen edge instead of swimming away.

| Big one | Bubbles needed | Stars |
|---|---|---|
| Shark, Giant Turtle | 3 | 10 |
| Manta Ray, Narwhal | 4 | 12 |
| Giant Squid | 5 | 15 |
| Orca | 5 | 16 |
| Blue Whale | 6 | 20 |

### Difficulty

Open the settings with the gear button. The level changes immediately, with no restart, and is remembered. There is still no way to fail at any level.

| Level | Fish speed | Bubble size | Hit area | Bubbles for a big one | Stars | Item drops |
|---|---|---|---|---|---|---|
| Easy | ×0.65 | ×1.2 | ×1.25 | one fewer | ×1 | ×1.3 |
| Normal | ×1 | ×1 | ×1 | as listed | ×1 | ×1 |
| Challenge | ×1.5 | ×0.78 | ×0.8 | two more | ×1.5 | ×0.85 |

### Items

Catching a big one (60%), a rare creature (80%) or another creature worth 5 stars or more (15%) may pop out an item, which flies into the item bar at the bottom left. The very first big or rare catch always drops one. Tap an item to use it; up to 9 of each are kept and saved with your progress.

| Item | Effect |
|---|---|
| Super Bubble | For 12 seconds bubbles are twice as big, and each hit on a big one counts as two bubbles |
| Snowflake | For 10 seconds every creature swims at a quarter of its speed |
| Magnet | For 12 seconds bubbles aim themselves at the creature nearest to the tap and follow it |
| Double Stars | For 20 seconds every catch gives twice the stars |
| Bubble Rain | Twelve bubbles fall from above, each aimed at a creature on screen |
| Fish Treats | Eight more creatures swim in at once, at least one of them rare |

### All 32 creatures

- **Little friends (25)**: Orange Fish, Blue Fish, Pink Fish, Pufferfish, Jellyfish, Crab, Seahorse, Octopus, Sea Turtle, Starfish, Baby Whale, Clownfish, Shrimp, Angelfish, Sea Snail, Hermit Crab, Lobster, Eel, Lantern Fish, Penguin, Seal, Swordfish, Dolphin, plus the rare Rainbow Fish and Goldie.
- **Big ones (7)**: Shark, Manta Ray, Giant Squid, Blue Whale, Giant Turtle, Narwhal, Orca.

Each creature moves in its own way: the jellyfish pulses upward and sinks, the shrimp flicks itself backwards, crabs scuttle and stop, the eel swims in big waves, the penguin zigzags, the dolphin leaps in arcs, the swordfish sprints in a straight line, turtles and whales glide slowly, and the seahorse hovers in place. A bubble aimed at a creature leads it slightly, so a tap on the creature still lands.

## Install on a phone or tablet

The game is a Progressive Web App. Open https://yinghuiwang.github.io/bubble-sea/ once, add it to the home screen, and it runs full screen like an app and works offline.

| Device | How to install |
|---|---|
| iPhone / iPad | Open the link in Safari, tap the Share button, then "Add to Home Screen" |
| Android | Open the link in Chrome, open the menu, then "Install app" or "Add to Home screen" |
| Desktop Chrome / Edge | Click the install icon at the right of the address bar |

You do not have to remember this: opened in a phone or tablet browser, the game shows these steps itself. The guide pops up once on the first visit and stays available behind the **Install** button at the top right of the title screen. It picks the steps for the device (Safari, other iOS browsers, Android, or an in-app browser such as WeChat, which first has to hand over to the regular browser), and where the browser offers a native install prompt it shows a single "Install now" button instead. The button disappears once the game runs from the home screen.

The first visit downloads about 2.3 MB (mostly voice clips). After that the game starts from the local cache and picks up new versions in the background; an update takes effect the next time the game is opened.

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

This produces `dist/BubbleSea.html` (about 2.1 MB, including both voice sets). All scripts, styles and voice clips are minified and inlined, with no external resources, so the file can be sent to someone or copied onto a tablet as is.

The file name comes from the English game title in `js/i18n.js`. Each build empties `dist/` first.

## Project layout

```
index.html            Page entry
js/
  config.js           Gameplay parameters, creature list, voice lines, and the interface
                      contract between modules (the comment block at the top, in Chinese)
  voice-data.js       Pre-synthesised voice clips in both languages (generated; do not edit)
  i18n.js             Interface strings in both languages, current language and switching
  art.js              Drawing: seabed background, 32 creatures, bubbles, the seashell
  audio.js            Sound: synthesised effects, background melody, voice playback
  ui.js               Interface: title screen, star counter, album, creature cards,
                      celebrations, rest reminder,
                      settings panel, item bar
  entities.js         Gameplay: spawning and swimming, bubbles, collisions, bubble merging
                      for big ones, item effects, particle effects
  main.js             Startup, canvas, input, main loop, save data, item drops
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
| Celebration interval | `MILESTONE_EVERY` |
| Minutes before the rest reminder | `REST_REMINDER_MINUTES` |
| How often big ones appear | `BIG_FIRST_DELAY`, `BIG_INTERVAL` |
| A creature's size, speed, stars, spawn weight, bubbles needed | `size`, `speed`, `stars`, `weight`, `bubbles` in `FISH_TYPES` |
| How a creature swims | `move` and `moveOpts` in `FISH_TYPES`; the twelve styles and their defaults are in `MOVE_STYLES` |
| Creature names and introductions | `nameEn` / `introEn` (English) and `name` / `intro` (Chinese) in `FISH_TYPES`; regenerate the voice afterwards |
| Difficulty levels | `DIFFICULTY.levels` (speed, hit area, bubble size, bubbles for big ones, stars, item drops) |
| Item drop chances and stack limit | `ITEM_DROP_BIG`, `ITEM_DROP_RARE`, `ITEM_DROP_SPECIAL`, `ITEM_MAX_STACK` |
| Item durations and strength | `duration`, `bubbleScale`, `speedMul`, `starMul`, `count` in `ITEMS` |
| Catch phrases and interface voice lines | `VOICE_PHRASE*`, `UI_VOICE_EN`, `UI_VOICE`; regenerate the voice afterwards |
| Interface text and the fallback language | `STR` and `DEFAULT_LANG` in `js/i18n.js` |

Adding a creature takes three steps: add an entry to `FISH_TYPES` with names and introductions in both languages, add a drawing branch for its `shape` in `js/art.js`, then regenerate the voice.

## Publishing your own copy

The repository root is the website: GitHub Pages serves `index.html`, `js/`, `manifest.webmanifest`, `sw.js` and `icons/` as they are, with no build step. Fork the repository, then enable Pages for the `main` branch and the `/` folder under Settings → Pages.

When you add or remove a game file, update the `FILES` list in `sw.js` and bump `VERSION` there, so installed copies fetch the new file set.

The single-file build (`dist/BubbleSea.html`) leaves out the manifest, icons, service worker and install guide; it is meant to be opened directly from disk.

## Regenerating the voice

The voice is pre-synthesised MP3, 80 clips per language (32 catch announcements, 32 self-introductions, 16 lines for the interface, items and difficulty levels), stored as base64 in `js/voice-data.js`.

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
- **Save data**: stars, the album and items are kept in the browser's `localStorage`. Switching browsers or clearing site data loses them.
- **iOS silent switch**: with the side switch set to silent the game makes no sound. That is system behaviour.
- **Narrow phones in portrait**: everything scales with the shorter screen edge, so creatures are small on small screens. Increase `size` in `FISH_TYPES` if they are hard to tap.

## License

The code is released under the [MIT License](LICENSE).

The voice clips in `js/voice-data.js` are synthesised with macOS system voices, and their use is additionally subject to Apple's system voice licence terms (see "Voice licensing" above). Check those terms before redistributing or using them commercially, or use `tools/gen-voice.mjs` to replace them with voice work you are licensed to use.

## About

This is an original game. The mechanics belong to the fishing-game genre, but the name, characters, artwork, music and voice were all made for this project.
