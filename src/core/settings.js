// -----------------------------------------------------------------------------
// SETTINGS - persisted to localStorage, observable.
// -----------------------------------------------------------------------------
import { GRAPHICS_PROFILES } from '../config/game.js';

const STORAGE_KEY = 'potatoshooter.settings.v2';

export const DEFAULT_SETTINGS = {
  graphics: 'MEDIUM',
  renderScale: 1,
  antialias: true,
  fov: 75,
  sensitivity: 1,
  adsSensitivity: 1,
  invertY: false,
  bobIntensity: 0.6,
  volume: 0.6,
  showFps: false,
  showCoords: false,
  crosshairColor: '#7dff6a',
  // admin / solo only
  debugTracers: false,
  showHitbox: false,
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const merged = { ...DEFAULT_SETTINGS, ...raw };
    if (!GRAPHICS_PROFILES[merged.graphics]) merged.graphics = DEFAULT_SETTINGS.graphics;
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

const values = load();
const listeners = new Set();

export const settings = {
  get(key) { return values[key]; },
  all() { return { ...values }; },
  set(key, value) {
    if (values[key] === value) return;
    values[key] = value;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(values)); } catch { /* private mode */ }
    listeners.forEach((fn) => fn(key, value));
  },
  reset() {
    Object.keys(DEFAULT_SETTINGS).forEach((k) => settings.set(k, DEFAULT_SETTINGS[k]));
  },
  /** fn(key, value) on every change. Returns an unsubscribe function. */
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

// Small persisted store for non-setting preferences (display name, last loadout).
export const prefs = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(`potatoshooter.${key}`);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`potatoshooter.${key}`, JSON.stringify(value)); } catch { /* ignore */ }
  },
};
