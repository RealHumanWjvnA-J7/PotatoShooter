// -----------------------------------------------------------------------------
// MAPS
// -----------------------------------------------------------------------------
// `id` is what's stored/voted on over the network - keep it stable.
//
// All coordinates are WORLD units, i.e. after `scale` is applied.
//
// scale: world units per map-file unit, chosen so doorways fit the player
//   (1.92 m standing capsule): Construction was modelled 2x too big (its
//   doorways were 3.7 m, cars 4 m tall), House ~1.75x too small (1.15 m doors).
// spawnPoints: FEET positions [x, y, z]. Optional - world.js validates them
//   against the geometry and tops the list up with sampled spawns.
//   Spawns are snapped to the floor on use, so y only needs to be roughly right.
// hill: King of the Hill zone centre [x, y, z]. Optional - auto-picked
//   deterministically from the map geometry when omitted.
// dummies: practice target positions (solo only), FEET positions.
// playArea: [minX, minZ, maxX, maxZ] - an invisible boundary (movement only)
//   so nobody walks off the edge. Defaults to the map's bounding box.
// props: code-built cover dropped onto the map - see src/world/props.js.
//   { type: 'container' | 'barrier' | 'crates' | 'pipes' | 'ramp', at: [x, z], rot: degrees, ... }
// -----------------------------------------------------------------------------

// Container colours
const RED = 0x9c3b2e, BLUE = 0x2f5d8a, GREEN = 0x3f6b3a, ORANGE = 0xc06a22, WHITE = 0xb9bcb6;

export const MAPS = [
  {
    id: 'construction', name: 'Construction',
    file: 'assets/map.glb', scale: 0.5,
    // The original hand-placed spawns, converted to world units.
    spawnPoints: [
      [17.9, 0.4, 12.6], [16.6, 0.4, -5.6], [20, 3.9, -18], [37.2, 0.3, -18.6],
      [-13.2, 2.1, -26.3], [-6.3, 2.8, 12.6],
    ],
    hill: [2.2, 0.7, -11.1],
    dummies: [[1.1, 1.1, -13.3], [4.4, 1.1, -12.2], [-1.1, 1.1, -9.4]],
    // The open field west of the houses used to be a featureless sniper alley.
    // Props now follow its terrain: a container yard on the flat lowland around
    // the hill, cover along the ridge that overlooks it (with a ramp up the
    // cliff), a barrier field to the north and storage areas to the south/west.
    props: [
      // --- container yard (lowland, y ~0.6-1.6) around the KOTH hill ---------------
      { type: 'container', at: [2.2, -18.3], rot: 0, color: RED, open: 'both' },
      { type: 'container', at: [3.9, -24.4], rot: 0, color: BLUE, ramp: true, roofCrates: [[-2.2, 0.4, 1.0], [-1.5, -0.5, 0.7]] },
      { type: 'container', at: [-4.4, -6.7], rot: 90, color: GREEN, open: 'one' },
      { type: 'container', at: [10.6, -6.7], rot: 15, color: ORANGE },
      { type: 'container', at: [3.3, -0.6], rot: 0, color: WHITE, open: 'both' },
      { type: 'crates', at: [-0.6, -13.3], layout: [[0, 0, 0, 1.2], [1.25, 0, 0, 1.2], [0, 0, 1, 1.2]] },
      { type: 'barrier', at: [6.1, -10], rot: 90 },
      { type: 'barrier', at: [10.6, -15], rot: 0, stripe: true },
      // --- ridge (west edge of the lowland): cover on top, a ramp up the cliff ----
      { type: 'ramp', at: [-6.3, -1.1], rot: 180, top: 4.2, width: 1.6 }, // meets the cliff top flush, rest is buried
      { type: 'barrier', at: [-11.1, -16.7], rot: 90 },
      { type: 'barrier', at: [-11.1, -7.8], rot: 90, stripe: true },
      { type: 'crates', at: [-11.7, 4.4], layout: [[0, 0, 0], [0, 1.25, 0, 0.8]] },
      // --- west plateau (y ~2.7-3.5) --------------------------------------------------
      { type: 'container', at: [-21.1, -3.3], rot: 90, color: RED, open: 'both' },
      { type: 'crates', at: [-16.1, 5.6], layout: [[0, 0, 0], [1.25, 0.2, 0], [0.6, 0.1, 1]] },
      { type: 'crates', at: [-26.1, 8.9], layout: [[0, 0, 0], [0, 0, 1, 0.8]] },
      { type: 'barrier', at: [-17.8, -13.3], rot: 0 },
      { type: 'barrier', at: [-25, -15.6], rot: 30, stripe: true },
      { type: 'barrier', at: [-15.6, 11.7], rot: 90 },
      // --- barrier field (north, y ~2.1) ------------------------------------------------
      { type: 'barrier', at: [-4.4, -34.4], rot: 0 },
      { type: 'barrier', at: [-1, -34.4], rot: 0 },
      { type: 'barrier', at: [5.6, -31.7], rot: 90, stripe: true },
      { type: 'barrier', at: [12.2, -36.7], rot: 0 },
      { type: 'barrier', at: [-16.7, -34.4], rot: 0 },
      { type: 'barrier', at: [-22.2, -42.2], rot: 90 },
      { type: 'barrier', at: [-10, -29], rot: 60, stripe: true },
      { type: 'pipes', at: [-10, -45], rot: 0 },
      { type: 'crates', at: [8.3, -28.3], layout: [[0, 0, 0], [1.25, 0, 0], [0, 1.25, 0], [0, 0, 1]] },
      { type: 'container', at: [15.6, -48.9], rot: 0, color: BLUE, open: 'one' },
      // --- storage (south) ----------------------------------------------------------------
      { type: 'crates', at: [6.7, 6.1], layout: [[0, 0, 0], [1.25, 0.2, 0], [0.6, 0.1, 1]] },
      { type: 'barrier', at: [-3.9, 11.7], rot: 90 },
      { type: 'barrier', at: [12.2, 10.6], rot: 0, stripe: true },
      { type: 'pipes', at: [10, 26.7], rot: 0, color: ORANGE },
      { type: 'container', at: [-24.4, 22.2], rot: 90, color: ORANGE, open: 'one' },
    ],
    sky: { top: 0x4f86c6, bottom: 0xc9dceb, fog: 0xb4c8d6 },
  },
  {
    id: 'house', name: 'House',
    file: 'assets/skyscraper.glb', scale: 1.75, // doorways were 1.15 m tall at scale 1
    // KOTH on the patio roof: reachable by the outside stairs or through the
    // house's upper door, and overlooked by the upstairs windows.
    hill: [26.3, 4.2, -34.2],
    dummies: [[40, 1, -17], [44, 1, -17.5], [48, 1, -18.5]],
    props: [
      { type: 'container', at: [54.5, -55], rot: 0, color: BLUE, open: 'one' },
      { type: 'container', at: [19.5, -17.5], rot: 90, color: RED, ramp: true },
      { type: 'crates', at: [50, -38.5], layout: [[0, 0, 0], [0, 1.25, 0], [0, 0, 1]] },
      { type: 'crates', at: [52.5, -21.5], layout: [[0, 0, 0], [1.25, 0, 0, 0.8]] },
      { type: 'crates', at: [24, -52.5], layout: [[0, 0, 0], [1.25, 0.1, 0], [0.6, 0, 1]] },
      { type: 'barrier', at: [40, -20.5], rot: 0 },
      { type: 'barrier', at: [29, -55], rot: 0, stripe: true },
      { type: 'barrier', at: [57.5, -36], rot: 90 },
      { type: 'barrier', at: [17, -42], rot: 90, stripe: true },
      { type: 'pipes', at: [42, -56], rot: 0 },
    ],
    sky: { top: 0x5a7fb0, bottom: 0xe2d6c4, fog: 0xcfc6b8 },
  },
];

export const MAP_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));
export const DEFAULT_MAP_ID = 'construction';
