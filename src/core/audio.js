// -----------------------------------------------------------------------------
// AUDIO - procedural WebAudio sound effects (no audio assets needed).
// -----------------------------------------------------------------------------
import { settings } from './settings.js';

let ctx = null;
let master = null;
let noiseBuffer = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = settings.get('volume');
  master.connect(ctx.destination);
  const len = ctx.sampleRate;
  noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

settings.onChange((key, value) => {
  if (key === 'volume' && master) master.gain.value = value;
});

// Browsers only allow audio after a user gesture.
['pointerdown', 'keydown'].forEach((evt) => {
  window.addEventListener(evt, () => {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume();
  }, { capture: true });
});

function out(position) {
  if (!position) return master;
  const panner = ctx.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = 4;
  panner.maxDistance = 200;
  panner.rolloffFactor = 1.2;
  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;
  panner.connect(master);
  return panner;
}

function noise(dest, { start, duration, from, to, type = 'lowpass', q = 0.8, gain = 1 }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + duration);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  src.connect(filter).connect(g).connect(dest);
  src.start(start, Math.random() * 0.5);
  src.stop(start + duration + 0.05);
}

function tone(dest, { start, duration, from, to = from, type = 'sine', gain = 0.3 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(g).connect(dest);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

function ready() {
  return ensure() && ctx.state === 'running';
}

export const audio = {
  /** Update the listener from the camera every frame. */
  setListener(position, forward, up) {
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = position.x; l.positionY.value = position.y; l.positionZ.value = position.z;
      l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    }
  },

  gunshot(weapon, position = null, volume = 1) {
    if (!ready()) return;
    const s = (weapon && weapon.sound) || { pitch: 1, body: 0.8, tail: 0.25 };
    const t = ctx.currentTime;
    const dest = out(position);
    noise(dest, { start: t, duration: 0.05, from: 9000 * s.pitch, to: 2000, type: 'highpass', gain: 0.5 * volume });
    noise(dest, { start: t, duration: s.tail, from: 2600 * s.pitch, to: 120, gain: 0.9 * s.body * volume });
    tone(dest, { start: t, duration: 0.09, from: 150 * s.pitch, to: 45, type: 'triangle', gain: 0.5 * s.body * volume });
  },

  swing(position = null) {
    if (!ready()) return;
    const t = ctx.currentTime;
    noise(out(position), { start: t, duration: 0.22, from: 600, to: 2400, type: 'bandpass', q: 2, gain: 0.35 });
  },

  empty() {
    if (!ready()) return;
    tone(master, { start: ctx.currentTime, duration: 0.04, from: 1800, to: 1200, type: 'square', gain: 0.06 });
  },

  reload() {
    if (!ready()) return;
    const t = ctx.currentTime;
    tone(master, { start: t, duration: 0.04, from: 900, to: 500, type: 'square', gain: 0.05 });
    tone(master, { start: t + 0.12, duration: 0.05, from: 700, to: 300, type: 'square', gain: 0.05 });
  },

  hitmarker(headshot = false) {
    if (!ready()) return;
    const t = ctx.currentTime;
    tone(master, { start: t, duration: 0.06, from: headshot ? 2400 : 1500, type: 'triangle', gain: 0.18 });
    if (headshot) tone(master, { start: t + 0.03, duration: 0.18, from: 3200, type: 'sine', gain: 0.12 });
  },

  kill() {
    if (!ready()) return;
    const t = ctx.currentTime;
    tone(master, { start: t, duration: 0.12, from: 880, type: 'triangle', gain: 0.18 });
    tone(master, { start: t + 0.09, duration: 0.2, from: 1320, type: 'triangle', gain: 0.18 });
  },

  hurt(amount = 10) {
    if (!ready()) return;
    const t = ctx.currentTime;
    const g = Math.min(0.6, 0.15 + amount / 80);
    tone(master, { start: t, duration: 0.15, from: 110, to: 50, type: 'sine', gain: g });
    noise(master, { start: t, duration: 0.08, from: 900, to: 200, gain: g * 0.5 });
  },

  footstep(position = null, volume = 0.12) {
    if (!ready()) return;
    noise(out(position), { start: ctx.currentTime, duration: 0.07, from: 700, to: 150, gain: volume });
  },

  land(intensity = 1) {
    if (!ready()) return;
    const t = ctx.currentTime;
    noise(master, { start: t, duration: 0.12, from: 500, to: 80, gain: Math.min(0.5, 0.15 * intensity) });
  },

  ui() {
    if (!ready()) return;
    tone(master, { start: ctx.currentTime, duration: 0.05, from: 1200, type: 'sine', gain: 0.06 });
  },

  roundStart() {
    if (!ready()) return;
    const t = ctx.currentTime;
    [523, 659, 784].forEach((f, i) => tone(master, { start: t + i * 0.12, duration: 0.25, from: f, type: 'triangle', gain: 0.15 }));
  },
};
