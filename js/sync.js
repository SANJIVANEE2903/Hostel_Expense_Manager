/* =====================================================================
   Kharcha Split — sync.js   (VERSION 2: online sync)

   Lets roommates share one group across their own phones using a free
   Firebase project (Firestore database + anonymous login).

   - Turned OFF until you paste your Firebase config into
     js/firebase-config.js (see README.md). Without it, the app works
     100% offline and this file does nothing.
   - Each shared group is one Firestore document: groups/<INVITE CODE>.
   - Every phone keeps its own copy. When anything changes, the copies
     are merged item by item (newest edit wins, deletes are kept), see
     Calc.mergeGroups. So two people can add expenses at the same time,
     even offline, and nothing is lost.
   ===================================================================== */
(function () {
  'use strict';

  const FIREBASE_VERSION = '10.12.2';
  const cfg = window.KS_FIREBASE_CONFIG;

  let fb = null;          // { fs: firestore module, db }
  let ready = null;       // Promise while connecting
  let status = 'off';     // off | connecting | online | offline | error
  let handlers = {};
  const watchers = {};    // code -> unsubscribe function
  const pending = {};     // code -> group waiting to be uploaded
  const timers = {};

  function setStatus(s) {
    if (status === s) return;
    status = s;
    if (handlers.onStatus) handlers.onStatus(s);
  }

  // Group without the per-phone "_local" part
  function strip(g) {
    const c = Object.assign({}, g);
    delete c._local;
    return c;
  }

  // Short fingerprint of a group: used to know if our copy has
  // something the cloud copy does not (then we upload).
  function signature(g) {
    const list = function (arr) {
      return (arr || []).map(function (x) { return x.id + ':' + (x.updatedAt || 0) + ':' + (x.deleted ? 1 : 0); }).sort().join(',');
    };
    return [g.name, g.emoji, g.metaUpdatedAt || 0, list(g.members), list(g.expenses), list(g.settlements), list(g.recurring)].join('|');
  }

  // Load Firebase from Google's CDN only when needed
  function connect() {
    if (ready) return ready;
    setStatus('connecting');
    const base = 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/';
    ready = Promise.all([
      import(base + 'firebase-app.js'),
      import(base + 'firebase-auth.js'),
      import(base + 'firebase-firestore.js')
    ]).then(function (mods) {
      const appMod = mods[0], authMod = mods[1], fs = mods[2];
      const app = appMod.initializeApp(cfg);
      let db;
      try {
        // keeps a copy on the phone so it works offline
        db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
      } catch (e) {
        db = fs.getFirestore(app);
      }
      return authMod.signInAnonymously(authMod.getAuth(app)).then(function () {
        fb = { fs: fs, db: db };
        setStatus(navigator.onLine ? 'online' : 'offline');
        return fb;
      });
    }).catch(function (err) {
      console.error('Sync connect failed', err);
      ready = null;
      setStatus('error');
      throw err;
    });
    return ready;
  }

  function ref(code) { return fb.fs.doc(fb.db, 'groups', code); }

  function write(g) {
    const code = g._local && g._local.syncCode;
    return fb.fs.setDoc(ref(code), {
      json: JSON.stringify(strip(g)),
      v: 2,
      updatedAt: fb.fs.serverTimestamp()
    });
  }

  const Sync = {
    available: function () { return !!(cfg && cfg.apiKey && cfg.projectId); },
    status: function () { return Sync.available() ? status : 'off'; },

    init: function (h) {
      handlers = h || {};
      window.addEventListener('online', function () { if (fb) setStatus('online'); });
      window.addEventListener('offline', function () { if (fb) setStatus('offline'); });
    },

    // Listen for changes made by roommates
    watch: function (g) {
      const code = g._local && g._local.syncCode;
      if (!code || watchers[code] || !Sync.available()) return;
      watchers[code] = function () {}; // placeholder until connected
      connect().then(function () {
        if (!watchers[code]) return; // unwatched while connecting
        watchers[code] = fb.fs.onSnapshot(ref(code), function (snap) {
          if (snap.metadata.hasPendingWrites) return; // our own change echoing back
          if (!snap.exists()) { if (handlers.onMissing) handlers.onMissing(code); return; }
          let remote;
          try { remote = JSON.parse(snap.data().json); } catch (e) { return; }
          const merged = handlers.onRemote ? handlers.onRemote(code, remote) : null;
          // our copy had things the cloud did not: upload the merged copy
          if (merged && signature(merged) !== signature(remote)) Sync.push(merged);
          if (status === 'error') setStatus(navigator.onLine ? 'online' : 'offline');
        }, function (err) {
          console.error('Sync listen error', err);
          setStatus('error');
        });
      }).catch(function () { delete watchers[code]; });
    },

    unwatch: function (code) {
      if (watchers[code]) { watchers[code](); delete watchers[code]; }
    },
    unwatchAll: function () { Object.keys(watchers).forEach(Sync.unwatch); },

    // Upload a group (waits 600 ms so quick edits are sent together)
    push: function (g) {
      const code = g._local && g._local.syncCode;
      if (!code || !Sync.available()) return;
      pending[code] = g;
      clearTimeout(timers[code]);
      timers[code] = setTimeout(function () {
        const grp = pending[code];
        delete pending[code];
        connect().then(function () { return write(grp); }).catch(function (err) {
          console.error('Sync upload failed', err);
          setStatus('error');
        });
      }, 600);
    },

    // Upload a local group for the first time. Resolves with the invite code.
    share: function (g) {
      return connect().then(function () {
        const tryCode = function (n) {
          const code = Calc.inviteCode();
          return fb.fs.getDoc(ref(code)).then(function (snap) {
            if (snap.exists()) { if (n > 4) throw new Error('no free code'); return tryCode(n + 1); }
            g._local.syncCode = code;
            return write(g).then(function () { Sync.watch(g); return code; });
          });
        };
        return tryCode(0);
      });
    },

    // Download a group by invite code. Resolves with the group, or null.
    join: function (code) {
      return connect().then(function () {
        return fb.fs.getDoc(ref(code));
      }).then(function (snap) {
        if (!snap.exists()) return null;
        return JSON.parse(snap.data().json);
      });
    }
  };

  window.Sync = Sync;
})();
