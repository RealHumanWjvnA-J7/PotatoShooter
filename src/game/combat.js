// -----------------------------------------------------------------------------
// COMBAT MATH - pure functions, no three.js / DOM, unit-tested in tests/.
// -----------------------------------------------------------------------------
import {
  FALLOFF_UNIT_INTERVAL, FALLOFF_PER_INTERVAL, MAX_DAMAGE_EVENT,
  FALL_DAMAGE_SAFE_DISTANCE, FALL_DAMAGE_PER_UNIT_INTERVAL, FALL_DAMAGE_PER_INTERVAL,
  MAX_HP,
} from '../config/game.js';
import { HEADSHOT_MULTIPLIER } from '../config/specials.js';

const is = (special, id) => !!special && special.id === id;

/** Damage multiplier a Special gives a weapon (shooter side). */
export function weaponDamageMultiplier(weapon, special) {
  let mult = 1;
  if (!special) return mult;
  if (is(special, 'sniper') && weapon.id === 'sniper') mult *= special.sniperDamageMult;
  if (is(special, 'bulletier') && weapon.family === 'smg') mult *= special.smgDamageMult;
  if (is(special, 'shotty') && weapon.family === 'shotgun') mult *= special.shotgunDamageMult;
  if (is(special, 'cowboy') && weapon.id === 'doublebarrel') mult *= special.doubleBarrelDamageMult;
  if (is(special, 'florida') && (weapon.family === 'shotgun' || weapon.family === 'rifle')) mult *= special.shotgunRifleDamageMult;
  return mult;
}

export function recoilMultiplier(special) {
  return is(special, 'sniper') ? special.recoilMult : 1;
}

export function fireRateMultiplier(weapon, special) {
  if (is(special, 'bulletier') && weapon.family === 'smg') return special.smgFireRateMult;
  return 1;
}

export function spreadMultiplier(weapon, special) {
  let mult = 1;
  if (is(special, 'shotty') && weapon.family === 'shotgun') mult *= special.shotgunSpreadMult;
  if (is(special, 'cowboy') && weapon.id === 'doublebarrel') mult *= special.doubleBarrelSpreadMult;
  return mult;
}

/** Animation speed for fire animations (Cowboy perks). */
export function fireAnimSpeed(weapon, special) {
  if (is(special, 'cowboy')) {
    if (weapon.id === 'pistol') return special.pistolFireRateMult;
    if (weapon.id === 'doublebarrel') return special.doubleBarrelAnimSpeedMult;
  }
  return 1;
}

/** Animation speed for reload animations. */
export function reloadAnimSpeed(weapon, special) {
  let speed = 1;
  if (is(special, 'cowboy')) {
    if (weapon.id === 'pistol') speed *= special.pistolReloadSpeedMult;
    if (weapon.id === 'doublebarrel') speed *= special.doubleBarrelAnimSpeedMult;
  }
  return speed;
}

export function falloffDamage(baseDamage, weapon, distance) {
  if (weapon.exemptFromFalloff) return baseDamage;
  const intervals = Math.floor(distance / FALLOFF_UNIT_INTERVAL);
  return Math.max(0, baseDamage - intervals * FALLOFF_PER_INTERVAL);
}

export function meleeDamage(weapon, distance) {
  const zones = weapon.hitZones || [{ maxDistance: Infinity, damageMult: 1 }];
  for (const zone of zones) {
    if (distance <= zone.maxDistance) return (weapon.damage || 0) * zone.damageMult;
  }
  return 0;
}

export function meleeReach(weapon) {
  const zones = weapon.hitZones || [{ maxDistance: 2 }];
  return zones[zones.length - 1].maxDistance;
}

/**
 * Damage the shooter reports for one ray (bullet / pellet / swing) hitting a player.
 * @returns {{ damage: number, bodyEquivalent: number, crit: boolean }}
 *   bodyEquivalent = damage without the headshot bonus (Florida Man takes this instead).
 */
export function computeOutgoingDamage({
  weapon, special = null, distance, isHeadshot = false,
  targetHp = MAX_HP, rng = Math.random, modeRules = null,
}) {
  let dmg = weapon.fireMode === 'melee'
    ? meleeDamage(weapon, distance)
    : falloffDamage(weapon.damage || 0, weapon, distance);
  dmg *= weaponDamageMultiplier(weapon, special);

  if (is(special, 'sniper') && weapon.id === 'sniper') {
    dmg += Math.floor(distance / 25) * special.rangeDamageBonusPer25;
  }

  if (modeRules && modeRules.maxEffectiveRange != null && distance > modeRules.maxEffectiveRange) {
    dmg = 0;
  }

  let bodyEquivalent = dmg;
  if (isHeadshot) {
    dmg *= HEADSHOT_MULTIPLIER;
    if (is(special, 'cowboy') && weapon.id === 'pistol') dmg *= special.pistolHeadshotBonusMult;
  }

  let crit = false;
  if (is(special, 'lucky') && dmg > 0) {
    if (rng() < special.critChance) { dmg *= special.critMult; bodyEquivalent *= special.critMult; crit = true; }
    if (isHeadshot && rng() < special.headshotInstaDownChance) dmg = Math.max(dmg, targetHp - 1);
  }

  if (modeRules && modeRules.oneShotKill && dmg > 0) {
    dmg = MAX_DAMAGE_EVENT;
    bodyEquivalent = MAX_DAMAGE_EVENT;
  }

  return {
    damage: clampDamage(dmg),
    bodyEquivalent: clampDamage(bodyEquivalent),
    crit,
  };
}

export function clampDamage(d) {
  if (!Number.isFinite(d) || d < 0) return 0;
  return Math.min(MAX_DAMAGE_EVENT, Math.round(d * 100) / 100);
}

/**
 * Applies an incoming hit to the local player.
 * @returns {{ hp, armor, usedLuckySurvive, taken, died, luckySaved }}
 */
export function applyIncomingDamage({
  hp, armor = 0, special = null, damage, bodyEquivalent, isHeadshot = false,
  usedLuckySurvive = false, rng = Math.random,
}) {
  let dmg = clampDamage(damage);
  if (isHeadshot && special && special.headshotImmune && typeof bodyEquivalent === 'number') {
    dmg = clampDamage(bodyEquivalent);
  }
  if (special && special.damageTakenMult) dmg *= special.damageTakenMult;

  if (hp - dmg <= 0 && is(special, 'lucky') && !usedLuckySurvive && rng() < special.surviveLethalChance) {
    return { hp: 1, armor, usedLuckySurvive: true, taken: Math.max(0, hp - 1), died: false, luckySaved: true };
  }

  let newArmor = armor;
  if (newArmor > 0) {
    const absorbed = Math.min(newArmor, dmg);
    newArmor -= absorbed;
    dmg -= absorbed;
  }
  const newHp = Math.max(0, hp - dmg);
  return { hp: newHp, armor: newArmor, usedLuckySurvive, taken: hp - newHp, died: newHp <= 0, luckySaved: false };
}

/** Raw fall damage for a fall of `distance` units (before armor). */
export function fallDamage(distance, special = null, hasArmor = false) {
  if (distance <= FALL_DAMAGE_SAFE_DISTANCE) return 0;
  const intervals = Math.floor((distance - FALL_DAMAGE_SAFE_DISTANCE) / FALL_DAMAGE_PER_UNIT_INTERVAL);
  let dmg = intervals * FALL_DAMAGE_PER_INTERVAL;
  if (dmg <= 0) return 0;
  if (special && special.fallDamageMult) {
    dmg *= special.fallDamageMult;
    if (hasArmor && special.fallDamageArmorMult) dmg *= special.fallDamageArmorMult;
  }
  if (special && special.damageTakenMult) dmg *= special.damageTakenMult;
  return dmg;
}

export function maxHpFor(special) {
  return Math.max(1, MAX_HP + ((special && special.hpDelta) || 0));
}

export function speedMultiplier({ special, hp, weapon }) {
  let mult = 1;
  if (!special) return mult;
  if (special.speedMult) mult *= special.speedMult;
  if (is(special, 'slim') && hp < special.lowHpThreshold) mult *= special.lowHpSpeedMult;
  if (is(special, 'bulletier') && hp < special.lowHpThreshold && weapon && weapon.family === 'smg') mult *= special.smgLowHpSpeedMult;
  return mult;
}

export function scaleMultiplier({ special, hp }) {
  let mult = (special && special.scaleMult) || 1;
  if (is(special, 'slim') && hp < special.lowHpThreshold) mult *= special.lowHpScaleMult;
  return mult;
}

export function regenMultiplier(special) {
  return (special && special.regenSpeedMult) || 1;
}
