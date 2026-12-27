// Arena Strike — Node.js game server: static files + WebSocket rooms + authoritative matches.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MapGrid } from '../shared/maps.js';
import { Match } from './game/match.js';
import {
  TEAM_SIZE, QUICK_COUNTDOWN, PRIMARY_IDS, MAP_ORDER, TEAMS, KILL_TARGET, MATCH_DURATION,
  COSTUMES, HEADGEAR, DEFAULT_COSTUME, DEFAULT_HEADGEAR,
} from '../shared/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');
const PORT = Number(process.env.PORT || 8090);

const mapdata = JSON.parse(fs.readFileSync(path.join(SHARED_DIR, 'mapdata.json'), 'utf8'));
const GRIDS = {};
for (const id of Object.keys(mapdata)) GRIDS[id] = new MapGrid(mapdata[id]);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    let rel = decodeURIComponent(u.pathname);
    if (rel === '/') rel = '/index.html';
    let base = PUBLIC_DIR;
    if (rel.startsWith('/shared/')) { base = SHARED_DIR; rel = rel.slice('/shared'.length); }
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base)) { res.writeHead(403); res.end('forbidden'); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        // SPA-ish fallback for extension-less paths
        if (!path.extname(file) && base === PUBLIC_DIR) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          fs.createReadStream(path.join(PUBLIC_DIR, 'index.html')).pipe(res);
          return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return;
      }
      const ext = path.extname(file).toLowerCase();
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size };
      // Big binary assets can be cached for a while; code, HTML, CSS and shared data must always revalidate
      // so a redeploy is picked up immediately without stale clients.
      if (rel.startsWith('/models/') || rel.startsWith('/audio/') || rel.startsWith('/vendor/')) headers['Cache-Control'] = 'public, max-age=3600';
      else headers['Cache-Control'] = 'no-cache';
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    res.writeHead(500); res.end('error');
  }
});

// ------------------------------------------------------------------ sessions & rooms
let nextSessionId = 1;
const sessions = new Map();          // id -> session
const rooms = new Map();             // code -> room
let quickRoom = null;
let botSeq = 0;
const rand = Math.random;
const nowMs = () => Date.now();

function cleanName(n) {
  n = String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
  return n || 'Player';
}
function cleanPrimary(p) { return PRIMARY_IDS.includes(p) ? p : 'rifle'; }
function cleanCostume(v) { return COSTUMES.some(c => c.id === v) ? v : DEFAULT_COSTUME; }
function cleanHeadgear(v) { return HEADGEAR.some(h => h.id === v) ? v : DEFAULT_HEADGEAR; }
function cleanMap(v) { return MAP_ORDER.includes(v) ? v : null; }

// Optional server-admin overrides: pin the quick-match map / custom-room default map through env vars.
const QUICK_MAP_ENV = MAP_ORDER.includes(process.env.QUICK_MAP) ? process.env.QUICK_MAP : null;
const DEFAULT_MAP_ENV = MAP_ORDER.includes(process.env.DEFAULT_MAP) ? process.env.DEFAULT_MAP : null;

function makeQuickRoom() {
  return {
    code: null, mode: 'quick', mapId: QUICK_MAP_ENV || MAP_ORDER[Math.floor(rand() * MAP_ORDER.length)], members: [], state: 'idle',
    countdownEnd: 0, match: null, timer: null, tickTimer: null, slots: null, hostId: 0, mapVotes: {}, created: nowMs(),
  };
}

function makeCustomRoom(code, host) {
  return {
    code, mode: 'custom', mapId: DEFAULT_MAP_ENV || MAP_ORDER[Math.floor(rand() * MAP_ORDER.length)], members: [], state: 'lobby',
    countdownEnd: 0, match: null, timer: null, tickTimer: null, slots: null, hostId: host.id, mapVotes: {}, created: nowMs(),
  };
}

function roomPlayers(room) {
  return room.members.map(s => ({ id: s.id, name: s.name, team: s.team, costume: s.costume, headgear: s.headgear, bot: false }));
}

function pushRoom(room) {
  const cd = room.state === 'countdown' ? Math.max(0, Math.ceil((room.countdownEnd - nowMs()) / 1000)) : 0;
  const state = {
    t: 'room', code: room.code, mode: room.mode, map: room.mapId, hostId: room.hostId, players: roomPlayers(room),
    countdown: cd, state: room.state === 'countdown' ? 'countdown' : (room.state === 'lobby' || room.state === 'idle' ? 'lobby' : room.state),
    teamSize: TEAM_SIZE, killTarget: KILL_TARGET, duration: MATCH_DURATION,
    maps: MAP_ORDER, costumes: COSTUMES, headgears: HEADGEAR,
  };
  for (const s of room.members) s.send(state);
}

function assignTeams(room) {
  // balance humans across teams; keep existing team if still balanced
  const humans = room.members.slice();
  let a = 0, b = 0;
  for (const s of humans) { if (s.team === 0) a++; else if (s.team === 1) b++; }
  for (const s of humans) {
    if (!s.team && s.team !== 0) s.team = 0;
  }
  // sort: those already assigned keep, new ones get the smaller side
  humans.sort((x, y) => (x.joinOrder || 0) - (y.joinOrder || 0));
  a = humans.filter(s => s.team === 0).length; b = humans.filter(s => s.team === 1).length;
  for (const s of humans) {
    // if the other team has fewer humans, move
    if (s.team === 0 && b < a - 1) { s.team = 1; a--; b++; }
    else if (s.team === 1 && a < b - 1) { s.team = 0; b--; a++; }
  }
}

let joinCounter = 0;
function addToRoom(room, session) {
  session.team = 0; session.joinOrder = ++joinCounter;
  room.members.push(session);
  if (room.mode === 'custom' && room.members.length === 1) room.hostId = session.id;
  assignTeams(room);
  session.room = room;
  pushRoom(room);
}

function removeFromRoom(session) {
  const room = session.room;
  if (!room) return;
  session.room = null;
  const i = room.members.indexOf(session);
  if (i >= 0) room.members.splice(i, 1);
  if (room.state === 'playing' && room.match) {
    // a bot takes over the leaver's character
    room.match.takeOver(session.id);
    if (room.slots) { const sl = room.slots.find(s => s.id === session.id); if (sl) sl.bot = true; }
    const humansLeft = room.members.length;
    if (humansLeft === 0) {
      // nobody left to watch: shut the match down shortly
      setTimeout(() => { if (room.members.length === 0) stopMatch(room, true); }, 2000);
    }
    return;
  }
  if (room.mode === 'custom') {
    if (room.members.length === 0) { stopMatch(room, true); rooms.delete(room.code); return; }
    if (room.hostId === session.id) room.hostId = room.members[0].id;
    pushRoom(room);
  } else {
    // quick room
    if (room.members.length === 0) {
      if (room.state === 'countdown') { room.state = 'idle'; clearTimeout(room.timer); room.timer = null; room.countdownEnd = 0; }
    } else pushRoom(room);
  }
}

function startCountdown(room) {
  if (room.state === 'countdown' || room.state === 'playing') return;
  room.state = 'countdown';
  room.countdownEnd = nowMs() + QUICK_COUNTDOWN * 1000;
  pushRoom(room);
  clearInterval(room.timer);
  room.timer = setInterval(() => {
    if (room.state !== 'countdown') { clearInterval(room.timer); room.timer = null; return; }
    if (nowMs() >= room.countdownEnd) {
      clearInterval(room.timer); room.timer = null;
      if (room.members.length === 0) { room.state = 'idle'; return; }
      startMatch(room);
    } else pushRoom(room);
  }, 500);
}

function pickBotPrimary() {
  const pool = ['rifle', 'rifle', 'rifle', 'rifle', 'shotgun', 'shotgun', 'sniper', 'sniper', 'rpg'];
  return pool[Math.floor(rand() * pool.length)];
}
function pickBotCostume() {
  const pool = ['soldier', 'soldier', 'soldier', 'ksk', 'ksk', 'swat', 'light', 'knight', 'dknight', 'pilot', 'robot'];
  return pool[Math.floor(rand() * pool.length)];
}
function pickBotHeadgear() {
  const r = rand();
  return r < 0.6 ? 'none' : (r < 0.8 ? 'gas' : 'thermal');
}

function startMatch(room) {
  if (room.match) return;
  clearTimeout(room.timer); clearInterval(room.timer); room.timer = null;
  assignTeams(room);
  const usedNames = new Set(room.members.map(s => s.name));
  const botNames = ['Viper', 'Reaper', 'Ghost', 'Falcon', 'Blaze', 'Kodiak', 'Raven', 'Havoc', 'Talon', 'Cobra', 'Onyx', 'Nova', 'Slate', 'Rogue', 'Frost', 'Ember', 'Ranger', 'Bishop', 'Duke', 'Ace'];
  const slots = [];
  for (const s of room.members) slots.push({ id: s.id, name: s.name, team: s.team, bot: false, primary: s.primary, costume: s.costume, headgear: s.headgear });
  for (let team = 0; team < 2; team++) {
    let count = slots.filter(s => s.team === team).length;
    while (count < TEAM_SIZE) {
      let name;
      do { name = botNames[botSeq++ % botNames.length] + (botSeq > botNames.length ? String(10 + (botSeq % 90)) : ''); } while (usedNames.has(name));
      usedNames.add(name);
      slots.push({ id: 'b' + (++botSeq), name, team, bot: true, primary: pickBotPrimary(), costume: pickBotCostume(), headgear: pickBotHeadgear() });
      count++;
    }
  }
  const grid = GRIDS[room.mapId] || GRIDS[MAP_ORDER[0]];
  room.slots = slots;
  room.state = 'playing';
  room.match = new Match({
    mapId: grid.id, grid, slots, seed: (nowMs() % 100000) + 1,
    broadcast: (msg) => { for (const s of room.members) s.send(msg); },
    sendTo: (id, msg) => { const s = sessions.get(id); if (s) s.send(msg); },
  });
  room.lastTick = nowMs();
  let acc = 0;
  const dtStep = 1 / 30;
  room.tickTimer = setInterval(() => {
    const m = room.match;
    if (!m || m.state !== 'playing') return;
    const t = nowMs(); let dt = (t - room.lastTick) / 1000; room.lastTick = t;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    let guard = 0;
    while (acc >= dtStep && guard++ < 8) { m.tick(dtStep); acc -= dtStep; }
    if (m.state === 'ended') onMatchEnded(room);
  }, 16);
  pushRoom(room);
  console.log(`[match] ${room.mode}${room.code ? ' ' + room.code : ''} on ${grid.id}: ${slots.filter(s => !s.bot).length} humans, ${slots.filter(s => s.bot).length} bots`);
}

function onMatchEnded(room) {
  clearInterval(room.tickTimer); room.tickTimer = null;
  room.state = 'ended';
  pushRoom(room);
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    room.timer = null;
    if (room.members.length === 0) { room.state = room.mode === 'quick' ? 'idle' : 'lobby'; room.match = null; return; }
    room.match = null; room.slots = null;
    if (room.mode === 'quick') {
      // next map
      const i = MAP_ORDER.indexOf(room.mapId);
      room.mapId = MAP_ORDER[(i + 1 + Math.floor(rand() * (MAP_ORDER.length - 1))) % MAP_ORDER.length];
      room.state = 'lobby';
      startCountdown(room);
    } else {
      room.state = 'lobby';
      pushRoom(room);
    }
  }, 12000);
}

function stopMatch(room, silent) {
  clearTimeout(room.timer); clearInterval(room.timer); clearInterval(room.tickTimer);
  room.timer = null; room.tickTimer = null;
  room.match = null; room.slots = null; room.countdownEnd = 0;
  // with no members left there is nobody to notify, but the state must still be reset so the room can be reused
  if (!silent || room.members.length === 0) room.state = room.mode === 'quick' ? 'idle' : 'lobby';
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let tries = 0; tries < 50; tries++) {
    let c = ''; for (let i = 0; i < 4; i++) c += chars[Math.floor(rand() * chars.length)];
    if (!rooms.has(c)) return c;
  }
  return 'R' + (rooms.size + 1);
}

// ------------------------------------------------------------------ websocket
const wss = new WebSocketServer({ server, maxPayload: 4096 });

wss.on('connection', (ws) => {
  const session = {
    id: nextSessionId++, ws, name: 'Player', primary: 'rifle', costume: DEFAULT_COSTUME, headgear: DEFAULT_HEADGEAR, room: null, team: 0, joinOrder: 0, alive: true,
    send(obj) { if (ws.readyState === 1) { ws.send(JSON.stringify(obj)); } },
  };
  sessions.set(session.id, session);
  session.send({ t: 'welcome', id: session.id, quickCountdown: QUICK_COUNTDOWN, teamSize: TEAM_SIZE, killTarget: KILL_TARGET, duration: MATCH_DURATION, maps: MAP_ORDER, costumes: COSTUMES, headgears: HEADGEAR });

  ws.on('message', (data) => {
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    handleMessage(session, msg);
  });
  ws.on('close', () => {
    removeFromRoom(session);
    sessions.delete(session.id);
  });
  ws.on('error', () => {});
});

function handleMessage(s, msg) {
  switch (msg.t) {
    case 'hello': {
      s.name = cleanName(msg.name);
      if (msg.costume !== undefined) s.costume = cleanCostume(msg.costume);
      if (msg.headgear !== undefined) s.headgear = cleanHeadgear(msg.headgear);
      s.send({ t: 'helloOk', name: s.name, costume: s.costume, headgear: s.headgear });
      break;
    }
    case 'look': {
      if (msg.costume !== undefined) s.costume = cleanCostume(msg.costume);
      if (msg.headgear !== undefined) s.headgear = cleanHeadgear(msg.headgear);
      const room = s.room;
      if (room && room.state !== 'playing' && room.state !== 'ended') pushRoom(room);
      s.send({ t: 'lookOk', costume: s.costume, headgear: s.headgear });
      break;
    }
    case 'ping': {
      s.send({ t: 'pong', c: msg.c, tm: nowMs() });
      break;
    }
    case 'quick': {
      if (msg.name) s.name = cleanName(msg.name);
      if (msg.costume !== undefined) s.costume = cleanCostume(msg.costume);
      if (msg.headgear !== undefined) s.headgear = cleanHeadgear(msg.headgear);
      if (s.room && s.room.mode === 'quick') { pushRoom(s.room); break; }
      removeFromRoom(s);
      if (!quickRoom) quickRoom = makeQuickRoom();
      // map chosen in the menu applies while the quick room is not yet mid-match
      const wantMap = cleanMap(msg.map);
      if (wantMap && (quickRoom.state === 'idle' || quickRoom.state === 'countdown')) quickRoom.mapId = wantMap;
      if (quickRoom.state === 'idle') quickRoom.mapVotes = {};
      addToRoom(quickRoom, s);
      if (quickRoom.state === 'idle') startCountdown(quickRoom);
      else if (quickRoom.state === 'countdown') {
        // make sure newcomers have at least 3 s to pick a loadout
        quickRoom.countdownEnd = Math.max(quickRoom.countdownEnd, nowMs() + 3000);
        pushRoom(quickRoom);
      }
      break;
    }
    case 'create': {
      removeFromRoom(s);
      s.name = cleanName(msg.name || s.name);
      if (msg.costume !== undefined) s.costume = cleanCostume(msg.costume);
      if (msg.headgear !== undefined) s.headgear = cleanHeadgear(msg.headgear);
      const code = makeCode();
      const room = makeCustomRoom(code, s);
      const wantMap = cleanMap(msg.map); if (wantMap) room.mapId = wantMap;
      rooms.set(code, room);
      addToRoom(room, s);
      s.send({ t: 'roomCode', code });
      break;
    }
    case 'join': {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) { s.send({ t: 'error', msg: 'Room ' + code + ' not found.' }); break; }
      if (s.room === room) { pushRoom(room); break; }
      if (room.state === 'playing' || room.state === 'ended') { s.send({ t: 'error', msg: 'That room is in a match. Try again in a moment.' }); break; }
      if (room.members.length >= TEAM_SIZE * 2) { s.send({ t: 'error', msg: 'That room is full (10 players).' }); break; }
      removeFromRoom(s);
      if (msg.name) s.name = cleanName(msg.name);
      if (msg.costume !== undefined) s.costume = cleanCostume(msg.costume);
      if (msg.headgear !== undefined) s.headgear = cleanHeadgear(msg.headgear);
      addToRoom(room, s);
      break;
    }
    case 'leave': {
      removeFromRoom(s);
      break;
    }
    case 'map': {
      const room = s.room;
      if (!room || room.mode !== 'custom' || room.hostId !== s.id || room.state === 'playing' || !MAP_ORDER.includes(msg.map)) break;
      room.mapId = msg.map; pushRoom(room);
      break;
    }
    case 'primary': {
      // legacy message: every player now carries all six weapons, so this only refreshes the lobby if present
      s.primary = cleanPrimary(msg.primary);
      const room = s.room;
      if (room && room.state !== 'playing' && room.state !== 'ended') pushRoom(room);
      break;
    }
    case 'start': {
      const room = s.room;
      if (!room || room.mode !== 'custom' || room.hostId !== s.id) break;
      if (room.state === 'countdown' || room.state === 'playing') break;
      if (room.members.length === 0) break;
      room.state = 'lobby'; startMatch(room);
      break;
    }
    case 'input': {
      const room = s.room;
      if (room && room.match && room.state === 'playing') room.match.setInput(s.id, msg);
      break;
    }
    default: break;
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Arena Strike server running:  http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) for (const n of nets[name] || []) {
    if (n.family === 'IPv4' && !n.internal) console.log(`  LAN: http://${n.address}:${PORT}`);
  }
});

export { server, startMatch, GRIDS, Match };
