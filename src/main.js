import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { initPhysics, getWorld } from './physics.js';
import { buildArena, syncArena } from './arena.js';
import { capsuleBody } from './characters.js';
import { loadGojoRig, loadSukunaRig } from './modelchar.js';
import { createGojoPowers } from './powers/gojo.js';
import { createGojoAI } from './powers/gojoai.js';
import { createSukunaAI } from './powers/sukuna.js';
import { createClash } from './clash.js';
import { updateFX, applyShake, shake, burst, arcs, flashSphere, hitStop, ring, blackFlashBurst } from './fx.js';
import { initAudio, sfx, music } from './audio.js';
import { playCinematic, playKO, updateCinematic, isCinematicActive } from './cinematics.js';
import { ui } from './ui.js';

const app = document.getElementById('app');
const overlay = document.getElementById('startOverlay');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1020);
scene.fog = new THREE.Fog(0x0d1020, 80, 320);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 400);

// Pós-processamento: bloom para neons/FX brilharem (estilo anime)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.7, 0.4, 0.85
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const ambient = new THREE.HemisphereLight(0x8899cc, 0x1a1a2a, 0.9);
scene.add(ambient);
const sun = new THREE.DirectionalLight(0xfff2dd, 1.4);
sun.position.set(40, 70, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -120;
sun.shadow.camera.right = 120;
sun.shadow.camera.top = 120;
sun.shadow.camera.bottom = -120;
sun.shadow.camera.far = 260;
scene.add(sun);

const rim = new THREE.DirectionalLight(0x6688ff, 0.5);
rim.position.set(-30, 40, -40);
scene.add(rim);

const playerLight = new THREE.PointLight(0x88aaff, 30, 14, 1.8);
scene.add(playerLight);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

const keys = new Set();
let yawOffset = 0;
let pitchOffset = 0;
let started = false;

window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));

const ACTS = [
  null,
  { title: 'ATO I — TROCAÇÃO', sub: 'A luta começa' },
  { title: 'ATO II — ESCALADA', sub: 'Os feitiços pesados entram em cena' },
  { title: 'ATO III — DOMÍNIOS', sub: 'Pressione C para o Domain Clash' },
];

const COSTS = {
  gojo: { blue: 20, red: 15, purple: 40, void: 50, blink: 10 },
  sukuna: { dismantle: 15, cleave: 20, fuga: 30, shrine: 50, spiderweb: 25 },
};

function worldToScreen(pos) {
  const v = new THREE.Vector3(pos.x, pos.y, pos.z).project(camera);
  return {
    x: (v.x * 0.5 + 0.5) * window.innerWidth,
    y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    behind: v.z > 1,
  };
}

async function boot() {
  await initPhysics();
  const world = getWorld();

  buildArena(scene);

  const gojoRig = await loadGojoRig();
  const sukunaRig = await loadSukunaRig();
  scene.add(gojoRig.group);
  scene.add(sukunaRig.group);

  let ctx = null;
  let act = 0;
  let clash = null;
  let foeAI = null;

  function aimTarget(player, yawVal) {
    const pt = player.body.translation();
    const dir = new THREE.Vector3(-Math.sin(yawVal), 0, -Math.cos(yawVal));
    return new THREE.Vector3(pt.x + dir.x * 12, Math.max(1, pt.y), pt.z + dir.z * 12);
  }

  function setAct(n) {
    act = Math.max(0, Math.min(3, n));
    if (foeAI) foeAI.setAct(act);
    if (act > 0) {
      ui.actBanner(ACTS[act].title, ACTS[act].sub);
      if (act === 3 && !ctx.sukunaAI.shrineActive) ctx.sukunaAI.castShrine();
    }
  }

  function startGame(playerKind) {
    const foeKind = playerKind === 'gojo' ? 'sukuna' : 'gojo';

    const gojo = {
      rig: { group: gojoRig.group },
      body: capsuleBody(0, 1.2, playerKind === 'gojo' ? 8 : -10, playerKind === 'gojo'),
      kind: 'gojo',
      hp: 100,
    };
    const sukuna = {
      rig: { group: sukunaRig.group },
      body: capsuleBody(0, 1.2, playerKind === 'sukuna' ? 8 : -10, playerKind === 'sukuna'),
      kind: 'sukuna',
      hp: 100,
    };

    ctx = {
      scene,
      gojo,
      sukuna,
      projectiles: [],
      ui,
      sukunaAI: null,
      gojoPowers: null,
      gojoAnim: gojoRig.animator,
      sukunaAnim: sukunaRig.animator,
      playerKind,
      foeKind,
      combat: null,
    };

    const player = ctx[playerKind];
    const foe = ctx[foeKind];

    let koTimer = 0;
    let comboCount = 0;
    let comboTimer = 0;
    let energy = 100;
    let roundNum = 1;

    function spend(amount) {
      if (energy < amount) {
        ui.toast('Energia amaldiçoada insuficiente!');
        return false;
      }
      energy -= amount;
      return true;
    }

    ctx.combat = {
      damage(kind, amount, crit = false) {
        const target = ctx[kind];
        if (target.hp <= 0 || koTimer > 0) return;

        // Guarda: player segurando G, ou a IA em guarda; Infinity do Gojo = guarda perfeita
        const isPlayerTarget = kind === playerKind;
        const playerPerfect = isPlayerTarget && guardActive && playerKind === 'gojo' && ctx.gojoPowers.infinityOn;
        const playerGuarding = isPlayerTarget && guardActive && !playerPerfect;
        const foeGuarding = !isPlayerTarget && foeAI && foeAI.guarding;
        let final = amount;
        let guarded = false;
        if (playerPerfect) { final = Math.max(1, Math.round(amount * 0.15)); guarded = true; }
        else if (playerGuarding || foeGuarding) { final = Math.max(1, Math.round(amount * 0.4)); guarded = true; }

        target.hp = Math.max(0, target.hp - final);
        ui.setHP(playerKind, player.hp, foe.hp);
        if (guarded) sfx('guard');

        const tt = target.body.translation();
        const scr = worldToScreen({ x: tt.x, y: tt.y + 1.6, z: tt.z });
        if (!scr.behind) {
          ui.damageNumber(
            scr.x + (Math.random() - 0.5) * 30,
            scr.y + (Math.random() - 0.5) * 20,
            final,
            guarded ? '#8fa8ff' : crit ? '#ff2a3a' : kind === foeKind ? '#ffe23a' : '#ff6a5a',
            crit
          );
        }

        if (kind === foeKind) {
          comboCount++;
          comboTimer = 2.2;
          ui.hits(comboCount);
        }

        if (target.hp <= 0) {
          koTimer = 4;
          const loserName = kind === 'gojo' ? 'GOJO' : 'SUKUNA';
          const winnerIsPlayer = kind === foeKind;
          sfx('ko');
          music.duck(true);
          const lt = target.body.translation();
          burst(scene, new THREE.Vector3(lt.x, lt.y + 1, lt.z), {
            count: 120, color: 0xffe0a0, speed: 22, life: 1.4, size: 0.4,
          });
          shake(1);
          // K.O. dramático: slow-mo girando em volta do perdedor, depois o resultado
          const showResult = () => ui.showResult(
            `K.O. — ${loserName} CAIU`,
            winnerIsPlayer ? '#8fd4ff' : '#ff8a70',
            winnerIsPlayer ? 'Você venceu o round — reiniciando...' : 'Você perdeu o round — reiniciando...',
            4000
          );
          if (!playKO(new THREE.Vector3(lt.x, lt.y, lt.z), showResult)) showResult();
        }
      },
    };
    ui.setHP(playerKind, player.hp, foe.hp);
    ui.setHelp(playerKind);
    ui.setKi(energy);

    const gojoPowers = createGojoPowers(ctx);
    ctx.gojoPowers = gojoPowers;
    const sukunaAI = createSukunaAI(ctx, { playerControlled: playerKind === 'sukuna' });
    ctx.sukunaAI = sukunaAI;
    foeAI = foeKind === 'sukuna' ? sukunaAI : createGojoAI(ctx);
    clash = createClash(ctx);

    let dashTime = 0;
    let dashCooldown = 0;
    let dashDir = new THREE.Vector3();
    let meleeCooldown = 0;
    let comboStage = 0;
    let comboChainTimer = 0;
    let bfArmed = false;
    let bfCueTimer = 0;
    let guardActive = false;
    let prevGuard = false;
    let playerVelY = 0;
    let velX = 0;
    let velZ = 0;
    let jumpsLeft = 1;
    let coyoteTimer = 0;
    let jumpBufferTimer = 0;
    let prevSpace = false;
    let wasAirborne = false;
    let facingAngle = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let foeStunActive = false;
    let yaw = playerKind === 'gojo' ? 0 : Math.PI;

    window.addEventListener('keydown', (e) => {
      if (!started || !ctx) return;
      if (isCinematicActive() && e.code !== 'Space') return;
      const pt = player.body.translation();
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const target = aimTarget(player, yaw);
      const costs = COSTS[playerKind];
      switch (e.code) {
        case 'Digit1':
          if (playerKind === 'gojo') { if (spend(costs.blue)) gojoPowers.castBlue(target); }
          else if (spend(costs.dismantle)) sukunaAI.slashAt(target, { range: 6 });
          break;
        case 'Digit2':
          if (playerKind === 'gojo') { if (spend(costs.red)) gojoPowers.castRed(target); }
          else if (spend(costs.cleave)) sukunaAI.castCleave(target);
          break;
        case 'Digit3':
          if (playerKind === 'gojo') { if (spend(costs.purple)) gojoPowers.castPurple(fwd); }
          else if (spend(costs.fuga)) sukunaAI.castFuga(target);
          break;
        case 'Digit4':
          if (playerKind === 'gojo') { if (spend(costs.void)) gojoPowers.castVoid(); }
          else if (spend(costs.shrine)) sukunaAI.castShrine();
          break;
        case 'KeyT':
          if (playerKind === 'gojo') gojoPowers.toggleInfinity();
          break;
        case 'KeyQ':
          if (playerKind === 'gojo') {
            if (!spend(costs.blink)) break;
            burst(scene, new THREE.Vector3(pt.x, pt.y + 1, pt.z), {
              count: 40, color: 0xaad4ff, speed: 10, life: 0.5, size: 0.3, gravity: 0,
            });
            player.body.setTranslation({ x: pt.x + fwd.x * 8, y: pt.y, z: pt.z + fwd.z * 8 }, true);
            const nt = player.body.translation();
            burst(scene, new THREE.Vector3(nt.x, nt.y + 1, nt.z), {
              count: 40, color: 0xffffff, speed: 10, life: 0.5, size: 0.3, gravity: 0,
            });
            arcs(scene, new THREE.Vector3(nt.x, nt.y + 1, nt.z), { count: 4, length: 3, color: 0xbbddff, life: 0.15 });
            ui.toast('Gojo: teleporte');
          } else if (spend(costs.spiderweb)) {
            sukunaAI.castSpiderweb(target);
          }
          break;
        case 'KeyF': {
          if (meleeCooldown > 0 || clash.active || guardActive) break;
          const ft = foe.body.translation();
          const d = Math.hypot(ft.x - pt.x, ft.y - pt.y, ft.z - pt.z);
          const anim = playerKind === 'gojo' ? gojoRig.animator : sukunaRig.animator;

          // Combo chain: jab → cross → uppercut → finisher
          const stage = comboStage;
          const finisher = stage === 3;
          const dmgBase = [4, 5, 6, 12][stage];
          if (playerKind === 'gojo') anim.cast(stage % 2, finisher ? 0.55 : 0.35);
          else anim.cast(stage % 2 === 0 ? 'jab' : 'cross');
          meleeCooldown = finisher ? 0.85 : 0.45;
          comboChainTimer = 0.6;
          comboStage = (stage + 1) % 4;

          const isBF = bfArmed;
          bfArmed = false;
          bfCueTimer = 0;
          ui.blackFlashCue(false);

          if (d < 3.4) {
            const dmg = isBF ? dmgBase * 2.5 : dmgBase;
            ctx.combat.damage(foeKind, dmg, isBF);
            const dir = new THREE.Vector3(ft.x - pt.x, 0, ft.z - pt.z).normalize();
            const kb = isBF || finisher ? 24 : 14;
            const kbY = isBF || finisher ? 9 : 6;
            foe.body.applyImpulse({ x: dir.x * kb, y: kbY, z: dir.z * kb }, true);
            if (foeKind === 'sukuna' && playerKind === 'gojo') {
              ctx.sukunaAI.knockback(finisher || isBF ? 0.9 : 0.6);
            }
            const hitPos = new THREE.Vector3(ft.x, ft.y + 1.2, ft.z);
            if (isBF) {
              blackFlashBurst(scene, hitPos);
              shake(0.8);
              sfx('blackflash');
              ui.toast('⚡ BLACK FLASH! Dano crítico ×2.5');
            } else {
              burst(scene, hitPos, {
                count: finisher ? 50 : 30, color: 0xffe0a0,
                speed: finisher ? 16 : 10, life: 0.5, size: 0.3,
              });
              sfx('punch');
              flashSphere(scene, hitPos, {
                color: 0xffffff, maxScale: finisher ? 3.2 : 2, startScale: 0.3, life: 0.2,
              });
              hitStop(finisher ? 0.12 : 0.06);
              shake(finisher ? 0.6 : 0.4);
            }
          }
          // Cue aleatório de Black Flash para o próximo golpe
          if (Math.random() < 0.35) {
            bfArmed = true;
            bfCueTimer = 0.18;
            ui.blackFlashCue(true);
          }
          break;
        }
        case 'KeyE': setAct(act + 1); break;
        case 'KeyC':
          if (act === 3) clash.start();
          else ui.toast('Domain Clash disponível no Ato III');
          break;
        case 'Space': if (clash.active) clash.onMash(); break;
      }
    });

    overlay.style.display = 'none';
    ui.showVS(playerKind, roundNum);
    renderer.domElement.addEventListener('click', () => {
      if (started) renderer.domElement.requestPointerLock();
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== renderer.domElement) return;
      yawOffset = Math.max(-1.2, Math.min(1.2, yawOffset - e.movementX * 0.0022));
      pitchOffset = Math.max(-0.12, Math.min(0.5, pitchOffset + e.movementY * 0.0022));
    });
    renderer.domElement.requestPointerLock();

    let fpsAvg = 1 / 60;
    let fpsCheckTimer = 0;
    const maxPixelRatio = Math.min(window.devicePixelRatio, 2);

    function frame() {
      requestAnimationFrame(frame);
      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      fpsAvg = fpsAvg * 0.95 + rawDt * 0.05;
      fpsCheckTimer += rawDt;
      if (fpsCheckTimer > 2) {
        fpsCheckTimer = 0;
        const cur = renderer.getPixelRatio();
        if (fpsAvg > 0.021 && cur > 1.2) {
          renderer.setPixelRatio(cur - 0.25);
          composer.setPixelRatio(cur - 0.25);
        } else if (fpsAvg < 0.014 && cur < maxPixelRatio) {
          const nr = Math.min(cur + 0.25, maxPixelRatio);
          renderer.setPixelRatio(nr);
          composer.setPixelRatio(nr);
        }
      }

      if (!started) { composer.render(); return; }

      elapsed += rawDt;
      const dt = updateFX(scene, rawDt);

      energy = Math.min(100, energy + 14 * rawDt);
      ui.setKi(energy);

      if (comboTimer > 0) {
        comboTimer -= rawDt;
        if (comboTimer <= 0) {
          comboCount = 0;
          ui.hits(0);
        }
      }

      if (koTimer > 0) {
        koTimer -= rawDt;
        if (koTimer <= 0) {
          music.duck(false);
          gojo.hp = 100;
          sukuna.hp = 100;
          gojo.body.setTranslation({ x: 0, y: 1.2, z: playerKind === 'gojo' ? 8 : -10 }, true);
          sukuna.body.setTranslation({ x: 0, y: 1.2, z: playerKind === 'sukuna' ? 8 : -10 }, true);
          gojo.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          sukuna.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          velX = 0;
          velZ = 0;
          jumpsLeft = 1;
          playerVelY = 0;
          ui.setHP(playerKind, player.hp, foe.hp);
          roundNum++;
          ui.actBanner(`ROUND ${roundNum}`, 'FIGHT!');
          sfx('ui');
        }
      }

      const stunned = playerKind === 'sukuna' && ctx.sukunaAI.stunned;
      const pt = player.body.translation();
      const grounded = pt.y <= 1.25;

      // Guarda (G): reduz dano, trava movimento; Infinity = guarda perfeita com dreno
      guardActive = keys.has('KeyG') && !clash.active && !stunned && koTimer <= 0;
      if (guardActive && playerKind === 'gojo' && ctx.gojoPowers.infinityOn) {
        energy = Math.max(0, energy - 10 * rawDt);
      }
      if (guardActive !== prevGuard && !stunned) {
        prevGuard = guardActive;
        (playerKind === 'gojo' ? gojoRig.animator : sukunaRig.animator).guard(guardActive);
      }

      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const move = new THREE.Vector3();
      if (!stunned && !clash.active && !guardActive && !isCinematicActive()) {
        if (keys.has('KeyW')) move.add(fwd);
        if (keys.has('KeyS')) move.sub(fwd);
        if (keys.has('KeyD')) move.add(right);
        if (keys.has('KeyA')) move.sub(right);
      }

      // Pulo: buffer + coyote time + pulo duplo + altura variável
      const spaceDown = keys.has('Space');
      if (spaceDown && !prevSpace) jumpBufferTimer = 0.12;
      prevSpace = spaceDown;
      jumpBufferTimer -= rawDt;
      coyoteTimer = grounded ? 0.12 : coyoteTimer - rawDt;

      if (jumpBufferTimer > 0 && !clash.active && !stunned) {
        if (coyoteTimer > 0) {
          playerVelY = 8.5;
          jumpsLeft = 1;
          jumpBufferTimer = 0;
          coyoteTimer = 0;
          sfx('jump');
        } else if (jumpsLeft > 0) {
          playerVelY = 8;
          jumpsLeft--;
          jumpBufferTimer = 0;
          sfx('jump');
          ring(scene, new THREE.Vector3(pt.x, pt.y - 0.9, pt.z), {
            color: playerKind === 'gojo' ? 0x88bbff : 0xff5040, maxScale: 3, life: 0.4,
          });
          burst(scene, new THREE.Vector3(pt.x, pt.y - 0.9, pt.z), {
            count: 16, color: 0xffffff, speed: 5, life: 0.4, size: 0.25, gravity: 2,
          });
        }
      }
      playerVelY -= (playerVelY > 0 ? 22 : 34) * rawDt;
      if (!spaceDown && playerVelY > 3) playerVelY = 3;

      dashCooldown -= rawDt;
      if (keys.has('ShiftLeft') && dashCooldown <= 0 && move.lengthSq() > 0) {
        dashTime = 0.18;
        dashCooldown = 1.4;
        dashDir.copy(move).normalize();
        sfx('dash');
        burst(scene, new THREE.Vector3(pt.x, pt.y + 0.5, pt.z), {
          count: 24, color: playerKind === 'gojo' ? 0xaad4ff : 0xff5040, speed: 8, life: 0.4, size: 0.3, gravity: 0,
        });
      }

      // Aceleração suave: velocidade real persegue o alvo
      const targetSpeed = 7.5;
      let targetX = 0, targetZ = 0;
      if (move.lengthSq() > 0) {
        const n = move.clone().normalize();
        targetX = n.x * targetSpeed;
        targetZ = n.z * targetSpeed;
      }
      if (dashTime > 0) {
        dashTime -= rawDt;
        velX = dashDir.x * 26;
        velZ = dashDir.z * 26;
        if (Math.random() < 0.6) {
          burst(scene, new THREE.Vector3(pt.x, pt.y + 0.8, pt.z), {
            count: 3, color: playerKind === 'gojo' ? 0x88bbff : 0xff7050, speed: 2, life: 0.25, size: 0.25, gravity: 0,
          });
        }
      } else {
        const accel = grounded ? 80 : 26;
        velX += Math.max(-accel * rawDt, Math.min(accel * rawDt, targetX - velX));
        velZ += Math.max(-accel * rawDt, Math.min(accel * rawDt, targetZ - velZ));
      }
      player.body.setLinvel({ x: velX, y: playerVelY, z: velZ }, true);
      if (pt.y < 1.2) {
        player.body.setTranslation({ x: pt.x, y: 1.2, z: pt.z }, true);
        playerVelY = 0;
      }

      // Aterrissagem: poeira + leve impacto
      const airborne = !grounded;
      if (wasAirborne && grounded) {
        sfx('land');
        burst(scene, new THREE.Vector3(pt.x, 0.3, pt.z), {
          count: 14, color: 0x9aa0b0, speed: 4, life: 0.5, size: 0.3, gravity: 1, additive: false,
        });
        shake(0.12);
      }
      wasAirborne = airborne;

      // Rotação suavizada; parado, o lutador encara o adversário (lock-on)
      let targetAngle = null;
      if (move.lengthSq() > 0 || dashTime > 0) {
        targetAngle = Math.atan2(move.x || dashDir.x, move.z || dashDir.z);
      } else {
        const ft = foe.body.translation();
        targetAngle = Math.atan2(ft.x - pt.x, ft.z - pt.z);
      }
      let angleDelta = targetAngle - facingAngle;
      while (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
      while (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
      facingAngle += angleDelta * Math.min(1, rawDt * (move.lengthSq() > 0 ? 16 : 7));
      player.rig.group.rotation.y = facingAngle;

      meleeCooldown -= rawDt;
      comboChainTimer -= rawDt;
      if (comboChainTimer <= 0 && comboStage !== 0) comboStage = 0;
      if (bfArmed) {
        bfCueTimer -= rawDt;
        if (bfCueTimer <= 0) {
          bfArmed = false;
          ui.blackFlashCue(false);
        }
      }

      world.timestep = Math.max(dt, 0.001);
      world.step();
      syncArena();

      const gojoVel = gojo.body.linvel();
      const gojoSpeed = Math.hypot(gojoVel.x, gojoVel.z);
      gojoRig.animator.update(
        dt,
        elapsed,
        playerKind === 'gojo' ? Math.hypot(velX, velZ) : gojoSpeed,
        playerKind === 'gojo' ? airborne : false
      );

      const sukunaVel = sukuna.body.linvel();
      const sukunaSpeed = Math.hypot(sukunaVel.x, sukunaVel.z);
      const stunNow = ctx.sukunaAI.stunned;
      if (stunNow && !foeStunActive) {
        sukunaRig.animator.stun(true);
        foeStunActive = true;
      } else if (!stunNow && foeStunActive) {
        sukunaRig.animator.stun(false);
        foeStunActive = false;
      }
      if (!stunNow) sukunaRig.animator.setMoving(sukunaSpeed > 0.5, sukunaSpeed);
      sukunaRig.animator.update(dt);
      if (foeKind === 'sukuna') {
        if (sukunaSpeed > 12) {
          sukuna.rig.group.rotation.x = Math.min(Math.PI / 3, sukunaSpeed * 0.05);
        } else {
          sukuna.rig.group.rotation.x = 0;
        }
      }

      const gt2 = gojo.body.translation();
      gojo.rig.group.position.set(gt2.x, gt2.y - 1.2, gt2.z);
      const st2 = sukuna.body.translation();
      sukuna.rig.group.position.set(st2.x, st2.y - 1.2, st2.z);
      playerLight.color.set(playerKind === 'gojo' ? 0x88aaff : 0xff7050);
      playerLight.position.set(pt.x, pt.y + 1.5, pt.z);

      foeAI.update(dt);
      gojoPowers.update(dt, elapsed);
      sukunaAI.update(dt);
      clash.update(rawDt);

      for (const proj of ctx.projectiles) {
        if (proj.dead) continue;
        const t = proj.body.translation();
        proj.mesh.position.set(t.x, t.y, t.z);
      }

      // Câmera: cinemática (supremas/K.O.) ou over-shoulder com lock-on estilo Sparking
      if (!updateCinematic(camera, rawDt)) {
        const pt2 = player.body.translation();
        const ft2 = foe.body.translation();
        const dx = ft2.x - pt2.x, dz = ft2.z - pt2.z;
        const distToFoe = Math.max(Math.hypot(dx, dz), 0.1);
        const lockYaw = Math.atan2(-dx, -dz);
        yaw = lockYaw + yawOffset;

        const camDist = Math.min(13, Math.max(4.5, 4.5 + (distToFoe - 6) * 0.35));
        const camPitch = 0.18 + pitchOffset;
        const camPos = new THREE.Vector3(
          pt2.x + Math.sin(yaw) * Math.cos(camPitch) * camDist,
          pt2.y + 1.9 + Math.sin(camPitch) * camDist,
          pt2.z + Math.cos(yaw) * Math.cos(camPitch) * camDist
        );
        camPos.y = Math.max(camPos.y, 0.6);
        camera.position.copy(camPos);
        camera.lookAt(
          pt2.x + dx * 0.35,
          pt2.y + 1.2,
          pt2.z + dz * 0.35
        );
        applyShake(camera, rawDt);

        // FOV kick no dash (sensação de velocidade estilo Sparking)
        const fovTarget = dashTime > 0 ? 72 : 62;
        camera.fov += (fovTarget - camera.fov) * Math.min(1, rawDt * 8);
        camera.updateProjectionMatrix();

        // Retícula de lock-on no adversário
        const rpos = worldToScreen({ x: ft2.x, y: ft2.y + 1, z: ft2.z });
        if (!rpos.behind && !clash.active) {
          const scale = Math.min(2, Math.max(0.6, 9 / distToFoe));
          ui.reticle(rpos.x, rpos.y, scale);
        } else {
          ui.hideReticle();
        }
      } else {
        ui.hideReticle();
      }

      composer.render();
    }
    frame();

    setTimeout(() => {
      ui.hideVS();
      started = true;
      ui.actBanner('SHINJUKU SHOWDOWN', playerKind === 'gojo' ? 'Gojo × Sukuna — o mais forte' : 'Sukuna × Gojo — o Rei das Maldições');
      setTimeout(() => setAct(1), 2600);
    }, 2400);
  }

  overlay.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      if (ctx) return;
      initAudio();
      sfx('ui');
      startGame(card.dataset.char);
    });
  });

  function idleFrame(time) {
    if (ctx) return;
    requestAnimationFrame(idleFrame);
    const t = time * 0.0001;
    camera.position.set(Math.sin(t) * 62, 24 + Math.sin(t * 2.3) * 5, Math.cos(t) * 62);
    camera.lookAt(0, 10, 0);
    composer.render();
  }
  requestAnimationFrame(idleFrame);
}

boot();
