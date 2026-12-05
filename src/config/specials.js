// -----------------------------------------------------------------------------
// SPECIALS (perk classes) - picked on the loadout screen every life.
// -----------------------------------------------------------------------------
// Descriptions are generated from the numbers below, so retuning a value can
// never leave the card text out of date again.
// -----------------------------------------------------------------------------

const pct = (mult) => `${Math.round(Math.abs(mult - 1) * 1000) / 10}%`;
const chance = (p) => `${Math.round(p * 1000) / 10}%`;

export const HEADSHOT_MULTIPLIER = 2.0;
export const HEAVY_ARMOR_HP = 40; // flat, non-regenerating

const RAW = {
  heavy: {
    name: 'Heavy', subtitle: '"Who touched Sasha"',
    startLine: "Some people think they can outsmart me. Maybe, maybe. I've yet to meet one that can outsmart bullet.",
    hpDelta: 15, speedMult: 0.85, scaleMult: 1.075,
    canSwapPrimaryForArmor: true,
    fallDamageMult: 1.05, fallDamageArmorMult: 1.025,
    describe: (s) => [
      `+${s.hpDelta} HP, -${pct(s.speedMult)} speed, ${pct(s.scaleMult)} larger.`,
      `Can trade Primary 2 for ${HEAVY_ARMOR_HP} armor (non-regen).`,
      `Takes ${pct(s.fallDamageMult)} more fall damage.`,
    ],
  },
  slim: {
    name: 'Slim', subtitle: '"Speedy boi"',
    startLine: 'Oh hey look a squirrel',
    hpDelta: -10, speedMult: 1.075, scaleMult: 0.95,
    lowHpThreshold: 50, lowHpSpeedMult: 1.075, lowHpScaleMult: 0.95,
    describe: (s) => [
      `${s.hpDelta} HP, +${pct(s.speedMult)} speed, ${pct(s.scaleMult)} smaller.`,
      `Under ${s.lowHpThreshold} HP: another +${pct(s.lowHpSpeedMult)} speed and -${pct(s.lowHpScaleMult)} size.`,
    ],
  },
  sniper: {
    name: 'Sniper', subtitle: '"Pryvyd"',
    startLine: 'Привет! Пора надрать всем задницы!',
    recoilMult: 0.75, sniperDamageMult: 1.10, rangeDamageBonusPer25: 4,
    describe: (s) => [
      `${pct(s.recoilMult)} less recoil on every gun.`,
      `Sniper rifle deals ${pct(s.sniperDamageMult)} more, +${s.rangeDamageBonusPer25} dmg per 25 units travelled.`,
    ],
  },
  bulletier: {
    name: 'Bulletier', subtitle: '"Someone wouldn\'t stop asking for an SMG"',
    startLine: "Spray n' Pray",
    smgDamageMult: 1.05, smgFireRateMult: 1.05,
    lowHpThreshold: 75, smgLowHpSpeedMult: 1.05,
    describe: (s) => [
      `SMGs: +${pct(s.smgDamageMult)} damage, +${pct(s.smgFireRateMult)} fire rate.`,
      `Under ${s.lowHpThreshold} HP while holding an SMG: +${pct(s.smgLowHpSpeedMult)} speed.`,
    ],
  },
  shotty: {
    name: 'Shotty', subtitle: '"Zomboid special"',
    startLine: '6 feet my guy, 6 feet!',
    shotgunSpreadMult: 0.80, shotgunDamageMult: 1.05,
    allowDoubleBarrelSecondary: true,
    describe: (s) => [
      `Shotguns: -${pct(s.shotgunSpreadMult)} spread, +${pct(s.shotgunDamageMult)} damage.`,
      'Can pick Double Barrel as a secondary.',
    ],
  },
  cowboy: {
    name: 'Wannabe Cowboy', subtitle: '"KaPOW!"',
    startLine: 'Not enough holes in that guy',
    maxPrimaries: 1, maxSecondaries: 2,
    pistolFireRateMult: 1.15, pistolReloadSpeedMult: 1.15, pistolHeadshotBonusMult: 1.25,
    doubleBarrelDamageMult: 1.015, doubleBarrelSpreadMult: 0.985, doubleBarrelAnimSpeedMult: 0.8,
    describe: (s) => [
      `Loadout is 2 secondaries + 1 primary.`,
      `Pistol: +${pct(s.pistolFireRateMult)} fire rate, +${pct(s.pistolReloadSpeedMult)} reload speed, headshots +${pct(s.pistolHeadshotBonusMult)}.`,
      `Double Barrel: +${pct(s.doubleBarrelDamageMult)} damage, -${pct(s.doubleBarrelSpreadMult)} spread.`,
    ],
  },
  lucky: {
    name: 'Lucky', subtitle: '"Somehow..."',
    startLine: 'They said this was a casino!',
    surviveLethalChance: 0.50, critChance: 0.05, critMult: 1.25,
    regenSpeedMult: 1.25, headshotInstaDownChance: 0.05,
    describe: (s) => [
      `${chance(s.surviveLethalChance)} chance to survive a lethal hit at 1 HP (once per life).`,
      `${chance(s.critChance)} chance a shot deals +${pct(s.critMult)}. Regen ${pct(s.regenSpeedMult)} faster.`,
      `${chance(s.headshotInstaDownChance)} chance a headshot leaves the target at 1 HP.`,
    ],
  },
  florida: {
    name: 'Florida Man', subtitle: '"Can\'t damage what isn\'t there."',
    startLine: 'Florida man steals ambulance, finishes beer before being arrested.',
    damageTakenMult: 0.95, shotgunRifleDamageMult: 1.025, speedMult: 1.05, scaleMult: 1.035,
    headshotImmune: true,
    describe: (s) => [
      `Takes ${pct(s.damageTakenMult)} less damage and no headshot bonus damage.`,
      `Shotguns/rifles +${pct(s.shotgunRifleDamageMult)} damage. +${pct(s.speedMult)} speed, ${pct(s.scaleMult)} larger.`,
    ],
  },
};

export const SPECIALS = Object.fromEntries(
  Object.entries(RAW).map(([id, s]) => {
    const { describe, ...rest } = s;
    return [id, Object.freeze({ id, ...rest, description: describe(s) })];
  }),
);
export const SPECIAL_LIST = Object.values(SPECIALS);
