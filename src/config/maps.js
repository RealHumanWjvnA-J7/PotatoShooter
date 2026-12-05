// -----------------------------------------------------------------------------
// MAPS
// -----------------------------------------------------------------------------
// `id` is what's stored/voted on over the network - keep it stable.
//
// spawnPoints: FEET positions [x, y, z]. Optional - if a map has none (or
//   too few), world.js samples extra valid spawns from the map geometry.
//   Spawns are snapped to the floor on use, so y only needs to be roughly right.
// hill: King of the Hill zone centre [x, y, z]. Optional - auto-picked
//   deterministically from the map geometry when omitted.
// dummies: practice target positions (solo only), FEET positions.
// -----------------------------------------------------------------------------

export const MAPS = [
  {
    id: 'construction', name: 'Construction',
    file: 'assets/map.glb', scale: 1,
    // The old hand-placed spawns no longer matched this map file (they were
    // all over the void), so spawns are sampled from the geometry instead.
    dummies: [[60, 0, -5], [58, 0, 4], [64, 0, -12]],
    sky: { top: 0x4f86c6, bottom: 0xc9dceb, fog: 0xb4c8d6 },
  },
  {
    id: 'house', name: 'House',
    file: 'assets/skyscraper.glb', scale: 1,
    sky: { top: 0x5a7fb0, bottom: 0xe2d6c4, fog: 0xcfc6b8 },
  },
];

export const MAP_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));
export const DEFAULT_MAP_ID = 'construction';
