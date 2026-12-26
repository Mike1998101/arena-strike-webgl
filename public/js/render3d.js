// Three.js rendering: map, third-person characters, first-person weapon viewmodel, FX.
import * as THREE from '/vendor/three.module.js';
import { GLTFLoader } from '/vendor/GLTFLoader.js';
import { clone as skeletonClone } from '/vendor/SkeletonUtils.js';
import { WEAPONS, TEAMS } from '/shared/config.js';

const PI = Math.PI;
const loader = new GLTFLoader();

// Raw model orientation fix: rotY maps the raw muzzle direction onto -Z. len = target length in metres.
export const GUN_RIG = {
  rifle:   { rotY: 0,        len: 0.92 },
  shotgun: { rotY: PI / 2,   len: 1.04 },
  pistol:  { rotY: -PI / 2,  len: 0.27 },
  sniper:  { rotY: PI / 2,   len: 1.30 },
  rpg:     { rotY: PI / 2,   len: 1.40 },
  knife:   { rotY: 0,        len: 0.56 },
  grenade: { rotY: 0,        len: 0.17 },
};
// Viewmodel placement per weapon (hip position + ADS position, rotations).
const VM = {
  rifle:   { hip: [0.20, -0.19, -0.44], ads: [0.0, -0.118, -0.34], rot: [0.015, 0.075, 0.0] },
  shotgun: { hip: [0.20, -0.20, -0.44], ads: [0.0, -0.125, -0.30], rot: [0.015, 0.075, 0.0] },
  pistol:  { hip: [0.15, -0.15, -0.36], ads: [0.0, -0.095, -0.28], rot: [0.02, 0.06, 0.0] },
  sniper:  { hip: [0.19, -0.185, -0.43], ads: [0.0, -0.14, -0.3], rot: [0.015, 0.065, 0.0] },
  rpg:     { hip: [0.26, -0.24, -0.40], ads: [0.11, -0.145, -0.28], rot: [0.02, 0.09, 0.0] },
  knife:   { hip: [0.25, -0.24, -0.40], ads: [0.25, -0.24, -0.40], rot: [0.55, 0.18, 0.22] },
};

const MAP_ENV = {
  snow_fort:    { bg: 0x9fb2c8, fog: [0x9fb2c8, 55, 230], hemi: [0xeaf3ff, 0x6c7684, 1.25], sun: [0xfff0dd, 2.3, 40, 60, 25] },
  old_town:     { bg: 0xc8b08f, fog: [0xc8b08f, 50, 220], hemi: [0xfff1dd, 0x73594a, 1.15], sun: [0xffe2b0, 2.5, 35, 55, 30] },
  desert_arena: { bg: 0xd8b98c, fog: [0xd8b98c, 55, 230], hemi: [0xfff0d2, 0x806650, 1.15], sun: [0xffe9c4, 2.6, -30, 55, 20] },
};

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function lerpAngle(a, b, t) {
  let d = (b - a) % (PI * 2);
  if (d > PI) d -= PI * 2; else if (d < -PI) d += PI * 2;
  return a + d * t;
}

function fixMaterial(mat, opts = {}) {
  if (!mat) return;
  mat.envMapIntensity = 1;
  if (mat.isMeshStandardMaterial) {
    if (mat.metalness > 0.45) mat.metalness = opts.metalMax ?? 0.4;
    if (mat.roughness < 0.35) mat.roughness = opts.roughMin ?? 0.45;
  }
  if (opts.mapRough) { if (mat.isMeshStandardMaterial) { mat.metalness = 0; mat.roughness = 0.95; } }
}

function normalizeGun(obj, rotY, targetLen) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const rawLen = Math.abs(rotY) > 0.01 ? size.x : size.z;
  const s = targetLen / Math.max(1e-5, rawLen);
  const shift = new THREE.Group();
  shift.position.copy(center).negate();
  shift.add(obj);
  const pivot = new THREE.Group();
  pivot.add(shift);
  pivot.scale.setScalar(s);
  pivot.rotation.y = rotY;
  const holder = new THREE.Group();
  holder.add(pivot);
  obj.traverse(o => {
    if (o.isMesh) {
      o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => fixMaterial(m));
    }
  });
  return holder;
}

function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, 'rgba(255,220,140,0.9)'); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Renderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.mobile = matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window);
    const r = new THREE.WebGLRenderer({ canvas, antialias: !this.mobile, powerPreference: 'high-performance' });
    this.renderer = r;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.12;
    r.autoClear = false;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    this.width = 1; this.height = 1;

    // ---- main scene
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(78, 16 / 9, 0.06, 420);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x666666, 1.2); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.4); this.sun.position.set(30, 60, 20); this.scene.add(this.sun);

    // ---- viewmodel scene (rendered on top)
    this.vscene = new THREE.Scene();
    this.vcam = new THREE.PerspectiveCamera(55, 16 / 9, 0.01, 30);
    this.vscene.add(new THREE.HemisphereLight(0xffffff, 0x3d424e, 1.5));
    const vd = new THREE.DirectionalLight(0xffffff, 2.4); vd.position.set(0.8, 1.6, 1.2); this.vscene.add(vd);
    const vf = new THREE.DirectionalLight(0xbfd8ff, 0.9); vf.position.set(-1.2, 0.3, 0.6); this.vscene.add(vf);
    this.vroot = new THREE.Group(); this.vscene.add(this.vroot);
    this.vmodels = {};      // weaponId -> {group, muzzle:Vector3}
    this.vflash = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture(), color: 0xffd27a, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
    this.vflash.scale.set(0.26, 0.26, 1); this.vflash.visible = false; this.vroot.add(this.vflash);
    this.vmSlot = 0; this.vmWeapon = 'rifle'; this.vmKick = 0; this.vmKickVel = 0; this.vmReloadEnd = 0; this.vmReloadDur = 1; this.vmSwing = 0; this.vmEquip = 0;
    this.adsBlend = 0; this.adsTarget = 0; this.scope = false; this.viewShake = 0;
    this.vflashT = 0; this.vroot.visible = false; this.vmVisible = true; this.vmHiddenByDead = false;

    // ---- shared FX resources
    this.sparkTex = radialTexture();
    this._initParticles();
    this._initTracers();
    this._initExplosions();
    this._initEnvSprites();

    // ---- state
    this.mapGroup = null;
    this.mapId = null;
    this.charTpl = {};      // 'alpha'/'bravo' -> {scene, clips}
    this.gunTpl = {};       // weapon id -> holder
    this.players = new Map(); // remote + others
    this.localTeam = 0;
    this.projectiles = new Map();
    this.time = 0;
    this.shake = 0;
    this.pendingLoads = new Map();
    this.assetsReady = false;
  }

  // ------------------------------------------------------------------ init helpers
  _initParticles() {
    const MAX = 420;
    this.MAXP = MAX;
    const mk = (size, additive, opacity) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
      for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -9999;
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({ size, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
      this.scene.add(pts);
      return { pts, pos, col, data: [], geo };
    };
    this.sparks = mk(0.11, true, 0.95);
    this.smoke = mk(0.55, false, 0.42);
  }

  _spawnParticle(sys, x, y, z, vx, vy, vz, life, gravity, drag, r, g, b) {
    if (sys.data.length >= this.MAXP) sys.data.shift();
    sys.data.push({ x, y, z, vx, vy, vz, life, max: life, gravity, drag, r, g, b });
  }

  _updateParticles(sys, dt) {
    const d = sys.data;
    let n = 0;
    for (let i = 0; i < d.length; i++) {
      const p = d[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.gravity * dt;
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      d[n] = p;
      const f = p.life / p.max;
      sys.pos[n * 3] = p.x; sys.pos[n * 3 + 1] = p.y; sys.pos[n * 3 + 2] = p.z;
      sys.col[n * 3] = p.r * f; sys.col[n * 3 + 1] = p.g * f; sys.col[n * 3 + 2] = p.b * f;
      n++;
    }
    d.length = n;
    for (let i = n; i < this.MAXP; i++) { sys.pos[i * 3 + 1] = -9999; }
    sys.geo.attributes.position.needsUpdate = true;
    sys.geo.attributes.color.needsUpdate = true;
  }

  _initTracers() {
    this.tracerPool = [];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const m = new THREE.Mesh(geo, mat); m.visible = false; m.frustumCulled = false; this.scene.add(m);
      this.tracerPool.push({ m, life: 0, max: 0.001 });
    }
    this._tracerIdx = 0;
  }

  _initExplosions() {
    this.booms = [];
    const geo = new THREE.SphereGeometry(1, 18, 12);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const m = new THREE.Mesh(geo, mat); m.visible = false; this.scene.add(m);
      this.booms.push({ m, t: 0, dur: 0.3, r: 4, active: false });
    }
    this.rings = [];
    const rgeo = new THREE.RingGeometry(0.86, 1.0, 48);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const m = new THREE.Mesh(rgeo, mat); m.rotation.x = -PI / 2; m.visible = false; this.scene.add(m);
      this.rings.push({ m, t: 0, dur: 0.4, r: 4, active: false });
    }
    this.lights = [];
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffa850, 0, 30, 1.6); this.scene.add(l);
      this.lights.push({ l, t: 0, dur: 0.35, peak: 0 });
    }
    this._lightIdx = 0;
  }

  _initEnvSprites() {
    // rocket template
    const rg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.52, 10), new THREE.MeshStandardMaterial({ color: 0x4c5a3c, roughness: 0.6, metalness: 0.3 }));
    body.rotation.x = PI / 2; rg.add(body);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.24, 10), new THREE.MeshStandardMaterial({ color: 0x7a6a4a, roughness: 0.5, metalness: 0.4 }));
    tip.rotation.x = PI / 2; tip.position.z = 0.38; rg.add(tip);
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 6), new THREE.MeshStandardMaterial({ color: 0x2c2f2b, roughness: 0.7 }));
    fin.rotation.x = PI / 2; fin.position.z = -0.24; rg.add(fin);
    this.rocketTpl = rg;
    // muzzle flash sprite pool for world (light)
    this.worldFlashes = [];
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sparkTex, color: 0xffcf80, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      sp.visible = false; this.scene.add(sp); this.worldFlashes.push({ sp, t: 0 });
    }
  }

  setSize(w, h) {
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vcam.aspect = w / h; this.vcam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ asset loading
  _loadGLB(url) {
    if (this.pendingLoads.has(url)) return this.pendingLoads.get(url);
    const p = new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    this.pendingLoads.set(url, p);
    return p;
  }

  async prepare() {
    if (this.assetsReady) return;
    this.assetsReady = true;
    await Promise.all([
      ...Object.keys(GUN_RIG).map(async (id) => {
        try {
          const gltf = await this._loadGLB(`/models/guns/${id}.glb`);
          const rig = GUN_RIG[id];
          const holder = normalizeGun(gltf.scene, rig.rotY, rig.len);
          this.gunTpl[id] = holder;
        } catch (e) { console.warn('gun load failed', id, e); }
      }),
      ...Object.values(TEAMS).map(async (t) => {
        try {
          const gltf = await this._loadGLB(`/models/chars/${t.model}.glb`);
          gltf.scene.traverse(o => {
            if (o.isMesh) {
              o.frustumCulled = false;
              const mats = Array.isArray(o.material) ? o.material : [o.material];
              mats.forEach(m => fixMaterial(m, { metalMax: 0.35 }));
            }
          });
          this.charTpl[t.model] = { scene: gltf.scene, clips: gltf.animations || [] };
        } catch (e) { console.warn('char load failed', t.model, e); }
      }),
    ]);
    this._buildViewmodels();
  }

  _buildViewmodels() {
    for (const id of Object.keys(GUN_RIG)) {
      const tpl = this.gunTpl[id];
      if (!tpl) continue;
      const g = tpl.clone(true);
      g.visible = false;
      this.vroot.add(g);
      const rig = GUN_RIG[id];
      const muzzle = new THREE.Vector3(0, id === 'knife' ? 0.04 : 0.03, -rig.len / 2 - 0.03);
      this.vmodels[id] = { group: g, muzzle };
    }
  }

  // ------------------------------------------------------------------ map
  async loadMap(mapId, grid) {
    this.mapId = mapId;
    this.grid = grid;
    // clear old players/projectiles
    this.clearPlayers();
    this.clearProjectiles();
    if (this.mapGroup) {
      this.scene.remove(this.mapGroup);
      this.mapGroup.traverse(o => {
        if (o.isMesh) {
          o.geometry?.dispose?.();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach(m => { if (m) { for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) m[k]?.dispose?.(); m.dispose?.(); } });
        }
      });
      this.mapGroup = null;
    }
    const env = MAP_ENV[mapId] || MAP_ENV.snow_fort;
    this.scene.background = new THREE.Color(env.bg);
    this.scene.fog = new THREE.Fog(env.fog[0], env.fog[1], env.fog[2]);
    this.hemi.color.setHex(env.hemi[0]); this.hemi.groundColor.setHex(env.hemi[1]); this.hemi.intensity = env.hemi[2];
    this.sun.color.setHex(env.sun[0]); this.sun.intensity = env.sun[1];
    this.sun.position.set(env.sun[2], env.sun[3], env.sun[4]);

    try {
      const gltf = await this._loadGLB(`/models/maps/${mapId}.glb`);
      if (this.mapId !== mapId) return;
      const root = gltf.scene;
      root.traverse(o => {
        if (o.isMesh) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach(m => { fixMaterial(m, { mapRough: true }); if (m) { m.fog = true; m.side = THREE.FrontSide; } });
          o.castShadow = false; o.receiveShadow = false;
        }
      });
      this.mapGroup = root;
      this.scene.add(root);
    } catch (e) { console.error('map load failed', mapId, e); }
  }

  // ------------------------------------------------------------------ characters
  _makeLabel(text, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.font = 'bold 30px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(text, 128, 34);
    g.fillStyle = color; g.fillText(text, 128, 34);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sp.scale.set(1.5, 0.375, 1);
    return sp;
  }

  addPlayer(p) {
    // p: {id, name, team, primary}
    if (this.players.has(p.id)) return this.players.get(p.id);
    const team = TEAMS[p.team] || TEAMS[0];
    const tpl = this.charTpl[team.model];
    const group = new THREE.Group();
    let mixer = null, action = null;
    if (tpl) {
      const model = skeletonClone(tpl.scene);
      model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; if (o.material) o.material.side = THREE.FrontSide; } });
      group.add(model);
      if (tpl.clips && tpl.clips.length) {
        mixer = new THREE.AnimationMixer(model);
        action = mixer.clipAction(tpl.clips[0]);
        action.play();
      }
    } else {
      // fallback capsule
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.1, 4, 8), new THREE.MeshStandardMaterial({ color: team.color }));
      m.position.y = 0.9; group.add(m);
    }
    const ally = p.team === this.localTeam;
    const col = ally ? 0x3fa9ff : 0xff5a3c;
    const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.6, 28), ringMat);
    ring.rotation.x = -PI / 2; ring.position.y = 0.035; group.add(ring);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.33, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    shadow.rotation.x = -PI / 2; shadow.position.y = 0.02; group.add(shadow);
    const label = this._makeLabel(p.name || 'Player', ally ? '#9fd4ff' : '#ffb3a1');
    label.position.y = 2.12; group.add(label);
    group.visible = false;
    this.scene.add(group);
    const rec = {
      id: p.id, name: p.name, team: p.team, ally, group, mixer, action, ring, label, shadow, model: group.children[0],
      buf: [], x: 0, y: -100, z: 0, yaw: 0, pitch: 0, hp: 100, alive: true, speed: 0, deadSince: 0, spin: Math.random() * 6, color: team.color, labelColor: label.material.map,
    };
    this.players.set(p.id, rec);
    return rec;
  }

  removePlayer(id) {
    const rec = this.players.get(id);
    if (!rec) return;
    this.scene.remove(rec.group);
    rec.group.traverse(o => {
      if (o.isMesh) { o.geometry?.dispose?.(); const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { if (m) { m.map?.dispose?.(); m.dispose?.(); } }); }
      if (o.isSprite) { o.material?.map?.dispose?.(); o.material?.dispose?.(); }
    });
    if (rec.mixer) rec.mixer.stopAllAction();
    this.players.delete(id);
  }

  clearPlayers() {
    for (const id of [...this.players.keys()]) this.removePlayer(id);
  }

  onSnapshot(snap, nowMs) {
    for (const row of snap.pl) {
      const rec = this.players.get(row[0]);
      if (!rec) continue;
      const st = { t: nowMs, x: row[1], y: row[2], z: row[3], yaw: row[4], pitch: row[5], hp: row[6], flags: row[7], cur: row[8], ammo: row[9] };
      rec.buf.push(st);
      if (rec.buf.length > 8) rec.buf.shift();
    }
  }

  onRespawn(id, x, y, z, yaw) {
    const rec = this.players.get(id);
    if (!rec) return;
    rec.buf.length = 0;
    rec.x = x; rec.y = y; rec.z = z; rec.yaw = yaw; rec.pitch = 0;
  }

  _updatePlayers(dt, nowMs) {
    const delay = 90;
    const rt = nowMs - delay;
    for (const rec of this.players.values()) {
      const buf = rec.buf;
      if (!buf.length) { continue; }
      let a = buf[0], b = buf[0];
      if (rt <= buf[0].t) { a = b = buf[0]; }
      else if (rt >= buf[buf.length - 1].t) { a = b = buf[buf.length - 1]; }
      else {
        for (let i = 0; i < buf.length - 1; i++) if (buf[i].t <= rt && buf[i + 1].t >= rt) { a = buf[i]; b = buf[i + 1]; break; }
      }
      const span = b.t - a.t;
      const f = span > 0 ? clamp((rt - a.t) / span, 0, 1) : 0;
      let nx = lerp(a.x, b.x, f), ny = lerp(a.y, b.y, f), nz = lerp(a.z, b.z, f);
      let nyaw = lerpAngle(a.yaw, b.yaw, f), npitch = lerp(a.pitch, b.pitch, f);
      if (Math.hypot(b.x - a.x, b.z - a.z) > 4) { nx = b.x; ny = b.y; nz = b.z; nyaw = b.yaw; npitch = b.pitch; }
      const inst = Math.hypot(nx - rec.x, nz - rec.z) / Math.max(1e-3, dt);
      rec.speed = lerp(rec.speed, inst, 0.25);
      rec.x = nx; rec.y = ny; rec.z = nz; rec.yaw = nyaw; rec.pitch = npitch;
      rec.hp = b.hp; rec.alive = (b.flags & 1) !== 0; rec.flags = b.flags; rec.cur = b.cur;
      rec.group.visible = rec.alive;
      if (!rec.alive) continue;
      rec.group.position.set(rec.x, rec.y, rec.z);
      // glTF characters face +Z, our yaw forward is -Z
      rec.group.rotation.set(0, rec.yaw + PI, 0);
      // lean while running
      const lean = clamp(rec.speed / 7, 0, 1) * 0.08;
      rec.model.rotation.x = lean;
      if (rec.label) {
        const dx = rec.x - this.camera.position.x, dz = rec.z - this.camera.position.z;
        const dist = Math.hypot(dx, dz);
        rec.label.visible = dist < 38;
      }
      if (rec.mixer && rec.action) {
        const clipDur = rec.action.getClip().duration || 1;
        rec.mixer.timeScale = clamp(rec.speed / 1.9, 0.12, 2.4);
        rec.mixer.update(dt);
      }
    }
  }

  // ------------------------------------------------------------------ local view / viewmodel
  setLocalTeam(team) { this.localTeam = team; }

  setView(x, y, z, yaw, pitch, opts = {}) {
    this.camX = x; this.camY = y; this.camZ = z; this.camYaw = yaw; this.camPitch = pitch;
    this.adsTarget = opts.ads ? 1 : 0;
    this.scope = !!opts.scope;
    this.vmWeapon = opts.weapon || 'rifle';
    this.vmHiddenByDead = !!opts.dead;
    this.baseFov = opts.fov || 78;
    if (opts.reloadUntil !== undefined) { this.vmReloadEnd = opts.reloadUntil; this.vmReloadDur = opts.reloadDur || 1; }
    if (opts.slot !== undefined) this.vmSlot = opts.slot;
    if (opts.triggerFire) this.fireLocal(opts.weapon, opts.kick || 0.05);
  }

  fireLocal(weaponId, kick = 0.05) {
    if (!weaponId) return;
    if (weaponId === 'knife') { this.vmSwing = 0.3; this.vmKickVel += 0.9; return; }
    if (weaponId === 'grenade') { this.vmSwing = 0.25; return; }
    this.vmKickVel += 2.6 * (0.5 + kick * 8);
    this.vflash.visible = true; this.vflashT = 0.055;
    this.vflash.material.rotation = Math.random() * PI * 2;
    const sc = weaponId === 'shotgun' || weaponId === 'sniper' || weaponId === 'rpg' ? 0.4 : (weaponId === 'pistol' ? 0.2 : 0.28);
    this.vflash.scale.set(sc, sc, 1);
    this.viewShake = Math.max(this.viewShake, kick * 1.6);
  }

  meleeFx(weaponId = 'knife') { this.vmSwing = 0.3; }

  _updateViewmodel(dt) {
    const id = this.vmodels[this.vmWeapon] ? this.vmWeapon : 'rifle';
    for (const k of Object.keys(this.vmodels)) this.vmodels[k].group.visible = (k === id);
    const vm = this.vmodels[id];
    const cfg = VM[id] || VM.rifle;
    // ADS blend
    this.adsBlend += (this.adsTarget - this.adsBlend) * Math.min(1, dt * 14);
    const ads = this.adsBlend;
    const px = lerp(cfg.hip[0], cfg.ads[0], ads), py = lerp(cfg.hip[1], cfg.ads[1], ads), pz = lerp(cfg.hip[2], cfg.ads[2], ads);
    // recoil spring
    this.vmKick += this.vmKickVel * dt;
    this.vmKickVel += (-this.vmKick * 190 - this.vmKickVel * 16) * dt;
    if (this.vmSwing > 0) this.vmSwing = Math.max(0, this.vmSwing - dt);
    // reload pose
    let rl = 0;
    if (this.vmReloadEnd > 0) {
      const remain = this.vmReloadEnd - performance.now();
      if (remain <= 0) { this.vmReloadEnd = 0; }
      else {
        const p = clamp(1 - remain / (this.vmReloadDur * 1000), 0, 1);
        rl = Math.sin(clamp(p, 0, 1) * PI);
      }
    }
    const swing = this.vmSwing > 0 ? Math.sin((this.vmSwing / 0.3) * PI) : 0;
    const movingBob = 0;
    this.vroot.position.set(px - rl * 0.03 + swing * -0.12, py - rl * 0.1 - ads * 0.004 + Math.sin(performance.now() * 0.004) * 0.003 * (1 - ads), pz + this.vmKick * 0.16 + rl * 0.03);
    this.vroot.rotation.set(
      cfg.rot[0] + this.vmKick * 0.55 + rl * 0.55 + swing * 0.45,
      cfg.rot[1] + rl * 0.35 - swing * 0.5 + ads * 0.0,
      cfg.rot[2] + rl * -0.5 + swing * 0.5,
    );
    const visible = this.vmVisible && !this.vmHiddenByDead && !this.scope && !!vm;
    this.vroot.visible = visible;
    if (vm) {
      const mz = vm.muzzle;
      this.vflash.position.set(mz.x, mz.y, mz.z);
      if (this.vflashT > 0) { this.vflashT -= dt; if (this.vflashT <= 0) this.vflash.visible = false; }
      if (!this.vflash.visible && id !== 'knife') { /* hidden until next shot */ }
    }
  }

  // ------------------------------------------------------------------ world FX
  tracer(sx, sy, sz, ex, ey, ez, thick = 0.028) {
    const dx = ex - sx, dy = ey - sy, dz = ez - sz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.3) return;
    const t = this.tracerPool[this._tracerIdx++ % this.tracerPool.length];
    t.m.visible = true;
    t.m.position.set((sx + ex) / 2, (sy + ey) / 2, (sz + ez) / 2);
    const look = new THREE.Vector3(ex, ey, ez);
    t.m.lookAt(look);
    t.m.scale.set(thick, thick, len * 0.92);
    t.life = 0.07; t.max = 0.07;
    t.m.material.color.setHex(0xffe6a8);
  }

  impact(x, y, z, kind = 'wall', heavy = false) {
    const n = heavy ? 14 : 7;
    if (kind === 'player') {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * PI * 2, b = (Math.random() - 0.3) * 2;
        this._spawnParticle(this.sparks, x, y, z, Math.cos(a) * 2.2 * Math.random(), b * 2.0 + 1, Math.sin(a) * 2.2 * Math.random(), 0.28 + Math.random() * 0.2, 9, 1.2, 1.0, 0.25, 0.15);
      }
      for (let i = 0; i < 3; i++) this._spawnParticle(this.smoke, x, y, z, (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.3, -0.4, 1.5, 0.55, 0.2, 0.16);
    } else {
      for (let i = 0; i < n; i++) {
        this._spawnParticle(this.sparks, x, y, z, (Math.random() - 0.5) * 5, Math.random() * 3.2 + 0.5, (Math.random() - 0.5) * 5, 0.22 + Math.random() * 0.25, 12, 0.8, 1.0, 0.82, 0.4);
      }
      for (let i = 0; i < 3; i++) this._spawnParticle(this.smoke, x, y, z, (Math.random() - 0.5) * 0.9, 0.5 + Math.random() * 0.7, (Math.random() - 0.5) * 0.9, 0.55 + Math.random() * 0.35, -0.3, 1.6, 0.62, 0.6, 0.58);
    }
  }

  explosion(x, y, z, r = 6, bySelf = false) {
    // flash sphere
    let b = this.booms.find(o => !o.active) || this.booms[0];
    b.active = true; b.t = 0; b.dur = 0.36; b.r = r; b.m.position.set(x, y + 0.35, z);
    b.m.material.color.setHex(0xffb050); b.m.visible = true;
    // ring
    let ring = this.rings.find(o => !o.active) || this.rings[0];
    ring.active = true; ring.t = 0; ring.dur = 0.45; ring.r = r; ring.m.position.set(x, Math.max(y, this._groundY(x, z)) + 0.08, z); ring.m.visible = true;
    // light
    const L = this.lights[this._lightIdx++ % this.lights.length];
    L.t = 0; L.dur = 0.4; L.peak = 260; L.l.position.set(x, y + 0.8, z); L.l.intensity = L.peak;
    // particles
    const sp = Math.min(46, 16 + Math.round(r * 4));
    for (let i = 0; i < sp; i++) {
      const a = Math.random() * PI * 2, e = Math.random() * 0.9 + 0.05, v = (3 + Math.random() * 9) * (r / 6);
      this._spawnParticle(this.sparks, x, y + 0.25, z, Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v * 1.1 + 1.5, Math.sin(a) * Math.cos(e) * v, 0.4 + Math.random() * 0.55, 10, 1.1, 1.0, 0.62 + Math.random() * 0.3, 0.22);
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * PI * 2, rr = Math.random() * r * 0.55;
      this._spawnParticle(this.smoke, x + Math.cos(a) * rr, y + 0.3 + Math.random() * 0.7, z + Math.sin(a) * rr, Math.cos(a) * 1.6, 1.2 + Math.random() * 1.8, Math.sin(a) * 1.6, 0.9 + Math.random() * 0.8, -0.6, 1.4, 0.32, 0.3, 0.28);
    }
    // camera shake by distance
    const d = Math.hypot(x - this.camX, z - this.camZ);
    const amp = clamp(1 - d / (r * 4.5), 0, 1);
    this.shake = Math.max(this.shake, 0.35 * amp + (bySelf ? 0.15 : 0));
  }

  _groundY(x, z) {
    if (this.grid) { const f = this.grid.floorAt(x, z); if (Number.isFinite(f)) return f; }
    return this.camY - 1.6;
  }

  smokePuff(x, y, z, n = 4, color = [0.6, 0.6, 0.6]) {
    for (let i = 0; i < n; i++) this._spawnParticle(this.smoke, x, y, z, (Math.random() - 0.5) * 1.2, 0.5 + Math.random(), (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.4, -0.4, 1.6, color[0], color[1], color[2]);
  }

  // ------------------------------------------------------------------ projectiles (from snapshots)
  setProjectiles(list) {
    const seen = new Set();
    for (const row of list) {
      const [id, kind, x, y, z] = row; // kind: 1 rocket, 0 grenade
      seen.add(id);
      let pr = this.projectiles.get(id);
      if (!pr) {
        let mesh;
        if (kind === 1) mesh = this.rocketTpl.clone(true);
        else {
          const tpl = this.gunTpl.grenade;
          mesh = tpl ? tpl.clone(true) : new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3c4a5a, roughness: 0.6 }));
          mesh.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
        }
        mesh.position.set(x, y, z);
        this.scene.add(mesh);
        pr = { mesh, kind, tx: x, ty: y, tz: z, x, y, z, spin: Math.random() * 6, lastX: x, lastY: y, lastZ: z };
        this.projectiles.set(id, pr);
      } else {
        pr.tx = x; pr.ty = y; pr.tz = z;
      }
    }
    for (const [id, pr] of [...this.projectiles]) {
      if (!seen.has(id)) {
        this.scene.remove(pr.mesh);
        this.projectiles.delete(id);
      }
    }
  }

  clearProjectiles() {
    for (const pr of this.projectiles.values()) this.scene.remove(pr.mesh);
    this.projectiles.clear();
  }

  _updateProjectiles(dt) {
    for (const pr of this.projectiles.values()) {
      const k = Math.min(1, dt * 22);
      pr.x = lerp(pr.x, pr.tx, k); pr.y = lerp(pr.y, pr.ty, k); pr.z = lerp(pr.z, pr.tz, k);
      pr.mesh.position.set(pr.x, pr.y, pr.z);
      if (pr.kind === 1) {
        // orient along motion
        const dx = pr.tx - pr.lastX, dy = pr.ty - pr.lastY, dz = pr.tz - pr.lastZ;
        if (Math.hypot(dx, dy, dz) > 0.02) {
          pr.mesh.lookAt(pr.x + dx, pr.y + dy, pr.z + dz);
          pr.lastX = pr.x; pr.lastY = pr.y; pr.lastZ = pr.z;
        }
        // rocket exhaust smoke
        if (Math.random() < 0.6) this._spawnParticle(this.smoke, pr.x, pr.y, pr.z, (Math.random() - 0.5) * 0.6, 0.2, (Math.random() - 0.5) * 0.6, 0.5, -0.3, 1.2, 0.55, 0.53, 0.5);
      } else {
        pr.spin += dt * 5;
        pr.mesh.rotation.y = pr.spin;
      }
    }
  }

  muzzleFlashWorld(x, y, z, scale = 1) {
    const f = this.worldFlashes.find(o => o.t <= 0) || this.worldFlashes[0];
    f.t = 0.06; f.sp.position.set(x, y, z); f.sp.scale.setScalar(0.55 * scale); f.sp.visible = true; f.sp.material.opacity = 1;
  }

  // ------------------------------------------------------------------ frame
  render(dt) {
    this.time += dt;
    const nowMs = performance.now();
    this._updatePlayers(dt, nowMs);
    this._updateParticles(this.sparks, dt);
    this._updateParticles(this.smoke, dt);
    this._updateProjectiles(dt);
    // tracers
    for (const t of this.tracerPool) {
      if (t.life > 0) {
        t.life -= dt;
        const f = Math.max(0, t.life / t.max);
        t.m.material.opacity = f * 0.9;
        if (t.life <= 0) t.m.visible = false;
      }
    }
    // explosions
    for (const b of this.booms) {
      if (!b.active) continue;
      b.t += dt;
      const f = b.t / b.dur;
      if (f >= 1) { b.active = false; b.m.visible = false; continue; }
      const s = b.r * (0.22 + 0.85 * Math.sqrt(f));
      b.m.scale.setScalar(s);
      b.m.material.opacity = (1 - f) * 0.9;
      const c = 1 - f;
      b.m.material.color.setRGB(1.0, 0.45 + 0.35 * c, 0.12 + 0.3 * c * c);
    }
    for (const rg of this.rings) {
      if (!rg.active) continue;
      rg.t += dt;
      const f = rg.t / rg.dur;
      if (f >= 1) { rg.active = false; rg.m.visible = false; continue; }
      const s = rg.r * (0.15 + 1.0 * Math.sqrt(f));
      rg.m.scale.set(s, s, s);
      rg.m.material.opacity = (1 - f) * 0.65;
    }
    for (const L of this.lights) {
      if (L.l.intensity > 0) {
        L.t += dt;
        const f = Math.max(0, 1 - L.t / L.dur);
        L.l.intensity = L.peak * f * f;
      }
    }
    for (const f of this.worldFlashes) {
      if (f.t > 0) { f.t -= dt; f.sp.material.opacity = Math.max(0, f.t / 0.06); if (f.t <= 0) f.sp.visible = false; }
    }

    // ---- main camera
    const cam = this.camera;
    this.adsBlend += (this.adsTarget - this.adsBlend) * Math.min(1, dt * 14);
    const ads = this.adsBlend;
    const weapon = WEAPONS[this.vmWeapon];
    const zoom = weapon && weapon.zoom ? weapon.zoom : 1;
    const targetFov = this.scope ? 16 : (this.baseFov || 78) / lerp(1, zoom, ads);
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 14);
    cam.updateProjectionMatrix();
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const sh = this.shake * this.shake;
    const sx = (Math.random() - 0.5) * sh * 0.12, sy = (Math.random() - 0.5) * sh * 0.12;
    cam.position.set(this.camX || 0, (this.camY || 0) + (this.scope ? 0 : Math.sin(nowMs * 0.004) * 0.012 * (1 - ads)), this.camZ || 0);
    cam.rotation.set((this.camPitch || 0) + sx + this.viewShake * 0.02, (this.camYaw || 0) + sy, 0);
    this.viewShake = Math.max(0, this.viewShake - dt * 2.5);

    this._updateViewmodel(dt);

    const r = this.renderer;
    r.clear(true, true, true);
    r.render(this.scene, cam);
    r.clearDepth();
    if (this.vroot.visible) r.render(this.vscene, this.vcam);
  }
}
