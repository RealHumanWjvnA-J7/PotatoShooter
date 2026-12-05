// -----------------------------------------------------------------------------
// GAME MODE RULES - pure functions, no three.js / DOM / Firebase.
// -----------------------------------------------------------------------------
// `players` everywhere below is the room's player map as stored in the
// database: { [uid]: { name, score, kills, deaths, team, hp, ... } }.
// -----------------------------------------------------------------------------
import { MODES, MODE_LIST, GUN_GAME_LADDER } from '../config/modes.js';

export const TEAM_INFO = {
  red: { id: 'red', name: 'Red', color: 0xe8483b, css: '#ff5a4d' },
  blue: { id: 'blue', name: 'Blue', color: 0x3b7be8, css: '#5a9bff' },
  infected: { id: 'infected', name: 'Infected', color: 0x5fd34a, css: '#7dff6a' },
  survivor: { id: 'survivor', name: 'Survivors', color: 0xd9c25a, css: '#ffe27a' },
};

export function getMode(modeId) {
  return MODES[modeId] || MODES.ffa;
}

/** Deterministic, well-mixed 32-bit hash of a string. */
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}

/** Pick a stable FFA colour for a player who isn't on a team. */
export function ffaColorFor(uid) {
  const hue = (hashString(uid || 'x') % 360) / 360;
  return hue;
}

/**
 * Builds the per-round setup written into matchState when a round starts:
 * team assignments for TDM, patient zero for Infection.
 */
export function buildRoundSetup(modeId, playerUids, rng = Math.random) {
  const mode = getMode(modeId);
  const setup = { teams: null, patientZero: null };
  if (mode.teams) {
    const shuffled = [...playerUids].sort(() => rng() - 0.5);
    setup.teams = {};
    shuffled.forEach((uid, i) => { setup.teams[uid] = i % 2 === 0 ? 'red' : 'blue'; });
  }
  if (mode.id === 'infection' && playerUids.length > 0) {
    setup.patientZero = playerUids[Math.floor(rng() * playerUids.length)];
  }
  return setup;
}

/**
 * Which team should this player be on right now?
 * Used on spawn and whenever matchState changes.
 */
export function resolveTeam({ modeId, uid, state, players, currentTeam = null }) {
  const mode = getMode(modeId);
  if (mode.teams) {
    const assigned = state && state.teams && state.teams[uid];
    if (assigned) return assigned;
    if (currentTeam === 'red' || currentTeam === 'blue') return currentTeam;
    // Late joiner: smaller team, ties broken by uid hash so it's stable.
    let red = 0; let blue = 0;
    Object.entries(players || {}).forEach(([id, p]) => {
      if (id === uid) return;
      if (p.team === 'red') red++;
      else if (p.team === 'blue') blue++;
    });
    if (red !== blue) return red < blue ? 'red' : 'blue';
    return hashString(uid) % 2 === 0 ? 'red' : 'blue';
  }
  if (mode.id === 'infection') {
    if (currentTeam === 'infected') return 'infected';
    if (state && state.patientZero === uid) return 'infected';
    return 'survivor';
  }
  return null;
}

export function isEnemy(modeId, myTeam, theirTeam) {
  const mode = getMode(modeId);
  if (mode.teams || mode.id === 'infection') {
    if (!myTeam || !theirTeam) return true;
    return myTeam !== theirTeam;
  }
  return true;
}

/**
 * Forced loadout for this mode, or null if the player picks freely.
 * @returns {null | { weapons: string[], note: string }}
 */
export function forcedLoadout({ modeId, team, score = 0 }) {
  const mode = getMode(modeId);
  if (mode.id === 'gungame') {
    const tier = Math.min(Math.max(0, score), GUN_GAME_LADDER.length - 1);
    const weapon = GUN_GAME_LADDER[tier];
    const weapons = weapon === 'baton' ? ['baton'] : [weapon, 'baton'];
    return { weapons, note: `Gun Game tier ${tier + 1}/${GUN_GAME_LADDER.length}` };
  }
  if (mode.id === 'oneshot') {
    return { weapons: ['sniper', 'baton'], note: 'One-Shot Sniper: snipers only' };
  }
  if (mode.id === 'infection' && team === 'infected') {
    return { weapons: ['pistol', 'baton'], note: 'Infected: pistol + baton' };
  }
  return null;
}

/** Shooter-side combat modifiers for the current mode. */
export function combatRules({ modeId, team, weaponId }) {
  const mode = getMode(modeId);
  const rules = { oneShotKill: false, maxEffectiveRange: null };
  if (mode.id === 'oneshot') rules.oneShotKill = true;
  if (mode.id === 'infection' && team === 'infected' && weaponId === 'pistol') {
    rules.maxEffectiveRange = mode.infectedPistolRange;
  }
  return rules;
}

export function modeSpeedMultiplier({ modeId, team }) {
  const mode = getMode(modeId);
  if (mode.id === 'infection' && team === 'infected') return mode.infectedSpeedMult || 1;
  return 1;
}

/** Score the killer gets for a kill. KOTH scores from hill time instead. */
export function scoreForKill(modeId) {
  return getMode(modeId).id === 'koth' ? 0 : 1;
}

/** Team the victim should be on after dying (Infection converts victims). */
export function teamAfterDeath({ modeId, myTeam, killerTeam }) {
  if (getMode(modeId).id === 'infection' && killerTeam === 'infected') return 'infected';
  return myTeam;
}

export function teamScores(players) {
  const totals = {};
  Object.values(players || {}).forEach((p) => {
    if (!p || !p.team) return;
    totals[p.team] = (totals[p.team] || 0) + (p.score || 0);
  });
  return totals;
}

function topPlayer(players) {
  let best = null;
  Object.entries(players || {}).forEach(([uid, p]) => {
    if (!p) return;
    const score = p.score || 0;
    if (!best || score > best.score || (score === best.score && (p.kills || 0) > best.kills)) {
      best = { uid, name: p.name || 'Player', score, kills: p.kills || 0 };
    }
  });
  return best;
}

/**
 * Has the round been won?
 * @returns {null | { reason: string, winner: null | { type: 'player'|'team', id: string, name: string } }}
 */
export function checkWin({ modeId, players, roundStartedAt, now = Date.now() }) {
  const mode = getMode(modeId);
  const list = Object.entries(players || {}).filter(([, p]) => p);
  const timeUp = !!mode.timeLimitSec && now - (roundStartedAt ?? now) >= mode.timeLimitSec * 1000;

  if (mode.id === 'infection') {
    const infected = list.filter(([, p]) => p.team === 'infected');
    if (list.length >= (mode.minPlayers || 2) && infected.length === list.length) {
      return { reason: 'all_infected', winner: { type: 'team', id: 'infected', name: TEAM_INFO.infected.name } };
    }
    if (timeUp) return { reason: 'time_limit', winner: { type: 'team', id: 'survivor', name: TEAM_INFO.survivor.name } };
    return null;
  }

  if (mode.teams) {
    const totals = teamScores(players);
    const red = totals.red || 0;
    const blue = totals.blue || 0;
    const teamWinner = (id) => ({ type: 'team', id, name: TEAM_INFO[id].name });
    if (mode.scoreCap && (red >= mode.scoreCap || blue >= mode.scoreCap)) {
      return { reason: 'score_cap', winner: teamWinner(red >= blue ? 'red' : 'blue') };
    }
    if (timeUp) return { reason: 'time_limit', winner: red === blue ? null : teamWinner(red > blue ? 'red' : 'blue') };
    return null;
  }

  const best = topPlayer(players);
  if (mode.scoreCap && best && best.score >= mode.scoreCap) {
    return { reason: 'score_cap', winner: { type: 'player', id: best.uid, name: best.name } };
  }
  if (timeUp) {
    return { reason: 'time_limit', winner: best && best.score > 0 ? { type: 'player', id: best.uid, name: best.name } : null };
  }
  return null;
}

export function sampleRandom(arr, count, rng = Math.random) {
  const pool = [...arr];
  const out = [];
  while (pool.length > 0 && out.length < count) {
    out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return out;
}

/** Counts votes among the offered options. Ties and no-votes are broken randomly. */
export function tallyVotes(votes, options, rng = Math.random) {
  if (!options || options.length === 0) return null;
  const counts = Object.fromEntries(options.map((o) => [o, 0]));
  Object.values(votes || {}).forEach((v) => { if (counts[v] !== undefined) counts[v]++; });
  let best = [];
  let bestCount = -1;
  options.forEach((o) => {
    if (counts[o] > bestCount) { bestCount = counts[o]; best = [o]; } else if (counts[o] === bestCount) best.push(o);
  });
  return best[Math.floor(rng() * best.length)];
}

export { MODE_LIST, GUN_GAME_LADDER };
