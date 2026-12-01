import * as THREE from 'three';
import { getWorld, RAPIER } from '../physics.js';
import { chunks, props, sliceChunk, wakeChunk } from '../arena.js';
import { burst, shake, smoke, fire, ring, flashSphere, arcs, debrisBurst, scorch, hitStop } from '../fx.js';
import { sfx } from '../audio.js';
import { playCinematic } from '../cinematics.js';
import { applyExplosion } from './gojo.js';

export function createSukunaAI(ctx, opts = {}) {
  const { scene, gojo, sukuna } = ctx;
  const playerControlled = !!opts.playerControlled;
  const world = getWorld();

  const slashFlashes = [];
  const pending = [];
  let shrineState = null;
  let stunTimer = 0;
  let knockbackTimer = 0;
  let act = 0;
  let attackTimer = 2;
  let spectacleTimer = 4;
  let guardTimer = 0;
  let guardRoll = 4;

  const shrineDome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0x401010, transparent: true, opacity: 0.35,
      side: THREE.BackSide, depthWrite: false,
    })
  );
  shrineDome.visible = false;
  scene.add(shrineDome);

  function buildGate() {
    const gate = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x2a1414, roughness: 0.7, emissive: 0x180606 });
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 5, 8), wood);
      pillar.position.set(side * 1.8, 2.5, 0);
      gate.add(pillar);
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.2, 6), wood);
      horn.position.set(side * 1.8, 5.4, 0);
      gate.add(horn);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.4, 0.5), wood);
    beam.position.y = 4.6;
    gate.add(beam);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(4, 0.3, 0.4), wood);
    beam2.position.y = 3.6;
    gate.add(beam2);
    const skull = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xd8cfc0, roughness: 0.5, emissive: 0x402020 })
    );
    skull.position.y = 4.95;
    gate.add(skull);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xff2020 })
      );
      eye.position.set(side * 0.22, 4.98, 0.5);
      gate.add(eye);
    }
    return gate;
  }

  function stun(duration) {
    stunTimer = Math.max(stunTimer, duration);
    ctx.ui.toast('Sukuna atordoado pelo Void!');
  }

  function slashFlash(target, normal, range) {
    const flashGeo = new THREE.PlaneGeometry(range * 2.4, 0.12);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const flash = new THREE.Mesh(flashGeo, flashMat);
    flash.position.set(target.x, target.y + 1, target.z);
    flash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    flash.rotateX(Math.random() * Math.PI);
    scene.add(flash);
    slashFlashes.push({ mesh: flash, age: 0, life: 0.4 });

    const glowGeo = new THREE.PlaneGeometry(range * 2.4, 0.5);
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xff8899, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.copy(flash.position);
    glow.quaternion.copy(flash.quaternion);
    scene.add(glow);
    slashFlashes.push({ mesh: glow, age: 0, life: 0.3 });
  }

  function sliceOnce(target, opts = {}) {
    const range = opts.range ?? 5;
    const normal = opts.normal ?? new THREE.Vector3(
      Math.random() * 2 - 1,
      (Math.random() - 0.3) * 0.6,
      Math.random() * 2 - 1
    ).normalize();
    if (Math.abs(normal.y) < 0.2) normal.y = 0.2;

    const thickness = 1.4;
    let sliced = 0;
    for (const c of chunks) {
      if (c.removed || sliced >= 10) continue;
      const t = c.body.translation();
      const dx = t.x - target.x, dy = t.y - target.y, dz = t.z - target.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > range * range) continue;
      const planeDist = Math.abs(dx * normal.x + dy * normal.y + dz * normal.z);
      const chunkR = Math.max(c.size.x, c.size.y, c.size.z) * 0.6;
      if (planeDist < thickness / 2 + chunkR) {
        sliceChunk(scene, c, normal, 14);
        burst(scene, new THREE.Vector3(t.x, t.y, t.z), {
          count: 10, color: 0x888899, speed: 6, life: 1, size: 0.3, additive: false,
        });
        sliced++;
      }
    }

    slashFlash(target, normal, range);
    sfx('slash');
    arcs(scene, new THREE.Vector3(target.x, target.y + 1, target.z), {
      count: 3, length: range * 0.8, color: 0xffe0e0, life: 0.15,
    });
    burst(scene, new THREE.Vector3(target.x, target.y + 1, target.z), {
      count: 28, color: 0xffe0e0, speed: 15, life: 0.6, size: 0.2,
    });
    smoke(scene, new THREE.Vector3(target.x, target.y + 1, target.z), {
      count: 8, color: 0x30323a, speed: 2.5, life: 1.6, size: 0.9,
    });
    debrisBurst(scene, new THREE.Vector3(target.x, target.y + 0.5, target.z), {
      count: 6, force: 8, life: 2.5,
    });
    shake(0.3);

    const gt = gojo.body.translation();
    const gojoDist = Math.hypot(gt.x - target.x, gt.y - target.y, gt.z - target.z);
    if (gojoDist < range * 0.75 && ctx.combat) {
      const blocked = ctx.gojoPowers && ctx.gojoPowers.infinityOn;
      if (blocked) {
        burst(scene, new THREE.Vector3(gt.x, gt.y + 1, gt.z), {
          count: 18, color: 0xaad4ff, speed: 6, life: 0.5, size: 0.25, gravity: 0,
        });
        ctx.combat.damage('gojo', 2);
      } else {
        ctx.combat.damage('gojo', 8);
      }
    }
    return sliced;
  }

  function slashWeb(target, opts = {}) {
    const range = opts.range ?? 5;
    const count = opts.count ?? (2 + Math.floor(Math.random() * 3));
    const baseNormal = new THREE.Vector3(
      Math.random() * 2 - 1,
      (Math.random() - 0.3) * 0.6,
      Math.random() * 2 - 1
    ).normalize();
    for (let i = 0; i < count; i++) {
      const jitter = new THREE.Vector3(
        baseNormal.x + (Math.random() - 0.5) * 0.5,
        baseNormal.y + (Math.random() - 0.5) * 0.3,
        baseNormal.z + (Math.random() - 0.5) * 0.5
      ).normalize();
      const offset = new THREE.Vector3(
        target.x + (Math.random() - 0.5) * 2.5,
        target.y + (Math.random() - 0.5) * 2,
        target.z + (Math.random() - 0.5) * 2.5
      );
      pending.push({ delay: i * 0.07, fn: () => sliceOnce(offset, { range, normal: jitter }) });
    }
    if (Math.random() < 0.4) {
      pending.push({
        delay: count * 0.07,
        fn: () => hitStop(0.05),
      });
    }
  }

  function castCleave(target) {
    ctx.sukunaAnim.cast('cross');
    sfx('cleave');
    ctx.ui.toast('Sukuna: CLEAVE — corte adaptado');
    const normal = new THREE.Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5).normalize();
    sliceOnce(target, { range: 7, normal });
    sliceOnce({ x: target.x, y: target.y + 1, z: target.z }, {
      range: 6,
      normal: new THREE.Vector3(-normal.x, 0.4, -normal.z).normalize(),
    });
    hitStop(0.1);
    const gt = gojo.body.translation();
    const d = Math.hypot(gt.x - target.x, gt.y - target.y, gt.z - target.z);
    if (d < 7 && ctx.combat) {
      ctx.combat.damage('gojo', 18);
      burst(scene, new THREE.Vector3(gt.x, gt.y + 1, gt.z), {
        count: 40, color: 0xff3030, speed: 12, life: 0.8, size: 0.3,
      });
    }
  }

  function castSpiderweb(target) {
    ctx.sukunaAnim.cast('jab');
    sfx('cleave');
    ctx.ui.toast('Sukuna: SPIDERWEB — a cratera de teia');
    const center = new THREE.Vector3(target.x, 0.5, target.z);
    applyExplosion(scene, center, 9, 22, []);
    scorch(scene, center, { radius: 5 });
    ring(scene, new THREE.Vector3(center.x, 0.05, center.z), { color: 0xff5040, maxScale: 12, life: 0.7 });
    flashSphere(scene, new THREE.Vector3(center.x, 1, center.z), { color: 0xff7070, maxScale: 5, life: 0.4 });
    debrisBurst(scene, center, { count: 14, force: 14 });
    slashWeb({ x: target.x, y: target.y + 1, z: target.z }, { range: 6, count: 4 });
    shake(0.7);
    const gt = gojo.body.translation();
    const d = Math.hypot(gt.x - target.x, gt.y - target.y, gt.z - target.z);
    if (d < 8 && ctx.combat) ctx.combat.damage('gojo', 12);
  }

  function castFuga(target) {
    ctx.sukunaAnim.cast('cross');
    sfx('slash');
    const st = sukuna.body.translation();
    const dir = new THREE.Vector3(target.x - st.x, target.y - st.y + 0.5, target.z - st.z).normalize();

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(st.x + dir.x * 2, st.y + 1, st.z + dir.z * 2)
    );
    const collider = world.createCollider(RAPIER.ColliderDesc.ball(0.35), body);
    collider.setGravityScale(0);
    body.setLinvel({ x: dir.x * 24, y: dir.y * 24, z: dir.z * 24 }, true);

    const arrow = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
    );
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff7030, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending })
    );
    const tail = new THREE.Mesh(
      new THREE.ConeGeometry(0.25, 1.4, 8),
      new THREE.MeshBasicMaterial({ color: 0xff5020, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending })
    );
    tail.position.z = -0.9;
    tail.rotation.x = Math.PI / 2;
    arrow.add(core, shell, tail);
    const light = new THREE.PointLight(0xff7030, 20, 10, 1.8);
    arrow.add(light);
    arrow.lookAt(dir);
    scene.add(arrow);

    const proj = { body, mesh: arrow, light, age: 0, dead: false };
    ctx.projectiles.push(proj);
    fire(scene, () => (proj.dead ? null : body.translation()), { duration: 3, rate: 26, size: 0.4 });

    const st2 = sukuna.body.translation();
    arcs(scene, new THREE.Vector3(st2.x, st2.y + 1.5, st2.z), { count: 4, length: 4, color: 0xffa050, dir, life: 0.2 });
    burst(scene, new THREE.Vector3(st2.x, st2.y + 1.5, st2.z), {
      count: 20, color: 0xffa030, speed: 8, life: 0.5, size: 0.3, dir,
    });
    ctx.ui.toast('Sukuna: ■ FUGA — flecha de fogo');
  }

  function explodeFuga(proj) {
    proj.dead = true;
    sfx('explosion');
    const t = proj.body.translation();
    const center = new THREE.Vector3(t.x, t.y, t.z);
    applyExplosion(scene, center, 13, 34, [sukuna.body]);

    const gt = gojo.body.translation();
    const gojoDist = Math.hypot(gt.x - t.x, gt.y - t.y, gt.z - t.z);
    if (gojoDist < 13 && ctx.combat) {
      const blocked = ctx.gojoPowers && ctx.gojoPowers.infinityOn;
      ctx.combat.damage('gojo', blocked ? 8 : 25);
      if (!blocked) ctx.ui.toast('Fuga acertou Gojo em cheio!');
    }

    flashSphere(scene, center, { color: 0xffa030, maxScale: 11, life: 0.6 });
    flashSphere(scene, center, { color: 0xffe0a0, maxScale: 5, startScale: 0.5, life: 0.35 });
    ring(scene, new THREE.Vector3(center.x, 0.05, center.z), { color: 0xff8a20, maxScale: 17, life: 0.9 });
    ring(scene, center, { color: 0xffd080, maxScale: 9, life: 0.6 });
    burst(scene, center, { count: 160, color: 0xff8a20, speed: 26, life: 1.4, size: 0.5 });
    burst(scene, center, { count: 60, color: 0xffd080, speed: 10, life: 1, size: 0.7, gravity: 2 });
    burst(scene, center, { count: 40, color: 0xff3a10, speed: 6, life: 1.8, size: 0.3, gravity: 3 });
    smoke(scene, center, { count: 35, color: 0x1c1410, speed: 5, life: 3, size: 1.8 });
    smoke(scene, center, { count: 15, color: 0x3a2018, speed: 2, life: 2, size: 1.2, dir: new THREE.Vector3(0, 1, 0) });
    arcs(scene, center, { count: 8, length: 7, color: 0xffc060, life: 0.25 });
    debrisBurst(scene, center, { count: 20, force: 20 });
    scorch(scene, center, { radius: 6.5 });
    fire(scene, () => ({ x: center.x, y: 0.2, z: center.z }), { duration: 6, rate: 18, size: 0.5 });

    for (const prop of props) {
      const pt = prop.body.translation();
      if (Math.hypot(pt.x - t.x, pt.y - t.y, pt.z - t.z) < 10) {
        fire(scene, () => prop.body.translation(), { duration: 5, rate: 12, size: 0.45 });
      }
    }
    shake(1.2);
    hitStop(0.1);
    ctx.ui.toast('Fuga detonou!');
  }

  function castShrine() {
    if (shrineState) return;
    sfx('domain');
    const st = sukuna.body.translation();
    shrineState = {
      center: new THREE.Vector3(st.x, st.y, st.z),
      radius: 1, maxRadius: 40, age: 0, duration: 10, tick: 0,
    };
    shrineDome.visible = true;
    shrineState.gate = buildGate();
    shrineState.gate.position.set(st.x, 0, st.z);
    scene.add(shrineState.gate);
    ring(scene, new THREE.Vector3(st.x, 0.05, st.z), { color: 0xff3030, maxScale: 30, life: 1.4 });
    flashSphere(scene, new THREE.Vector3(st.x, st.y + 1, st.z), { color: 0xff3030, maxScale: 5, life: 0.6 });
    burst(scene, new THREE.Vector3(st.x, st.y + 1, st.z), {
      count: 100, color: 0xff3030, speed: 16, life: 1.4, size: 0.35,
    });
    ctx.ui.toast('Sukuna: MALEVOLENT SHRINE');
    shake(0.6);
    playCinematic({
      duration: 2.4, timeScale: 0.3,
      focusA: new THREE.Vector3(st.x, st.y, st.z),
      radius: 8, rise: 2.4,
    });
  }

  function processPending(dt) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      p.delay -= dt;
      if (p.delay <= 0) {
        p.fn();
        pending.splice(i, 1);
      }
    }
  }

  function update(dt) {
    if (stunTimer > 0) stunTimer -= dt;
    if (knockbackTimer > 0) knockbackTimer -= dt;

    const stunned = stunTimer > 0;
    const incapacitated = stunned || knockbackTimer > 0;

    if (stunned) {
      sukuna.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    }

    if (!incapacitated && !playerControlled) {
      const st = sukuna.body.translation();
      const gt = gojo.body.translation();
      const dx = gt.x - st.x, dz = gt.z - st.z;
      const dist = Math.hypot(dx, dz);

      const infinityBlocks = ctx.gojoPowers && ctx.gojoPowers.infinityOn;
      if (st.y < 2.5 && dist > 2.6 && !(infinityBlocks && dist < 3.6)) {
        const speed = act >= 2 ? 4.2 : 3;
        sukuna.body.setLinvel({ x: (dx / dist) * speed, y: 0, z: (dz / dist) * speed }, false);
      } else {
        sukuna.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      }

      const angle = Math.atan2(dx, dz);
      sukuna.rig.group.rotation.y = angle;

      if (act >= 1) {
        attackTimer -= dt;
        if (attackTimer <= 0) {
          if (act === 1) {
            slashWeb({ x: gt.x + (Math.random() - 0.5) * 4, y: gt.y, z: gt.z + (Math.random() - 0.5) * 4 }, { range: 6 });
            attackTimer = 2.5;
          } else if (act === 2) {
            castFuga({ x: gt.x, y: gt.y, z: gt.z });
            if (Math.random() < 0.6) {
              slashWeb({ x: gt.x + (Math.random() - 0.5) * 6, y: gt.y, z: gt.z + (Math.random() - 0.5) * 6 }, { range: 6, count: 3 });
            }
            attackTimer = 4.5;
          } else if (act === 3) {
            slashWeb({ x: gt.x, y: gt.y, z: gt.z }, { range: 7, count: 4 });
            if (Math.random() < 0.4) castFuga({ x: gt.x, y: gt.y, z: gt.z });
            attackTimer = 2.2;
          }
        }
      }
    }

    spectacleTimer -= dt;
    if (spectacleTimer <= 0 && act >= 1 && !shrineState) {
      const c = chunks[Math.floor(Math.random() * chunks.length)];
      if (c && !c.removed) {
        const t = c.body.translation();
        if (Math.hypot(t.x - gojo.body.translation().x, t.z - gojo.body.translation().z) > 10) {
          slashWeb({ x: t.x, y: t.y, z: t.z }, { range: 8, count: 3 });
        }
      }
      spectacleTimer = 6 + Math.random() * 4;
    }

    for (const proj of ctx.projectiles) {
      if (proj.dead) continue;
      proj.age += dt;
      const t = proj.body.translation();
      const gt = gojo.body.translation();
      const dToGojo = Math.hypot(t.x - gt.x, t.y - gt.y, t.z - gt.z);
      if (dToGojo < 4 || t.y < 0.4 || proj.age > 4) {
        explodeFuga(proj);
      }
    }
    for (let i = ctx.projectiles.length - 1; i >= 0; i--) {
      const proj = ctx.projectiles[i];
      if (proj.dead) {
        world.removeRigidBody(proj.body);
        scene.remove(proj.mesh);
        ctx.projectiles.splice(i, 1);
      }
    }

    processPending(dt);

    // Guarda ocasional da IA (reduz dano recebido)
    guardRoll -= dt;
    if (guardRoll <= 0) {
      guardRoll = 3.5 + Math.random() * 2;
      if (Math.random() < 0.35 && !shrineState) guardTimer = 1.4;
    }
    guardTimer -= dt;

    for (let i = slashFlashes.length - 1; i >= 0; i--) {
      const f = slashFlashes[i];
      f.age += dt;
      f.mesh.material.opacity = Math.max(0, 0.95 - f.age * 3);
      if (f.age >= f.life) {
        scene.remove(f.mesh);
        slashFlashes.splice(i, 1);
      }
    }

    if (shrineState) {
      shrineState.age += dt;
      shrineState.radius = Math.min(shrineState.maxRadius, shrineState.radius + dt * 60);
      shrineDome.position.copy(shrineState.center);
      shrineDome.scale.setScalar(shrineState.radius);
      if (shrineState.gate) {
        shrineState.gate.position.y = Math.min(0, -shrineState.age * 0.2);
      }

      shrineState.tick -= dt;
      if (shrineState.tick <= 0) {
        shrineState.tick = 0.4;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * shrineState.radius * 0.9;
        slashWeb({
          x: shrineState.center.x + Math.cos(a) * r,
          y: 1 + Math.random() * 6,
          z: shrineState.center.z + Math.sin(a) * r,
        }, { range: 7, count: 2 });
        if (ctx.combat) {
          const gt = gojo.body.translation();
          const d = Math.hypot(gt.x - shrineState.center.x, gt.z - shrineState.center.z);
          if (d < shrineState.radius) {
            const blocked = ctx.gojoPowers && ctx.gojoPowers.infinityOn;
            ctx.combat.damage('gojo', blocked ? 0.5 : 2);
          }
        }
      }
      if (Math.random() < 0.2) {
        burst(scene, new THREE.Vector3(
          shrineState.center.x + (Math.random() - 0.5) * shrineState.radius,
          2 + Math.random() * 6,
          shrineState.center.z + (Math.random() - 0.5) * shrineState.radius
        ), { count: 4, color: 0xff5040, speed: 3, life: 0.6, size: 0.3, gravity: 0 });
      }
      if (shrineState.age >= shrineState.duration) {
        shrineDome.visible = false;
        if (shrineState.gate) scene.remove(shrineState.gate);
        shrineState = null;
        ctx.ui.toast('Malevolent Shrine dissipado');
      }
    }
  }

  return {
    update,
    setAct(n) { act = n; },
    stun,
    knockback(d) { knockbackTimer = Math.max(knockbackTimer, d); },
    slashAt: (target, opts) => slashWeb(target, opts),
    castCleave,
    castSpiderweb,
    castFuga,
    castShrine,
    get stunned() { return stunTimer > 0; },
    get shrineActive() { return !!shrineState; },
    get guarding() { return guardTimer > 0; },
  };
}
