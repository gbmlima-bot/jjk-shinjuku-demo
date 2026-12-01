// ===== Áudio 100% sintetizado (Web Audio API), sem assets =====
let ctx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let noiseBuf = null;
let musicNodes = null;
let failed = false;

function makeNoiseBuffer() {
  const len = ctx.sampleRate;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function noiseSource() {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  return s;
}

function env(g, t0, peak, dur, attack = 0.01) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
}

function osc(type, freq, t0, dur, dest, peak = 0.5) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  const g = ctx.createGain();
  env(g, t0, peak, dur);
  o.connect(g).connect(dest);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
  return o;
}

function noiseHit(t0, dur, filterType, freq, freqEnd, peak, dest) {
  const n = noiseSource();
  const f = ctx.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq, t0);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  const g = ctx.createGain();
  env(g, t0, peak, dur);
  n.connect(f).connect(g).connect(dest);
  n.start(t0);
  n.stop(t0 + dur + 0.05);
}

// ===== Música ambiente procedural: pads detunados + pulso grave =====
function startMusic() {
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.value = 520;
  padFilter.Q.value = 0.8;
  const padGain = ctx.createGain();
  padGain.gain.value = 0.14;
  padFilter.connect(padGain).connect(musicBus);

  const mkOsc = (type, freq) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(padFilter);
    return o;
  };
  const o1 = mkOsc('sawtooth', 110);      // A2
  const o2 = mkOsc('sawtooth', 110.7);    // detune
  const o3 = mkOsc('sawtooth', 164.81);   // E3 (quinta)

  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 260;
  lfo.connect(lfoGain).connect(padFilter.frequency);

  const bass = ctx.createOscillator();
  bass.type = 'sine';
  bass.frequency.value = 55;
  const bassGain = ctx.createGain();
  bassGain.gain.value = 0.1;
  const trem = ctx.createOscillator();
  trem.type = 'square';
  trem.frequency.value = 1.6;
  const tremGain = ctx.createGain();
  tremGain.gain.value = 0.09;
  trem.connect(tremGain).connect(bassGain.gain);
  bass.connect(bassGain).connect(musicBus);

  const oscs = [o1, o2, o3, lfo, bass, trem];
  for (const o of oscs) o.start();
  musicNodes = { oscs };
}

export function initAudio() {
  if (failed) return;
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { failed = true; return; }
    ctx = new AC();
  } catch {
    failed = true;
    return;
  }
  master = ctx.createGain();
  master.gain.value = 0.85;
  master.connect(ctx.destination);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.9;
  sfxBus.connect(master);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0.32;
  musicBus.connect(master);
  noiseBuf = makeNoiseBuffer();
  startMusic();
}

export const music = {
  duck(on) {
    if (!musicBus) return;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setValueAtTime(musicBus.gain.value, t);
    musicBus.gain.linearRampToValueAtTime(on ? 0.08 : 0.32, t + 0.5);
  },
};

// ===== SFX =====
export function sfx(name) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  switch (name) {
    case 'punch': {
      const o = osc('sine', 160, t, 0.16, sfxBus, 0.9);
      o.frequency.exponentialRampToValueAtTime(55, t + 0.13);
      noiseHit(t, 0.07, 'lowpass', 700, 300, 0.5, sfxBus);
      break;
    }
    case 'hit': {
      noiseHit(t, 0.05, 'bandpass', 2000, 900, 0.4, sfxBus);
      osc('triangle', 240, t, 0.08, sfxBus, 0.35);
      break;
    }
    case 'slash': {
      noiseHit(t, 0.18, 'bandpass', 4200, 700, 0.55, sfxBus);
      noiseHit(t + 0.03, 0.12, 'highpass', 2500, 1200, 0.25, sfxBus);
      break;
    }
    case 'cleave': {
      noiseHit(t, 0.3, 'bandpass', 3000, 300, 0.7, sfxBus);
      const o = osc('sawtooth', 90, t, 0.25, sfxBus, 0.3);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
      break;
    }
    case 'explosion': {
      noiseHit(t, 0.9, 'lowpass', 900, 90, 0.9, sfxBus);
      const o = osc('sine', 60, t, 0.6, sfxBus, 0.8);
      o.frequency.exponentialRampToValueAtTime(28, t + 0.5);
      noiseHit(t + 0.05, 0.4, 'lowpass', 400, 120, 0.4, sfxBus);
      break;
    }
    case 'dash': {
      noiseHit(t, 0.22, 'highpass', 900, 3200, 0.35, sfxBus);
      break;
    }
    case 'jump': {
      const o = osc('sine', 300, t, 0.15, sfxBus, 0.25);
      o.frequency.exponentialRampToValueAtTime(520, t + 0.14);
      break;
    }
    case 'land': {
      noiseHit(t, 0.1, 'lowpass', 500, 150, 0.35, sfxBus);
      break;
    }
    case 'blink': {
      const o = osc('sine', 900, t, 0.2, sfxBus, 0.3);
      o.frequency.exponentialRampToValueAtTime(2200, t + 0.18);
      noiseHit(t, 0.15, 'highpass', 4000, 8000, 0.2, sfxBus);
      break;
    }
    case 'blackflash': {
      const o = osc('sine', 140, t, 0.35, sfxBus, 0.9);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
      noiseHit(t, 0.2, 'bandpass', 2600, 500, 0.7, sfxBus);
      const ring = osc('square', 220, t + 0.02, 0.3, sfxBus, 0.15);
      ring.frequency.exponentialRampToValueAtTime(110, t + 0.3);
      break;
    }
    case 'domain': {
      const hum = ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 58;
      const hum2 = ctx.createOscillator();
      hum2.type = 'sine';
      hum2.frequency.value = 58.6;
      const g = ctx.createGain();
      env(g, t, 0.4, 2.2, 0.6);
      hum.connect(g);
      hum2.connect(g);
      g.connect(sfxBus);
      hum.start(t); hum.stop(t + 2.3);
      hum2.start(t); hum2.stop(t + 2.3);
      noiseHit(t, 1.4, 'lowpass', 300, 100, 0.15, sfxBus);
      break;
    }
    case 'ko': {
      noiseHit(t, 0.5, 'lowpass', 600, 80, 0.9, sfxBus);
      const o = osc('sine', 220, t, 0.9, sfxBus, 0.5);
      o.frequency.exponentialRampToValueAtTime(880, t + 0.45);
      o.frequency.exponentialRampToValueAtTime(60, t + 0.9);
      break;
    }
    case 'guard': {
      noiseHit(t, 0.12, 'bandpass', 1200, 500, 0.4, sfxBus);
      osc('triangle', 320, t, 0.12, sfxBus, 0.3);
      break;
    }
    case 'ui': {
      osc('triangle', 660, t, 0.08, sfxBus, 0.3);
      break;
    }
    case 'toast': {
      osc('sine', 520, t, 0.1, sfxBus, 0.2);
      break;
    }
  }
}
