import * as THREE from 'three';

export function createGojoAI(ctx) {
  const { gojo, sukuna } = ctx;
  let act = 0;
  let attackTimer = 3.5;
  let guardTimer = 0;
  let guardRoll = 4;

  function update(dt) {
    const powers = ctx.gojoPowers;
    if (!powers) return;

    // Guarda ocasional da IA (reduz dano recebido)
    guardRoll -= dt;
    if (guardRoll <= 0) {
      guardRoll = 3.5 + Math.random() * 2;
      if (Math.random() < 0.35) guardTimer = 1.4;
    }
    guardTimer -= dt;
    const gt = gojo.body.translation();
    const st = sukuna.body.translation();
    const dx = st.x - gt.x, dz = st.z - gt.z;
    const dist = Math.max(Math.hypot(dx, dz), 0.1);

    if (gt.y < 2.5 && dist > 9) {
      gojo.body.setLinvel({ x: (dx / dist) * 4.5, y: 0, z: (dz / dist) * 4.5 }, false);
    } else if (dist < 4.5) {
      gojo.body.setLinvel({ x: -(dx / dist) * 3, y: 0, z: -(dz / dist) * 3 }, false);
    } else {
      gojo.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    }
    gojo.rig.group.rotation.y = Math.atan2(dx, dz);

    attackTimer -= dt;
    if (act >= 1 && attackTimer <= 0) {
      const target = new THREE.Vector3(st.x, st.y, st.z);
      const roll = Math.random();
      if (act >= 3 && roll < 0.2) {
        powers.castVoid();
        attackTimer = 9;
      } else if (roll < 0.45) {
        powers.castBlue(target);
        attackTimer = 3.5;
      } else if (roll < 0.85) {
        powers.castRed(target);
        attackTimer = 2.5;
      } else {
        powers.castPurple(new THREE.Vector3(dx / dist, 0, dz / dist));
        attackTimer = 6;
      }
    }
  }

  return {
    update,
    setAct(n) { act = n; },
    get guarding() { return guardTimer > 0; },
  };
}
