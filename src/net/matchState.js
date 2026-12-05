// -----------------------------------------------------------------------------
// MATCH STATE - per-room round lifecycle, shared through Firebase.
// -----------------------------------------------------------------------------
// playing -> intermission (summary) -> voting_mode -> voting_map -> playing ...
//
// There's no host. Every client periodically checks whether the current phase
// is overdue (or the round has been won) and tries to advance it with a
// transaction - transactions are atomic, so exactly one attempt wins and
// everyone reacts to the same change.
// -----------------------------------------------------------------------------
import { serverNow } from './firebase.js';
import { MODES, MODE_LIST, INTERMISSION_DURATION_MS, VOTE_PHASE_DURATION_MS, MODE_VOTE_OPTIONS_COUNT, MAP_VOTE_OPTIONS_COUNT } from '../config/modes.js';
import { MAPS } from '../config/maps.js';
import { buildRoundSetup, checkWin, sampleRandom, tallyVotes, getMode } from '../game/modes.js';

const CHECK_INTERVAL_MS = 1000;
const PATIENT_ZERO_GRACE_MS = 6000;

/**
 * @param {object} o
 * @param {object} o.fb      loaded firebase handle ({ D, db })
 * @param {string} o.room
 * @param {string} o.uid
 * @param {() => object} o.getPlayers   latest player map
 * @param {(state: object|null) => void} o.onStateChange
 */
export function createMatchState(o) {
  const { D, db } = o.fb;
  const stateRef = D.ref(db, `matchState/${o.room}`);
  let latest = null;

  const presentUids = () => Object.entries(o.getPlayers() || {})
    .filter(([, p]) => p && (!p.updatedAt || serverNow() - p.updatedAt < 15000))
    .map(([id]) => id);

  function newRound(base, modeId, mapId) {
    const setup = buildRoundSetup(modeId, presentUids());
    return {
      ...base,
      phase: 'playing',
      currentMode: modeId,
      currentMap: mapId,
      roundStartedAt: serverNow(),
      phaseEndsAt: null,
      endReason: null,
      winner: null,
      teams: setup.teams,
      patientZero: setup.patientZero,
      modeVotes: null,
      mapVotes: null,
    };
  }

  function ensureInitialized() {
    D.runTransaction(stateRef, (cur) => {
      if (cur && cur.phase && MODES[cur.currentMode]) return undefined;
      const mode = MODE_LIST[Math.floor(Math.random() * MODE_LIST.length)].id;
      const map = MAPS[Math.floor(Math.random() * MAPS.length)].id;
      return newRound({}, mode, map);
    }).catch(() => {});
  }

  function tryEndRound(result) {
    D.runTransaction(stateRef, (cur) => {
      if (!cur || cur.phase !== 'playing' || cur.roundStartedAt !== latest.roundStartedAt) return undefined;
      return {
        ...cur,
        phase: 'intermission',
        phaseEndsAt: serverNow() + INTERMISSION_DURATION_MS,
        endReason: result.reason,
        winner: result.winner,
        finalScores: Object.fromEntries(Object.entries(o.getPlayers() || {}).map(([id, p]) => [id, {
          name: String(p.name || 'Player').slice(0, 24), score: p.score || 0, kills: p.kills || 0, deaths: p.deaths || 0, team: p.team || null,
        }])),
      };
    }).catch(() => {});
  }

  function tryAdvance() {
    D.runTransaction(stateRef, (cur) => {
      if (!cur) return undefined;
      const now = serverNow();
      if (!cur.phaseEndsAt || now < cur.phaseEndsAt) return undefined;
      if (cur.phase === 'intermission') {
        return {
          ...cur,
          phase: 'voting_mode',
          phaseEndsAt: now + VOTE_PHASE_DURATION_MS,
          modeVoteOptions: sampleRandom(Object.keys(MODES), Math.min(MODE_VOTE_OPTIONS_COUNT, MODE_LIST.length)),
          modeVotes: null,
        };
      }
      if (cur.phase === 'voting_mode') {
        const mode = tallyVotes(cur.modeVotes, cur.modeVoteOptions) || cur.currentMode;
        if (MAPS.length <= 1) return newRound(cur, mode, MAPS[0].id);
        return {
          ...cur,
          phase: 'voting_map',
          nextMode: mode,
          phaseEndsAt: now + VOTE_PHASE_DURATION_MS,
          mapVoteOptions: sampleRandom(MAPS.map((m) => m.id), Math.min(MAP_VOTE_OPTIONS_COUNT, MAPS.length)),
          mapVotes: null,
        };
      }
      if (cur.phase === 'voting_map') {
        const map = tallyVotes(cur.mapVotes, cur.mapVoteOptions) || cur.currentMap;
        return newRound(cur, cur.nextMode || cur.currentMode, map);
      }
      return undefined;
    }).catch(() => {});
  }

  function repickPatientZero() {
    D.runTransaction(stateRef, (cur) => {
      if (!cur || cur.phase !== 'playing' || cur.currentMode !== 'infection') return undefined;
      const uids = presentUids();
      if (uids.length < 2 || uids.includes(cur.patientZero)) return undefined;
      return { ...cur, patientZero: uids[Math.floor(Math.random() * uids.length)] };
    }).catch(() => {});
  }

  function check() {
    if (!latest) return;
    const now = serverNow();
    if (latest.phase === 'playing') {
      const players = o.getPlayers() || {};
      const result = checkWin({ modeId: latest.currentMode, players, roundStartedAt: latest.roundStartedAt, now });
      if (result) { tryEndRound(result); return; }
      if (latest.currentMode === 'infection' && now - latest.roundStartedAt > PATIENT_ZERO_GRACE_MS) {
        const anyInfected = Object.values(players).some((p) => p && p.team === 'infected');
        if (!anyInfected) repickPatientZero();
      }
    } else if (latest.phaseEndsAt && now >= latest.phaseEndsAt) {
      tryAdvance();
    }
  }

  const unsub = D.onValue(stateRef, (snap) => {
    latest = snap.val();
    if (latest && !MODES[latest.currentMode]) latest = { ...latest, currentMode: 'ffa' };
    o.onStateChange(latest);
  });

  ensureInitialized();
  const timer = setInterval(check, CHECK_INTERVAL_MS);

  return {
    getState: () => latest,
    getMode: () => getMode(latest && latest.currentMode),
    vote(kind, id) {
      const key = kind === 'mode' ? 'modeVotes' : 'mapVotes';
      D.update(D.ref(db, `matchState/${o.room}/${key}`), { [o.uid]: id }).catch(() => {});
    },
    timeRemainingMs() {
      if (!latest) return null;
      const now = serverNow();
      if (latest.phase === 'playing') {
        const mode = getMode(latest.currentMode);
        return mode.timeLimitSec ? mode.timeLimitSec * 1000 - (now - latest.roundStartedAt) : null;
      }
      return latest.phaseEndsAt ? latest.phaseEndsAt - now : null;
    },
    destroy() { clearInterval(timer); unsub(); },
  };
}
