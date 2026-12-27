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
(e.g. `http://192.168.1.20:8090`).

### Playing with friends over the internet

The client talks to whatever host and port served the page (it switches to `wss://` automatically on HTTPS), so any
public URL that forwards to the server works — no client configuration is needed.

The easiest way to expose a local server is a free **Cloudflare quick tunnel**:

```bash
npm start                                                   # terminal 1: game server on :8090
cloudflared tunnel --url http://localhost:8090              # terminal 2
# cloudflared prints a public https://<random>.trycloudflare.com URL — share it
```

Friends open the public URL from anywhere on the internet, pick **Quick Match** (or create a room and share its
`?room=CODE` link), and land in the same match. The same works with ngrok, a VPS with a reverse proxy, etc.

### Making a match

| Action | What happens |
|---|---|
| **Quick Match** | Joins the public quick-match room. An 8-second countdown starts (new arrivals extend it by 3 s), then the match launches on the map you picked (or a random one) with everyone who joined plus bots for the remaining slots. If a match is already running you wait in the lobby and are added to the next one automatically. |
| **Create Session** | Creates a private room with a 4-letter code. You are the host: pick the map, start the match, or share the link (`?room=CODE`). |
| **Join Session** | Enter a code to join a friend's private room. |
| **Character** | Pick one of 8 costumes: **Field Soldier** (default), KSK Operator, SWAT Trooper, Light Infantry, Strong Knight, Black Knight, Orbital Pilot, Patrol Droid. |
| **Headgear** | Pick **Combat Helmet** (default), **M40 Gas Mask** (immune to tear gas) or **TI Thermal Optics** (sees straight through smoke and gas). |
| **Map** | Pick any of the **10 arenas** — the menu lists maps, not weapons: every operative carries the full arsenal into the match. |
| **AIM: ON / OFF** | Toggles the optional aim-assist (also on `V` in-game, or the AIM button). |

In custom rooms **every human is spread across the two teams** (balanced), and bots fill all remaining slots to 5v5.
Players can change costume and headgear, and the host can switch the map, while in the lobby. Leaving mid-match hands
your character to a bot; if everyone leaves, the match is cleaned up.

## Rules

- **Mode:** Team Deathmatch, 5v5. **First team to 50 kills wins**, or the team ahead when the **7-minute** timer runs out.
- **Teams:** Shadow Ops (blue) vs Ghost Squad (red).
- **Respawn:** 3 seconds after death. Kills, deaths, headshots, best streak and score are tracked per player.
- **Friendly fire** is off.

## Arsenal

Every player spawns with **all six weapons** and can swap between them at any time with `1`–`6`, the mouse wheel or
the on-screen buttons. Only the starting weapon (currently the M16) decides what is in your hands at spawn.

| Slot | Weapon | Behaviour |
|---|---|---|
| 1 | **M16 Assault Rifle** | Fully automatic, 30-round mag, 720 RPM, strong headshot multiplier. |
| 2 | **Remington 870 Shotgun** | 8-pellet spread, devastating up close, shell-by-shell reload. |
| 3 | **AWM Sniper** | Bolt-action, 92 body damage, lethal headshots, true scope overlay with ADS zoom. |
| 4 | **RPG-7** | Rocket launcher with splash damage, reloads rocket-by-rocket. |
| 5 | **9mm Pistol** | Infinite reserve, quickly drawn when a primary runs dry. |
| 6 | **Machete** | Fast melee kill in front of you. |
| `G` / `Q` | **M69 Frag** (×2 per life) | Bounces, 2.6 s fuse, radial damage. |
| `H` | **Tear Gas** (×2 per life) | 1.35 s fuse, then bursts into a 6 m cloud for 14 s; blocks bots' line of sight and hides players inside it. A gas mask protects you from the gas itself, thermal optics let you see straight through the cloud. |

All weapons are real 3D models with first-person viewmodels and **animated reloads** — the magazine drops out, a fresh
one is inserted and the charging handle / slide / pump / rocket is worked, matching the server-side reload timer.
Other players visibly carry the weapon they are currently using in third person, for every costume (including the
knights, who carry the same rifles, launchers and blades).

## Costumes & headgear

- **Soldiers:** Field Soldier (default), KSK Operator, SWAT Trooper, Light Infantry.
- **Knights:** Strong Knight, Black Knight (tinted variant).
- **Specialists:** Orbital Pilot, Patrol Droid.

Headgear changes how you interact with tear gas:

| Headgear | Effect |
|---|---|
| Combat Helmet (default) | Tear gas tints and blurs your view; smoke blocks your sight. |
| M40 Gas Mask | Immune to the tear-gas overlay, but you still cannot see through the cloud. |
| TI Thermal Optics | Sees straight through smoke and tear gas — the cloud is hidden for you and never blocks your aim assist. |

## Aim assist (optional)

`AIM: ON` is the default. While it is on, the camera is gently pulled toward the nearest visible opponent inside a
narrow cone around your crosshair (never a snap or lock, capped at a small angle per second; it does not apply to the
machete or through smoke unless you wear thermal optics). Toggle it from the menu, the in-game **AIM** button, or `V`.

## Maps

Ten selectable arenas, each with baked floor collision, cover and a nav grid:

| Map | Id | Style |
|---|---|---|
| **Snow Fort** | `snow_fort` | Snowbound fort with a walled courtyard and four brick strongholds. |
| **Old Town** | `old_town` | Dusty Middle-Eastern town with rooftops, stalls and long sightlines. |
| **Desert Duel** | `desert_arena` | Compact desert arena with a raised cross-shaped platform. |
| **Dockyard** | `dockyard` | Shipping containers and loading lanes on a foggy harbour quay. |
| **Steelworks** | `steelworks` | Foundry floor packed with vats, furnaces and catwalks. |
| **Neon Grid** | `neon_grid` | Dark data plaza lit by glowing pillars and light-lanes. |
| **Citadel** | `citadel` | Sandy fortress courtyard wrapped around a central keep. |
| **Pine Outpost** | `pine_outpost` | Woodland outpost with log bunkers, rock cover and watchtowers. |
| **Orbital Deck** | `orbital` | White composite station deck with cargo pods and a central hub. |
| **Grand Bazaar** | `bazaar` | Colourful awnings over narrow market alleys and a fountain. |

The first three use large optimized Sketchfab GLBs (CC-BY); the other seven are original, code-generated low-poly
vertex-coloured GLBs produced by `tools/extra_maps.py` together with their grids.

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
| `R` | Reload (animated) |
| `1` – `6` / mouse wheel | Rifle / shotgun / sniper / RPG / pistol / machete |
| `G` or `Q` | Throw frag grenade |
| `H` | Throw tear gas |
| `V` | Toggle aim assist (`AIM: ON/OFF`) |
| `Tab` (hold) | Scoreboard |
| `Esc` | Pause / release mouse (top-right **MENU** button does the same) |
| `M` | Mute |

Click the game once to lock the mouse. If the pointer lock is lost, the match pauses for you and shows **Click to resume**.

### Mobile / touch
A phone or tablet is detected automatically (or force it with `?touch=1`): on-screen virtual stick to move, drag on the
right side to look, and buttons for FIRE, AIM (ADS), JUMP, RELOAD, FRAG, GAS, KNIFE and SWAP, plus the top-right
`AIM: ON` and `MENU` buttons.

## Features

- **Server-authoritative simulation** at 30 Hz with 20 Hz snapshots: movement, hitscan, projectiles, grenades,
  explosions, tear-gas clouds, respawns, scoring and match end are all computed on the server. Clients send input only
  and interpolate other players; the local player is predicted for responsive movement.
- **Hitscan + rocket projectiles + bouncing grenades + tear-gas canisters** with headshot multipliers, range falloff,
  splash falloff and smoke clouds that block line of sight (bots respect them; thermal optics see through).
- **Bots** with BFS navigation on the map grid, line-of-sight detection, target leading, strafing, objective seeking,
  reload and grenade usage, varied costumes/headgear. Bots take over disconnected players and fill empty slots.
- **First-person viewmodels** with visible magazines/rounds/slides/pumps animated during reload and weapon swaps;
  third-person characters carry the weapon they are actually using.
- **FX:** muzzle flashes, tracers, bullet impacts + decals, hit markers, explosions with expanding fireball,
  shockwave ring, smoke puffs, debris sparks, screen shake, damage vignette, tear-gas overlay, kill feed, respawn
  overlay and animated end screen.
- **Audio:** recorded weapon shots (rifle/shotgun/pistol), explosions, footsteps, reloads, hit markers, UI stings and
  three music tracks (title / battle / action) cross-faded between menu, combat and last-30-seconds tension.
- **Private rooms** with shareable URLs, host controls, team balancing and late-join handling.
- **Responsive UI:** desktop three-column menu (roster, pickers, controls), landscape-phone layout, lobby with live
  team list and costume/headgear/map pickers, scoreboard, credits, pause menu with leave option.

## Project layout

```
server/index.js          HTTP static server + WebSocket rooms + lobby/countdown logic
server/game/match.js     Authoritative match simulation (30 Hz), smoke clouds, projectiles
server/game/bot.js       Bot brains (navigation, aiming, combat decisions)
shared/config.js         Shared constants: weapons, costumes, headgear, maps, physics, match settings
shared/maps.js           MapGrid: collision, floors, line of sight, BFS pathfinding
shared/move.js           Shared movement/collision code + ray/AABB math
shared/mapdata.json      Generated collision/nav/spawn grids for all ten maps
public/index.html        Single-page client markup (menu, lobby, HUD, end screen)
public/css/style.css     All UI styling (desktop + touch)
public/js/main.js        Network client, input, aim assist, HUD, lobby, pickers, audio triggers
public/js/render3d.js    Three.js scene: map, characters, held weapons, viewmodels + reload rigs, smoke, FX
public/js/audio.js       Web Audio manager for SFX + music
public/models/           Optimized GLB assets: guns/, chars/, maps/
public/audio/            MP3 sound effects and music
public/vendor/           three.js r188 + GLTFLoader, SkeletonUtils, BufferGeometryUtils (MIT)
tests/sim.mjs            Headless full-match simulation tests (all maps)
tests/ws-test.mjs        End-to-end WebSocket test: quick match, real clients, bots, custom room, smoke, looks
tools/                   Asset pipeline scripts (extra_maps.py, scale_chars2.py, ...) — dev only
CREDITS.md               Third-party asset attribution and licenses (also served at /CREDITS.txt)
```

## Configuration (server environment variables)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8090` | HTTP + WebSocket port. |
| `QUICK_MAP` | random | Pin the Quick Match map to any of the ten map ids above. |
| `DEFAULT_MAP` | random | Pin the default map of newly created custom rooms. |

## Tests

```bash
npm test            # node tests/sim.mjs      — bot-vs-bot full matches on every map, asserts modes/weapons/FX events
npm run test:ws     # node tests/ws-test.mjs  — spawns the real server on port 3199 and plays over WebSockets
```

`tests/ws-test.mjs` verifies static assets (including the new character and map models), the welcome payload (10 maps,
costumes, headgear), the quick-match countdown with the menu map choice, two human clients on opposite teams, 5v5 team
composition with bots, full six-slot inventories, costume/headgear reaching `matchStart`, spawning, snapshots,
movement, firing and hits on bots, bot takeover after a disconnect, and the full custom-room flow (code, host-only
start/map, lobby costume/headgear change, chosen map at creation, tear-gas throw over the wire producing a smoke cloud
in every client's snapshot).

## Performance notes

- Snapshot rate is 20 Hz and simulation 30 Hz; payloads are compact arrays, not JSON objects per entity.
- Maps are merged, textures are WebP, characters are ~1–11 MB GLBs with animation clips retargeted in code by bone
  names (the seven procedural maps are only ~26–56 KB each). Pixel ratio is capped on mobile and particle pools are
  preallocated (including the 200-sprite smoke pool).
- Code, HTML, CSS and shared data are served with `Cache-Control: no-cache` so a redeploy is picked up immediately;
  big models/audio/vendor files are cached for an hour.

## Credits & license

Game code (and the seven procedural arenas) is original. 3D character, weapon and three map models are from Sketchfab
under **CC Attribution 4.0**; audio is from the **Unity FPS Sample** (CC-BY); rendering uses **three.js** (MIT).
Full attribution with author names and source links is in [`CREDITS.md`](CREDITS.md) and in the in-game **Credits**
screen (`/CREDITS.txt`).
