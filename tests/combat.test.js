import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOutgoingDamage, applyIncomingDamage, fallDamage, falloffDamage,
  meleeDamage, speedMultiplier, maxHpFor, clampDamage,
} from '../src/game/combat.js';
import { WEAPON_BY_ID } from '../src/config/weapons.js';
import { SPECIALS, HEADSHOT_MULTIPLIER } from '../src/config/specials.js';

const never = () => 0.999;
const always = () => 0;

test('falloff: -1 per 20 units, exempt weapons ignore it', () => {
  assert.equal(falloffDamage(7, WEAPON_BY_ID.rifle, 0), 7);
  assert.equal(falloffDamage(7, WEAPON_BY_ID.rifle, 45), 5);
  assert.equal(falloffDamage(7, WEAPON_BY_ID.rifle, 1000), 0);
  assert.equal(falloffDamage(60, WEAPON_BY_ID.sniper, 1000), 60);
});

test('melee hit zones', () => {
  const baton = WEAPON_BY_ID.baton;
  assert.equal(meleeDamage(baton, 1), 35);
  assert.equal(meleeDamage(baton, 1.5), 21);
  assert.equal(meleeDamage(baton, 3), 0);
});

test('headshots double damage', () => {
  const body = computeOutgoingDamage({ weapon: WEAPON_BY_ID.pistol, distance: 5, rng: never });
  const head = computeOutgoingDamage({ weapon: WEAPON_BY_ID.pistol, distance: 5, isHeadshot: true, rng: never });
  assert.equal(head.damage, body.damage * HEADSHOT_MULTIPLIER);
  assert.equal(head.bodyEquivalent, body.damage);
});

test('sniper special: damage mult + range bonus', () => {
  const r = computeOutgoingDamage({ weapon: WEAPON_BY_ID.sniper, special: SPECIALS.sniper, distance: 55, rng: never });
  assert.equal(r.damage, 60 * 1.1 + 2 * 4);
});

test('one-shot mode clamps to the network max', () => {
  const r = computeOutgoingDamage({ weapon: WEAPON_BY_ID.sniper, distance: 10, modeRules: { oneShotKill: true } });
  assert.equal(r.damage, 300);
});

test('infected pistol does nothing past its range', () => {
  const r = computeOutgoingDamage({ weapon: WEAPON_BY_ID.pistol, distance: 6, modeRules: { maxEffectiveRange: 5 } });
  assert.equal(r.damage, 0);
});

test('Florida Man ignores headshot bonus and takes 5% less', () => {
  const r = applyIncomingDamage({ hp: 100, special: SPECIALS.florida, damage: 28, bodyEquivalent: 14, isHeadshot: true });
  assert.ok(Math.abs(r.taken - 14 * 0.95) < 1e-9);
});

test('armor absorbs first', () => {
  const r = applyIncomingDamage({ hp: 165, armor: 40, damage: 50, bodyEquivalent: 50 });
  assert.equal(r.armor, 0);
  assert.equal(r.hp, 155);
});

test('Lucky survives a lethal hit once', () => {
  const first = applyIncomingDamage({ hp: 10, special: SPECIALS.lucky, damage: 50, rng: always });
  assert.equal(first.hp, 1);
  assert.equal(first.luckySaved, true);
  const second = applyIncomingDamage({ hp: 1, special: SPECIALS.lucky, damage: 50, usedLuckySurvive: true, rng: always });
  assert.equal(second.died, true);
});

test('fall damage', () => {
  assert.equal(fallDamage(1.9), 0);
  assert.equal(fallDamage(5), 5);
  assert.ok(fallDamage(5, SPECIALS.heavy, true) > fallDamage(5, SPECIALS.heavy, false));
});

test('special stats', () => {
  assert.equal(maxHpFor(SPECIALS.heavy), 165);
  assert.equal(maxHpFor(null), 150);
  assert.ok(speedMultiplier({ special: SPECIALS.slim, hp: 40 }) > speedMultiplier({ special: SPECIALS.slim, hp: 100 }));
});

test('clampDamage rejects junk', () => {
  assert.equal(clampDamage(NaN), 0);
  assert.equal(clampDamage(-5), 0);
  assert.equal(clampDamage(99999), 300);
});
