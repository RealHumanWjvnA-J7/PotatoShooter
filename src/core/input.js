// -----------------------------------------------------------------------------
// INPUT - keyboard / mouse state + pointer lock.
// -----------------------------------------------------------------------------
// Mouse movement is accumulated and consumed once per frame by the camera, so
// sensitivity, ADS scaling and invert-Y all live in one place (main.js).
// -----------------------------------------------------------------------------

export function createInput(lockTarget) {
  const down = new Set();
  const mouse = { left: false, right: false };
  let lookDX = 0;
  let lookDY = 0;
  let forcedLock = false; // test harness hook
  const handlers = { keydown: [], keyup: [], mousedown: [], mouseup: [], wheel: [], lockchange: [] };
  const emit = (type, ...args) => handlers[type].forEach((fn) => fn(...args));

  const isLocked = () => forcedLock || document.pointerLockElement === lockTarget;

  const isTyping = (e) => {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  };

  document.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    if (e.code === 'Tab' || (isLocked() && (e.code === 'Space' || e.code.startsWith('Arrow')))) e.preventDefault();
    if (isLocked() && (e.ctrlKey || e.metaKey) && ['KeyW', 'KeyS', 'KeyD', 'KeyR', 'KeyF'].includes(e.code)) e.preventDefault();
    const repeat = down.has(e.code);
    down.add(e.code);
    emit('keydown', e.code, { repeat, event: e });
  });
  document.addEventListener('keyup', (e) => {
    down.delete(e.code);
    emit('keyup', e.code, { event: e });
  });
  window.addEventListener('blur', () => {
    down.clear();
    mouse.left = false; mouse.right = false;
  });

  document.addEventListener('mousemove', (e) => {
    if (!isLocked()) return;
    // Some browsers report a giant spike on the first event after locking.
    if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
    lookDX += e.movementX;
    lookDY += e.movementY;
  });
  document.addEventListener('mousedown', (e) => {
    if (!isLocked()) return;
    if (e.button === 0) mouse.left = true;
    if (e.button === 2) mouse.right = true;
    emit('mousedown', e.button);
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouse.left = false;
    if (e.button === 2) mouse.right = false;
    emit('mouseup', e.button);
  });
  document.addEventListener('wheel', (e) => {
    if (!isLocked()) return;
    emit('wheel', e.deltaY > 0 ? 1 : -1);
  }, { passive: true });
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  document.addEventListener('pointerlockchange', () => {
    if (!isLocked()) { mouse.left = false; mouse.right = false; }
    emit('lockchange', isLocked());
  });

  return {
    isDown: (code) => isLocked() && down.has(code),
    anyDown: (...codes) => isLocked() && codes.some((c) => down.has(c)),
    mouse,
    consumeLook() {
      const out = { dx: lookDX, dy: lookDY };
      lookDX = 0; lookDY = 0;
      return out;
    },
    isLocked,
    requestLock() {
      if (isLocked()) return;
      try {
        const p = lockTarget.requestPointerLock({ unadjustedMovement: true });
        if (p && p.catch) {
          p.catch(() => {
            // unadjustedMovement isn't supported everywhere - retry plain.
            try { const p2 = lockTarget.requestPointerLock(); if (p2 && p2.catch) p2.catch(() => {}); } catch { /* ignore */ }
          });
        }
      } catch { /* ignore */ }
    },
    exitLock() {
      if (forcedLock) { forcedLock = false; emit('lockchange', false); return; }
      if (document.pointerLockElement) document.exitPointerLock();
    },
    on(type, fn) { handlers[type].push(fn); },
    // --- test harness ---
    _forceLock(on) { forcedLock = on; emit('lockchange', isLocked()); },
    _press(code, isDown) {
      if (isDown) { const repeat = down.has(code); down.add(code); emit('keydown', code, { repeat }); } else { down.delete(code); emit('keyup', code, {}); }
    },
    _look(dx, dy) { lookDX += dx; lookDY += dy; },
    _mouse(button, isDown) {
      const key = button === 0 ? 'left' : 'right';
      mouse[key] = isDown;
      emit(isDown ? 'mousedown' : 'mouseup', button);
    },
  };
}
