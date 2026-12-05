// -----------------------------------------------------------------------------
// PROPS - code-built level dressing / cover (containers, barriers, crates,
// pipes, ramps) that maps can place from src/config/maps.js.
// -----------------------------------------------------------------------------
// Positions are WORLD units (after the map's scale): [x, z]; y is found by
// dropping the prop onto the map. `rot` is a yaw in degrees.
// Textures are tiny procedural pixel-noise canvases with nearest filtering so
// they match the blocky look of the Blockbench maps.
// -----------------------------------------------------------------------------
import * as THREE from 'three';

const TEXEL = 1 / 16; // world units per texture pixel - same density everywhere

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shade = (hex, k) => {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `rgb(${Math.min(255, c.r * 255) | 0},${Math.min(255, c.g * 255) | 0},${Math.min(255, c.b * 255) | 0})`;
};

function canvasTexture(w, h, paint, seed = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  paint(ctx, mulberry32(seed), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.px = [w, h];
  tex.userData.keep = true; // shared across map loads - never disposed
  return tex;
}

/** Fills with `base` plus per-pixel brightness noise. */
function noise(ctx, rnd, w, h, base, amount = 0.12, y0 = 0, y1 = h) {
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < w; x++) {
      ctx.fillStyle = shade(base, 1 + (rnd() - 0.5) * 2 * amount);
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

// --- textures (cached per colour) ------------------------------------------------
const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

/** Corrugated steel: vertical ribs, a darker rail along the top and bottom. */
const corrugated = (color) => cached(`corr:${color}`, () => canvasTexture(16, 41, (ctx, rnd, w, h) => {
  noise(ctx, rnd, w, h, color, 0.06);
  for (let x = 0; x < w; x++) {
    const k = [1.12, 1.0, 0.82, 0.92][x % 4];
    for (let y = 0; y < h; y++) {
      ctx.fillStyle = shade(color, k * (1 + (rnd() - 0.5) * 0.1));
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // rails
  for (const [y0, y1] of [[0, 2], [h - 2, h]]) noise(ctx, rnd, w, h, shade(color, 0.6), 0.08, y0, y1);
  // rust streaks
  for (let i = 0; i < 5; i++) {
    const x = (rnd() * w) | 0; const y = 2 + ((rnd() * (h - 6)) | 0); const len = 2 + ((rnd() * 6) | 0);
    ctx.fillStyle = 'rgba(110,60,25,0.45)';
    ctx.fillRect(x, y, 1, len);
  }
}, color));

/** Container door end: two leaves, locking bars. */
const doorTex = (color) => cached(`door:${color}`, () => canvasTexture(39, 41, (ctx, rnd, w, h) => {
  noise(ctx, rnd, w, h, color, 0.07);
  ctx.fillStyle = shade(color, 0.55);
  ctx.fillRect(0, 0, w, 2); ctx.fillRect(0, h - 2, w, 2); ctx.fillRect(0, 0, 2, h); ctx.fillRect(w - 2, 0, 2, h);
  ctx.fillRect(19, 0, 1, h);
  ctx.fillStyle = shade(color, 0.4);
  for (const x of [8, 14, 24, 30]) ctx.fillRect(x, 3, 1, h - 6);
  ctx.fillStyle = '#c9c4b8';
  for (const x of [7, 13, 23, 29]) ctx.fillRect(x, 19, 3, 2);
}, color));

const concreteTex = () => cached('concrete', () => canvasTexture(16, 16, (ctx, rnd, w, h) => {
  noise(ctx, rnd, w, h, 0xa8a49b, 0.1);
  for (let i = 0; i < 6; i++) { ctx.fillStyle = 'rgba(60,60,55,0.35)'; ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 1, 1); }
}));

const stripeTex = () => cached('stripe', () => canvasTexture(16, 16, (ctx, rnd, w, h) => {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const yellow = ((x + y) >> 2) % 2 === 0;
      ctx.fillStyle = shade(yellow ? 0xe0b020 : 0x222222, 1 + (rnd() - 0.5) * 0.16);
      ctx.fillRect(x, y, 1, 1);
    }
  }
}));

const crateTex = () => cached('crate', () => canvasTexture(19, 19, (ctx, rnd, w, h) => {
  noise(ctx, rnd, w, h, 0xa87a46, 0.1);
  ctx.fillStyle = shade(0x6e4a26, 1);
  for (const y of [6, 12]) ctx.fillRect(0, y, w, 1); // plank gaps
  noise(ctx, rnd, w, 2, 0x7d5630, 0.08, 0, 2); noise(ctx, rnd, w, h, 0x7d5630, 0.08, h - 2, h);
  for (let y = 0; y < h; y++) {
    for (const x of [0, 1, w - 2, w - 1]) { ctx.fillStyle = shade(0x7d5630, 1 + (rnd() - 0.5) * 0.16); ctx.fillRect(x, y, 1, 1); }
  }
  // diagonal brace
  for (let i = 2; i < w - 2; i++) { ctx.fillStyle = shade(0x7d5630, 1 + (rnd() - 0.5) * 0.16); ctx.fillRect(i, h - 1 - i, 1, 2); }
}));

const plankTex = () => cached('plank', () => canvasTexture(16, 16, (ctx, rnd, w, h) => {
  noise(ctx, rnd, w, h, 0x9a6d3c, 0.1);
  ctx.fillStyle = shade(0x5e3f1f, 1);
  for (const x of [0, 5, 10]) ctx.fillRect(x, 0, 1, h);
  for (let i = 0; i < 4; i++) { ctx.fillStyle = shade(0x5e3f1f, 1); ctx.fillRect(2 + ((rnd() * 12) | 0), (rnd() * h) | 0, 1, 1); }
}));

const pipeTex = (color) => cached(`pipe:${color}`, () => canvasTexture(16, 16, (ctx, rnd, w, h) => {
  noise(ctx, rnd, w, h, color, 0.08);
  for (let i = 0; i < 4; i++) { ctx.fillStyle = 'rgba(110,60,25,0.4)'; ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 1); }
}, color));

const mat = (map, extra = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.9, metalness: 0, ...extra });

/**
 * Box whose UVs are in texture pixels, so textures keep one density whatever
 * the size (shared materials, RepeatWrapping).
 */
function box(w, h, d, material) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const map = Array.isArray(material) ? material[0].map : material.map;
  const [pw, ph] = map ? map.userData.px : [16, 16];
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = dims[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * fu / (pw * TEXEL), uv.getY(k) * fv / (ph * TEXEL));
    }
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// --- prop builders (local origin = centre of the footprint at ground level) ---
const CONTAINER = { L: 6.06, W: 2.44, H: 2.59, T: 0.08 };
const RAMP_RUN_PER_RISE = 1.5; // ~34 degrees - comfortably walkable

/**
 * Shipping container, long along local X.
 * open: 'none' | 'one' (doors swung open at +X) | 'both' (a walk-through tunnel)
 * ramp: a plank ramp up to the roof from the +X end (only with open: 'none')
 * roofCrates: [[x, z, size], ...] crates on the roof, local coordinates
 */
function container({ color = 0xa23b2c, open = 'none', ramp: withRamp = false, roofCrates = [], rampDrop = 0 }) {
  const g = new THREE.Group();
  const { L, W, H, T } = CONTAINER;
  const side = mat(corrugated(color));
  const ends = mat(doorTex(color));
  const floor = mat(plankTex());
  const add = (m, x, y, z) => { m.position.set(x, y, z); g.add(m); return m; };
  add(box(L, T, W, floor), 0, T / 2 + 0.02, 0);
  add(box(L, T, W, side), 0, H - T / 2, 0);
  add(box(L, H, T, side), 0, H / 2, W / 2 - T / 2);
  add(box(L, H, T, side), 0, H / 2, -W / 2 + T / 2);
  // corner posts
  const post = mat(corrugated(0x2b2b2b));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(box(0.14, H, 0.14, post), sx * (L / 2 - 0.07), H / 2, sz * (W / 2 - 0.07));
  const endWall = (sign) => add(box(T, H, W, ends), sign * (L / 2 - T / 2), H / 2, 0);
  const swungDoors = (sign) => {
    for (const sz of [-1, 1]) {
      // Leaf spans from its hinge (at the side wall) towards the middle when
      // closed; the pivot then swings it outwards.
      const leaf = box(T, H - 0.1, W / 2, ends);
      const pivot = new THREE.Group();
      pivot.position.set(sign * L / 2, 0, sz * W / 2);
      leaf.position.set(0, H / 2, -sz * W / 4);
      pivot.rotation.y = -sign * sz * THREE.MathUtils.degToRad(100);
      pivot.add(leaf);
      g.add(pivot);
    }
  };
  if (open === 'none') { endWall(1); endWall(-1); }
  else if (open === 'one') { endWall(-1); swungDoors(1); }
  else { swungDoors(1); swungDoors(-1); }
  if (withRamp) {
    // rampDrop: how far the ground at the ramp's foot is below the container's
    // base (worked out by buildProps), so the ramp always meets the ground.
    // The board's top surface crosses the roof edge exactly at roof height and
    // runs 35 cm onto the roof (a small bump, no lip to catch on). Its foot is
    // sunk 15 cm into the ground.
    const OVERLAP = 0.35;
    const height = H + OVERLAP / RAMP_RUN_PER_RISE - 0.07 + rampDrop + 0.15;
    const run = height * RAMP_RUN_PER_RISE;
    const r = ramp({ height, run });
    r.rotation.y = Math.PI;
    r.position.set(L / 2 - OVERLAP + run, -rampDrop - 0.15, 0);
    g.add(r);
  }
  if (roofCrates.length) {
    const c = crates({ layout: roofCrates.map(([x, z, size]) => [x, z, 0, size]) });
    c.position.y = H;
    g.add(c);
  }
  return g;
}

/** Concrete "jersey" barrier, long along local X (3 m). */
function barrier({ stripe = false }) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.3, 0); shape.lineTo(0.3, 0); shape.lineTo(0.3, 0.08); shape.lineTo(0.12, 0.3);
  shape.lineTo(0.1, 0.82); shape.lineTo(-0.1, 0.82); shape.lineTo(-0.12, 0.3); shape.lineTo(-0.3, 0.08); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false });
  geo.translate(0, 0, -1.5);
  geo.rotateY(Math.PI / 2);
  // ExtrudeGeometry UVs are in shape units - scale to texture pixels.
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / (16 * TEXEL), uv.getY(i) / (16 * TEXEL));
  const m = new THREE.Mesh(geo, mat(stripe ? stripeTex() : concreteTex()));
  m.castShadow = true; m.receiveShadow = true;
  const g = new THREE.Group(); g.add(m);
  return g;
}

/** Stack of wooden crates. layout: array of [x, z, level, size] in local units. */
function crates({ layout = [[0, 0, 0, 1.2]] }) {
  const g = new THREE.Group();
  const m = mat(crateTex());
  const heights = new Map();
  layout.forEach(([x, z, level, size = 1.2]) => {
    const key = `${x},${z}`;
    const y = level === 0 ? 0 : (heights.get(key) || 0);
    const c = box(size, size, size, m);
    c.position.set(x, y + size / 2, z);
    c.rotation.y = (x * 7 + z * 13 + level) % 3 * 0.04 - 0.04;
    g.add(c);
    heights.set(key, y + size);
  });
  return g;
}

/** Pyramid of large pipes (3-2-1), long along local X. */
function pipes({ color = 0x7f8a8f, length = 4.2, r = 0.38 }) {
  const g = new THREE.Group();
  const m = mat(pipeTex(color), { metalness: 0.2, roughness: 0.7 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x1d1d1d, roughness: 1 });
  const geo = new THREE.CylinderGeometry(r, r, length, 14, 1, false);
  geo.rotateZ(Math.PI / 2);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (2 * Math.PI * r) / (16 * TEXEL), uv.getY(i) * length / (16 * TEXEL));
  const capGeo = new THREE.CircleGeometry(r * 0.8, 14).rotateY(Math.PI / 2);
  [[3, 0], [2, 1], [1, 2]].forEach(([count, row]) => {
    for (let i = 0; i < count; i++) {
      const z = (i - (count - 1) / 2) * 2 * r;
      const y = r + row * r * Math.sqrt(3);
      const p = new THREE.Mesh(geo, m);
      p.position.set(0, y, z); p.castShadow = true; p.receiveShadow = true;
      g.add(p);
      for (const s of [-1, 1]) {
        const cap = new THREE.Mesh(capGeo, inner);
        cap.position.set(s * (length / 2 + 0.005), y, z);
        cap.rotation.y = s > 0 ? 0 : Math.PI;
        cap.userData.noCollide = true;
        g.add(cap);
      }
    }
  });
  // wooden chocks under the bottom row
  const pm = mat(plankTex());
  for (const x of [-length / 2 + 0.4, length / 2 - 0.4]) {
    const chock = box(0.2, 0.12, 6 * r + 0.3, pm);
    chock.position.set(x, 0.06, 0);
    g.add(chock);
  }
  return g;
}

/** Plank ramp rising along local +X from the ground to `height`. */
function ramp({ height = 2.6, run = 4.2, width = 1.4 }) {
  const g = new THREE.Group();
  const len = Math.hypot(height, run);
  const board = box(len, 0.12, width, mat(plankTex()));
  board.position.set(run / 2, height / 2, 0);
  board.rotation.z = Math.atan2(height, run);
  g.add(board);
  return g;
}

const BUILDERS = { container, barrier, crates, pipes, ramp };

/**
 * Builds and grounds every prop. `groundAt(x, z, fromY)` returns the floor
 * height (or null). Returns a Group in world units.
 */
export function buildProps(list, groundAt) {
  const root = new THREE.Group();
  root.name = 'props';
  (list || []).forEach((p) => {
    const build = BUILDERS[p.type];
    if (!build) { console.warn('[props] unknown prop type', p.type); return; }
    const [x, z] = p.at;
    const yaw = THREE.MathUtils.degToRad(p.rot || 0);
    const local = (lx, lz) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
    const params = { ...p };
    let y = p.y;
    if (y === undefined) {
      // Sit on the lowest point under the footprint so nothing floats on slopes.
      const hx = p.type === 'container' ? CONTAINER.L / 2 : p.type === 'pipes' ? 2 : p.type === 'barrier' ? 1.5 : 0.6;
      const hz = p.type === 'container' ? CONTAINER.W / 2 : p.type === 'pipes' ? 1.1 : 0.4;
      const samples = [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz], [hx, 0], [-hx, 0]]
        .map(([lx, lz]) => groundAt(...local(lx, lz)))
        .filter((v) => v !== null);
      y = samples.length ? Math.min(...samples) - 0.04 : 0;
    }
    if (p.type === 'container' && p.ramp) {
      // Find the ramp foot (two passes: the run depends on the drop).
      let drop = 0;
      for (let k = 0; k < 2; k++) {
        const run = (CONTAINER.H + 0.32 + drop) * RAMP_RUN_PER_RISE;
        const g = groundAt(...local(CONTAINER.L / 2 - 0.35 + run, 0));
        drop = g === null ? 0 : Math.max(-1.5, y - g);
      }
      params.rampDrop = drop;
    }
    if (p.type === 'ramp' && p.top !== undefined) {
      // Free-standing ramp up to a ledge at height `top`.
      const foot = groundAt(x, z);
      y = (foot ?? 0) - 0.15;
      params.height = p.top - y;
      params.run = params.height * RAMP_RUN_PER_RISE;
    }
    const obj = build(params);
    obj.rotation.y = yaw;
    obj.position.set(x, y + (p.lift || 0), z);
    root.add(obj);
  });
  return root;
}

export const CONTAINER_SIZE = CONTAINER;
