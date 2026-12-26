// Player movement + collision, shared by the authoritative server and the client's local prediction.
import { PLAYER } from './config.js';

export function forwardVec(yaw, pitch = 0) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

export function dirFromAngles(yaw, pitch) {
  return forwardVec(yaw, pitch);
}

/**
 * Advance a player one step. p = {x,y,z,vy,grounded}; inp = {mx, mz, sprint, jump, ads}.
 * mx: strafe right(+), mz: forward(+).
 */
export function movePlayer(grid, p, dt, inp) {
  let speed = PLAYER.speed;
  if (inp.ads) speed = PLAYER.adsSpeed;
  else if (inp.sprint && inp.mz > 0.1) speed = PLAYER.sprint;
  let mx = inp.mx || 0, mz = inp.mz || 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const yaw = p.yaw || 0;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const vx = (rx * mx + fx * mz) * speed;
  const vz = (rz * mx + fz * mz) * speed;

  if (inp.jump && p.grounded) { p.vy = PLAYER.jumpVel; p.grounded = false; }

  const r = PLAYER.radius;
  // X axis
  {
    const nx = p.x + vx * dt;
    const fp = grid.footprint(nx, p.z, r);
    if (!fp.blocked && fp.floor <= p.y + (p.grounded ? PLAYER.step : 0.12) + 1e-4) p.x = nx;
  }
  // Z axis
  {
    const nz = p.z + vz * dt;
    const fp = grid.footprint(p.x, nz, r);
    if (!fp.blocked && fp.floor <= p.y + (p.grounded ? PLAYER.step : 0.12) + 1e-4) p.z = nz;
  }
  // vertical
  const fp = grid.footprint(p.x, p.z, r);
  const floor = fp.blocked ? p.y : fp.floor;
  if (p.grounded && p.vy <= 0 && floor >= p.y - 0.6 && floor <= p.y + PLAYER.step + 0.02) {
    p.y = floor; p.vy = 0; p.grounded = true;
  } else {
    p.vy -= PLAYER.gravity * dt;
    if (p.vy < -40) p.vy = -40;
    const ny = p.y + p.vy * dt;
    if (p.vy <= 0 && ny <= floor) { p.y = floor; p.vy = 0; p.grounded = true; }
    else { p.y = ny; p.grounded = false; }
  }
  return { speed: Math.hypot(vx, vz), vx, vz };
}

/** Ray vs axis-aligned box. Returns distance to entry or -1. */
export function rayAABB(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let tmin = -Infinity, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return -1;
    } else {
      let t1 = (lo[i] - o[i]) / d[i], t2 = (hi[i] - o[i]) / d[i];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  if (tmax < 0) return -1;
  return tmin < 0 ? 0 : tmin;
}
