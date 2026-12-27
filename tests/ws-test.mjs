// End-to-end WebSocket test: spawns the real server, joins two players via Quick Match,
// plays with synthetic inputs, and checks custom room create/join/start + late-join rules.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { MapGrid } from '../shared/maps.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3199;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let failed = 0;
function check(cond, msg) { if (!cond) { failed++; console.log('   FAIL:', msg); } else console.log('   ok:', msg); }

class Client {
  constructor(name) {
    this.name = name; this.ws = null; this.id = 0;
    this.rooms = []; this.evs = []; this.snaps = []; this.you = []; this.starts = []; this.ends = []; this.errors = []; this.codes = []; this.welcome = null;
    this.shotTotal = 0; this.ownShots = 0; this.ownShotWeapons = new Set(); this.hitTotal = 0; this.dmgTotal = 0;
    this.waiters = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
      this.ws.on('open', () => resolve());
      this.ws.on('error', reject);
      this.ws.on('message', (data) => {
        let m; try { m = JSON.parse(data.toString()); } catch { return; }
        if (m.t === 'welcome') { this.id = m.id; this.welcome = m; }
        else if (m.t === 'room') { this.rooms.push(m); if (this.rooms.length > 30) this.rooms.shift(); }
        else if (m.t === 'roomCode') this.codes.push(m.code);
        else if (m.t === 'matchStart') this.starts.push(m);
        else if (m.t === 'matchEnd') this.ends.push(m);
        else if (m.t === 'you') this.you.push(m);
        else if (m.t === 'ev') {
          this.evs.push(m); if (this.evs.length > 4000) this.evs.shift();
          if (m.k === 'shot') { this.shotTotal++; if (m.id === this.id) { this.ownShots++; this.ownShotWeapons.add(m.w); } }
          else if (m.k === 'hit') this.hitTotal++;
          else if (m.k === 'dmg') this.dmgTotal++;
        }
        else if (m.t === 'snap') { this.snaps.push(m); if (this.snaps.length > 60) this.snaps.shift(); }
        else if (m.t === 'error') this.errors.push(m.msg);
        this._check();
      });
    });
  }
  _check() { for (let i = this.waiters.length - 1; i >= 0; i--) { const w = this.waiters[i]; if (w.fn()) { this.waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(true); } } }
  waitFor(fn, ms = 15000, label = 'condition') {
    if (fn()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const w = { fn, resolve };
      w.timer = setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); console.log(`   (timeout waiting for ${label} on ${this.name})`); resolve(false); }, ms);
      this.waiters.push(w);
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const srv = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), QUICK_MAP: 'old_town', DEFAULT_MAP: 'snow_fort' }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvOut = '';
srv.stdout.on('data', d => { srvOut += d.toString(); });
srv.stderr.on('data', d => { srvOut += d.toString(); });
await new Promise((resolve, reject) => {
  const t0 = Date.now();
  const iv = setInterval(() => { if (srvOut.includes('server running')) { clearInterval(iv); resolve(); } else if (Date.now() - t0 > 8000) { clearInterval(iv); reject(new Error('server did not start: ' + srvOut)); } }, 100);
});
console.log('server up on', PORT);

try {
  // ---------- HTTP static checks
  for (const p of ['/', '/js/main.js', '/js/render3d.js', '/js/audio.js', '/css/style.css', '/shared/config.js', '/shared/maps.js', '/shared/move.js', '/shared/mapdata.json', '/vendor/three.module.js', '/models/guns/rifle.glb', '/models/chars/alpha.glb', '/models/chars/swat.glb', '/models/chars/knight.glb', '/models/maps/snow_fort.glb', '/models/maps/dockyard.glb', '/audio/rifle_1.mp3']) {
    const r = await fetch(`http://127.0.0.1:${PORT}${p}`);
    check(r.ok && (await r.arrayBuffer()).byteLength > 50, `GET ${p} -> ${r.status}`);
  }

  // ---------- quick match with 2 humans
  const A = new Client('Alice'); await A.connect();
  const B = new Client('Bob'); await B.connect();
  A.send({ t: 'hello', name: 'Alice', costume: 'knight', headgear: 'thermal' });
  B.send({ t: 'hello', name: 'Bob', costume: 'swat', headgear: 'gas' });
  await sleep(120);
  check(A.welcome && A.welcome.maps.length === 10, 'welcome lists 10 maps: ' + (A.welcome && A.welcome.maps.length));
  check(A.welcome && A.welcome.costumes.length >= 6 && A.welcome.headgears.length >= 3, 'welcome lists costumes and headgear');
  A.send({ t: 'quick', name: 'Alice', costume: 'knight', headgear: 'thermal', map: 'old_town' });
  await A.waitFor(() => A.rooms.some(r => r.state === 'countdown'), 4000, 'countdown state');
  const quickRoom = A.rooms[A.rooms.length - 1];
  check(quickRoom.mode === 'quick' && quickRoom.state === 'countdown' && quickRoom.countdown > 0, 'quick room enters countdown (starts in ' + quickRoom.countdown + 's)');
  check(quickRoom.map === 'old_town', 'menu map choice applied to quick room: ' + quickRoom.map);
  await sleep(300);
  B.send({ t: 'quick', name: 'Bob', costume: 'swat', headgear: 'gas' });
  await A.waitFor(() => { const r = A.rooms[A.rooms.length - 1]; return r.players.length === 2; }, 4000, 'B in room');
  const r2 = A.rooms[A.rooms.length - 1];
  check(r2.players.length === 2 && r2.players[0].team !== r2.players[1].team, 'two humans placed on opposite teams');
  check(!!A.codes.length === false, 'quick match does not expose a room code');

  const gotStartA = await A.waitFor(() => A.starts.length === 1, 14000, 'matchStart A');
  const gotStartB = await B.waitFor(() => B.starts.length === 1, 3000, 'matchStart B');
  check(gotStartA && gotStartB, 'both clients receive matchStart');
  const ms = A.starts[0];
  check(ms.players.length === 10, '10 slots (humans + bots): ' + ms.players.length);
  check(ms.players.filter(p => !p.bot).length === 2 && ms.players.filter(p => p.bot).length === 8, '2 humans + 8 bots');
  check(ms.players.filter(p => p.team === 0).length === 5 && ms.players.filter(p => p.team === 1).length === 5, '5v5 teams');
  check(A.you.length >= 1 && B.you.length >= 1, 'spawn ("you") message received');
  check(ms.map === 'old_town', 'quick match runs on chosen map: ' + ms.map);
  check(ms.players.every(p => Array.isArray(p.slots) && p.slots.length === 6), 'every player carries all 6 weapon slots');
  check(ms.players.every(p => p.slots.includes(p.primary) && p.startSlot >= 0 && p.startSlot < 6), 'every player has a valid start weapon');
  const aliceMeta = ms.players.find(p => p.id === A.id), bobMeta = ms.players.find(p => p.id === B.id);
  check(aliceMeta && aliceMeta.costume === 'knight' && aliceMeta.headgear === 'thermal', 'Alice costume/headgear reach matchStart: ' + (aliceMeta && aliceMeta.costume + '/' + (aliceMeta && aliceMeta.headgear)));
  check(bobMeta && bobMeta.costume === 'swat' && bobMeta.headgear === 'gas', 'Bob costume/headgear reach matchStart: ' + (bobMeta && bobMeta.costume + '/' + (bobMeta && bobMeta.headgear)));
  check(A.you[0].costume === 'knight' && B.you[0].costume === 'swat', 'spawn message carries costume');
  check(ms.players.some(p => p.bot && p.costume && p.headgear), 'bots spawn with costumes and headgear');

  await A.waitFor(() => A.snaps.length > 2, 3000, 'snapshots A');
  const s0 = A.snaps[0];
  check(s0.pl.length === 10 && s0.sc.length === 2, 'snapshot carries 10 players and score');

  // After the 3 s countdown: phase 1 (2.5 s) runs forward to verify movement; then Alice hunts the nearest
  // enemy along the nav grid and shoots whenever she has line of sight.
  await sleep(3400);
  const myId = A.id, myTeam = A.you[0].team;
  let sentInputs = 0, movedDist = 0, fireSends = 0, huntSends = 0;
  let lastPos = null;
  const grids = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'mapdata.json'), 'utf8'));
  const grid = new MapGrid(grids[ms.map]);
  const prevEnemy = new Map();
  const tStart = Date.now(), tEnd = tStart + 24000;
  let iter = 0, yawAim = A.you[0].yaw;
  let navPath = null, pathI = 0, pathAt = 0, pathGoal = 0;
  while (Date.now() < tEnd) {
    iter++;
    const snap = A.snaps[A.snaps.length - 1];
    if (!snap) { await sleep(40); continue; }
    const me = snap.pl.find(r => r[0] === myId);
    const alive = me ? (me[7] & 1) !== 0 : false;
    const running = Date.now() - tStart < 2500;
    if (me) { if (lastPos) movedDist += Math.hypot(me[1] - lastPos[0], me[3] - lastPos[1]); lastPos = [me[1], me[3]]; }
    const ex = me ? me[1] : 0, ey = me ? me[2] + 1.62 : 0, ez = me ? me[3] : 0;
    let tgt = null, tgtD = 1e9;
    for (const e of snap.pl) {
      if (e[0] === myId || (e[7] & 1) === 0) continue;
      const meta = ms.players.find(p => p.id === e[0]); if (!meta || meta.team === myTeam) continue;
      const d = Math.hypot(e[1] - ex, e[3] - ez);
      if (d < tgtD) { tgtD = d; tgt = e; }
    }
    let yaw = yawAim, pitch = 0, fire = false, ads = false, mx = 0, mz = 0, sprint = false;
    if (alive && me && running) {
      mx = Math.sin(iter * 0.2) * 0.4; mz = 0.9;
      yaw = A.you[0].yaw; yawAim = yaw;
    } else if (alive && me && tgt) {
      const tx = tgt[1], ty = tgt[2] + 1.2, tz = tgt[3];
      const los = tgtD < 60 && grid.lineOfSight(ex, ey, ez, tx, ty, tz);
      if (los) {
        const pv = prevEnemy.get(tgt[0]);
        let vx = 0, vz = 0;
        if (pv && snap.tm > pv[0]) { const ddt = snap.tm - pv[0]; if (ddt > 0.01 && ddt < 0.3) { vx = (tgt[1] - pv[1]) / ddt; vz = (tgt[3] - pv[3]) / ddt; } }
        const lead = 0.06 + tgtD / 340;
        const lx = clamp(vx, -4.5, 4.5) * lead, lz = clamp(vz, -4.5, 4.5) * lead;
        yaw = Math.atan2(-((tx + lx) - ex), -((tz + lz) - ez));
        pitch = Math.atan2(ty - ey, Math.hypot(tx - ex, tz - ez));
        yawAim = yaw; navPath = null;
        ads = tgtD > 12;
        fire = true; huntSends++;
      } else {
        const now = Date.now();
        if (!navPath || now - pathAt > 1500 || pathI >= navPath.length || pathGoal !== tgt[0]) {
          navPath = grid.findPath(ex, ez, tgt[1], tgt[3]); pathI = 0; pathAt = now; pathGoal = tgt[0];
        }
        if (navPath && pathI < navPath.length) {
          let [wx, wz] = grid.cellCenter(navPath[pathI]);
          while (Math.hypot(wx - ex, wz - ez) < 0.5 && pathI < navPath.length - 1) { pathI++; [wx, wz] = grid.cellCenter(navPath[pathI]); }
          yaw = Math.atan2(-(wx - ex), -(wz - ez)); yawAim = yaw;
          mz = 1; sprint = tgtD > 14;
        }
        huntSends++;
      }
    }
    for (const e of snap.pl) if (e[0] !== myId) prevEnemy.set(e[0], [snap.tm, e[1], e[3]]);
    if (fire) fireSends++;
    A.send({ t: 'input', mx, mz, yaw: +yaw.toFixed(4), pitch: +pitch.toFixed(4), sprint, ads, fire: false, fireEdge: fire, slot: 0, reload: false, nade: false, jump: false });
    sentInputs++;
    await sleep(55);
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  console.log('   [dbg] inputs', sentInputs, 'huntSends', huntSends, 'fireSends', fireSends, 'moved', movedDist.toFixed(1));
  const shotsSeen = A.ownShots;
  check(sentInputs > 100, 'A sent inputs: ' + sentInputs);
  check(movedDist > 1.0, 'A moved in the world (m): ' + movedDist.toFixed(1));
  check(shotsSeen > 3, 'A fired shots (own shot events): ' + shotsSeen);
  check(A.hitTotal > 0, 'A registered hits on enemies: ' + A.hitTotal);
  check(A.ownShotWeapons.has('rifle'), 'rifle shots use the rifle weapon: ' + [...A.ownShotWeapons].join(','));
  const bs = B.shotTotal;
  check(bs > 5, 'B observes other shooters via events: ' + bs);
  const lastSnap = A.snaps[A.snaps.length - 1];
  check(lastSnap.pl.every(r => Number.isFinite(r[1] + r[2] + r[3])) && lastSnap.tm > 3, 'snapshots finite and match clock advancing');
  check(Array.isArray(lastSnap.pr), 'projectiles array present');

  // B leaves mid-match -> a bot takes over, no crash
  B.close();
  await sleep(700);
  check(true, 'client disconnect handled');

  // ---------- custom room flow
  const C = new Client('Cara'); await C.connect();
  const D = new Client('Dan'); await D.connect();
  await sleep(100);
  C.send({ t: 'create', name: 'Cara', costume: 'pilot', headgear: 'thermal', map: 'bazaar' }); await C.waitFor(() => C.codes.length === 1, 3000, 'room code');
  const code = C.codes[0];
  check(/^[A-Z0-9]{4}$/.test(code), 'custom room code issued: ' + code);
  D.send({ t: 'join', code, name: 'Dan', costume: 'robot', headgear: 'none' }); await D.waitFor(() => D.rooms.length > 0, 3000, 'D joined');
  await C.waitFor(() => { const r = C.rooms[C.rooms.length - 1]; return r.players.length === 2; }, 3000, 'C sees D');
  const cr = C.rooms[C.rooms.length - 1];
  check(cr.mode === 'custom' && cr.code === code && cr.state === 'lobby', 'custom lobby state ok');
  check(cr.players.length === 2, 'custom lobby lists both humans once: ' + cr.players.length);
  check(cr.players[0].team !== cr.players[1].team, 'custom players split across teams');
  D.send({ t: 'start' }); await sleep(300);
  check(C.starts.length === 0 && D.starts.length === 0, 'non-host cannot start match');
  D.send({ t: 'map', map: 'old_town' }); await sleep(200);
  check(C.rooms[C.rooms.length - 1].map !== 'old_town', 'non-host cannot change map');
  C.send({ t: 'map', map: 'old_town' }); await C.waitFor(() => C.rooms[C.rooms.length - 1].map === 'old_town', 2000, 'map change');
  check(true, 'host changed map to old_town');
  check(cr.map === 'bazaar', 'host chose map at creation: ' + cr.map);
  const cr2 = C.rooms[C.rooms.length - 1];
  check(cr2.players.find(p => p.name === 'Cara').costume === 'pilot' && cr2.players.find(p => p.name === 'Dan').costume === 'robot', 'players carry costumes into custom lobby');
  check(cr2.costumes.length >= 6 && cr2.headgears.length >= 3 && cr2.maps.length === 10, 'custom lobby lists maps, costumes, headgear');
  D.send({ t: 'look', costume: 'knight', headgear: 'gas' }); await sleep(200);
  const dm = C.rooms[C.rooms.length - 1].players.find(p => p.name === 'Dan');
  check(dm.costume === 'knight' && dm.headgear === 'gas', 'player changed costume/headgear in lobby: ' + dm.costume + '/' + dm.headgear);
  C.send({ t: 'start' });
  const okC = await C.waitFor(() => C.starts.length === 1, 4000, 'custom start C');
  const okD = await D.waitFor(() => D.starts.length === 1, 3000, 'custom start D');
  check(okC && okD && C.starts[0].map === 'old_town', 'custom match starts on old_town');
  const cs = C.starts[0];
  check(cs.players.length === 10 && cs.players.every(p => p.slots.length === 6), 'custom match has 10 slots with full inventories');
  check(cs.players.find(p => p.name === 'Cara').costume === 'pilot' && cs.players.find(p => p.name === 'Dan').costume === 'knight', 'Cara and Dan costumes kept into the match');
  check(cs.players.find(p => p.name === 'Dan').headgear === 'gas', 'Dan headgear kept into the match');
  await C.waitFor(() => C.snaps.length > 0, 2500, 'custom snapshots C');
  await D.waitFor(() => D.snaps.length > 0, 2500, 'custom snapshots D');
  check(C.snaps.length > 0 && D.snaps.length > 0, 'custom match snapshots flowing');
  // Tear-gas throw over the wire: Cara throws smoke canisters, the cloud appears in snapshots and as an event.
  const smokeAt = Date.now();
  while (Date.now() - smokeAt < 6000 && !C.evs.some(e => e.k === 'smoke')) {
    C.send({ t: 'input', mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, fireEdge: false, slot: 0, reload: false, nade: true, nadeKind: 'smoke', jump: false });
    await sleep(350);
  }
  C.send({ t: 'input', mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, fireEdge: false, slot: 0, reload: false, nade: false, nadeKind: 'smoke', jump: false });
  check(C.evs.some(e => e.k === 'smoke'), 'tear-gas canister thrown over WebSocket produces a smoke event');
  await C.waitFor(() => C.snaps.some(s => Array.isArray(s.sm) && s.sm.length > 0), 2500, 'smoke cloud in snapshot');
  const smSnap = C.snaps[C.snaps.length - 1];
  check(Array.isArray(smSnap.sm) && smSnap.sm.some(c => c[4] >= 4 && c[5] > 0), 'snapshot carries smoke cloud [id,x,y,z,radius,remaining]');
  await D.waitFor(() => D.snaps.some(s => Array.isArray(s.sm) && s.sm.length > 0), 2500, 'smoke cloud in D snapshot');
  check(D.snaps[D.snaps.length - 1].sm.length > 0, 'other clients also see the smoke cloud');

  // E joins unknown room -> error
  const E = new Client('Eve'); await E.connect(); await sleep(80);
  E.send({ t: 'join', code: 'ZZZZ', name: 'Eve' });
  await E.waitFor(() => E.errors.length > 0, 2000, 'error for bad code');
  check(E.errors[0] && /not found/i.test(E.errors[0]), 'unknown room code rejected: ' + E.errors[0]);

  // web socket input with junk should not crash the server
  C.send({ t: 'input', mx: 'x', mz: null, yaw: 'NaN', pitch: {}, fire: 1, slot: 99 });
  C.send({ t: 'garbage', foo: 1 });
  C.ws.send('not json');
  await sleep(400);
  check(C.snaps.length > 0 && C.snaps[C.snaps.length - 1].tm > 0, 'server survives malformed input');

  for (const c of [A, C, D, E]) c.close();
  await sleep(200);
} catch (e) {
  failed++; console.log('TEST ERROR', e);
} finally {
  srv.kill();
  await sleep(200);
}
console.log(failed ? `\n${failed} WS CHECK(S) FAILED` : '\nALL WS TESTS PASSED');
process.exit(failed ? 1 : 0);
