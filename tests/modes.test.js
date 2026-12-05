import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkWin, resolveTeam, buildRoundSetup, forcedLoadout, tallyVotes,
  isEnemy, teamAfterDeath, combatRules,
} from '../src/game/modes.js';
import { MODES, GUN_GAME_LADDER } from '../src/config/modes.js';
import { SPECIAL_LIST } from '../src/config/specials.js';
import { WEAPONS } from '../src/config/weapons.js';

test('ffa: score cap wins', () => {
  const players = { a: { name: 'A', score: 25 }, b: { name: 'B', score: 3 } };
  const r = checkWin({ modeId: 'ffa', players, roundStartedAt: Date.now() });
  assert.equal(r.reason, 'score_cap');
  assert.equal(r.winner.id, 'a');
});

test('ffa: nothing yet', () => {
  assert.equal(checkWin({ modeId: 'ffa', players: { a: { score: 1 } }, roundStartedAt: Date.now() }), null);
});

test('tdm: team totals', () => {
  const players = {
    a: { team: 'red', score: 20 }, b: { team: 'red', score: 10 }, c: { team: 'blue', score: 29 },
  };
  const r = checkWin({ modeId: 'tdm', players, roundStartedAt: Date.now() });
  assert.equal(r.winner.id, 'red');
});

test('time limit picks the leader', () => {
  const players = { a: { name: 'A', score: 2 }, b: { name: 'B', score: 5 } };
  const r = checkWin({ modeId: 'ffa', players, roundStartedAt: Date.now() - MODES.ffa.timeLimitSec * 1000 - 1 });
  assert.equal(r.reason, 'time_limit');
  assert.equal(r.winner.id, 'b');
});

test('infection: everyone infected ends it, survivors win on time', () => {
  const all = { a: { team: 'infected' }, b: { team: 'infected' } };
  assert.equal(checkWin({ modeId: 'infection', players: all, roundStartedAt: Date.now() }).winner.id, 'infected');
  const mixed = { a: { team: 'infected' }, b: { team: 'survivor' } };
  assert.equal(checkWin({ modeId: 'infection', players: mixed, roundStartedAt: Date.now() }), null);
  const late = checkWin({ modeId: 'infection', players: mixed, roundStartedAt: 0, now: 1e12 });
  assert.equal(late.winner.id, 'survivor');
  // A lone player can't "win" by being the only infected.
  assert.equal(checkWin({ modeId: 'infection', players: { a: { team: 'infected' } }, roundStartedAt: Date.now() }), null);
});

test('round setup: balanced teams and a patient zero', () => {
  const setup = buildRoundSetup('tdm', ['a', 'b', 'c', 'd']);
  const counts = Object.values(setup.teams).reduce((m, t) => ({ ...m, [t]: (m[t] || 0) + 1 }), {});
  assert.deepEqual(counts, { red: 2, blue: 2 });
  const inf = buildRoundSetup('infection', ['a', 'b']);
  assert.ok(['a', 'b'].includes(inf.patientZero));
});

test('late joiner joins the smaller team', () => {
  const players = { a: { team: 'red' }, b: { team: 'red' }, c: { team: 'blue' } };
  assert.equal(resolveTeam({ modeId: 'tdm', uid: 'z', state: {}, players }), 'blue');
});

test('infection conversion', () => {
  assert.equal(teamAfterDeath({ modeId: 'infection', myTeam: 'survivor', killerTeam: 'infected' }), 'infected');
  assert.equal(teamAfterDeath({ modeId: 'infection', myTeam: 'survivor', killerTeam: 'survivor' }), 'survivor');
  assert.equal(isEnemy('infection', 'infected', 'infected'), false);
  assert.equal(combatRules({ modeId: 'infection', team: 'infected', weaponId: 'pistol' }).maxEffectiveRange, 5);
});

test('gun game ladder', () => {
  assert.deepEqual(forcedLoadout({ modeId: 'gungame', score: 0 }).weapons, [GUN_GAME_LADDER[0], 'baton']);
  assert.deepEqual(forcedLoadout({ modeId: 'gungame', score: 99 }).weapons, ['baton']);
  assert.equal(forcedLoadout({ modeId: 'ffa' }), null);
});

test('votes', () => {
  assert.equal(tallyVotes({ a: 'x', b: 'y', c: 'y' }, ['x', 'y']), 'y');
  assert.ok(['x', 'y'].includes(tallyVotes({}, ['x', 'y'])));
  assert.equal(tallyVotes({}, []), null);
});

test('config sanity', () => {
  GUN_GAME_LADDER.forEach((id) => assert.ok(WEAPONS.find((w) => w.id === id), id));
  SPECIAL_LIST.forEach((s) => assert.ok(s.description.length > 0 && s.description.every((l) => !l.includes('NaN'))));
});
