# Arena Strike — Online 5v5 Browser FPS

A fast, server-authoritative **5v5 online team deathmatch shooter** that runs in any modern desktop or mobile browser.
Real people join the same match from anywhere (share a link or a 4-letter room code); **bots fill every empty slot**,
so a match is always 5v5 and starts within seconds even if you are playing alone.

Built with **Three.js** (rendering) and **Node.js + `ws`** (authoritative game server, static file hosting, rooms).
No build step, no bundler — clone, `npm install`, `npm start`.

> The repository previously contained a single-player Unity WebGL prototype (commit `4c028d8` and earlier).
> It has been replaced by this online version; the old files remain available in git history.

## Quick start

```bash
npm install
npm start            # http://localhost:8090
# optional: PORT=3200 npm start   (PowerShell: $env:PORT='3200'; npm start)
```

Open the printed URL. To play with a friend on the same network, they open one of the **LAN** URLs the server prints
(e.g. `http://192.168.1.20:8090`). To play over the internet, run the server on any host with a public address
(a small VPS, a tunnel such as Cloudflare Tunnel / ngrok, etc.) — the client connects its WebSocket back to the same
host/port that served the page, so no client configuration is needed.

### Making a match

| Action | What happens |
|---|---|
| **Quick Match** | Joins the public quick-match room. An 8-second countdown starts (new arrivals extend it by 3 s), then the match launches on a random map with everyone who joined plus bots for the remaining slots. If a match is already running you wait in the lobby and are added to the next one automatically. |
| **Create Room** | Creates a private room with a 4-letter code. You are the host: pick the map, start the match, or share the link (`?room=CODE`). |
| **Join Room** | Enter a code to join a friend's private room. |
| Loadout | Choose your primary (M16 rifle, Remington 870 shotgun, AWM sniper, RPG-7) and name before connecting. |

In custom rooms **every human is spread across the two teams** (balanced), and bots fill all remaining slots to 5v5.
Players can switch primary, and the host can switch the map, while in the lobby. Leaving mid-match hands your soldier
to a bot; if everyone leaves, the match is cleaned up.

## Rules

- **Mode:** Team Deathmatch, 5v5. **First team to 50 kills wins**, or the team ahead when the **7-minute** timer runs out.
- **Teams:** Shadow Ops (blue) vs Ghost Squad (red).
- **Respawn:** 3 seconds after death. Kills, deaths, headshots, best streak and score are tracked per player.
- **Friendly fire** is off.

## Weapons

| Slot | Weapon | Behaviour |
|---|---|---|
| 1 (primary) | **M16 Assault Rifle** | Fully automatic, 30-round mag, 720 RPM, strong headshot multiplier. |
| 1 (primary) | **Remington 870 Shotgun** | 8-pellet spread, devastating up close. |
| 1 (primary) | **AWM Sniper** | Bolt-action, 92 body damage, lethal headshots, true scope overlay with ADS zoom. |
| 1 (primary) | **RPG-7** | Rocket launcher with splash damage, ideal against groups. |
| 2 (sidearm) | **9mm Pistol** | Always carried, infinite reserve. |
| 3 (melee) | **Machete** | Fast melee kill in front of you. |
| Throwable | **Frag grenade** | Up to 2 per life, bounces, 2.6 s fuse, radial damage. |

All weapons are real 3D models with first-person viewmodels (hands not required) and third-person models for other
players, including animated 3D character models (idle / run / shoot / death poses) per team.

## Maps

Three original, hand-built **3D maps** with baked floor collision + nav grids, inspired by classic arena layouts:

- **Frozen Fort** (`snow_fort`) — 60 × 67 m snow fort with towers, courtyards and long sightlines.
- **Old Town** (`old_town`) — 88 × 114 m town arena with streets, buildings and flank routes. (largest)
- **Desert Duel** (`desert_arena`) — 71 × 52.5 m multi-level desert arena with a central pit and ramps.

Each map is a single optimized GLB (~1–2 MB) plus a compact grid (walkability, cover, spawn points, nav BFS).

## Controls

### Desktop
| Input | Action |
|---|---|
| `W A S D` | Move |
| Mouse | Look |
| Left click | Fire (hold for automatic weapons) |
| Right click (hold) | Aim down sights / sniper scope |
| `Shift` | Sprint |
| `Space` | Jump |
| `R` | Reload |
| `G` / `Q` | Throw grenade |
| `1` `2` `3` | Primary / pistol / machete |
| Mouse wheel | Cycle weapons |
| `Tab` (hold) | Scoreboard |
| `Esc` | Pause / release mouse |

Click the game once to lock the mouse. If the pointer lock is lost, the match pauses for you and shows **Click to resume**.

### Mobile / touch
A phone or tablet is detected automatically (or force it with `?touch=1`): on-screen virtual stick to move, drag on the
right side to look, and buttons for fire, ADS, jump, reload, grenade, sprint and weapon switching.

## Features

- **Server-authoritative simulation** at 30 Hz with 20 Hz snapshots: movement, hitscan, projectiles, grenades,
  explosions, respawns, scoring and match end are all computed on the server. Clients send input only and interpolate
  other players; the local player is predicted for responsive movement.
- **Hitscan + rocket projectiles + bouncing grenades** with headshot multipliers, range falloff and splash falloff.
- **Bots** with BFS navigation on the map grid, line-of-sight detection, target leading, strafing, objective seeking,
  reload and grenade usage, plus loadout variety. Bots take over disconnected players and fill empty slots.
- **FX:** muzzle flashes, tracers, bullet impacts + decals, hit markers, explosions with expanding fireball,
  shockwave ring, smoke, debris sparks, screen shake, damage vignette, kill feed, respawn overlay and animated end screen.
- **Audio:** recorded weapon shots (rifle/shotgun/pistol), explosions, footsteps, reloads, hit markers, UI stings and
  three music tracks (title / battle / action) cross-faded between menu, combat and last-30-seconds tension.
- **Private rooms** with shareable URLs, host controls, team balancing and late-join handling.
- **Responsive UI:** desktop and landscape-phone HUDs, loadout cards, lobby with live team list, scoreboard, credits.

## Project layout

```
server/index.js          HTTP static server + WebSocket rooms + lobby/countdown logic
server/game/match.js     Authoritative match simulation (30 Hz)
server/game/bot.js       Bot brains (navigation, aiming, combat decisions)
shared/config.js         Shared constants: weapons, teams, player physics, match settings
shared/maps.js           MapGrid: collision, floors, line of sight, BFS pathfinding
shared/move.js           Shared movement/collision code + ray/AABB math
shared/mapdata.json      Generated collision/nav/spawn grids for the three maps
public/index.html        Single-page client markup (menu, lobby, HUD, end screen)
public/css/style.css     All UI styling (desktop + touch)
public/js/main.js        Network client, input, prediction, HUD, lobby, audio triggers
public/js/render3d.js    Three.js scene: map, characters, viewmodels, FX, particles
public/js/audio.js       Web Audio manager for SFX + music
public/models/           Optimized GLB assets: guns/, chars/, maps/
public/audio/            MP3 sound effects and music
public/vendor/           three.js r188 + GLTFLoader, SkeletonUtils, BufferGeometryUtils (MIT)
tests/sim.mjs            Headless full-match simulation tests (all maps)
tests/ws-test.mjs        End-to-end WebSocket test: quick match, real clients, bots, custom room flow
tools/                   Asset pipeline scripts used to build the maps/models/audio (dev only)
CREDITS.md               Third-party asset attribution and licenses (also served at /CREDITS.txt)
```

## Configuration (server environment variables)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8090` | HTTP + WebSocket port. |
| `QUICK_MAP` | random | Pin the Quick Match map to `snow_fort`, `old_town` or `desert_arena`. |
| `DEFAULT_MAP` | random | Pin the default map of newly created custom rooms. |

## Tests

```bash
npm test            # node tests/sim.mjs      — bot-vs-bot full matches on every map, asserts modes/weapons/FX events
npm run test:ws     # node tests/ws-test.mjs  — spawns the real server on port 3199 and plays over WebSockets
```

`tests/ws-test.mjs` verifies static assets, the quick-match countdown, two human clients on opposite teams, 5v5 team
composition with bots, spawn assignment, snapshots, movement, firing and hits on bots, bot takeover after a disconnect,
and the full custom-room flow (code, host-only start/map, primary selection, map choice).

## Performance notes

- Snapshot rate is 20 Hz and simulation 30 Hz; payloads are compact arrays, not JSON objects per entity.
- Maps are merged, textures are WebP, characters are ~1–2 MB GLBs with a single animation clip retargeted in code
  by bone names. Pixel ratio is capped on mobile and particle pools are preallocated.
- Tested on desktop Chromium and in mobile emulation (844 × 390 landscape) via Playwright.

## Credits & license

Game code is original. 3D models are from Sketchfab under **CC Attribution 4.0**; audio is from the **Unity FPS Sample**
(CC-BY); rendering uses **three.js** (MIT). Full attribution with author names and source links is in
[`CREDITS.md`](CREDITS.md) and in the in-game **Credits** screen (`/CREDITS.txt`).
