// Web Audio manager: recorded SFX + looping music with positional-ish attenuation.
const SFX_FILES = [
  'rifle_1', 'rifle_2', 'rifle_3', 'reload_rifle',
  'shotgun_1', 'shotgun_2', 'shotgun_3', 'reload_shotgun',
  'pistol_1', 'pistol_2', 'pistol_3', 'reload_pistol',
  'smg_1', 'smg_2', 'smg_3', 'smg_4', 'smg_5',
  'impact_1', 'impact_2', 'impact_3', 'impact_4',
  'explode_1', 'explode_2', 'explode_3', 'grenade_throw', 'barrel_explode', 'grenade_bounce',
  'hitmarker_1', 'hitmarker_2', 'kill_confirm', 'player_hit', 'player_dead', 'player_respawn', 'countdown',
  'footstep_1', 'footstep_2', 'footstep_3', 'footstep_4',
];
const MUSIC_FILES = ['music_battle', 'music_title', 'music_action'];

export const SOUND_GROUPS = {
  rifle: ['rifle_1', 'rifle_2', 'rifle_3'],
  smg: ['smg_1', 'smg_2', 'smg_3', 'smg_4', 'smg_5'],
  shotgun: ['shotgun_1', 'shotgun_2', 'shotgun_3'],
  pistol: ['pistol_1', 'pistol_2', 'pistol_3'],
  sniper: ['rifle_1', 'rifle_3'],
  rpg: ['grenade_throw', 'barrel_explode'],
  reload: { rifle: 'reload_rifle', smg: 'reload_rifle', shotgun: 'reload_shotgun', sniper: 'reload_rifle', pistol: 'reload_pistol', rpg: 'reload_rifle' },
  explode: ['explode_1', 'explode_2', 'explode_3'],
  impact: ['impact_1', 'impact_2', 'impact_3', 'impact_4'],
};

const rnd = Math.random;
function pick(a) { return Array.isArray(a) ? a[Math.floor(rnd() * a.length)] : a; }

export class AudioMan {
  constructor() {
    this.ctx = null; this.master = null; this.sfxBus = null; this.musicBus = null;
    this.buffers = new Map();
    this.loading = null;
    this.muted = false;
    this.currentMusic = null; this.musicGain = null; this.musicNodes = new Map();
    this.listener = { x: 0, y: 0, z: 0, yaw: 0 };
    this.volume = 0.85; this.musicVolume = 0.5;
    this.lastFoot = 0;
    try { this.muted = localStorage.getItem('as_muted') === '1'; } catch { /* ignore */ }
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = 0.9; this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.musicVolume; this.musicBus.connect(this.master);
    } catch { this.ctx = null; return; }
    this.loadAll();
    if (this.pendingMusic) { const m = this.pendingMusic; this.pendingMusic = null; this.playMusic(m); }
  }

  setListener(x, y, z, yaw) { this.listener.x = x; this.listener.y = y; this.listener.z = z; this.listener.yaw = yaw; }

  toggleMute() {
    this.muted = !this.muted;
    try { localStorage.setItem('as_muted', this.muted ? '1' : '0'); } catch { /* ignore */ }
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    return this.muted;
  }

  loadAll() {
    if (this.loading || !this.ctx) return this.loading;
    const files = [...SFX_FILES, ...MUSIC_FILES];
    this.loading = Promise.all(files.map(async (name) => {
      try {
        const res = await fetch('/audio/' + name + '.mp3');
        if (!res.ok) return;
        const ab = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(ab);
        this.buffers.set(name, buf);
      } catch { /* ignore missing clip */ }
    }));
    return this.loading;
  }

  _playBuffer(buf, { vol = 1, rate = 1, pan = 0, when = 0, bus = null, offset = 0 } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = Math.max(0.3, Math.min(3, rate));
    const g = ctx.createGain(); g.gain.value = vol;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(g); g.connect(p); p.connect(bus || this.sfxBus);
    } else { src.connect(g); g.connect(bus || this.sfxBus); }
    src.start(ctx.currentTime + when, offset);
    return src;
  }

  /** Play a named SFX (non-positional or with simple distance/pan from `pos`). */
  play(name, opts = {}) {
    if (!this.ctx || this.muted) return;
    const n = pick(name);
    const buf = this.buffers.get(n);
    if (!buf) return;
    let { vol = 1, rate = 1, pan = 0, pos = null } = opts;
    if (pos) {
      const dx = pos[0] - this.listener.x, dy = (pos[1] || 0) - this.listener.y, dz = pos[2] - this.listener.z;
      const dist = Math.hypot(dx, dy, dz);
      const maxD = opts.maxDist || 75;
      if (dist > maxD) return;
      const att = Math.pow(Math.max(0, 1 - dist / maxD), 1.4);
      vol *= att;
      if (vol < 0.02) return;
      // pan: right vector of listener (cos yaw, -sin yaw)
      const rx = Math.cos(this.listener.yaw), rz = -Math.sin(this.listener.yaw);
      pan = dist > 0.5 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / dist)) * 0.8 : 0;
      if (dist > 12) rate *= 0.94 + rnd() * 0.06;
    }
    if (!Number.isFinite(vol) || vol <= 0.01) return;
    const r = rate * (opts.jitter === false ? 1 : (0.96 + rnd() * 0.08));
    return this._playBuffer(buf, { vol, rate: r, pan });
  }

  playFootstep(sprint) {
    if (!this.ctx || this.muted) return;
    const now = performance.now(); if (now - this.lastFoot < 280) return; this.lastFoot = now;
    this.play(['footstep_1', 'footstep_2', 'footstep_3', 'footstep_4'], { vol: sprint ? 0.32 : 0.22, jitter: false, rate: sprint ? 1.12 : 0.95 });
  }

  /** Music: name of MUSIC_FILES or null to stop. */
  playMusic(name) {
    if (!this.ctx) { this.pendingMusic = name; return; }
    if (this.currentMusic === name) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (this.currentMusic) {
      const prev = this.musicNodes.get(this.currentMusic);
      if (prev) { try { prev.g.gain.setTargetAtTime(0, t, 0.35); prev.src.stop(t + 2.0); } catch { /* ignore */ } }
      this.musicNodes.delete(this.currentMusic);
    }
    this.currentMusic = name;
    if (!name) return;
    const buf = this.buffers.get(name);
    if (!buf) { // buffers may still be loading; retry shortly
      setTimeout(() => { if (this.currentMusic === name && !this.musicNodes.has(name)) { const c = this.currentMusic; this.currentMusic = null; this.playMusic(c); } }, 600);
      return;
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(this.musicBus);
    src.start(t); g.gain.setTargetAtTime(1, t, 0.6);
    this.musicNodes.set(name, { src, g });
  }
}
