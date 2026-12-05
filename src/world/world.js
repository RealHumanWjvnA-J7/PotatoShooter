// -----------------------------------------------------------------------------
// WORLD - scene, lighting, sky, map loading, collision geometry, spawns.
// -----------------------------------------------------------------------------
// Every map mesh is merged into ONE world-space collision geometry with a
// bounding volume hierarchy (three-mesh-bvh). Movement and bullets then test
// against that single BVH instead of hundreds of individual meshes, which is
// both much faster and far more accurate than the old 4-ray wall checks.
// -----------------------------------------------------------------------------
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { loadGLTF } from '../core/assets.js';
import { settings } from '../core/settings.js';
import { GRAPHICS_PROFILES, STAND_HEIGHT, PLAYER_RADIUS } from '../config/game.js';
import { capsuleFits } from './physics.js';
import { buildProps } from './props.js';
import { hashString } from '../game/modes.js';

const SUN_DIR = new THREE.Vector3(0.45, 0.75, 0.25).normalize();

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSky(top, bottom) {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(top) },
      bottom: { value: new THREE.Color(bottom) },
      sunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y * 1.4 + 0.15, 0.0, 1.0);
        vec3 col = mix(bottom, top, pow(h, 0.8));
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

/** Merges every mesh under `root` into one world-space, non-indexed position-only geometry. */
function buildCollisionGeometry(root) {
  root.updateMatrixWorld(true);
  const chunks = [];
  let total = 0;
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.geometry.attributes.position) return;
    if (obj.userData.noCollide) return;
    const geo = obj.geometry;
    const pos = geo.attributes.position;
    const index = geo.index;
    const count = index ? index.count : pos.count;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const vi = index ? index.getX(i) : i;
      v.fromBufferAttribute(pos, vi).applyMatrix4(obj.matrixWorld);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    chunks.push(out);
    total += out.length;
  });
  const merged = new Float32Array(total);
  let offset = 0;
  chunks.forEach((c) => { merged.set(c, offset); offset += c.length; });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  geometry.boundsTree = new MeshBVH(geometry, { maxLeafTris: 8 });
  return geometry;
}

function disposeObject(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    mats.forEach((m) => {
      Object.values(m).forEach((val) => { if (val && val.isTexture && !val.userData.keep) val.dispose(); });
      m.dispose();
    });
  });
}

export function createWorld(renderer) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xb4c8d6, 30, 260);

  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a4436, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2dd, 2.0);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  let sky = makeSky(0x4f86c6, 0xc9dceb);
  scene.add(sky);

  // Fallback ground so there's always something to stand on.
  const fallbackGround = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x5d7a3e, roughness: 1 }),
  );
  fallbackGround.receiveShadow = true;

  const state = {
    mapDef: null,
    mapRoot: null,
    collider: null, // THREE.Mesh with geometry.boundsTree
    bounds: new THREE.Box3(),
    spawnPoints: [],
    dummySpots: [],
    hill: null,
  };

  const extraColliders = []; // dynamic things bullets can hit (practice dummies)

  function setCollider(root) {
    const geometry = buildCollisionGeometry(root);
    if (state.collider) state.collider.geometry.dispose();
    const collider = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ wireframe: true, color: 0x00ff88 }));
    collider.raycast = acceleratedRaycast;
    collider.visible = false;
    collider.matrixAutoUpdate = false;
    state.collider = collider;
    geometry.computeBoundingBox();
    state.bounds.copy(geometry.boundingBox);
  }

  function useFallbackGround() {
    if (!fallbackGround.parent) scene.add(fallbackGround);
    fallbackGround.updateMatrixWorld(true);
    setCollider(fallbackGround);
  }
  useFallbackGround();

  // --- raycasting helpers ----------------------------------------------------
  const ray = new THREE.Raycaster();
  ray.firstHitOnly = true;

  /** First hit against level geometry (and practice dummies). */
  function raycast(origin, dir, far = 1000) {
    ray.set(origin, dir);
    ray.far = far;
    ray.firstHitOnly = true;
    const hits = state.collider ? ray.intersectObject(state.collider, false) : [];
    let best = hits[0] || null;
    if (extraColliders.length) {
      ray.firstHitOnly = false;
      const extra = ray.intersectObjects(extraColliders, true);
      if (extra[0] && (!best || extra[0].distance < best.distance)) best = extra[0];
    }
    return best;
  }

  // --- spawns ------------------------------------------------------------------
  function groundBelow(x, y, z, maxDrop = 50) {
    const hit = raycast(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0), maxDrop);
    return hit && hit.face && hit.face.normal.y > 0.6 ? hit.point.y : null;
  }

  function validateSpawn(x, y, z) {
    const g = groundBelow(x, y + 1.5, z, 6);
    if (g === null) return null;
    const feet = new THREE.Vector3(x, g + 0.02, z);
    return capsuleFits(state.collider, feet, STAND_HEIGHT + 0.1, PLAYER_RADIUS + 0.05) ? feet : null;
  }

  function computeSpawns(mapDef) {
    const out = [];
    let rejected = 0;
    (mapDef.spawnPoints || []).forEach(([x, y, z]) => {
      const p = validateSpawn(x, y, z);
      if (p) out.push(p); else rejected++;
    });
    if (rejected) console.warn(`[world] ${mapDef.id}: ${rejected} configured spawn point(s) have no floor under them or are inside geometry - ignored. Update spawnPoints in src/config/maps.js.`);
    if (out.length >= 14) return out;

    // Sample extra spawns from the geometry, deterministically per map so every
    // client derives the same list (and the same KOTH hill).
    const rng = mulberry32(hashString(mapDef.id));
    const b = state.bounds;
    const size = new THREE.Vector3(); b.getSize(size);
    const shrink = 0.12;
    const down = new THREE.Vector3(0, -1, 0);
    for (let i = 0; i < 800 && out.length < 14; i++) {
      const x = b.min.x + size.x * (shrink + rng() * (1 - 2 * shrink));
      const z = b.min.z + size.z * (shrink + rng() * (1 - 2 * shrink));
      // Collect every surface in this column, prefer the lowest walkable one
      // with headroom (keeps spawns off rooftops and out of solid props).
      ray.set(new THREE.Vector3(x, b.max.y + 5, z), down);
      ray.far = size.y + 10;
      ray.firstHitOnly = false;
      const hits = ray.intersectObject(state.collider, false);
      ray.firstHitOnly = true;
      for (let h = hits.length - 1; h >= 0; h--) {
        const hit = hits[h];
        if (!hit.face || hit.face.normal.y < 0.75) continue;
        const feet = new THREE.Vector3(x, hit.point.y + 0.02, z);
        if (out.some((p) => p.distanceToSquared(feet) < 36)) break;
        if (mapDef.hill && Math.hypot(x - mapDef.hill[0], z - mapDef.hill[2]) < 8) break;
        if (capsuleFits(state.collider, feet, STAND_HEIGHT + 0.3, PLAYER_RADIUS + 0.15)) { out.push(feet); }
        break;
      }
    }
    if (out.length === 0) out.push(new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y + 2, (b.min.z + b.max.z) / 2));
    return out;
  }

  function computeDummySpots(mapDef) {
    const out = [];
    (mapDef.dummies || []).forEach(([x, y, z]) => {
      const g = groundBelow(x, y + 2, z, 10);
      if (g !== null) out.push(new THREE.Vector3(x, g, z));
    });
    return out;
  }

  function computeHill(mapDef) {
    if (mapDef.hill) {
      const [x, y, z] = mapDef.hill;
      const g = groundBelow(x, y + 2, z, 10);
      return new THREE.Vector3(x, g ?? y, z);
    }
    const c = new THREE.Vector3(); state.bounds.getCenter(c);
    let best = state.spawnPoints[0];
    let bestD = Infinity;
    state.spawnPoints.forEach((p) => {
      const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    });
    return best ? best.clone() : c;
  }

  // --- map loading ---------------------------------------------------------------
  async function loadMap(mapDef, onProgress) {
    let gltf;
    try {
      gltf = await loadGLTF(mapDef.file, onProgress);
    } catch (err) {
      console.error(`[world] failed to load map ${mapDef.file}`, err);
      state.mapDef = mapDef;
      useFallbackGround();
      state.spawnPoints = computeSpawns({ ...mapDef, spawnPoints: [] });
      state.hill = computeHill({ ...mapDef, hill: null });
      state.dummySpots = [];
      return false;
    }

    if (state.mapRoot) {
      scene.remove(state.mapRoot);
      disposeObject(state.mapRoot);
    }
    scene.remove(fallbackGround);

    // GLTF scenes are cached by the loader - clone so a later reload of the same
    // map still works after we dispose this copy.
    const root = gltf.scene.clone(true);
    root.scale.setScalar(mapDef.scale || 1);
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    // Compute every local matrix from position/rotation/scale FIRST, then freeze
    // the static level. (Freezing before the first update left each mesh with an
    // identity matrix, so every part collapsed onto its parent's origin.)
    root.updateMatrixWorld(true);
    const mapBox = new THREE.Box3().setFromObject(root);

    // Props (cover, containers, ...) are placed in world units and dropped onto
    // the map, so build the map's collider first, then one for everything.
    const level = new THREE.Group();
    level.name = `map:${mapDef.id}`;
    level.add(root);
    if (mapDef.props && mapDef.props.length) {
      setCollider(root);
      const top = mapBox.max.y + 5;
      const groundAt = (x, z) => {
        const hit = raycast(new THREE.Vector3(x, top, z), new THREE.Vector3(0, -1, 0), top - mapBox.min.y + 10);
        return hit && hit.face && hit.face.normal.y > 0.5 ? hit.point.y : null;
      };
      level.add(buildProps(mapDef.props, groundAt));
    }
    level.updateMatrixWorld(true);
    const playBox = mapBox.clone();
    if (mapDef.playArea) {
      const [x0, z0, x1, z1] = mapDef.playArea;
      playBox.min.x = Math.min(x0, x1); playBox.max.x = Math.max(x0, x1);
      playBox.min.z = Math.min(z0, z1); playBox.max.z = Math.max(z0, z1);
    }
    level.traverse((o) => { o.matrixAutoUpdate = false; });
    scene.add(level);
    state.mapRoot = level;
    state.mapDef = mapDef;

    setCollider(level);
    state.bounds.copy(playBox); // the playable area: spawn sampling, KOTH hill, movement boundary
    state.spawnPoints = computeSpawns(mapDef);
    state.hill = computeHill(mapDef);
    state.dummySpots = computeDummySpots(mapDef);

    const skyCfg = mapDef.sky || {};
    scene.remove(sky);
    sky.geometry.dispose(); sky.material.dispose();
    sky = makeSky(skyCfg.top ?? 0x4f86c6, skyCfg.bottom ?? 0xc9dceb);
    scene.add(sky);
    scene.fog.color.set(skyCfg.fog ?? 0xb4c8d6);

    applyGraphics();
    return true;
  }

  // --- graphics --------------------------------------------------------------
  function applyGraphics() {
    const p = GRAPHICS_PROFILES[settings.get('graphics')] || GRAPHICS_PROFILES.MEDIUM;
    renderer.shadowMap.enabled = p.shadows;
    sun.castShadow = p.shadows;
    if (p.shadows) {
      const maxTex = renderer.capabilities.maxTextureSize || 4096;
      const res = Math.min(p.shadowRes, maxTex);
      sun.shadow.mapSize.set(res, res);
      const extent = 40 + res / 128;
      Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: 300 });
      sun.shadow.camera.updateProjectionMatrix();
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    scene.fog.far = p.drawDistance;
    scene.fog.near = p.drawDistance * 0.15;

    const aniso = Math.min(p.anisotropy, renderer.capabilities.getMaxAnisotropy());
    scene.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (m.map && m.map.anisotropy !== aniso) { m.map.anisotropy = aniso; m.map.needsUpdate = true; }
        m.needsUpdate = true;
      });
    });
    renderer.shadowMap.needsUpdate = true;
  }

  const _sunPos = new THREE.Vector3();
  let shadowTimer = 0;
  function update(delta, focus) {
    const p = GRAPHICS_PROFILES[settings.get('graphics')] || GRAPHICS_PROFILES.MEDIUM;
    sky.position.copy(focus);
    if (p.shadows) {
      // Snap to texel-ish increments to reduce shadow shimmering while moving.
      const snap = 0.5;
      _sunPos.set(Math.round(focus.x / snap) * snap, Math.round(focus.y / snap) * snap, Math.round(focus.z / snap) * snap);
      sun.target.position.copy(_sunPos);
      sun.position.copy(_sunPos).addScaledVector(SUN_DIR, 120);
      sun.target.updateMatrixWorld();
      shadowTimer += delta;
      if (p.shadowFps > 0 && shadowTimer >= 1 / p.shadowFps) {
        shadowTimer = 0;
        renderer.shadowMap.needsUpdate = true;
      }
    } else {
      sun.position.copy(focus).addScaledVector(SUN_DIR, 120);
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();
    }
  }

  /**
   * Keeps a position inside the playable area (an invisible boundary that only
   * affects movement, never bullets). Returns true if it had to push back.
   */
  function clampToPlayArea(pos, margin = 0.5) {
    const b = state.bounds;
    if (b.isEmpty()) return false;
    const x = Math.min(Math.max(pos.x, b.min.x + margin), b.max.x - margin);
    const z = Math.min(Math.max(pos.z, b.min.z + margin), b.max.z - margin);
    if (x === pos.x && z === pos.z) return false;
    pos.x = x; pos.z = z;
    return true;
  }

  function setColliderDebugVisible(on) {
    if (!state.collider) return;
    if (on && !state.collider.parent) scene.add(state.collider);
    state.collider.visible = on;
  }

  return {
    scene, sun, state, raycast, loadMap, applyGraphics, update, extraColliders,
    groundBelow, setColliderDebugVisible, clampToPlayArea,
    get collider() { return state.collider; },
  };
}
