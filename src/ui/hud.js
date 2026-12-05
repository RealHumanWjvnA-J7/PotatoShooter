// -----------------------------------------------------------------------------
// HUD - everything drawn over the 3D view while playing.
// -----------------------------------------------------------------------------
import { $, el, show } from './dom.js';

export function createHud() {
  const root = $('hud');
  const hpNum = $('hp-num');
  const hpBar = $('hp-bar');
  const armorBar = $('armor-bar');
  const specialName = $('special-name');
  const ammoCur = $('ammo-cur');
  const ammoMax = $('ammo-max');
  const ammoBox = ammoCur.parentElement;
  const weaponName = $('weapon-name');
  const weaponStatus = $('weapon-status');
  const slots = $('weapon-slots');
  const crosshair = $('crosshair');
  const hitmarker = $('hitmarker');
  const scope = $('scope-overlay');
  const vignette = $('damage-vignette');
  const indicators = $('damage-indicators');
  const killFeed = $('kill-feed');
  const centerMsg = $('center-msg');
  const startLine = $('start-line');
  const toasts = $('toasts');
  const stats = $('stats-overlay');
  const koth = $('koth-status');
  const banner = $('banner');
  const debugConsole = $('debug-console');
  const mb = { root: $('match-bar'), mode: $('mb-mode'), timer: $('mb-timer'), left: $('mb-left'), right: $('mb-right'), sub: $('mb-sub') };

  let lastSlotsKey = '';
  let hitTimer = 0;
  let vignetteLevel = 0;
  const arrows = [];

  return {
    setVisible(on) { show(root, on); },

    setVitals({ hp, maxHp, armor, maxArmor, special }) {
      hpNum.textContent = Math.ceil(hp);
      const f = Math.max(0, Math.min(1, hp / maxHp));
      hpBar.firstElementChild.style.width = `${f * 100}%`;
      hpBar.classList.toggle('low', f <= 0.3);
      hpBar.classList.toggle('mid', f > 0.3 && f <= 0.6);
      show(armorBar, armor > 0);
      if (armor > 0) armorBar.firstElementChild.style.width = `${(armor / maxArmor) * 100}%`;
      specialName.textContent = special || '';
    },

    setWeapon({ name, ammo, mag, status, melee, slots: list }) {
      weaponName.textContent = name || '';
      ammoCur.textContent = melee ? '' : ammo;
      ammoMax.textContent = melee ? '' : mag;
      ammoBox.classList.toggle('melee', !!melee);
      ammoBox.classList.toggle('low', !melee && mag > 0 && ammo <= Math.ceil(mag * 0.25));
      weaponStatus.textContent = status || '';
      const key = list.map((s) => `${s.key}${s.name}${s.active}`).join('|');
      if (key !== lastSlotsKey) {
        lastSlotsKey = key;
        slots.replaceChildren(...list.map((s) => el('span', { class: `slot${s.active ? ' active' : ''}` }, el('b', {}, s.key), s.name)));
      }
    },

    setCrosshair({ gap = 6, hidden = false, scopeOverlay = false }) {
      crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`);
      crosshair.classList.toggle('hidden-ads', hidden);
      scope.style.display = scopeOverlay ? 'block' : 'none';
    },

    setCrosshairColor(color) { document.documentElement.style.setProperty('--crosshair', color); },

    hitmarker(kind = 'body') {
      hitmarker.className = kind === 'head' ? 'head' : kind === 'kill' ? 'kill' : '';
      hitmarker.style.opacity = '1';
      hitTimer = kind === 'kill' ? 0.35 : 0.18;
    },

    damage(amount, angle = null) {
      vignetteLevel = Math.min(1, vignetteLevel + 0.25 + amount / 60);
      if (angle !== null) {
        const a = el('div', { class: 'dmg-arrow' });
        a.style.transform = `rotate(${angle}rad)`;
        indicators.appendChild(a);
        arrows.push({ node: a, life: 1.2 });
      }
    },

    killFeed({ killer, victim, weapon, headshot, mine, killerColor, victimColor }) {
      const line = el('div', { class: `kf${mine ? ' mine' : ''}` },
        el('span', { class: 'k', style: { color: killerColor || '#fff' } }, killer || ''),
        el('span', { class: 'w' }, weapon ? `[${weapon}]` : (killer ? 'killed' : 'died')),
        el('span', { class: 'v', style: { color: victimColor || '#fff' } }, victim),
        headshot ? el('span', { class: 'hs' }, '◎') : null);
      killFeed.appendChild(line);
      setTimeout(() => { line.style.opacity = '0'; }, 5000);
      setTimeout(() => line.remove(), 6000);
      while (killFeed.children.length > 6) killFeed.firstChild.remove();
    },

    clearKillFeed() { killFeed.replaceChildren(); },

    matchBar(info) {
      if (!info) { show(mb.root, false); return; }
      show(mb.root, true);
      mb.mode.textContent = info.mode || '';
      mb.timer.textContent = info.timer || '';
      mb.left.textContent = info.left ? info.left.text : '';
      mb.left.style.color = (info.left && info.left.color) || '';
      mb.right.textContent = info.right ? info.right.text : '';
      mb.right.style.color = (info.right && info.right.color) || '';
      mb.sub.textContent = info.sub || '';
    },

    center(text, ms = 2000, color = '') {
      centerMsg.textContent = text;
      centerMsg.style.color = color;
      centerMsg.style.opacity = '1';
      clearTimeout(this._centerT);
      this._centerT = setTimeout(() => { centerMsg.style.opacity = '0'; }, ms);
    },

    startLine(text) {
      startLine.textContent = text;
      startLine.style.opacity = '1';
      clearTimeout(this._startT);
      this._startT = setTimeout(() => { startLine.style.opacity = '0'; }, 5000);
    },

    toast(text, cls = '', ms = 2500) {
      const t = el('div', { class: `toast ${cls}` }, text);
      toasts.appendChild(t);
      setTimeout(() => { t.style.opacity = '0'; }, ms);
      setTimeout(() => t.remove(), ms + 600);
      while (toasts.children.length > 4) toasts.firstChild.remove();
    },

    koth(status) {
      if (!status) { show(koth, false); return; }
      show(koth, true);
      koth.textContent = status.text;
      koth.className = status.cls || '';
    },

    stats(text) { stats.textContent = text; },

    banner(text) {
      show(banner, !!text);
      if (text) banner.textContent = text;
    },

    log(text, cls = '') {
      console.log(`[potato] ${text}`);
      debugConsole.appendChild(el('div', { class: cls }, `${new Date().toLocaleTimeString()} ${text}`));
      while (debugConsole.children.length > 60) debugConsole.firstChild.remove();
      debugConsole.scrollTop = debugConsole.scrollHeight;
    },
    toggleConsole() { show(debugConsole, debugConsole.classList.contains('hidden')); },

    update(delta) {
      if (hitTimer > 0) {
        hitTimer -= delta;
        if (hitTimer <= 0) hitmarker.style.opacity = '0';
      }
      if (vignetteLevel > 0) {
        vignetteLevel = Math.max(0, vignetteLevel - delta * 1.6);
        vignette.style.opacity = String(vignetteLevel);
      }
      for (let i = arrows.length - 1; i >= 0; i--) {
        arrows[i].life -= delta;
        arrows[i].node.style.opacity = String(Math.min(1, arrows[i].life));
        if (arrows[i].life <= 0) { arrows[i].node.remove(); arrows.splice(i, 1); }
      }
    },

    setLowHealth(level) {
      // Persistent faint vignette when hurt.
      if (level > vignetteLevel) { vignetteLevel = level; vignette.style.opacity = String(level); }
    },
  };
}
