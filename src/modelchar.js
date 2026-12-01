import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

function loadGLB(url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

function normalizeModel(inner, targetHeight) {
  const box = new THREE.Box3().setFromObject(inner);
  const height = box.max.y - box.min.y;
  const scale = targetHeight / height;
  inner.scale.setScalar(scale);
  const box2 = new THREE.Box3().setFromObject(inner);
  inner.position.y = -box2.min.y;
  const box3 = new THREE.Box3().setFromObject(inner);
  inner.position.x = -(box3.min.x + box3.max.x) / 2;
  inner.position.z = -(box3.min.z + box3.max.z) / 2;

  const group = new THREE.Group();
  group.add(inner);
  return group;
}

function findBones(root, patterns) {
  const found = {};
  root.traverse((obj) => {
    if (!obj.isBone) return;
    const norm = obj.name.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    for (const [key, re] of Object.entries(patterns)) {
      if (!found[key] && re.test(norm)) found[key] = obj;
    }
  });
  return found;
}

const GOJO_BONES = {
  hips: /rootjoint|hips/,
  spine: /spine003|spine004/,
  upperArmL: /upperarml/,
  upperArmR: /upperarmr/,
  forearmL: /forearml/,
  forearmR: /forearmr/,
  thighL: /thighl/,
  thighR: /thighr/,
  shinL: /shinl/,
  shinR: /shinr/,
};

export class GojoAnimator {
  constructor(root) {
    this.bones = findBones(root, GOJO_BONES);
    this.rest = {};
    for (const [key, bone] of Object.entries(this.bones)) {
      this.rest[key] = bone.quaternion.clone();
    }
    this.castState = null;
    this.idleT = 0;
  }

  cast(side, duration = 0.5) {
    this.castState = { side, duration, age: 0 };
  }

  guard(on) {
    this.guarding = on;
  }

  apply(key, quat) {
    const bone = this.bones[key];
    if (!bone) return;
    bone.quaternion.copy(this.rest[key]).multiply(quat);
  }

  rotX(a) { return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a); }
  rotZ(a) { return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a); }

  update(dt, t, speed, airborne = false) {
    if (this.guarding) {
      this.apply('upperArmL', this.rotX(-1.15).multiply(this.rotZ(0.25)));
      this.apply('upperArmR', this.rotX(-1.15).multiply(this.rotZ(-0.25)));
      this.apply('forearmL', this.rotX(-0.55));
      this.apply('forearmR', this.rotX(-0.55));
      if (this.bones.spine) this.apply('spine', this.rotX(0.1));
    } else if (airborne) {
      this.apply('thighL', this.rotX(-0.45));
      this.apply('thighR', this.rotX(0.3));
      this.apply('shinL', this.rotX(0.8));
      this.apply('shinR', this.rotX(0.45));
      this.apply('upperArmL', this.rotX(-0.3).multiply(this.rotZ(0.35)));
      this.apply('upperArmR', this.rotX(-0.3).multiply(this.rotZ(-0.35)));
    } else {
      const swingAmp = Math.min(1, speed * 0.22) * 0.55;
      const swing = Math.sin(t * 9) * swingAmp;
      const idleSway = Math.sin(t * 1.4) * 0.02;

      this.apply('thighL', this.rotX(swing));
      this.apply('thighR', this.rotX(-swing));
      this.apply('shinL', this.rotX(Math.max(0, -swing) * 0.6));
      this.apply('shinR', this.rotX(Math.max(0, swing) * 0.6));
      this.apply('upperArmL', this.rotX(-swing * 0.7).multiply(this.rotZ(0.08 + idleSway)));
      this.apply('upperArmR', this.rotX(swing * 0.7).multiply(this.rotZ(-0.08 - idleSway)));
      if (this.bones.spine) {
        this.apply('spine', this.rotZ(idleSway));
      }
    }

    if (this.castState) {
      this.castState.age += dt;
      const p = this.castState.age / this.castState.duration;
      if (p >= 1) {
        this.castState = null;
      } else {
        const lift = Math.sin(Math.min(1, p) * Math.PI) * 1.5;
        const key = this.castState.side === 0 ? 'upperArmL' : 'upperArmR';
        this.apply(key, this.rotX(-lift));
      }
    }
  }
}

export class SukunaAnimator {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    for (const clip of clips) {
      this.actions[clip.name] = this.mixer.clipAction(clip);
    }
    this.current = null;
    this.play('idle');
  }

  play(name, opts = {}) {
    const next = this.actions[name];
    if (!next || next === this.current) return;
    const fade = opts.fade ?? 0.25;
    if (opts.once) {
      next.reset();
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.reset();
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    next.fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = next;
    this.currentName = name;
  }

  setMoving(moving, speed = 0) {
    if (moving) {
      this.play('walk_forward');
      const action = this.actions.walk_forward;
      if (action) action.timeScale = Math.max(0.6, speed * 0.3);
    } else if (this.currentName !== 'stun') {
      this.play('idle');
    }
  }

  cast(name = 'jab') {
    this.play(name, { once: true, fade: 0.1 });
    const action = this.actions[name];
    const dur = action ? action.getClip().duration : 0.5;
    setTimeout(() => {
      if (this.currentName === name) this.play('idle');
    }, dur * 1000);
  }

  stun(on) {
    if (on) this.play('stun');
    else this.play('idle');
  }

  guard(on) {
    if (this.currentName === 'stun' && !on) return;
    if (on) this.play('stun');
    else this.play('idle');
  }

  update(dt) {
    this.mixer.update(dt);
  }
}

export async function loadGojoRig() {
  const gltf = await loadGLB('/models/gojo.glb');
  const inner = gltf.scene;
  inner.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const group = normalizeModel(inner, 1.92);
  const animator = new GojoAnimator(inner);
  return { group, animator, inner };
}

export async function loadSukunaRig() {
  const gltf = await loadGLB('/models/sukuna.glb');
  const inner = gltf.scene;
  inner.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const group = normalizeModel(inner, 1.95);
  const animator = new SukunaAnimator(inner, gltf.animations);
  return { group, animator, inner };
}
