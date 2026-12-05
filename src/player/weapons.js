// -----------------------------------------------------------------------------
// WEAPONS - first-person viewmodels, animation, ammo, firing cadence.
// -----------------------------------------------------------------------------
// This module decides WHEN a shot happens and what it looks like in your
// hands. What the shot HITS is handled by main.js (it owns the world, the
// network and the damage rules).
// -----------------------------------------------------------------------------
import * as THREE from 'three';
import { WEAPONS, WEAPON_BY_ID, MELEE_IDS, DEFAULT_TARGET_LENGTH, DEFAULT_SCALE_MULTIPLIER } from '../config/weapons.js';
import { loadGLTF } from '../core/assets.js';
import { audio } from '../core/audio.js';
import { fireRateMultiplier, fireAnimSpeed, reloadAnimSpeed, spreadMultiplier } from '../game/combat.js';

export const VIEWMODEL_FOV = 70; // the viewmodel offsets were tuned at this FOV
const DRAW_TIME = 0.28;
const PROCEDURAL_RELOAD_TIME = 1.5;
const SEMI_MIN_INTERVAL = 0.09;

export function createWeaponSystem() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, 1, 0.01, 20);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(3, 6, 2);
  scene.add(key);
  const flashLight = new THREE.PointLight(0xffc070, 0, 4, 2);
  flashLight.position.set(0.2, -0.1, -1);
  scene.add(flashLight);

  const rig = new THREE.Group();
  scene.add(rig);

  const weapons = new Map(WEAPONS.map((cfg) => [cfg.id, {
    cfg,
    loaded: false,
    failed: false,
    pivot: null,
    mixer: null,
    actions: {},
    basePos: null, baseRot: null, scopedPos: null, scopedRot: null,
    ammo: cfg.magSize || 0,
    busy: false,
    reloading: false,
    waitingForBolt: false,
    nextFireAt: 0,
    reloadTimer: null,
    pending: [], // 'finished' listeners waiting on an animation
  }]));

  let loadout = WEAPONS.map((w) => w.id); // order shown on number keys
  let currentId = 'pistol';
  let ads = false;
  let adsBlend = 0;
  let drawTimer = 0;
  let procReload = 0; // >0 while a procedural (no-animation) reload is lowering the gun
  let special = null;
  const listeners = { change: [] };
  const emitChange = () => listeners.change.forEach((fn) => fn());

  function current() { return weapons.get(currentId); }

  async function loadOne(cfg, onProgress) {
    const w = weapons.get(cfg.id);
    try {
      const gltf = await loadGLTF(cfg.file, onProgress);
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3();
      let hasMesh = false;
      model.traverse((o) => {
        if (o.isMesh && o.geometry) {
          o.geometry.computeBoundingBox();
          box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
          hasMesh = true;
          o.frustumCulled = false;
        }
      });
      if (!hasMesh) box.setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const longest = Math.max(size.x, size.y, size.z) || 1;
      model.position.sub(center);

      const pivot = new THREE.Group();
      pivot.add(model);
      pivot.scale.setScalar(((cfg.targetLength ?? DEFAULT_TARGET_LENGTH) / longest) * (cfg.scaleMultiplier ?? DEFAULT_SCALE_MULTIPLIER));
      pivot.rotation.set(...(cfg.rotation || [0, Math.PI, 0]));
      pivot.position.set(...(cfg.position || [0, -0.38, -0.6]));
      pivot.visible = cfg.id === currentId;
      rig.add(pivot);

      w.pivot = pivot;
      w.basePos = pivot.position.clone();
      w.baseRot = pivot.quaternion.clone();
      w.scopedRot = w.baseRot.clone();
      if (cfg.scopedPosition) {
        w.scopedPos = new THREE.Vector3(...cfg.scopedPosition);
        if (cfg.scopedRotation) w.scopedRot = new THREE.Quaternion().setFromEuler(new THREE.Euler(...cfg.scopedRotation));
      }

      if (gltf.animations && gltf.animations.length) {
        w.mixer = new THREE.AnimationMixer(model);
        gltf.animations.forEach((clip) => {
          const action = w.mixer.clipAction(clip);
          action.clampWhenFinished = true;
          action.setLoop(THREE.LoopOnce, 1);
          w.actions[clip.name.toLowerCase()] = action;
        });
      }
      w.loaded = true;
    } catch (err) {
      console.error(`[weapons] failed to load ${cfg.name}`, err);
      w.failed = true;
    }
    emitChange();
  }

  function playAnim(w, name, { timeScale = 1, onFinish } = {}) {
    const action = w.actions[name];
    if (!action || !w.mixer) { if (onFinish) onFinish(); return false; }
    w.mixer.stopAllAction();
    action.reset();
    action.timeScale = timeScale;
    action.play();
    if (onFinish) {
      const done = (e) => {
        if (e.action !== action) return;
        w.mixer.removeEventListener('finished', done);
        w.pending = w.pending.filter((fn) => fn !== done);
        onFinish();
      };
      w.pending.push(done);
      w.mixer.addEventListener('finished', done);
    }
    return true;
  }

  function cancelActions(w) {
    if (w.mixer) {
      w.mixer.stopAllAction();
      w.pending.forEach((fn) => w.mixer.removeEventListener('finished', fn));
    }
    w.pending = [];
    clearTimeout(w.reloadTimer);
    w.busy = false;
    w.reloading = false;
    if (w.pivot && w.basePos) { w.pivot.position.copy(w.basePos); w.pivot.quaternion.copy(w.baseRot); }
  }

  function owned(id) { return loadout.includes(id); }

  function switchTo(id, { instant = false } = {}) {
    const next = weapons.get(id);
    if (!next || !next.loaded || !owned(id)) return false;
    if (id === currentId && !instant) return false;
    const prev = current();
    cancelActions(prev);
    if (prev.pivot) prev.pivot.visible = false;
    currentId = id;
    if (next.pivot) next.pivot.visible = true;
    cancelActions(next);
    procReload = 0;
    drawTimer = instant ? 0 : DRAW_TIME;
    setAds(false);
    emitChange();
    return true;
  }

  function setLoadout(ids, { refill = true, equip = null } = {}) {
    const all = [...ids, ...MELEE_IDS.filter((m) => !ids.includes(m))];
    loadout = all.filter((id) => WEAPON_BY_ID[id]);
    if (refill) {
      weapons.forEach((w) => {
        cancelActions(w);
        w.ammo = w.cfg.magSize || 0;
        w.waitingForBolt = false;
        w.nextFireAt = 0;
      });
    }
    const target = equip && owned(equip) ? equip : loadout.find((id) => weapons.get(id).loaded) || loadout[0];
    weapons.forEach((w) => { if (w.pivot) w.pivot.visible = false; });
    currentId = target;
    if (current().pivot) current().pivot.visible = true;
    drawTimer = DRAW_TIME;
    ads = false;
    emitChange();
  }

  function cycle(step) {
    const ids = loadout.filter((id) => weapons.get(id).loaded);
    if (ids.length < 2) return;
    const i = Math.max(0, ids.indexOf(currentId));
    switchTo(ids[(i + step + ids.length) % ids.length]);
  }

  function selectSlot(slot) {
    const id = loadout[slot];
    if (id) switchTo(id);
  }

  function equipMelee() {
    const id = MELEE_IDS.find((m) => owned(m) && weapons.get(m).loaded);
    if (id) switchTo(id);
  }

  function setAds(on) {
    const w = current();
    ads = !!on && w.loaded && w.cfg.fireMode !== 'melee';
    emitChange();
  }

  function reload() {
    const w = current();
    if (!w.loaded || w.cfg.fireMode === 'melee' || w.busy || w.reloading || drawTimer > 0) return false;
    if (w.ammo >= w.cfg.magSize) return false;
    w.reloading = true;
    w.busy = true;
    setAds(false);
    audio.reload();
    const finish = () => {
      w.ammo = w.cfg.magSize;
      w.reloading = false;
      w.busy = false;
      w.waitingForBolt = false;
      procReload = 0;
      emitChange();
    };
    const missing = w.cfg.magSize - w.ammo;
    const animName = w.actions[`reload${missing}`] ? `reload${missing}` : 'reload';
    const speed = reloadAnimSpeed(w.cfg, special) * (w.cfg.reloadSpeedMult || 1);
    if (!playAnim(w, animName, { timeScale: speed, onFinish: finish })) {
      // No reload animation in this model - do a procedural lower/raise instead
      // of the old instant reload.
      const duration = PROCEDURAL_RELOAD_TIME / speed;
      procReload = duration;
      w.reloadTimer = setTimeout(finish, duration * 1000);
    }
    emitChange();
    return true;
  }

  function bolt() {
    const w = current();
    if (!w.loaded || w.busy || w.reloading) return false;
    if (!w.waitingForBolt) return false;
    w.busy = true;
    const anim = w.actions.rack ? 'rack' : (w.actions.bolt ? 'bolt' : null);
    const finish = () => { w.busy = false; w.waitingForBolt = false; emitChange(); };
    if (anim) playAnim(w, anim, { onFinish: finish }); else finish();
    emitChange();
    return true;
  }

  function inspect() {
    const w = current();
    if (!w.loaded || w.busy || w.reloading || !w.actions.inspect) return;
    w.busy = true;
    playAnim(w, 'inspect', { onFinish: () => { w.busy = false; } });
  }

  /**
   * Attempts one trigger pull right now. Returns null if nothing fired, or
   * { weapon, pellets: [{x, y}] (NDC offsets), melee: boolean }.
   */
  function tryFire(nowSec) {
    const w = current();
    if (!w.loaded || w.busy || w.reloading || drawTimer > 0) return null;
    const cfg = w.cfg;

    if (cfg.fireMode === 'melee') {
      if (nowSec < w.nextFireAt) return null;
      w.nextFireAt = nowSec + (cfg.swingCooldown ?? 0.6);
      w.busy = true;
      playAnim(w, cfg.fireAnim || 'shoot', { onFinish: () => { w.busy = false; emitChange(); } });
      if (!w.actions[cfg.fireAnim || 'shoot']) w.busy = false;
      audio.swing();
      emitChange();
      return { weapon: cfg, pellets: [{ x: 0, y: 0 }], melee: true };
    }

    if (w.waitingForBolt) { bolt(); return null; }
    if (w.ammo <= 0) {
      audio.empty();
      reload();
      return null;
    }
    if (nowSec < w.nextFireAt) return null;

    w.ammo--;
    const fireAnim = cfg.fireAnim || 'shoot';
    if (cfg.fireMode === 'auto') {
      const interval = 1 / ((cfg.fireRate || 8) * fireRateMultiplier(cfg, special));
      // Accumulate from the previous shot time (not "now") so the fire rate holds
      // at low frame rates - main.js may fire several rounds in one frame.
      w.nextFireAt = Math.max(w.nextFireAt, nowSec - interval) + interval;
      const clip = w.actions[fireAnim];
      const speed = clip ? Math.max(1, clip.getClip().duration / interval) : 1;
      playAnim(w, fireAnim, { timeScale: speed });
    } else {
      w.busy = true;
      w.nextFireAt = nowSec + SEMI_MIN_INTERVAL;
      const cycles = cfg.boltAction || cfg.pumpAction;
      const onDone = () => {
        w.busy = false;
        if (cycles && w.ammo > 0) w.waitingForBolt = true;
        emitChange();
      };
      if (!playAnim(w, fireAnim, { timeScale: fireAnimSpeed(cfg, special), onFinish: onDone })) onDone();
    }

    flashLight.intensity = 6;
    const pellets = [];
    const count = cfg.pellets || 1;
    const spread = count > 1 ? (cfg.spreadAngle ?? 0.05) * spreadMultiplier(cfg, special) : 0;
    for (let i = 0; i < count; i++) {
      pellets.push(count > 1 ? { x: (Math.random() - 0.5) * spread, y: (Math.random() - 0.5) * spread } : { x: 0, y: 0 });
    }
    emitChange();
    return { weapon: cfg, pellets, melee: false };
  }

  /**
   * @param {number} delta
   * @param {object} p procedural inputs: { sway: {x,y}, bob: {vert, horiz}, lean, leanOffset, recoil: {x,y}, moving, sprinting }
   */
  const _targetPos = new THREE.Vector3();
  const _targetRot = new THREE.Quaternion();
  function update(delta, p) {
    const w = current();
    if (w.mixer) w.mixer.update(delta);
    drawTimer = Math.max(0, drawTimer - delta);
    if (procReload > 0) procReload = Math.max(0, procReload - delta);
    flashLight.intensity = Math.max(0, flashLight.intensity - delta * 80);

    adsBlend = THREE.MathUtils.damp(adsBlend, ads ? 1 : 0, 14, delta);
    const hip = 1 - adsBlend;

    if (w.pivot && w.basePos) {
      if (w.scopedPos) {
        _targetPos.lerpVectors(w.basePos, w.scopedPos, adsBlend);
        _targetRot.slerpQuaternions(w.baseRot, w.scopedRot, adsBlend);
      } else {
        _targetPos.copy(w.basePos);
        _targetRot.copy(w.baseRot);
      }
      w.pivot.position.copy(_targetPos);
      w.pivot.quaternion.copy(_targetRot);
    }

    // Draw / procedural reload: drop the gun below the screen and bring it back.
    const drawK = drawTimer > 0 ? drawTimer / DRAW_TIME : 0;
    let reloadK = 0;
    if (procReload > 0 && w.reloading) {
      const total = PROCEDURAL_RELOAD_TIME / ((reloadAnimSpeed(w.cfg, special) * (w.cfg.reloadSpeedMult || 1)) || 1);
      const t = 1 - procReload / total;
      reloadK = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
    }
    const sprintTilt = p.sprinting && !ads ? 1 : 0;

    rig.position.set(
      (-p.sway.x * 0.4 - p.bob.horiz * 0.08 + p.leanOffset * 0.3) * hip,
      (p.sway.y * 0.4 - p.bob.vert * 0.08) * hip - drawK * 0.35 - reloadK * 0.3 - sprintTilt * 0.04,
      p.recoil.x * -0.3,
    );
    const kick = ads ? 0.08 : 0.25;
    rig.rotation.set(
      (p.sway.y * 0.12) * hip + p.recoil.x * kick - drawK * 0.6 - reloadK * 0.5 - sprintTilt * 0.12,
      (-p.sway.x * 0.12) * hip + p.recoil.y * kick + sprintTilt * 0.25,
      p.lean * hip + reloadK * 0.4,
      'YXZ',
    );
  }

  function setFov(fov) {
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
  function setAspect(aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); }

  return {
    scene, camera,
    loadAll(tracker) {
      return Promise.all(WEAPONS.map((cfg) => tracker.track(cfg.name, (prog) => loadOne(cfg, prog)).catch(() => {})));
    },
    current, currentId: () => currentId, get: (id) => weapons.get(id),
    loadout: () => loadout,
    setLoadout, switchTo, cycle, selectSlot, equipMelee,
    setAds, isAds: () => ads, adsBlend: () => adsBlend,
    reload, bolt, inspect, tryFire, update, setFov, setAspect,
    setSpecial(s) { special = s; },
    isDrawing: () => drawTimer > 0,
    onChange(fn) { listeners.change.push(fn); },
  };
}
