# Potato Shooter

A browser multiplayer FPS built with three.js and Firebase. Pick a Special, pick your guns and drop in. There's no build step and no game server: it's all static files, with Firebase handling accounts and sync.

## Running it

```bash
./start.sh
```

That starts a local static server on http://localhost:8642 and opens it. Without the script you can run `python3 serve.py` or `npm start`. Browsers block ES modules and model loading over `file://`, so you do need a server.

`serve.py` is Python's built-in server with browser caching switched off. Plain `python3 -m http.server` lets the browser keep old copies of the scripts after you update, so you can end up running a mix of old and new code. If the game looks wrong after an update, hard-refresh (Ctrl+Shift+R, or Cmd+Shift+R on a Mac) and check the version in the bottom-right corner of the main menu.

Deploying works on any static host, GitHub Pages included. Upload the repository as-is.

- **Practice solo** works offline against target dummies. three.js still loads from unpkg.
- **Online play** needs Firebase set up once. See [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md), and publish [`database.rules.json`](database.rules.json) as your Realtime Database rules.

### Tests

```bash
npm test
```

This runs the unit tests for the pure game logic (damage, specials, fall damage, mode rules, win checks, votes) with Node's built-in test runner. Node 18+ is required and there's nothing to install.

## Controls

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| W A S D | Move | Mouse | Look |
| Shift | Sprint | LMB | Fire / pump / bolt |
| C / Ctrl | Crouch | RMB | Aim down sights |
| Space | Jump | R | Reload |
| Q / E | Lean | T | Pump / bolt |
| 1-4 / wheel | Switch weapon | V | Melee |
| Tab (hold) | Scoreboard | H | Inspect |
| Esc | Pause menu | = | Debug console |
| `[` | Noclip (admin) | `]` | Freecam (admin) |

Settings (graphics preset, render scale, FOV, sensitivity, ADS sensitivity, invert Y, view bob, volume, crosshair colour, FPS counter) live in the pause or main menu and are saved in `localStorage`.

## Game modes

Rounds rotate automatically. After each round there's a 10 s summary, then a vote on the next mode (3 random options) and then the map.

| Mode | Rules |
| --- | --- |
| Free For All | First to 25 kills, 6 min. |
| Team Deathmatch | Red vs Blue, teams are balanced at round start, no friendly fire. First team to 30. |
| Gun Game | Every kill moves you up the ladder: Pistol, SMG, Rifle, Shotgun, Double Barrel, .357, Sniper, Baton. A kill with the Baton wins. |
| King of the Hill | Stand alone in the glowing ring for 1 point per second. A contested hill scores nothing. First to 100. |
| One-Shot Sniper | Snipers only, every hit kills. First to 20. |
| Infection | One random patient zero starts infected, with a pistol that only works within 5 m plus the baton, and 10% extra speed. Anyone the infected kill joins them. Survivors win if anyone is left at 5:00. The infected win if they get everyone. |

If a round is running when you join, you're placed straight into it.

## Specials

Each life you pick one of 8 Specials: Heavy, Slim, Sniper, Bulletier, Shotty, Wannabe Cowboy, Lucky and Florida Man. The loadout screen shows exactly what each one does. Those descriptions are generated from the numbers in `src/config/specials.js`, so they can't drift out of date again.

## Project layout

```
index.html            markup for the HUD and every screen; import map for three.js
css/style.css         UI theme
src/
  main.js             orchestrator: boot, game loop, spawning, combat, menu flow
  config/             all tunable numbers: weapons, specials, modes, maps, game constants
  game/               pure, unit-tested rules
    combat.js           damage, falloff, specials, fall damage, speed
    modes.js            teams, forced loadouts, scoring, win checks, vote tallying
  core/               settings (persisted), input, procedural audio, asset loading
  world/              map loading + BVH collider, spawn validation/sampling,
                      props (containers, barriers, crates, pipes, ramps),
                      capsule character controller, effects, target dummies,
                      remote player avatars (interpolated)
  player/weapons.js   viewmodels, animation, firing, reloading, ADS
  net/                Firebase loading, room presence/events, match-state machine
  ui/                 HUD, screens, scoreboard, loadout, vote, summary
tests/                node:test unit tests
assets/               .glb models (WebP textures)
database.rules.json   Firebase Realtime Database security rules
```

### Adding things

- **Weapon:** add an entry to `src/config/weapons.js` and drop a `.glb` in `assets/`. Animations named `fire`/`shoot`, `reload`, `inspect` and `pump`/`bolt` are picked up automatically. Without a reload clip you get a procedural one.
- **Map:** add an entry to `src/config/maps.js` and drop a `.glb` in `assets/`. Pick `scale` so the map's doorways are at least 2 m tall: the player is 1.92 m standing. Spawn points are optional: the game samples valid spawns from the geometry, and rejects configured ones that are inside walls or over a void (with a console warning). An invisible boundary at the map's edge stops players walking off it.
- **Cover:** maps can place code-built props (`container`, `barrier`, `crates`, `pipes`, `ramp`) in their `props` list. Each prop is dropped onto the terrain and gets full collision. Ramps measure the ground and always meet it. See `src/world/props.js`.
- **Mode:** add numbers to `src/config/modes.js` and rules to `src/game/modes.js` (`buildRoundSetup`, `resolveTeam`, `forcedLoadout`, `scoreForKill`, `checkWin`), plus tests.

### Networking model

- Each player writes only their own node, `players/$room/$uid`. Updates go out at 15 Hz, are skipped when nothing changed, and include a 2 s heartbeat. The node is removed on disconnect.
- Shots, hits and deaths are short-lived events under `events/$room`, filtered by server timestamp so late joiners never replay history. Senders delete their events after 4 s, and a janitor sweeps anything older than 20 s.
- Kills are credited by uid. Shotgun pellets are combined into one hit event per target. Friendly fire is rejected on both sides.
- `matchState/$room` is a phase machine (`playing → intermission → voting_mode → voting_map → playing`). Any client can advance it, through a transaction, so the room keeps going whoever leaves. Team assignment and patient zero are decided inside that transaction, so every client agrees.
- Remote players are rendered 110 ms in the past and interpolated between snapshots.
- Hit detection is client-authoritative: the shooter's client decides what it hit. The database rules bound every value (damage ≤ 300 per event, hp ≤ 250, events must carry your own uid, and so on). Fully cheat-proof hit detection would need a server.

## What changed in the overhaul

The game was rewritten from a few monolithic files into the modules above. Highlights:

**Bugs fixed**
- **Maps.** Both maps were loaded at scale 0.11, a placeholder ("adjust once it's been walked in-engine"), while spawn points were in full-size coordinates, so players spawned in mid-air and fell out of the world. Each map now has a scale measured so its doorways fit the player:
  - **Construction is 0.5.** It was modelled about twice too big: its cars were 4 m tall.
  - **House is 1.75.** Its doorways were 1.15 m tall.

  The original spawn points are kept, converted to world units and checked against the geometry. More spawns are sampled from the map to fill gaps.
- **Map layout.** Half of Construction was an empty field, a pure sniper alley. It now has a container yard (with tunnels and a roof you can climb by ramp) around the King of the Hill zone, cover along the ridge that overlooks it, and a ramp up the cliff. There's also a barrier field and storage areas. The House lawn got cover too, and its King of the Hill zone is on the patio roof.
- **Collision.** Character movement now uses a capsule controller against a BVH of the whole map, with step-up, ground snapping and wall sliding. The old movement used a few raycasts per frame against every mesh, which let you clip through thin geometry and edges. You can walk up slopes up to 53° and over ledges up to 0.45 m, including door thresholds under low lintels and the lip at the top of a ramp.
- **Kill credit.** Kills went to whoever's *name* matched, so duplicate names stole kills. They now go by uid. Shotgun pellets no longer send up to 12 separate network events.
- **Friendly fire** in team modes is blocked by both shooter and victim.
- **Events.** Each event used to be deleted by whichever client saw it first, so other players could miss hits and deaths. Joining also replayed any leftovers. Events now expire by server time, so every client sees each one exactly once.
- **Weapon timing.** Auto fire rates now match the rates the guns effectively fired at before (rifle 9/s, SMG 13/s) and hold steady at low frame rates.
- **Specials.** Lucky, Bulletier and others described values the code didn't use. The values were kept and the descriptions are now generated from them.
- **Safety.** Player names were inserted with `innerHTML` in the kill feed and scoreboard, which allowed HTML/script injection. All text now goes through `textContent`.
- **Resets.** The 8-hour reset no longer fires the first time it's initialised. Banned players are kicked immediately instead of on their next login.

**New**
- Real implementations of all six modes. Previously every mode played as FFA.
- New UI: main menu with server list (player counts, current mode and map), card-based loadout screen (remembers your last pick), pause menu, settings, controls, vote and summary screens, scoreboard, damage direction indicators, hitmarkers, kill feed, low-health vignette, and a match bar per mode.
- Potato-headed player avatars with walk cycle, crouch, aim pitch and team colours.
- Procedural positional sound effects (no audio files to download).
- Graphics presets from Potato to Ultra, render scale and persisted settings.
- Spawn protection, and spawns chosen away from enemies.
- Firebase loads lazily with a timeout, so solo play works offline.
- Unit tests for the game rules, plus `database.rules.json` with validation for every field.

**Smaller download**
- Models converted from `.gltf` to `.glb` with deduplicated, pruned, WebP-compressed textures (max 2048 px). Assets went from about 95 MB to about 13 MB. The loading background is now an 80 KB JPEG.
