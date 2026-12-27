# Credits & Licenses — Arena Strike

Arena Strike's game code (server, client, shared simulation, tools) is original work written for this project.
The 3D models and audio below are third-party Creative Commons Attribution (CC BY) assets; they were downloaded,
re-encoded / simplified for the web (textures → WebP, meshes merged, scaled) and are redistributed here under the
same license with attribution.

## 3D models — Sketchfab (CC Attribution 4.0)

| Used as | Model | Author | Source |
|---|---|---|---|
| M16 assault rifle (primary) | M16 Assault Rifle | SpatialNeglect (jeandiz) | https://sketchfab.com/3d-models/none-339d0f7b21024387853dd926a5d51b50 |
| Remington 870 (primary) | Remington 870 Shotgun | Andrei Milin (milinam2002) | https://sketchfab.com/3d-models/none-6db0ad4764d14eee8f063eea3600071b |
| AWM sniper (primary) | Sniper Rifle | Hiago Tadeu (HiagoTadeu) | https://sketchfab.com/3d-models/sniper-rifle-53c25fd058e6468693f9227c6cae8686 |
| RPG-7 (primary) | RPG Rocket Launcher | iedalton | https://sketchfab.com/3d-models/rpg-rocket-launcher-bea0e85038e14d4599f11a3e062e40bd |
| 9mm pistol (sidearm) | 9mm Pistol | TORI106 | https://sketchfab.com/3d-models/9mm-pistol-43bc09f5aace4346a8a2b6e1580fc03f |
| Machete (melee) | Halo UNSC Machete | Aegis_Wolf | https://sketchfab.com/3d-models/none-c4e4bdd872774604980e6269c5f56667 |
| Frag grenade (throwable) | M69 Frag Grenade | Riley Lewand (rileylewandowski) | https://sketchfab.com/3d-models/none-e94d90f68bdb4fd68d7a0aac6d9c5dd0 |
| Costume: Field Soldier ("Alpha") | soldier | rsgamershah88 | https://sketchfab.com/3d-models/soldier-99c66e1ff37a4c1b889665acf6803caa |
| Costume: KSK Operator ("Bravo") | German KSK operator - rigged | 42manako | https://sketchfab.com/3d-models/german-ksk-operator-rigged-110daf3d1884412989e41dc95866c579 |
| Costume: SWAT Trooper | SWAT_ANIMATED | inssa24 | https://sketchfab.com/3d-models/swat-animated-3df6d65da9c44755b8ed10587dfd1e01 |
| Costume: Strong Knight | Strong Knight | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/strong-knight-9d912e0fedb44b619fbd2a083bbf174f |
| Costume: Black Knight (tinted Strong Knight) | Strong Knight | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/strong-knight-9d912e0fedb44b619fbd2a083bbf174f |
| Costume: Light Infantry | Low Poly Soldier -Free | manoeldarochadeoliveira | https://sketchfab.com/3d-models/low-poly-soldier-free-739772a9b0f14feeb4a4f1b45dadf4e3 |
| Costume: Orbital Pilot | Low-poly Sci-fi Pilot (Animated) | Jungle Jim | https://sketchfab.com/3d-models/low-poly-sci-fi-pilot-animated-09f2ef270158451f9f3427c54df84d5c |
| Costume: Patrol Droid | Robot Police Unit (animated) | Jungle Jim | https://sketchfab.com/3d-models/robot-police-unit-animated-36bc284bf5b84a6597db8f6db053c095 |
| Map: Snow Fort (snow_fort) | Snow Arena TDM Shooting Map | 00amza | https://sketchfab.com/3d-models/snow-arena-tdm-shooting-map-f97cf4d37f594e8880a7ec0d44d8ba9c |
| Map: Old Town (old_town) | Town Arena TDM Shooting Map | 00amza | https://sketchfab.com/3d-models/town-arena-tdm-shooting-map-0bff6d8e0c244642bd254ba967ccbe2d |
| Map: Desert Duel (desert_arena) | Desert Arena Environment - Low Poly Game Asset | PolyNeast | https://sketchfab.com/3d-models/desert-arena-environment-low-poly-game-asset-0a1aa381820e4e3e978a969c3110cefa |

Each model above is published on Sketchfab under **CC Attribution 4.0** (https://creativecommons.org/licenses/by/4.0/).
Changes made for Arena Strike: textures re-encoded to WebP, meshes merged/simplified where needed, characters
rescaled to ~1.82 m, gun coordinate frames normalised in code, the knight model tinted for the Black Knight variant.

## Procedural maps (original work)

The seven arenas **Dockyard, Steelworks, Neon Grid, Citadel, Pine Outpost, Orbital Decay and Grand Bazaar** are
original, code-generated low-poly geometry (vertex-coloured boxes built by `tools/extra_maps.py` together with their
collision/navigation grids). They do not use any third-party model or texture and are covered by the project's own code.

## Audio — Unity FPS Sample (CC-BY)

Sound effects and music were taken from the public **Unity FPS Sample** project
(https://github.com/Unity-Technologies/FPSSample, audio under `Assets/Audio`) and converted from WAV to MP3.
Included cues: M16 / shotgun / SMG weapon shots, explosions, grenades, impacts, footsteps, reloads, hit markers,
UI stings and the three music tracks (`music_title`, `music_battle`, `music_action`).

## Engine & libraries

- **three.js** r188 — MIT License — https://threejs.org (vendored in `public/vendor/`)
- **ws** (Node.js WebSocket server) — MIT License — https://github.com/websockets/ws
- Asset pipeline tools used during development (not required at runtime): Blender, glTF-Transform, FFmpeg, Python/Pillow/NumPy.

## Note on the original Unity prototype

The earlier single-player Unity WebGL prototype of Arena Strike lives in this repository's git history
(commit `4c028d8` and before). The current online version replaces it.
