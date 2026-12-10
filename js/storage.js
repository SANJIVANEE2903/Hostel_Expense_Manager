/* =====================================================================
   Kharcha Split — storage.js
   Saves and loads all app data in the browser's localStorage, plus
   JSON backup export / import.
   ===================================================================== */
(function () {
  'use strict';

  const KEY = 'kharcha-split-v1';
  const VERSION = 2;

  function defaultState() {
    return {
      version: VERSION,
      settings: {
        name: '',          // your name (used when creating groups)
        lang: 'en',        // en | hi | mr
        theme: 'auto',     // auto | light | dark
        onboarded: false
      },
      groups: []
    };
  }

  // Make sure every group has all the fields the app expects
  // (also upgrades data saved by older versions).
  function normalizeGroup(g) {
    g.members = g.members || [];
    g.expenses = g.expenses || [];
    g.settlements = g.settlements || [];
    g.recurring = g.recurring || [];
    g.emoji = g.emoji || '🏠';
    g.metaUpdatedAt = g.metaUpdatedAt || 0;
    g._local = g._local || {};
    return g;
  }

  function normalize(s) {
    const d = defaultState();
    s = s && typeof s === 'object' ? s : d;
    s.settings = Object.assign(d.settings, s.settings || {});
    s.groups = Array.isArray(s.groups) ? s.groups.map(normalizeGroup) : [];
    s.version = VERSION;
    return s;
  }

  const Storage = {
    load: function () {
      try {
        const raw = localStorage.getItem(KEY);
        return normalize(raw ? JSON.parse(raw) : null);
      } catch (e) {
        console.warn('Could not read saved data', e);
        return defaultState();
      }
    },

    save: function (state) {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
        return true;
      } catch (e) {
        console.warn('Could not save data', e);
        return false;
      }
    },

    // Download a JSON backup file
    exportFile: function (state) {
      const data = JSON.stringify({ app: 'kharcha-split', exportedAt: new Date().toISOString(), state: state }, null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'kharcha-split-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    },

    // Read a backup file. Returns a Promise with the state, or rejects.
    importFile: function (file) {
      return new Promise(function (resolve, reject) {
        const r = new FileReader();
        r.onload = function () {
          try {
            const obj = JSON.parse(r.result);
            const s = obj && obj.app === 'kharcha-split' ? obj.state : obj;
            if (!s || !Array.isArray(s.groups)) throw new Error('not a backup');
            resolve(normalize(s));
          } catch (e) { reject(e); }
        };
        r.onerror = reject;
        r.readAsText(file);
      });
    },

    normalizeGroup: normalizeGroup,
    defaultState: defaultState
  };

  window.Storage = Storage;
})();
