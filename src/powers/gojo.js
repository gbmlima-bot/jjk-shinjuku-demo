import * as THREE from 'three';
import { chunks, props, wakeChunk, removeChunk } from '../arena.js';
import { burst, shake, smoke, ring, flashSphere, arcs, debrisBurst, scorch, hitStop, fire } from '../fx.js';
import { sfx } from '../audio.js';
import { playCinematic } from '../cinematics.js';

export function applyExplosion(scene, center, radius, force, extraBodies = []) {
  const apply = (body, pos) => {
    const dx = pos.x - center.x, dy = pos.y - center.y, dz = pos.z - center.z;
    const d = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.5);
    if (d > radius) return;
    const f = force / (1 + d * 0.35);
    body.applyImpulse({ x: (dx / d) * f, y: (dy / d) * f + f * 0.35, z: (dz / d) * f }, true);
    body.applyTorqueImpulse({ x: Math.random() * f * 0.2, y: Math.random() * f * 0.1, z: Math.random() * f * 0.2 }, true);
  };

  let dust = 0;
  for (const c of chunks) {
    if (c.removed) continue;
    const t = c.body.translation();
    const dx = t.x - center.x, dy = t.y - center.y, dz = t.z - center.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > radius * radius) continue;
    wakeChunk(c);
    apply(c.body, t);
    // Poeira saindo dos blocos atingidos (limitada para não estourar o pool)
    if (dust < 8 && d2 < radius * radius * 0.3) {
      smoke(scene, new THREE.Vector3(t.x, t.y, t.z), { count: 8, speed: 2.5, size: 0.7, life: 1.6 });
      dust++;
    }
  }
  for (const p of props) {
    const t = p.body.translation();
    const d = Math.max(Math.hypot(t.x - center.x, t.y - center.y, t.z - center.z), 0.5);
    apply(p.body, t);
    // Carros/árvores/máquinas pegam fogo quando muito perto da explosão
    if (d < radius * 0.8 && !p.burning) {
      p.burning = 1;
      fire(scene, () => p.body.translation(), { duration: 5, rate: 12, size: 0.45 });
      if (p.kind === 'car') {
        burst(scene, new THREE.Vector3(t.x, t.y + 0.6, t.z), { count: 40, color: 0xff9a30, speed: 12, life: 0.8, size: 0.5 });
        smoke(scene, new THREE.Vector3(t.x, t.y + 0.6, t.z), { count: 16, color: 0x181410, speed: 4, life: 2.5, size: 1.2 });
      }
    }
  }
  for (const b of extraBodies) {
    apply(b, b.translation());
  }
  // Explosões perto do chão deixam cratera de queimadura
  if (center.y < 4) {
    scorch(scene, center, { radius: Math.min(10, radius * 0.55), life: 14 });
  }
}

export function createGojoPowers(ctx) {
  const { scene, gojo, sukuna } = ctx;

  const infinitySphere = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 24, 18),
    new THREE.MeshBasicMaterial({
      color: 0x88bbff, transparent: true, opacity: 0.08,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })
  );
  scene.add(infinitySphere);

  const infinityRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.04, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0xaad4ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending })
  );
  scene.add(infinityRing);

  const infinityRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(1.9, 0.02, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0x6688ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending })
  );
  scene.add(infinityRing2);

  const attractors = [];
  const purples = [];
  let voidState = null;
  let infinityOn = true;

  const voidDome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0x101028, transparent: true, opacity: 0.55,
      side: THREE.BackSide, depthWrite: false,
    })
  );
  voidDome.visible = false;
  scene.add(voidDome);

  const voidRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.02, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0x8899ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending })
  );
  voidRing1.visible = false;
  scene.add(voidRing1);

  const voidRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.015, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0x5566dd, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending })
  );
  voidRing2.visible = false;
  scene.add(voidRing2);

  function applyInfinity(dt) {
    if (!infinityOn) return;
    const gt = gojo.body.translation();
    const R = 2.2;
    const bodies = [];
    for (const c of chunks) if (!c.removed && c.isDynamic) bodies.push(c.body);
    for (const p of props) bodies.push(p.body);
    bodies.push(sukuna.body);
    for (const proj of ctx.projectiles) if (!proj.dead) bodies.push(proj.body);

    for (const body of bodies) {
      const t = body.translation();
      const dx = t.x - gt.x, dy = t.y - gt.y, dz = t.z - gt.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > R + 1.2 || d < 0.2) continue;
      const f = (60 / (d * d)) * dt * 60;
      body.applyImpulse({ x: (dx / d) * f * 0.016, y: (dy / d) * f * 0.016 + 0.02, z: (dz / d) * f * 0.016 }, true);
      if (d < R && Math.random() < 0.12) {
        burst(scene, new THREE.Vector3(t.x, t.y, t.z), {
          count: 2, color: 0xaad4ff, speed: 2, gravity: 0, life: 0.3, size: 0.2,
        });
      }
    }
  }

  function toggleInfinity() {
    infinityOn = !infinityOn;
    ctx.ui.toast(infinityOn ? 'Infinity: ATIVO' : 'Infinity: desligado');
  }

  function castBlue(target) {
    ctx.gojoAnim.cast(0, 0.9);
    const t = target.clone();
    t.y = Math.max(t.y, 1.2);

    const orbGroup = new THREE.Group();
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0x4aa0ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
    );
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 })
    );
    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.05, 8, 40),
      new THREE.MeshBasicMaterial({ color: 0x77bbff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending })
    );
    const ringB = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.03, 8, 40),
      new THREE.MeshBasicMaterial({ color: 0x2a66cc, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending })
    );
    ringB.rotation.x = Math.PI / 2;
    orbGroup.add(orb, core, ringA, ringB);
    orbGroup.position.copy(t);
    scene.add(orbGroup);

    burst(scene, t, { count: 60, color: 0x4aa0ff, speed: 16, life: 1.1, inward: true, size: 0.25 });
    burst(scene, t, { count: 24, color: 0xffffff, speed: 10, life: 0.8, inward: true, size: 0.15, gravity: 0 });

    attractors.push({ pos: t, group: orbGroup, ringA, ringB, age: 0, duration: 1.8, streamAcc: 0 });
    sfx('blink');
    ctx.ui.toast('Lapse: AZUL — atração máxima');
  }

  function castRed(target) {
    ctx.gojoAnim.cast(1, 0.6);
    const gt = gojo.body.translation();
    const dir = new THREE.Vector3().subVectors(target, new THREE.Vector3(gt.x, gt.y, gt.z)).normalize();
    const center = new THREE.Vector3(gt.x, gt.y, gt.z).lerp(target, 0.35);
    center.y = Math.max(center.y, 1);

    applyExplosion(scene, center, 14, 26, [sukuna.body]);
    ctx.sukunaAI.knockback(1.2);
    if (ctx.combat) {
      const st = sukuna.body.translation();
      if (Math.hypot(st.x - center.x, st.y - center.y, st.z - center.z) < 14) {
        ctx.combat.damage('sukuna', 18);
      }
    }

    flashSphere(scene, center, { color: 0xff6a5a, maxScale: 8, life: 0.45 });
    flashSphere(scene, center, { color: 0xffffff, maxScale: 3, startScale: 0.3, life: 0.3 });
    ring(scene, new THREE.Vector3(center.x, 0.05, center.z), { color: 0xff5040, maxScale: 16, life: 0.8 });
    ring(scene, center, { color: 0xff8877, maxScale: 10, life: 0.6, normal: dir });
    arcs(scene, center, { count: 10, length: 9, color: 0xffb0a0, dir, life: 0.25 });
    burst(scene, center, { count: 110, color: 0xff4a3a, speed: 28, life: 1.1, size: 0.4, dir });
    burst(scene, center, { count: 40, color: 0xffd0a0, speed: 18, life: 0.7, size: 0.25, dir, gravity: -1 });
    smoke(scene, center, { count: 22, color: 0x2a1a18, speed: 4, life: 2.2, size: 1.4 });
    debrisBurst(scene, center, { count: 16, force: 16, dir });
    scorch(scene, center, { radius: 5 });
    shake(0.9);
    hitStop(0.08);
    sfx('explosion');
    ctx.ui.toast('Reversal: VERMELHO — repulsão');
  }

  function castPurple(dir) {
    ctx.gojoAnim.cast(0, 0.8);
    const gt = gojo.body.translation();
    const start = new THREE.Vector3(gt.x, gt.y + 0.5, gt.z);

    const orbGroup = new THREE.Group();
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0xb050ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending })
    );
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    const mid = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x8830ee, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending })
    );
    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(3, 0.12, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xd080ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending })
    );
    const ringB = new THREE.Mesh(
      new THREE.TorusGeometry(3.4, 0.06, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x6020aa, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending })
    );
    ringB.rotation.x = Math.PI / 2;
    orbGroup.add(orb, core, mid, ringA, ringB);
    orbGroup.position.copy(start);
    scene.add(orbGroup);

    arcs(scene, start, { count: 8, length: 5, color: 0xd080ff, life: 0.3 });
    burst(scene, start, { count: 50, color: 0xb050ff, speed: 12, life: 0.8, size: 0.35, gravity: 0 });

    purples.push({
      eraser: true, mesh: orbGroup, ringA, ringB, pos: start, dir: dir.clone().normalize(),
      speed: 9, radius: 3.2, age: 0, life: 6.5,
    });
    shake(0.5);
    sfx('domain');
    playCinematic({
      duration: 2.2, timeScale: 0.35,
      focusA: new THREE.Vector3(gt.x, gt.y, gt.z),
      radius: 6, rise: 1.8,
    });
    ctx.ui.toast('Hollow: ROXO — massa imaginária');
  }

  function castVoid() {
    if (voidState) return;
    ctx.gojoAnim.cast(1, 1.2);
    sfx('domain');
    const gt = gojo.body.translation();
    voidState = { center: new THREE.Vector3(gt.x, gt.y, gt.z), radius: 1, maxRadius: 26, age: 0, duration: 8, tick: 0 };
    voidDome.visible = true;
    voidRing1.visible = true;
    voidRing2.visible = true;
    ctx.sukunaAI.stun(8);
    if (ctx.combat) ctx.combat.damage('sukuna', 8);
    ctx.ui.toast('Expansão de Domínio: UNLIMITED VOID');
    burst(scene, voidState.center, { count: 160, color: 0x8899ff, speed: 20, life: 1.8, size: 0.3 });
    burst(scene, voidState.center, { count: 60, color: 0xffffff, speed: 10, life: 1.2, size: 0.2, gravity: 0 });
    ring(scene, new THREE.Vector3(voidState.center.x, 0.05, voidState.center.z), { color: 0x8899ff, maxScale: 26, life: 1.2 });
    flashSphere(scene, new THREE.Vector3(gt.x, gt.y + 1, gt.z), { color: 0x8899ff, maxScale: 4, life: 0.6 });
    shake(0.6);
    playCinematic({
      duration: 2.6, timeScale: 0.3,
      focusA: new THREE.Vector3(gt.x, gt.y, gt.z),
      radius: 8, rise: 2.4,
    });
  }

  function update(dt, t) {
    const gt = gojo.body.translation();
    infinitySphere.position.set(gt.x, gt.y, gt.z);
    infinityRing.position.copy(infinitySphere.position);
    infinityRing.rotation.y = t * 0.8;
    infinityRing.rotation.x = Math.PI / 2 + Math.sin(t * 0.5) * 0.3;
    infinityRing2.position.copy(infinitySphere.position);
    infinityRing2.rotation.x = -t * 0.6;
    infinityRing2.rotation.z = Math.sin(t * 0.7) * 0.4;
    const pulse = 0.06 + Math.sin(t * 3) * 0.025;
    infinitySphere.material.opacity = infinityOn ? pulse : 0;
    infinityRing.material.opacity = infinityOn ? 0.4 + Math.sin(t * 3) * 0.15 : 0;
    infinityRing2.material.opacity = infinityOn ? 0.25 + Math.sin(t * 4.2) * 0.1 : 0;

    applyInfinity(dt);

    for (let i = attractors.length - 1; i >= 0; i--) {
      const a = attractors[i];
      a.age += dt;
      a.group.scale.setScalar(1 + Math.sin(a.age * 20) * 0.12 + a.age * 0.1);
      a.ringA.rotation.x += dt * 6;
      a.ringA.rotation.y += dt * 3;
      a.ringB.rotation.z += dt * 4;
      a.ringB.rotation.x = Math.PI / 2 + Math.sin(a.age * 5) * 0.4;

      a.streamAcc += dt;
      if (a.streamAcc > 0.12) {
        a.streamAcc = 0;
        burst(scene, a.pos, { count: 14, color: 0x5ab0ff, speed: 10, life: 0.5, size: 0.2, inward: true, gravity: 0 });
        arcs(scene, a.pos, { count: 3, length: 3, color: 0x77bbff, life: 0.12 });
      }

      const bodies = [];
      for (const c of chunks) if (!c.removed && c.isDynamic) bodies.push(c.body);
      for (const p of props) bodies.push(p.body);
      bodies.push(sukuna.body);
      for (const body of bodies) {
        const bt = body.translation();
        const dx = a.pos.x - bt.x, dy = a.pos.y - bt.y, dz = a.pos.z - bt.z;
        const d = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.8);
        if (d > 16) continue;
        const f = (90 / (d * d)) * dt * 60 * 0.016;
        const tx = -dz / d, tz = dx / d;
        body.applyImpulse({ x: (dx / d) * f + tx * f * 0.5, y: (dy / d) * f, z: (dz / d) * f + tz * f * 0.5 }, true);
      }
      for (const c of chunks) {
        if (c.removed || c.isDynamic) continue;
        const bt = c.body.translation();
        const d = Math.hypot(a.pos.x - bt.x, a.pos.y - bt.y, a.pos.z - bt.z);
        if (d < 10) wakeChunk(c);
      }

      if (a.age >= a.duration) {
        applyExplosion(scene, a.pos, 12, 30, [sukuna.body]);
        ctx.sukunaAI.knockback(1);
        if (ctx.combat) {
          const st = sukuna.body.translation();
          if (Math.hypot(st.x - a.pos.x, st.y - a.pos.y, st.z - a.pos.z) < 12) {
            ctx.combat.damage('sukuna', 14);
          }
        }
        flashSphere(scene, a.pos, { color: 0x5ab0ff, maxScale: 9, life: 0.5 });
        flashSphere(scene, a.pos, { color: 0xffffff, maxScale: 3, startScale: 0.4, life: 0.3 });
        ring(scene, new THREE.Vector3(a.pos.x, 0.05, a.pos.z), { color: 0x5ab0ff, maxScale: 15, life: 0.8 });
        ring(scene, a.pos, { color: 0xaad4ff, maxScale: 8, life: 0.6 });
        arcs(scene, a.pos, { count: 12, length: 8, color: 0xbbddff, life: 0.3 });
        burst(scene, a.pos, { count: 130, color: 0x5ab0ff, speed: 32, life: 1.2, size: 0.45 });
        burst(scene, a.pos, { count: 50, color: 0xffffff, speed: 20, life: 0.8, size: 0.25 });
        smoke(scene, a.pos, { count: 26, color: 0x1a2030, speed: 4, life: 2.5, size: 1.5 });
        debrisBurst(scene, a.pos, { count: 18, force: 18 });
        scorch(scene, a.pos, { radius: 4.5 });
        shake(0.9);
        hitStop(0.09);
        scene.remove(a.group);
        attractors.splice(i, 1);
      }
    }

    for (let i = purples.length - 1; i >= 0; i--) {
      const p = purples[i];
      p.age += dt;
      if (p.flashOnly) {
        p.mesh.scale.setScalar(1 + p.age * p.grow);
        p.mesh.material.opacity = Math.max(0, 0.9 - p.age * 2.5);
        if (p.age >= p.life) { scene.remove(p.mesh); purples.splice(i, 1); }
        continue;
      }
      p.pos.addScaledVector(p.dir, p.speed * dt);
      p.mesh.position.copy(p.pos);
      p.ringA.rotation.y += dt * 5;
      p.ringA.rotation.x += dt * 2;
      p.ringB.rotation.z += dt * 3.5;
      p.ringB.rotation.x = Math.PI / 2 + Math.sin(t * 3) * 0.5;

      let erased = 0;
      for (const c of chunks) {
        if (c.removed) continue;
        const bt = c.body.translation();
        const d = Math.hypot(p.pos.x - bt.x, p.pos.y - bt.y, p.pos.z - bt.z);
        const chunkR = Math.max(c.size.x, c.size.y, c.size.z) * 0.5;
        if (d < p.radius + chunkR && erased < 14) {
          removeChunk(scene, c);
          burst(scene, new THREE.Vector3(bt.x, bt.y, bt.z), {
            count: 14, color: 0xb050ff, speed: 9, life: 0.8, size: 0.3, gravity: 0,
          });
          burst(scene, new THREE.Vector3(bt.x, bt.y, bt.z), {
            count: 8, color: 0x888899, speed: 4, life: 1.6, size: 0.4, additive: false,
          });
          erased++;
        }
      }
      for (const prop of props) {
        const bt = prop.body.translation();
        const d = Math.hypot(p.pos.x - bt.x, p.pos.y - bt.y, p.pos.z - bt.z);
        if (d < p.radius + 1.5 && !prop.disintegrated) {
          prop.disintegrated = true;
          prop.body.applyImpulse({ x: p.dir.x * 40, y: 20, z: p.dir.z * 40 }, true);
          burst(scene, new THREE.Vector3(bt.x, bt.y, bt.z), {
            count: 30, color: 0xd080ff, speed: 14, life: 1, size: 0.35, gravity: 0,
          });
        }
      }
      if (Math.random() < 0.6) {
        burst(scene, p.pos, { count: 4, color: 0xd080ff, speed: 7, life: 0.5, size: 0.35, gravity: 0, inward: true });
        arcs(scene, p.pos, { count: 2, length: 4, color: 0xb050ff, life: 0.15 });
      }

      const st = sukuna.body.translation();
      if (Math.hypot(p.pos.x - st.x, p.pos.y - st.y, p.pos.z - st.z) < p.radius + 0.8) {
        sukuna.body.applyImpulse({ x: p.dir.x * 60, y: 15, z: p.dir.z * 60 }, true);
        ctx.sukunaAI.knockback(1.5);
        if (ctx.combat) ctx.combat.damage('sukuna', 35);
        flashSphere(scene, p.pos, { color: 0xb050ff, maxScale: 10, life: 0.6 });
        ring(scene, p.pos, { color: 0xd080ff, maxScale: 12, life: 0.7 });
        arcs(scene, p.pos, { count: 14, length: 9, color: 0xe0a0ff, life: 0.35 });
        burst(scene, p.pos, { count: 90, color: 0xff3030, speed: 20, life: 1 });
        burst(scene, p.pos, { count: 60, color: 0xb050ff, speed: 26, life: 1.2, size: 0.45 });
        ctx.ui.toast('Roxo acertou Sukuna em cheio!');
        shake(1);
        hitStop(0.12);
        p.age = p.life;
      }

      if (p.age >= p.life) {
        flashSphere(scene, p.pos, { color: 0xb050ff, maxScale: 8, life: 0.5 });
        burst(scene, p.pos, { count: 90, color: 0xb050ff, speed: 24, life: 1, size: 0.4, gravity: 0 });
        smoke(scene, p.pos, { count: 18, color: 0x20102a, speed: 3, life: 2, size: 1.3 });
        scene.remove(p.mesh);
        purples.splice(i, 1);
      }
    }

    if (voidState) {
      voidState.age += dt;
      voidState.radius = Math.min(voidState.maxRadius, voidState.radius + dt * 40);
      voidDome.position.copy(voidState.center);
      voidDome.scale.setScalar(voidState.radius);
      voidRing1.position.copy(voidState.center);
      voidRing1.scale.setScalar(voidState.radius * 0.7);
      voidRing1.rotation.x = t * 0.4;
      voidRing1.rotation.y = t * 0.6;
      voidRing2.position.copy(voidState.center);
      voidRing2.scale.setScalar(voidState.radius * 0.45);
      voidRing2.rotation.x = Math.PI / 2 + t * 0.3;
      voidRing2.rotation.z = t * 0.5;

      if (Math.random() < 0.5) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * voidState.radius * 0.8;
        burst(scene, new THREE.Vector3(
          voidState.center.x + Math.cos(a) * r,
          1 + Math.random() * 12,
          voidState.center.z + Math.sin(a) * r
        ), { count: 3, color: 0xaabbff, speed: 0.5, gravity: 0.3, life: 0.9, size: 0.3 });
        burst(scene, new THREE.Vector3(
          voidState.center.x + Math.cos(a + 2) * r * 0.7,
          1 + Math.random() * 8,
          voidState.center.z + Math.sin(a + 2) * r * 0.7
        ), { count: 2, color: 0xffffff, speed: 0.3, gravity: 0.2, life: 0.7, size: 0.2 });
      }
      if (Math.random() < 0.15) {
        burst(scene, voidState.center, { count: 6, color: 0x8899ff, speed: 8, life: 0.8, size: 0.25, inward: true, gravity: 0 });
      }
      if (voidState.age >= voidState.duration) {
        voidDome.visible = false;
        voidRing1.visible = false;
        voidRing2.visible = false;
        voidState = null;
        ctx.ui.toast('Unlimited Void dissipado');
      }
      if (voidState) {
        voidState.tick -= dt;
        if (voidState.tick <= 0) {
          voidState.tick = 0.6;
          if (ctx.combat) {
            const st = sukuna.body.translation();
            const d = Math.hypot(st.x - voidState.center.x, st.z - voidState.center.z);
            if (d < voidState.radius) ctx.combat.damage('sukuna', 1);
          }
        }
      }
    }
  }

  return {
    update,
    toggleInfinity,
    castBlue,
    castRed,
    castPurple,
    castVoid,
    get infinityOn() { return infinityOn; },
  };
}
