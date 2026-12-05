// -----------------------------------------------------------------------------
// PHYSICS - capsule character controller against the level BVH.
// -----------------------------------------------------------------------------
// The player is a capsule (feet at `position`). Each sub-step we move, then
// push the capsule out of every triangle it overlaps (BVH shapecast), detect
// floors from the push direction, auto-step up small ledges/stairs and snap
// down onto stairs/slopes when walking off them.
// -----------------------------------------------------------------------------
import * as THREE from 'three';
import {
  GRAVITY, JUMP_SPEED, STEP_HEIGHT, PLAYER_RADIUS, STAND_HEIGHT, CROUCH_HEIGHT,
  GROUND_ACCEL, AIR_ACCEL,
} from '../config/game.js';

const HEAD_CLEARANCE = 0.12; // capsule top sits this far above the eye
const FLOOR_NORMAL_Y = 0.6;  // surfaces steeper than ~53 degrees are walls
const MAX_SUBSTEP = 1 / 120;

const _segment = new THREE.Line3();
const _box = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _ray = new THREE.Ray();
const _down = new THREE.Vector3(0, -1, 0);

/**
 * Pushes a capsule (segment + radius) out of the collider's triangles.
 * Mutates `segment`. Returns { floor: boolean, ceiling: boolean, normal: Vector3 }.
 */
function resolveCapsule(collider, segment, radius, out) {
  out.floor = false;
  out.ceiling = false;
  out.normal.set(0, 0, 0);
  if (!collider || !collider.geometry.boundsTree) return out;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    _box.makeEmpty().expandByPoint(segment.start).expandByPoint(segment.end);
    _box.min.addScalar(-radius); _box.max.addScalar(radius);
    collider.geometry.boundsTree.shapecast({
      intersectsBounds: (box) => box.intersectsBox(_box),
      intersectsTriangle: (tri) => {
        const dist = tri.closestPointToSegment(segment, _triPoint, _capPoint);
        if (dist >= radius) return;
        const depth = radius - dist;
        if (dist > 1e-6) _dir.subVectors(_capPoint, _triPoint).divideScalar(dist);
        else tri.getNormal(_dir);
        segment.start.addScaledVector(_dir, depth);
        segment.end.addScaledVector(_dir, depth);
        out.normal.add(_dir);
        if (_dir.y > FLOOR_NORMAL_Y) out.floor = true;
        if (_dir.y < -0.5) out.ceiling = true;
        moved = true;
      },
    });
    if (!moved) break;
  }
  if (out.normal.lengthSq() > 0) out.normal.normalize();
  return out;
}

function setSegment(segment, feet, capsuleHeight, radius) {
  segment.start.set(feet.x, feet.y + radius, feet.z);
  segment.end.set(feet.x, feet.y + Math.max(radius, capsuleHeight - radius), feet.z);
}

/** True if a capsule standing at `feet` overlaps nothing. */
export function capsuleFits(collider, feet, capsuleHeight, radius = PLAYER_RADIUS) {
  if (!collider || !collider.geometry.boundsTree) return true;
  setSegment(_segment, feet, capsuleHeight, radius);
  _box.makeEmpty().expandByPoint(_segment.start).expandByPoint(_segment.end);
  _box.min.addScalar(-radius); _box.max.addScalar(radius);
  let hit = false;
  collider.geometry.boundsTree.shapecast({
    intersectsBounds: (box) => box.intersectsBox(_box),
    intersectsTriangle: (tri) => {
      if (tri.closestPointToSegment(_segment, _triPoint, _capPoint) < radius - 0.01) { hit = true; return true; }
      return false;
    },
  });
  return !hit;
}

export class CharacterController {
  constructor() {
    this.position = new THREE.Vector3(); // feet
    this.velocity = new THREE.Vector3();
    this.eyeHeight = STAND_HEIGHT;
    this.radius = PLAYER_RADIUS;
    this.grounded = false;
    this.crouching = false;
    this.groundNormal = new THREE.Vector3(0, 1, 0);
    this._apexY = null;
    this._contact = { floor: false, ceiling: false, normal: new THREE.Vector3() };
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._start = new THREE.Vector3();
    this._n0 = new THREE.Vector3();
  }

  get capsuleHeight() { return this.eyeHeight + HEAD_CLEARANCE; }

  teleport(feet) {
    this.position.copy(feet);
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this._apexY = null;
  }

  jump() {
    if (!this.grounded) return false;
    this.velocity.y = JUMP_SPEED;
    this.grounded = false;
    this._apexY = this.position.y;
    return true;
  }

  /**
   * @param {number} delta seconds
   * @param {THREE.Vector3} wishVelocity desired horizontal velocity (world space)
   * @param {{ collider, wantCrouch: boolean }} opts
   * @returns {{ landed: boolean, fallDistance: number }}
   */
  update(delta, wishVelocity, { collider, wantCrouch }) {
    const result = { landed: false, fallDistance: 0 };

    // Crouch / stand (only stand up if there's headroom).
    const targetEye = wantCrouch ? CROUCH_HEIGHT : STAND_HEIGHT;
    if (targetEye > this.eyeHeight && !capsuleFits(collider, this.position, STAND_HEIGHT + HEAD_CLEARANCE, this.radius - 0.02)) {
      // blocked - stay low
    } else {
      this.eyeHeight = THREE.MathUtils.damp(this.eyeHeight, targetEye, 14, delta);
      if (Math.abs(this.eyeHeight - targetEye) < 0.005) this.eyeHeight = targetEye;
    }
    this.crouching = this.eyeHeight < STAND_HEIGHT - 0.15;

    const steps = Math.max(1, Math.ceil(delta / MAX_SUBSTEP));
    const dt = delta / steps;
    for (let i = 0; i < steps; i++) this._step(dt, wishVelocity, collider, result);
    return result;
  }

  _step(dt, wish, collider, result) {
    const wasGrounded = this.grounded;
    const v = this.velocity;

    // Horizontal acceleration toward the wish velocity.
    const accel = wasGrounded ? GROUND_ACCEL : AIR_ACCEL;
    const dvx = wish.x - v.x;
    const dvz = wish.z - v.z;
    const dvLen = Math.hypot(dvx, dvz);
    if (dvLen > 0) {
      const change = Math.min(dvLen, accel * dt);
      v.x += (dvx / dvLen) * change;
      v.z += (dvz / dvLen) * change;
    }
    v.y -= GRAVITY * dt;
    if (wasGrounded && v.y < 0) v.y = -2; // keep a little downward pressure for floor contact

    this._start.copy(this.position);
    const first = this._move(this.position, v.x * dt, v.y * dt, v.z * dt, collider);
    // _move reuses one contact object - copy it before any further moves.
    const contact = { floor: first.floor, ceiling: first.ceiling, normal: this._n0.copy(first.normal) };

    // Auto step-up: if we were on the ground and a ledge blocked us, try again
    // from STEP_HEIGHT higher and keep whichever got us further.
    const wantedH = Math.hypot(v.x * dt, v.z * dt);
    if (wasGrounded && wantedH > 1e-5) {
      const gotH = Math.hypot(this.position.x - this._start.x, this.position.z - this._start.z);
      if (gotH < wantedH * 0.7) {
        // Probe with this substep's movement first. If that gains nothing, probe
        // a little further: a capsule's round bottom has to get partly over a
        // ledge's edge before it can rest on it, and one substep (~4 cm) isn't
        // enough to clear the lip at the top of a ramp or a curb.
        const tryStep = (dist, minRise, lift) => {
          const alt = this._tmpA.copy(this._start);
          const k = dist / wantedH;
          this._move(alt, 0, lift, 0, collider);
          // Forward in <=10 cm increments so a long probe can't tunnel through a thin wall.
          const parts = Math.max(1, Math.ceil(dist / 0.1));
          for (let n = 0; n < parts; n++) this._move(alt, (v.x * dt * k) / parts, 0, (v.z * dt * k) / parts, collider);
          const altContact = this._move(alt, 0, -lift - 0.05, 0, collider);
          const altH = Math.hypot(alt.x - this._start.x, alt.z - this._start.z);
          const rise = alt.y - this._start.y;
          if (altContact.floor && altH > gotH + 1e-4 && rise >= minRise && rise <= STEP_HEIGHT + 0.01) {
            this.position.copy(alt);
            Object.assign(contact, { floor: true, ceiling: false });
            contact.normal.set(0, 1, 0);
            return true;
          }
          return false;
        };
        // A full-height lift fails under a low lintel (a doorway threshold), so
        // retry with a small lift before giving up.
        const progressed = () => Math.hypot(this.position.x - this._start.x, this.position.z - this._start.z) >= wantedH * 0.3;
        const plain = (lift) => tryStep(wantedH, -Infinity, lift) && progressed();
        if (!plain(STEP_HEIGHT) && !plain(0.2) && Math.abs(contact.normal.y) > 0.02) {
          // Blocked by an edge (not a flat wall): probe further forward.
          outer: for (const lift of [STEP_HEIGHT, 0.2]) {
            for (const d of [0.14, 0.27, PLAYER_RADIUS]) if (d > wantedH && tryStep(d, 0.03, lift)) break outer;
          }
        }
      }
    }

    let onFloor = contact.floor;

    // Snap down stairs / slopes instead of hopping off them.
    if (!onFloor && wasGrounded && v.y <= 0 && collider) {
      _ray.origin.set(this.position.x, this.position.y + 0.05, this.position.z);
      _ray.direction.copy(_down);
      const hit = collider.geometry.boundsTree.raycastFirst(_ray, THREE.DoubleSide);
      if (hit && hit.distance <= STEP_HEIGHT + 0.05 && hit.face && Math.abs(hit.face.normal.y) > FLOOR_NORMAL_Y) {
        this.position.y = hit.point.y;
        onFloor = true;
      }
    }

    if (onFloor) {
      if (v.y < 0) v.y = 0;
      if (!wasGrounded && this._apexY !== null) {
        result.landed = true;
        result.fallDistance = Math.max(result.fallDistance, this._apexY - this.position.y);
      }
      this._apexY = null;
      this.groundNormal.copy(contact.normal.lengthSq() ? contact.normal : this.groundNormal);
    } else {
      if (wasGrounded || this._apexY === null) this._apexY = this.position.y;
      else this._apexY = Math.max(this._apexY, this.position.y);
      if (contact.ceiling && v.y > 0) v.y = 0;
      // Slide along walls / steep slopes: drop the velocity component into the surface.
      if (contact.normal.lengthSq() > 0) {
        const into = v.dot(contact.normal);
        if (into < 0) v.addScaledVector(contact.normal, -into);
      }
    }
    if (onFloor && contact.normal.lengthSq() > 0 && Math.abs(contact.normal.y) < FLOOR_NORMAL_Y) {
      // Remove velocity going into walls while grounded too. (Only for walls:
      // doing this for a walkable slope's normal cancelled all uphill movement.)
      const n = this._tmpB.set(contact.normal.x, 0, contact.normal.z);
      if (n.lengthSq() > 1e-6) {
        n.normalize();
        const into = v.x * n.x + v.z * n.z;
        if (into < 0) { v.x -= n.x * into; v.z -= n.z * into; }
      }
    }
    this.grounded = onFloor;
  }

  _move(pos, dx, dy, dz, collider) {
    pos.x += dx; pos.y += dy; pos.z += dz;
    setSegment(_segment, pos, this.capsuleHeight, this.radius);
    const contact = resolveCapsule(collider, _segment, this.radius, this._contact);
    pos.set(_segment.start.x, _segment.start.y - this.radius, _segment.start.z);
    return contact;
  }
}
