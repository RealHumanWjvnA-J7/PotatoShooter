// -----------------------------------------------------------------------------
// AVATARS - how other players look, move and get hit.
// -----------------------------------------------------------------------------
// Each remote player is a little potato-headed soldier. Visual parts are
// separate from the (invisible) hitboxes, which keep the same dimensions the
// game has always used: a capsule body and a sphere head for headshots.
// Movement uses snapshot interpolation - we render ~100 ms in the past and
// blend between real network updates instead of chasing the latest one.
// -----------------------------------------------------------------------------
import * as THREE from 'three';
import { TEAM_INFO, ffaColorFor } from '../game/modes.js';
import { STAND_HEIGHT } from '../config/game.js';

const INTERP_DELAY_MS = 110;
const MAX_SNAPSHOTS = 20;

const sharedGeo = {
  leg: new THREE.BoxGeometry(0.18, 0.85, 0.2).translate(0, -0.425, 0),
  torso: new THREE.BoxGeometry(0.56, 0.68, 0.3),
  arm: new THREE.BoxGeometry(0.14, 0.14, 0.6).translate(0, 0, -0.3),
  gun: new THREE.BoxGeometry(0.09, 0.14, 0.5).translate(0, 0, -0.25),
  head: new THREE.SphereGeometry(0.23, 14, 10).scale(0.95, 1.15, 0.9),
  eye: new THREE.SphereGeometry(0.035, 6, 6),
  hitBody: new THREE.CapsuleGeometry(0.4, 1.0, 4, 8),
  hitHead: new THREE.SphereGeometry(0.22, 10, 8),
};
const skinMat = new THREE.MeshStandardMaterial({ color: 0xb98a4e, roughness: 0.95 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.6, metalness: 0.3 });
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
const hitMat = new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true });

function makeLabelCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 72;
  return canvas;
}

function drawLabel(canvas, name, color, hpFrac) {
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.font = '600 26px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(name, 128, 24);
  g.fillStyle = color;
  g.fillText(name, 128, 24);
  if (hpFrac !== null) {
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(48, 50, 160, 10);
    g.fillStyle = hpFrac > 0.5 ? '#7dff6a' : hpFrac > 0.25 ? '#ffd04d' : '#ff5a4d';
    g.fillRect(50, 52, 156 * Math.max(0, Math.min(1, hpFrac)), 6);
  }
}

class Avatar {
  constructor(scene, uid) {
    this.uid = uid;
    this.scene = scene;
    this.snapshots = [];
    this.data = {};
    this.lastTp = null;
    this.walkPhase = 0;
    this.renderPos = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();
    this.labelKey = '';

    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);

    this.teamMat = new THREE.MeshStandardMaterial({ color: 0x3b7be8, roughness: 0.7 });

    this.hips = new THREE.Group();
    this.hips.position.y = 0.88;
    this.body.add(this.hips);
    this.legL = new THREE.Mesh(sharedGeo.leg, darkMat); this.legL.position.x = -0.13;
    this.legR = new THREE.Mesh(sharedGeo.leg, darkMat); this.legR.position.x = 0.13;
    this.hips.add(this.legL, this.legR);

    this.upper = new THREE.Group(); // bends at the waist for crouch
    this.upper.position.y = 0.88;
    this.body.add(this.upper);
    this.torso = new THREE.Mesh(sharedGeo.torso, this.teamMat);
    this.torso.position.y = 0.36;
    this.upper.add(this.torso);

    this.headPivot = new THREE.Group();
    this.headPivot.position.y = 0.82;
    this.upper.add(this.headPivot);
    this.head = new THREE.Mesh(sharedGeo.head, skinMat);
    this.head.position.y = 0.0;
    this.headPivot.add(this.head);
    const eyeL = new THREE.Mesh(sharedGeo.eye, eyeMat); eyeL.position.set(-0.08, 0.04, -0.2);
    const eyeR = new THREE.Mesh(sharedGeo.eye, eyeMat); eyeR.position.set(0.08, 0.04, -0.2);
    this.headPivot.add(eyeL, eyeR);

    this.shoulders = new THREE.Group(); // pitches with aim
    this.shoulders.position.y = 0.6;
    this.upper.add(this.shoulders);
    const armL = new THREE.Mesh(sharedGeo.arm, this.teamMat); armL.position.set(-0.2, 0, 0); armL.rotation.y = -0.35;
    const armR = new THREE.Mesh(sharedGeo.arm, this.teamMat); armR.position.set(0.24, 0, 0);
    this.gun = new THREE.Mesh(sharedGeo.gun, darkMat); this.gun.position.set(0.18, 0.05, -0.45);
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, 0.02, -0.52);
    this.gun.add(this.muzzle);
    this.shoulders.add(armL, armR, this.gun);

    [this.legL, this.legR, this.torso, this.head, armL, armR, this.gun].forEach((m) => { m.castShadow = true; });

    // Hitboxes - same sizes as always so balance doesn't change.
    this.hitBody = new THREE.Mesh(sharedGeo.hitBody, hitMat);
    this.hitBody.position.y = STAND_HEIGHT / 2;
    this.hitHead = new THREE.Mesh(sharedGeo.hitHead, hitMat);
    this.hitHead.position.y = STAND_HEIGHT - 0.15;
    this.hitHead.userData.isHeadshot = true;
    [this.hitBody, this.hitHead].forEach((h) => {
      h.visible = false;
      h.userData.remotePlayerId = uid;
      this.root.add(h);
    });

    this.labelCanvas = makeLabelCanvas();
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex, transparent: true, depthWrite: false }));
    this.label.scale.set(1.5, 0.42, 1);
    this.label.position.y = 2.25;
    this.label.renderOrder = 5;
    this.root.add(this.label);

    scene.add(this.root);
  }

  push(data, now) {
    this.data = data;
    const p = data.p || [0, -500, 0];
    const snap = { t: now, x: p[0], y: p[1], z: p[2], yaw: data.yaw || 0, pitch: data.pitch || 0, c: data.c ? 1 : 0, l: data.l || 0, s: data.s || 1 };
    if (this.lastTp !== null && data.tp !== this.lastTp) this.snapshots.length = 0; // respawn: snap, don't glide
    this.lastTp = data.tp;
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && last.x === snap.x && last.y === snap.y && last.z === snap.z && last.yaw === snap.yaw && last.c === snap.c && last.pitch === snap.pitch) {
      last.t = now; // heartbeat - nothing moved
      return;
    }
    this.snapshots.push(snap);
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
  }

  sample(renderT) {
    const s = this.snapshots;
    if (s.length === 0) return null;
    if (s.length === 1 || renderT <= s[0].t) return s[0];
    for (let i = s.length - 1; i > 0; i--) {
      const a = s[i - 1];
      const b = s[i];
      if (renderT >= a.t) {
        if (renderT >= b.t) return b;
        const k = (renderT - a.t) / Math.max(1, b.t - a.t);
        let dyaw = b.yaw - a.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        return {
          x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k,
          yaw: a.yaw + dyaw * k, pitch: a.pitch + (b.pitch - a.pitch) * k,
          c: a.c + (b.c - a.c) * k, l: a.l + (b.l - a.l) * k, s: a.s + (b.s - a.s) * k,
        };
      }
    }
    return s[s.length - 1];
  }

  setLook({ name, color, cssColor, hpFrac }) {
    this.teamMat.color.set(color);
    const key = `${name}|${cssColor}|${hpFrac === null ? '' : Math.round(hpFrac * 20)}`;
    if (key !== this.labelKey) {
      this.labelKey = key;
      drawLabel(this.labelCanvas, name, cssColor, hpFrac);
      this.labelTex.needsUpdate = true;
    }
  }

  update(delta, now, showHitboxes) {
    const alive = this.data.alive !== false && (this.data.hp ?? 1) > 0;
    this.root.visible = alive && this.snapshots.length > 0;
    this.hitBody.visible = showHitboxes;
    this.hitHead.visible = showHitboxes;
    const snap = this.sample(now - INTERP_DELAY_MS);
    if (!snap) return;

    this.prevPos.copy(this.renderPos);
    this.renderPos.set(snap.x, snap.y, snap.z);
    this.root.position.copy(this.renderPos);
    this.root.rotation.set(0, snap.yaw, 0);
    this.root.scale.setScalar(snap.s); // Specials change size - hitboxes included
    this.body.rotation.z = snap.l * 0.8;

    // Walk cycle from actual horizontal speed.
    const speed = delta > 0 ? Math.hypot(this.renderPos.x - this.prevPos.x, this.renderPos.z - this.prevPos.z) / delta : 0;
    const moving = speed > 0.5 && speed < 30;
    this.walkPhase += delta * (moving ? Math.min(14, 4 + speed * 1.2) : 0);
    const swing = moving ? Math.sin(this.walkPhase) * Math.min(0.7, speed * 0.1) : 0;
    this.legL.rotation.x = THREE.MathUtils.damp(this.legL.rotation.x, swing, 12, delta);
    this.legR.rotation.x = THREE.MathUtils.damp(this.legR.rotation.x, -swing, 12, delta);

    // Crouch: bend knees / lower the upper body.
    const c = snap.c;
    this.hips.position.y = 0.88 - c * 0.38;
    this.upper.position.y = 0.88 - c * 0.42;
    this.legL.rotation.x += c * -0.9;
    this.legR.rotation.x += c * 0.5;
    this.shoulders.rotation.x = -snap.pitch;
    this.headPivot.rotation.x = -snap.pitch * 0.6;

    this.hitBody.scale.y = 1 - c * 0.28;
    this.hitBody.position.y = (STAND_HEIGHT / 2) * (1 - c * 0.28);
    this.hitHead.position.y = STAND_HEIGHT - 0.15 - c * 0.5;
    this.label.position.y = 2.25 - c * 0.5;
  }

  muzzleWorld(target) {
    return this.muzzle.getWorldPosition(target);
  }

  dispose() {
    this.scene.remove(this.root);
    this.teamMat.dispose();
    this.labelTex.dispose();
    this.label.material.dispose();
  }
}

export function createAvatarManager(scene) {
  const avatars = new Map();

  return {
    /**
     * Sync with the room's player map.
     * @param {object} players raw player map (may include us)
     * @param {string} myUid
     * @param {(uid, p) => { name, color, cssColor, hpFrac }} lookFor
     */
    sync(players, myUid, lookFor) {
      const now = performance.now();
      const seen = new Set();
      Object.entries(players || {}).forEach(([uid, data]) => {
        if (uid === myUid || !data) return;
        seen.add(uid);
        let av = avatars.get(uid);
        if (!av) { av = new Avatar(scene, uid); avatars.set(uid, av); }
        av.push(data, now);
        av.setLook(lookFor(uid, data));
      });
      avatars.forEach((av, uid) => { if (!seen.has(uid)) { av.dispose(); avatars.delete(uid); } });
    },
    refreshLooks(lookFor) {
      avatars.forEach((av, uid) => av.setLook(lookFor(uid, av.data)));
    },
    update(delta, showHitboxes = false) {
      const now = performance.now();
      avatars.forEach((av) => av.update(delta, now, showHitboxes));
    },
    hitTargets() {
      const out = [];
      avatars.forEach((av) => { if (av.root.visible) out.push(av.hitBody, av.hitHead); });
      return out;
    },
    get(uid) { return avatars.get(uid); },
    positionOf(uid) { const av = avatars.get(uid); return av ? av.renderPos : null; },
    all() { return avatars; },
    clear() { avatars.forEach((av) => av.dispose()); avatars.clear(); },
  };
}

export function lookForPlayer({ uid, data, myTeam, isTeamMode }) {
  const name = String((data && data.name) || 'Player').slice(0, 24);
  const team = data && data.team;
  if (team && TEAM_INFO[team]) {
    const info = TEAM_INFO[team];
    const ally = myTeam && team === myTeam;
    return { name, color: info.color, cssColor: info.css, hpFrac: ally && isTeamMode ? (data.hp || 0) / 165 : null };
  }
  const color = new THREE.Color().setHSL(ffaColorFor(uid), 0.55, 0.5);
  return { name, color, cssColor: '#ffffff', hpFrac: null };
}
