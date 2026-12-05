// -----------------------------------------------------------------------------
// FIREBASE - loaded lazily, so solo play works even if Firebase is unreachable
// (offline, blocked network, CDN outage).
// -----------------------------------------------------------------------------
// It's normal for this config to be public: access control is enforced by the
// Realtime Database rules (database.rules.json), not by hiding these values.
// -----------------------------------------------------------------------------

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBPTvko5VgB1Tlo81e_ez_1mvoRhBypjWs',
  authDomain: 'potatoshooter-19fd7.firebaseapp.com',
  databaseURL: 'https://potatoshooter-19fd7-default-rtdb.firebaseio.com',
  projectId: 'potatoshooter-19fd7',
};

const SDK = 'https://www.gstatic.com/firebasejs/10.13.0';
const LOAD_TIMEOUT_MS = 10000;

let promise = null;
let serverOffset = 0;

function withTimeout(p, ms) {
  return Promise.race([
    p,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out loading Firebase')), ms)),
  ]);
}

/** Resolves to { auth, db, A (auth module), D (database module) }. Rejects if unavailable. */
export function loadFirebase() {
  if (!promise) {
    promise = withTimeout((async () => {
      const [appMod, A, D] = await Promise.all([
        import(`${SDK}/firebase-app.js`),
        import(`${SDK}/firebase-auth.js`),
        import(`${SDK}/firebase-database.js`),
      ]);
      const app = appMod.initializeApp(FIREBASE_CONFIG);
      const auth = A.getAuth(app);
      const db = D.getDatabase(app);
      D.onValue(D.ref(db, '.info/serverTimeOffset'), (snap) => { serverOffset = snap.val() || 0; });
      return { auth, db, A, D };
    })(), LOAD_TIMEOUT_MS);
    promise.catch(() => { promise = null; }); // allow a retry later
  }
  return promise;
}

/** Best estimate of the Firebase server clock, in ms. */
export function serverNow() {
  return Date.now() + serverOffset;
}
