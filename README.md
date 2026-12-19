# You Have 10 Seconds — Web Port

A complete browser port of the GameMaker: Studio game **You Have 10 Seconds**
(all 4 areas, 40 stages, 3 item rooms, the finale, menus, options, achievements,
lives, timers, music and sound effects).

Instead of re-implementing the levels by hand, the port runs the **original game data and
original compiled GML code** from `data.win` on a small GameMaker-compatible runtime written in
JavaScript, so physics, timing, level scripts, the HUD and the menus behave like the real game.

## Run it

**Option A – just open it:** double-click `index.html` (Chrome / Edge / Firefox).
When opened from disk, sound effects use plain `<audio>` elements, so there is a little more latency
and music loops with a tiny gap.

**Option B – local server (recommended, uses WebAudio for tight sound and seamless music loops):**

```powershell
cd "WebPort"
python -m http.server 8000
```

then browse to <http://localhost:8000>. (Any static server works: `npx serve`, VS Code Live Server, …)

Click the page (or press any key) once to start — browsers require a user gesture before audio can play.

## Controls

| Action | Keys |
|---|---|
| Move | `←` `→` or `A` `D` |
| Jump (hold = higher, release early = short hop; double jump once you own the item) | `X`, `Space`, `↑` or `W` |
| Menu up / down | `↑` `↓` |
| Confirm / Back | `Enter` / `Backspace` |
| Magnet (after finding it) | `↓` (gamepad: B) |
| Player colour (secret) | `1` – `7` |
| Quit game (like the original) | `Esc` |
| Fullscreen / Mute (port extras) | `F` / `M` |

* **Mouse / touch:** press **Touch controls** in the toolbar for on-screen buttons
  (◀ ▶, ▲ ▼, BACK, OK, JUMP). They appear automatically on touch devices.
* **Gamepad:** D-pad or left stick, `A` = jump/confirm, `B` = back/magnet (standard-mapping pads).

## Port features

* Canvas 2D renderer, nearest-neighbour scaling, original 256×256 room → 512×512 view.
* Scales to any window; toolbar lets you choose **Fit**, **Pixel-perfect** (integer scale) or
  **Original** size (the in-game *Options → Resolution* X1/X2/X3 setting drives the Original size).
* Fullscreen, volume slider and mute.
* Progress (unlocked areas, items, achievements, audio/resolution options) is saved in
  `localStorage` — the web equivalent of the original `Game.ini`. **Reset save** in the toolbar erases it.
* The in-game **Exit game** / `Esc` quits like the original; the port shows a “Play again” screen.

## Project layout

```
index.html            page + UI overlays
css/style.css
js/gamedata.js        generated: sprites, objects, rooms, fonts, sound table, original GML bytecode
js/vm.js              GML bytecode interpreter + builtin function library (draw_*, audio_*, action_*, ini_*, …)
js/engine.js          instances, events, alarms, collisions, rooms, views, draw order
js/graphics.js        sprite / background / bitmap-font rendering with colour tinting
js/audio.js           WebAudio (http) or <audio> (file://) playback
js/input.js           keyboard + gamepad with GameMaker "check / pressed / released" semantics
js/main.js            boot, 60 Hz game loop, scaling, toolbar, touch buttons
assets/atlas0.png     original texture page extracted from data.win
assets/audio/         original sounds (music converted .wav → .ogg)
tools/                the extractor used to generate assets + gamedata.js from data.win
```

### Regenerating the data from the original game (optional)

Requires Python 3 (and `ffmpeg` on `PATH` for the music conversion). With the port folder
inside the original game folder (next to `data.win`):

```powershell
python tools/export.py
```

`python tools/gmdis.py gml_Object_oPlayer_Step_0` prints the disassembly of any original script.

## Notes for testers

* `index.html?room=N` starts straight in room `N` (3 = stage 1-1, 14 = 2-1, 25 = 3-1, 40 = 4-1, 50 = finale) — handy for QA.
* Debug leftovers of the original are preserved (e.g. `Ctrl` reduces HP, which only affects the health bar).
* Collision uses the sprites' bounding boxes exactly as the original does (no precise masks are used by the game).
