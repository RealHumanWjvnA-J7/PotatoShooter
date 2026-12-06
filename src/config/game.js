// -----------------------------------------------------------------------------
// CORE GAME TUNING
// -----------------------------------------------------------------------------

/** Shown in the corner of the main menu - bump it with each release so it's
 *  obvious which version a browser is actually running. */
export const BUILD = '2.1.0 · maps fix';

export const ROOMS = ['Server 1', 'Server 2', 'Server 3', 'Server 4', 'Server 5'];

// Health / respawn
export const MAX_HP = 150;
export const HP_REGEN_DELAY = 5;   // seconds since last damage before regen starts
export const HP_REGEN_RATE = 12;   // hp per second while regenerating
export const RESPAWN_DELAY = 3;    // seconds dead before the loadout screen opens
export const SPAWN_PROTECTION = 1.5; // seconds of damage immunity after spawning

// Anyone below this Y dies instantly (fell out of the map).
export const DEATH_BOUNDARY_Y = -150;

// Fall damage: free for the first SAFE units, then -PER_INTERVAL HP per UNIT_INTERVAL units.
export const FALL_DAMAGE_SAFE_DISTANCE = 2;
export const FALL_DAMAGE_PER_UNIT_INTERVAL = 2;
export const FALL_DAMAGE_PER_INTERVAL = 5;

// Damage falloff: -PER_INTERVAL damage per UNIT_INTERVAL units (weapons can opt out).
export const FALLOFF_UNIT_INTERVAL = 20;
export const FALLOFF_PER_INTERVAL = 1;

// The network rules cap a single damage event at this value.
export const MAX_DAMAGE_EVENT = 300;

// Movement / physics (units are metres-ish, seconds)
export const MOVE_SPEED = 6;
export const SPRINT_MULTIPLIER = 1.6;
export const CROUCH_SPEED_MULTIPLIER = 0.2;
export const ADS_SPEED_MULTIPLIER = 0.7;
export const JUMP_SPEED = 7.5;
export const GRAVITY = 24;
export const GROUND_ACCEL = 60;
export const AIR_ACCEL = 12;
export const STEP_HEIGHT = 0.45;

export const STAND_HEIGHT = 1.8; // eye height when standing
export const CROUCH_HEIGHT = 1.0; // eye height when crouched
export const PLAYER_RADIUS = 0.4;

export const LEAN_ANGLE = 20 * (Math.PI / 180);
export const LEAN_OFFSET = 0.45;

// Camera
export const BASE_MOUSE_SENSITIVITY = 0.0022; // radians per pixel at sensitivity 1.0
export const BOB_SMOOTHING = 10;
export const BOB_PROFILES = {
  idle:   { freq: 0.8, vertAmp: 0.006, horizAmp: 0.003 },
  walk:   { freq: 4,   vertAmp: 0.04,  horizAmp: 0.028 },
  sprint: { freq: 8,   vertAmp: 0.08,  horizAmp: 0.05 },
  crouch: { freq: 1.1, vertAmp: 0.012, horizAmp: 0.008 },
};

export const FAKE_SCOPE_FOV = 55;
export const MAX_BULLET_HOLES = 120;

// Graphics presets. shadowRes is clamped to the GPU's max texture size at runtime.
export const GRAPHICS_PROFILES = {
  POTATO: { shadows: false, shadowRes: 0,    anisotropy: 1,  pixelRatioCap: 0.75, sunGlow: false, shadowFps: 0,  drawDistance: 140 },
  LOW:    { shadows: false, shadowRes: 0,    anisotropy: 2,  pixelRatioCap: 1,    sunGlow: false, shadowFps: 0,  drawDistance: 200 },
  MEDIUM: { shadows: true,  shadowRes: 1024, anisotropy: 4,  pixelRatioCap: 1.25, sunGlow: false, shadowFps: 15, drawDistance: 260 },
  HIGH:   { shadows: true,  shadowRes: 2048, anisotropy: 8,  pixelRatioCap: 1.5,  sunGlow: true,  shadowFps: 30, drawDistance: 320 },
  ULTRA:  { shadows: true,  shadowRes: 4096, anisotropy: 16, pixelRatioCap: 2,    sunGlow: true,  shadowFps: 60, drawDistance: 400 },
};
