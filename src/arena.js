import * as THREE from 'three';
import { getWorld, RAPIER } from './physics.js';

export const chunks = [];
export const props = [];

const chunkGeo = new THREE.BoxGeometry(1, 1, 1);

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

// ===== Instancing: todos os chunks renderizam em poucos draw calls =====
const instanceGroups = new Map();
const colorMats = new Map();

function colorMaterial(color) {
  let mat = colorMats.get(color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05 });
    colorMats.set(color, mat);
  }
  return mat;
}

function getGroup(scene, material) {
  let g = instanceGroups.get(material);
  if (!g) {
    const imesh = new THREE.InstancedMesh(chunkGeo, material, 512);
    imesh.count = 0;
    imesh.castShadow = true;
    imesh.receiveShadow = true;
    imesh.frustumCulled = false;
    imesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(imesh);
    g = { imesh, count: 0, capacity: 512, slots: [], dirty: false, scene };
    instanceGroups.set(material, g);
  }
  return g;
}

function growGroup(g, material) {
  const newCap = g.capacity * 2;
  const imesh = new THREE.InstancedMesh(chunkGeo, material, newCap);
  imesh.count = g.count;
  imesh.castShadow = true;
  imesh.receiveShadow = true;
  imesh.frustumCulled = false;
  imesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  imesh.instanceMatrix.array.set(g.imesh.instanceMatrix.array.subarray(0, g.count * 16));
  g.scene.remove(g.imesh);
  g.imesh.dispose();
  g.scene.add(imesh);
  g.imesh = imesh;
  g.capacity = newCap;
}

function writeChunkMatrix(chunk) {
  const t = chunk.body.translation();
  const r = chunk.body.rotation();
  _p.set(t.x, t.y, t.z);
  _q.set(r.x, r.y, r.z, r.w);
  _s.set(chunk.size.x, chunk.size.y, chunk.size.z);
  _m.compose(_p, _q, _s);
  chunk.group.imesh.setMatrixAt(chunk.slot, _m);
  chunk.group.dirty = true;
}

export function addChunk(scene, position, size, color, dynamic = false, material = null, kinematic = false) {
  const world = getWorld();
  const body = world.createRigidBody(
    dynamic
      ? RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z)
      : kinematic
        ? RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(position.x, position.y, position.z)
        : RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z)
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2),
    body
  );

  const mat = material || colorMaterial(color ?? 0x8a8f9c);
  const group = getGroup(scene, mat);
  if (group.count >= group.capacity) growGroup(group, mat);
  const slot = group.count++;

  const chunk = {
    body, collider, size: { ...size }, isDynamic: dynamic,
    removed: false, material: mat, group, slot, kinematic,
  };
  group.slots[slot] = chunk;
  group.imesh.count = group.count;
  chunks.push(chunk);
  writeChunkMatrix(chunk);
  return chunk;
}

export function wakeChunk(chunk) {
  if (chunk.removed || chunk.isDynamic) return;
  chunk.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  chunk.isDynamic = true;
  chunk.kinematic = false;
}

export function removeChunk(scene, chunk) {
  if (chunk.removed) return;
  chunk.removed = true;
  const world = getWorld();
  if (chunk.collider) world.removeCollider(chunk.collider, true);

  const g = chunk.group;
  const last = --g.count;
  if (chunk.slot !== last) {
    const moved = g.slots[last];
    g.imesh.getMatrixAt(last, _m);
    g.imesh.setMatrixAt(chunk.slot, _m);
    g.slots[chunk.slot] = moved;
    moved.slot = chunk.slot;
  }
  g.slots[last] = null;
  g.imesh.count = g.count;
  g.dirty = true;
}

export function halfAxisOf(size, normal) {
  const ax = [
    { axis: 'x', len: size.x },
    { axis: 'y', len: size.y },
    { axis: 'z', len: size.z },
  ];
  ax.sort((a, b) => Math.abs(normal[b.axis]) * b.len - Math.abs(normal[a.axis]) * a.len);
  return ax[0].axis;
}

export function sliceChunk(scene, chunk, planeNormal, impulse) {
  if (chunk.removed) return;
  const axis = halfAxisOf(chunk.size, planeNormal);
  const pos = chunk.body.translation();
  const halfLen = chunk.size[axis] / 2;
  const off = { x: 0, y: 0, z: 0 };
  off[axis] = halfLen / 2;

  const sides = [-1, 1];
  const spawn = [];
  for (const s of sides) {
    const p = {
      x: pos.x + off.x * s,
      y: pos.y + off.y * s,
      z: pos.z + off.z * s,
    };
    const size = { ...chunk.size };
    size[axis] = halfLen;
    const n = addChunk(
      scene,
      new THREE.Vector3(p.x, p.y, p.z),
      size,
      null,
      true,
      chunk.material
    );
    n.body.applyImpulse(
      { x: planeNormal.x * impulse * s, y: impulse * 0.15, z: planeNormal.z * impulse * s },
      true
    );
    n.body.applyTorqueImpulse({ x: planeNormal.z * impulse * 0.1 * s, y: 0, z: -planeNormal.x * impulse * 0.1 * s }, true);
    spawn.push(n);
  }
  removeChunk(scene, chunk);
  return spawn;
}

function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function facadeTexture(style) {
  return canvasTexture(192, 192, (g, w, h) => {
    const bases = { glass: '#2c3550', warm: '#3d3244', concrete: '#333844' };
    g.fillStyle = bases[style] || '#333844';
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, h - 8, w, 8);
    const cols = 3;
    const rows = 3;
    const cw = w / cols;
    const ch = h / rows;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = i * cw + cw * 0.18;
        const y = j * ch + ch * 0.2;
        const ww = cw * 0.64;
        const wh = ch * 0.58;
        g.fillStyle = '#0c1018';
        g.fillRect(x - 3, y - 3, ww + 6, wh + 6);
        const lit = Math.random() < (style === 'concrete' ? 0.25 : 0.45);
        if (lit) {
          const warm = style !== 'glass';
          g.fillStyle = warm
            ? `rgba(255, ${180 + Math.floor(Math.random() * 50)}, 110, 0.95)`
            : `rgba(150, ${200 + Math.floor(Math.random() * 40)}, 255, 0.9)`;
        } else {
          g.fillStyle = '#141a26';
        }
        g.fillRect(x, y, ww, wh);
        if (lit && Math.random() < 0.4) {
          g.fillStyle = 'rgba(0,0,0,0.35)';
          g.fillRect(x + ww * 0.45, y, ww * 0.1, wh);
        }
      }
    }
  });
}

function neonTexture(text, color) {
  return canvasTexture(320, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = 'bold 52px "Hiragino Sans", "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    g.shadowBlur = 26;
    g.fillStyle = color;
    g.fillText(text, w / 2, h / 2);
    g.shadowBlur = 8;
    g.fillStyle = '#ffffff';
    g.globalAlpha = 0.85;
    g.font = 'bold 46px "Hiragino Sans", "Segoe UI", sans-serif';
    g.fillText(text, w / 2, h / 2);
  });
}

function asphaltTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#1a1d26';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    g.fillStyle = 'rgba(230,230,210,0.7)';
    for (let y = 0; y < h; y += 96) {
      g.fillRect(w / 2 - 5, y, 10, 48);
    }
  });
}

const facadeMats = [];

function buildFacadeMaterials() {
  const styles = ['glass', 'warm', 'concrete'];
  const tints = [0xffffff, 0xd8dce8, 0xc8b8c8];
  for (const style of styles) {
    const tex = facadeTexture(style);
    for (const tint of tints) {
      facadeMats.push(new THREE.MeshStandardMaterial({
        map: tex, color: tint, roughness: 0.8, metalness: 0.12,
      }));
    }
  }
}

function randomFacadeMat() {
  return facadeMats[Math.floor(Math.random() * facadeMats.length)];
}

function buildBuilding(scene, origin, cols, levels, cell) {
  const gap = 0.02;
  const mat = randomFacadeMat();
  const size = { x: cell, y: cell, z: cell };
  for (let x = 0; x < cols; x++) {
    for (let z = 0; z < cols; z++) {
      for (let y = 0; y < levels; y++) {
        _p.set(
          origin.x + (x - (cols - 1) / 2) * (cell + gap),
          cell / 2 + y * (cell + gap),
          origin.z + (z - (cols - 1) / 2) * (cell + gap)
        );
        addChunk(scene, _p, size, null, false, mat);
      }
    }
  }
  const topY = levels * (cell + gap);
  const width = cols * (cell + gap);

  const tank = new THREE.Mesh(
    new THREE.CylinderGeometry(cell * 0.5, cell * 0.55, cell * 1.1, 12),
    new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.7, metalness: 0.3 })
  );
  tank.position.set(origin.x + width * 0.2, topY + cell * 0.55, origin.z - width * 0.15);
  tank.castShadow = true;
  scene.add(tank);

  const ac = new THREE.Mesh(
    chunkGeo,
    new THREE.MeshStandardMaterial({ color: 0x5a6070, roughness: 0.6, metalness: 0.4 })
  );
  ac.scale.set(cell * 0.9, cell * 0.5, cell * 0.9);
  ac.position.set(origin.x - width * 0.25, topY + cell * 0.25, origin.z + width * 0.2);
  ac.castShadow = true;
  scene.add(ac);

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.08, cell * 2.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.5, metalness: 0.6 })
  );
  antenna.position.set(origin.x, topY + cell * 1.2, origin.z + width * 0.3);
  scene.add(antenna);
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xff3020 })
  );
  beacon.position.set(origin.x, topY + cell * 2.4, origin.z + width * 0.3);
  scene.add(beacon);

  return { topY, width };
}

function buildRoundTower(scene, x, z, radius, height) {
  const world = getWorld();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, height / 2, z));
  world.createCollider(RAPIER.ColliderDesc.cylinder(height / 2, radius), body);

  const tex = facadeTexture('glass');
  tex.repeat.set(6, Math.max(4, Math.round(height / 3)));
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 1.04, height, 24),
    new THREE.MeshStandardMaterial({ map: tex, color: 0xd8e0f0, roughness: 0.6, metalness: 0.3 })
  );
  mesh.position.set(x, height / 2, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const crown = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.7, 0.14, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x66d4ff })
  );
  crown.position.set(x, height + 0.3, z);
  crown.rotation.x = Math.PI / 2;
  scene.add(crown);
}

const NEON_SIGNS = [
  { text: '居酒屋', color: '#ff3a6a' },
  { text: 'カラオケ', color: '#3ad4ff' },
  { text: 'ラーメン', color: '#ffd23a' },
  { text: '24時間', color: '#7aff8a' },
  { text: 'パチンコ', color: '#ff8a3a' },
  { text: 'ホテル', color: '#c07aff' },
  { text: '喫茶店', color: '#ff6abf' },
  { text: '薬局', color: '#4affd4' },
];

function buildNeonSign(scene, x, y, z, facing, signSpec, scale = 1, withLight = false) {
  const tex = neonTexture(signSpec.text, signSpec.color);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2 * scale, 1.28 * scale), mat);
  sign.position.set(x, y, z);
  sign.rotation.y = facing === 'x+' ? Math.PI / 2 : facing === 'x-' ? -Math.PI / 2 : facing === 'z+' ? 0 : Math.PI;
  scene.add(sign);
  if (withLight) {
    const glow = new THREE.PointLight(new THREE.Color(signSpec.color), 8, 12, 2);
    glow.position.set(x, y, z);
    scene.add(glow);
  }
}

function buildCar(scene, position, color) {
  const world = getWorld();
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z)
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.1, 0.35, 0.55), body);
  const mesh = new THREE.Mesh(
    chunkGeo,
    new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.6 })
  );
  mesh.scale.set(2.2, 0.7, 1.1);
  mesh.castShadow = true;
  scene.add(mesh);
  const cabin = new THREE.Mesh(
    chunkGeo,
    new THREE.MeshStandardMaterial({ color: 0x1c2430, roughness: 0.2, metalness: 0.4 })
  );
  cabin.scale.set(1.1, 0.5, 0.9);
  cabin.position.set(0, 0.6, 0);
  mesh.add(cabin);
  for (const sx of [-0.7, 0.7]) {
    for (const sz of [-0.45, 0.45]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.16, 10),
        new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.9 })
      );
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(sx, -0.28, sz);
      mesh.add(wheel);
    }
  }
  props.push({ body, mesh, kind: 'car', burning: 0 });
}

function buildLampPost(scene, position) {
  const world = getWorld();
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z)
  );
  world.createCollider(RAPIER.ColliderDesc.cylinder(1.8, 0.08), body);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 3.6, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.6, metalness: 0.5 })
  );
  mesh.castShadow = true;
  scene.add(mesh);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe8b0 })
  );
  bulb.position.y = 1.85;
  mesh.add(bulb);
  props.push({ body, mesh, kind: 'lamp', burning: 0 });
}

function buildTree(scene, position, scale = 1) {
  const world = getWorld();
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z)
  );
  world.createCollider(RAPIER.ColliderDesc.cylinder(1.2 * scale, 0.16 * scale), body);
  const mesh = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14 * scale, 0.2 * scale, 2.6 * scale, 7),
    new THREE.MeshStandardMaterial({ color: 0x4a3526, roughness: 0.9 })
  );
  trunk.castShadow = true;
  mesh.add(trunk);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x2a4a2e, roughness: 0.85 });
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(1.0 * scale, 1.8 * scale, 8), foliageMat);
  f1.position.y = 2.2 * scale;
  f1.castShadow = true;
  mesh.add(f1);
  const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.7 * scale, 1.3 * scale, 8), foliageMat);
  f2.position.y = 3.2 * scale;
  f2.castShadow = true;
  mesh.add(f2);
  scene.add(mesh);
  props.push({ body, mesh, kind: 'tree', burning: 0 });
}

function buildVendingMachine(scene, position, facing, glow) {
  const world = getWorld();
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z)
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.9, 0.4), body);
  const color = glow === 'red' ? 0xd83030 : 0x2a60c0;
  const mesh = new THREE.Mesh(
    chunkGeo,
    new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 })
  );
  mesh.scale.set(1.0, 1.8, 0.8);
  mesh.rotation.y = facing;
  mesh.castShadow = true;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 0.9),
    new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.9 })
  );
  panel.position.set(0, 0.25, 0.42);
  mesh.add(panel);
  scene.add(mesh);
  props.push({ body, mesh, kind: 'vending', burning: 0 });
}

function buildBusStop(scene, x, z, facing) {
  const world = getWorld();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, 1.1, z));
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.8, 1.1, 0.5), body);
  const metal = new THREE.MeshStandardMaterial({ color: 0x3c424e, roughness: 0.5, metalness: 0.5 });
  const g = new THREE.Group();
  for (const px of [-1.5, 1.5]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), metal);
    post.position.set(px, 1.2, 0);
    g.add(post);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.12, 1.3), metal);
  roof.position.set(0, 2.4, 0.1);
  roof.castShadow = true;
  g.add(roof);
  const bench = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.1, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.8 })
  );
  bench.position.set(0, 0.55, -0.15);
  g.add(bench);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.5),
    new THREE.MeshBasicMaterial({ map: neonTexture('バス停', '#3ad4ff'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  sign.position.set(0, 2.05, 0.35);
  g.add(sign);
  g.position.set(x, 0, z);
  g.rotation.y = facing;
  scene.add(g);
}

function buildPowerPoles(scene, side) {
  const x = side * 14.8;
  const zs = [];
  for (let z = -95; z <= 95; z += 24) {
    if (Math.abs(z) < 14) continue;
    zs.push(z);
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x353028, roughness: 0.85 });
  const cablePts = [];
  for (const z of zs) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 7.2, 7), poleMat);
    pole.position.set(x, 3.6, z);
    pole.castShadow = true;
    scene.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), poleMat);
    arm.position.set(x, 6.7, z);
    scene.add(arm);
  }
  // Cabos catenárias entre postes (visual)
  const cableMat = new THREE.LineBasicMaterial({ color: 0x11131a, transparent: true, opacity: 0.85 });
  for (let i = 0; i < zs.length - 1; i++) {
    for (const ox of [-0.7, 0.7]) {
      const pts = [];
      for (let s = 0; s <= 10; s++) {
        const p = s / 10;
        const z = zs[i] + (zs[i + 1] - zs[i]) * p;
        const sag = Math.sin(p * Math.PI) * 0.9;
        pts.push(new THREE.Vector3(x + ox, 6.7 - sag, z));
      }
      cablePts.push(new THREE.BufferGeometry().setFromPoints(pts));
    }
  }
  for (const geo of cablePts) scene.add(new THREE.Line(geo, cableMat));
}

function buildBillboard(scene, origin, topY, width, spec) {
  const tex = neonTexture(spec.text, spec.color);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.4), mat);
  board.position.set(origin.x, topY + 1.9, origin.z);
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(6.3, 2.7, 0.15),
    new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: 0.6, metalness: 0.4 })
  );
  frame.position.set(origin.x, topY + 1.9, origin.z - 0.12);
  scene.add(frame);
  scene.add(board);
}

// Viaduto destrutível: pilares fixos + tabuleiro cinemático.
// Explosões (wakeChunk) transformam tudo em dinâmico e a estrutura desaba.
function buildOverpass(scene, z) {
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x4a505c, roughness: 0.8, metalness: 0.1 });
  const pillarMat = colorMaterial(0x565c68);
  const deckY = 6.2;
  for (const px of [-9.5, 9.5]) {
    for (let i = 0; i < 3; i++) {
      addChunk(
        scene,
        new THREE.Vector3(px, 1.1 + i * 2.2, z),
        { x: 1.6, y: 2.2, z: 1.6 },
        null,
        false,
        pillarMat
      );
    }
  }
  const segCount = 8;
  const segW = 3.6;
  for (let i = 0; i < segCount; i++) {
    addChunk(
      scene,
      new THREE.Vector3(-(segCount - 1) * segW / 2 + i * segW, deckY, z),
      { x: segW, y: 0.7, z: 4.5 },
      null,
      false,
      deckMat,
      true // kinematic: fica flutuando até uma explosão acordar
    );
  }
  // Guarda-corpos visuais
  const railMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.7 });
  for (const rz of [-2.1, 2.1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(segCount * segW, 0.5, 0.12), railMat);
    rail.position.set(0, deckY + 0.6, z + rz);
    scene.add(rail);
  }
}

function buildStars(scene) {
  const n = 600;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 200 + Math.random() * 150;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = 60 + Math.random() * 160;
    positions[i * 3 + 2] = Math.sin(a) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xcdd8ff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.8,
  }));
  scene.add(stars);
}

export function buildArena(scene) {
  const world = getWorld();
  buildFacadeMaterials();

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 200), groundBody);
  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(400, 1, 400),
    new THREE.MeshStandardMaterial({ color: 0x272b38, roughness: 0.95 })
  );
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  scene.add(ground);

  // Avenida principal (eixo Z)
  const roadTex = asphaltTexture();
  roadTex.repeat.set(1, 33);
  const avenue = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 400),
    new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.92 })
  );
  avenue.rotation.x = -Math.PI / 2;
  avenue.position.y = 0.02;
  avenue.receiveShadow = true;
  scene.add(avenue);

  // Rua transversal (eixo X)
  const crossTex = asphaltTexture();
  crossTex.repeat.set(28, 1);
  const cross = new THREE.Mesh(
    new THREE.PlaneGeometry(300, 20),
    new THREE.MeshStandardMaterial({ map: crossTex, roughness: 0.92 })
  );
  cross.rotation.x = -Math.PI / 2;
  cross.rotation.z = Math.PI / 2;
  cross.position.y = 0.02;
  cross.receiveShadow = true;
  scene.add(cross);

  // Ruas laterais paralelas à avenida
  for (const sx of [-55, 55]) {
    const sideTex = asphaltTexture();
    sideTex.repeat.set(1, 33);
    const side = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 400),
      new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.92 })
    );
    side.rotation.x = -Math.PI / 2;
    side.position.set(sx, 0.02, 0);
    side.receiveShadow = true;
    scene.add(side);
  }

  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4d, roughness: 0.9 });
  for (const sx of [-13.6, 13.6]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 400), sidewalkMat);
    walk.position.set(sx, 0.08, 0);
    walk.receiveShadow = true;
    scene.add(walk);
  }
  for (const sz of [-11.6, 11.6]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(300, 0.16, 3.4), sidewalkMat);
    walk.position.set(0, 0.08, sz);
    walk.receiveShadow = true;
    scene.add(walk);
  }
  for (const sx of [-61.8, -50.2, 50.2, 61.8]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 400), sidewalkMat);
    walk.position.set(sx, 0.08, 0);
    walk.receiveShadow = true;
    scene.add(walk);
  }

  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe8e8d8, transparent: true, opacity: 0.75 });
  for (let i = -4; i <= 4; i++) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.5), stripeMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(i * 2.2, 0.035, 13.2);
    scene.add(stripe);
    const stripe2 = stripe.clone();
    stripe2.position.set(14.2, 0.035, i * 2.2);
    stripe2.rotation.z = Math.PI / 2;
    scene.add(stripe2);
    const stripe3 = stripe.clone();
    stripe3.position.set(i * 2.2, 0.035, -26.5);
    scene.add(stripe3);
  }

  buildStars(scene);

  // Núcleo da cidade (perto do cruzamento)
  const buildingSpots = [
    { x: -26, z: -16, cols: 3, levels: 12, cell: 1.5 },
    { x: 26, z: -20, cols: 3, levels: 9, cell: 1.5 },
    { x: -28, z: 16, cols: 2, levels: 15, cell: 1.6 },
    { x: 27, z: 14, cols: 2, levels: 11, cell: 1.5 },
    { x: -4, z: -42, cols: 3, levels: 8, cell: 1.4 },
    { x: -10, z: 38, cols: 3, levels: 7, cell: 1.4 },
    { x: 44, z: -4, cols: 2, levels: 16, cell: 1.4 },
    { x: -46, z: -4, cols: 2, levels: 13, cell: 1.5 },
    { x: 8, z: 40, cols: 2, levels: 10, cell: 1.5 },
    { x: 6, z: -44, cols: 2, levels: 12, cell: 1.4 },
    { x: -48, z: 34, cols: 2, levels: 9, cell: 1.6 },
    { x: 48, z: 32, cols: 2, levels: 14, cell: 1.5 },
  ];
  // Anel externo: torres altas e prédios baixos estilo shopping
  const outerSpots = [
    { x: -80, z: -34, cols: 3, levels: 14, cell: 1.5 },
    { x: 82, z: -38, cols: 2, levels: 18, cell: 1.5 },
    { x: -78, z: 34, cols: 2, levels: 10, cell: 1.6 },
    { x: 84, z: 32, cols: 3, levels: 8, cell: 1.5 },
    { x: -36, z: -72, cols: 3, levels: 16, cell: 1.5 },
    { x: 38, z: -74, cols: 2, levels: 20, cell: 1.4 },
    { x: -34, z: 74, cols: 3, levels: 12, cell: 1.5 },
    { x: 40, z: 72, cols: 2, levels: 15, cell: 1.5 },
    { x: -88, z: 20, cols: 2, levels: 11, cell: 1.6 },
    { x: 90, z: -22, cols: 2, levels: 13, cell: 1.5 },
    { x: -62, z: -60, cols: 4, levels: 4, cell: 1.5 },
    { x: 64, z: 58, cols: 4, levels: 3, cell: 1.6 },
    { x: -66, z: 62, cols: 2, levels: 9, cell: 1.5 },
    { x: 68, z: -64, cols: 2, levels: 10, cell: 1.5 },
    { x: 30, z: -96, cols: 3, levels: 22, cell: 1.5 },
    { x: -30, z: 96, cols: 2, levels: 19, cell: 1.5 },
    { x: 96, z: 18, cols: 2, levels: 12, cell: 1.5 },
    { x: -96, z: -18, cols: 2, levels: 14, cell: 1.5 },
  ];
  const allSpots = buildingSpots.concat(outerSpots);
  const billboardIdx = new Set([13, 15, 19, 22]); // alguns prédios ganham outdoor no topo
  let bi = 0;
  for (const b of allSpots) {
    const info = buildBuilding(scene, new THREE.Vector3(b.x, 0, b.z), b.cols, b.levels, b.cell);
    if (billboardIdx.has(bi)) {
      buildBillboard(scene, new THREE.Vector3(b.x, 0, b.z), info.topY, info.width, NEON_SIGNS[(bi * 3 + 1) % NEON_SIGNS.length]);
    }
    bi++;
  }

  buildRoundTower(scene, -58, -30, 4.5, 34);
  buildRoundTower(scene, 58, 24, 4, 28);
  buildRoundTower(scene, 40, -48, 5, 40);
  buildRoundTower(scene, -110, 60, 5, 44);
  buildRoundTower(scene, 110, -60, 4.5, 36);
  buildRoundTower(scene, -105, -80, 4, 30);
  buildRoundTower(scene, 105, 82, 5, 48);

  // Viadutos destrutíveis cruzando a avenida
  buildOverpass(scene, -30);
  buildOverpass(scene, 42);

  let signIdx = 0;
  for (const b of allSpots) {
    if (Math.abs(b.x) < 15) continue;
    const facing = b.x > 0 ? 'x-' : 'x+';
    const sx = b.x + (b.x > 0 ? -1 : 1) * (b.cols * 1.55 / 2 + 0.4);
    const spec = NEON_SIGNS[signIdx % NEON_SIGNS.length];
    buildNeonSign(scene, sx, 3.4 + (signIdx % 3) * 2.4, b.z, facing, spec, 0.9 + (signIdx % 2) * 0.35, signIdx < 5);
    signIdx++;
  }

  const rubbleSpots = [
    { x: 6, z: -6 }, { x: -5, z: 8 }, { x: 12, z: 4 }, { x: -14, z: -8 },
    { x: 2, z: 16 }, { x: -18, z: 20 }, { x: 16, z: -24 }, { x: -2, z: -20 },
    { x: 30, z: -50 }, { x: -32, z: -56 }, { x: 36, z: 44 }, { x: -30, z: 58 },
    { x: 55, z: -20 }, { x: -58, z: 24 }, { x: 20, z: -80 }, { x: -22, z: 84 },
  ];
  for (const r of rubbleSpots) {
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const s = 0.4 + Math.random() * 0.8;
      const color = [0x8a8f9c, 0x767b88][Math.floor(Math.random() * 2)];
      addChunk(
        scene,
        new THREE.Vector3(r.x + (Math.random() - 0.5) * 3, s / 2, r.z + (Math.random() - 0.5) * 3),
        { x: s, y: s, z: s },
        color,
        false
      );
    }
  }

  // Carros na avenida e na rua transversal (táxi, polícia, civis)
  const carColors = [0xb0322a, 0x2a55b0, 0xd8d8d8, 0xe0a020, 0x3a3f4a, 0x1a1c22, 0x206030, 0xd8d8d8];
  for (let i = 0; i < 10; i++) {
    const x = i % 2 === 0 ? -8 : 8;
    const z = -88 + i * 19 + Math.random() * 3;
    buildCar(scene, new THREE.Vector3(x + (Math.random() - 0.5) * 2, 0.4, z), carColors[i % carColors.length]);
  }
  for (let i = 0; i < 6; i++) {
    const z = i % 2 === 0 ? -6 : 6;
    const x = -70 + i * 26 + Math.random() * 3;
    buildCar(scene, new THREE.Vector3(x, 0.4, z + (Math.random() - 0.5) * 2), carColors[(i + 3) % carColors.length]);
  }

  // Postes de luz
  for (let i = 0; i < 16; i++) {
    const z = -95 + i * 12.5;
    if (Math.abs(z) > 13) buildLampPost(scene, new THREE.Vector3(i % 2 === 0 ? -11.8 : 11.8, 1.8, z));
  }
  for (let i = 0; i < 8; i++) {
    const x = -60 + i * 16;
    buildLampPost(scene, new THREE.Vector3(x, 1.8, i % 2 === 0 ? -10.8 : 10.8));
  }
  for (const sx of [-53, 53]) {
    for (let i = 0; i < 5; i++) {
      const z = -70 + i * 34;
      if (Math.abs(z) > 13) buildLampPost(scene, new THREE.Vector3(sx, 1.8, z));
    }
  }

  // Árvores nas calçadas da avenida
  for (let i = 0; i < 14; i++) {
    const z = -90 + i * 14;
    if (Math.abs(z) < 14) continue;
    const x = i % 2 === 0 ? -15.4 : 15.4;
    buildTree(scene, new THREE.Vector3(x, 1.3, z + (Math.random() - 0.5) * 3), 0.9 + Math.random() * 0.4);
  }

  // Máquinas de venda automática perto dos prédios do núcleo
  const vendingSpots = [
    { x: 15.6, z: -18, f: Math.PI / 2, g: 'red' },
    { x: 15.6, z: -16.4, f: Math.PI / 2, g: 'blue' },
    { x: -15.6, z: 20, f: -Math.PI / 2, g: 'blue' },
    { x: -15.6, z: 21.6, f: -Math.PI / 2, g: 'red' },
    { x: 24, z: 12.4, f: 0, g: 'red' },
    { x: -24, z: -14, f: Math.PI, g: 'blue' },
  ];
  for (const v of vendingSpots) {
    buildVendingMachine(scene, new THREE.Vector3(v.x, 0.9, v.z), v.f, v.g);
  }

  // Pontos de ônibus nos dois lados da avenida
  buildBusStop(scene, 13.6, -20, 0);
  buildBusStop(scene, -13.6, 24, Math.PI);

  // Postes de energia com cabos nas laterais da avenida
  buildPowerPoles(scene, -1);
  buildPowerPoles(scene, 1);
}

export function syncArena() {
  for (const c of chunks) {
    if (c.removed || !c.isDynamic) continue;
    writeChunkMatrix(c);
    // Congela detritos parados de volta para fixed: mantém a física barata
    // depois da destruição (explosões futuras os reacordam via wakeChunk)
    if (c.body.isSleeping()) {
      c.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
      c.isDynamic = false;
    }
  }
  for (const g of instanceGroups.values()) {
    if (g.dirty) {
      g.imesh.instanceMatrix.needsUpdate = true;
      g.imesh.count = g.count;
      g.dirty = false;
    }
  }
  for (const p of props) {
    const t = p.body.translation();
    const r = p.body.rotation();
    p.mesh.position.set(t.x, t.y, t.z);
    p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
