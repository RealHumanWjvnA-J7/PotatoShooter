// -----------------------------------------------------------------------------
// ASSETS - cached GLTF loading with progress reporting.
// -----------------------------------------------------------------------------
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

/**
 * Loads (or returns the cached promise for) a GLTF/GLB file.
 * @param {string} url
 * @param {(fraction: number) => void} [onProgress]
 */
export function loadGLTF(url, onProgress) {
  if (cache.has(url)) return cache.get(url);
  const promise = new Promise((resolve, reject) => {
    loader.load(
      url,
      resolve,
      (e) => { if (onProgress && e.lengthComputable && e.total) onProgress(e.loaded / e.total); },
      (err) => { cache.delete(url); reject(err); },
    );
  });
  cache.set(url, promise);
  return promise;
}

/**
 * Tracks progress across a batch of named loads for the loading screen.
 */
export function createProgressTracker(onUpdate) {
  const items = new Map();
  const report = () => {
    let sum = 0;
    items.forEach((v) => { sum += v.fraction; });
    const current = [...items.entries()].find(([, v]) => v.fraction < 1);
    onUpdate({
      fraction: items.size ? sum / items.size : 1,
      label: current ? `Loading ${current[0]}...` : 'Ready',
      done: [...items.values()].filter((v) => v.fraction >= 1).length,
      total: items.size,
    });
  };
  return {
    track(name, promiseFactory) {
      items.set(name, { fraction: 0 });
      report();
      return promiseFactory((f) => { items.get(name).fraction = Math.min(0.99, f); report(); })
        .then((r) => { items.get(name).fraction = 1; report(); return r; })
        .catch((err) => { items.get(name).fraction = 1; items.get(name).failed = true; report(); throw err; });
    },
  };
}
