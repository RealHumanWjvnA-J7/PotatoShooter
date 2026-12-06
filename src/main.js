// -----------------------------------------------------------------------------
// POTATO SHOOTER - entry point. Wires the systems together and runs the loop.
// -----------------------------------------------------------------------------
//   core/     settings, input, audio, asset loading
//   world/    scene + map + collision, physics, effects, avatars, dummies
//   player/   weapons / viewmodels
//   net/      Firebase accounts, room sync, match state
//   game/     pure rules: combat math, game modes (unit tested)
//   ui/       HUD and screens
// -----------------------------------------------------------------------------
import * as THREE from 'three';
import { settings } from './core/settings.js';
import { createInput } from './core/input.js';
import { audio } from './core/audio.js';
import { createProgressTracker } from './core/assets.js';
import { createWorld } from './world/world.js';
import { CharacterController } from './world/physics.js';
import { createEffects } from './world/effects.js';
import { createAvatarManager, lookForPlayer } from './world/avatars.js';
import { TargetDummy } from './world/targetDummy.js';
import { createWeaponSystem, VIEWMODEL_FOV } from './player/weapons.js';
import { loginOrSignUp, watchAuthState, logOut, fetchRoomInfo, banPlayer, joinRoom } from './net/network.js';
import { loadFirebase } from './net/firebase.js';
import { createMatchState } from './net/matchState.js';
import {
  computeOutgoingDamage, applyIncomingDamage, fallDamage, maxHpFor, speedMultiplier,
  scaleMultiplier, regenMultiplier, recoilMultiplier, meleeReach,
} from './game/combat.js';
import {
  getMode, resolveTeam, isEnemy, forcedLoadout, combatRules, modeSpeedMultiplier,
  scoreForKill, teamAfterDeath, teamScores, TEAM_INFO,
} from './game/modes.js';
import { createHud } from './ui/hud.js';
import * as screens from './ui/screens.js';
import { $, formatTime, show } from './ui/dom.js';
import {
  ROOMS, RESPAWN_DELAY, SPAWN_PROTECTION, HP_REGEN_DELAY, HP_REGEN_RATE, DEATH_BOUNDARY_Y,
  MOVE_SPEED, SPRINT_MULTIPLIER, CROUCH_SPEED_MULTIPLIER, ADS_SPEED_MULTIPLIER,
  LEAN_ANGLE, LEAN_OFFSET, BOB_PROFILES, BOB_SMOOTHING, FAKE_SCOPE_FOV, BASE_MOUSE_SENSITIVITY,
  GRAPHICS_PROFILES, STAND_HEIGHT, PLAYER_RADIUS, BUILD,
} from './config/game.js';
import { WEAPON_BY_ID } from './config/weapons.js';
import { HEAVY_ARMOR_HP } from './config/specials.js';
import { MAPS, MAP_BY_ID, DEFAULT_MAP_ID } from './config/maps.js';
import { MODES, GUN_GAME_LADDER } from './config/modes.js';

const DEBUG = new URLSearchParams(location.search).has('debug');

// =============================================================================
// Renderer / core systems
// =============================================================================
const renderer = new THREE.WebGLRenderer({ antialias: settings.get('antialias'), powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.autoClear = false;
$('game').appendChild(renderer.domElement);

const world = createWorld(renderer);
const camera = new THREE.PerspectiveCamera(settings.get('fov'), 1, 0.05, 1200);
camera.rotation.order = 'YXZ';
const effects = createEffects(world.scene);
const weapons = createWeaponSystem();
const avatars = createAvatarManager(world.scene);
const hud = createHud();
const input = createInput(renderer.domElement);
const controller = new CharacterController();
const clock = new THREE.Clock();

function applyPixelRatio() {
  const p = GRAPHICS_PROFILES[settings.get('graphics')] || GRAPHICS_PROFILES.MEDIUM;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, p.pixelRatioCap) * settings.get('renderScale'));
}
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  weapons.setAspect(w / h);
}
applyPixelRatio();
onResize();
window.addEventListener('resize', onResize);
hud.setCrosshairColor(settings.get('crosshairColor'));

settings.onChange((key, value) => {
  if (key === 'graphics') { applyPixelRatio(); world.applyGraphics(); }
  if (key === 'renderScale') applyPixelRatio();
  if (key === 'crosshairColor') hud.setCrosshairColor(value);
  if (key === 'debugTracers' && !value) effects.clearDebugTracers();
  if (key === 'showHitbox') world.setColliderDebugVisible(value && G.isAdmin);
});

// =============================================================================
// Game state
// =============================================================================
const G = {
  screen: 'loading',      // 'loading' | 'menu' | 'game'
  online: false,
  account: null,           // { uid, email, isAdmin } when logged in
  uid: null,               // account uid online, 'local' in solo
  isAdmin: false,
  name: 'Player',
  room: null,
  session: null,
  match: null,
  matchState: null,
  roundStartedAt: null,
  players: {},
  mapId: DEFAULT_MAP_ID,
  mapLoading: null,

  alive: false,
  awaitingLoadout: false,
  respawnAt: 0,
  hp: 150,
  maxHp: 150,
  armor: 0,
  special: null,
  usedLucky: false,
  lastDamageAt: -Infinity,
  spawnProtectUntil: 0,
  lastAttacker: null,
  team: null,
  tp: 0,
  stats: { kills: 0, deaths: 0, score: 0 },
  hillAccum: 0,

  yaw: 0,
  pitch: 0,
  lean: 0,
  noclip: false,
  freecam: false,
  freecamPos: new THREE.Vector3(),
  dummies: [],
};

const look = { swayX: 0, swayY: 0, targetSwayX: 0, targetSwayY: 0, recoilX: 0, recoilY: 0, targetRecoilX: 0, targetRecoilY: 0 };
const bob = { timer: 0, vert: 0, horiz: 0, lastStepSign: 0 };
let currentFov = settings.get('fov');
let currentVmFov = VIEWMODEL_FOV;

const modeId = () => (G.online ? (G.matchState ? G.matchState.currentMode : 'ffa') : 'practice');
// No match state (e.g. database rules not deployed) = plain endless free-for-all.
const roundActive = () => !G.online || !G.matchState || G.matchState.phase === 'playing';
const nowSec = () => performance.now() / 1000;

// =============================================================================
// Map handling
// =============================================================================
const hillVisual = new THREE.Group();
{
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1, 64).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffb52e, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.position.y = 0.05;
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 6, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffb52e, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
  );
  column.position.y = 3;
  hillVisual.add(ring, column);
  hillVisual.visible = false;
  world.scene.add(hillVisual);
}

async function loadMapById(id) {
  const def = MAP_BY_ID[id] || MAP_BY_ID[DEFAULT_MAP_ID];
  if (G.mapId === def.id && world.state.mapDef === def && !G.mapLoading) return;
  if (G.mapLoading && G.mapId === def.id) { await G.mapLoading; return; }
  G.mapId = def.id;
  hud.center(`Loading ${def.name}...`, 60000);
  G.mapLoading = world.loadMap(def).finally(() => { G.mapLoading = null; });
  await G.mapLoading;
  hud.center('', 1);
  effects.clearHoles();
  if (!G.online) placeDummies();
  updateHillVisual();
}

function updateHillVisual() {
  const mode = getMode(modeId());
  const on = G.online && mode.id === 'koth' && world.state.hill;
  hillVisual.visible = !!on;
  if (on) {
    hillVisual.position.copy(world.state.hill);
    hillVisual.scale.set(mode.hillRadius, 1, mode.hillRadius);
  }
}

function placeDummies() {
  G.dummies.forEach((d) => d.destroy());
  G.dummies = [];
  world.extraColliders.length = 0;
  const def = world.state.mapDef;
  if (!def) return;
  const spots = world.state.dummySpots.map((p) => p.clone());
  if (spots.length === 0 && world.state.spawnPoints.length) {
    // No (valid) configured spots: line a few up in front of a spawn point.
    const base = world.state.spawnPoints[0];
    for (let i = -1; i <= 1; i++) {
      const x = base.x + i * 3;
      const z = base.z - 9 - Math.abs(i) * 2;
      const g = world.groundBelow(x, base.y + 3, z, 8);
      if (g !== null) spots.push(new THREE.Vector3(x, g, z));
    }
  }
  spots.forEach((p) => {
    const d = new TargetDummy(world.scene, p);
    G.dummies.push(d);
    world.extraColliders.push(...d.hitMeshes);
  });
}

function clearDummies() {
  G.dummies.forEach((d) => d.destroy());
  G.dummies = [];
  world.extraColliders.length = 0;
}

// =============================================================================
// Spawning / loadout / death
// =============================================================================
function pickSpawn() {
  const points = world.state.spawnPoints;
  if (!points.length) return new THREE.Vector3(0, 5, 0);
  const enemies = [];
  avatars.all().forEach((av, uid) => {
    const p = G.players[uid];
    if (av.root.visible && p && isEnemy(modeId(), G.team, p.team)) enemies.push(av.renderPos);
  });
  if (!enemies.length) return points[Math.floor(Math.random() * points.length)].clone();
  const scored = points.map((p) => ({ p, d: Math.min(...enemies.map((e) => e.distanceTo(p))) }))
    .sort((a, b) => b.d - a.d);
  const top = scored.slice(0, Math.min(3, scored.length));
  return top[Math.floor(Math.random() * top.length)].p.clone();
}

function currentForcedLoadout() {
  if (!G.online) return null;
  return forcedLoadout({ modeId: modeId(), team: G.team, score: G.stats.score });
}

function openLoadoutScreen() {
  G.awaitingLoadout = true;
  screens.hideDeath();
  input.exitLock();
  screens.openLoadout({
    forced: currentForcedLoadout(),
    onDeploy: (choice) => {
      G.awaitingLoadout = false;
      spawn(choice);
    },
  });
}

function spawn({ special, weapons: list, armor }) {
  if (G.online && !roundActive()) { G.awaitingLoadout = false; return; }
  if (G.online) G.team = resolveTeam({ modeId: modeId(), uid: G.uid, state: G.matchState, players: G.players, currentTeam: G.team });
  G.special = special;
  G.maxHp = maxHpFor(special);
  G.hp = G.maxHp;
  G.armor = armor ? HEAVY_ARMOR_HP : 0;
  G.usedLucky = false;
  G.lastAttacker = null;
  G.lastDamageAt = nowSec();
  G.spawnProtectUntil = nowSec() + SPAWN_PROTECTION;

  const forced = currentForcedLoadout();
  weapons.setSpecial(special);
  weapons.setLoadout(forced ? forced.weapons : list);

  const p = pickSpawn();
  controller.teleport(p);
  const c = new THREE.Vector3();
  world.state.bounds.getCenter(c);
  G.yaw = Math.atan2(-(c.x - p.x), -(c.z - p.z));
  G.pitch = 0;
  G.tp++;
  G.alive = true;
  G.freecam = false;
  screens.hideDeath();
  screens.hideAllScreens();
  hud.setVisible(true);
  hud.startLine(special.startLine);
  if (armor) hud.toast(`+${HEAVY_ARMOR_HP} armor instead of a second primary`);
  if (forced) hud.toast(forced.note);
  requestLockSoon();
}

function die({ killer = null, killerName = null, weaponId = null, headshot = false } = {}) {
  if (!G.alive) return;
  G.alive = false;
  G.hp = 0;
  G.respawnAt = nowSec() + RESPAWN_DELAY;
  G.stats.deaths++;
  weapons.setAds(false);
  input.mouse.left = false;

  // A fall right after being shot credits whoever shot you.
  if (!killer && G.lastAttacker && nowSec() - G.lastAttacker.at < 5) {
    ({ uid: killer, name: killerName, weaponId } = G.lastAttacker);
  }
  if (G.online) {
    const killerTeam = killer && G.players[killer] ? G.players[killer].team : null;
    G.team = teamAfterDeath({ modeId: modeId(), myTeam: G.team, killerTeam });
    G.session.setStats({ deaths: G.stats.deaths });
    G.session.sendDeath({ killer, killerName, weaponId, headshot });
  } else {
    hud.killFeed({ killer: killerName, victim: G.name, weapon: weaponId ? WEAPON_BY_ID[weaponId].name : null, headshot });
  }
  screens.showDeath({ killerName, weaponName: weaponId ? WEAPON_BY_ID[weaponId].name : null, headshot, self: !killer });
  audio.hurt(40);
}

function takeDamage({ damage, bodyEquivalent, isHeadshot, attacker = null }) {
  if (!G.alive || G.noclip || G.freecam) return;
  if (attacker && nowSec() < G.spawnProtectUntil) return;
  const r = applyIncomingDamage({
    hp: G.hp, armor: G.armor, special: G.special, damage, bodyEquivalent, isHeadshot, usedLuckySurvive: G.usedLucky,
  });
  G.hp = r.hp;
  G.armor = r.armor;
  G.usedLucky = r.usedLuckySurvive;
  G.lastDamageAt = nowSec();
  if (attacker) G.lastAttacker = { ...attacker, at: nowSec() };
  let angle = null;
  if (attacker && attacker.uid) {
    const pos = avatars.positionOf(attacker.uid);
    if (pos) {
      const dx = pos.x - controller.position.x;
      const dz = pos.z - controller.position.z;
      const fx = -Math.sin(G.yaw); const fz = -Math.cos(G.yaw);
      const rx = Math.cos(G.yaw); const rz = -Math.sin(G.yaw);
      angle = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    }
  }
  hud.damage(r.taken, angle);
  if (r.taken > 0) audio.hurt(r.taken);
  if (r.luckySaved) hud.toast('Lucky! Survived at 1 HP', 'kill');
  if (r.died) die(attacker ? { killer: attacker.uid, killerName: attacker.name, weaponId: attacker.weaponId, headshot: isHeadshot } : {});
}

// =============================================================================
// Shooting
// =============================================================================
const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _origin = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _right = new THREE.Vector3();

function fire(shot) {
  const cfg = shot.weapon;
  G.spawnProtectUntil = 0; // shooting ends spawn protection
  camera.updateMatrixWorld();
  camera.getWorldPosition(_origin);
  camera.getWorldDirection(_fwd);
  const mode = modeId();
  const rules = G.online ? combatRules({ modeId: mode, team: G.team, weaponId: cfg.id }) : null;
  const reach = shot.melee ? meleeReach(cfg) : 1000;
  const targets = avatars.hitTargets();
  const perTarget = new Map();
  let anyHit = null;

  // Tracer start: slightly below/right of the eye, roughly where the gun is.
  _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  const tracerStart = _origin.clone().addScaledVector(_fwd, 0.6).addScaledVector(_right, 0.12).add(_tmp.set(0, -0.12, 0));

  for (const pellet of shot.pellets) {
    _ndc.set(pellet.x, pellet.y);
    _ray.setFromCamera(_ndc, camera);
    _ray.far = reach;
    const dir = _ray.ray.direction.clone();
    const worldHit = world.raycast(_origin, dir, reach);
    _ray.firstHitOnly = false;
    const playerHit = targets.length ? _ray.intersectObjects(targets, false)[0] : null;

    let end;
    if (playerHit && (!worldHit || playerHit.distance < worldHit.distance)) {
      end = playerHit.point;
      const uid = playerHit.object.userData.remotePlayerId;
      const target = G.players[uid];
      if (G.online && target && isEnemy(mode, G.team, target.team)) {
        const isHead = !!playerHit.object.userData.isHeadshot;
        const dmg = computeOutgoingDamage({
          weapon: cfg, special: G.special, distance: playerHit.distance, isHeadshot: isHead, targetHp: target.hp ?? 150, modeRules: rules,
        });
        const agg = perTarget.get(uid) || { damage: 0, body: 0, head: false };
        agg.damage += dmg.damage; agg.body += dmg.bodyEquivalent; agg.head = agg.head || isHead;
        perTarget.set(uid, agg);
        if (dmg.damage > 0) anyHit = anyHit === 'head' ? 'head' : (isHead ? 'head' : 'body');
        effects.blood(playerHit.point, dir.clone().negate());
      }
    } else if (worldHit) {
      end = worldHit.point;
      const dummy = worldHit.object.userData && worldHit.object.userData.dummy;
      const normal = worldHit.face ? worldHit.face.normal.clone().transformDirection(worldHit.object.matrixWorld) : dir.clone().negate();
      if (dummy) {
        const isHead = !!worldHit.object.userData.isHeadshot;
        const dmg = computeOutgoingDamage({ weapon: cfg, special: G.special, distance: worldHit.distance, isHeadshot: isHead });
        dummy.takeDamage(dmg.damage);
        anyHit = isHead ? 'head' : (anyHit || 'body');
        effects.impact(worldHit.point, normal);
      } else if (!shot.melee) {
        effects.bulletHole(worldHit.point, normal);
        effects.impact(worldHit.point, normal);
      } else {
        effects.impact(worldHit.point, normal);
      }
    } else {
      end = _origin.clone().addScaledVector(dir, shot.melee ? reach : 250);
    }

    if (!shot.melee) {
      if (settings.get('debugTracers') && G.isAdmin) effects.tracer(_origin, end, 0xffea00, 0, true);
      else if (Math.random() < 0.5 || shot.pellets.length === 1) effects.tracer(tracerStart, end, 0xffe2a0, 0.05);
    }
  }

  perTarget.forEach((agg, uid) => {
    if (agg.damage > 0) G.session.sendHit(uid, agg.damage, agg.body, agg.head, cfg.id);
  });
  if (anyHit) { hud.hitmarker(anyHit); audio.hitmarker(anyHit === 'head'); }

  if (!shot.melee) {
    audio.gunshot(cfg);
    const mult = recoilMultiplier(G.special) * (weapons.isAds() ? 0.75 : 1);
    look.targetRecoilX += (cfg.recoilY ?? 0.02) * mult;
    look.targetRecoilY += (Math.random() - 0.5) * (cfg.recoilX ?? 0.01) * mult;
  } else {
    look.targetRecoilX += (cfg.recoilY ?? 0.02) * 0.5;
  }
  if (G.session) G.session.sendShot(_origin, _fwd, cfg.id);
}

function tryFireNow() {
  if (!G.alive || !input.isLocked() || !roundActive() || G.freecam) return false;
  const shot = weapons.tryFire(nowSec());
  if (shot) fire(shot);
  return !!shot;
}

// =============================================================================
// Network events
// =============================================================================
function lookFor(uid, data) {
  return lookForPlayer({ uid, data, myTeam: G.team, isTeamMode: !!getMode(modeId()).teams });
}

function playerName(uid) {
  if (uid === G.uid) return G.name;
  return String((G.players[uid] && G.players[uid].name) || 'Player').slice(0, 24);
}
function teamColor(uid) {
  const t = uid === G.uid ? G.team : G.players[uid] && G.players[uid].team;
  return t && TEAM_INFO[t] ? TEAM_INFO[t].css : '#fff';
}

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
function handleEvent(evt) {
  if (evt.type === 'shoot') {
    const weapon = WEAPON_BY_ID[evt.w];
    const av = avatars.get(evt.from);
    if (!weapon || !av || !Array.isArray(evt.o) || !Array.isArray(evt.d)) return;
    _o.fromArray(evt.o);
    _d.fromArray(evt.d).normalize();
    const muzzle = av.muzzleWorld(new THREE.Vector3());
    if (weapon.fireMode === 'melee') { audio.swing(muzzle); return; }
    const hit = world.raycast(_o, _d, 300);
    const end = hit ? hit.point : _o.clone().addScaledVector(_d, 250);
    effects.tracer(muzzle, end, 0xff9a5a, 0.07);
    effects.muzzleFlash(muzzle, 0.5);
    if (hit) effects.impact(hit.point, hit.face ? hit.face.normal : _d.clone().negate());
    audio.gunshot(weapon, muzzle, 0.9);
  } else if (evt.type === 'hit') {
    if (evt.target !== G.uid || !roundActive()) return;
    const attacker = G.players[evt.from];
    if (attacker && !isEnemy(modeId(), G.team, attacker.team)) return; // friendly fire is off
    takeDamage({
      damage: evt.damage, bodyEquivalent: evt.body, isHeadshot: !!evt.hs,
      attacker: { uid: evt.from, name: String(evt.fromName || playerName(evt.from)).slice(0, 24), weaponId: WEAPON_BY_ID[evt.w] ? evt.w : null },
    });
  } else if (evt.type === 'death') {
    const weapon = WEAPON_BY_ID[evt.w];
    const victimName = String(evt.victimName || playerName(evt.victim)).slice(0, 24);
    const killerName = evt.killer ? String(evt.killerName || playerName(evt.killer)).slice(0, 24) : null;
    hud.killFeed({
      killer: killerName, victim: victimName, weapon: weapon ? weapon.name : null, headshot: !!evt.hs,
      mine: evt.killer === G.uid || evt.victim === G.uid,
      killerColor: evt.killer ? teamColor(evt.killer) : null, victimColor: teamColor(evt.victim),
    });
    if (evt.killer === G.uid && evt.victim !== G.uid && evt.from === evt.victim) onKillConfirmed(victimName, !!evt.hs);
  }
}

function onKillConfirmed(victimName, headshot) {
  if (!roundActive()) return;
  G.stats.kills++;
  G.stats.score += scoreForKill(modeId());
  G.session.setStats({ kills: G.stats.kills, score: G.stats.score });
  hud.hitmarker('kill');
  audio.kill();
  hud.toast(`${headshot ? 'Headshot! ' : ''}Killed ${victimName}`, 'kill');

  if (modeId() === 'gungame' && G.alive) {
    const forced = currentForcedLoadout();
    if (forced) {
      weapons.setLoadout(forced.weapons, { refill: true, equip: forced.weapons[0] });
      if (G.stats.score < GUN_GAME_LADDER.length) hud.center(`${WEAPON_BY_ID[forced.weapons[0]].name}`, 1200, 'var(--accent)');
    }
  }
}

function onPlayers(players) {
  G.players = players;
  avatars.sync(players, G.uid, lookFor);
}

// =============================================================================
// Match state
// =============================================================================
let lastPhase = null;
let myVotes = { mode: null, map: null };

async function onMatchState(state) {
  G.matchState = state;
  if (!state) return;
  const newRound = state.roundStartedAt !== G.roundStartedAt;

  if (newRound) {
    const first = G.roundStartedAt === null;
    G.roundStartedAt = state.roundStartedAt;
    G.stats = { kills: 0, deaths: 0, score: 0 };
    if (G.session) G.session.setStats(G.stats);
    G.hillAccum = 0;
    G.team = resolveTeam({ modeId: state.currentMode, uid: G.uid, state, players: G.players, currentTeam: null });
    myVotes = { mode: null, map: null };
    hud.clearKillFeed();
    if (state.currentMap !== G.mapId || !world.state.mapDef) await loadMapById(state.currentMap);
    updateHillVisual();
    avatars.refreshLooks(lookFor);
    if (!first) {
      audio.roundStart();
      hud.center(MODES[state.currentMode] ? MODES[state.currentMode].name : 'New round', 2500, 'var(--accent)');
      if (G.alive || G.awaitingLoadout) {
        // New mode/map: everyone re-deploys (no death counted).
        G.alive = false;
        if (G.screen === 'game') openLoadoutScreen();
      }
    }
  } else if (state.currentMode === 'infection' && state.patientZero === G.uid && G.team !== 'infected' && state.phase === 'playing') {
    G.team = 'infected';
    hud.center('You are patient zero!', 3000, TEAM_INFO.infected.css);
    if (G.alive) { const f = currentForcedLoadout(); if (f) weapons.setLoadout(f.weapons); }
    avatars.refreshLooks(lookFor);
  } else if (getMode(state.currentMode).teams && state.teams && state.teams[G.uid] && state.teams[G.uid] !== G.team) {
    G.team = state.teams[G.uid];
  }

  if (G.screen !== 'game') return;

  if (state.phase !== lastPhase) {
    lastPhase = state.phase;
    if (state.phase === 'intermission') {
      input.exitLock();
      screens.hideDeath();
      screens.renderSummary(state, G.uid);
      screens.showScreen('summary-screen');
    } else if (state.phase === 'voting_mode' || state.phase === 'voting_map') {
      input.exitLock();
      screens.showScreen('vote-screen');
    } else if (state.phase === 'playing') {
      screens.setOpen('vote-screen', false);
      screens.setOpen('summary-screen', false);
      if (!G.alive && !G.awaitingLoadout) openLoadoutScreen();
    }
  }
  if (state.phase === 'voting_mode') {
    screens.renderVote({
      title: 'Vote: next mode',
      options: (state.modeVoteOptions || []).filter((id) => MODES[id]).map((id) => ({ id, name: MODES[id].name, description: MODES[id].description })),
      votes: state.modeVotes, myVote: myVotes.mode,
      onPick: (id) => { myVotes.mode = id; G.match.vote('mode', id); },
    });
  } else if (state.phase === 'voting_map') {
    screens.renderVote({
      title: `Vote: map for ${MODES[state.nextMode] ? MODES[state.nextMode].name : 'next round'}`,
      options: (state.mapVoteOptions || []).filter((id) => MAP_BY_ID[id]).map((id) => ({ id, name: MAP_BY_ID[id].name })),
      votes: state.mapVotes, myVote: myVotes.map,
      onPick: (id) => { myVotes.map = id; G.match.vote('map', id); },
    });
  }
}

// =============================================================================
// Session lifecycle
// =============================================================================
function enterGameCommon() {
  G.screen = 'game';
  G.stats = { kills: 0, deaths: 0, score: 0 };
  G.alive = false;
  G.team = null;
  lastPhase = null;
  screens.setAdminUI(G.isAdmin);
  hud.setVisible(true);
  hud.clearKillFeed();
}

async function startSolo() {
  G.online = false;
  G.isAdmin = true; // solo: debug tools are fine
  G.uid = 'local';
  G.team = null;
  G.name = screens.getDisplayName();
  enterGameCommon();
  await loadMapById(G.mapId || DEFAULT_MAP_ID);
  placeDummies();
  updateHillVisual();
  openLoadoutScreen();
}

async function joinOnline(room) {
  if (!G.account) return;
  G.uid = G.account.uid;
  G.isAdmin = G.account.isAdmin;
  G.online = true;
  G.room = room;
  G.name = screens.getDisplayName();
  screens.showScreen('loading-screen');
  screens.setLoading({ fraction: 0.3, label: `Joining ${room}...` });
  clearDummies();
  try {
    G.session = await joinRoom({
      uid: G.uid, name: G.name, room,
      getLocalState,
      onEvent: handleEvent,
      onPlayers,
      onConnection: (up, ever) => hud.banner(!up && ever ? 'Connection lost - reconnecting...' : null),
      onKicked: (reason) => {
        if (reason === 'banned') {
          hud.banner('You have been banned from this server.');
          leaveMatch().then(() => logOut().catch(() => {}));
        } else {
          hud.banner('Scheduled server reset - reconnecting in a few seconds...');
          setTimeout(() => location.reload(), 4000);
        }
      },
    });
  } catch (err) {
    console.error(err);
    screens.showScreen('menu-screen');
    screens.setOnlineStatus(`Could not join: ${err.message || err}`, true);
    G.online = false;
    return;
  }
  enterGameCommon();
  let resolveFirst;
  const firstState = new Promise((r) => { resolveFirst = r; });
  G.roundStartedAt = null;
  G.match = createMatchState({
    fb: G.session.db, room, uid: G.uid,
    getPlayers: () => G.players,
    onStateChange: async (state) => {
      await onMatchState(state);
      if (state) resolveFirst();
    },
  });
  screens.setLoading({ fraction: 0.6, label: 'Syncing match...' });
  await Promise.race([firstState, new Promise((r) => setTimeout(r, 8000))]);
  if (G.mapLoading) await G.mapLoading;
  if (!G.session) return; // left while loading
  if (!G.matchState) hud.toast('Match rotation unavailable - playing endless FFA');
  // The phase handler shows the summary / vote screen if we joined between rounds.
  if (roundActive() && !G.alive && !G.awaitingLoadout) openLoadoutScreen();
  else if (screens.isOpen('loading-screen')) screens.setOpen('loading-screen', false);
  $('pause-room').textContent = `${room}`;
}

function backToMenuState() {
  G.screen = 'menu';
  G.alive = false;
  G.awaitingLoadout = false;
  G.noclip = false;
  G.freecam = false;
  G.uid = G.account ? G.account.uid : null;
  G.isAdmin = G.account ? G.account.isAdmin : false;
  screens.setAdminUI(G.isAdmin);
  world.setColliderDebugVisible(false);
}

function leaveSolo() {
  backToMenuState();
  clearDummies();
  hud.setVisible(false);
  hud.matchBar(null);
  input.exitLock();
  screens.hideAllScreens();
  screens.showScreen('menu-screen');
}

async function leaveMatch() {
  if (G.session) await G.session.leave();
  if (G.match) G.match.destroy();
  G.session = null;
  G.match = null;
  G.matchState = null;
  G.players = {};
  G.alive = false;
  G.awaitingLoadout = false;
  G.online = false;
  backToMenuState();
  avatars.clear();
  hillVisual.visible = false;
  hud.setVisible(false);
  hud.matchBar(null);
  hud.koth(null);
  input.exitLock();
  screens.hideAllScreens();
  screens.showScreen('menu-screen');
  refreshServers();
}

function getLocalState() {
  const pos = controller.position;
  return {
    p: [pos.x, pos.y, pos.z],
    yaw: G.yaw,
    pitch: G.pitch,
    c: controller.crouching,
    l: G.lean,
    s: scaleMultiplier({ special: G.special, hp: G.hp }),
    w: weapons.currentId(),
    hp: G.alive ? G.hp : 0,
    tp: G.tp,
    alive: G.alive,
    team: G.team,
    spec: G.special ? G.special.id : null,
  };
}

// =============================================================================
// Pointer lock / pause / input bindings
// =============================================================================
function requestLockSoon() {
  input.requestLock();
  setTimeout(() => {
    if (G.screen === 'game' && G.alive && !input.isLocked() && !screens.anyScreenOpen()) show('click-to-play', true);
  }, 400);
}
$('click-to-play').addEventListener('click', () => { show('click-to-play', false); input.requestLock(); });
renderer.domElement.addEventListener('click', () => {
  if (G.screen === 'game' && G.alive && !screens.anyScreenOpen()) input.requestLock();
});

input.on('lockchange', (locked) => {
  if (locked) {
    show('click-to-play', false);
    screens.setOpen('pause-screen', false);
    return;
  }
  weapons.setAds(false);
  if (G.screen === 'game' && G.alive && !screens.anyScreenOpen() && roundActive()) {
    screens.showScreen('pause-screen');
  }
});

$('resume-btn').addEventListener('click', () => { screens.setOpen('pause-screen', false); input.requestLock(); });
$('leave-btn').addEventListener('click', () => {
  show('scoreboard', false);
  if (G.online) leaveMatch(); else leaveSolo();
});
$('redeploy-btn').addEventListener('click', () => {
  // Pick a new Special / loadout now. Counts as a death online so it can't be
  // used to dodge a fight.
  screens.setOpen('pause-screen', false);
  if (G.alive && G.online) die({});
  else { G.alive = false; openLoadoutScreen(); }
});
const pauseScoreboardBtn = $('pause-scoreboard-btn');
pauseScoreboardBtn.addEventListener('click', () => {
  const on = !screens.isOpen('scoreboard');
  show('scoreboard', on);
  if (on) renderScoreboardNow();
});

function renderScoreboardNow() {
  const players = G.online ? { ...G.players } : {};
  players[G.uid] = { ...(players[G.uid] || {}), name: G.name, ...G.stats, team: G.team, alive: G.alive };
  const mode = getMode(modeId());
  $('sb-title').textContent = G.online ? mode.name : 'Practice';
  $('sb-sub').textContent = G.online ? `${G.room} · ${(MAP_BY_ID[G.mapId] || {}).name || ''}` : '';
  screens.renderScoreboard($('sb-body'), {
    players, myUid: G.uid, modeId: modeId(), isAdmin: G.isAdmin && G.online,
    onBan: (uid, name) => {
      // eslint-disable-next-line no-alert
      if (window.confirm(`Ban ${name}? They will be kicked and blocked from logging in.`)) {
        banPlayer(uid).then(() => hud.toast(`${name} banned`)).catch((err) => hud.toast(`Ban failed: ${err.message}`));
      }
    },
  });
}

input.on('keydown', (code, { repeat }) => {
  if (code === 'Equal') { hud.toggleConsole(); return; }
  if (code === 'Tab' && G.screen === 'game') {
    if (!repeat) { show('scoreboard', true); renderScoreboardNow(); }
    return;
  }
  if (code === 'Escape' && screens.modalOpen()) { screens.closeModal(); return; }
  if (!input.isLocked() || !G.alive) return;
  switch (code) {
    case 'KeyR': weapons.reload(); break;
    case 'KeyT': weapons.bolt(); break;
    case 'KeyH': weapons.inspect(); break;
    case 'KeyV': weapons.equipMelee(); break;
    case 'Space': if (!G.noclip && controller.jump()) audio.footstep(null, 0.15); break;
    case 'BracketLeft':
      if (G.isAdmin) { G.noclip = !G.noclip; G.freecam = false; hud.toast(`Noclip ${G.noclip ? 'on' : 'off'}`); }
      break;
    case 'BracketRight':
      if (G.isAdmin) {
        G.freecam = !G.freecam; G.noclip = false;
        if (G.freecam) camera.getWorldPosition(G.freecamPos);
        hud.toast(`Freecam ${G.freecam ? 'on' : 'off'}`);
      }
      break;
    default: {
      const m = /^Digit([1-9])$/.exec(code);
      if (m) weapons.selectSlot(parseInt(m[1], 10) - 1);
    }
  }
});
input.on('keyup', (code) => {
  if (code === 'Tab' && !screens.isOpen('pause-screen')) show('scoreboard', false);
});
input.on('mousedown', (button) => {
  if (!G.alive || G.screen !== 'game') return;
  if (button === 0) tryFireNow();
  if (button === 2 && !G.freecam) weapons.setAds(true);
});
input.on('mouseup', (button) => { if (button === 2) weapons.setAds(false); });
input.on('wheel', (dir) => { if (G.alive) weapons.cycle(dir); });

// =============================================================================
// Main loop
// =============================================================================
const _wish = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
let fpsFrames = 0;
let fpsTime = 0;
let fps = 0;
let scoreboardTimer = 0;

function updateLook(delta) {
  const { dx, dy } = input.consumeLook();
  const w = weapons.current();
  let sens = BASE_MOUSE_SENSITIVITY * settings.get('sensitivity');
  if (weapons.isAds()) sens *= (w.cfg.scopedSensitivity ?? 1) * settings.get('adsSensitivity');
  const inv = settings.get('invertY') ? -1 : 1;
  G.yaw -= dx * sens;
  G.pitch -= dy * sens * inv;
  G.pitch = Math.max(-1.55, Math.min(1.55, G.pitch));
  const swayMult = weapons.isAds() ? (w.cfg.scopedSensitivity ?? 1) : 1;
  look.targetSwayX += dx * 0.0004 * swayMult;
  look.targetSwayY += dy * 0.0004 * swayMult;
  look.targetSwayX = THREE.MathUtils.damp(look.targetSwayX, 0, 10, delta);
  look.targetSwayY = THREE.MathUtils.damp(look.targetSwayY, 0, 10, delta);
  look.swayX = THREE.MathUtils.damp(look.swayX, look.targetSwayX, 15, delta);
  look.swayY = THREE.MathUtils.damp(look.swayY, look.targetSwayY, 15, delta);
  look.targetRecoilX = THREE.MathUtils.damp(look.targetRecoilX, 0, 6, delta);
  look.targetRecoilY = THREE.MathUtils.damp(look.targetRecoilY, 0, 6, delta);
  look.recoilX = THREE.MathUtils.damp(look.recoilX, look.targetRecoilX, 20, delta);
  look.recoilY = THREE.MathUtils.damp(look.recoilY, look.targetRecoilY, 20, delta);
}

function updateMovement(delta) {
  const canMove = G.alive && input.isLocked() && roundActive();
  const f = canMove ? (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0) : 0;
  const r = canMove ? (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0) : 0;
  const sprintKey = input.anyDown('ShiftLeft', 'ShiftRight');
  const crouchKey = input.anyDown('KeyC', 'ControlLeft', 'ControlRight');

  const sinY = Math.sin(G.yaw);
  const cosY = Math.cos(G.yaw);
  _wish.set(-sinY * f + cosY * r, 0, -cosY * f - sinY * r);
  if (_wish.lengthSq() > 1) _wish.normalize();

  let speed = MOVE_SPEED * speedMultiplier({ special: G.special, hp: G.hp, weapon: weapons.current().cfg })
    * (G.online ? modeSpeedMultiplier({ modeId: modeId(), team: G.team }) : 1);
  const sprinting = sprintKey && !controller.crouching && !weapons.isAds() && f > 0;
  if (sprinting) speed *= SPRINT_MULTIPLIER;
  if (controller.crouching) speed *= CROUCH_SPEED_MULTIPLIER;
  else if (weapons.isAds()) speed *= ADS_SPEED_MULTIPLIER;

  if (G.freecam || G.noclip) {
    const fly = new THREE.Vector3();
    camera.getWorldDirection(fly);
    const flyRight = new THREE.Vector3().crossVectors(fly, _up).normalize();
    const v = fly.multiplyScalar(f).addScaledVector(flyRight, r);
    if (input.isDown('Space')) v.y += 1;
    if (crouchKey) v.y -= 1;
    if (v.lengthSq() > 0) v.normalize().multiplyScalar(speed * (sprintKey ? 2.5 : 1.2) * delta);
    if (G.freecam) G.freecamPos.add(v);
    else { controller.position.add(v); controller.velocity.set(0, 0, 0); }
    return { moving: false, sprinting: false };
  }

  if (!G.alive) return { moving: false, sprinting: false };
  _wish.multiplyScalar(speed);
  const result = controller.update(delta, _wish, { collider: world.collider, wantCrouch: canMove && crouchKey });
  if (world.clampToPlayArea(controller.position, PLAYER_RADIUS + 0.1)) {
    // Invisible map boundary: kill the velocity pushing us outward.
    const b = world.state.bounds;
    const p = controller.position;
    if ((p.x <= b.min.x + PLAYER_RADIUS + 0.11 && controller.velocity.x < 0) || (p.x >= b.max.x - PLAYER_RADIUS - 0.11 && controller.velocity.x > 0)) controller.velocity.x = 0;
    if ((p.z <= b.min.z + PLAYER_RADIUS + 0.11 && controller.velocity.z < 0) || (p.z >= b.max.z - PLAYER_RADIUS - 0.11 && controller.velocity.z > 0)) controller.velocity.z = 0;
  }
  if (result.landed) {
    const dmg = fallDamage(result.fallDistance, G.special, G.armor > 0);
    if (result.fallDistance > 1.2) audio.land(result.fallDistance / 2);
    if (dmg > 0 && roundActive()) {
      hud.log(`fall ${result.fallDistance.toFixed(2)}u -> ${dmg.toFixed(1)} dmg`);
      takeDamage({ damage: dmg, bodyEquivalent: dmg, isHeadshot: false, attacker: null });
    }
  }
  if (G.alive && controller.position.y < DEATH_BOUNDARY_Y) die();
  const hSpeed = Math.hypot(controller.velocity.x, controller.velocity.z);
  return { moving: hSpeed > 0.5 && controller.grounded, sprinting };
}

function updateCamera(delta, motion) {
  // Head bob
  const profile = !controller.grounded || !G.alive ? null
    : controller.crouching ? BOB_PROFILES.crouch
      : !motion.moving ? BOB_PROFILES.idle
        : motion.sprinting ? BOB_PROFILES.sprint : BOB_PROFILES.walk;
  const intensity = settings.get('bobIntensity') * (weapons.isAds() ? 0.25 : 1);
  bob.vert = THREE.MathUtils.lerp(bob.vert, profile ? profile.vertAmp * intensity : 0, Math.min(1, delta * BOB_SMOOTHING));
  bob.horiz = THREE.MathUtils.lerp(bob.horiz, profile ? profile.horizAmp * intensity : 0, Math.min(1, delta * BOB_SMOOTHING));
  bob.timer += delta * (profile ? profile.freq : 1);
  const bobV = Math.sin(bob.timer * 2) * bob.vert;
  const bobH = Math.cos(bob.timer) * bob.horiz;
  const stepSign = Math.sign(Math.sin(bob.timer * 2));
  if (motion.moving && stepSign < 0 && bob.lastStepSign > 0) audio.footstep(null, motion.sprinting ? 0.16 : 0.1);
  bob.lastStepSign = stepSign;

  // Lean
  const leanTarget = G.alive && input.isLocked() ? (input.isDown('KeyQ') ? LEAN_ANGLE : input.isDown('KeyE') ? -LEAN_ANGLE : 0) : 0;
  G.lean = THREE.MathUtils.damp(G.lean, leanTarget, 8, delta);
  const leanOffset = (G.lean / LEAN_ANGLE) * -LEAN_OFFSET;

  if (G.freecam) {
    camera.position.copy(G.freecamPos);
  } else {
    const p = controller.position;
    const cosY = Math.cos(G.yaw);
    const sinY = Math.sin(G.yaw);
    const side = leanOffset + bobH;
    camera.position.set(p.x + cosY * side, p.y + controller.eyeHeight + bobV - Math.abs(G.lean) * 0.25, p.z - sinY * side);
  }
  camera.rotation.set(G.pitch + look.recoilX, G.yaw + look.recoilY, G.lean);

  // FOV: world zooms proportionally to the player's FOV setting; the viewmodel
  // keeps the FOVs its offsets were tuned for.
  const w = weapons.current();
  const hipFov = settings.get('fov');
  const ads = weapons.isAds();
  const adsFov = w.loaded && w.cfg.scopedFov ? w.cfg.scopedFov : FAKE_SCOPE_FOV;
  const targetFov = ads ? adsFov * (hipFov / VIEWMODEL_FOV) : hipFov;
  currentFov = THREE.MathUtils.damp(currentFov, targetFov, 15, delta);
  if (Math.abs(camera.fov - currentFov) > 0.01) { camera.fov = currentFov; camera.updateProjectionMatrix(); }
  currentVmFov = THREE.MathUtils.damp(currentVmFov, ads ? adsFov : VIEWMODEL_FOV, 15, delta);
  weapons.setFov(currentVmFov);

  return { bobV, bobH, leanOffset };
}

function updateHud(delta, motion) {
  const w = weapons.current();
  const cfg = w.cfg;
  hud.setVitals({ hp: G.hp, maxHp: G.maxHp, armor: G.armor, maxArmor: HEAVY_ARMOR_HP, special: G.special ? G.special.name : '' });
  let status = '';
  if (!w.loaded) status = w.failed ? 'Failed to load model' : 'Loading...';
  else if (w.reloading) status = 'Reloading...';
  else if (w.waitingForBolt) status = cfg.pumpAction ? 'Pump (LMB / T)' : 'Work the bolt (LMB / T)';
  else if (cfg.fireMode !== 'melee' && w.ammo === 0) status = 'Reload (R)';
  else if (cfg.fireMode === 'melee' && w.nextFireAt > nowSec()) status = 'Recovering...';
  if (G.noclip) status = 'NOCLIP';
  if (G.freecam) status = 'FREECAM';
  hud.setWeapon({
    name: cfg.name, ammo: w.ammo, mag: cfg.magSize || 0, status, melee: cfg.fireMode === 'melee',
    slots: weapons.loadout().map((id, i) => ({ key: id === 'baton' ? 'V' : String(i + 1), name: WEAPON_BY_ID[id].name, active: id === weapons.currentId() })),
  });

  const speed = Math.hypot(controller.velocity.x, controller.velocity.z);
  const gap = 5 + Math.min(14, speed * 1.2) + (controller.grounded ? 0 : 8) + look.targetRecoilX * 90 + (cfg.pellets ? cfg.spreadAngle * 160 : 0);
  const ads = weapons.isAds();
  hud.setCrosshair({ gap, hidden: ads || !G.alive, scopeOverlay: ads && w.loaded && !w.scopedPos });
  hud.update(delta);
  if (G.alive && G.hp < G.maxHp * 0.3) hud.setLowHealth(0.35 * (1 - G.hp / (G.maxHp * 0.3)));
  void motion;

  // Match bar
  if (G.online && G.matchState) {
    const st = G.matchState;
    const mode = getMode(st.currentMode);
    const map = MAP_BY_ID[st.currentMap];
    const remaining = G.match ? G.match.timeRemainingMs() : null;
    let left = null;
    let right = null;
    let sub = '';
    if (mode.teams) {
      const totals = teamScores({ ...G.players, [G.uid]: { ...(G.players[G.uid] || {}), score: G.stats.score, team: G.team } });
      left = { text: String(totals.red || 0), color: TEAM_INFO.red.css };
      right = { text: String(totals.blue || 0), color: TEAM_INFO.blue.css };
      sub = G.team ? `You are ${TEAM_INFO[G.team].name} · first to ${mode.scoreCap}` : '';
    } else if (mode.id === 'infection') {
      const all = Object.values(G.players);
      const inf = all.filter((p) => p.team === 'infected').length;
      left = { text: String(all.length - inf), color: TEAM_INFO.survivor.css };
      right = { text: String(inf), color: TEAM_INFO.infected.css };
      sub = G.team === 'infected' ? 'You are INFECTED - spread it' : 'Survive!';
    } else if (mode.id === 'gungame') {
      const tier = Math.min(G.stats.score, GUN_GAME_LADDER.length - 1);
      left = { text: `${Math.min(G.stats.score + 1, GUN_GAME_LADDER.length)}/${GUN_GAME_LADDER.length}`, color: 'var(--accent)' };
      sub = `Current: ${WEAPON_BY_ID[GUN_GAME_LADDER[tier]].name}`;
    } else {
      const best = Math.max(0, ...Object.entries(G.players).map(([id, p]) => (id === G.uid ? G.stats.score : p.score || 0)));
      left = { text: String(G.stats.score), color: 'var(--accent)' };
      right = { text: String(best), color: '#fff' };
      sub = `You / leader · first to ${mode.scoreCap}`;
    }
    const phaseLabel = st.phase === 'playing' ? '' : st.phase === 'intermission' ? ' · round over' : ' · voting';
    hud.matchBar({ mode: `${mode.name} · ${map ? map.name : ''}${phaseLabel}`, timer: formatTime(remaining), left, right, sub });
    if (st.phase === 'intermission') screens.setSummaryNext(remaining);
    if (st.phase === 'voting_mode' || st.phase === 'voting_map') screens.setVoteTimer(remaining);
  } else if (G.screen === 'game') {
    hud.matchBar({ mode: `Practice · ${(MAP_BY_ID[G.mapId] || {}).name || ''}`, timer: '∞', sub: 'Shoot the dummies. Esc for menu.' });
  }

  // Death countdown
  if (!G.alive && G.screen === 'game' && !G.awaitingLoadout) screens.setDeathTimer(G.respawnAt - nowSec());

  // Debug readouts
  const lines = [];
  if (settings.get('showFps')) lines.push(`${fps} fps`);
  if (settings.get('showCoords')) {
    const p = G.freecam ? G.freecamPos : controller.position;
    lines.push(`x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  z ${p.z.toFixed(2)}`);
  }
  hud.stats(lines.join('\n'));

  if (screens.isOpen('scoreboard')) {
    scoreboardTimer += delta;
    if (scoreboardTimer > 0.5) { scoreboardTimer = 0; renderScoreboardNow(); }
  }
}

function updateKoth(delta) {
  if (!G.online || modeId() !== 'koth' || !G.alive || !roundActive() || !world.state.hill) { hud.koth(null); return; }
  const mode = getMode('koth');
  const hill = world.state.hill;
  const inZone = (p) => Math.hypot(p.x - hill.x, p.z - hill.z) <= mode.hillRadius && Math.abs(p.y - hill.y) < 3;
  if (!inZone(controller.position)) { G.hillAccum = 0; hud.koth({ text: 'Get to the hill!', cls: '' }); return; }
  let contested = false;
  avatars.all().forEach((av) => { if (av.root.visible && inZone(av.renderPos)) contested = true; });
  if (contested) { hud.koth({ text: 'CONTESTED', cls: 'contested' }); return; }
  hud.koth({ text: 'CAPTURING', cls: 'capturing' });
  G.hillAccum += delta;
  if (G.hillAccum >= 1) {
    G.hillAccum -= 1;
    G.stats.score += 1;
    G.session.setStats({ score: G.stats.score });
  }
}

function frame() {
  requestAnimationFrame(frame);
  const delta = Math.min(clock.getDelta(), 0.1);
  fpsFrames++; fpsTime += delta;
  if (fpsTime >= 0.5) { fps = Math.round(fpsFrames / fpsTime); fpsFrames = 0; fpsTime = 0; }

  if (G.screen === 'game') {
    updateLook(delta);

    // Respawn / regen
    if (!G.alive && !G.awaitingLoadout && nowSec() >= G.respawnAt && roundActive() && G.tp > 0) openLoadoutScreen();
    if (G.alive && G.hp < G.maxHp && nowSec() - G.lastDamageAt >= HP_REGEN_DELAY) {
      G.hp = Math.min(G.maxHp, G.hp + HP_REGEN_RATE * regenMultiplier(G.special) * delta);
    }

    const motion = updateMovement(delta);

    // Automatic weapons
    const w = weapons.current();
    if (input.mouse.left && w.loaded && w.cfg.fireMode === 'auto') {
      for (let i = 0; i < 4 && tryFireNow(); i++) { /* catch up at low frame rates */ }
    }

    const cam = updateCamera(delta, motion);
    weapons.update(delta, {
      sway: { x: look.swayX, y: look.swayY }, bob: { vert: cam.bobV, horiz: cam.bobH },
      lean: G.lean, leanOffset: cam.leanOffset, recoil: { x: look.recoilX, y: look.recoilY },
      sprinting: motion.sprinting,
    });
    updateKoth(delta);
    updateHud(delta, motion);
  } else {
    // Menu: slow orbit over the map as a backdrop.
    const t = performance.now() / 1000;
    const b = world.state.bounds;
    const c = new THREE.Vector3(); b.getCenter(c);
    const size = b.getSize(new THREE.Vector3());
    const r = Math.max(20, Math.min(90, Math.max(size.x, size.z) * 0.45));
    camera.position.set(c.x + Math.cos(t * 0.05) * r, Math.max(b.min.y + 25, c.y + 18), c.z + Math.sin(t * 0.05) * r);
    camera.lookAt(c.x, b.min.y + 4, c.z);
  }

  avatars.update(delta, settings.get('showHitbox') && G.isAdmin);
  effects.update(delta);
  G.dummies.forEach((d) => d.update(delta));
  camera.getWorldPosition(_camPos);
  world.update(delta, _camPos);
  camera.getWorldDirection(_fwd);
  audio.setListener(_camPos, _fwd, _up);

  renderer.setRenderTarget(null);
  renderer.clear(true, true, true);
  renderer.render(world.scene, camera);
  if (G.screen === 'game' && G.alive && !G.freecam) {
    renderer.clearDepth();
    renderer.render(weapons.scene, weapons.camera);
  }
}

// =============================================================================
// Menu / boot
// =============================================================================
async function refreshServers() {
  if (!G.account) return;
  screens.renderServers(ROOMS, null, joinOnline);
  try {
    const info = await fetchRoomInfo(ROOMS);
    screens.renderServers(ROOMS, info, joinOnline);
  } catch (err) {
    screens.setOnlineStatus(`Could not load servers: ${err.message || err}`, true);
  }
}

function setAccount(account) {
  G.account = account;
  if (account) {
    G.uid = account.uid;
    G.isAdmin = account.isAdmin;
    screens.setAdminUI(account.isAdmin);
    screens.setSignedIn(account);
    refreshServers();
  } else {
    G.uid = null;
    G.isAdmin = false;
    screens.setAdminUI(false);
    screens.setSignedIn(null);
  }
}

screens.bindAuth({
  onSubmit: async (email, password, mode) => {
    const account = await loginOrSignUp(email, password, mode);
    setAccount(account);
  },
  onSolo: () => startSolo(),
  onLogout: async () => { await logOut().catch(() => {}); setAccount(null); },
  onRefresh: () => refreshServers(),
  onNameChange: (name) => { G.name = name || 'Player'; },
});

window.addEventListener('error', (e) => hud.log(`${e.message}`, 'err'));
window.addEventListener('unhandledrejection', (e) => hud.log(`${e.reason && e.reason.message ? e.reason.message : e.reason}`, 'warn'));

async function boot() {
  document.getElementById('build-tag').textContent = `v${BUILD}`;
  frame();
  const tracker = createProgressTracker(screens.setLoading);
  const mapDef = MAP_BY_ID[DEFAULT_MAP_ID];
  G.mapId = mapDef.id;
  await Promise.all([
    weapons.loadAll(tracker),
    tracker.track(`map: ${mapDef.name}`, (prog) => world.loadMap(mapDef, prog)),
  ]);
  updateHillVisual();
  G.screen = 'menu';
  screens.showScreen('menu-screen');

  screens.setOnlineStatus('Connecting to online services...');
  loadFirebase().then(() => {
    screens.setOnlineStatus('');
    watchAuthState((account) => { if (G.screen === 'menu' && !G.account) setAccount(account); });
  }).catch((err) => {
    console.warn('[boot] Firebase unavailable', err);
    screens.setOnlineStatus('Online play is unavailable right now (could not reach Firebase). Practice solo still works.', true);
    $('auth-submit').disabled = true;
  });

  // Preload the other maps in the background so round changes are quick.
  MAPS.filter((m) => m.id !== mapDef.id).forEach((m) => import('./core/assets.js').then(({ loadGLTF }) => loadGLTF(m.file).catch(() => {})));
}

boot();

if (DEBUG) {
  window.potato = { G, world, controller, input, weapons, avatars, settings, camera, renderer, startSolo, joinOnline, loadMapById, die, takeDamage, effects, hud };
}
