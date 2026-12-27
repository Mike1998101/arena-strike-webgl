// Bot brains — run on the server. They drive the same input fields as human players.
import { WEAPONS, PLAYER, PISTOL_SLOT, KNIFE_SLOT } from '../../shared/config.js';

const DEG = Math.PI / 180;

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class BotBrain {
  constructor(p, rand) {
    this.p = p;
    this.rand = rand || Math.random;
    // skill
    this.aimErrMax = (2.2 + this.rand() * 3.2) * DEG;   // 2.2 .. 5.4 degrees
    this.reaction = 0.22 + this.rand() * 0.35;
    this.turnRate = 6.5 + this.rand() * 2.5;
    this.aimErr = 0; this.aimErrY = 0; this.errAt = -1;
    this.targetId = 0; this.seenAt = -1; this.visible = false; this.checkAt = -1;
    this.reactionUntil = 0;
    this.burstEnd = 0; this.nextBurst = 0;
    this.strafeDir = this.rand() < 0.5 ? -1 : 1; this.strafeUntil = 0;
    this.goalCell = -1; this.path = null; this.pathI = 0; this.repathAt = 0;
    this.lastX = p.x; this.lastZ = p.z; this.stuckAt = 0; this.stuckCheck = 0;
    this.nextNade = 4 + this.rand() * 8;
    this.semiReadyAt = 0;
    this.wantSlot = p.startSlot || 0;
  }

  onRespawn() {
    this.targetId = 0; this.visible = false; this.checkAt = -1; this.path = null; this.goalCell = -1;
    this.repathAt = 0; this.stuckAt = 0; this.wantSlot = this.p.startSlot || 0; this.nextNade = 4 + this.rand() * 8;
  }

  think(m, dt) {
    const p = this.p, now = m.time, inp = p.inp, grid = m.grid;
    inp.jump = 0; inp.reload = false; inp.nade = false;
    if (!p.alive) return;

    // --- target acquisition (4 times per second) ---
    if (now >= this.checkAt) {
      this.checkAt = now + 0.22 + this.rand() * 0.08;
      const eye = [p.x, p.y + PLAYER.eye, p.z];
      let best = 0, bestD = 1e9;
      let currentStill = false;
      for (const e of m.players) {
        if (!e.alive || e.team === p.team) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z);
        if (d > 75) continue;
        const vis = m.canSee(p, eye[0], eye[1], eye[2], e.x, e.y + 1.25, e.z);
        if (!vis) continue;
        if (e.id === this.targetId) currentStill = true;
        const score = d * (e.id === this.targetId ? 0.75 : 1);
        if (score < bestD) { bestD = score; best = e.id; }
      }
      if (best !== this.targetId) {
        this.targetId = best;
        if (best) this.reactionUntil = now + this.reaction + this.rand() * 0.15;
      }
      this.visible = best !== 0 || currentStill;
    }

    const target = this.targetId ? m.byId.get(this.targetId) : null;
    if (target && !target.alive) { this.targetId = 0; }

    if (target && this.visible) {
      const eyeY = p.y + PLAYER.eye;
      const dx = target.x - p.x, dz = target.z - p.z;
      const dy = (target.y + 1.15) - eyeY;
      const dist = Math.hypot(dx, dy, dz);
      if (now >= this.errAt) {
        this.errAt = now + 0.25 + this.rand() * 0.3;
        const e = this.aimErrMax * (dist > 25 ? 1.35 : 1) * (p.speedFactor > 0.5 ? 1.15 : 1);
        this.aimErr = (this.rand() * 2 - 1) * e;
        this.aimErrY = (this.rand() * 2 - 1) * e * 0.6;
      }
      const wantYaw = Math.atan2(-dx, -dz) + this.aimErr;
      const wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + this.aimErrY + (target.vy > 0.5 ? 0.03 : 0);
      // smooth turn
      const maxTurn = this.turnRate * dt;
      let dYaw = wrapAngle(wantYaw - p.yaw);
      if (dYaw > maxTurn) dYaw = maxTurn; else if (dYaw < -maxTurn) dYaw = -maxTurn;
      p.yaw = wrapAngle(p.yaw + dYaw);
      let dPitch = wantPitch - p.pitch;
      if (dPitch > maxTurn) dPitch = maxTurn; else if (dPitch < -maxTurn) dPitch = -maxTurn;
      p.pitch = Math.max(-1.45, Math.min(1.45, p.pitch + dPitch));
      this.curInp = { mx: 0, mz: 0, sprint: false, ads: false };

      // weapon choice (slot indices into the 6-weapon loadout)
      const homeSlot = p.startSlot || 0;
      const curW = m.currentWeapon(p);
      const curAmmo = p.ammo[curW.id] || 0, curRes = p.reserve[curW.id] ?? 0;
      if (dist < 2.3 && curW.id !== 'knife') this.wantSlot = KNIFE_SLOT;
      else if (this.wantSlot === KNIFE_SLOT && dist >= 2.6) this.wantSlot = homeSlot;
      else if (this.wantSlot === PISTOL_SLOT && curW.id === 'pistol' && curAmmo > 0 && dist > 4) this.wantSlot = homeSlot;
      if (this.wantSlot === homeSlot && curW.id === 'pistol' && curAmmo <= 0) this.wantSlot = homeSlot;

      // reload logic (manual for bots: reload when empty, or when safe and low)
      if (curW.slot !== 'melee') {
        if (curAmmo <= 0 && curRes > 0 && p.reloadEnd <= 0) inp.reload = true;
        if (curAmmo <= 0 && curRes <= 0) {
          if (curW.id !== 'pistol') this.wantSlot = PISTOL_SLOT;
        }
      }
      inp.slot = this.wantSlot;

      // firing
      inp.fireHeld = false;
      inp.ads = curW.id === 'sniper' || (curW.id === 'rifle' && dist > 25);
      const err = Math.abs(dYaw) + Math.abs(dPitch);
      if (now >= this.reactionUntil && err < 0.16 && p.reloadEnd <= 0 && p.cur === inp.slot) {
        if (curW.auto) {
          if (now >= this.nextBurst) { this.burstEnd = now + 0.35 + this.rand() * 0.5; this.nextBurst = this.burstEnd + 0.18 + this.rand() * 0.35; }
          if (now < this.burstEnd) inp.fireHeld = true;
        } else {
          // semi / bolt / melee / rpg: press when ready
          const interval = 60 / curW.rpm;
          if (now >= (this.semiReadyAt || 0)) {
            if (curW.id === 'rpg' && dist < 6) { /* too close, don't suicide */ }
            else { inp.fireHeld = true; this.semiReadyAt = now + interval + 0.05; }
          }
        }
      }
      // grenade
      if (now >= this.nextNade && dist > 8 && dist < 24 && curW.id !== 'rpg') {
        this.nextNade = now + 9 + this.rand() * 9;
        inp.nade = true;
        p.pitch = Math.min(1.2, p.pitch + 0.18);
      }

      // combat movement: keep ideal range, strafe
      let mz = 0;
      if (curW.id === 'shotgun' || curW.id === 'knife') mz = dist > 7 ? 1 : (dist > 4 ? 0.4 : 0);
      else if (curW.id === 'sniper') mz = dist < 16 ? -1 : 0;
      else if (curW.id === 'rpg') mz = dist < 14 ? -1 : 0;
      else mz = dist < 6 ? -0.6 : (dist > 22 ? 0.6 : 0);
      if (now >= this.strafeUntil) { this.strafeDir = this.rand() < 0.5 ? -1 : 1; this.strafeUntil = now + 0.5 + this.rand() * 0.9; }
      let mx = this.strafeDir * 0.85;
      // validate movement against the grid
      if (!this.canStep(grid, p, (inp.mx ?? 0), mz)) mz = 0;
      if (!this.canStep(grid, p, mx, 0)) { mx = 0; this.strafeDir = -this.strafeDir; }
      this.curInp.mx = mx; this.curInp.mz = mz;
      if (dist > 30 && curW.id !== 'sniper') inp.sprint = true; else inp.sprint = false;
    } else {
      // --- roam ---
      inp.fireHeld = false; inp.nade = false; inp.ads = false; inp.sprint = true; inp.slot = this.wantSlot = p.startSlot || 0;
      const curW = m.currentWeapon(p);
      if (curW.slot !== 'melee' && (p.ammo[curW.id] || 0) <= 0 && (p.reserve[curW.id] ?? 0) > 0 && p.reloadEnd <= 0) inp.reload = true;
      if (curW.id === 'pistol' && (p.ammo.pistol || 0) <= 0 && p.reloadEnd <= 0) inp.reload = true;
      if (!this.path || now >= this.repathAt || this.pathI >= this.path.length) {
        this.pickGoal(m, now);
      }
      let moved = false;
      if (this.path && this.pathI < this.path.length) {
        const [tx, tz] = grid.cellCenter(this.path[this.pathI]);
        const dx = tx - p.x, dz = tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.34) { this.pathI++; moved = true; }
        else {
          const wantYaw = Math.atan2(-dx, -dz);
          let dYaw = wrapAngle(wantYaw - p.yaw);
          const maxTurn = this.turnRate * dt;
          if (dYaw > maxTurn) dYaw = maxTurn; else if (dYaw < -maxTurn) dYaw = -maxTurn;
          p.yaw = wrapAngle(p.yaw + dYaw);
          p.pitch += (0 - p.pitch) * Math.min(1, dt * 6);
          this.curInp = { mx: 0, mz: Math.cos(dYaw) > 0.3 ? 1 : 0.3, sprint: true, ads: false };
          moved = true;
        }
      }
      if (!moved) this.curInp = { mx: 0, mz: 0, sprint: false, ads: false };
    }

    // stuck detection
    if (now >= this.stuckCheck) {
      const movedD = Math.hypot(p.x - this.lastX, p.z - this.lastZ);
      this.stuckCheck = now + 0.9;
      if (movedD < 0.25 && (this.curInp.mz || this.curInp.mx)) {
        this.stuckAt++;
        if (this.stuckAt >= 2) { this.path = null; this.goalCell = -1; this.strafeDir = -this.strafeDir; this.stuckAt = 0; }
      } else this.stuckAt = 0;
      this.lastX = p.x; this.lastZ = p.z;
    }

    inp.mx = this.curInp.mx; inp.mz = this.curInp.mz;
    if (this.curInp.sprint !== undefined && this.curInp.sprint !== inp.sprint) inp.sprint = this.curInp.sprint;
    void WEAPONS;
  }

  canStep(grid, p, mx, mz) {
    if (!mx && !mz) return true;
    const yaw = p.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const nx = p.x + (rx * mx + fx * mz) * 0.9, nz = p.z + (rz * mx + fz * mz) * 0.9;
    const fp = grid.footprint(nx, nz, PLAYER.radius + 0.05);
    return !fp.blocked && Math.abs(fp.floor - p.y) < 0.45;
  }

  pickGoal(m, now) {
    const p = this.p, grid = m.grid;
    this.repathAt = now + 1.6 + this.rand() * 1.4;
    let goal = -1;
    const enemies = m.players.filter(e => e.alive && e.team !== p.team);
    if (enemies.length && this.rand() < 0.7) {
      // head toward a living enemy (prefer the closest to us)
      let best = null, bd = 1e9;
      for (const e of enemies) {
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < bd) { bd = d; best = e; }
      }
      const jx = best.x + (this.rand() * 2 - 1) * 12, jz = best.z + (this.rand() * 2 - 1) * 12;
      goal = grid.nearestNav(jx, jz);
    }
    if (goal < 0) goal = grid.randomNav(this.rand);
    if (goal < 0) { this.path = null; return; }
    const path = grid.findPath(p.x, p.z, ...grid.cellCenter(goal));
    if (path && path.length) { this.path = path; this.pathI = 0; this.goalCell = goal; if (path.length > 1 && this.rand() < 0.5) this.pathI = 0; }
  }
}

let botCounter = 0;
export function nextBotName(used) {
  // deterministic-ish unique bot names
  const pool = ['Viper', 'Reaper', 'Ghost', 'Falcon', 'Blaze', 'Kodiak', 'Raven', 'Havoc', 'Talon', 'Cobra', 'Onyx', 'Nova', 'Slate', 'Rogue', 'Frost', 'Ember', 'Ranger', 'Bishop', 'Duke', 'Ace'];
  for (let i = 0; i < pool.length * 3; i++) {
    const n = pool[(botCounter++) % pool.length] + (botCounter > pool.length ? '-' + (1 + (botCounter % 7)) : '');
    if (!used.has(n)) return n;
  }
  return 'Bot' + (botCounter++);
}
