// Shared game configuration — used by both the Node server and the browser client.

export const TEAM_SIZE = 5;
export const KILL_TARGET = 50;
export const MATCH_DURATION = 420;        // seconds
export const RESPAWN_TIME = 3.0;
export const QUICK_COUNTDOWN = 8;         // seconds before a quick match starts
export const TICK_RATE = 30;
export const SNAP_RATE = 20;

export const PLAYER = {
  radius: 0.32,
  height: 1.8,
  eye: 1.62,
  step: 0.45,
  speed: 5.3,
  sprint: 6.7,
  adsSpeed: 3.1,
  jumpVel: 6.6,
  gravity: 20,
  maxHp: 100,
};

export const TEAMS = [
  { id: 0, key: 'a', name: 'Shadow Ops', color: '#3fa9ff', glow: '#2f8cff', model: 'alpha' },
  { id: 1, key: 'b', name: 'Ghost Squad', color: '#ff6a4d', glow: '#ff4b2e', model: 'bravo' },
];

// ---------------------------------------------------------------- costumes (choose in the menu)
// group = tab in the character picker. model = GLB in public/models/chars (without .glb).
export const COSTUME_GROUPS = ['Soldiers', 'Knights', 'Specialists'];
export const COSTUMES = [
  { id: 'soldier',   name: 'Field Soldier',  group: 'Soldiers',    model: 'alpha',   desc: 'Light infantry kit with a full-face tactical helmet.' },
  { id: 'ksk',       name: 'KSK Operator',   group: 'Soldiers',    model: 'bravo',   desc: 'German special forces operator in desert camo.' },
  { id: 'swat',      name: 'SWAT Trooper',   group: 'Soldiers',    model: 'swat',    desc: 'Urban assault gear with heavy body armour.' },
  { id: 'light',     name: 'Light Infantry', group: 'Soldiers',    model: 'lowpoly', desc: 'Low-poly rifleman — fast, clean silhouette.' },
  { id: 'knight',    name: 'Strong Knight',  group: 'Knights',     model: 'knight',  desc: 'Plate-armoured medieval knight. Optional costume.' },
  { id: 'dknight',   name: 'Black Knight',   group: 'Knights',     model: 'knight',  tint: '#4a4e5c', desc: 'Darkened plate armour for night raids.' },
  { id: 'pilot',     name: 'Orbital Pilot',  group: 'Specialists', model: 'pilot',   desc: 'Lightweight sci-fi flight suit.' },
  { id: 'robot',     name: 'Patrol Droid',   group: 'Specialists', model: 'robot',   desc: 'Automated urban enforcement unit.' },
];
export const DEFAULT_COSTUME = 'soldier';

// ---------------------------------------------------------------- headgear (swappable, smoke interaction)
export const HEADGEAR = [
  { id: 'none',    name: 'Combat Helmet',     short: 'Helmet',   desc: 'Standard helmet. Tear gas blurs your screen and smoke blocks your view.', gasImmune: false, seesSmoke: false },
  { id: 'gas',     name: 'M40 Gas Mask',      short: 'Gas Mask', desc: 'Sealed respirator — immune to tear gas, but you still cannot see through smoke.', gasImmune: true, seesSmoke: false },
  { id: 'thermal', name: 'TI Thermal Optics', short: 'Thermal',  desc: 'Thermal imaging visor — sees straight through smoke and tear gas.', gasImmune: true, seesSmoke: true },
];
export const DEFAULT_HEADGEAR = 'none';

// Weapon balance. Angles in radians, times in seconds.
export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'M16 Assault Rifle', slot: 'primary', model: 'rifle', sound: 'rifle',
    desc: 'Automatic, accurate, 30-round magazine. The all-rounder.',
    dmg: 25, headMult: 1.9, rpm: 720, auto: true, mag: 30, reserve: 150, reload: 2.1,
    spread: 0.011, adsSpread: 0.0035, moveSpread: 0.022, pellets: 1, range: 140,
    recoil: 0.0085, recoilYaw: 0.004, zoom: 1.45, kick: 0.045,
  },
  shotgun: {
    id: 'shotgun', name: 'Remington 870', slot: 'primary', model: 'shotgun', sound: 'shotgun',
    desc: 'Pump-action 12-gauge. Eight pellets, devastating at point-blank.',
    dmg: 14, headMult: 1.25, rpm: 72, auto: false, mag: 6, reserve: 36, reload: 2.5,
    spread: 0.055, adsSpread: 0.042, moveSpread: 0.0, pellets: 8, range: 32, falloff: true,
    recoil: 0.035, recoilYaw: 0.012, zoom: 1.15, kick: 0.13,
  },
  sniper: {
    id: 'sniper', name: 'AWM Sniper', slot: 'primary', model: 'sniper', sound: 'sniper',
    desc: 'Bolt-action. One shot to the head, huge zoom.',
    dmg: 92, headMult: 2.2, rpm: 44, auto: false, mag: 5, reserve: 25, reload: 2.8,
    spread: 0.035, adsSpread: 0.0006, moveSpread: 0.03, pellets: 1, range: 260,
    recoil: 0.045, recoilYaw: 0.01, zoom: 4.2, kick: 0.16,
  },
  rpg: {
    id: 'rpg', name: 'RPG-7', slot: 'primary', model: 'rpg', sound: 'rpg',
    desc: 'Rocket launcher. One rocket per life, huge splash damage.',
    dmg: 0, headMult: 1, rpm: 30, auto: false, mag: 1, reserve: 0, reload: 3.2,
    spread: 0.004, adsSpread: 0.001, moveSpread: 0.01, pellets: 0, range: 200,
    recoil: 0.06, recoilYaw: 0.01, zoom: 1.6, kick: 0.2,
    projectile: 'rocket', aoe: { dmg: 115, radius: 6.0 },
  },
  pistol: {
    id: 'pistol', name: '9mm Pistol', slot: 'secondary', model: 'pistol', sound: 'pistol',
    desc: 'Sidearm with infinite reserve ammo.',
    dmg: 24, headMult: 2.0, rpm: 420, auto: false, mag: 12, reserve: Infinity, reload: 1.35,
    spread: 0.012, adsSpread: 0.004, moveSpread: 0.012, pellets: 1, range: 80,
    recoil: 0.014, recoilYaw: 0.005, zoom: 1.2, kick: 0.07,
  },
  knife: {
    id: 'knife', name: 'Combat Machete', slot: 'melee', model: 'knife', sound: 'knife',
    desc: 'Melee. Silent, lethal at close range.',
    dmg: 60, headMult: 1, rpm: 100, auto: false, mag: 1, reserve: 1, reload: 0,
    spread: 0, adsSpread: 0, moveSpread: 0, pellets: 0, range: 2.5, melee: true,
    recoil: 0, recoilYaw: 0, zoom: 1, kick: 0, arc: 0.95, swing: 0.5,
  },
  grenade: {
    id: 'grenade', name: 'M69 Frag', slot: 'throw', model: 'grenade', sound: 'explode',
    desc: 'Lobbed fragmentation grenade. Fuse 2.6 s.',
    dmg: 0, headMult: 1, rpm: 60, auto: false, mag: 1, reserve: 1, reload: 0,
    spread: 0, adsSpread: 0, moveSpread: 0, pellets: 0, range: 0,
    recoil: 0, recoilYaw: 0, zoom: 1, kick: 0.05,
    aoe: { dmg: 115, radius: 7.0 }, fuse: 2.6, throwSpeed: 15.5, nades: 2,
  },
  smoke: {
    id: 'smoke', name: 'Tear Gas', slot: 'throw', model: 'grenade', sound: 'smoke',
    desc: 'Tear-gas canister. Bursts into a thick cloud that hides you and blinds bots.',
    dmg: 0, headMult: 1, rpm: 60, auto: false, mag: 1, reserve: 1, reload: 0,
    spread: 0, adsSpread: 0, moveSpread: 0, pellets: 0, range: 0,
    recoil: 0, recoilYaw: 0, zoom: 1, kick: 0.05,
    fuse: 1.35, throwSpeed: 15.2, radius: 6.0, duration: 14.0,
  },
};

// Every operative carries the whole arsenal; 1-6 (or wheel / SWAP) switches at will.
export const SLOT_IDS = ['rifle', 'shotgun', 'sniper', 'rpg', 'pistol', 'knife'];
export const PISTOL_SLOT = 4;
export const KNIFE_SLOT = 5;
export const DEFAULT_NADES = 2;
export const DEFAULT_SMOKES = 2;
export const PRIMARY_IDS = ['rifle', 'shotgun', 'sniper', 'rpg'];

export function weaponSlots() { return SLOT_IDS.slice(); }
export function magSize(id) { return WEAPONS[id].mag; }

// Maps the player can pick in the menu.
export const MAP_ORDER = [
  'snow_fort', 'old_town', 'desert_arena', 'dockyard', 'steelworks',
  'neon_grid', 'citadel', 'pine_outpost', 'orbital', 'bazaar',
];
export const MAPS = {
  snow_fort:    { name: 'Snow Fort',    tag: 'WINTER · FORT',     tone: ['#7fa6d6', '#d8e6f5'], desc: 'Snowbound fort with a walled courtyard and four brick strongholds.' },
  old_town:     { name: 'Old Town',     tag: 'URBAN · MARKET',    tone: ['#c8a26a', '#7a5a3a'], desc: 'A dusty Middle-Eastern town arena with rooftops, stalls and long sightlines.' },
  desert_arena: { name: 'Desert Duel',  tag: 'DESERT · SYMMETRY', tone: ['#e0b47a', '#b5763a'], desc: 'A compact desert arena with a raised cross-shaped platform.' },
  dockyard:     { name: 'Dockyard',     tag: 'HARBOUR · CRATES',  tone: ['#2c7f86', '#b5442f'], desc: 'Shipping containers and loading lanes on a foggy harbour quay.' },
  steelworks:   { name: 'Steelworks',   tag: 'INDUSTRIAL · FOUNDRY', tone: ['#8a4b2a', '#3f6d8f'], desc: 'Foundry floor packed with vats, furnaces and rusted catwalks.' },
  neon_grid:    { name: 'Neon Grid',    tag: 'NIGHT · CYBER',     tone: ['#1fe3ff', '#ff2bd6'], desc: 'Dark data plaza lit by glowing pillars and crossing light-lanes.' },
  citadel:      { name: 'Citadel',      tag: 'MEDIEVAL · KEEP',   tone: ['#d9a441', '#9c9284'], desc: 'A sandy fortress courtyard wrapped around a central keep.' },
  pine_outpost: { name: 'Pine Outpost', tag: 'FOREST · BUNKERS',  tone: ['#4e7a45', '#7a5a3a'], desc: 'Woodland outpost with log bunkers, rock cover and watchtowers.' },
  orbital:      { name: 'Orbital Deck', tag: 'SPACE · STATION',   tone: ['#aeb9cb', '#2a3142'], desc: 'White composite station deck with cargo pods and a bright central hub.' },
  bazaar:       { name: 'Grand Bazaar', tag: 'ADOBE · STALLS',    tone: ['#d3a26e', '#c0392b'], desc: 'Colourful awnings over narrow market alleys and a central fountain.' },
};
