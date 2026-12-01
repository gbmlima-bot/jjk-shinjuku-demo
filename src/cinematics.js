import * as THREE from 'three';
import { setTimeScale } from './fx.js';
import { music } from './audio.js';

// ===== Cinemáticas de suprema e K.O.: letterbox + slow-mo + câmera =====
let active = null;

function letterboxEls() {
  return [document.getElementById('letterTop'), document.getElementById('letterBottom')];
}

function showLetterbox(on) {
  for (const el of letterboxEls()) {
    if (el) el.classList.toggle('on', on);
  }
}

// opts: { duration, timeScale, focusA: Vector3, focusB?: Vector3, radius, rise, onEnd }
export function playCinematic(opts) {
  if (active) return false;
  const a = opts.focusA.clone();
  const b = opts.focusB ? opts.focusB.clone() : null;
  const mid = b ? a.clone().lerp(b, 0.5) : a;
  active = {
    age: 0,
    duration: opts.duration ?? 1.6,
    a, b, mid,
    radius: opts.radius ?? 7,
    rise: opts.rise ?? 2.2,
    startAngle: 0,
    onEnd: opts.onEnd ?? null,
    started: false,
    timeScale: opts.timeScale ?? 0.3,
  };
  setTimeScale(active.timeScale);
  showLetterbox(true);
  music.duck(true);
  return true;
}

export function isCinematicActive() {
  return !!active;
}

function endCinematic() {
  const cb = active ? active.onEnd : null;
  active = null;
  setTimeScale(1);
  showLetterbox(false);
  music.duck(false);
  if (cb) cb();
}

// Chamado todo frame antes da câmera de gameplay; retorna true se consumiu a câmera
export function updateCinematic(camera, rawDt) {
  if (!active) return false;
  active.age += rawDt;
  const p = Math.min(1, active.age / active.duration);

  if (!active.started) {
    active.started = true;
    active.startAngle = Math.atan2(
      camera.position.z - active.mid.z,
      camera.position.x - active.mid.x
    );
  }

  const ease = 1 - Math.pow(1 - p, 2);
  const angle = active.startAngle + ease * 1.9;
  const radius = active.radius * (1 - ease * 0.45);
  const m = active.mid;
  camera.position.set(
    m.x + Math.cos(angle) * radius,
    m.y + active.rise * (1 - ease * 0.5),
    m.z + Math.sin(angle) * radius
  );
  const look = active.b ? active.a.clone().lerp(active.b, Math.min(1, p * 1.4)) : active.a;
  camera.lookAt(look.x, look.y + 1.1, look.z);

  if (p >= 1) endCinematic();
  return true;
}

// K.O. dramático: slow-mo extremo girando em volta do perdedor
export function playKO(focusPos, onEnd) {
  return playCinematic({
    duration: 2.4,
    timeScale: 0.15,
    focusA: focusPos,
    radius: 6,
    rise: 1.6,
    onEnd,
  });
}
