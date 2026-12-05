// -----------------------------------------------------------------------------
// EFFECTS - bullet holes, impact particles, tracers, muzzle flashes.
// -----------------------------------------------------------------------------
import * as THREE from 'three';
import { MAX_BULLET_HOLES } from '../config/game.js';

function makeRadialTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createEffects(scene) {
  // --- bullet holes: one InstancedMesh ring buffer --------------------------
  const holeGeo = new THREE.CircleGeometry(0.045, 10);
  const holeMat = new THREE.MeshBasicMaterial({
    map: makeRadialTexture('rgba(10,10,10,1)', 'rgba(10,10,10,0)'),
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const holes = new THREE.InstancedMesh(holeGeo, holeMat, MAX_BULLET_HOLES);
  holes.count = 0;
  holes.frustumCulled = false;
  holes.renderOrder = 1;
  scene.add(holes);
  let holeCursor = 0;
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3(1, 1, 1);
  const _z = new THREE.Vector3(0, 0, 1);

  function bulletHole(point, normal) {
    _q.setFromUnitVectors(_z, normal);
    const spin = new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * Math.PI * 2);
    _q.multiply(spin);
    _s.setScalar(0.8 + Math.random() * 0.5);
    _m.compose(point.clone().addScaledVector(normal, 0.003), _q, _s);
    holes.setMatrixAt(holeCursor, _m);
    holeCursor = (holeCursor + 1) % MAX_BULLET_HOLES;
    holes.count = Math.min(MAX_BULLET_HOLES, holes.count + 1);
    holes.instanceMatrix.needsUpdate = true;
  }

  function clearHoles() {
    holes.count = 0;
    holeCursor = 0;
  }

  // --- particles: one Points cloud with a ring buffer -----------------------
  const MAX_P = 600;
  const pPos = new Float32Array(MAX_P * 3);
  const pCol = new Float32Array(MAX_P * 3);
  const pVel = new Float32Array(MAX_P * 3);
  const pLife = new Float32Array(MAX_P);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.07, vertexColors: true, transparent: true, depthWrite: false,
    map: makeRadialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'),
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  scene.add(points);
  let pCursor = 0;
  for (let i = 0; i < MAX_P; i++) pPos[i * 3 + 1] = -9999;

  const _c = new THREE.Color();
  function burst(point, normal, color, count = 8, speed = 2.5, spread = 0.9) {
    _c.set(color);
    for (let n = 0; n < count; n++) {
      const i = pCursor;
      pCursor = (pCursor + 1) % MAX_P;
      pPos[i * 3] = point.x; pPos[i * 3 + 1] = point.y; pPos[i * 3 + 2] = point.z;
      const vx = normal.x + (Math.random() - 0.5) * spread * 2;
      const vy = normal.y + (Math.random() - 0.5) * spread * 2 + 0.4;
      const vz = normal.z + (Math.random() - 0.5) * spread * 2;
      const k = speed * (0.4 + Math.random() * 0.8);
      pVel[i * 3] = vx * k; pVel[i * 3 + 1] = vy * k; pVel[i * 3 + 2] = vz * k;
      const shade = 0.75 + Math.random() * 0.4;
      pCol[i * 3] = _c.r * shade; pCol[i * 3 + 1] = _c.g * shade; pCol[i * 3 + 2] = _c.b * shade;
      pLife[i] = 0.35 + Math.random() * 0.35;
    }
  }

  function impact(point, normal) {
    burst(point, normal, 0xbfb6a6, 7, 2.2);
    burst(point, normal, 0xffd27a, 2, 4, 0.5);
  }

  function blood(point, normal) {
    burst(point, normal, 0xb3201a, 10, 2.0, 1.0);
  }

  // --- tracers ---------------------------------------------------------------
  const tracers = [];
  const tracerMatCache = new Map();
  function tracerMat(color) {
    if (!tracerMatCache.has(color)) {
      tracerMatCache.set(color, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
    }
    return tracerMatCache.get(color);
  }
  function tracer(from, to, color = 0xffe08a, life = 0.08, permanent = false) {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = permanent ? new THREE.LineBasicMaterial({ color }) : tracerMat(color).clone();
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    scene.add(line);
    tracers.push({ line, life, maxLife: life, permanent });
  }
  function clearDebugTracers() {
    for (let i = tracers.length - 1; i >= 0; i--) {
      if (tracers[i].permanent) {
        scene.remove(tracers[i].line);
        tracers[i].line.geometry.dispose();
        tracers[i].line.material.dispose();
        tracers.splice(i, 1);
      }
    }
  }

  // --- muzzle flashes (world) -------------------------------------------------
  const flashMat = new THREE.SpriteMaterial({
    map: makeRadialTexture('rgba(255,240,200,1)', 'rgba(255,140,40,0)'),
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const flashes = [];
  function muzzleFlash(position, scale = 0.6) {
    const s = new THREE.Sprite(flashMat);
    s.position.copy(position);
    s.scale.setScalar(scale * (0.8 + Math.random() * 0.4));
    scene.add(s);
    flashes.push({ s, life: 0.05 });
  }

  function update(delta) {
    // particles
    let any = false;
    for (let i = 0; i < MAX_P; i++) {
      if (pLife[i] <= 0) continue;
      any = true;
      pLife[i] -= delta;
      if (pLife[i] <= 0) { pPos[i * 3 + 1] = -9999; continue; }
      pVel[i * 3 + 1] -= 9.8 * delta;
      pPos[i * 3] += pVel[i * 3] * delta;
      pPos[i * 3 + 1] += pVel[i * 3 + 1] * delta;
      pPos[i * 3 + 2] += pVel[i * 3 + 2] * delta;
    }
    if (any) pGeo.attributes.position.needsUpdate = true;
    if (any) pGeo.attributes.color.needsUpdate = true;

    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i];
      if (t.permanent) continue;
      t.life -= delta;
      if (t.life <= 0) {
        scene.remove(t.line);
        t.line.geometry.dispose();
        t.line.material.dispose();
        tracers.splice(i, 1);
      } else {
        t.line.material.opacity = 0.9 * (t.life / t.maxLife);
      }
    }

    for (let i = flashes.length - 1; i >= 0; i--) {
      flashes[i].life -= delta;
      if (flashes[i].life <= 0) { scene.remove(flashes[i].s); flashes.splice(i, 1); }
    }
  }

  return { bulletHole, clearHoles, impact, blood, tracer, clearDebugTracers, muzzleFlash, update };
}
