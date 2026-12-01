import * as THREE from 'three';
import { setTimeScale, burst, shake } from './fx.js';
import { sfx } from './audio.js';

export function createClash(ctx) {
  const { scene, gojo, sukuna, ui } = ctx;

  let state = null;

  const voidDome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0x1a1a4a, transparent: true, opacity: 0.5,
      side: THREE.BackSide, depthWrite: false,
    })
  );
  voidDome.visible = false;
  scene.add(voidDome);

  const shrineDome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0x4a1010, transparent: true, opacity: 0.5,
      side: THREE.BackSide, depthWrite: false,
    })
  );
  shrineDome.visible = false;
  scene.add(shrineDome);

  function start() {
    if (state) return false;
    const gt = gojo.body.translation();
    const st = sukuna.body.translation();
    state = {
      age: 0,
      duration: 8,
      gojoCenter: new THREE.Vector3(gt.x, gt.y, gt.z),
      sukunaCenter: new THREE.Vector3(st.x, st.y, st.z),
      mash: 0,
      mashGoal: 25,
      radius: 1,
      flashTick: 0,
    };
    voidDome.visible = true;
    shrineDome.visible = true;
    setTimeScale(0.25);
    ui.showQTE();
    ui.setQTEFill(0);
    ui.actBanner('DOMAIN CLASH', 'Unlimited Void × Malevolent Shrine');
    shake(0.8);
    return true;
  }

  function onMash() {
    if (!state) return;
    state.mash += 1;
    sfx('hit');
    ui.setQTEFill(state.mash / state.mashGoal);
  }

  function finish(playerWon) {
    setTimeScale(1);
    ui.hideQTE();
    if (playerWon) {
      const st = sukuna.body.translation();
      sukuna.body.applyImpulse({ x: 0, y: 60, z: 40 }, true);
      burst(scene, new THREE.Vector3(st.x, st.y + 1, st.z), { count: 160, color: 0x8899ff, speed: 30, life: 1.6, size: 0.5 });
      burst(scene, shrineDome.position.clone(), { count: 120, color: 0xff5040, speed: 26, life: 1.4, size: 0.5 });
      ctx.sukunaAI.stun(6);
      ui.showResult('UNLIMITED VOID PREVALECEU', '#8fa8ff', 'Sukuna foi engolido pelo infinito', 6000);
    } else {
      const gt = gojo.body.translation();
      gojo.body.setTranslation({ x: gt.x - 6, y: gt.y + 2, z: gt.z - 6 }, true);
      burst(scene, new THREE.Vector3(gt.x, gt.y + 1, gt.z), { count: 140, color: 0xff5040, speed: 24, life: 1.4, size: 0.5 });
      ui.showResult('MALEVOLENT SHRINE PREVALECEU', '#ff8a70', 'O Santuário retalhou o Vazio', 6000);
    }
    shake(1.2);
    voidDome.visible = false;
    shrineDome.visible = false;
    state = null;
  }

  function update(dt) {
    if (!state) return;
    state.age += dt;
    state.radius = Math.min(24, state.radius + dt * 30);

    const mid = state.gojoCenter.clone().lerp(state.sukunaCenter, 0.5);
    voidDome.position.copy(state.gojoCenter);
    voidDome.scale.setScalar(state.radius);
    shrineDome.position.copy(state.sukunaCenter);
    shrineDome.scale.setScalar(state.radius);

    state.flashTick -= dt;
    if (state.flashTick <= 0) {
      state.flashTick = 0.25;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 8;
      burst(scene, new THREE.Vector3(mid.x + Math.cos(a) * r, 1 + Math.random() * 10, mid.z + Math.sin(a) * r), {
        count: 30, color: Math.random() < 0.5 ? 0xff5040 : 0x8899ff, speed: 16, life: 0.8, size: 0.35, gravity: 0,
      });
      shake(0.15);
    }

    if (state.mash >= state.mashGoal) {
      finish(true);
      return;
    }
    if (state.age >= state.duration) {
      finish(false);
    }
  }

  return {
    start,
    onMash,
    update,
    get active() { return !!state; },
  };
}
