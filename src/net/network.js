// -----------------------------------------------------------------------------
// NETWORK - accounts, room presence, state sync and game events (Firebase RTDB).
// -----------------------------------------------------------------------------
// Data layout (see database.rules.json):
//   players/$room/$uid   - one node per player, written only by that player
//   events/$room/$push   - short-lived shoot / hit / death events
//   matchState/$room     - round phase machine (matchState.js)
//   banned/$uid, admins/$uid, serverMeta/lastReset
// -----------------------------------------------------------------------------
import { loadFirebase, serverNow } from './firebase.js';

const STATE_SEND_HZ = 15;
const HEARTBEAT_MS = 2000;
const EVENT_TTL_MS = 4000;
const JANITOR_INTERVAL_MS = 30000;
const SERVER_RESET_INTERVAL_MS = 8 * 60 * 60 * 1000;
const SERVER_RESET_CHECK_MS = 60 * 1000;

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with that email.',
  'auth/invalid-email': 'That email address looks invalid.',
  'auth/email-already-in-use': 'An account with that email already exists - try logging in.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
  'auth/network-request-failed': 'Network error - check your connection.',
  'auth/missing-password': 'Enter a password.',
};

export function friendlyAuthError(err) {
  return AUTH_ERRORS[err && err.code] || (err && err.message) || 'Something went wrong.';
}

async function checkAccount(fb, uid) {
  const { D, db } = fb;
  const [banned, admin] = await Promise.all([
    D.get(D.ref(db, `banned/${uid}`)),
    D.get(D.ref(db, `admins/${uid}`)),
  ]);
  return { banned: banned.exists() && banned.val() === true, isAdmin: admin.exists() && admin.val() === true };
}

/** Logs in or signs up. Resolves { uid, email, isAdmin }; throws a readable Error. */
export async function loginOrSignUp(email, password, mode) {
  const fb = await loadFirebase();
  let cred;
  try {
    cred = mode === 'signup'
      ? await fb.A.createUserWithEmailAndPassword(fb.auth, email, password)
      : await fb.A.signInWithEmailAndPassword(fb.auth, email, password);
  } catch (err) {
    throw new Error(friendlyAuthError(err));
  }
  const { banned, isAdmin } = await checkAccount(fb, cred.user.uid);
  if (banned) {
    await fb.A.signOut(fb.auth);
    throw new Error('This account has been suspended.');
  }
  return { uid: cred.user.uid, email: cred.user.email, isAdmin };
}

/** Calls back with { uid, email, isAdmin } for a restored session, or null. */
export async function watchAuthState(callback) {
  let fb;
  try { fb = await loadFirebase(); } catch { callback(null, new Error('offline')); return; }
  fb.A.onAuthStateChanged(fb.auth, async (user) => {
    if (!user) { callback(null); return; }
    try {
      const { banned, isAdmin } = await checkAccount(fb, user.uid);
      if (banned) { await fb.A.signOut(fb.auth); callback(null); return; }
      callback({ uid: user.uid, email: user.email, isAdmin });
    } catch {
      callback(null);
    }
  });
}

export async function logOut() {
  const fb = await loadFirebase();
  return fb.A.signOut(fb.auth);
}

/** Player counts + current mode/map for every room, for the server list. */
export async function fetchRoomInfo(rooms) {
  const fb = await loadFirebase();
  const { D, db } = fb;
  const info = {};
  await Promise.all(rooms.map(async (room) => {
    const [players, state] = await Promise.all([
      D.get(D.ref(db, `players/${room}`)).catch(() => null),
      D.get(D.ref(db, `matchState/${room}`)).catch(() => null),
    ]);
    const now = serverNow();
    const list = players && players.exists() ? Object.values(players.val()) : [];
    info[room] = {
      players: list.filter((p) => !p.updatedAt || now - p.updatedAt < 30000).length,
      state: state && state.exists() ? state.val() : null,
    };
  }));
  return info;
}

/** Admin only - enforced server-side by the database rules. */
export async function banPlayer(uid) {
  const { D, db } = await loadFirebase();
  return D.set(D.ref(db, `banned/${uid}`), true);
}

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Joins a room. Returns a session object once presence is written.
 * @param {object} o
 * @param {string} o.uid
 * @param {string} o.name
 * @param {string} o.room
 * @param {() => object} o.getLocalState  { p:[x,y,z], yaw, pitch, c, l, s, w, hp, tp, team, spec, alive }
 * @param {(evt: object) => void} o.onEvent  every shoot/hit/death event not sent by us
 * @param {(players: object) => void} o.onPlayers  full player map (including us) on every change
 * @param {(up: boolean, everConnected: boolean) => void} [o.onConnection]
 * @param {(reason: string) => void} [o.onKicked]
 */
export async function joinRoom(o) {
  const fb = await loadFirebase();
  const { D, db } = fb;
  const { uid, name, room } = o;
  const meRef = D.ref(db, `players/${room}/${uid}`);
  const eventsRef = D.ref(db, `events/${room}`);
  const unsubs = [];
  const timers = [];
  let left = false;

  const stats = { kills: 0, deaths: 0, score: 0 };
  let lastSent = '';
  let lastSentAt = 0;

  await D.set(meRef, {
    name, p: [0, -500, 0], yaw: 0, pitch: 0, c: 0, l: 0, s: 1, w: 'pistol',
    hp: 150, tp: 0, alive: false, team: null, spec: null,
    kills: 0, deaths: 0, score: 0,
    updatedAt: D.serverTimestamp(),
  });
  D.onDisconnect(meRef).remove();

  // --- connection state -------------------------------------------------------
  let everConnected = false;
  unsubs.push(D.onValue(D.ref(db, '.info/connected'), (snap) => {
    const up = snap.val() === true;
    if (up) {
      everConnected = true;
      // Re-arm presence after a reconnect (onDisconnect fires server-side on drop).
      D.onDisconnect(meRef).remove();
      lastSent = '';
    }
    if (o.onConnection) o.onConnection(up, everConnected);
  }));

  // --- players ---------------------------------------------------------------
  unsubs.push(D.onValue(D.ref(db, `players/${room}`), (snap) => {
    if (o.onPlayers) o.onPlayers(snap.val() || {});
  }));

  // --- events (only ones created after we joined) ----------------------------
  const joinedAt = serverNow() - 1500;
  const eventsQuery = D.query(eventsRef, D.orderByChild('t'), D.startAt(joinedAt));
  const seen = new Set();
  unsubs.push(D.onChildAdded(eventsQuery, (snap) => {
    const evt = snap.val();
    if (!evt || seen.has(snap.key)) return;
    seen.add(snap.key);
    if (seen.size > 2000) seen.clear();
    if (evt.from === uid && evt.type !== 'death') return;
    o.onEvent(evt);
  }));

  // Remove stale events left behind by clients that closed before cleaning up.
  timers.push(setInterval(async () => {
    try {
      const old = D.query(eventsRef, D.orderByChild('t'), D.endAt(serverNow() - 20000), D.limitToFirst(100));
      const snap = await D.get(old);
      const updates = {};
      snap.forEach((child) => { updates[child.key] = null; });
      if (Object.keys(updates).length) await D.update(eventsRef, updates);
    } catch { /* rules not deployed / offline - harmless */ }
  }, JANITOR_INTERVAL_MS));

  function pushEvent(evt) {
    if (left) return;
    const ref = D.push(eventsRef);
    D.set(ref, { ...evt, from: uid, t: D.serverTimestamp() })
      .then(() => setTimeout(() => D.remove(ref).catch(() => {}), EVENT_TTL_MS))
      .catch(() => {});
  }

  // --- ban watch ---------------------------------------------------------------
  unsubs.push(D.onValue(D.ref(db, `banned/${uid}`), (snap) => {
    if (snap.val() === true && o.onKicked) o.onKicked('banned');
  }));

  // --- scheduled 8-hour reset (see docs/FIREBASE_SETUP.md) -------------------
  const resetRef = D.ref(db, 'serverMeta/lastReset');
  let initialReset;
  unsubs.push(D.onValue(resetRef, (snap) => {
    const val = snap.val() || 0;
    // The very first timestamp ever written is an initialisation, not a reset.
    if (initialReset === undefined || !initialReset) { initialReset = val; return; }
    if (val && val !== initialReset && o.onKicked) o.onKicked('reset');
  }));
  timers.push(setInterval(() => {
    D.runTransaction(resetRef, (cur) => {
      const now = serverNow();
      if (!cur || now - cur >= SERVER_RESET_INTERVAL_MS) return now;
      return undefined;
    }).catch(() => {});
  }, SERVER_RESET_CHECK_MS));

  // --- state send loop (on a real timer so background tabs keep reporting) ---
  timers.push(setInterval(() => {
    if (left) return;
    const s = o.getLocalState();
    if (!s) return;
    const payload = {
      p: s.p.map(round2), yaw: round3(s.yaw), pitch: round3(s.pitch),
      c: s.c ? 1 : 0, l: round3(s.l || 0), s: round3(s.s || 1), w: s.w,
      hp: Math.max(0, Math.min(250, Math.round(s.hp))), tp: s.tp || 0,
      alive: !!s.alive, team: s.team || null, spec: s.spec || null,
      kills: stats.kills, deaths: stats.deaths, score: stats.score,
    };
    const key = JSON.stringify(payload);
    const now = Date.now();
    if (key === lastSent && now - lastSentAt < HEARTBEAT_MS) return;
    lastSent = key;
    lastSentAt = now;
    D.update(meRef, { ...payload, updatedAt: D.serverTimestamp() }).catch(() => {});
  }, 1000 / STATE_SEND_HZ));

  return {
    uid,
    stats,
    setStats(patch) { Object.assign(stats, patch); lastSent = ''; },
    setName(newName) { D.update(meRef, { name: newName }).catch(() => {}); },
    sendShot(origin, dir, weaponId) {
      pushEvent({ type: 'shoot', o: [round2(origin.x), round2(origin.y), round2(origin.z)], d: [round3(dir.x), round3(dir.y), round3(dir.z)], w: weaponId });
    },
    sendHit(target, damage, bodyEquivalent, isHeadshot, weaponId) {
      pushEvent({ type: 'hit', fromName: name, target, damage: round2(damage), body: round2(bodyEquivalent), hs: !!isHeadshot, w: weaponId });
    },
    sendDeath({ killer, killerName, weaponId, headshot }) {
      pushEvent({ type: 'death', victim: uid, victimName: name, killer: killer || null, killerName: killerName || null, w: weaponId || null, hs: !!headshot });
    },
    leave() {
      left = true;
      unsubs.forEach((u) => { try { u(); } catch { /* ignore */ } });
      timers.forEach((t) => clearInterval(t));
      D.onDisconnect(meRef).cancel().catch(() => {});
      return D.remove(meRef).catch(() => {});
    },
    db: fb,
  };
}
