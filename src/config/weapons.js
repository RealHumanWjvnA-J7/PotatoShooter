// -----------------------------------------------------------------------------
// WEAPONS
// -----------------------------------------------------------------------------
// `id` is what goes over the network and into saved loadouts - keep it stable.
// position / scopedPosition / rotation values are hand-tuned against each
// model's normalised bounding box (see player/weapons.js) - don't touch them
// unless you re-tune the viewmodel in-engine.
//
// family:   used by Specials perks ('pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'melee')
// fireMode: 'semi' (one shot per click, gated by the fire animation),
//           'auto' (held, cadence = fireRate rounds/sec), or 'melee'.
// fireAnim: clip name for the fire animation (defaults to 'shoot').
// -----------------------------------------------------------------------------

export const WEAPONS = [
  {
    id: 'pistol', name: 'Pistol', file: 'assets/Pistol.glb',
    slot: 'secondary', family: 'pistol',
    magSize: 12, fireMode: 'semi', damage: 7,
    position: [-0.02, -1.5, -1.5], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.11, -1.12, -0.7], scopedRotation: [0, Math.PI, 0],
    scopedFov: 60, scopedSensitivity: 0.75,
    recoilY: 0.045, recoilX: 0.025,
    sound: { pitch: 1.3, body: 0.6, tail: 0.18 },
  },
  {
    id: 'rifle', name: 'Rifle', file: 'assets/rifle.glb',
    slot: 'primary', family: 'rifle',
    magSize: 30, fireMode: 'auto', fireRate: 9, damage: 7,
    position: [0.07, -0.42, -0.8], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.325, -0.365, -0.7], scopedRotation: [0, Math.PI, 0],
    scopedFov: 45, scopedSensitivity: 0.55,
    recoilY: 0.052, recoilX: 0.040,
    sound: { pitch: 1.0, body: 0.8, tail: 0.22 },
  },
  {
    id: 'shotgun', name: 'Shotgun', file: 'assets/shotgun.glb',
    slot: 'primary', family: 'shotgun',
    magSize: 7, fireMode: 'semi', damage: 5, pellets: 8, spreadAngle: 0.06,
    pumpAction: true,
    position: [0.22, -0.55, -0.8], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.1, -0.4, -0.6], scopedRotation: [0, Math.PI, 0],
    scopedFov: 55, scopedSensitivity: 0.65,
    recoilY: 0.5, recoilX: 0.5,
    sound: { pitch: 0.7, body: 1.0, tail: 0.35 },
  },
  {
    id: 'doublebarrel', name: 'Double Barrel', file: 'assets/db.glb',
    slot: 'primary', family: 'shotgun',
    magSize: 2, fireMode: 'semi', damage: 7, pellets: 12, spreadAngle: 0.1,
    position: [0.15, -0.48, -0.9], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.036, -0.35, -0.35], scopedRotation: [0, Math.PI, 0],
    scopedFov: 65, scopedSensitivity: 0.80,
    recoilY: 0.65, recoilX: 0.35,
    sound: { pitch: 0.6, body: 1.0, tail: 0.4 },
  },
  {
    id: 'smg', name: 'SMG', file: 'assets/smg.glb',
    slot: 'primary', family: 'smg',
    magSize: 35, fireMode: 'auto', fireRate: 13, damage: 3,
    position: [0.09, -0.65, -0.75], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.354, -0.433, -0.65], scopedRotation: [0, Math.PI, 0],
    scopedFov: 50, scopedSensitivity: 0.60,
    recoilY: 0.032, recoilX: 0.038,
    sound: { pitch: 1.4, body: 0.55, tail: 0.14 },
  },
  {
    id: 'sniper', name: 'Sniper', file: 'assets/sniper.glb',
    slot: 'primary', family: 'sniper',
    magSize: 5, fireMode: 'semi', damage: 60, exemptFromFalloff: true,
    boltAction: true,
    position: [0.1, -0.4, -1.0], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.0475, -0.2335, -0.6], scopedRotation: [0, Math.PI, 0],
    scopedFov: 25, scopedSensitivity: 0.30,
    recoilY: 0.25, recoilX: 0.05,
    sound: { pitch: 0.8, body: 1.0, tail: 0.6 },
  },
  {
    id: '357', name: '.357', file: 'assets/357.glb',
    slot: 'secondary', family: 'pistol',
    magSize: 6, fireMode: 'semi', damage: 15, exemptFromFalloff: true,
    reloadSpeedMult: 0.65,
    position: [-0.02, -1, -1], rotation: [0, Math.PI, 0],
    scopedPosition: [-0.168, -0.745, -0.5], scopedRotation: [0, Math.PI, 0],
    scopedFov: 60, scopedSensitivity: 0.7,
    recoilY: 0.2, recoilX: 0.2,
    sound: { pitch: 0.9, body: 0.9, tail: 0.35 },
  },
  {
    // Melee: never a loadout pick - everyone always carries it (V to equip).
    // Can't ADS. Damage depends on which hitZone the swing lands in; the last
    // zone's maxDistance doubles as the weapon's reach.
    id: 'baton', name: 'Baton', file: 'assets/Baton.glb',
    slot: 'melee', family: 'melee',
    fireMode: 'melee', fireAnim: 'swing',
    damage: 35, swingCooldown: 0.6,
    hitZones: [
      { maxDistance: 1.2, damageMult: 1.0 },
      { maxDistance: 2.0, damageMult: 0.6 },
    ],
    position: [0.05, -0.5, -0.7], rotation: [0, Math.PI, 0],
    recoilY: 0.03, recoilX: 0.02,
  },
];

export const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export const MELEE_IDS = WEAPONS.filter((w) => w.slot === 'melee').map((w) => w.id);

/** Viewmodel normalisation defaults (longest model dimension -> this many units, then scaled). */
export const DEFAULT_TARGET_LENGTH = 0.9;
export const DEFAULT_SCALE_MULTIPLIER = 3.0;
