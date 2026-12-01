import * as THREE from 'three';
import { addChunk, removeChunk } from './arena.js';

const rings = [];
const flashes = [];
const debrisList = [];
const scorches = [];
const emitters = [];

let timeScale = 1;
let timeScaleTarget = 1;
let shakeAmount = 0;
let hitstopLeft = 0;

export function setTimeScale(target) {
  timeScaleTarget = target;
}
export function getTimeScale() {
  return timeScale;
}
export function hitStop(duration = 0.1) {
  hitstopLeft = Math.max(hitstopLeft, duration);
}

export function shake(amount) {
  shakeAmount = Math.min(shakeAmount + amount, 1.5);
}

export function applyShake(camera, dt) {
  if (shakeAmount <= 0.001) return;
  camera.position.x += (Math.random() - 0.5) * shakeAmount * 0.25;
  camera.position.y += (Math.random() - 0.5) * shakeAmount * 0.25;
  camera.rotation.z += (Math.random() - 0.5) * shakeAmount * 0.02;
}

// ===== Pool de sistemas de partículas: zero alocação por burst =====
const POOL_MAX = 28;
const POOL_SIZE = 256;

// Textura circular suave compartilhada: fim das partículas "quadradas"
let particleTex = null;
function getParticleTexture() {
  if (particleTex) return particleTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  particleTex = new THREE.CanvasTexture(cv);
  return particleTex;
}

function makeParticleSystem(scene, additive) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(POOL_SIZE * 3);
  for (let i = 0; i < POOL_SIZE; i++) positions[i * 3 + 1] = -9999;
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffffff, size: 0.3, transparent: true, opacity: 1,
    map: getParticleTexture(), alphaTest: 0.01,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);
  return {
    points, mat, geo,
    velocities: new Float32Array(POOL_SIZE * 3),
    count: 0, gravity: -6, life: 1, age: 0, active: false, additive,
  };
}

const particlePools = { additive: [], normal: [] };

function acquireParticleSystem(scene, additive) {
  const pool = additive ? particlePools.additive : particlePools.normal;
  for (const s of pool) {
    if (!s.active) return s;
  }
  if (pool.length < POOL_MAX) {
    const s = makeParticleSystem(scene, additive);
    pool.push(s);
    return s;
  }
  let oldest = pool[0];
  for (const s of pool) {
    if (s.age / s.life > oldest.age / oldest.life) oldest = s;
  }
  return oldest;
}

export function burst(scene, origin, opts = {}) {
  const count = Math.min(opts.count ?? 60, POOL_SIZE);
  const speed = opts.speed ?? 12;
  const spread = opts.spread ?? 1;
  const inward = opts.inward ?? false;
  const dirBias = opts.dir ?? null;

  const s = acquireParticleSystem(scene, opts.additive !== false);
  const pos = s.geo.attributes.position.array;
  const vel = s.velocities;

  for (let i = 0; i < count; i++) {
    let dx = Math.random() - 0.5;
    let dy = Math.random() - 0.5;
    let dz = Math.random() - 0.5;
    const dl = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
    dx /= dl; dy /= dl; dz /= dl;
    if (dirBias) {
      dx += dirBias.x * 2.2; dy += dirBias.y * 2.2; dz += dirBias.z * 2.2;
      const bl = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
      dx /= bl; dy /= bl; dz /= bl;
    }
    const v = (inward ? -1 : 1) * (speed * (0.4 + Math.random() * 0.8)) * spread;
    vel[i * 3] = dx * v;
    vel[i * 3 + 1] = dy * v;
    vel[i * 3 + 2] = dz * v;
    if (inward) {
      pos[i * 3] = origin.x + dx * speed * 0.6;
      pos[i * 3 + 1] = origin.y + dy * speed * 0.6;
      pos[i * 3 + 2] = origin.z + dz * speed * 0.6;
    } else {
      pos[i * 3] = origin.x;
      pos[i * 3 + 1] = origin.y;
      pos[i * 3 + 2] = origin.z;
    }
  }
  for (let i = count; i < POOL_SIZE; i++) {
    pos[i * 3] = 0; pos[i * 3 + 1] = -9999; pos[i * 3 + 2] = 0;
  }
  s.geo.attributes.position.needsUpdate = true;

  s.count = count;
  s.gravity = opts.gravity ?? -6;
  s.life = opts.life ?? 1.4;
  s.age = 0;
  s.active = true;
  s.mat.color.set(opts.color ?? 0xffffff);
  s.mat.size = opts.size ?? 0.35;
  s.mat.opacity = opts.opacity ?? 1;
  s.points.visible = true;
}

export function smoke(scene, origin, opts = {}) {
  burst(scene, origin, {
    count: opts.count ?? 30,
    color: opts.color ?? 0x22242a,
    speed: opts.speed ?? 3,
    gravity: opts.gravity ?? 1.5,
    life: opts.life ?? 2.4,
    size: opts.size ?? 1.2,
    opacity: 0.5,
    additive: false,
    spread: opts.spread ?? 1,
    dir: opts.dir ?? null,
  });
}

// ===== Geometrias compartilhadas =====
const sharedRingGeo = new THREE.RingGeometry(0.85, 1, 64);
const sharedSphereGeo = new THREE.SphereGeometry(1, 24, 18);
const sharedCircleGeo = new THREE.CircleGeometry(1, 32);

export function ring(scene, origin, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({
    color: opts.color ?? 0xffffff, transparent: true, opacity: opts.opacity ?? 0.85,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const mesh = new THREE.Mesh(sharedRingGeo, mat);
  mesh.position.copy(origin);
  if (opts.normal) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), opts.normal);
  else mesh.rotation.x = -Math.PI / 2;
  scene.add(mesh);
  rings.push({
    mesh, mat, age: 0, life: opts.life ?? 0.7,
    maxScale: opts.maxScale ?? 14, grow: opts.grow ?? null,
  });
}

export function flashSphere(scene, origin, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({
    color: opts.color ?? 0xffffff, transparent: true,
    opacity: opts.opacity ?? 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const mesh = new THREE.Mesh(sharedSphereGeo, mat);
  mesh.position.copy(origin);
  scene.add(mesh);
  flashes.push({
    mesh, mat, age: 0, life: opts.life ?? 0.5,
    maxScale: opts.maxScale ?? 12, startScale: opts.startScale ?? 0.5,
  });
  return mesh;
}

// ===== Pool de arcos elétricos =====
const ARC_MAX = 14;
const ARC_SEGMENTS = 128;
const arcPool = [];

function makeArcSystem(scene) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(ARC_SEGMENTS * 2 * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  return { lines, mat, geo, age: 0, life: 0.22, active: false };
}

export function arcs(scene, origin, opts = {}) {
  let a = null;
  for (const s of arcPool) {
    if (!s.active) { a = s; break; }
  }
  if (!a) {
    if (arcPool.length < ARC_MAX) {
      a = makeArcSystem(scene);
      arcPool.push(a);
    } else {
      a = arcPool[0];
      for (const s of arcPool) {
        if (s.age / s.life > a.age / a.life) a = s;
      }
    }
  }

  const count = opts.count ?? 8;
  const length = opts.length ?? 8;
  const segments = opts.segments ?? 6;
  const pos = a.geo.attributes.position.array;
  let seg = 0;
  for (let i = 0; i < count && seg < ARC_SEGMENTS; i++) {
    let dx = Math.random() - 0.5;
    let dy = Math.random() - 0.5;
    let dz = Math.random() - 0.5;
    const dl = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
    dx /= dl; dy /= dl; dz /= dl;
    if (opts.dir) {
      dx += opts.dir.x * 2; dy += opts.dir.y * 2; dz += opts.dir.z * 2;
      const bl = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
      dx /= bl; dy /= bl; dz /= bl;
    }
    let px = origin.x, py = origin.y, pz = origin.z;
    for (let st = 0; st < segments && seg < ARC_SEGMENTS; st++) {
      const step = (length / segments) * (0.7 + Math.random() * 0.6);
      const nx = px + dx * step + (Math.random() - 0.5) * 0.5;
      const ny = py + dy * step + (Math.random() - 0.5) * 0.5;
      const nz = pz + dz * step + (Math.random() - 0.5) * 0.5;
      pos[seg * 6] = px; pos[seg * 6 + 1] = py; pos[seg * 6 + 2] = pz;
      pos[seg * 6 + 3] = nx; pos[seg * 6 + 4] = ny; pos[seg * 6 + 5] = nz;
      px = nx; py = ny; pz = nz;
      seg++;
    }
  }
  for (let i = seg * 6; i < ARC_SEGMENTS * 6; i++) pos[i] = 0;
  a.geo.attributes.position.needsUpdate = true;
  a.geo.setDrawRange(0, seg * 2);

  a.age = 0;
  a.life = opts.life ?? 0.22;
  a.active = true;
  a.mat.color.set(opts.color ?? 0xffffff);
  a.mat.opacity = opts.opacity ?? 0.95;
  a.lines.visible = true;
}

export function blackFlashBurst(scene, origin) {
  burst(scene, origin, { count: 45, color: 0xff2030, speed: 20, life: 0.5, size: 0.4, gravity: 0 });
  burst(scene, origin, { count: 20, color: 0x0a0a0a, speed: 10, life: 0.45, size: 0.55, gravity: 0, additive: false });
  arcs(scene, origin, { count: 9, length: 6, color: 0xff3040, life: 0.3 });
  ring(scene, origin, { color: 0xff2030, maxScale: 5, life: 0.35 });
  hitStop(0.18);
}

export function debrisBurst(scene, origin, opts = {}) {
  const count = opts.count ?? 14;
  const force = opts.force ?? 14;
  const dirBias = opts.dir ?? null;
  const colors = [0x5a5f6e, 0x7a7f8c, 0x3d4150, 0x8a8f9c];
  for (let i = 0; i < count; i++) {
    const sz = 0.12 + Math.random() * 0.28;
    let dx = Math.random() - 0.5;
    let dy = Math.random() * 0.7;
    let dz = Math.random() - 0.5;
    const dl = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
    dx /= dl; dy /= dl; dz /= dl;
    if (dirBias) {
      dx += dirBias.x * 1.6; dy += dirBias.y * 1.6; dz += dirBias.z * 1.6;
      const bl = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
      dx /= bl; dy /= bl; dz /= bl;
    }
    const chunk = addChunk(
      scene,
      new THREE.Vector3(origin.x, origin.y, origin.z),
      { x: sz, y: sz, z: sz },
      colors[Math.floor(Math.random() * colors.length)],
      true
    );
    chunk.body.applyImpulse(
      { x: dx * force, y: Math.abs(dy) * force * 0.9 + 4, z: dz * force },
      true
    );
    chunk.body.applyTorqueImpulse(
      { x: Math.random() * 6, y: Math.random() * 6, z: Math.random() * 6 },
      true
    );
    debrisList.push({ chunk, age: 0, life: opts.life ?? 3.5, scene });
  }
}

export function scorch(scene, origin, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({
    color: 0x05060a, transparent: true, opacity: opts.opacity ?? 0.75,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(sharedCircleGeo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(origin.x, 0.03, origin.z);
  mesh.scale.setScalar(opts.radius ?? 5);
  scene.add(mesh);
  scorches.push({ mesh, mat, age: 0, life: opts.life ?? 10 });
}

export function fire(scene, bodyGetter, opts = {}) {
  const duration = opts.duration ?? 4;
  const rate = opts.rate ?? 14;
  emitters.push({ bodyGetter, duration, age: 0, acc: 0, rate, scene, size: opts.size ?? 0.4 });
}

export function updateFX(scene, rawDt) {
  timeScale += (timeScaleTarget - timeScale) * Math.min(1, rawDt * 6);
  shakeAmount = Math.max(0, shakeAmount - rawDt * 1.8);

  if (hitstopLeft > 0) hitstopLeft -= rawDt;
  const dt = rawDt * Math.max(hitstopLeft > 0 ? 0.05 : timeScale, 0.001);

  for (const pool of [particlePools.additive, particlePools.normal]) {
    for (const s of pool) {
      if (!s.active) continue;
      s.age += dt;
      const pos = s.geo.attributes.position.array;
      const vel = s.velocities;
      const g = s.gravity * dt;
      for (let j = 0; j < s.count; j++) {
        vel[j * 3 + 1] += g;
        pos[j * 3] += vel[j * 3] * dt;
        pos[j * 3 + 1] += vel[j * 3 + 1] * dt;
        pos[j * 3 + 2] += vel[j * 3 + 2] * dt;
      }
      s.geo.attributes.position.needsUpdate = true;
      s.mat.opacity = Math.max(0, 1 - s.age / s.life);
      if (s.age >= s.life) {
        s.active = false;
        s.points.visible = false;
      }
    }
  }

  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.age += dt;
    const p = Math.min(1, r.age / r.life);
    r.mesh.scale.setScalar(0.2 + p * r.maxScale);
    r.mat.opacity = (1 - p) * 0.85;
    if (p >= 1) {
      scene.remove(r.mesh);
      r.mat.dispose();
      rings.splice(i, 1);
    }
  }

  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.age += dt;
    const p = Math.min(1, f.age / f.life);
    f.mesh.scale.setScalar(f.startScale + p * f.maxScale);
    f.mat.opacity = Math.max(0, 0.9 - p * 1.1);
    if (p >= 1) {
      scene.remove(f.mesh);
      f.mat.dispose();
      flashes.splice(i, 1);
    }
  }

  for (const a of arcPool) {
    if (!a.active) continue;
    a.age += dt;
    a.mat.opacity = Math.max(0, 0.95 - (a.age / a.life));
    if (a.age >= a.life) {
      a.active = false;
      a.lines.visible = false;
    }
  }

  for (let i = debrisList.length - 1; i >= 0; i--) {
    const d = debrisList[i];
    d.age += dt;
    if (d.age >= d.life || d.chunk.removed) {
      if (!d.chunk.removed) removeChunk(d.scene, d.chunk);
      debrisList.splice(i, 1);
    }
  }

  for (let i = scorches.length - 1; i >= 0; i--) {
    const s = scorches[i];
    s.age += dt;
    s.mat.opacity = Math.max(0, 0.75 * (1 - s.age / s.life));
    if (s.age >= s.life) {
      scene.remove(s.mesh);
      s.mat.dispose();
      scorches.splice(i, 1);
    }
  }

  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i];
    e.age += dt;
    e.acc += dt * e.rate;
    if (e.acc >= 1) {
      const n = Math.floor(e.acc);
      e.acc -= n;
      const t = e.bodyGetter();
      if (t) {
        burst(e.scene, new THREE.Vector3(t.x, t.y + 0.4, t.z), {
          count: n, color: 0xff7a2a, speed: 1.6, gravity: 2.5,
          life: 0.7, size: e.size,
        });
      }
    }
    if (e.age >= e.duration) emitters.splice(i, 1);
  }

  return dt;
}
