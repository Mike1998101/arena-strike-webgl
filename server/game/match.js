// Authoritative Team Deathmatch simulation (30 Hz). Runs on the Node server.
import {
  WEAPONS, PLAYER, TEAMS, KILL_TARGET, MATCH_DURATION, RESPAWN_TIME, DEFAULT_NADES, DEFAULT_SMOKES, TICK_RATE, weaponSlots,
  PRIMARY_IDS, PISTOL_SLOT, COSTUMES, HEADGEAR, DEFAULT_COSTUME, DEFAULT_HEADGEAR,
} from '../../shared/config.js';
import { movePlayer, rayAABB } from '../../shared/move.js';
import { BotBrain } from './bot.js';

const rnd = Math.random;
const wrap = (a) => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

export class Match {
  /**
   * @param {object} cfg {mapId, grid, slots:[{id,name,team,bot,primary}], broadcast(msg), sendTo(id,msg), seed}
   */
  constructor(cfg) {
    this.mapId = cfg.mapId;
    this.grid = cfg.grid;
    this.players = [];
    this.byId = new Map();
    this.time = 0;
    this.state = 'playing';
    this.scores = [0, 0];
    this.projectiles = [];
    this.nextProjId = 1;
    this.smokeClouds = [];
    this.nextSmokeId = 1;
    this.events = [];
    this.killFeed = [];
    this.rngSeed = cfg.seed || 1;
    this.countdownEnd = 3.0;     // short 3-2-1 before movement/fire unlocks
    this._snapAcc = 0;
    this._broadcast = cfg.broadcast;
    this._sendTo = cfg.sendTo;
    this.grid._prev = null; this.grid._stamp = null; this.grid._gen = 0;

    for (const s of cfg.slots) {
      const p = this.makePlayer(s);
      this.players.push(p); this.byId.set(p.id, p);
      if (!p.bot) cfg.sendTo(p.id, { t: 'you', x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r3(p.yaw), team: p.team, primary: p.slots[p.cur], slot: p.startSlot, countdown: this.countdownEnd, map: this.mapId, costume: p.costume, headgear: p.headgear });
    }
    // broadcast start info
    this._broadcast({
      t: 'matchStart', map: this.mapId, time: Date.now(),
      duration: MATCH_DURATION, killTarget: KILL_TARGET, killTargetDuration: MATCH_DURATION, countdown: this.countdownEnd,
      players: this.players.map(p => ({ id: p.id, name: p.name, team: p.team, bot: p.bot, primary: p.slots[p.startSlot], startSlot: p.startSlot, slots: p.slots, costume: p.costume, headgear: p.headgear })),
    });
  }

  makePlayer(s) {
    const slots = weaponSlots();
    let startSlot = Number.isInteger(s.startSlot) ? s.startSlot : PRIMARY_IDS.indexOf(s.primary);
    if (!(startSlot >= 0 && startSlot < slots.length)) startSlot = 0;
    const costume = COSTUMES.some(c => c.id === s.costume) ? s.costume : DEFAULT_COSTUME;
    const headgear = HEADGEAR.some(h => h.id === s.headgear) ? s.headgear : DEFAULT_HEADGEAR;
    const p = {
      id: s.id, name: s.name, team: s.team, bot: !!s.bot, slots, startSlot, costume, headgear,
      x: 0, y: 0, z: 0, vy: 0, grounded: true, yaw: 0, pitch: 0,
      hp: PLAYER.maxHp, alive: true, respawnAt: 0,
      cur: startSlot, ammo: {}, reserve: {}, nades: DEFAULT_NADES, smokes: DEFAULT_SMOKES,
      reloadEnd: 0, nextFire: 0, nextNade: 0, queuedFire: 0, lastShot: -10, lastHurt: -10,
      inp: { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, ads: false, fireHeld: false, jump: 0, reload: false, nade: false, nadeKind: 'frag', slot: startSlot },
      inputAt: 0, kills: 0, deaths: 0, headshots: 0, nadeKills: 0, streak: 0, bestStreak: 0,
      brain: null, lastSeen: 0,
    };
    for (const id of slots) { p.ammo[id] = WEAPONS[id].mag; p.reserve[id] = WEAPONS[id].reserve; }
    if (p.bot) p.brain = new BotBrain(p, rnd);
    this.spawnAt(p, true);
    return p;
  }

  spawnAt(p, initial) {
    const sp = this.grid.spawns[TEAMS[p.team].key];
    let best = sp[Math.floor(rnd() * sp.length)], bestScore = -1;
    // pick a spawn point far from living enemies
    for (let i = 0; i < 6; i++) {
      const c = sp[Math.floor(rnd() * sp.length)];
      let minD = 1e9;
      for (const e of this.players) {
        if (e.id === p.id || !e.alive || e.team === p.team) continue;
        const d = Math.hypot(e.x - c[0], e.z - c[2]);
        if (d < minD) minD = d;
      }
      const score = (minD === 1e9 ? 100 : minD) + rnd() * 4;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    p.x = best[0]; p.y = best[1]; p.z = best[2]; p.vy = 0; p.grounded = true;
    // mapdata stores spawn yaws with forward = (sin yaw, cos yaw); the game uses forward = (-sin yaw, -cos yaw)
    p.yaw = wrap((best[3] || 0) + Math.PI); p.pitch = 0;
    p.hp = PLAYER.maxHp; p.alive = true;
    for (const id of p.slots) { p.ammo[id] = WEAPONS[id].mag; p.reserve[id] = WEAPONS[id].reserve; }
    p.cur = p.startSlot; p.reloadEnd = 0; p.nextFire = 0; p.queuedFire = 0; p.nades = DEFAULT_NADES; p.smokes = DEFAULT_SMOKES; p.streak = 0;
    p.inp.slot = p.startSlot; p.inp.fireHeld = false; p.inp.jump = 0; p.inp.reload = false; p.inp.nade = false; p.inp.nadeKind = 'frag';
    p.inp.yaw = p.yaw; p.inp.pitch = 0;
    if (p.brain) p.brain.onRespawn();
    if (!initial) this.emit({ t: 'ev', k: 'respawn', id: p.id, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r3(p.yaw) });
  }

  weaponOf(p, slot) { return WEAPONS[p.slots[slot]]; }
  currentWeapon(p) { return WEAPONS[p.slots[p.cur]]; }

  emit(ev) { this._broadcast(ev); }
  sendTo(id, msg) { this._sendTo(id, msg); }

  /** Called by the room when a client sends an input message. */
  setInput(id, msg) {
    const p = this.byId.get(id);
    if (!p || p.bot) return;
    const inp = p.inp, now = this.time;
    inp.mx = Math.max(-1, Math.min(1, +msg.mx || 0));
    inp.mz = Math.max(-1, Math.min(1, +msg.mz || 0));
    const yaw = +msg.yaw;
    if (Number.isFinite(yaw)) { inp.yaw = yaw; p.yaw = wrap(yaw); }
    const pitch = +msg.pitch;
    if (Number.isFinite(pitch)) { inp.pitch = Math.max(-1.5, Math.min(1.5, pitch)); p.pitch = inp.pitch; }
    inp.sprint = !!msg.sprint; inp.ads = !!msg.ads; inp.fireHeld = !!msg.fire;
    if (msg.jump) inp.jump = 1;
    if (msg.reload) inp.reload = true;
    if (msg.nade) { inp.nade = true; inp.nadeKind = msg.nadeKind === 'smoke' ? 'smoke' : 'frag'; }
    if (msg.fireEdge) p.queuedFire = now + 0.3;
    if (Number.isInteger(msg.slot)) inp.slot = Math.max(0, Math.min(p.slots.length - 1, msg.slot));
    p.inputAt = now;
  }

  /** Line of sight including tear-gas / smoke clouds. Observers wearing thermal optics see straight through. */
  canSee(observer, ax, ay, az, bx, by, bz) {
    if (!this.grid.lineOfSight(ax, ay, az, bx, by, bz)) return false;
    const hg = HEADGEAR.find(h => h.id === (observer && observer.headgear));
    if (hg && hg.seesSmoke) return true;
    return !this.smokeBlocks(ax, ay, az, bx, by, bz);
  }

  smokeBlocks(ax, ay, az, bx, by, bz) {
    if (!this.smokeClouds.length) return false;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len2 = dx * dx + dy * dy + dz * dz || 1e-6;
    for (const c of this.smokeClouds) {
      const cx = c.x, cy = c.y + 0.9, cz = c.z;
      let t = ((cx - ax) * dx + (cy - ay) * dy + (cz - az) * dz) / len2;
      t = t < 0 ? 0 : (t > 1 ? 1 : t);
      const d = Math.hypot(cx - (ax + dx * t), cy - (ay + dy * t), cz - (az + dz * t));
      if (d < c.r * 0.92) return true;
    }
    return false;
  }

  /** Replace a disconnected human with a bot that keeps playing their character. */
  takeOver(id) {
    const p = this.byId.get(id);
    if (!p || p.bot) return;
    p.bot = true;
    p.brain = new BotBrain(p, rnd);
    p.brain.targetId = 0;
    p.brain.path = null;
  }

  startReload(p, now) {
    const w = this.currentWeapon(p);
    if (w.slot === 'melee' || w.slot === 'throw') return;
    if (now < p.reloadEnd) return;
    if (p.ammo[w.id] >= w.mag) return;
    if ((p.reserve[w.id] ?? 0) <= 0) return;
    p.reloadEnd = now + w.reload;
    p.nextFire = Math.max(p.nextFire, p.reloadEnd);
    this.emit({ t: 'ev', k: 'reload', id: p.id, w: w.id, dur: w.reload });
  }

  switchSlot(p, slot, now, silent) {
    if (slot === p.cur || slot < 0 || slot >= p.slots.length) return;
    p.cur = slot; p.reloadEnd = 0; p.queuedFire = 0;
    p.nextFire = now + 0.32;
    p.inp.slot = slot;
    if (!silent) this.emit({ t: 'ev', k: 'switch', id: p.id, s: slot });
  }

  tick(dt) {
    if (this.state !== 'playing') return;
    this.time += dt;
    const now = this.time;
    if (now >= MATCH_DURATION) { this.endMatch('time'); return; }
    const unlocked = now >= this.countdownEnd;

    for (const p of this.players) {
      const inp = p.inp;
      if (!p.alive) {
        if (now >= p.respawnAt) this.spawnAt(p, false);
        continue;
      }
      if (p.bot) p.brain.think(this, dt);
      // desired slot (refuse switching to an empty primary with no reserve ammo)
      if (inp.slot !== p.cur && now >= p.nextFire) {
        const wantId = p.slots[inp.slot], wantW = WEAPONS[wantId];
        const usable = wantW && (wantW.slot === 'primary' ? (p.ammo[wantId] > 0 || (p.reserve[wantId] ?? 0) > 0) : true);
        if (usable) this.switchSlot(p, inp.slot, now, false);
      }
      // movement
      const mInp = {
        mx: unlocked ? inp.mx : 0, mz: unlocked ? inp.mz : 0, sprint: inp.sprint, ads: inp.ads,
        jump: unlocked && inp.jump ? 1 : 0,
      };
      inp.jump = 0;
      const res = movePlayer(this.grid, p, dt, mInp);
      p.speedFactor = res.speed / PLAYER.speed;
      p.moving = res.speed > 0.6;
      const w = this.currentWeapon(p);

      // reload completion
      if (p.reloadEnd > 0 && now >= p.reloadEnd) {
        const need = w.mag - p.ammo[w.id];
        const take = Math.min(need, p.reserve[w.id] ?? 0);
        p.ammo[w.id] += take;
        if (Number.isFinite(p.reserve[w.id])) p.reserve[w.id] -= take;
        p.reloadEnd = 0;
      }
      // reload start
      if (inp.reload) { inp.reload = false; if (p.reloadEnd <= 0) this.startReload(p, now); }

      // grenade / tear-gas throw (inp.nade is a one-shot edge; inp.nadeKind picks the canister)
      if (inp.nade) {
        inp.nade = false;
        const kind = inp.nadeKind === 'smoke' ? 'smoke' : 'frag';
        const left = kind === 'smoke' ? p.smokes : p.nades;
        if (unlocked && now >= p.nextNade && left > 0 && w.id !== 'knife' && !p.reloadEnd) {
          this.throwGrenade(p, now, kind);
          if (kind === 'smoke') p.smokes--; else p.nades--;
          p.nextNade = now + 1.0;
        }
      }

      // firing
      if (!unlocked) { inp.fireHeld = false; continue; }
      const wantFire = w.auto ? (inp.fireHeld || p.queuedFire > now) : (p.queuedFire > now || (p.bot && inp.fireHeld));
      if (wantFire && now >= p.nextFire && p.reloadEnd <= 0) {
        if (w.auto || !p.bot) p.queuedFire = 0;
        if (w.melee) {
          this.meleeAttack(p, now);
        } else if (p.ammo[w.id] <= 0) {
          if ((p.reserve[w.id] ?? 0) > 0) this.startReload(p, now);
          else if (p.cur !== PISTOL_SLOT) this.switchSlot(p, PISTOL_SLOT, now, false);
        } else if (w.projectile === 'rocket') {
          this.fireRocket(p, now);
        } else {
          this.fireBullets(p, w, now);
        }
      }
    }

    this.updateProjectiles(dt, now);
    if (this.smokeClouds.length) this.smokeClouds = this.smokeClouds.filter(c => c.end > now);
    this.cleanupInputs();

    // snapshots
    this._snapAcc += dt;
    const snapEvery = 1 / 20;
    if (this._snapAcc >= snapEvery) {
      this._snapAcc = 0;
      this.sendSnapshot(now);
    }
  }

  cleanupInputs() { /* placeholders for future per-input history */ }

  // ---------------------------------------------------------------- weapons
  fireBullets(p, w, now) {
    p.ammo[w.id]--;
    p.nextFire = now + 60 / w.rpm;
    p.lastShot = now;
    const eye = [p.x, p.y + PLAYER.eye, p.z];
    const yaw = p.yaw, pitch = p.pitch;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwd = [-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp];
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const up = [Math.sin(yaw) * sp, cp, Math.cos(yaw) * sp];
    const spreadBase = p.inp.ads ? w.adsSpread : (p.moving ? w.spread + w.moveSpread : w.spread);
    let totalDmg = 0, anyHead = false, hitPid = 0, firstEnd = null, wallAll = true;
    const hits = new Map();
    for (let i = 0; i < w.pellets; i++) {
      // gaussian-ish spread
      const a = (rnd() + rnd() + rnd() - 1.5) / 1.5 * spreadBase;
      const b = (rnd() + rnd() + rnd() - 1.5) / 1.5 * spreadBase;
      let dx = fwd[0] + right[0] * a + up[0] * b, dy = fwd[1] + right[1] * a + up[1] * b, dz = fwd[2] + right[2] * a + up[2] * b;
      const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
      const wall = this.grid.raycast(eye[0], eye[1], eye[2], dx, dy, dz, w.range, 0.15);
      let maxT = wall ? wall.t : w.range;
      // nearest player hit
      let bestT = maxT, bestP = null, bestHead = false;
      for (const q of this.players) {
        if (!q.alive || q.team === p.team) continue;
        // quick reject
        const qx = q.x - eye[0], qz = q.z - eye[2];
        const along = qx * dx + qz * dz;
        if (along < -1.5 || along > bestT + 1.5) continue;
        // body box (slightly narrower than shoulders)
        const bx = q.x, bz = q.z, by = q.y;
        const tb = rayAABB(eye[0], eye[1], eye[2], dx, dy, dz, bx - 0.36, by, bz - 0.36, bx + 0.36, by + 1.42, bz + 0.36);
        const th = rayAABB(eye[0], eye[1], eye[2], dx, dy, dz, bx - 0.24, by + 1.42, bz - 0.24, bx + 0.24, by + 1.86, bz + 0.24);
        let tHit = -1, head = false;
        if (th >= 0 && (tb < 0 || th < tb)) { tHit = th; head = true; } else if (tb >= 0) { tHit = tb; }
        if (tHit >= 0 && tHit < bestT) { bestT = tHit; bestP = q; bestHead = head; }
      }
      if (bestP) {
        let dmg = w.dmg * (bestHead ? w.headMult : 1);
        if (w.falloff) dmg *= Math.max(0.3, 1 - bestT / w.range);
        dmg = Math.max(1, Math.round(dmg));
        totalDmg += dmg; anyHead = anyHead || bestHead; hitPid = bestP.id;
        hits.set(bestP, (hits.get(bestP) || 0) + dmg);
        if (i === 0 || !firstEnd) firstEnd = [eye[0] + dx * bestT, eye[1] + dy * bestT, eye[2] + dz * bestT];
        wallAll = false;
      } else if (wall && i === 0) {
        firstEnd = [wall.x, wall.y, wall.z];
      }
    }
    if (wallAll && !firstEnd) {
      firstEnd = [eye[0] + fwd[0] * Math.min(w.range, 60), eye[1] + fwd[1] * Math.min(w.range, 60), eye[2] + fwd[2] * Math.min(w.range, 60)];
    }
    if (!firstEnd) firstEnd = [eye[0], eye[1], eye[2]];
    this.emit({
      t: 'ev', k: 'shot', id: p.id, w: w.id, o: [r2(eye[0]), r2(eye[1]), r2(eye[2])],
      e: [r2(firstEnd[0]), r2(firstEnd[1]), r2(firstEnd[2])], hit: hitPid, head: anyHead, wall: wallAll,
    });
    for (const [q, dmg] of hits) {
      this.applyDamage(q, p, dmg, w.id, anyHead && q === this.byId.get(hitPid), false);
    }
    // out of ammo -> auto reload (if reserve) or fall back to pistol
    if (p.ammo[w.id] <= 0) {
      if ((p.reserve[w.id] ?? 0) > 0) this.startReload(p, now);
      else if (p.cur !== PISTOL_SLOT) this.switchSlot(p, PISTOL_SLOT, now, false);
    }
  }

  meleeAttack(p, now) {
    const w = this.currentWeapon(p);
    p.nextFire = now + 60 / w.rpm;
    p.lastShot = now;
    const eye = [p.x, p.y + PLAYER.eye, p.z];
    const yaw = p.yaw, pitch = p.pitch, cp = Math.cos(pitch);
    const fwd = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    this.emit({ t: 'ev', k: 'melee', id: p.id, s: 1 });
    let hitAny = false;
    for (const q of this.players) {
      if (!q.alive || q.team === p.team || q === p) continue;
      const dx = q.x - p.x, dy = (q.y + 1.1) - (p.y + 1.2), dz = q.z - p.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > w.range + 0.4) continue;
      const dot = (dx * fwd[0] + dy * fwd[1] + dz * fwd[2]) / (dist || 1);
      if (dot < Math.cos(w.arc) && dist > 1.0) continue;
      // facing bonus: target facing away from attacker
      const qf = [-Math.sin(q.yaw), -Math.cos(q.yaw)];
      const toAtt = [p.x - q.x, p.z - q.z]; const tl = Math.hypot(toAtt[0], toAtt[1]) || 1;
      const facingAway = (qf[0] * toAtt[0] + qf[1] * toAtt[1]) / tl > 0.3;
      const dmg = Math.round(w.dmg * (facingAway ? 1.8 : 1));
      hitAny = true;
      this.applyDamage(q, p, dmg, w.id, facingAway, false);
    }
    if (!hitAny) {
      // whoosh only
    }
  }

  fireRocket(p, now) {
    const w = this.currentWeapon(p);
    p.ammo[w.id]--;
    p.nextFire = now + 60 / w.rpm;
    p.lastShot = now;
    const yaw = p.yaw, pitch = p.pitch, cp = Math.cos(pitch);
    const dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
    const o = [p.x + dx * 0.7, p.y + PLAYER.eye + dy * 0.5 - 0.1, p.z + dz * 0.7];
    this.projectiles.push({
      id: this.nextProjId++, kind: 'rocket', owner: p.id, team: p.team,
      x: o[0], y: o[1], z: o[2], vx: dx * 42, vy: dy * 42, vz: dz * 42, fuse: 5.0, life: 0,
      aoe: w.aoe, age: 0, soundAt: now,
    });
    this.emit({ t: 'ev', k: 'rpg', id: p.id, o: [r2(o[0]), r2(o[1]), r2(o[2])], d: [r3(dx), r3(dy), r3(dz)] });
    if (p.ammo[w.id] <= 0) {
      if ((p.reserve[w.id] ?? 0) > 0) this.startReload(p, now);
      else this.switchSlot(p, PISTOL_SLOT, now, false);
    }
  }

  throwGrenade(p, now, kind = 'frag') {
    const yaw = p.yaw, pitch = Math.max(-1.2, Math.min(1.3, p.pitch + 0.16));
    const cp = Math.cos(pitch);
    const dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
    const spec = kind === 'smoke' ? WEAPONS.smoke : WEAPONS.grenade;
    const sp = spec.throwSpeed;
    const o = [p.x + dx * 0.45, p.y + PLAYER.eye + dy * 0.3, p.z + dz * 0.45];
    this.projectiles.push({
      id: this.nextProjId++, kind, owner: p.id, team: p.team,
      x: o[0], y: o[1], z: o[2], vx: dx * sp + 0, vy: dy * sp + 2.2, vz: dz * sp + 0,
      fuse: spec.fuse, life: 0, aoe: spec.aoe || null, age: 0, rest: false,
    });
    this.emit({ t: 'ev', k: 'throw', id: p.id, kind, o: [r2(o[0]), r2(o[1]), r2(o[2])] });
  }

  deploySmoke(pr, now) {
    const c = {
      id: this.nextSmokeId++, owner: pr.owner, team: pr.team,
      x: pr.x, y: pr.y, z: pr.z, r: WEAPONS.smoke.radius, born: now, end: now + WEAPONS.smoke.duration,
    };
    this.smokeClouds.push(c);
    if (this.smokeClouds.length > 10) this.smokeClouds.shift();
    this.emit({ t: 'ev', k: 'smoke', id: c.id, x: r2(c.x), y: r2(c.y), z: r2(c.z), r: c.r, dur: WEAPONS.smoke.duration });
  }

  updateProjectiles(dt, now) {
    const grid = this.grid;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      let exploded = false;
      const isG = pr.kind === 'grenade' || pr.kind === 'smoke';
      const sub = 2, sdt = dt / sub;
      for (let s = 0; s < sub && !exploded; s++) {
        if (!pr.rest) {
          if (isG) pr.vy -= 15 * sdt;
          let nx = pr.x + pr.vx * sdt, ny = pr.y + pr.vy * sdt, nz = pr.z + pr.vz * sdt;
          // ground / floor collision
          const f = grid.floorAt(nx, nz);
          if (!Number.isFinite(f)) { exploded = true; break; }
          if (ny <= f + 0.09) {
            if (isG) {
              if (pr.vy < -2.2) this.emit({ t: 'ev', k: 'bounce', x: r2(nx), y: r2(f), z: r2(nz), v: r2(Math.min(1, -pr.vy / 12)) });
              ny = f + 0.09; pr.vy = -pr.vy * 0.36;
              if (pr.vy < 1.1) pr.vy = 0;
              pr.vx *= 0.55; pr.vz *= 0.55;
              if (Math.abs(pr.vx) + Math.abs(pr.vz) + pr.vy < 0.35) pr.rest = true;
            } else { exploded = true; nx = pr.x; ny = Math.max(f + 0.05, pr.y); nz = pr.z; }
          }
          // wall collision (blocked cell at the grenade's height)
          if (!exploded) {
            const [rr, cc] = grid.cellOf(nx, nz);
            if (!grid.inside(rr, cc)) { exploded = true; }
            else {
              const cf = grid.floor[rr * grid.cols + cc];
              if (grid.blocked[rr * grid.cols + cc] && ny > cf + 0.05 && ny < cf + 2.45) {
                if (isG) {
                  // bounce: test which axis is free
                  const [rx, cx] = grid.cellOf(pr.x, nz), [rx2, cz] = grid.cellOf(nx, pr.z);
                  const blockZ = !grid.inside(rx, cx) || (grid.blocked[rx * grid.cols + cx] && ny > grid.floor[rx * grid.cols + cx] + 0.05 && ny < grid.floor[rx * grid.cols + cx] + 2.45);
                  const blockX = !grid.inside(rx2, cz) || (grid.blocked[rx2 * grid.cols + cz] && ny > grid.floor[rx2 * grid.cols + cz] + 0.05 && ny < grid.floor[rx2 * grid.cols + cz] + 2.45);
                  if (blockZ) pr.vz = -pr.vz * 0.45;
                  if (blockX) pr.vx = -pr.vx * 0.45;
                  if (!blockZ && !blockX) { pr.vx = -pr.vx * 0.45; pr.vz = -pr.vz * 0.45; }
                  nx = pr.x + pr.vx * sdt; nz = pr.z + pr.vz * sdt;
                  this.emit({ t: 'ev', k: 'bounce', x: r2(nx), y: r2(ny), z: r2(nz), v: 0.5 });
                  // if still inside a wall, stop
                  const [r3c, c3] = grid.cellOf(nx, nz);
                  if (!grid.inside(r3c, c3) || grid.blocked[r3c * grid.cols + c3]) { nx = pr.x; nz = pr.z; pr.vx = 0; pr.vz = 0; }
                } else { exploded = true; nx = pr.x; ny = pr.y; nz = pr.z; }
              }
            }
          }
          if (!exploded) {
            pr.x = nx; pr.y = ny; pr.z = nz;
            // rocket proximity fuse
            if (!isG) {
              for (const q of this.players) {
                if (!q.alive || q.id === pr.owner) continue;
                const d = Math.hypot(q.x - pr.x, q.y + 1.0 - pr.y, q.z - pr.z);
                if (d < 1.0) { exploded = true; break; }
              }
            }
          }
        }
      }
      pr.life += dt;
      if (exploded || pr.age >= pr.fuse) {
        if (pr.kind === 'smoke') this.deploySmoke(pr, now);
        else this.explodeProjectile(pr, now, exploded);
        this.projectiles.splice(i, 1);
      }
    }
  }

  explodeProjectile(pr, now, onImpact) {
    const owner = this.byId.get(pr.owner);
    const R = pr.aoe.radius, maxDmg = pr.aoe.dmg;
    this.emit({ t: 'ev', k: 'explode', x: r2(pr.x), y: r2(pr.y), z: r2(pr.z), r: R, by: pr.owner, kind: pr.kind });
    void onImpact;
    const hits = [];
    for (const q of this.players) {
      if (!q.alive) continue;
      const cx = q.x, cy = q.y + 0.95, cz = q.z;
      const d = Math.hypot(cx - pr.x, cy - pr.y, cz - pr.z);
      if (d > R) continue;
      if (q.id !== pr.owner && q.team === pr.team) continue; // no friendly fire
      // line of sight from explosion centre to target chest
      if (!this.grid.lineOfSight(pr.x, pr.y + 0.15, pr.z, cx, cy, cz)) continue;
      let dmg = maxDmg * Math.pow(1 - Math.min(1, d / R), 0.75);
      if (q.id === pr.owner) dmg *= 0.4;
      dmg = Math.round(Math.max(6, dmg));
      if (dmg > 0) hits.push([q, dmg, d]);
    }
    hits.sort((a, b) => a[2] - b[2]);
    for (const [q, dmg] of hits) {
      if (!q.alive) continue;
      this.applyDamage(q, owner && owner.id !== q.id ? owner : null, dmg, pr.kind === 'rocket' ? 'rpg' : 'grenade', false, true, pr.kind === 'rocket' ? 'rpg' : 'nade');
    }
  }

  applyDamage(target, attacker, dmg, weaponId, head, isExplosion = false, creditWeapon) {
    if (!target.alive || this.state !== 'playing') return;
    target.hp -= dmg;
    target.lastHurt = this.time;
    const killed = target.hp <= 0;
    if (attacker && attacker.id !== target.id) {
      this.sendTo(attacker.id, { t: 'ev', k: 'hit', tid: target.id, dmg, head: !!head, kill: killed, w: weaponId });
    }
    this.sendTo(target.id, { t: 'ev', k: 'dmg', dmg, from: attacker ? attacker.id : 0, hp: Math.max(0, target.hp) });
    if (killed) {
      target.hp = 0; target.alive = false; target.deaths++;
      target.respawnAt = this.time + RESPAWN_TIME;
      target.streak = 0;
      let killer = attacker;
      if (killer && killer.team === target.team) killer = null; // no credit for team damage (shouldn't happen)
      let team = killer ? killer.team : target.team; // suicide doesn't score
      let scored = !!killer;
      if (killer) {
        killer.kills++; killer.streak++; killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
        if (head) killer.headshots++;
        if (creditWeapon === 'nade' || (!creditWeapon && weaponId === 'grenade')) killer.nadeKills++;
        this.scores[killer.team]++;
      }
      const ev = {
        t: 'ev', k: 'kill', killer: killer ? killer.id : 0, victim: target.id, w: weaponId, head: !!head,
        kteam: killer ? killer.team : -1, vteam: target.team, ks: killer ? killer.streak : 0, exp: isExplosion,
      };
      this.killFeed.push(ev);
      if (this.killFeed.length > 20) this.killFeed.shift();
      this.emit(ev);
      if (killer) {
        if (killer.streak === 3) this.emit({ t: 'ev', k: 'streak', id: killer.id, n: 3, name: killer.name });
        else if (killer.streak === 5) this.emit({ t: 'ev', k: 'streak', id: killer.id, n: 5, name: killer.name });
        else if (killer.streak === 8) this.emit({ t: 'ev', k: 'streak', id: killer.id, n: 8, name: killer.name });
      }
      void team; void scored;
      if (this.scores[0] >= KILL_TARGET || this.scores[1] >= KILL_TARGET) this.endMatch('score');
    }
  }

  endMatch(reason) {
    if (this.state === 'ended') return;
    this.state = 'ended';
    const s = this.scores;
    const winner = s[0] === s[1] ? -1 : (s[0] > s[1] ? 0 : 1);
    this._broadcast({
      t: 'matchEnd', reason, scores: [s[0], s[1]], winner,
      players: this.players.map(p => ({
        id: p.id, name: p.name, team: p.team, bot: p.bot, kills: p.kills, deaths: p.deaths,
        headshots: p.headshots, bestStreak: p.bestStreak, primary: p.slots[p.startSlot], costume: p.costume,
      })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths),
    });
  }

  sendSnapshot(now) {
    const pl = [];
    for (const p of this.players) {
      let flags = 0;
      if (p.alive) flags |= 1;
      if (p.grounded) flags |= 2;
      if (p.reloadEnd > now) flags |= 4;
      if (p.inp.ads) flags |= 8;
      if (p.inp.sprint && p.moving) flags |= 16;
      if (now - p.lastShot < 0.09) flags |= 32;
      if (now - p.lastHurt < 0.25 && p.alive) flags |= 64;
      pl.push([p.id, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.pitch), Math.max(0, Math.round(p.hp)), flags, p.cur, p.ammo[p.slots[p.cur]] | 0, p.kills, p.deaths, p.headshots, p.bestStreak]);
    }
    const pr = this.projectiles.map(q => [q.id, q.kind === 'rocket' ? 1 : (q.kind === 'smoke' ? 2 : 0), r2(q.x), r2(q.y), r2(q.z)]);
    const sm = this.smokeClouds.map(c => [c.id, r2(c.x), r2(c.y), r2(c.z), c.r, Math.max(0, Math.round((c.end - now) * 10) / 10)]);
    this._broadcast({ t: 'snap', tm: r2(now), sc: [this.scores[0], this.scores[1]], pl, pr, sm, rem: Math.max(0, Math.round(MATCH_DURATION - now)) });
  }
}
export { TICK_RATE };
