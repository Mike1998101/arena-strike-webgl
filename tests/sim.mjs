// Headless bot-vs-bot matches on every map + a human-input smoke test. No server needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MapGrid } from '../shared/maps.js';
import { Match } from '../server/game/match.js';
import { TEAM_SIZE, MAP_ORDER, KILL_TARGET, MATCH_DURATION, PRIMARY_IDS, WEAPONS } from '../shared/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mapdata = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'mapdata.json'), 'utf8'));
const DT = 1 / 30;

function runBotMatch(mapId, opts = {}) {
  const grid = new MapGrid(mapdata[mapId]);
  const slots = [];
  const prim = ['rifle', 'rifle', 'shotgun', 'shotgun', 'sniper', 'rpg', 'rifle', 'shotgun', 'shotgun', 'sniper'];
  for (let t = 0; t < 2; t++) for (let i = 0; i < TEAM_SIZE; i++) {
    const human = opts.human && t === 0 && i === 0;
    slots.push({ id: human ? 1 : 'b' + (t * 10 + i + 1), name: (t ? 'B' : 'A') + i, team: t, bot: !human, primary: prim[t * 5 + i] });
  }
  const events = [];
  let ended = null;
  const m = new Match({
    mapId, grid, slots, seed: 42,
    broadcast: (msg) => { if (msg.t === 'ev' || msg.t === 'matchEnd') events.push(msg); else if (msg.t === 'matchStart') events.push(msg); if (msg.t === 'matchEnd') ended = msg; },
    sendTo: () => {},
  });
  let firstHumanKill = 0;
  let steps = 0;
  const maxSteps = Math.ceil((MATCH_DURATION + 5) / DT);
  const stats = { shots: 0, hits: 0, kills: 0, explosions: 0, melee: 0, throws: 0, bounces: 0, rockets: 0, reloads: 0, nan: 0 };
  // human input script: stand still, aim at nearest enemy every tick and fire in bursts while turning
  const human = m.byId.get(1);
  while (!ended && steps < maxSteps) {
    m.tick(DT); steps++;
    for (const e of events.splice(0)) {
      if (e.t === 'matchEnd') { ended = e; break; }
      if (e.k === 'shot') stats.shots++;
      else if (e.k === 'hit') stats.hits++;
      else if (e.k === 'kill') { stats.kills++; if (e.killer === 1) firstHumanKill++; }
      else if (e.k === 'explode') stats.explosions++;
      else if (e.k === 'melee') stats.melee++;
      else if (e.k === 'throw') stats.throws++;
      else if (e.k === 'bounce') stats.bounces++;
      else if (e.k === 'rpg') stats.rockets++;
      else if (e.k === 'reload') stats.reloads++;
    }
    for (const p of m.players) {
      if (!Number.isFinite(p.x + p.y + p.z + p.yaw + p.pitch)) stats.nan++;
      if (p.x < grid.minX || p.x > grid.maxX || p.z < grid.minZ || p.z > grid.maxZ || p.y < -6 || p.y > 12) stats.nan++;
    }
    if (opts.human && human && human.alive) {
      if (m.time > m.countdownEnd) {
        // aim at nearest enemy and walk forward slowly
        let best = null, bd = 1e9;
        for (const q of m.players) if (q.alive && q.team !== human.team) { const d = Math.hypot(q.x - human.x, q.z - human.z); if (d < bd) { bd = d; best = q; } }
        if (best) {
          const yaw = Math.atan2(-(best.x - human.x), -(best.z - human.z));
          const pitch = Math.atan2((best.y + 1.2) - (human.y + 1.62), bd);
          const tick = steps % 60;
          m.setInput(1, {
            mx: Math.sin(steps * 0.05) * 0.6, mz: tick < 20 ? 1 : 0, yaw, pitch,
            fire: tick > 10 && tick < 25, fireEdge: (steps % 5) === 0, sprint: tick < 20, ads: false,
            jump: (steps % 180) === 0, reload: false, nade: (steps % 400) === 0, slot: 0,
          });
        }
      }
    }
  }
  const sumKills = m.players.reduce((a, p) => a + p.kills, 0);
  const scoreSum = m.scores[0] + m.scores[1];
  return { m, ended, stats, sumKills, scoreSum, steps, firstHumanKill };
}

let failed = 0;
function check(cond, msg) { if (!cond) { failed++; console.log('   FAIL:', msg); } }

for (const mapId of MAP_ORDER) {
  const t0 = Date.now();
  const r = runBotMatch(mapId, { human: mapId === 'snow_fort' });
  const { m, ended, stats } = r;
  console.log(`== ${mapId}: ended=${!!ended} reason=${ended && ended.reason} scores=${m.scores.join('-')} time=${m.time.toFixed(0)}s ` +
    `shots=${stats.shots} hits=${stats.hits} kills=${stats.kills} explosions=${stats.explosions} rockets=${stats.rockets} throws=${stats.throws} melee=${stats.melee} reloads=${stats.reloads} wall=${Date.now() - t0}ms`);
  console.log('   players: ' + m.players.map(p => `${p.name}:${p.kills}/${p.deaths}`).join(' '));
  if (ended) {
    check(ended.players.length === TEAM_SIZE * 2, 'matchEnd lists all players');
    check(ended.scores[0] === m.scores[0] && ended.scores[1] === m.scores[1], 'matchEnd scores match');
    check(r.sumKills === r.scoreSum, `kills (${r.sumKills}) == scores (${r.scoreSum}) (suicides aside)`);
    if (ended.reason === 'score') check(Math.max(...ended.scores) >= KILL_TARGET, 'score end reached kill target');
    else check(ended.reason === 'time', 'end reason');
    check(ended.winner === (m.scores[0] === m.scores[1] ? -1 : (m.scores[0] > m.scores[1] ? 0 : 1)), 'winner matches score');
  }
  check(stats.nan === 0, 'no NaN / out-of-bounds positions: ' + stats.nan);
  check(stats.shots > 150, 'bots fired plenty of shots: ' + stats.shots);
  check(stats.kills >= 12, 'bots got kills: ' + stats.kills);
  if (mapId === 'snow_fort') check(r.firstHumanKill >= 0 && r.ended, 'human input match completed');
}

// weapon sanity: every primary has a model + stats; mag sizes positive
for (const id of [...PRIMARY_IDS, 'pistol', 'knife', 'grenade']) {
  const w = WEAPONS[id];
  check(!!w, 'weapon exists ' + id);
  check(w && w.mag >= 1 && w.rpm > 0, 'weapon stats sane ' + id);
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL SIM TESTS PASSED');
process.exit(failed ? 1 : 0);
