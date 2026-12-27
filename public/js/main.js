// Arena Strike — browser client: networking, input, prediction, HUD, UI.
import {
  WEAPONS, PLAYER, TEAMS, MAPS, MAP_ORDER, MATCH_DURATION, RESPAWN_TIME, DEFAULT_NADES, DEFAULT_SMOKES,
  SLOT_IDS, PISTOL_SLOT, KNIFE_SLOT, KILL_TARGET, COSTUMES, COSTUME_GROUPS, DEFAULT_COSTUME,
  HEADGEAR, DEFAULT_HEADGEAR,
} from '/shared/config.js';
import { MapGrid } from '/shared/maps.js';
import { movePlayer } from '/shared/move.js';
import { Renderer3D } from './render3d.js';
import { AudioMan } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (sec) => { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };

const qs = new URLSearchParams(location.search);
const isTouch = qs.get('touch') === '1' || (matchMedia('(pointer: coarse)').matches && matchMedia('(hover: none)').matches);
if (isTouch) document.body.classList.add('touch');

const WTAG = { rifle: 'AUTO · 30 RDS', shotgun: 'PUMP · 8 PELLETS', sniper: 'BOLT · 5 RDS', rpg: 'ROCKET · 1', pistol: 'SEMI · 12 RDS', knife: 'MELEE', grenade: 'FRAG', smoke: 'TEAR GAS' };
const WSHORT = { rifle: 'M16', shotgun: '870', sniper: 'AWM', rpg: 'RPG', pistol: '9MM', knife: 'MACHETE', grenade: 'FRAG', smoke: 'TEAR GAS' };
const WKILL = { rifle: 'M16', shotgun: 'REMINGTON 870', sniper: 'AWM', rpg: 'RPG-7', pistol: '9MM', knife: 'MACHETE', grenade: 'FRAG GRENADE', smoke: 'TEAR GAS' };
const NADE_MAX = DEFAULT_NADES;
const SMOKE_MAX = DEFAULT_SMOKES;
const SLOT_KEYS = ['1', '2', '3', '4', '5', '6'];

// ------------------------------------------------------------------ state
const S = {
  ws: null, connected: false, id: 0, name: '',
  costume: DEFAULT_COSTUME, headgear: DEFAULT_HEADGEAR, mapChoice: MAP_ORDER[0], aimAssist: true,
  screen: 'menu', room: null, roomCode: '', pendingRoomJoin: qs.get('room') ? qs.get('room').toUpperCase() : null,
  inMatch: false, matchReady: false, matchSeq: 0, endShown: false, endData: null, nextMatchAt: 0,
  mapId: '', grid: null, mapData: null, grids: null,
  roster: new Map(), myMeta: null, myTeam: 0, you: null,
  scores: [0, 0], rem: MATCH_DURATION, countdown: 3, matchStartAt: 0, unlocked: false, unlockedAt: 0, elapsed: 0,
  slots: SLOT_IDS.slice(), wantSlot: 0, curSlot: 0, ammo: 0, hp: 100, nades: NADE_MAX, smokes: SMOKE_MAX, alive: true, flags: 0,
  reloadEnd: 0, reloadDur: 1, deathAt: 0, deathInfo: null,
  ping: 0, lastPingSent: 0, lastSnapAt: 0, localFireAt: 0,
  paused: false, sbOpen: false, sbBuiltAt: 0, everLocked: false,
  bobT: 0, footAcc: 0, inpAcc: 0.02, localMoving: 0,
  smokeList: [], gas: 0, gasImmune: false, seesSmoke: false, aimTargetId: 0,
};
const local = { x: 0, y: 0, z: 0, vy: 0, grounded: true, yaw: 0, pitch: 0 };

// ------------------------------------------------------------------ input state
const keys = new Set();
const input = { firing: false, ads: false, touchAds: false, fireEdge: false, jump: false, reload: false, nade: false, smoke: false };
const stick = { id: null, x: 0, y: 0 };
let lookPointer = null, lookLX = 0, lookLY = 0;

// ------------------------------------------------------------------ audio + renderer
const audio = new AudioMan();
const r3d = new Renderer3D($('gl'));
const canvas = $('gl');

function resize() { r3d.setSize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', resize); resize();

let musicWanted = 'title';
function setMusic(kind) {
  musicWanted = kind;
  if (kind === 'battle') audio.playMusic(S.rem <= 60 ? 'music_action' : 'music_battle');
  else audio.playMusic('music_title');
}
function initAudioOnce() {
  audio.init();
  // init() sets ctx then loads; playMusic handles buffers that are still loading
  setTimeout(() => { if (audio.ctx) { musicWanted = null; setMusic(S.screen === 'game' ? 'battle' : 'menu'); } }, 30);
  window.removeEventListener('pointerdown', initAudioOnce);
  window.removeEventListener('keydown', initAudioOnce);
}
window.addEventListener('pointerdown', initAudioOnce);
window.addEventListener('keydown', initAudioOnce);

// ------------------------------------------------------------------ helpers
function send(obj) { if (S.ws && S.ws.readyState === 1) { try { S.ws.send(JSON.stringify(obj)); } catch { /* ignore */ } } }
function nameOf(id) { const p = S.roster.get(id); return p ? p.name : (id ? 'Player' : 'World'); }
function metaOf(id) { return S.roster.get(id); }
function restartAnim(el, cls) { el.className = ''; void el.offsetWidth; el.className = cls; }
function banner(text) { const b = $('banner'); b.textContent = text; restartAnim(b, 'show'); }
function toast(text, ms = 2600) {
  const t = $('toast'); t.textContent = text; restartAnim(t, 'show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

// ------------------------------------------------------------------ map / character / headgear pickers
function costumeById(id) { return COSTUMES.find(c => c.id === id) || COSTUMES[0]; }
function headgearById(id) { return HEADGEAR.find(h => h.id === id) || HEADGEAR[0]; }
function mapMeta(id) { return MAPS[id] || { name: id, tag: '', tone: ['#2c3542', '#141a22'], desc: '' }; }
function persistLook() {
  try {
    localStorage.setItem('as_costume', S.costume);
    localStorage.setItem('as_headgear', S.headgear);
    localStorage.setItem('as_map', S.mapChoice);
    localStorage.setItem('as_aim', S.aimAssist ? '1' : '0');
  } catch { /* ignore */ }
}
function sendLook() { send({ t: 'look', costume: S.costume, headgear: S.headgear }); }

function mapButtonsHTML(current) {
  return MAP_ORDER.map(id => {
    const m = mapMeta(id);
    return `<button class="pick map ${current === id ? 'sel' : ''}" data-map="${id}" style="--c1:${m.tone[0]};--c2:${m.tone[1]}">
      <span class="swatch"></span>
      <span class="pk-txt"><b>${esc(m.name)}</b><i>${esc(m.tag || '')}</i></span>
      <span class="radio"></span></button>`;
  }).join('');
}

function renderMapPickers() {
  for (const [elId, current, mode] of [['menuMaps', S.mapChoice, 'menu'], ['lobbyMaps', S.room ? S.room.map : S.mapChoice, 'lobby']]) {
    const el = $(elId); if (!el) continue;
    el.innerHTML = mapButtonsHTML(current);
    el.querySelectorAll('button[data-map]').forEach(b => b.addEventListener('click', () => {
      if (mode === 'menu') pickMap(b.dataset.map);
      else {
        const r = S.room;
        if (r && r.mode === 'custom' && r.hostId === S.id && r.state !== 'playing') send({ t: 'map', map: b.dataset.map });
      }
    }));
  }
  const md = $('mapDesc');
  if (md) {
    const m = mapMeta(S.mapChoice);
    md.innerHTML = `<b>${esc(m.name)}</b> · ${esc(m.tag || '')}<br><span>${esc(m.desc || '')}</span>`;
  }
}

function renderCostumePickers() {
  const ids = ['menuCostume', 'lobbyCostume'];
  for (const elId of ids) {
    const el = $(elId); if (!el) continue;
    let html = '';
    for (const group of COSTUME_GROUPS) {
      const items = COSTUMES.filter(c => c.group === group);
      if (!items.length) continue;
      html += `<div class="pick-group">${esc(group)}</div><div class="pick-grid">` + items.map(c => {
        const t = c.tint || '#8a94a3';
        return `<button class="pick char ${S.costume === c.id ? 'sel' : ''}" data-costume="${c.id}">
          <span class="swatch" style="--c1:${t};--c2:#1a2029"></span>
          <span class="pk-txt"><b>${esc(c.name)}</b><i>${esc(c.group)}</i></span><span class="radio"></span></button>`;
      }).join('') + '</div>';
    }
    el.innerHTML = html;
    el.querySelectorAll('button[data-costume]').forEach(b => b.addEventListener('click', () => pickCostume(b.dataset.costume)));
  }
  const cd = $('costumeDesc');
  if (cd) { const c = costumeById(S.costume); cd.innerHTML = `<b>${esc(c.name)}</b> — ${esc(c.desc || '')}`; }
}

function renderHeadgearPickers() {
  for (const elId of ['menuHeadgear', 'lobbyHeadgear']) {
    const el = $(elId); if (!el) continue;
    el.innerHTML = HEADGEAR.map(h => `<button class="pick hg ${S.headgear === h.id ? 'sel' : ''}" data-headgear="${h.id}">
      <span class="pk-txt"><b>${esc(h.name)}</b><i>${esc(h.short)}</i></span><span class="radio"></span></button>`).join('');
    el.querySelectorAll('button[data-headgear]').forEach(b => b.addEventListener('click', () => pickHeadgear(b.dataset.headgear)));
  }
  const hd = $('headgearDesc');
  if (hd) { const h = headgearById(S.headgear); hd.innerHTML = `<b>${esc(h.name)}</b> — ${esc(h.desc || '')}`; }
}

function renderAimUI() {
  const label = 'AIM: ' + (S.aimAssist ? 'ON' : 'OFF');
  const mb = $('btnAimMenu'); if (mb) { mb.textContent = label; mb.classList.toggle('on', S.aimAssist); }
  const gb = $('btnAimToggle'); if (gb) { gb.textContent = label; gb.classList.toggle('on', S.aimAssist); }
}

function renderLookPickers() {
  renderMapPickers();
  renderCostumePickers();
  renderHeadgearPickers();
  renderAimUI();
}

function pickCostume(id) {
  if (!COSTUMES.some(c => c.id === id)) return;
  S.costume = id; persistLook(); renderCostumePickers();
  if (S.room && S.room.state !== 'playing' && S.room.state !== 'ended') sendLook();
}
function pickHeadgear(id) {
  if (!HEADGEAR.some(h => h.id === id)) return;
  S.headgear = id; persistLook(); renderHeadgearPickers();
  if (S.room && S.room.state !== 'playing' && S.room.state !== 'ended') sendLook();
}
function pickMap(id, opts = {}) {
  if (!MAPS[id]) return;
  S.mapChoice = id; persistLook();
  if (opts.keepLobby) return;
  renderMapPickers();
  if (S.room && S.room.mode === 'custom' && S.room.hostId === S.id && S.room.state !== 'playing') send({ t: 'map', map: id });
  preloadMap(id);
}
function toggleAimAssist(force) {
  S.aimAssist = typeof force === 'boolean' ? force : !S.aimAssist;
  persistLook(); renderAimUI();
  if (S.screen === 'game') toast('AIM ASSIST · ' + (S.aimAssist ? 'ON' : 'OFF'), 1200);
}

// ------------------------------------------------------------------ screens
function setScreen(name) {
  S.screen = name;
  $('menu').classList.toggle('hidden', name !== 'menu');
  $('lobby').classList.toggle('hidden', name !== 'lobby');
  $('end').classList.toggle('hidden', name !== 'end');
  $('hud').classList.toggle('hidden', name !== 'game');
  $('mobile').classList.toggle('hidden', name !== 'game');
  document.body.classList.toggle('playing', name === 'game');
  if (name !== 'game') {
    $('scoreboard').classList.add('hidden'); S.sbOpen = false;
    setPaused(false, true);
    $('clickToPlay').classList.add('hidden');
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* ignore */ } }
  }
  if (name === 'game') setMusic('battle'); else setMusic('menu');
  if (name !== 'end') S.endShown = false;
}
function setPaused(v, silent) {
  S.paused = v;
  $('pause').classList.toggle('hidden', !v);
  if (v) {
    input.firing = false; input.ads = false; input.touchAds = false; input.fireEdge = false; input.jump = false; input.reload = false; input.nade = false;
    keys.clear(); releaseStick();
  }
  void silent;
}
function showLoading(v, text) {
  $('loading').classList.toggle('hidden', !v);
  if (text) $('loadingText').textContent = text;
}
function setStatus(text, cls) {
  const el = $('netStatus'); el.textContent = text; el.className = 'status' + (cls ? ' ' + cls : '');
}
function setLobbyStatus(text, cls) {
  const el = $('lobbyStatus'); el.textContent = text || ''; el.className = 'status' + (cls ? ' ' + cls : '');
}

// ------------------------------------------------------------------ WebSocket
let reconnectDelay = 600, reconnectTimer = null;
function connect() {
  clearTimeout(reconnectTimer);
  try { S.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host); }
  catch { reconnectTimer = setTimeout(connect, 2000); return; }
  S.ws.onopen = () => {
    reconnectDelay = 600;
    send({ t: 'hello', name: S.name, costume: S.costume, headgear: S.headgear });
    setStatus('Connected. Pick a map, character and session.', 'ok');
  };
  S.ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  S.ws.onclose = () => onDisconnect();
  S.ws.onerror = () => { /* onclose follows */ };
}
function onDisconnect() {
  const wasConnected = S.connected;
  S.connected = false;
  S.inMatch = false; S.matchReady = false; S.endShown = false; S.room = null;
  showLoading(false);
  if (S.screen !== 'menu') setScreen('menu');
  if (wasConnected) setStatus('Connection lost — reconnecting…', 'err');
  reconnectDelay = Math.min(4000, reconnectDelay * 1.6);
  reconnectTimer = setTimeout(connect, reconnectDelay);
}

function onMsg(m) {
  switch (m.t) {
    case 'welcome':
      S.connected = true; S.id = m.id;
      if (S.pendingRoomJoin) { const c = S.pendingRoomJoin; S.pendingRoomJoin = null; send({ t: 'join', code: c, name: S.name, costume: S.costume, headgear: S.headgear }); }
      break;
    case 'helloOk': S.name = m.name; if (m.costume) S.costume = m.costume; if (m.headgear) S.headgear = m.headgear; break;
    case 'room': onRoom(m); break;
    case 'roomCode': S.roomCode = m.code; updateRoomCodeUI(); if (S.room) { S.room.code = m.code; } break;
    case 'matchStart': onMatchStart(m); break;
    case 'you': onYou(m); break;
    case 'snap': onSnap(m); break;
    case 'ev': onEvent(m); break;
    case 'matchEnd': onMatchEnd(m); break;
    case 'pong': S.ping = Math.max(0, Math.round(performance.now() - m.c)); break;
    case 'error': onServerError(m); break;
    default: break;
  }
}
function onServerError(m) {
  if (S.screen === 'lobby') setLobbyStatus(m.msg || 'Error', 'err');
  else { setStatus(m.msg || 'Error', 'err'); if (S.pendingRoomJoin) S.pendingRoomJoin = null; }
}

// ------------------------------------------------------------------ menu actions
function startQuick() {
  if (!S.connected) { setStatus('Not connected yet — try again in a second.', 'err'); return; }
  S.name = cleanName($('nameInput').value); $('nameInput').value = S.name;
  setStatus('Finding a match…');
  send({ t: 'quick', name: S.name, costume: S.costume, headgear: S.headgear, map: S.mapChoice });
}
function createRoom() {
  if (!S.connected) { setStatus('Not connected yet — try again in a second.', 'err'); return; }
  S.name = cleanName($('nameInput').value); $('nameInput').value = S.name;
  send({ t: 'create', name: S.name, costume: S.costume, headgear: S.headgear, map: S.mapChoice });
}
function joinRoom() {
  if (!S.connected) { setStatus('Not connected yet — try again in a second.', 'err'); return; }
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length < 4) { setStatus('Enter the 4-character session code.', 'err'); return; }
  S.name = cleanName($('nameInput').value); $('nameInput').value = S.name;
  setStatus('Joining ' + code + '…');
  send({ t: 'join', code, name: S.name, costume: S.costume, headgear: S.headgear });
}
function cleanName(v) {
  v = String(v || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 14);
  return v || 'Player';
}
function saveName() { try { localStorage.setItem('as_name', S.name); } catch { /* ignore */ } }
function leaveRoom() {
  send({ t: 'leave' });
  S.room = null; S.roomCode = ''; S.inMatch = false; S.matchReady = false;
  r3d.clearPlayers(); r3d.clearProjectiles(); r3d.clearSmokes(); r3d.vroot.visible = false;
  clearRoomFromUrl();
  showLoading(false);
  setScreen('menu');
  setStatus('Ready. Pick a map and character, then deploy.', 'ok');
}
function clearRoomFromUrl() {
  try { if (qs.has('room')) { const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u.pathname + u.search + u.hash); } } catch { /* ignore */ }
}
function setRoomInUrl(code) {
  try { const u = new URL(location.href); u.searchParams.set('room', code); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch { /* ignore */ }
}
function updateRoomCodeUI() {
  const r = S.room;
  if (!r || r.mode !== 'custom' || !r.code) {
    $('roomCodeBox').classList.add('hidden');
    return;
  }
  $('roomCodeBox').classList.remove('hidden');
  $('roomCode').textContent = r.code;
  $('btnCopy').textContent = 'COPY INVITE LINK';
  setRoomInUrl(r.code);
  const st = $('lobbyStatus');
  if (st && !st.textContent) setLobbyStatus('Share the code or invite link — friends join from the main menu.', '');
}

// ------------------------------------------------------------------ room / lobby
function onRoom(m) {
  S.room = m;
  if (m.mode === 'custom') { S.roomCode = m.code || S.roomCode; setRoomInUrl(S.roomCode); }
  if (m.state === 'lobby' || m.state === 'countdown') {
    if (S.screen === 'game' || S.screen === 'end' || S.screen === 'menu' || S.screen === 'lobby') {
      if (S.inMatch || S.endShown || S.matchReady) endMatchCleanup();
      setScreen('lobby');
      setLobbyStatus('');
      renderLobby();
    }
    preloadMap(m.map);
  } else if (m.state === 'playing') {
    if (S.screen !== 'game') { setScreen('lobby'); renderLobby(); }
  }
}

function teamRow(p, isHost, ta) {
  const me = p.id === S.id;
  const c = costumeById(p.costume), h = headgearById(p.headgear);
  return `<div class="trow ${ta ? 'ta' : 'tb'} ${me ? 'me' : ''}">
    <span>${esc(p.name)}</span>${me ? '<span class="you">YOU</span>' : ''}${isHost ? '<span class="host">HOST</span>' : ''}
    <span class="wpn">${esc(c.name)}${h.id !== 'none' ? ' · ' + esc(h.short) : ''}</span></div>`;
}
function teamListHTML(players, team, hostId) {
  const mine = players.filter(p => p.team === team);
  const rows = mine.map(p => teamRow(p, p.id === hostId, team === 0));
  for (let i = mine.length; i < 5; i++) rows.push(`<div class="trow empty ${team === 0 ? 'ta' : 'tb'}">Open slot — bot will fill</div>`);
  return rows.join('');
}
function renderLobby() {
  const r = S.room; if (!r) return;
  const custom = r.mode === 'custom';
  const meta = MAPS[r.map] || { name: r.map, desc: '' };
  $('lobbyMode').textContent = custom ? 'CUSTOM ROOM · 5v5 TEAM DEATHMATCH' : 'QUICK MATCH · 5v5 TEAM DEATHMATCH';
  $('lobbyMap').textContent = meta.name; $('lobbyMapDesc').textContent = meta.desc;
  $('lobbyTeamA').innerHTML = teamListHTML(r.players, 0, r.hostId);
  $('lobbyTeamB').innerHTML = teamListHTML(r.players, 1, r.hostId);

  // room code
  if (custom && r.code) {
    $('roomCodeBox').classList.remove('hidden'); $('roomCode').textContent = r.code;
  } else $('roomCodeBox').classList.add('hidden');

  // countdown / status
  const cnt = $('lobbyCount');
  if (r.state === 'countdown' && r.countdown > 0) {
    cnt.classList.remove('hidden'); cnt.classList.add('pulse');
    $('lobbyCountNum').textContent = r.countdown;
    $('lobbyCountLbl').textContent = 'STARTING IN';
  } else if (r.state === 'playing') {
    cnt.classList.remove('hidden'); cnt.classList.remove('pulse');
    $('lobbyCountNum').textContent = 'LIVE';
    $('lobbyCountLbl').textContent = 'MATCH IN PROGRESS';
    if (!S.lobbyWaitMsg) { S.lobbyWaitMsg = true; setLobbyStatus('A match is already running. You will join the next one automatically.', ''); }
  } else {
    cnt.classList.add('hidden');
  }
  if (r.state !== 'playing') S.lobbyWaitMsg = false;

  // map picker — custom rooms: the host picks the battlefield for the whole squad
  const mp = $('mapPicker');
  if (custom) {
    mp.classList.remove('hidden');
    const isHost = r.hostId === S.id;
    $('mapHint').textContent = isHost ? '(you pick — click a map)' : '(host picks)';
    $('mapButtons').innerHTML = mapButtonsHTML(r.map);
    $('mapButtons').querySelectorAll('button[data-map]').forEach(b => b.addEventListener('click', () => {
      if (isHost && r.state !== 'playing') send({ t: 'map', map: b.dataset.map });
    }));
  } else mp.classList.add('hidden');

  // character + headgear (mirrors the main menu, sent live to the room)
  renderCostumePickers();
  renderHeadgearPickers();

  // buttons
  const startBtn = $('btnStart'), leaveBtn = $('btnLeave');
  if (custom) {
    const isHost = r.hostId === S.id;
    startBtn.classList.toggle('hidden', !isHost);
    startBtn.disabled = r.state === 'playing' || r.state === 'countdown';
    startBtn.textContent = r.state === 'playing' ? 'MATCH RUNNING…' : 'START MATCH';
    leaveBtn.textContent = 'LEAVE ROOM';
  } else {
    startBtn.classList.add('hidden');
    leaveBtn.textContent = 'LEAVE LOBBY';
  }
}

// ------------------------------------------------------------------ match start / preload
let mapDataPromise = null;
function ensureMapData() {
  if (!mapDataPromise) {
    mapDataPromise = fetch('/shared/mapdata.json').then(r => r.json()).then(j => {
      S.mapData = j; S.grids = {};
      for (const k of Object.keys(j)) S.grids[k] = new MapGrid(j[k]);
      return S.grids;
    });
  }
  return mapDataPromise;
}
async function preloadMap(mapId) {
  try {
    await ensureMapData();
    await r3d.prepare();
    r3d._loadGLB(`/models/maps/${mapId}.glb`).catch(() => {});
  } catch (e) { console.warn('preload failed', e); }
}

function onYou(m) {
  S.you = m;
  S.myTeam = m.team; S.countdown = m.countdown ?? 3;
  local.x = m.x; local.y = m.y; local.z = m.z; local.vy = 0; local.grounded = true;
  local.yaw = m.yaw; local.pitch = 0;
  const si = Number.isInteger(m.slot) ? m.slot : Math.max(0, SLOT_IDS.indexOf(m.primary));
  S.alive = true; S.hp = PLAYER.maxHp; S.deathAt = 0; S.deathInfo = null; S.wantSlot = si; S.curSlot = si; S.reloadEnd = 0;
  S.nades = NADE_MAX; S.smokes = SMOKE_MAX; S.ammo = WEAPONS[S.slots[si]] ? WEAPONS[S.slots[si]].mag : 0;
  if (m.costume) S.costume = costumeById(m.costume).id;
  if (m.headgear) S.headgear = headgearById(m.headgear).id;
  $('respawn').classList.add('hidden');
}

async function onMatchStart(m) {
  const seq = ++S.matchSeq;
  S.inMatch = true; S.endShown = false; S.endData = null; S.matchReady = false; S.unlocked = false; S.everLocked = false;
  S.lastSnapAt = 0; S.sbOpen = false; S.paused = false;
  S.roster = new Map(m.players.map(p => [p.id, { ...p, kills: 0, deaths: 0, headshots: 0, bestStreak: 0, hp: 100, alive: true }]));
  S.myMeta = S.roster.get(S.id);
  if (!S.myMeta) { console.warn('no slot in match'); return; }
  S.myTeam = S.myMeta.team;
  S.slots = S.myMeta.slots && S.myMeta.slots.length ? S.myMeta.slots.slice() : SLOT_IDS.slice();
  const startSlot = Number.isInteger(S.myMeta.startSlot) ? clamp(S.myMeta.startSlot, 0, S.slots.length - 1) : 0;
  S.scores = [0, 0]; S.rem = m.duration; S.matchMeta = m;
  S.alive = true; S.hp = PLAYER.maxHp; S.ammo = WEAPONS[S.slots[startSlot]].mag; S.wantSlot = startSlot; S.curSlot = startSlot;
  S.reloadEnd = 0; S.nades = NADE_MAX; S.smokes = SMOKE_MAX; S.deathAt = 0; S.deathInfo = null; S.localMoving = 0; S.bobT = 0; S.footAcc = 0;
  S.aimTargetId = 0; S.smokeList = [];
  input.firing = false; input.ads = false; input.touchAds = false; input.fireEdge = false; input.jump = false; input.reload = false; input.nade = false; input.smoke = false;
  keys.clear(); releaseStick(); lookPointer = null;
  $('killfeed').innerHTML = '';
  $('respawn').classList.add('hidden');
  $('lowhp').classList.remove('on');
  if (S.you) onYou(S.you);
  S.you = null;
  setScreen('game');
  showLoading(true, 'DEPLOYING TO ' + (MAPS[m.map] ? MAPS[m.map].name : m.map).toUpperCase() + '…');
  r3d.vroot.visible = false;
  try {
    await ensureMapData();
    if (seq !== S.matchSeq) return;
    S.mapId = m.map; S.grid = S.grids[m.map];
    await r3d.prepare();
    if (seq !== S.matchSeq) return;
    await r3d.loadMap(m.map, S.grid);
    if (seq !== S.matchSeq) return;
    r3d.setLocalTeam(S.myMeta.team);
    for (const p of m.players) if (p.id !== S.id) r3d.addPlayer({ id: p.id, name: p.name, team: p.team, costume: p.costume, headgear: p.headgear, slots: p.slots });
    S.matchStartAt = performance.now(); S.inpAcc = 0.02;
    S.matchReady = true;
    $('lobbyStatus').textContent = '';
  } catch (e) {
    console.error(e);
    showLoading(false);
    setStatus('Failed to load the map. Returning to menu.', 'err');
    leaveRoom();
    return;
  }
  showLoading(false);
  const mapName = MAPS[m.map] ? MAPS[m.map].name : m.map;
  toast('MAP · ' + mapName.toUpperCase() + ' — FIRST TO ' + KILL_TARGET, 2600);
}

function endMatchCleanup() {
  S.inMatch = false; S.matchReady = false; S.endShown = false; S.endData = null; S.you = null; S.paused = false;
  input.firing = false; input.ads = false; input.touchAds = false; keys.clear(); releaseStick(); lookPointer = null;
  r3d.clearPlayers(); r3d.clearProjectiles(); r3d.clearSmokes(); r3d.vroot.visible = false;
  S.smokeList = []; S.aimTargetId = 0;
}

// ------------------------------------------------------------------ snapshots
function onSnap(m) {
  if (!S.inMatch) return;
  const now = performance.now();
  S.lastSnapAt = now; S.scores = m.sc; S.rem = m.rem;
  r3d.onSnapshot(m, now);
  S.smokeList = m.sm || [];
  r3d.setSmokes(S.smokeList);
  let myRow = null;
  for (const row of m.pl) {
    const meta = S.roster.get(row[0]);
    if (!meta) continue;
    meta.x = row[1]; meta.y = row[2]; meta.z = row[3]; meta.hp = row[6]; meta.alive = (row[7] & 1) !== 0; meta.cur = row[8]; meta.ammo = row[9];
    if (row.length > 10) { meta.kills = row[10]; meta.deaths = row[11]; meta.headshots = row[12]; meta.bestStreak = row[13]; }
    if (row[0] === S.id) myRow = row;
  }
  if (!myRow) return;
  S.hp = myRow[6]; S.flags = myRow[7]; S.curSlot = myRow[8]; S.ammo = myRow[9];
  // follow server-forced weapon switches (e.g. launcher out of ammo -> pistol fallback)
  if (S.alive) {
    if (S.wantSlot !== S.curSlot) {
      if (!S.slotMismatchAt) S.slotMismatchAt = now;
      else if (now - S.slotMismatchAt > 350) { S.wantSlot = S.curSlot; S.slotMismatchAt = 0; }
    } else S.slotMismatchAt = 0;
  }
  const alive = (myRow[7] & 1) !== 0;
  if (!alive) {
    if (S.alive) onLocalDeath();
    return;
  }
  if (!S.alive) {
    // safety net: server says we're alive again
    respawnLocal(S.you ? S.you.x : myRow[1], S.you ? S.you.y : myRow[2], S.you ? S.you.z : myRow[3], local.yaw);
  }
  if (S.matchReady) {
    const dx = myRow[1] - local.x, dy = myRow[2] - local.y, dz = myRow[3] - local.z;
    const err = Math.hypot(dx, dy, dz);
    if (err > 1.8 || (err > 0.7 && Math.abs(dy) > 0.65)) {
      local.x = myRow[1]; local.y = myRow[2]; local.z = myRow[3]; local.vy = 0; local.grounded = true;
    } else if (err > 0.06) {
      local.x += dx * 0.12; local.z += dz * 0.12; local.y += dy * 0.25;
    }
  }
}

function onLocalDeath() {
  S.alive = false; S.deathAt = performance.now(); S.reloadEnd = 0;
  input.firing = false; input.ads = false; input.touchAds = false; input.fireEdge = false; input.jump = false; input.reload = false; input.nade = false; input.smoke = false;
  releaseStick();
  audio.play('player_dead', { vol: 0.9 });
  if (S.deathInfo) updateRespawnText();
}
function updateRespawnText() {
  const di = S.deathInfo;
  $('respawnBy').textContent = di ? (`Eliminated by ${di.name} · ${WKILL[di.w] || di.w}${di.head ? ' · HEADSHOT' : ''}`) : 'Eliminated';
}
function respawnLocal(x, y, z, yaw) {
  local.x = x; local.y = y; local.z = z; local.vy = 0; local.grounded = true; local.yaw = yaw; local.pitch = 0;
  S.alive = true; S.hp = PLAYER.maxHp; S.deathAt = 0; S.deathInfo = null; S.reloadEnd = 0; S.nades = NADE_MAX; S.smokes = SMOKE_MAX; S.wantSlot = 0; S.curSlot = 0; S.ammo = WEAPONS[S.slots[0]].mag;
  S.aimTargetId = 0;
  input.firing = false; input.ads = false; input.touchAds = false; input.fireEdge = false;
  $('respawn').classList.add('hidden');
  audio.play('player_respawn', { vol: 0.8 });
}
function applyRespawnEvent(ev) {
  if (ev.id === S.id) { respawnLocal(ev.x, ev.y, ev.z, ev.yaw || 0); return; }
  r3d.onRespawn(ev.id, ev.x, ev.y, ev.z, ev.yaw || 0);
  if (S.roster.has(ev.id)) S.roster.get(ev.id).alive = true;
}

// ------------------------------------------------------------------ events
function weaponSound(id) {
  switch (id) {
    case 'rifle': return 'rifle';
    case 'shotgun': return 'shotgun';
    case 'pistol': return 'pistol';
    default: return 'rifle';
  }
}
function playShotSound(w, opts) {
  if (w === 'sniper') { audio.play(['rifle_2'], { ...opts, rate: 0.68, vol: (opts.vol || 1) * 1.25 }); return; }
  if (w === 'rpg') { audio.play(['grenade_throw'], { ...opts, rate: 0.78, vol: (opts.vol || 1) * 1.25 }); return; }
  const key = weaponSound(w);
  audio.play(key === 'rifle' ? ['rifle_1', 'rifle_2', 'rifle_3'] : key === 'shotgun' ? ['shotgun_1', 'shotgun_2', 'shotgun_3'] : ['pistol_1', 'pistol_2', 'pistol_3'], opts);
}

function onEvent(ev) {
  if (!S.inMatch) return;
  const now = performance.now();
  switch (ev.k) {
    case 'shot': {
      const self = ev.id === S.id;
      const w = ev.w;
      if (!self) {
        playShotSound(w, { pos: [ev.o[0], ev.o[1], ev.o[2]], vol: 1.0, maxDist: 100 });
        r3d.muzzleFlashWorld(ev.o[0], ev.o[1] - 0.1, ev.o[2], w === 'shotgun' || w === 'sniper' ? 1.3 : 0.8);
        const rec = r3d.players.get(ev.id);
        if (rec) { // move tracer start near the character's gun height
          r3d.tracer(rec.x, rec.y + 1.25, rec.z, ev.e[0], ev.e[1], ev.e[2], w === 'sniper' || w === 'rpg' ? 0.05 : 0.03);
        } else r3d.tracer(ev.o[0], ev.o[1], ev.o[2], ev.e[0], ev.e[1], ev.e[2], 0.03);
      } else {
        playShotSound(w, { vol: 0.95 });
        if (now - S.localFireAt > 55) r3d.fireLocal(w, (WEAPONS[w] && WEAPONS[w].kick) || 0.05);
        r3d.tracer(ev.o[0], ev.o[1] - 0.14, ev.o[2], ev.e[0], ev.e[1], ev.e[2], w === 'sniper' ? 0.045 : 0.026);
      }
      if (ev.hit) r3d.impact(ev.e[0], ev.e[1], ev.e[2], 'player', w === 'sniper' || w === 'shotgun');
      else if (ev.wall) r3d.impact(ev.e[0], ev.e[1], ev.e[2], 'wall');
      if (self) { restartAnim($('crosshair'), $('crosshair').className); }
      break;
    }
    case 'hit': {
      // only sent to the attacker
      S.hitT = now;
      const hm = $('hitmarker');
      restartAnim(hm, 'show' + (ev.head ? ' head' : '') + (ev.kill ? ' kill' : ''));
      if (ev.kill) audio.play('kill_confirm', { vol: 0.9 }); else audio.play(['hitmarker_1', 'hitmarker_2'], { vol: 0.8 });
      const dp = $('dmgPop'); dp.textContent = ev.dmg + (ev.head ? '!' : ''); restartAnim(dp, 'show' + (ev.head ? ' head' : ''));
      if (ev.kill) { S.killsLocal = (S.killsLocal || 0) + 1; }
      break;
    }
    case 'dmg': {
      const vg = $('vignette'); vg.classList.add('hurt');
      clearTimeout(onEvent._vt); onEvent._vt = setTimeout(() => vg.classList.remove('hurt'), 220);
      S.hp = Math.min(S.hp, ev.hp);
      audio.play('player_hit', { vol: 0.8 });
      if (ev.from) addDamageArc(ev.from);
      break;
    }
    case 'kill': {
      addKillfeed(ev);
      if (ev.killer === S.id) { /* confirmation came in 'hit' (kill) or from explosion credit */ if (ev.exp) audio.play('kill_confirm', { vol: 0.9 }); }
      if (ev.victim === S.id) {
        S.deathInfo = { name: ev.killer ? nameOf(ev.killer) : 'the arena', w: ev.w, head: !!ev.head };
        updateRespawnText();
      }
      break;
    }
    case 'streak': {
      const label = ev.n >= 8 ? 'RAMPAGE' : ev.n >= 5 ? 'UNSTOPPABLE' : 'KILLING SPREE';
      toast(`${ev.name} · ${label} · ${ev.n} KILLS`, 2400);
      break;
    }
    case 'respawn': applyRespawnEvent(ev); break;
    case 'reload': {
      if (ev.id === S.id) {
        S.reloadEnd = performance.now() + ev.dur * 1000; S.reloadDur = ev.dur;
        r3d.vmReloadEnd = S.reloadEnd; r3d.vmReloadDur = ev.dur;
        audio.play(ev.w === 'shotgun' ? 'reload_shotgun' : ev.w === 'pistol' ? 'reload_pistol' : 'reload_rifle', { vol: 0.85 });
      } else {
        const rec = r3d.players.get(ev.id);
        if (rec) audio.play(ev.w === 'shotgun' ? 'reload_shotgun' : ev.w === 'pistol' ? 'reload_pistol' : 'reload_rifle', { pos: [rec.x, rec.y + 1.2, rec.z], vol: 0.7, maxDist: 22 });
      }
      break;
    }
    case 'melee': {
      const rec = r3d.players.get(ev.id);
      if (ev.id === S.id) { r3d.meleeFx(); audio.play('grenade_throw', { rate: 1.9, vol: 0.25 }); }
      else if (rec) audio.play('grenade_throw', { pos: [rec.x, rec.y + 1.2, rec.z], rate: 1.9, vol: 0.5, maxDist: 20 });
      break;
    }
    case 'rpg': {
      if (ev.id === S.id) { r3d.fireLocal('rpg', 0.2); audio.play('grenade_throw', { rate: 0.72, vol: 1.2 }); }
      else { r3d.muzzleFlashWorld(ev.o[0], ev.o[1], ev.o[2], 1.6); audio.play('grenade_throw', { pos: ev.o, rate: 0.72, vol: 1.2, maxDist: 100 }); }
      break;
    }
    case 'throw': {
      audio.play('grenade_throw', { pos: ev.o, rate: 1.35, vol: 0.55, maxDist: 35 });
      break;
    }
    case 'bounce': {
      audio.play('grenade_bounce', { pos: [ev.x, ev.y, ev.z], vol: 0.35 + 0.5 * (ev.v || 0.5), maxDist: 30, rate: 0.9 + Math.random() * 0.25 });
      break;
    }
    case 'explode': {
      const dx = ev.x - local.x, dz = ev.z - local.z; const dist = Math.hypot(dx, dz);
      r3d.explosion(ev.x, ev.y, ev.z, ev.r || 6, ev.by === S.id);
      audio.play(['explode_1', 'explode_2', 'explode_3'], { pos: [ev.x, ev.y, ev.z], vol: 1.35, maxDist: 120 });
      if (dist < 9) audio.play('barrel_explode', { vol: 0.55, rate: 1.1 });
      break;
    }
    case 'smoke': {
      r3d.smokePuff(ev.x, ev.y + 0.3, ev.z, 16, [0.72, 0.78, 0.58]);
      audio.play('explode_2', { pos: [ev.x, ev.y, ev.z], rate: 0.5, vol: 0.35, maxDist: 34 });
      if (ev.id === S.id) toast('TEAR GAS DEPLOYED', 1400);
      break;
    }
    default: break;
  }
}

function addKillfeed(ev) {
  const kName = ev.killer ? nameOf(ev.killer) : 'World';
  const vName = nameOf(ev.victim);
  const div = document.createElement('div');
  const me = ev.killer === S.id || ev.victim === S.id;
  div.className = 'kf' + (me ? ' me' : '');
  const kc = ev.kteam === 0 ? 'ta' : ev.kteam === 1 ? 'tb' : '';
  const vc = ev.vteam === 0 ? 'ta' : 'tb';
  div.innerHTML = `<span class="${kc}">${esc(kName)}</span><span class="kw">${WSHORT[ev.w] || 'KILL'}</span>${ev.head ? '<span class="kh">HEADSHOT</span>' : ''}${ev.exp ? '<span class="kh">EXPLOSION</span>' : ''}<span class="${vc}">${esc(vName)}</span>`;
  const feed = $('killfeed'); feed.prepend(div);
  while (feed.children.length > 5) feed.lastChild.remove();
  setTimeout(() => { div.style.transition = 'opacity .4s'; div.style.opacity = '0'; setTimeout(() => div.remove(), 430); }, 5200);
}

function addDamageArc(fromId) {
  const rec = r3d.players.get(fromId);
  if (!rec) return;
  const ax = rec.x - local.x, az = rec.z - local.z;
  const yaw = local.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const f = ax * fx + az * fz, r = ax * rx + az * rz;
  const ang = Math.atan2(r, f) * 180 / Math.PI;
  const el = document.createElement('div'); el.className = 'dmgarc';
  el.style.setProperty('--ang', ang.toFixed(1) + 'deg');
  $('dmgArcs').appendChild(el);
  setTimeout(() => el.remove(), 980);
}

// ------------------------------------------------------------------ match end
function endTableHTML(players) {
  return '<div class="srow head"><span class="nm">PLAYER</span><span>K</span><span>D</span><span>HS</span></div>' + players.map(p => `<div class="srow ${p.id === S.id ? 'me' : ''}"><span class="nm">${esc(p.name)}${p.bot ? '<span class="bot-tag">BOT</span>' : ''}</span><span>${p.kills}</span><span>${p.deaths}</span><span>${p.headshots}</span></div>`).join('');
}
function onMatchEnd(m) {
  if (!S.inMatch && !S.matchReady) { /* still allow if we missed */ }
  S.inMatch = false; S.matchReady = false; S.endShown = true; S.endData = m;
  S.nextMatchAt = performance.now() + 12000;
  input.firing = false; input.ads = false; input.touchAds = false; keys.clear(); releaseStick();
  showLoading(false); setPaused(false, true);
  const myTeam = S.myTeam;
  const won = m.winner === myTeam, draw = m.winner === -1;
  const title = $('endTitle');
  title.textContent = draw ? 'DRAW' : (won ? 'VICTORY' : 'DEFEAT');
  title.className = draw ? 'draw' : (won ? '' : 'lose');
  $('endKicker').textContent = m.reason === 'score' ? 'KILL TARGET REACHED' : 'TIME EXPIRED';
  $('endA').textContent = m.scores[0]; $('endB').textContent = m.scores[1];
  const meta = MAPS[S.mapId] || { name: S.mapId };
  $('endReason').textContent = `${meta.name} · Team Deathmatch · First to ${KILL_TARGET} kills`;
  const pa = m.players.filter(p => p.team === 0), pb = m.players.filter(p => p.team === 1);
  $('endTeamA').innerHTML = endTableHTML(pa); $('endTeamB').innerHTML = endTableHTML(pb);
  const again = $('btnAgain');
  const custom = S.room && S.room.mode === 'custom';
  if (custom) {
    const isHost = S.room.hostId === S.id;
    again.disabled = !isHost;
    again.textContent = isHost ? 'PLAY AGAIN' : 'WAITING FOR HOST…';
    $('endNext').textContent = isHost ? 'You are the host — restart when ready.' : 'The host can start another match.';
  } else {
    again.disabled = true; again.textContent = 'NEXT MATCH…';
    $('endNext').textContent = 'Next match starts automatically in 12 s…';
  }
  r3d.vroot.visible = false;
  setScreen('end');
  setMusic('menu');
}

function buildScoreboard() {
  const a = [...S.roster.values()].filter(p => p.team === 0).sort((x, y) => y.kills - x.kills || x.deaths - y.deaths || x.name.localeCompare(y.name));
  const b = [...S.roster.values()].filter(p => p.team === 1).sort((x, y) => y.kills - x.kills || x.deaths - y.deaths || x.name.localeCompare(y.name));
  $('sbA').innerHTML = endTableHTML(a); $('sbB').innerHTML = endTableHTML(b);
  $('sbScoreA').textContent = S.scores[0]; $('sbScoreB').textContent = S.scores[1];
  $('sbTimer').textContent = fmtTime(S.rem);
  $('sbMode').textContent = `TEAM DEATHMATCH · FIRST TO ${KILL_TARGET}`;
  S.sbBuiltAt = performance.now();
}

// ------------------------------------------------------------------ local prediction + input send
function unlockedNow(now) { return (now - S.matchStartAt) / 1000 >= S.countdown; }
function readMoveInput() {
  let mx = 0, mz = 0;
  if (keys.has('KeyD')) mx += 1; if (keys.has('KeyA')) mx -= 1;
  if (keys.has('KeyW')) mz += 1; if (keys.has('KeyS')) mz -= 1;
  if (stick.x || stick.y) { mx += stick.x; mz += stick.y; }
  const mag = Math.hypot(mx, mz);
  if (mag > 1) { mx /= mag; mz /= mag; }
  return [mx, mz];
}
function blockedNow(now) {
  return S.paused || !S.alive || !S.matchReady || !unlockedNow(now);
}
function currentWeaponId() { return S.slots[S.curSlot] || 'rifle'; }

function smokeBlocksLine(ax, ay, az, bx, by, bz) {
  if (!S.smokeList.length) return false;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len2 = dx * dx + dy * dy + dz * dz || 1e-6;
  for (const c of S.smokeList) {
    const [, cx, cy, cz, r, rem] = c;
    if (!(rem > 0)) continue;
    let t = ((cx - ax) * dx + (cy + 0.9 - ay) * dy + (cz - az) * dz) / len2;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
    if (Math.hypot(cx - px, cy + 0.9 - py, cz - pz) < r * 0.94) return true;
  }
  return false;
}

// Optional aim assist: gently pulls the camera toward the nearest live opponent that is inside the
// view cone, in line of sight and not hidden by tear gas (thermal optics see through it).
function applyAimAssist(dt) {
  if (!S.aimAssist || !S.alive || S.paused || !S.matchReady) { S.aimTargetId = 0; return; }
  const w = WEAPONS[currentWeaponId()] || WEAPONS.rifle;
  if (w.slot === 'melee') { S.aimTargetId = 0; return; }
  const ads = !!(input.ads || input.touchAds);
  const maxRange = Math.min((w.range && w.range > 6 ? w.range : 80), 95);
  const halfFov = ads ? 0.10 : 0.26;               // radians around the crosshair
  const cosFov = Math.cos(halfFov);
  const cp = Math.cos(local.pitch);
  const fx = -Math.sin(local.yaw) * cp, fy = Math.sin(local.pitch), fz = -Math.cos(local.yaw) * cp;
  const ex = local.x, ey = local.y + PLAYER.eye, ez = local.z;
  let best = null, bestDist = 1e9;
  for (const [id, p] of S.roster) {
    if (id === S.id || !p || p.team === S.myTeam || !p.alive || p.x === undefined) continue;
    const tx = p.x, ty = p.y + 1.25, tz = p.z;
    const dx = tx - ex, dy = ty - ey, dz = tz - ez;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1.2 || dist > maxRange) continue;
    const dot = (dx * fx + dy * fy + dz * fz) / dist;
    if (dot < cosFov) continue;
    if (!S.grid.lineOfSight(ex, ey, ez, tx, ty, tz)) continue;
    if (!S.seesSmoke && smokeBlocksLine(ex, ey, ez, tx, ty, tz)) continue;
    if (dist < bestDist) { bestDist = dist; best = { id, tx, ty, tz }; }
  }
  if (!best) { S.aimTargetId = 0; return; }
  S.aimTargetId = best.id;
  const dx = best.tx - ex, dy = best.ty - ey, dz = best.tz - ez;
  const wantYaw = Math.atan2(-dx, -dz);
  const wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
  let dyaw = wantYaw - local.yaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;
  const dpitch = wantPitch - local.pitch;
  const k = 1 - Math.exp(-dt * (ads ? 8.5 : 5.2));
  local.yaw += clamp(dyaw * k, -0.07, 0.07);
  local.pitch = clamp(local.pitch + clamp(dpitch * k, -0.05, 0.05), -1.45, 1.45);
}

function updateLocal(dt, now) {
  const unlocked = unlockedNow(now);
  if (unlocked && !S.unlocked) {
    S.unlocked = true; S.unlockedAt = now;
    banner('FIGHT!');
    audio.play('countdown', { rate: 1.5, vol: 0.9 });
  }
  if (!S.matchReady) return;
  let [mx, mz] = readMoveInput();
  const blocked = blockedNow(now);
  if (blocked) { mx = 0; mz = 0; }
  const sprint = !blocked && (keys.has('shift') || (isTouch && stick.y > 0.9 && Math.abs(stick.x) < 0.35));
  const ads = (input.ads || input.touchAds) && !blocked && !sprint;
  const jump = !blocked && input.jump;
  const res = movePlayer(S.grid, local, dt, { mx, mz, sprint, ads, jump });
  S.localMoving = blocked ? 0 : res.speed;
  S.localSprint = sprint;
  // optional aim assist nudges the view toward the nearest visible opponent
  if (!blocked && S.unlocked) applyAimAssist(dt);
  if (!blocked && local.grounded && res.speed > 0.8) {
    S.bobT += dt * (sprint ? 11.5 : 9) * clamp(res.speed / PLAYER.speed, 0.5, 1.3);
    S.footAcc += res.speed * dt;
    if (S.footAcc > (sprint ? 2.6 : 2.2)) { S.footAcc = 0; audio.playFootstep(sprint); }
  }
  // continuous input stream at 30 Hz
  S.inpAcc += dt;
  if (S.inpAcc >= 1 / 30) {
    S.inpAcc = S.inpAcc % (1 / 30);
    sendInput(now);
  }
}

function sendInput(now) {
  let [mx, mz] = readMoveInput();
  const unlocked = S.matchReady && unlockedNow(now);
  const blocked = S.paused || !S.alive || !unlocked;
  if (blocked) { mx = 0; mz = 0; }
  const sprint = !blocked && (keys.has('shift') || (isTouch && stick.y > 0.9 && Math.abs(stick.x) < 0.35));
  const ads = (input.ads || input.touchAds) && !blocked && !sprint;
  const msg = {
    t: 'input', mx: Math.round(mx * 1000) / 1000, mz: Math.round(mz * 1000) / 1000,
    yaw: local.yaw, pitch: local.pitch, sprint, ads,
    fire: !!(input.firing && !blocked), slot: S.wantSlot,
  };
  if (input.fireEdge) { msg.fireEdge = true; input.fireEdge = false; if (!blocked) localFireAttempt(S.wantSlot); }
  if (input.jump) { input.jump = false; if (!blocked) msg.jump = true; }
  if (input.reload) { input.reload = false; if (!blocked) msg.reload = true; }
  const canThrow = !blocked && currentWeaponId() !== 'knife' && S.reloadEnd <= performance.now();
  if (input.nade) {
    input.nade = false;
    if (canThrow && S.nades > 0) { msg.nade = true; msg.nadeKind = 'frag'; S.nades--; r3d.vmSwing = 0.25; }
  }
  if (input.smoke) {
    input.smoke = false;
    if (canThrow && S.smokes > 0) { msg.nade = true; msg.nadeKind = 'smoke'; S.smokes--; r3d.vmSwing = 0.25; }
  }
  send(msg);
}

function localFireAttempt(slot) {
  const id = S.slots[slot];
  const w = WEAPONS[id]; if (!w) return;
  if (slot !== S.curSlot) return;                 // still switching
  if (id !== 'knife' && S.reloadEnd > performance.now()) return;
  S.localFireAt = performance.now();
  if (id === 'knife') return;                    // swing FX arrives with the server's 'melee' event
  r3d.fireLocal(id, w.kick || 0.05);
}

// ------------------------------------------------------------------ HUD
const hud = {
  scoreA: $('scoreA'), scoreB: $('scoreB'), timer: $('timer'), goal: $('goal'),
  hpNum: $('hpNum'), hpFill: $('hpFill'), hpLabel: document.querySelector('#healthBox .hp-label'), hpBar: document.querySelector('#healthBox .hp-bar'),
  weaponName: $('weaponName'), ammoMag: $('ammoMag'), ammoRes: $('ammoRes'), ammoRow: $('ammoRow'),
  slotEls: [...document.querySelectorAll('#slots .slot[data-slot]')],
  slotSpans: Array.from({ length: SLOT_IDS.length }, (_, i) => $('slot' + i)),
  slotNade: $('slotNade'), slotSmoke: $('slotSmoke'),
  cross: $('crosshair'), reloadBar: $('reloadBar'), reloadLabel: document.querySelector('#reloadBar span'),
  scope: $('scope'), respawn: $('respawn'), gas: $('gasOverlay'),
  respawnBy: $('respawnBy'), respawnTimer: $('respawnTimer'), ping: $('ping'), lowhp: $('lowhp'),
  clickToPlay: $('clickToPlay'),
};
const SHORT_NAME = { rifle: 'M16', shotgun: '870', sniper: 'AWM', rpg: 'RPG', pistol: '9MM', knife: 'MACHETE' };

function updateHud(now) {
  // scoreboard / timer
  hud.scoreA.textContent = S.scores[0]; hud.scoreB.textContent = S.scores[1];
  hud.timer.textContent = fmtTime(S.rem);
  hud.timer.classList.toggle('low', S.rem <= 30);
  // health
  const hp = Math.max(0, Math.round(S.hp));
  hud.hpNum.textContent = hp; hud.hpFill.style.width = clamp(hp, 0, 100) + '%';
  const low = hp <= 34;
  hud.hpLabel.classList.toggle('low', low); hud.hpBar.classList.toggle('low', low);
  hud.lowhp.classList.toggle('on', low && S.alive);
  // weapon
  const wid = currentWeaponId(); const w = WEAPONS[wid];
  hud.weaponName.textContent = (w.name || wid).toUpperCase();
  const usesAmmo = wid !== 'knife';
  const mag = S.ammo | 0;
  const isReloading = S.reloadEnd > now;
  hud.ammoMag.textContent = usesAmmo ? mag : '∞';
  // the server keeps reserve ammo internally; show ∞ for the infinite pistol, otherwise an empty reserve column
  hud.ammoRes.textContent = usesAmmo ? (w.id === 'pistol' ? '∞' : '') : '';
  hud.ammoRow.classList.toggle('low', usesAmmo && mag > 0 && mag <= Math.max(1, Math.floor(w.mag * 0.25)));
  hud.ammoRow.classList.toggle('empty', usesAmmo && mag <= 0);
  for (let i = 0; i < hud.slotEls.length && i < S.slots.length; i++) {
    hud.slotEls[i].classList.toggle('cur', i === S.curSlot);
    hud.slotSpans[i].textContent = SHORT_NAME[S.slots[i]] || S.slots[i];
  }
  hud.slotNade.textContent = '×' + S.nades;
  hud.slotSmoke.textContent = '×' + S.smokes;
  // tear-gas overlay (gas mask / thermal optics ignore it)
  if (hud.gas) hud.gas.style.opacity = (S.alive ? clamp(r3d.gasLevel || 0, 0, 1) : 0).toFixed(2);
  // reload bar + readable phase (magazine out / in / charging, shells, rocket)
  if (isReloading && S.alive) {
    hud.reloadBar.classList.remove('hidden');
    const p = clamp(1 - (S.reloadEnd - now) / (S.reloadDur * 1000), 0, 1);
    hud.reloadBar.style.setProperty('--p', p.toFixed(3));
    if (hud.reloadLabel) hud.reloadLabel.textContent = 'RELOADING' + (r3d.reloadStep ? ' · ' + r3d.reloadStep : '');
  } else hud.reloadBar.classList.add('hidden');
  // crosshair
  const ads = !!(input.ads || input.touchAds);
  const scope = wid === 'sniper' && ads && S.alive && S.unlocked;
  hud.scope.classList.toggle('hidden', !scope);
  hud.cross.classList.toggle('hide', scope || !S.alive || ads && wid === 'sniper');
  hud.cross.classList.toggle('knife', wid === 'knife');
  hud.cross.classList.toggle('lock', S.aimAssist && S.aimTargetId && S.alive);
  if (w && wid !== 'knife') {
    const adsF = r3d.adsBlend;
    const spread = ads ? (w.adsSpread || 0) : ((w.spread || 0) + (S.localMoving > 0.8 ? (w.moveSpread || 0) : 0));
    const gap = Math.max(2, Math.round(4 + spread * 900 * (1 - adsF * 0.7) + (S.unlocked ? 0 : 0)));
    hud.cross.style.setProperty('--gap', gap + 'px');
    hud.cross.style.setProperty('--len', (wid === 'shotgun' ? 10 : 8) + 'px');
  }
  // respawn overlay
  if (!S.alive) {
    hud.respawn.classList.remove('hidden');
    const left = Math.max(0, RESPAWN_TIME - (now - S.deathAt) / 1000);
    hud.respawnTimer.textContent = left > 0.05 ? ('Respawning in ' + left.toFixed(1) + ' s') : 'Respawning…';
  } else hud.respawn.classList.add('hidden');
  hud.ping.textContent = (S.ping || '—') + ' ms';
  // click to play prompt
  const needClick = !isTouch && S.screen === 'game' && S.matchReady && !S.everLocked && !S.paused;
  hud.clickToPlay.classList.toggle('hidden', !needClick);
  hud.clickToPlay.querySelector('.ctp-title').textContent = S.unlocked ? 'CLICK TO DEPLOY' : ('GET READY · ' + Math.max(0, Math.ceil(S.countdown - (now - S.matchStartAt) / 1000)));
  // music switch near the end
  if (S.screen === 'game' && S.rem <= 60 && musicWanted === 'battle') setMusic('battle');
  // scoreboard refresh
  if (S.sbOpen && now - S.sbBuiltAt > 250) buildScoreboard();
  // end screen auto countdown text
  if (S.screen === 'end' && S.endData) updateEndCountdown(now);
}
function updateEndCountdown(now) {
  const r = S.room;
  if (!r || r.mode === 'custom') return;
  const left = Math.max(0, Math.ceil((S.nextMatchAt - now) / 1000));
  const again = $('btnAgain');
  again.textContent = left > 0 ? ('NEXT MATCH IN ' + left + 's') : 'STARTING…';
  $('endNext').textContent = left > 0 ? ('Next match starts automatically in ' + left + ' s…') : 'Loading next match…';
}

// ------------------------------------------------------------------ camera + frame loop
function updateCamera(now) {
  if (!S.matchReady) return;
  const wid = currentWeaponId(); const w = WEAPONS[wid] || WEAPONS.rifle;
  const ads = !!(input.ads || input.touchAds) && S.alive;
  const scope = wid === 'sniper' && ads && S.alive && S.unlocked;
  let ex = local.x, ey = local.y + PLAYER.eye, ez = local.z;
  const alive = S.alive;
  if (!alive) { ey = local.y + 0.4; }
  else {
    const bobAmt = Math.min(1.5, S.localMoving / PLAYER.speed) * (ads ? 0.25 : 1);
    ey += Math.sin(S.bobT) * 0.03 * bobAmt;
    ex += Math.cos(S.bobT * 0.5) * 0.022 * bobAmt;
  }
  const hg = headgearById(S.headgear);
  S.gasImmune = !!hg.gasImmune; S.seesSmoke = !!hg.seesSmoke;
  r3d.setView(ex, ey, ez, local.yaw, local.pitch, {
    weapon: wid, slot: S.curSlot, ads: ads && alive, scope, dead: !alive, fov: 78,
    seesSmoke: S.seesSmoke, gasImmune: S.gasImmune,
  });
}

let lastFrame = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastFrame) / 1000; lastFrame = now;
  if (dt > 0.1) dt = 0.1; if (dt <= 0) dt = 1 / 60;
  if (S.screen === 'game') {
    if (S.inMatch && S.matchReady) {
      if (now - S.lastPingSent > 2000) { S.lastPingSent = now; send({ t: 'ping', c: performance.now() }); }
      updateLocal(dt, now);
      updateCamera(now);
      updateHud(now);
      r3d.render(dt);
    } else if (S.inMatch) {
      // still loading map; keep HUD hidden-ish but draw nothing new
    } else {
      // waiting for next match from lobby state (screen 'game' should not happen here)
    }
  } else if (S.screen === 'end' && S.endData) {
    updateEndCountdown(now);
  }
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ desktop input
function isTyping(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'); }
function setSlot(n) {
  if (S.screen !== 'game' || !S.matchReady) return;
  n = ((n % S.slots.length) + S.slots.length) % S.slots.length;
  if (n !== S.wantSlot) { S.wantSlot = n; S.reloadEnd = 0; }
  input.fireEdge = false;
}
function requestLock() {
  if (isTouch) return;
  try { const p = canvas.requestPointerLock && canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }
}

window.addEventListener('keydown', (e) => {
  if (isTyping(e)) return;
  if (S.screen !== 'game') {
    if (e.code === 'KeyM') toggleMute();
    return;
  }
  switch (e.code) {
    case 'Tab': e.preventDefault(); if (!S.sbOpen) { S.sbOpen = true; $('scoreboard').classList.remove('hidden'); buildScoreboard(); } break;
    case 'KeyM': toggleMute(); break;
    case 'Escape': break;
    default: break;
  }
  if (S.paused) return;
  switch (e.code) {
    case 'KeyW': case 'KeyA': case 'KeyS': case 'KeyD': keys.add(e.code); break;
    case 'ShiftLeft': case 'ShiftRight': keys.add('shift'); break;
    case 'Space': e.preventDefault(); input.jump = true; break;
    case 'KeyR': input.reload = true; break;
    case 'KeyG': case 'KeyQ': input.nade = true; break;
    case 'KeyH': input.smoke = true; break;
    case 'KeyV': toggleAimAssist(); break;
    case 'Digit1': setSlot(0); break;
    case 'Digit2': setSlot(1); break;
    case 'Digit3': setSlot(2); break;
    case 'Digit4': setSlot(3); break;
    case 'Digit5': setSlot(4); break;
    case 'Digit6': setSlot(5); break;
    default: break;
  }
});
window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'Tab': e.preventDefault(); S.sbOpen = false; $('scoreboard').classList.add('hidden'); break;
    case 'KeyW': case 'KeyA': case 'KeyS': case 'KeyD': keys.delete(e.code); break;
    case 'ShiftLeft': case 'ShiftRight': keys.delete('shift'); break;
    default: break;
  }
});
window.addEventListener('blur', () => { keys.clear(); input.firing = false; input.ads = false; });

canvas.addEventListener('mousedown', (e) => {
  if (isTouch || S.screen !== 'game' || !S.matchReady) return;
  if (document.pointerLockElement !== canvas) { requestLock(); return; }
  if (S.paused) return;
  if (e.button === 0) { input.firing = true; input.fireEdge = true; }
  else if (e.button === 2) input.ads = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) input.firing = false;
  else if (e.button === 2) input.ads = false;
});
canvas.addEventListener('wheel', (e) => {
  if (S.screen !== 'game' || document.pointerLockElement !== canvas) return;
  e.preventDefault();
  setSlot(S.wantSlot + (e.deltaY > 0 ? 1 : -1));
}, { passive: false });
document.addEventListener('contextmenu', (e) => { if (S.screen === 'game') e.preventDefault(); });
window.addEventListener('mousemove', (e) => {
  if (isTouch || S.screen !== 'game' || !S.matchReady) return;
  if (document.pointerLockElement !== canvas) return;
  if (S.paused || !S.alive) return;
  const w = WEAPONS[currentWeaponId()] || WEAPONS.rifle;
  const f = 1 / (1 + r3d.adsBlend * ((w.zoom || 1) - 1));
  const sens = 0.0022 * f;
  local.yaw -= (e.movementX || 0) * sens;
  local.pitch -= (e.movementY || 0) * sens;
  local.pitch = clamp(local.pitch, -1.45, 1.45);
});
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    S.everLocked = true; S.paused = false; $('pause').classList.add('hidden'); $('clickToPlay').classList.add('hidden');
  } else if (!isTouch && S.screen === 'game' && S.matchReady && S.everLocked) {
    setPaused(true);
  }
});
document.addEventListener('pointerlockerror', () => { /* stay in current state */ });

// pause overlay clicks
$('pause').addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  if (isTouch) setPaused(false); else requestLock();
});
$('btnResume').addEventListener('click', (e) => {
  e.stopPropagation();
  if (isTouch) setPaused(false); else requestLock();
});
$('btnLeavePause').addEventListener('click', (e) => { e.stopPropagation(); leaveRoom(); });

function toggleMute() {
  const m = audio.toggleMute();
  $('btnMuteMenu').textContent = 'SOUND: ' + (m ? 'OFF' : 'ON');
  toast(m ? 'SOUND MUTED' : 'SOUND ON', 1200);
}
$('btnMuteMenu').addEventListener('click', toggleMute);

// ------------------------------------------------------------------ touch input
const stickBase = $('stickBase'), stickKnob = $('stickKnob'), stickZone = $('stickZone'), lookZone = $('lookZone');
function releaseStick() {
  stick.id = null; stick.x = 0; stick.y = 0;
  stickBase.classList.remove('on'); stickKnob.style.transform = 'translate(0px,0px)';
}
stickZone.addEventListener('pointerdown', (e) => {
  if (S.screen !== 'game') return;
  e.preventDefault();
  const rect = stickZone.getBoundingClientRect();
  stick.id = e.pointerId;
  try { stickZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  stickBase.style.left = (e.clientX - rect.left) + 'px'; stickBase.style.top = (e.clientY - rect.top) + 'px';
  stickBase.classList.add('on'); stickKnob.style.transform = 'translate(0px,0px)'; stick.x = 0; stick.y = 0;
});
stickZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stick.id) return;
  e.preventDefault();
  const rect = stickZone.getBoundingClientRect();
  let dx = e.clientX - (rect.left + parseFloat(stickBase.style.left || '0'));
  let dy = e.clientY - (rect.top + parseFloat(stickBase.style.top || '0'));
  const R = 46; const len = Math.hypot(dx, dy);
  if (len > R) { dx *= R / len; dy *= R / len; }
  stickKnob.style.transform = `translate(${dx}px,${dy}px)`;
  stick.x = dx / R; stick.y = -dy / R;
  if (Math.abs(stick.x) < 0.14) stick.x = 0; if (Math.abs(stick.y) < 0.14) stick.y = 0;
});
for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  stickZone.addEventListener(evt, (e) => { if (e.pointerId === stick.id) releaseStick(); });
}
lookZone.addEventListener('pointerdown', (e) => {
  if (S.screen !== 'game' || lookPointer !== null) return;
  e.preventDefault();
  lookPointer = e.pointerId; lookLX = e.clientX; lookLY = e.clientY;
  try { lookZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
lookZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookPointer) return;
  const dx = e.clientX - lookLX, dy = e.clientY - lookLY; lookLX = e.clientX; lookLY = e.clientY;
  if (S.paused || !S.alive) return;
  const w = WEAPONS[currentWeaponId()] || WEAPONS.rifle;
  const f = 1 / (1 + r3d.adsBlend * ((w.zoom || 1) - 1));
  const sens = 0.0046 * f;
  local.yaw -= dx * sens; local.pitch -= dy * sens;
  local.pitch = clamp(local.pitch, -1.45, 1.45);
});
for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  lookZone.addEventListener(evt, (e) => { if (e.pointerId === lookPointer) lookPointer = null; });
}

function onTouchAct(act, down, btn) {
  if (S.screen !== 'game' || !S.matchReady) return;
  switch (act) {
    case 'fire':
      if (down) { input.firing = true; input.fireEdge = true; } else input.firing = false;
      break;
    case 'ads':
      if (down) { input.touchAds = !input.touchAds; btn.classList.toggle('on', input.touchAds); }
      break;
    case 'reload': if (down) input.reload = true; break;
    case 'jump': if (down) input.jump = true; break;
    case 'nade': if (down) input.nade = true; break;
    case 'smoke': if (down) input.smoke = true; break;
    case 'knife':
      if (down) { S.wantSlot = KNIFE_SLOT; input.fireEdge = true; input.firing = false; onTouchAct._knifeAt = performance.now(); }
      break;
    case 'swap': if (down) { setSlot(S.wantSlot + 1); input.fireEdge = false; } break;
    case 'scores':
      if (down) { S.sbOpen = !S.sbOpen; $('scoreboard').classList.toggle('hidden', !S.sbOpen); if (S.sbOpen) buildScoreboard(); }
      break;
    case 'pause':
      if (down) setPaused(true);
      break;
    default: break;
  }
}
document.querySelectorAll('#touchBtns .tb').forEach(btn => {
  const act = btn.dataset.act;
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); btn.classList.add('down'); onTouchAct(act, true, btn); });
  const up = (e) => { e.preventDefault(); btn.classList.remove('down'); onTouchAct(act, false, btn); };
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});

// ------------------------------------------------------------------ menu / lobby button wiring
$('btnQuick').addEventListener('click', startQuick);
$('btnCreate').addEventListener('click', createRoom);
$('btnJoin').addEventListener('click', joinRoom);
$('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
$('joinCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });
let nameDebounce = null;
$('nameInput').addEventListener('input', (e) => {
  S.name = cleanName(e.target.value);
  saveName();
  clearTimeout(nameDebounce);
  nameDebounce = setTimeout(() => send({ t: 'hello', name: S.name, costume: S.costume, headgear: S.headgear }), 250);
});
$('btnStart').addEventListener('click', () => { if (S.room && S.room.mode === 'custom' && S.room.hostId === S.id) send({ t: 'start' }); });
$('btnLeave').addEventListener('click', leaveRoom);
const btnAimMenu = $('btnAimMenu'); if (btnAimMenu) btnAimMenu.addEventListener('click', () => toggleAimAssist());
const btnAimToggle = $('btnAimToggle'); if (btnAimToggle) btnAimToggle.addEventListener('click', (e) => { e.stopPropagation(); toggleAimAssist(); });
const btnGameMenu = $('btnGameMenu'); if (btnGameMenu) btnGameMenu.addEventListener('click', (e) => {
  e.stopPropagation(); setPaused(true);
  if (document.exitPointerLock) { try { document.exitPointerLock(); } catch { /* ignore */ } }
});
const btnQuit = $('btnQuit'); if (btnQuit) btnQuit.addEventListener('click', quitGame);
const btnQuitBack = $('btnQuitBack'); if (btnQuitBack) btnQuitBack.addEventListener('click', () => { $('quit').classList.add('hidden'); leaveRoom(); });
$('btnCopy').addEventListener('click', async () => {
  const code = (S.room && S.room.code) || S.roomCode;
  if (!code) return;
  // In custom rooms the invite is just the site URL — the server adds everyone to the same quick lobby,
  // and the 4-character code lets friends join this exact room from the main menu.
  const url = location.origin + location.pathname + '?room=' + code;
  try { await navigator.clipboard.writeText(url); $('btnCopy').textContent = 'COPIED!'; }
  catch { $('btnCopy').textContent = url; }
  setTimeout(() => { $('btnCopy').textContent = 'COPY INVITE LINK'; }, 1800);
});
$('btnAgain').addEventListener('click', () => {
  if (S.room && S.room.mode === 'custom' && S.room.hostId === S.id) { send({ t: 'start' }); r3d.clearPlayers(); r3d.clearProjectiles(); r3d.clearSmokes(); }
});
$('btnMenuEnd').addEventListener('click', leaveRoom);
$('btnCredits').addEventListener('click', showCredits);

function quitGame() {
  try { send({ t: 'leave' }); } catch { /* ignore */ }
  window.close();
  const q = $('quit'); if (q) q.classList.remove('hidden');
}

function showCredits() {
  let el = $('creditsBox');
  if (!el) {
    el = document.createElement('div');
    el.id = 'creditsBox'; el.className = 'overlay';
    el.innerHTML = `<div class="card narrow" style="text-align:left;max-width:600px">
      <div class="kicker">CREDITS</div>
      <h2>Built from open assets</h2>
      <p class="muted" style="font-size:13px;line-height:1.55">Arena Strike is an original Three.js + Node.js web game. Characters, weapons and three of the maps are Community (CC-BY) models from Sketchfab; the other seven arenas are original procedurally generated geometry; sound effects and music come from Unity's FPS Sample (CC-BY). Full attribution is in the CREDITS file in the repository and below.</p>
      <div id="creditsList" class="muted" style="font-size:12.5px;line-height:1.6;max-height:42vh;overflow:auto"></div>
      <button class="btn primary" id="creditsClose" style="width:100%;margin-top:14px">CLOSE</button></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el || e.target.id === 'creditsClose') el.remove(); });
    fetch('/CREDITS.txt').then(r => r.ok ? r.text() : '').then(t => { const l = $('creditsList'); if (l) l.textContent = t || 'See CREDITS.md in the repository.'; }).catch(() => {});
  }
}

// ------------------------------------------------------------------ boot
function boot() {
  try {
    S.name = localStorage.getItem('as_name') || ('Recruit' + Math.floor(100 + Math.random() * 900));
    const c = localStorage.getItem('as_costume'); if (c && COSTUMES.some(x => x.id === c)) S.costume = c;
    const h = localStorage.getItem('as_headgear'); if (h && HEADGEAR.some(x => x.id === h)) S.headgear = h;
    const mp = localStorage.getItem('as_map'); if (mp && MAPS[mp]) S.mapChoice = mp;
    const aim = localStorage.getItem('as_aim'); if (aim === '0') S.aimAssist = false;
  } catch { S.name = 'Recruit'; }
  $('nameInput').value = S.name;
  renderLookPickers();
  $('btnMuteMenu').textContent = 'SOUND: ' + (audio.muted ? 'OFF' : 'ON');
  resize();
  connect();
  // warm up 3D assets in the background so the first match loads fast
  r3d.prepare().catch(() => {});
  ensureMapData().catch(() => {});
  preloadMap(S.mapChoice);
  if (S.pendingRoomJoin) setStatus('Joining session ' + S.pendingRoomJoin + '…');
}
boot();
