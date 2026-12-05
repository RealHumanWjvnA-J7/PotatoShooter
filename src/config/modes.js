// -----------------------------------------------------------------------------
// GAME MODES
// -----------------------------------------------------------------------------
// The rules for each mode (teams, scoring, win checks, forced loadouts) live in
// src/game/modes.js. This file holds only the tunable numbers and text.
// -----------------------------------------------------------------------------

export const GUN_GAME_LADDER = ['pistol', 'smg', 'rifle', 'shotgun', 'doublebarrel', '357', 'sniper', 'baton'];

export const MODES = {
  ffa: {
    id: 'ffa', name: 'Free For All',
    description: 'Everyone for themselves. First to the kill cap wins.',
    scoreCap: 25, timeLimitSec: 6 * 60,
  },
  tdm: {
    id: 'tdm', name: 'Team Deathmatch',
    description: 'Red vs Blue. First team to the kill cap wins. No friendly fire.',
    scoreCap: 30, timeLimitSec: 6 * 60, teams: true,
  },
  gungame: {
    id: 'gungame', name: 'Gun Game',
    description: `Every kill upgrades your weapon. First to get a kill with all ${GUN_GAME_LADDER.length} weapons wins.`,
    scoreCap: GUN_GAME_LADDER.length, timeLimitSec: 8 * 60,
  },
  koth: {
    id: 'koth', name: 'King of the Hill',
    description: 'Stand in the hill alone to score a point per second. First to the cap wins.',
    scoreCap: 100, timeLimitSec: 6 * 60, hillRadius: 4.5,
  },
  oneshot: {
    id: 'oneshot', name: 'One-Shot Sniper',
    description: 'Snipers only and every hit kills. First to the kill cap wins.',
    scoreCap: 20, timeLimitSec: 5 * 60,
  },
  infection: {
    id: 'infection', name: 'Infection',
    description: 'One player starts infected (pistol + baton, pistol only hurts within 5 units). Anyone killed by the infected joins them. Survivors win if they last until time runs out.',
    scoreCap: null, timeLimitSec: 5 * 60, minPlayers: 2,
    infectedPistolRange: 5, infectedSpeedMult: 1.1,
  },
};
export const MODE_LIST = Object.values(MODES);

export const INTERMISSION_DURATION_MS = 10 * 1000;
export const VOTE_PHASE_DURATION_MS = 15 * 1000;
export const MODE_VOTE_OPTIONS_COUNT = 3;
export const MAP_VOTE_OPTIONS_COUNT = 5;
