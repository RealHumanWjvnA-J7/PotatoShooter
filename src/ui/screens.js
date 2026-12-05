// -----------------------------------------------------------------------------
// SCREENS - menus, loadout, settings, scoreboard, voting, summary, death.
// -----------------------------------------------------------------------------
import { $, el, show, isShown, formatTime } from './dom.js';
import { settings, prefs, DEFAULT_SETTINGS } from '../core/settings.js';
import { audio } from '../core/audio.js';
import { GRAPHICS_PROFILES } from '../config/game.js';
import { WEAPONS, WEAPON_BY_ID } from '../config/weapons.js';
import { SPECIALS, SPECIAL_LIST, HEAVY_ARMOR_HP } from '../config/specials.js';
import { MODES } from '../config/modes.js';
import { MAP_BY_ID } from '../config/maps.js';
import { TEAM_INFO, getMode, teamScores } from '../game/modes.js';

const ALL_SCREENS = ['loading-screen', 'menu-screen', 'loadout-screen', 'death-screen', 'pause-screen', 'settings-screen', 'controls-screen', 'vote-screen', 'summary-screen'];
const MODALS = ['settings-screen', 'controls-screen'];

// ---------------------------------------------------------------------------
// Screen manager
// ---------------------------------------------------------------------------
let modalReturn = [];

export function showScreen(id) {
  ALL_SCREENS.forEach((s) => show(s, s === id));
}
export function hideAllScreens() { ALL_SCREENS.forEach((s) => show(s, false)); modalReturn = []; }
export function anyScreenOpen() { return ALL_SCREENS.some((s) => s !== 'death-screen' && isShown(s)); }
export function isOpen(id) { return isShown(id); }
export function setOpen(id, on) { show(id, on); }

export function openModal(id) {
  modalReturn = ALL_SCREENS.filter((s) => isShown(s) && !MODALS.includes(s));
  modalReturn.forEach((s) => show(s, false));
  MODALS.forEach((m) => show(m, m === id));
  if (id === 'settings-screen') buildSettings();
}
export function closeModal() {
  MODALS.forEach((m) => show(m, false));
  modalReturn.forEach((s) => show(s, true));
  modalReturn = [];
}
export function modalOpen() { return MODALS.some((m) => isShown(m)); }

document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open) { audio.ui(); openModal(`${open.dataset.open}-screen`); return; }
  if (e.target.closest('[data-close]')) { audio.ui(); closeModal(); }
});

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
export function setLoading({ fraction, label }) {
  $('loading-fill').style.width = `${Math.round(fraction * 100)}%`;
  $('loading-label').textContent = label;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
let isAdminUser = false;
export function setAdminUI(on) {
  isAdminUser = on;
  document.body.classList.toggle('is-admin', on);
  show('admin-badge', on);
}

const SETTING_DEFS = [
  { section: 'Video' },
  { key: 'graphics', label: 'Quality preset', type: 'select', options: Object.keys(GRAPHICS_PROFILES) },
  { key: 'renderScale', label: 'Render scale', type: 'range', min: 0.5, max: 1.5, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'fov', label: 'Field of view', type: 'range', min: 60, max: 110, step: 1, fmt: (v) => `${v}°` },
  { key: 'antialias', label: 'Anti-aliasing', type: 'check', note: 'Takes effect after a page reload.' },
  { key: 'showFps', label: 'Show FPS', type: 'check' },
  { section: 'Mouse & camera' },
  { key: 'sensitivity', label: 'Mouse sensitivity', type: 'range', min: 0.1, max: 4, step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: 'adsSensitivity', label: 'Aiming sensitivity', type: 'range', min: 0.2, max: 2, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
  { key: 'invertY', label: 'Invert Y', type: 'check' },
  { key: 'bobIntensity', label: 'Head bob', type: 'range', min: 0, max: 2, step: 0.05, fmt: (v) => v.toFixed(2) },
  { section: 'Audio & HUD' },
  { key: 'volume', label: 'Volume', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'crosshairColor', label: 'Crosshair colour', type: 'color' },
  { key: 'showCoords', label: 'Show position', type: 'check' },
  { section: 'Debug', admin: true },
  { key: 'debugTracers', label: 'Bullet tracers', type: 'check', admin: true },
  { key: 'showHitbox', label: 'Show hitboxes & collision', type: 'check', admin: true },
];

function buildSettings() {
  const grid = $('settings-grid');
  grid.replaceChildren();
  SETTING_DEFS.forEach((d) => {
    if (d.admin && !isAdminUser) return;
    if (d.section) { grid.appendChild(el('div', { class: 'settings-section' }, d.section)); return; }
    const value = settings.get(d.key);
    let input;
    const valLabel = el('span', { class: 'val' }, d.fmt ? d.fmt(value) : '');
    if (d.type === 'select') {
      input = el('select', { onchange: (e) => settings.set(d.key, e.target.value) },
        ...d.options.map((o) => el('option', { value: o, selected: o === value }, o)));
    } else if (d.type === 'range') {
      input = el('input', {
        type: 'range', min: d.min, max: d.max, step: d.step, value,
        oninput: (e) => { const v = parseFloat(e.target.value); settings.set(d.key, v); valLabel.textContent = d.fmt(v); },
      });
    } else if (d.type === 'check') {
      input = el('input', { type: 'checkbox', checked: !!value, onchange: (e) => settings.set(d.key, e.target.checked) });
    } else if (d.type === 'color') {
      input = el('input', { type: 'color', value, oninput: (e) => settings.set(d.key, e.target.value) });
    }
    grid.appendChild(el('div', { class: 'setting' },
      el('label', {}, d.label, valLabel),
      input,
      d.note ? el('div', { class: 'note' }, d.note) : null));
  });
}

$('settings-reset').addEventListener('click', () => {
  Object.keys(DEFAULT_SETTINGS).forEach((k) => settings.set(k, DEFAULT_SETTINGS[k]));
  buildSettings();
});

// ---------------------------------------------------------------------------
// Main menu: auth + servers
// ---------------------------------------------------------------------------
export function bindAuth({ onSubmit, onSolo, onLogout, onRefresh, onNameChange }) {
  let mode = 'login';
  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      mode = tab.dataset.authTab;
      document.querySelectorAll('[data-auth-tab]').forEach((t) => t.classList.toggle('active', t === tab));
      $('auth-submit').textContent = mode === 'login' ? 'Log in' : 'Sign up';
      $('auth-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
      $('auth-error').textContent = '';
    });
  });
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('auth-submit');
    btn.disabled = true;
    const prev = btn.textContent;
    btn.textContent = 'Please wait...';
    $('auth-error').textContent = '';
    try {
      await onSubmit($('auth-email').value.trim(), $('auth-password').value, mode);
    } catch (err) {
      $('auth-error').textContent = err.message || 'Something went wrong.';
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });
  $('solo-btn').addEventListener('click', () => { audio.ui(); onSolo(); });
  $('logout-btn').addEventListener('click', onLogout);
  $('refresh-servers').addEventListener('click', onRefresh);
  const nameInput = $('display-name');
  nameInput.value = prefs.get('displayName', '') || '';
  nameInput.addEventListener('change', () => {
    const name = nameInput.value.trim().slice(0, 24);
    prefs.set('displayName', name);
    if (onNameChange) onNameChange(name);
  });
}

export function getDisplayName() {
  return ($('display-name').value.trim() || prefs.get('displayName', '') || 'Player').slice(0, 24);
}

export function setOnlineStatus(text, isError = false) {
  const s = $('online-status');
  s.textContent = text;
  s.style.color = isError ? 'var(--bad)' : '';
}

export function setSignedIn(account) {
  show('auth-panel', !account);
  show('account-panel', !!account);
  show('server-panel', !!account);
  show('menu-intro', !account);
  if (account) {
    $('account-email').textContent = account.email || '';
    if (!$('display-name').value) {
      const fallback = (account.email || 'Player').split('@')[0].slice(0, 24);
      $('display-name').value = fallback;
      prefs.set('displayName', fallback);
    }
  } else {
    $('auth-password').value = '';
  }
}

export function renderServers(rooms, info, onJoin) {
  const list = $('server-list');
  list.replaceChildren(...rooms.map((room) => {
    const r = (info && info[room]) || {};
    const st = r.state;
    const mode = st && MODES[st.currentMode];
    const map = st && MAP_BY_ID[st.currentMap];
    const phase = st && st.phase !== 'playing' ? ' (between rounds)' : '';
    return el('button', { class: 'server', onclick: () => { audio.ui(); onJoin(room); } },
      el('span', { class: 'name' }, room),
      el('span', { class: `count${r.players ? ' live' : ''}` }, r.players === undefined ? '...' : `${r.players} online`),
      el('span', { class: 'info' }, mode ? `${mode.name} on ${map ? map.name : '?'}${phase}` : 'Empty - first in picks the mode'));
  }));
}

// ---------------------------------------------------------------------------
// Loadout
// ---------------------------------------------------------------------------
function weaponStats(w) {
  if (w.fireMode === 'melee') return `${w.damage} dmg melee`;
  const dmg = w.pellets ? `${w.damage}x${w.pellets}` : `${w.damage}`;
  const rate = w.fireMode === 'auto' ? `${w.fireRate}/s` : 'semi';
  return `${dmg} dmg · ${w.magSize} rnd · ${rate}`;
}

const loadoutState = {
  specialId: prefs.get('loadout', {}).specialId || SPECIAL_LIST[0].id,
  secondary: prefs.get('loadout', {}).secondary || ['pistol'],
  primary: prefs.get('loadout', {}).primary || ['rifle', 'shotgun'],
  armor: !!prefs.get('loadout', {}).armor,
  forced: null,
  onDeploy: null,
};

function layoutFor(special) {
  return {
    secondaries: special.maxSecondaries || 1,
    primaries: special.maxPrimaries || 2,
  };
}

function pools(special) {
  return {
    secondary: WEAPONS.filter((w) => w.slot === 'secondary' || (special.allowDoubleBarrelSecondary && w.id === 'doublebarrel')),
    primary: WEAPONS.filter((w) => w.slot === 'primary'),
  };
}

function normalizePicks() {
  const special = SPECIALS[loadoutState.specialId];
  const { secondaries, primaries } = layoutFor(special);
  const p = pools(special);
  const fix = (list, pool, n, exclude) => {
    let out = list.filter((id) => pool.some((w) => w.id === id) && !exclude.includes(id));
    out = [...new Set(out)].slice(0, n);
    for (const w of pool) { if (out.length >= n) break; if (!out.includes(w.id) && !exclude.includes(w.id)) out.push(w.id); }
    return out;
  };
  loadoutState.secondary = fix(loadoutState.secondary, p.secondary, secondaries, []);
  loadoutState.primary = fix(loadoutState.primary, p.primary, primaries, loadoutState.secondary);
  if (!special.canSwapPrimaryForArmor) loadoutState.armor = false;
}

function renderLoadout() {
  normalizePicks();
  const special = SPECIALS[loadoutState.specialId];
  const grid = $('special-grid');
  grid.replaceChildren(...SPECIAL_LIST.map((s) => el('button', {
    class: `special-card${s.id === loadoutState.specialId ? ' selected' : ''}`,
    onclick: () => { audio.ui(); loadoutState.specialId = s.id; renderLoadout(); },
  },
  el('span', { class: 'title' }, s.name),
  el('span', { class: 'sub' }, s.subtitle),
  el('ul', {}, ...s.description.map((line) => el('li', {}, line))))));

  const picks = $('weapon-picks');
  picks.replaceChildren();
  if (loadoutState.forced) {
    picks.appendChild(el('div', { class: 'forced-note' },
      el('b', {}, loadoutState.forced.note), ' - your weapons this life: ',
      loadoutState.forced.weapons.map((id) => WEAPON_BY_ID[id].name).join(', ')));
    show('armor-row', false);
    return;
  }

  const { secondaries, primaries } = layoutFor(special);
  const p = pools(special);
  const group = (key, title, pool, n, otherList) => {
    const list = loadoutState[key];
    return el('div', { class: 'pick-group' },
      el('h3', {}, `${title} (${n === 1 ? 'pick 1' : `pick ${n}`})`),
      el('div', { class: 'pick-row' }, ...pool.map((w) => el('button', {
        class: `weapon-card${list.includes(w.id) ? ' selected' : ''}`,
        disabled: otherList.includes(w.id),
        onclick: () => {
          audio.ui();
          if (list.includes(w.id)) { if (n > 1) loadoutState[key] = list.filter((id) => id !== w.id); } else if (n === 1) loadoutState[key] = [w.id];
          else loadoutState[key] = [...list, w.id].slice(-n);
          renderLoadout();
        },
      }, el('div', { class: 'wn' }, w.name), el('div', { class: 'ws' }, weaponStats(w))))));
  };
  picks.appendChild(group('secondary', secondaries > 1 ? 'Secondaries' : 'Secondary', p.secondary, secondaries, loadoutState.primary));
  picks.appendChild(group('primary', primaries > 1 ? 'Primaries' : 'Primary', p.primary, primaries, loadoutState.secondary));

  const canArmor = !!special.canSwapPrimaryForArmor && loadoutState.primary.length > 0;
  show('armor-row', canArmor);
  if (canArmor) {
    const last = WEAPON_BY_ID[loadoutState.primary[loadoutState.primary.length - 1]];
    $('armor-label').textContent = `Trade ${last.name} for ${HEAVY_ARMOR_HP} armor (non-regenerating)`;
    $('armor-check').checked = loadoutState.armor;
  }
}

$('armor-check').addEventListener('change', (e) => { loadoutState.armor = e.target.checked; });

function deploy() {
  if (!isShown('loadout-screen') || !loadoutState.onDeploy) return;
  normalizePicks();
  const special = SPECIALS[loadoutState.specialId];
  let weapons = [...loadoutState.secondary, ...loadoutState.primary];
  let armor = false;
  if (loadoutState.armor && special.canSwapPrimaryForArmor && !loadoutState.forced) {
    weapons = weapons.slice(0, -1);
    armor = true;
  }
  if (loadoutState.forced) weapons = [...loadoutState.forced.weapons];
  prefs.set('loadout', {
    specialId: loadoutState.specialId, secondary: loadoutState.secondary, primary: loadoutState.primary, armor: loadoutState.armor,
  });
  const cb = loadoutState.onDeploy;
  loadoutState.onDeploy = null;
  show('loadout-screen', false);
  cb({ special, weapons, armor });
}

$('deploy-btn').addEventListener('click', deploy);
document.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && isShown('loadout-screen') && !modalOpen()) { e.preventDefault(); deploy(); }
});

/** Opens the loadout picker. onDeploy({ special, weapons, armor }). */
export function openLoadout({ forced = null, onDeploy }) {
  loadoutState.forced = forced;
  loadoutState.onDeploy = onDeploy;
  $('loadout-hint').textContent = forced ? 'This mode picks your weapons - choose a Special' : 'Click a card, then pick your weapons';
  renderLoadout();
  showScreen('loadout-screen');
}

export function currentLoadoutChoice() {
  normalizePicks();
  return { special: SPECIALS[loadoutState.specialId] };
}

// ---------------------------------------------------------------------------
// Scoreboard (shared by hold-Tab overlay, pause menu)
// ---------------------------------------------------------------------------
function scoreTable(rows, { myUid, isAdmin, onBan, showTeamCol = false }) {
  return el('table', { class: 'scores' },
    el('thead', {}, el('tr', {},
      el('th', {}, 'Player'),
      showTeamCol ? el('th', {}, 'Team') : null,
      el('th', { class: 'num' }, 'Score'), el('th', { class: 'num' }, 'K'), el('th', { class: 'num' }, 'D'),
      isAdmin ? el('th', {}, '') : null)),
    el('tbody', {}, ...(rows.length ? rows.map((r) => el('tr', { class: `${r.uid === myUid ? 'me' : ''}${r.alive === false ? ' dead' : ''}` },
      el('td', {}, r.name + (r.uid === myUid ? ' (you)' : '')),
      showTeamCol ? el('td', { style: { color: (TEAM_INFO[r.team] || {}).css || '' } }, (TEAM_INFO[r.team] || {}).name || '') : null,
      el('td', { class: 'num' }, r.score), el('td', { class: 'num' }, r.kills), el('td', { class: 'num' }, r.deaths),
      isAdmin ? el('td', {}, r.uid !== myUid && onBan ? el('button', { class: 'btn danger small', onclick: () => onBan(r.uid, r.name) }, 'Ban') : '') : null))
      : [el('tr', {}, el('td', { colspan: 6, class: 'muted' }, 'No players.'))])));
}

export function playerRows(players) {
  return Object.entries(players || {}).filter(([, p]) => p).map(([uid, p]) => ({
    uid, name: String(p.name || 'Player').slice(0, 24), score: p.score || 0, kills: p.kills || 0, deaths: p.deaths || 0,
    team: p.team || null, alive: p.alive,
  })).sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
}

export function renderScoreboard(container, { players, myUid, modeId, isAdmin, onBan }) {
  const mode = getMode(modeId);
  const rows = playerRows(players);
  container.replaceChildren();
  if (mode.teams || mode.id === 'infection') {
    const teams = mode.teams ? ['red', 'blue'] : ['survivor', 'infected'];
    const totals = teamScores(players);
    teams.forEach((t) => {
      const info = TEAM_INFO[t];
      const members = rows.filter((r) => r.team === t);
      container.appendChild(el('div', { class: 'team-head', style: { color: info.css } },
        el('span', {}, `${info.name} (${members.length})`), el('span', { class: 'ts' }, mode.teams ? totals[t] || 0 : '')));
      container.appendChild(scoreTable(members, { myUid, isAdmin, onBan }));
    });
    const unassigned = rows.filter((r) => !teams.includes(r.team));
    if (unassigned.length) container.appendChild(scoreTable(unassigned, { myUid, isAdmin, onBan }));
  } else {
    container.appendChild(scoreTable(rows, { myUid, isAdmin, onBan }));
  }
}

// ---------------------------------------------------------------------------
// Vote
// ---------------------------------------------------------------------------
export function renderVote({ title, options, votes, myVote, onPick }) {
  $('vote-title').textContent = title;
  const counts = {};
  Object.values(votes || {}).forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
  $('vote-options').replaceChildren(...options.map((o) => el('button', {
    class: `vote-option${myVote === o.id ? ' picked' : ''}`,
    onclick: () => { audio.ui(); onPick(o.id); },
  },
  el('span', { class: 'vn' }, o.name),
  el('span', { class: 'vc' }, counts[o.id] ? `${counts[o.id]} vote${counts[o.id] > 1 ? 's' : ''}` : ''),
  o.description ? el('span', { class: 'vd' }, o.description) : null)));
}

export function setVoteTimer(ms) { $('vote-timer').textContent = `Voting ends in ${formatTime(ms)}`; }

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
export function renderSummary(state, myUid) {
  const w = state.winner;
  let headline = 'Round over';
  if (w && w.type === 'team') headline = `${w.name} win!`;
  else if (w && w.type === 'player') headline = w.id === myUid ? 'You win!' : `${w.name} wins!`;
  $('summary-winner').textContent = headline;
  $('summary-winner').style.color = w && w.type === 'team' && TEAM_INFO[w.id] ? TEAM_INFO[w.id].css : '';
  const reasons = { score_cap: 'Score cap reached.', time_limit: "Time's up.", all_infected: 'Everyone got infected.' };
  const mode = MODES[state.currentMode];
  $('summary-reason').textContent = `${mode ? mode.name : ''} · ${reasons[state.endReason] || 'Round ended.'}`;
  const container = $('summary-table');
  renderScoreboard(container, { players: state.finalScores || {}, myUid, modeId: state.currentMode, isAdmin: false });
}

export function setSummaryNext(ms) { $('summary-next').textContent = `Voting starts in ${formatTime(ms)}`; }

// ---------------------------------------------------------------------------
// Death
// ---------------------------------------------------------------------------
export function showDeath({ killerName, weaponName, headshot, self }) {
  let text = 'You died.';
  if (killerName && !self) text = `Killed by ${killerName}${weaponName ? ` with ${weaponName}` : ''}${headshot ? ' (headshot)' : ''}`;
  else if (self) text = 'You fell to your death.';
  $('death-by').textContent = text;
  show('death-screen', true);
}
export function setDeathTimer(sec) { $('death-timer').textContent = sec > 0 ? `Respawn in ${Math.ceil(sec)}...` : ''; }
export function hideDeath() { show('death-screen', false); }
