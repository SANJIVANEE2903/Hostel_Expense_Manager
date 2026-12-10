/* =====================================================================
   Kharcha Split — app.js
   The whole user interface: screens, bottom sheets, actions.

   How it works (short version):
   1. `state` holds all data (groups, members, expenses...). It is saved
      to localStorage after every change by `commit()`.
   2. `ui` holds what is on screen right now (which tab, which group...).
   3. `render()` rebuilds the current screen as HTML from state + ui.
   4. Buttons have data-act="actionName". One click listener finds the
      action in the `actions` object and runs it.
   ===================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
     1. STATE
     ------------------------------------------------------------------ */
  let state = Storage.load();

  const ui = {
    tab: 'groups',          // groups | balances | insights | settings
    view: 'home',           // home | group   (inside the groups tab)
    groupId: null,          // the "current" group
    month: Calc.monthKey(Calc.isoDate()), // month shown in insights
    search: '',
    cat: 'all',             // category filter
    animate: true           // run count-up animations on next render
  };

  const CATS = [
    { id: 'mess', icon: '🍛', color: '#F59E0B' },
    { id: 'wifi', icon: '📶', color: '#3B82F6' },
    { id: 'groceries', icon: '🛒', color: '#22C55E' },
    { id: 'travel', icon: '🛺', color: '#06B6D4' },
    { id: 'rent', icon: '🏠', color: '#8B5CF6' },
    { id: 'electricity', icon: '⚡', color: '#F97316' },
    { id: 'food', icon: '🍕', color: '#EF4444' },
    { id: 'other', icon: '📦', color: '#64748B' }
  ];
  const catById = function (id) { return CATS.find(function (c) { return c.id === id; }) || CATS[7]; };

  const GROUP_EMOJIS = ['🏠', '🛏️', '🍛', '📶', '🎓', '🏖️', '🚆', '🎉', '🏏', '☕'];
  const AVATAR_COLORS = ['#16A34A', '#2563EB', '#DB2777', '#EA580C', '#7C3AED', '#0891B2', '#CA8A04', '#DC2626'];

  /* ------------------------------------------------------------------
     2. SMALL HELPERS
     ------------------------------------------------------------------ */
  const $ = function (sel, el) { return (el || document).querySelector(sel); };
  const $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  // Escape user text before putting it into HTML (prevents broken layout / injection)
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Translate a key into the current language, filling {placeholders}
  function t(key, vars) {
    const lang = state.settings.lang;
    let s = (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }

  const money = Calc.formatINR;
  const now = function () { return Date.now(); };
  const locale = function () {
    return { en: 'en-IN', hi: 'hi-IN-u-nu-latn', mr: 'mr-IN-u-nu-latn' }[state.settings.lang] || 'en-IN';
  };

  function dateLabel(iso) {
    const today = Calc.isoDate();
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (iso === today) return t('today');
    if (iso === Calc.isoDate(y)) return t('yesterday');
    const d = new Date(iso + 'T00:00:00');
    const opts = { day: 'numeric', month: 'short', weekday: 'short' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(locale(), opts);
  }

  function monthLabel(key) {
    const d = new Date(key + '-01T00:00:00');
    return d.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  function colorFor(id) {
    let h = 0; String(id).split('').forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }
  function avatar(m, size) {
    return '<span class="avatar' + (size ? ' ' + size : '') + '" style="--av:' + colorFor(m.id) + '">' + esc(initials(m.name)) + '</span>';
  }

  /* ---------- Group helpers ---------- */
  const alive = function (x) { return x && !x.deleted; };
  const groupsAlive = function () { return state.groups.filter(alive); };
  const getGroup = function (id) { return state.groups.find(function (g) { return g.id === id && alive(g); }); };
  const members = function (g) { return g.members.filter(alive); };
  const member = function (g, id) { return g.members.find(function (m) { return m.id === id; }); };
  const meId = function (g) { return g._local && g._local.meId; };

  function memberName(g, id) {
    if (id === meId(g)) return t('you');
    const m = member(g, id);
    return m ? m.name : '?';
  }
  function realName(g, id) { const m = member(g, id); return m ? m.name : '?'; }
  // "Amit (you)" style name for lists
  function nameWithYou(g, id) {
    const m = member(g, id);
    const n = m ? m.name : '?';
    return id === meId(g) ? n + ' (' + t('youShort') + ')' : n;
  }

  function currentGroup() {
    let g = getGroup(ui.groupId);
    if (!g) { g = groupsAlive()[0]; ui.groupId = g ? g.id : null; }
    return g || null;
  }

  function myBalance(g) {
    const me = meId(g);
    if (!me) return 0;
    return Calc.balances(g)[me] || 0;
  }

  /* ------------------------------------------------------------------
     3. SAVING
     ------------------------------------------------------------------ */
  // Call after every data change. Saves, syncs (if online sync is on)
  // and redraws the screen.
  function commit(g, opts) {
    opts = opts || {};
    if (g && window.Sync && g._local && g._local.syncCode) Sync.push(g);
    if (!Storage.save(state)) toast(t('saveFailed'));
    if (!opts.noRender) render();
  }

  /* ------------------------------------------------------------------
     4. RECURRING EXPENSES
     Creates monthly expenses (Wi-Fi, rent...) that are due.
     The id is "<rule id>-<YYYY-MM>", so the same month is never added
     twice, even when two phones sync.
     ------------------------------------------------------------------ */
  function runRecurring() {
    let added = 0;
    const today = new Date();
    groupsAlive().forEach(function (g) {
      let changed = false;
      g.recurring.filter(alive).forEach(function (r) {
        Calc.dueRecurringMonths(r, today).forEach(function (k) {
          const id = r.id + '-' + k;
          if (!g.expenses.some(function (e) { return e.id === id; })) {
            const shares = recurringShares(g, r);
            if (!shares) return;
            const day = Math.min(r.day, Calc.daysInMonth(k));
            g.expenses.push({
              id: id, amount: r.amount, desc: r.desc, paidBy: r.paidBy, category: r.category,
              date: k + '-' + (day < 10 ? '0' : '') + day, splitType: r.splitType, shares: shares,
              recurringId: r.id, createdAt: now(), updatedAt: now()
            });
            added++;
          }
          r.lastGenerated = k; r.updatedAt = now(); changed = true;
        });
      });
      if (changed) commit(g, { noRender: true });
    });
    return added;
  }

  function recurringShares(g, r) {
    if (r.splitType === 'exact') return Object.assign({}, r.shares);
    const ids = (r.participants || []).filter(function (id) { const m = member(g, id); return m && alive(m); });
    if (!ids.length) return null;
    return Calc.splitEqual(r.amount, ids);
  }

  /* ------------------------------------------------------------------
     5. RENDERING
     ------------------------------------------------------------------ */
  const screen = $('#screen');

  function render() {
    applyTheme();
    document.documentElement.lang = state.settings.lang;
    document.body.classList.toggle('deva', state.settings.lang !== 'en');

    if (!state.settings.onboarded) { screen.innerHTML = viewWelcome(); renderNav(true); return; }

    let html = '';
    if (ui.tab === 'groups') html = ui.view === 'group' && getGroup(ui.groupId) ? viewGroup() : viewHome();
    else if (ui.tab === 'balances') html = viewBalances();
    else if (ui.tab === 'insights') html = viewInsights();
    else html = viewSettings();

    // keep focus in the search box while typing
    const searchFocused = document.activeElement && document.activeElement.id === 'search';
    const caret = searchFocused ? document.activeElement.selectionStart : 0;
    screen.innerHTML = '<div class="screen-inner' + (ui.animate ? ' enter' : '') + '">' + html + '</div>';
    if (searchFocused) { const s = $('#search'); s.focus(); s.setSelectionRange(caret, caret); }

    renderNav(false);
    if (ui.tab === 'insights') drawCharts();
    if (ui.animate) countUp();
    ui.animate = false;
  }

  function renderNav(hidden) {
    const nav = $('#nav');
    nav.classList.toggle('hidden', hidden);
    if (hidden) return;
    const item = function (tab, icon, label) {
      return '<button class="nav-item' + (ui.tab === tab ? ' active' : '') + '" data-act="tab" data-tab="' + tab + '" aria-label="' + esc(label) + '">' +
        icon + '<span>' + esc(label) + '</span></button>';
    };
    nav.innerHTML =
      item('groups', ICONS.groups, t('navGroups')) +
      item('balances', ICONS.scale, t('navBalances')) +
      '<button class="fab" data-act="fab" aria-label="' + esc(t('addExpense')) + '">' + ICONS.plus + '</button>' +
      item('insights', ICONS.chart, t('navInsights')) +
      item('settings', ICONS.gear, t('navSettings'));
  }

  // Animate amounts counting up from 0
  function countUp() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    $$('[data-count]').forEach(function (el) {
      const target = +el.getAttribute('data-count');
      const abs = Math.abs(target);
      if (!abs) return;
      const start = performance.now(), ms = 700;
      (function step(n) {
        const p = Math.min(1, (n - start) / ms), e = 1 - Math.pow(1 - p, 3);
        el.textContent = money(Math.round(abs * e), { noSign: true });
        if (p < 1) requestAnimationFrame(step);
      })(start);
    });
  }

  /* ---------- Shared pieces ---------- */
  function balanceText(v) {
    if (v > 0) return '<span class="pos">' + esc(t('youGetBack')) + '</span>';
    if (v < 0) return '<span class="neg">' + esc(t('youOwe')) + '</span>';
    return '<span class="muted">' + esc(t('settledUp')) + '</span>';
  }

  function emptyState(emoji, title, hint, btn) {
    return '<div class="empty"><div class="empty-emoji">' + emoji + '</div><h3>' + esc(title) + '</h3><p>' + esc(hint) + '</p>' + (btn || '') + '</div>';
  }

  function groupSwitcher() {
    const gs = groupsAlive();
    if (gs.length < 2) return '';
    return '<div class="chips scroll">' + gs.map(function (g) {
      return '<button class="chip' + (g.id === ui.groupId ? ' active' : '') + '" data-act="pickGroup" data-id="' + g.id + '">' + g.emoji + ' ' + esc(g.name) + '</button>';
    }).join('') + '</div>';
  }

  function syncBadge(g) {
    if (!(g._local && g._local.syncCode)) return '';
    return '<span class="badge-sync" title="' + esc(t('syncedOnline')) + '">' + ICONS.cloud + '</span>';
  }

  /* ---------- Welcome (first run) ---------- */
  function viewWelcome() {
    const langs = [['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']];
    return '<div class="welcome">' +
      '<div class="welcome-art"><div class="logo-big">' + LOGO + '</div></div>' +
      '<h1>Kharcha Split</h1>' +
      '<p class="tagline">' + esc(t('tagline')) + '</p>' +
      '<div class="seg" role="radiogroup">' + langs.map(function (l) {
        return '<button class="' + (state.settings.lang === l[0] ? 'active' : '') + '" data-act="setLang" data-lang="' + l[0] + '">' + l[1] + '</button>';
      }).join('') + '</div>' +
      '<label class="field"><span>' + esc(t('yourName')) + '</span><input id="w-name" maxlength="30" autocomplete="name" placeholder="' + esc(t('namePlaceholder')) + '" value="' + esc(state.settings.name) + '"></label>' +
      '<p class="err" id="w-err"></p>' +
      '<button class="btn primary block" data-act="finishWelcome">' + esc(t('getStarted')) + '</button>' +
      '<button class="btn ghost block" data-act="finishWelcome" data-demo="1">' + esc(t('tryDemo')) + '</button>' +
      '</div>';
  }

  /* ---------- Home: list of groups ---------- */
  function viewHome() {
    const gs = groupsAlive();
    let owe = 0, get = 0;
    gs.forEach(function (g) { const b = myBalance(g); if (b < 0) owe += -b; else get += b; });

    let html = '<header class="hero">' +
      '<div class="hero-top"><div><p class="hello">' + esc(t('hello', { name: state.settings.name || '' })) + '</p><h1>' + esc(t('yourGroups')) + '</h1></div>' +
      '<div class="logo-sm">' + LOGO + '</div></div>' +
      '<div class="summary">' +
      '<div class="sum-box"><span>' + esc(t('totalYouGet')) + '</span><strong class="pos" data-count="' + get + '">' + money(get) + '</strong></div>' +
      '<div class="sum-box"><span>' + esc(t('totalYouOwe')) + '</span><strong class="neg" data-count="' + owe + '">' + money(owe) + '</strong></div>' +
      '</div></header>';

    html += '<div class="row-actions">' +
      '<button class="btn soft" data-act="newGroup">' + ICONS.plus + esc(t('newGroup')) + '</button>' +
      '<button class="btn soft" data-act="joinGroup">' + ICONS.link + esc(t('joinGroup')) + '</button></div>';

    if (!gs.length) {
      return html + emptyState('🏠', t('noGroups'), t('noGroupsHint'), '<button class="btn primary" data-act="newGroup">' + esc(t('createFirstGroup')) + '</button>');
    }

    html += '<div class="list">' + gs.map(function (g, i) {
      const b = myBalance(g);
      const n = members(g).length;
      const ne = g.expenses.filter(alive).length;
      return '<button class="card group-card" style="--i:' + i + '" data-act="openGroup" data-id="' + g.id + '">' +
        '<span class="g-emoji">' + g.emoji + '</span>' +
        '<span class="g-main"><strong>' + esc(g.name) + syncBadge(g) + '</strong><small>' + esc(t('membersCount', { n: n })) + ' · ' + esc(t('expensesCount', { n: ne })) + '</small></span>' +
        '<span class="g-bal">' + balanceText(b) + (b ? '<strong class="' + (b > 0 ? 'pos' : 'neg') + '">' + money(Math.abs(b)) + '</strong>' : '') + '</span>' +
        '</button>';
    }).join('') + '</div>';
    return html;
  }

  /* ---------- Group detail: expenses list ---------- */
  function viewGroup() {
    const g = getGroup(ui.groupId);
    const me = meId(g);
    const b = myBalance(g);
    const ms = Calc.monthStats(g, Calc.monthKey(Calc.isoDate()));
    const mem = members(g);

    let html = '<div class="topbar">' +
      '<button class="icon-btn" data-act="back" aria-label="' + esc(t('back')) + '">' + ICONS.back + '</button>' +
      '<h2 class="tb-title"><span>' + g.emoji + '</span> ' + esc(g.name) + syncBadge(g) + '</h2>' +
      '<button class="icon-btn" data-act="editGroup" aria-label="' + esc(t('groupSettings')) + '">' + ICONS.dots + '</button></div>';

    html += '<section class="card balance-card">' +
      '<div><p class="label">' + (me ? balanceText(b) : esc(t('pickYourself'))) + '</p>' +
      '<p class="big ' + (b > 0 ? 'pos' : b < 0 ? 'neg' : '') + '" data-count="' + Math.abs(b) + '">' + money(Math.abs(b)) + '</p>' +
      '<p class="sub">' + esc(t('spentThisMonth', { amt: money(ms.total) })) + '</p></div>' +
      '<div class="avatars" data-act="editGroup">' + mem.slice(0, 5).map(function (m) { return avatar(m); }).join('') +
      (mem.length > 5 ? '<span class="avatar more">+' + (mem.length - 5) + '</span>' : '') + '</div>' +
      '</section>';

    html += '<div class="quick">' +
      '<button data-act="tab" data-tab="balances">' + ICONS.scale + '<span>' + esc(t('settleUp')) + '</span></button>' +
      '<button data-act="tab" data-tab="insights">' + ICONS.chart + '<span>' + esc(t('navInsights')) + '</span></button>' +
      '<button data-act="shareGroup">' + ICONS.cloud + '<span>' + esc(t('invite')) + '</span></button>' +
      '<button data-act="shareSummary">' + ICONS.share + '<span>' + esc(t('share')) + '</span></button></div>';

    if (!mem.length) return html + emptyState('👥', t('noMembers'), t('noMembersHint'), '<button class="btn primary" data-act="addMember">' + esc(t('addMember')) + '</button>');

    html += '<div class="search"><span>' + ICONS.search + '</span><input id="search" type="search" placeholder="' + esc(t('searchExpenses')) + '" value="' + esc(ui.search) + '"></div>';
    html += '<div class="chips scroll">' +
      '<button class="chip' + (ui.cat === 'all' ? ' active' : '') + '" data-act="filterCat" data-cat="all">' + esc(t('all')) + '</button>' +
      CATS.map(function (c) {
        return '<button class="chip' + (ui.cat === c.id ? ' active' : '') + '" data-act="filterCat" data-cat="' + c.id + '">' + c.icon + ' ' + esc(t('cat_' + c.id)) + '</button>';
      }).join('') + '</div>';

    // Build list of expenses (and settlements when no filter is active)
    const q = ui.search.trim().toLowerCase();
    let items = g.expenses.filter(alive).filter(function (e) {
      if (ui.cat !== 'all' && e.category !== ui.cat) return false;
      if (q && (e.desc + ' ' + t('cat_' + e.category) + ' ' + memberName(g, e.paidBy)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).map(function (e) { return { kind: 'e', date: e.date, at: e.createdAt || 0, x: e }; });
    if (ui.cat === 'all' && !q) {
      items = items.concat(g.settlements.filter(alive).map(function (s) { return { kind: 's', date: s.date, at: s.createdAt || 0, x: s }; }));
    }
    items.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.at - a.at; });

    if (!g.expenses.filter(alive).length) {
      return html + emptyState('🍛', t('noExpenses'), t('noExpensesHint'), '<button class="btn primary" data-act="fab">' + esc(t('addExpense')) + '</button>');
    }
    if (!items.length) return html + emptyState('🔍', t('noResults'), t('noResultsHint'));

    let lastDate = '', i = 0;
    html += '<div class="timeline">';
    items.forEach(function (it) {
      if (it.date !== lastDate) { html += '<h4 class="date-head">' + esc(dateLabel(it.date)) + '</h4>'; lastDate = it.date; }
      html += it.kind === 'e' ? expenseRow(g, it.x, i++) : settlementRow(g, it.x, i++);
    });
    return html + '</div>';
  }

  function expenseRow(g, e, i) {
    const c = catById(e.category);
    const me = meId(g);
    const myShare = (e.shares && e.shares[me]) || 0;
    let right;
    if (!me || (e.paidBy !== me && !myShare)) right = '<small class="muted">' + esc(t('notInvolved')) + '</small>';
    else if (e.paidBy === me) {
      const lent = e.amount - myShare;
      right = lent > 0 ? '<small class="pos">' + esc(t('youLent')) + '</small><strong class="pos">' + money(lent) + '</strong>' : '<small class="muted">' + esc(t('yourExpense')) + '</small>';
    } else right = '<small class="neg">' + esc(t('youBorrowed')) + '</small><strong class="neg">' + money(myShare) + '</strong>';

    return '<button class="row" style="--i:' + i + '" data-act="editExpense" data-id="' + e.id + '">' +
      '<span class="cat-tile" style="--c:' + c.color + '">' + c.icon + '</span>' +
      '<span class="row-main"><strong>' + esc(e.desc || t('cat_' + e.category)) + (e.recurringId ? ' <span class="tag">🔁</span>' : '') + '</strong>' +
      '<small>' + esc(e.paidBy === meId(g) ? t('youPaidAmt', { amt: money(e.amount) }) : t('paidByAmt', { name: realName(g, e.paidBy), amt: money(e.amount) })) + '</small></span>' +
      '<span class="row-right">' + right + '</span></button>';
  }

  function settlementRow(g, s, i) {
    return '<div class="row settle-row" style="--i:' + i + '">' +
      '<span class="cat-tile" style="--c:#16A34A">✅</span>' +
      '<span class="row-main"><strong>' + esc(t('paidTo', { from: realName(g, s.from), to: realName(g, s.to) })) + '</strong>' +
      '<small>' + esc(t('settlement')) + '</small></span>' +
      '<span class="row-right"><strong>' + money(s.amount) + '</strong></span></div>';
  }

  /* ---------- Balances & settle up ---------- */
  function viewBalances() {
    const g = currentGroup();
    let html = '<div class="page-head"><h1>' + esc(t('navBalances')) + '</h1></div>' + groupSwitcher();
    if (!g) return html + emptyState('⚖️', t('noGroups'), t('noGroupsHint'), '<button class="btn primary" data-act="newGroup">' + esc(t('createFirstGroup')) + '</button>');

    const bal = Calc.balances(g);
    const mem = members(g);
    // also show deleted members who still have a balance (should not happen, but be safe)
    const ids = Object.keys(bal).filter(function (id) { return bal[id] !== 0 || (member(g, id) && alive(member(g, id))); });
    const max = Math.max.apply(null, ids.map(function (id) { return Math.abs(bal[id]); }).concat([1]));

    html += '<h3 class="section-title">' + esc(t('memberBalances')) + ' · ' + g.emoji + ' ' + esc(g.name) + '</h3>';
    if (!mem.length) return html + emptyState('👥', t('noMembers'), t('noMembersHint'));

    html += '<div class="card pad">' + ids.sort(function (a, b) { return bal[b] - bal[a]; }).map(function (id) {
      const m = member(g, id) || { id: id, name: '?' };
      const v = bal[id];
      return '<div class="bal-row">' + avatar(m) +
        '<div class="bal-main"><div class="bal-top"><strong>' + esc(nameWithYou(g, id)) + '</strong>' +
        '<span class="' + (v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted') + '">' + (v > 0 ? esc(t('getsBack')) + ' ' + money(v) : v < 0 ? esc(t('owes')) + ' ' + money(-v) : esc(t('settledUp'))) + '</span></div>' +
        '<div class="bal-bar"><i class="' + (v >= 0 ? 'pos-bg' : 'neg-bg') + '" style="width:' + (Math.abs(v) / max * 100).toFixed(1) + '%"></i></div></div></div>';
    }).join('') + '</div>';

    const pays = Calc.simplify(bal);
    html += '<h3 class="section-title">' + esc(t('whoOwesWhom')) + '</h3>';
    if (!pays.length) {
      html += emptyState('🎉', t('allSettled'), t('allSettledHint'));
    } else {
      html += '<p class="hint">' + esc(t('simplifiedHint', { n: pays.length })) + '</p>';
      html += pays.map(function (p, i) {
        const from = member(g, p.from) || { id: p.from, name: '?' };
        const to = member(g, p.to) || { id: p.to, name: '?' };
        const hasUpi = to.upi && Calc.isValidUpi(to.upi);
        const key = p.from + '|' + p.to + '|' + p.amount;
        return '<div class="card settle-card" style="--i:' + i + '">' +
          '<div class="settle-people">' + avatar(from) + '<span class="arrow">' + ICONS.arrow + '</span>' + avatar(to) +
          '<p>' + esc(t('owesSentence', { from: memberName(g, p.from), to: memberName(g, p.to) })) + '</p>' +
          '<strong class="settle-amt">' + money(p.amount) + '</strong></div>' +
          '<div class="settle-actions">' +
          '<button class="btn primary sm" data-act="payUpi" data-k="' + key + '"' + (hasUpi ? '' : ' disabled title="' + esc(t('noUpi')) + '"') + '>' + ICONS.upi + esc(t('payUpi')) + '</button>' +
          '<button class="btn soft sm" data-act="remind" data-k="' + key + '">' + ICONS.whatsapp + esc(t('remind')) + '</button>' +
          (hasUpi ? '<button class="btn soft sm icon-only" data-act="copyUpi" data-upi="' + esc(to.upi) + '" aria-label="' + esc(t('copyUpi')) + '">' + ICONS.copy + '</button>' : '') +
          '<button class="btn outline sm" data-act="markPaid" data-k="' + key + '">' + ICONS.check + esc(t('markPaid')) + '</button>' +
          '</div>' + (hasUpi ? '' : '<p class="tiny muted">' + esc(t('noUpiHint', { name: to.name })) + '</p>') +
          '</div>';
      }).join('');
    }

    const hist = g.settlements.filter(alive).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    if (hist.length) {
      html += '<h3 class="section-title">' + esc(t('settlementHistory')) + '</h3><div class="card">' + hist.map(function (s) {
        return '<div class="hist-row"><div><strong>' + esc(t('paidTo', { from: realName(g, s.from), to: realName(g, s.to) })) + '</strong>' +
          '<small>' + esc(dateLabel(s.date)) + '</small></div><span>' + money(s.amount) + '</span>' +
          '<button class="icon-btn sm" data-act="deleteSettlement" data-id="' + s.id + '" aria-label="' + esc(t('delete')) + '">' + ICONS.trash + '</button></div>';
      }).join('') + '</div>';
    }
    return html;
  }

  /* ---------- Insights ---------- */
  function viewInsights() {
    const g = currentGroup();
    let html = '<div class="page-head"><h1>' + esc(t('navInsights')) + '</h1></div>' + groupSwitcher();
    if (!g) return html + emptyState('📊', t('noGroups'), t('noGroupsHint'));

    const st = Calc.monthStats(g, ui.month);
    const isCurrent = ui.month >= Calc.monthKey(Calc.isoDate());
    html += '<div class="month-nav">' +
      '<button class="icon-btn" data-act="month" data-d="-1" aria-label="' + esc(t('prevMonth')) + '">' + ICONS.back + '</button>' +
      '<strong>' + esc(monthLabel(ui.month)) + '</strong>' +
      '<button class="icon-btn flip" data-act="month" data-d="1"' + (isCurrent ? ' disabled' : '') + ' aria-label="' + esc(t('nextMonth')) + '">' + ICONS.back + '</button></div>';

    const n = members(g).length || 1;
    html += '<section class="card stat-card">' +
      '<div><span>' + esc(t('totalSpent')) + '</span><strong class="big" data-count="' + st.total + '">' + money(st.total) + '</strong></div>' +
      '<div class="stat-mini"><div><span>' + esc(t('expensesWord')) + '</span><b>' + st.count + '</b></div>' +
      '<div><span>' + esc(t('perPerson')) + '</span><b>' + money(Math.round(st.total / n)) + '</b></div></div></section>';

    if (!st.count) return html + emptyState('📭', t('noDataMonth'), t('noDataMonthHint'));

    const cats = CATS.filter(function (c) { return st.byCat[c.id]; }).sort(function (a, b) { return st.byCat[b.id] - st.byCat[a.id]; });
    html += '<section class="card pad"><h3 class="card-title">' + esc(t('byCategory')) + '</h3>' +
      '<canvas id="donut" class="chart" role="img" aria-label="' + esc(t('byCategory')) + '"></canvas>' +
      '<div class="legend">' + cats.map(function (c) {
        const pct = Math.round(st.byCat[c.id] / st.total * 100);
        return '<div class="leg"><i style="background:' + c.color + '"></i><span>' + c.icon + ' ' + esc(t('cat_' + c.id)) + '</span><b>' + money(st.byCat[c.id]) + '</b><small>' + pct + '%</small></div>';
      }).join('') + '</div></section>';

    html += '<section class="card pad"><h3 class="card-title">' + esc(t('byPerson')) + '</h3><p class="hint">' + esc(t('byPersonHint')) + '</p>' +
      '<canvas id="bars" class="chart" role="img" aria-label="' + esc(t('byPerson')) + '"></canvas></section>';

    html += '<button class="btn soft block" data-act="shareSummary">' + ICONS.share + esc(t('shareSummary')) + '</button>';
    return html;
  }

  function drawCharts() {
    const g = currentGroup();
    if (!g) return;
    const st = Calc.monthStats(g, ui.month);
    const d = $('#donut'), b = $('#bars');
    if (d) {
      const items = CATS.filter(function (c) { return st.byCat[c.id]; })
        .sort(function (a, b) { return st.byCat[b.id] - st.byCat[a.id]; })
        .map(function (c) { return { value: st.byCat[c.id], color: c.color }; });
      Charts.donut(d, items, money(st.total), t('expensesCount', { n: st.count }));
    }
    if (b) {
      const ids = Object.keys(st.byPerson).sort(function (x, y) { return st.byPerson[y] - st.byPerson[x]; });
      Charts.bars(b, ids.map(function (id) {
        return { label: nameWithYou(g, id), value: st.byPerson[id], valueText: money(st.byPerson[id]), color: colorFor(id) };
      }));
    }
  }

  /* ---------- Settings ---------- */
  function viewSettings() {
    const s = state.settings;
    const seg = function (act, key, opts) {
      return '<div class="seg">' + opts.map(function (o) {
        return '<button class="' + (s[key] === o[0] ? 'active' : '') + '" data-act="' + act + '" data-v="' + o[0] + '">' + esc(o[1]) + '</button>';
      }).join('') + '</div>';
    };
    const syncOn = window.Sync && Sync.available();
    const syncStatus = !syncOn ? t('syncNotSetUp') : t('sync_' + Sync.status());

    return '<div class="page-head"><h1>' + esc(t('navSettings')) + '</h1></div>' +
      '<section class="card pad settings">' +
      '<label class="field"><span>' + esc(t('yourName')) + '</span><input id="set-name" maxlength="30" value="' + esc(s.name) + '"></label>' +
      '<div class="field"><span>' + esc(t('language')) + '</span>' + seg('setLang2', 'lang', [['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']]) + '</div>' +
      '<div class="field"><span>' + esc(t('theme')) + '</span>' + seg('setTheme', 'theme', [['auto', t('themeAuto')], ['light', t('themeLight')], ['dark', t('themeDark')]]) + '</div>' +
      '</section>' +

      '<h3 class="section-title">' + esc(t('onlineSync')) + '</h3>' +
      '<section class="card pad">' +
      '<div class="sync-status"><span class="dot ' + (syncOn ? Sync.status() : 'off') + '"></span><div><strong>' + esc(syncStatus) + '</strong>' +
      '<small>' + esc(syncOn ? t('syncOnHint') : t('syncOffHint')) + '</small></div></div>' +
      '</section>' +

      '<h3 class="section-title">' + esc(t('yourData')) + '</h3>' +
      '<section class="card list-menu">' +
      '<button data-act="exportData">' + ICONS.download + '<span>' + esc(t('exportBackup')) + '</span></button>' +
      '<button data-act="importData">' + ICONS.upload + '<span>' + esc(t('importBackup')) + '</span></button>' +
      '<button data-act="installApp" id="install-btn"' + (deferredInstall ? '' : ' hidden') + '>' + ICONS.phone + '<span>' + esc(t('installApp')) + '</span></button>' +
      '<button class="danger" data-act="resetData">' + ICONS.trash + '<span>' + esc(t('resetAll')) + '</span></button>' +
      '</section>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden>' +
      '<p class="about">Kharcha Split v2.0 · ' + esc(t('madeFor')) + '</p>';
  }

  /* ------------------------------------------------------------------
     6. BOTTOM SHEETS (forms that slide up from the bottom)
     ------------------------------------------------------------------ */
  const sheetRoot = $('#sheet-root');
  let sheetOpen = false;
  let ignorePop = false; // set when we call history.back() ourselves

  function openSheet(title, body, foot, onMount) {
    const wasOpen = sheetOpen;
    sheetRoot.innerHTML =
      '<div class="sheet-wrap"><div class="sheet-backdrop" data-act="closeSheet"></div>' +
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="sheet-handle"></div>' +
      '<div class="sheet-head"><h2>' + esc(title) + '</h2><button class="icon-btn" data-act="closeSheet" aria-label="' + esc(t('close')) + '">' + ICONS.close + '</button></div>' +
      '<div class="sheet-body">' + body + '</div>' + (foot ? '<div class="sheet-foot">' + foot + '</div>' : '') +
      '</div></div>';
    const wrap = sheetRoot.firstChild;
    requestAnimationFrame(function () { wrap.classList.add('open'); });
    if (!wasOpen) history.pushState({ sheet: true }, '');
    sheetOpen = true;
    document.body.classList.add('no-scroll');
    if (onMount) onMount(wrap);
  }

  function closeSheet(fromPop) {
    if (!sheetOpen) return;
    sheetOpen = false;
    const wrap = sheetRoot.firstChild;
    if (wrap) {
      wrap.classList.remove('open');
      setTimeout(function () { if (!sheetOpen) sheetRoot.innerHTML = ''; }, 260);
    }
    document.body.classList.remove('no-scroll');
    if (!fromPop && history.state && history.state.sheet) { ignorePop = true; history.back(); }
  }

  function fieldErr(id, msg) {
    const el = $('#' + id);
    if (el) { el.textContent = msg || ''; el.classList.toggle('show', !!msg); }
    return !msg;
  }

  /* ---------- Expense form ---------- */
  function expenseSheet(g, existing) {
    const mem = members(g);
    const me = meId(g);
    const e = existing;
    // form state
    const f = {
      amount: e ? String(e.amount / 100) : '',
      desc: e ? e.desc : '',
      category: e ? e.category : 'mess',
      paidBy: e ? e.paidBy : (me && member(g, me) && alive(member(g, me)) ? me : (mem[0] && mem[0].id)),
      date: e ? e.date : Calc.isoDate(),
      splitType: e ? (e.splitType || 'selected') : 'equal',
      selected: e ? Object.keys(e.shares).filter(function (id) { return e.shares[id] > 0; }) : mem.map(function (m) { return m.id; }),
      exact: {},
      repeat: false
    };
    if (e) Object.keys(e.shares).forEach(function (id) { f.exact[id] = String(e.shares[id] / 100); });
    // people in an old expense who were removed from the group still show here
    const people = mem.slice();
    if (e) Object.keys(e.shares).concat([e.paidBy]).forEach(function (id) {
      if (!people.some(function (m) { return m.id === id; }) && member(g, id)) people.push(member(g, id));
    });

    const rec = e && e.recurringId ? g.recurring.find(function (r) { return r.id === e.recurringId && alive(r); }) : null;

    const body =
      '<div class="amount-input"><span>₹</span><input id="x-amount" inputmode="decimal" placeholder="0" value="' + esc(f.amount) + '" autocomplete="off" aria-label="' + esc(t('amount')) + '"></div>' +
      '<p class="err center" id="x-amount-err"></p>' +
      '<label class="field"><span>' + esc(t('description')) + '</span><input id="x-desc" maxlength="60" placeholder="' + esc(t('descPlaceholder')) + '" value="' + esc(f.desc) + '"></label>' +
      '<div class="field"><span>' + esc(t('category')) + '</span><div class="cat-grid">' + CATS.map(function (c) {
        return '<button type="button" class="cat-opt' + (f.category === c.id ? ' active' : '') + '" data-cat="' + c.id + '" style="--c:' + c.color + '"><span>' + c.icon + '</span><small>' + esc(t('cat_' + c.id)) + '</small></button>';
      }).join('') + '</div></div>' +
      '<div class="field"><span>' + esc(t('paidBy')) + '</span><div class="chips wrap" id="x-paid">' + people.map(function (m) {
        return '<button type="button" class="chip person' + (f.paidBy === m.id ? ' active' : '') + '" data-id="' + m.id + '">' + avatar(m, 'xs') + esc(nameWithYou(g, m.id)) + '</button>';
      }).join('') + '</div></div>' +
      '<label class="field"><span>' + esc(t('date')) + '</span><input id="x-date" type="date" value="' + f.date + '" max="' + Calc.isoDate() + '"></label>' +
      '<div class="field"><span>' + esc(t('splitHow')) + '</span><div class="seg" id="x-split">' +
      [['equal', t('splitEqual')], ['selected', t('splitSelected')], ['exact', t('splitExact')]].map(function (o) {
        return '<button type="button" class="' + (f.splitType === o[0] ? 'active' : '') + '" data-v="' + o[0] + '">' + esc(o[1]) + '</button>';
      }).join('') + '</div></div>' +
      '<div id="x-split-body"></div><p class="err" id="x-split-err"></p>' +
      (!e ? '<label class="toggle-row"><span><strong>' + esc(t('repeatMonthly')) + '</strong><small>' + esc(t('repeatHint')) + '</small></span><input type="checkbox" id="x-repeat"><i></i></label>' : '') +
      (rec ? '<div class="note">🔁 ' + esc(t('isRecurring')) + ' <button type="button" class="link" data-act="stopRecurring" data-id="' + rec.id + '">' + esc(t('stopRepeating')) + '</button></div>' : '');

    const foot = (e ? '<button class="btn danger-soft" data-act="deleteExpense" data-id="' + e.id + '">' + ICONS.trash + '</button>' : '') +
      '<button class="btn primary grow" id="x-save">' + esc(e ? t('saveChanges') : t('addExpense')) + '</button>';

    openSheet(e ? t('editExpense') : t('addExpense'), body, foot, function (wrap) {
      const amountEl = $('#x-amount', wrap);
      const currentAmount = function () { return Calc.toPaise(amountEl.value || '0'); };

      function renderSplit() {
        const total = currentAmount();
        let html = '';
        if (f.splitType === 'equal') {
          const ids = people.filter(function (m) { return alive(m); }).map(function (m) { return m.id; });
          const each = ids.length && total > 0 ? Calc.splitEqual(total, ids)[ids[ids.length - 1]] : 0;
          html = '<p class="hint">' + esc(t('equalHint', { n: ids.length, amt: money(each) })) + '</p>';
        } else if (f.splitType === 'selected') {
          const each = f.selected.length && total > 0 ? Calc.splitEqual(total, f.selected)[f.selected[f.selected.length - 1]] : 0;
          html = '<div class="check-list">' + people.map(function (m) {
            const on = f.selected.indexOf(m.id) >= 0;
            return '<label class="check-row"><input type="checkbox" data-sel="' + m.id + '"' + (on ? ' checked' : '') + '>' + avatar(m, 'xs') + '<span>' + esc(nameWithYou(g, m.id)) + '</span><b>' + (on && total > 0 ? money(each) : '') + '</b></label>';
          }).join('') + '</div>';
        } else {
          let sum = 0;
          people.forEach(function (m) { sum += Calc.toPaise(f.exact[m.id] || '0') || 0; });
          const left = total - sum;
          html = '<div class="check-list">' + people.map(function (m) {
            return '<label class="check-row">' + avatar(m, 'xs') + '<span>' + esc(nameWithYou(g, m.id)) + '</span>' +
              '<span class="mini-amt">₹<input inputmode="decimal" data-exact="' + m.id + '" value="' + esc(f.exact[m.id] || '') + '" placeholder="0"></span></label>';
          }).join('') + '</div><p class="remaining ' + (left === 0 ? 'ok' : 'bad') + '" id="x-left">' +
            esc(left === 0 ? t('splitMatches') : left > 0 ? t('leftToSplit', { amt: money(left) }) : t('overSplit', { amt: money(-left) })) + '</p>';
        }
        $('#x-split-body', wrap).innerHTML = html;
      }

      function updateRemaining() {
        if (f.splitType !== 'exact') return renderSplit();
        let sum = 0;
        people.forEach(function (m) { sum += Calc.toPaise(f.exact[m.id] || '0') || 0; });
        const left = currentAmount() - sum;
        const el = $('#x-left', wrap);
        el.className = 'remaining ' + (left === 0 ? 'ok' : 'bad');
        el.textContent = left === 0 ? t('splitMatches') : left > 0 ? t('leftToSplit', { amt: money(left) }) : t('overSplit', { amt: money(-left) });
      }

      renderSplit();
      if (!e) setTimeout(function () { amountEl.focus(); }, 300);

      amountEl.addEventListener('input', function () {
        amountEl.value = amountEl.value.replace(/[^0-9.,]/g, '');
        fieldErr('x-amount-err', '');
        updateRemaining();
      });
      wrap.addEventListener('click', function (ev) {
        const cat = ev.target.closest('.cat-opt');
        if (cat) {
          f.category = cat.dataset.cat;
          $$('.cat-opt', wrap).forEach(function (b) { b.classList.toggle('active', b === cat); });
        }
        const pb = ev.target.closest('#x-paid .chip');
        if (pb) {
          f.paidBy = pb.dataset.id;
          $$('#x-paid .chip', wrap).forEach(function (b) { b.classList.toggle('active', b === pb); });
        }
        const sp = ev.target.closest('#x-split button');
        if (sp) {
          f.splitType = sp.dataset.v;
          if (f.splitType === 'exact' && !Object.keys(f.exact).length && currentAmount() > 0) {
            const ids = people.filter(alive).map(function (m) { return m.id; });
            const sh = Calc.splitEqual(currentAmount(), ids);
            ids.forEach(function (id) { f.exact[id] = String(sh[id] / 100); });
          }
          $$('#x-split button', wrap).forEach(function (b) { b.classList.toggle('active', b === sp); });
          fieldErr('x-split-err', '');
          renderSplit();
        }
      });
      wrap.addEventListener('change', function (ev) {
        const id = ev.target.dataset.sel;
        if (id) {
          if (ev.target.checked) { if (f.selected.indexOf(id) < 0) f.selected.push(id); }
          else f.selected = f.selected.filter(function (x) { return x !== id; });
          // keep the original order of people
          f.selected = people.map(function (m) { return m.id; }).filter(function (x) { return f.selected.indexOf(x) >= 0; });
          fieldErr('x-split-err', '');
          renderSplit();
        }
      });
      wrap.addEventListener('input', function (ev) {
        const id = ev.target.dataset.exact;
        if (id) {
          ev.target.value = ev.target.value.replace(/[^0-9.]/g, '');
          f.exact[id] = ev.target.value;
          fieldErr('x-split-err', '');
          updateRemaining();
        }
      });

      $('#x-save', wrap).addEventListener('click', function () {
        const total = currentAmount();
        let ok = true;
        if (!amountEl.value.trim() || isNaN(total) || total <= 0) ok = fieldErr('x-amount-err', t('errAmount'));
        else if (total > 100000000) ok = fieldErr('x-amount-err', t('errAmountBig'));
        if (!f.paidBy) ok = false;

        let shares = null;
        if (ok) {
          if (f.splitType === 'equal') {
            shares = Calc.splitEqual(total, people.filter(alive).map(function (m) { return m.id; }));
          } else if (f.splitType === 'selected') {
            if (!f.selected.length) ok = fieldErr('x-split-err', t('errSelectSomeone'));
            else shares = Calc.splitEqual(total, f.selected);
          } else {
            shares = {};
            let sum = 0, bad = false;
            people.forEach(function (m) {
              const v = Calc.toPaise(f.exact[m.id] || '0');
              if (isNaN(v) || v < 0) bad = true;
              else if (v > 0) { shares[m.id] = v; sum += v; }
            });
            if (bad) ok = fieldErr('x-split-err', t('errExactInvalid'));
            else if (sum !== total) ok = fieldErr('x-split-err', t('errExactMismatch', { total: money(total), sum: money(sum) }));
          }
        }
        if (!ok) { wrap.querySelector('.sheet').classList.add('shake'); setTimeout(function () { wrap.querySelector('.sheet').classList.remove('shake'); }, 400); return; }

        const date = $('#x-date', wrap).value || Calc.isoDate();
        const desc = $('#x-desc', wrap).value.trim();
        const ts = now();
        if (e) {
          Object.assign(e, { amount: total, desc: desc, category: f.category, paidBy: f.paidBy, date: date, splitType: f.splitType, shares: shares, updatedAt: ts });
          closeSheet(); commit(g); toast(t('expenseUpdated'));
          return;
        }
        const repeat = $('#x-repeat', wrap) && $('#x-repeat', wrap).checked;
        let id = Calc.uid(), recurringId;
        if (repeat) {
          const r = {
            id: Calc.uid(), amount: total, desc: desc, paidBy: f.paidBy, category: f.category, splitType: f.splitType,
            participants: f.splitType === 'exact' ? Object.keys(shares) : (f.splitType === 'equal' ? people.filter(alive).map(function (m) { return m.id; }) : f.selected.slice()),
            shares: f.splitType === 'exact' ? shares : null,
            day: +date.slice(8, 10), startMonth: Calc.monthKey(date), lastGenerated: Calc.monthKey(date), createdAt: ts, updatedAt: ts
          };
          g.recurring.push(r);
          recurringId = r.id;
          id = r.id + '-' + Calc.monthKey(date);
        }
        g.expenses.push({ id: id, amount: total, desc: desc, category: f.category, paidBy: f.paidBy, date: date, splitType: f.splitType, shares: shares, recurringId: recurringId, createdAt: ts, updatedAt: ts });
        ui.search = ''; ui.cat = 'all';
        closeSheet(); ui.animate = true; commit(g);
        toast(repeat ? t('expenseAddedRepeat') : t('expenseAdded'));
        vibrate(15);
      });
    });
  }

  /* ---------- Group create / settings ---------- */
  function newGroupSheet() {
    const rows = [state.settings.name || '', '', ''];
    const body =
      '<label class="field"><span>' + esc(t('groupName')) + '</span><input id="g-name" maxlength="30" placeholder="' + esc(t('groupNamePlaceholder')) + '"></label>' +
      '<p class="err" id="g-name-err"></p>' +
      '<div class="field"><span>' + esc(t('icon')) + '</span><div class="emoji-pick" id="g-emoji">' + GROUP_EMOJIS.map(function (em, i) {
        return '<button type="button" class="' + (i === 0 ? 'active' : '') + '" data-e="' + em + '">' + em + '</button>';
      }).join('') + '</div></div>' +
      '<div class="field"><span>' + esc(t('members')) + '</span><div id="g-members">' + rows.map(function (v, i) {
        return memberInputRow(v, i === 0);
      }).join('') + '</div><button type="button" class="btn ghost sm" id="g-add-row">' + ICONS.plus + esc(t('addAnother')) + '</button></div>' +
      '<p class="err" id="g-mem-err"></p>' +
      '<p class="hint">' + esc(t('upiLaterHint')) + '</p>';

    openSheet(t('newGroup'), body, '<button class="btn primary grow" id="g-save">' + esc(t('createGroup')) + '</button>', function (wrap) {
      let emoji = GROUP_EMOJIS[0];
      setTimeout(function () { $('#g-name', wrap).focus(); }, 300);
      $('#g-emoji', wrap).addEventListener('click', function (ev) {
        const b = ev.target.closest('button'); if (!b) return;
        emoji = b.dataset.e;
        $$('#g-emoji button', wrap).forEach(function (x) { x.classList.toggle('active', x === b); });
      });
      $('#g-add-row', wrap).addEventListener('click', function () {
        $('#g-members', wrap).insertAdjacentHTML('beforeend', memberInputRow('', false));
        const ins = $$('#g-members input', wrap); ins[ins.length - 1].focus();
      });
      $('#g-save', wrap).addEventListener('click', function () {
        const name = $('#g-name', wrap).value.trim();
        const names = $$('#g-members input', wrap).map(function (i) { return i.value.trim(); }).filter(Boolean);
        let ok = true;
        if (!name) ok = fieldErr('g-name-err', t('errGroupName'));
        else fieldErr('g-name-err', '');
        const lower = names.map(function (n) { return n.toLowerCase(); });
        if (!names.length) ok = fieldErr('g-mem-err', t('errNeedMember'));
        else if (lower.some(function (n, i) { return lower.indexOf(n) !== i; })) ok = fieldErr('g-mem-err', t('errDuplicateName'));
        else fieldErr('g-mem-err', '');
        if (!ok) return;
        const ts = now();
        const g = Storage.normalizeGroup({
          id: Calc.uid(), name: name, emoji: emoji, metaUpdatedAt: ts, createdAt: ts,
          members: names.map(function (n) { return { id: Calc.uid(), name: n, upi: '', createdAt: ts, updatedAt: ts }; })
        });
        // the first row ("You") is this phone's owner
        if ($('#g-members input', wrap).value.trim()) g._local.meId = g.members[0].id;
        state.groups.push(g);
        ui.groupId = g.id; ui.tab = 'groups'; ui.view = 'group'; ui.animate = true;
        closeSheet(true);                       // keep the history entry...
        history.replaceState({ view: 'group' }, ''); // ...and turn it into the group page
        commit(g);
        toast(t('groupCreated'));
      });
    });
  }

  function memberInputRow(v, isMe) {
    return '<div class="member-input">' + (isMe ? '<span class="tag me">' + esc(t('youShort')) + '</span>' : '<span class="tag">' + ICONS.user + '</span>') +
      '<input maxlength="24" placeholder="' + esc(isMe ? t('yourName') : t('friendName')) + '" value="' + esc(v) + '"></div>';
  }

  function groupSettingsSheet(g) {
    const mem = members(g);
    const recs = g.recurring.filter(alive);
    const body =
      '<label class="field"><span>' + esc(t('groupName')) + '</span><input id="gs-name" maxlength="30" value="' + esc(g.name) + '"></label>' +
      '<div class="field"><span>' + esc(t('icon')) + '</span><div class="emoji-pick" id="gs-emoji">' + GROUP_EMOJIS.map(function (em) {
        return '<button type="button" class="' + (g.emoji === em ? 'active' : '') + '" data-e="' + em + '">' + em + '</button>';
      }).join('') + '</div></div>' +
      '<div class="field"><span>' + esc(t('members')) + ' (' + mem.length + ')</span><div class="card flat">' + mem.map(function (m) {
        const isMe = m.id === meId(g);
        return '<div class="mem-row">' + avatar(m) + '<div class="mem-main"><strong>' + esc(m.name) + (isMe ? ' <span class="tag me">' + esc(t('youShort')) + '</span>' : '') + '</strong>' +
          '<small>' + (m.upi ? esc(m.upi) : esc(t('noUpiShort'))) + '</small></div>' +
          '<button class="icon-btn sm" data-act="editMember" data-id="' + m.id + '" aria-label="' + esc(t('edit')) + '">' + ICONS.edit + '</button></div>';
      }).join('') + '</div><button class="btn ghost sm" data-act="addMember">' + ICONS.plus + esc(t('addMember')) + '</button></div>' +
      (recs.length ? '<div class="field"><span>' + esc(t('recurringTitle')) + '</span><div class="card flat">' + recs.map(function (r) {
        const c = catById(r.category);
        return '<div class="mem-row"><span class="cat-tile sm" style="--c:' + c.color + '">' + c.icon + '</span><div class="mem-main"><strong>' + esc(r.desc || t('cat_' + r.category)) + ' · ' + money(r.amount) + '</strong>' +
          '<small>' + esc(t('everyMonthOn', { d: r.day })) + '</small></div>' +
          '<button class="icon-btn sm" data-act="stopRecurring" data-id="' + r.id + '" aria-label="' + esc(t('stopRepeating')) + '">' + ICONS.trash + '</button></div>';
      }).join('') + '</div></div>' : '') +
      '<div class="field"><button class="btn soft block" data-act="shareGroup">' + ICONS.cloud + esc(g._local.syncCode ? t('syncedOnlineCode', { code: g._local.syncCode }) : t('shareOnline')) + '</button></div>' +
      '<button class="btn danger-soft block" data-act="deleteGroup">' + ICONS.trash + esc(t('deleteGroup')) + '</button>';

    openSheet(t('groupSettings'), body, '<button class="btn primary grow" id="gs-save">' + esc(t('saveChanges')) + '</button>', function (wrap) {
      let emoji = g.emoji;
      $('#gs-emoji', wrap).addEventListener('click', function (ev) {
        const b = ev.target.closest('button'); if (!b) return;
        emoji = b.dataset.e;
        $$('#gs-emoji button', wrap).forEach(function (x) { x.classList.toggle('active', x === b); });
      });
      $('#gs-save', wrap).addEventListener('click', function () {
        const name = $('#gs-name', wrap).value.trim();
        if (!name) return toast(t('errGroupName'));
        if (name !== g.name || emoji !== g.emoji) { g.name = name; g.emoji = emoji; g.metaUpdatedAt = now(); }
        closeSheet(); commit(g); toast(t('saved'));
      });
    });
  }

  function memberSheet(g, m) {
    const bal = m ? (Calc.balances(g)[m.id] || 0) : 0;
    const isMe = m && m.id === meId(g);
    const body =
      '<label class="field"><span>' + esc(t('name')) + '</span><input id="m-name" maxlength="24" value="' + esc(m ? m.name : '') + '" placeholder="' + esc(t('friendName')) + '"></label>' +
      '<p class="err" id="m-name-err"></p>' +
      '<label class="field"><span>' + esc(t('upiId')) + ' <em>(' + esc(t('optional')) + ')</em></span><input id="m-upi" maxlength="60" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="email" placeholder="name@okaxis" value="' + esc(m ? m.upi || '' : '') + '"></label>' +
      '<p class="err" id="m-upi-err"></p>' +
      '<p class="hint">' + esc(t('upiHint')) + '</p>' +
      (m ? '<label class="toggle-row"><span><strong>' + esc(t('thisIsMe')) + '</strong><small>' + esc(t('thisIsMeHint')) + '</small></span><input type="checkbox" id="m-me"' + (isMe ? ' checked' : '') + '><i></i></label>' : '') +
      (m ? '<button class="btn danger-soft block" data-act="removeMember" data-id="' + m.id + '"' + (bal !== 0 ? ' disabled' : '') + '>' + ICONS.trash + esc(t('removeMember')) + '</button>' +
        (bal !== 0 ? '<p class="tiny muted center">' + esc(t('cantRemove')) + '</p>' : '') : '');

    openSheet(m ? t('editMember') : t('addMember'), body, '<button class="btn primary grow" id="m-save">' + esc(m ? t('saveChanges') : t('addMember')) + '</button>', function (wrap) {
      if (!m) setTimeout(function () { $('#m-name', wrap).focus(); }, 300);
      $('#m-save', wrap).addEventListener('click', function () {
        const name = $('#m-name', wrap).value.trim();
        const upi = $('#m-upi', wrap).value.trim();
        let ok = true;
        if (!name) ok = fieldErr('m-name-err', t('errName'));
        else if (members(g).some(function (x) { return x !== m && x.name.toLowerCase() === name.toLowerCase(); })) ok = fieldErr('m-name-err', t('errDuplicateName'));
        else fieldErr('m-name-err', '');
        if (upi && !Calc.isValidUpi(upi)) ok = fieldErr('m-upi-err', t('errUpi'));
        else fieldErr('m-upi-err', '');
        if (!ok) return;
        const ts = now();
        if (m) {
          Object.assign(m, { name: name, upi: upi, updatedAt: ts });
          const meBox = $('#m-me', wrap);
          if (meBox) { if (meBox.checked) g._local.meId = m.id; else if (isMe) g._local.meId = null; }
        } else {
          g.members.push({ id: Calc.uid(), name: name, upi: upi, createdAt: ts, updatedAt: ts });
        }
        closeSheet(); commit(g); toast(m ? t('saved') : t('memberAdded', { name: name }));
      });
    });
  }

  /* ---------- Join / share online (version 2) ---------- */
  function shareGroupSheet(g) {
    if (!window.Sync || !Sync.available()) {
      openSheet(t('onlineSync'), '<div class="empty small"><div class="empty-emoji">☁️</div><h3>' + esc(t('syncNotSetUp')) + '</h3><p>' + esc(t('syncSetupExplain')) + '</p></div>');
      return;
    }
    const code = g._local.syncCode;
    if (!code) {
      openSheet(t('shareOnline'),
        '<div class="empty small"><div class="empty-emoji">🤝</div><h3>' + esc(t('shareOnlineTitle')) + '</h3><p>' + esc(t('shareOnlineHint')) + '</p></div>',
        '<button class="btn primary grow" id="sh-go">' + esc(t('shareOnline')) + '</button>', function (wrap) {
          $('#sh-go', wrap).addEventListener('click', function (ev) {
            ev.target.disabled = true; ev.target.textContent = t('connecting');
            Sync.share(g).then(function (c) {
              g._local.syncCode = c; commit(g); shareGroupSheet(g);
            }).catch(function (err) {
              console.error(err); ev.target.disabled = false; ev.target.textContent = t('shareOnline'); toast(t('syncError'));
            });
          });
        });
      return;
    }
    const link = location.origin + location.pathname + '?join=' + code;
    openSheet(t('inviteRoommates'),
      '<p class="hint center">' + esc(t('inviteHint')) + '</p>' +
      '<div class="code-box" data-act="copyText" data-text="' + code + '">' + code.slice(0, 4) + ' ' + code.slice(4) + '</div>' +
      '<p class="tiny muted center">' + esc(t('tapToCopy')) + '</p>' +
      '<div class="sync-status"><span class="dot ' + Sync.status() + '"></span><div><strong>' + esc(t('sync_' + Sync.status())) + '</strong></div></div>' +
      '<button class="link danger center-block" data-act="stopSync">' + esc(t('stopSync')) + '</button>',
      '<button class="btn soft grow" data-act="copyText" data-text="' + esc(link) + '">' + ICONS.copy + esc(t('copyLink')) + '</button>' +
      '<button class="btn primary grow" data-act="inviteWhatsapp" data-code="' + code + '">' + ICONS.whatsapp + 'WhatsApp</button>');
  }

  function joinSheet(prefill) {
    if (!window.Sync || !Sync.available()) {
      openSheet(t('joinGroup'), '<div class="empty small"><div class="empty-emoji">☁️</div><h3>' + esc(t('syncNotSetUp')) + '</h3><p>' + esc(t('syncSetupExplain')) + '</p></div>');
      return;
    }
    openSheet(t('joinGroup'),
      '<p class="hint">' + esc(t('joinHint')) + '</p>' +
      '<input id="j-code" class="code-input" maxlength="9" autocapitalize="characters" autocomplete="off" placeholder="ABCD 2345" value="' + esc(prefill || '') + '">' +
      '<p class="err center" id="j-err"></p>',
      '<button class="btn primary grow" id="j-go">' + esc(t('join')) + '</button>', function (wrap) {
        const inp = $('#j-code', wrap);
        setTimeout(function () { inp.focus(); }, 300);
        $('#j-go', wrap).addEventListener('click', function (ev) {
          const code = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (code.length !== 8) return fieldErr('j-err', t('errCode'));
          if (state.groups.some(function (g) { return alive(g) && g._local.syncCode === code; })) return fieldErr('j-err', t('alreadyJoined'));
          ev.target.disabled = true; ev.target.textContent = t('connecting');
          Sync.join(code).then(function (g) {
            if (!g) { ev.target.disabled = false; ev.target.textContent = t('join'); return fieldErr('j-err', t('errCodeNotFound')); }
            g = Storage.normalizeGroup(g);
            g._local = { syncCode: code };
            state.groups.push(g);
            ui.groupId = g.id; ui.tab = 'groups'; ui.view = 'group'; ui.animate = true;
            commit(null);
            Sync.watch(g);
            history.replaceState({ view: 'group' }, '');
            history.pushState({ sheet: true }, '');
            whoAreYouSheet(g);
          }).catch(function (err) {
            console.error(err); ev.target.disabled = false; ev.target.textContent = t('join'); fieldErr('j-err', t('syncError'));
          });
        });
      });
  }

  function whoAreYouSheet(g) {
    const mem = members(g);
    openSheet(t('whoAreYou'),
      '<p class="hint">' + esc(t('whoAreYouHint', { group: g.name })) + '</p>' +
      '<div class="card flat">' + mem.map(function (m) {
        return '<button class="mem-row pick" data-act="pickMe" data-id="' + m.id + '">' + avatar(m) + '<div class="mem-main"><strong>' + esc(m.name) + '</strong></div>' + ICONS.chevron + '</button>';
      }).join('') + '</div>' +
      '<button class="btn ghost block" data-act="pickMeNew">' + ICONS.plus + esc(t('imNotListed')) + '</button>');
  }

  /* ------------------------------------------------------------------
     7. TOASTS & SMALL UTILITIES
     ------------------------------------------------------------------ */
  let toastTimer;
  function toast(msg, undo) {
    const root = $('#toast-root');
    clearTimeout(toastTimer);
    root.innerHTML = '<div class="toast" role="status"><span>' + esc(msg) + '</span>' + (undo ? '<button id="toast-undo">' + esc(t('undo')) + '</button>' : '') + '</div>';
    const el = root.firstChild;
    requestAnimationFrame(function () { el.classList.add('show'); });
    if (undo) $('#toast-undo').addEventListener('click', function () { undo(); el.remove(); });
    toastTimer = setTimeout(function () { el.classList.remove('show'); setTimeout(function () { el.remove(); }, 300); }, undo ? 5000 : 2400);
  }

  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } }

  function copy(text) {
    const done = function () { toast(t('copied')); vibrate(10); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast(text); }
      ta.remove();
    }
  }

  function shareText(text) {
    if (navigator.share) navigator.share({ text: text }).catch(function () { /* cancelled */ });
    else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }

  function findPay(g, key) {
    const p = key.split('|');
    return { from: p[0], to: p[1], amount: +p[2] };
  }

  function monthSummaryText(g, monthKey) {
    const st = Calc.monthStats(g, monthKey);
    const lines = ['🧾 ' + g.emoji + ' ' + g.name + ' — ' + monthLabel(monthKey), t('totalSpent') + ': ' + money(st.total) + ' (' + t('expensesCount', { n: st.count }) + ')', ''];
    CATS.forEach(function (c) { if (st.byCat[c.id]) lines.push(c.icon + ' ' + t('cat_' + c.id) + ': ' + money(st.byCat[c.id])); });
    const pays = Calc.simplify(Calc.balances(g));
    lines.push('', '⚖️ ' + t('whoOwesWhom') + ':');
    if (!pays.length) lines.push(t('allSettled') + ' 🎉');
    pays.forEach(function (p) {
      const to = member(g, p.to) || {};
      lines.push('• ' + t('owesSentence', { from: (member(g, p.from) || {}).name, to: to.name }) + ' ' + money(p.amount) + (to.upi ? ' (UPI: ' + to.upi + ')' : ''));
    });
    lines.push('', '— Kharcha Split');
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------
     8. ACTIONS (what each data-act button does)
     ------------------------------------------------------------------ */
  const actions = {
    tab: function (el) {
      ui.tab = el.dataset.tab;
      ui.animate = true; render(); window.scrollTo(0, 0);
    },
    fab: function () {
      const g = currentGroup();
      if (!g) return newGroupSheet();
      if (!members(g).length) return memberSheet(g, null);
      expenseSheet(g, null);
    },
    back: function () { history.back(); },
    openGroup: function (el) {
      ui.groupId = el.dataset.id; ui.view = 'group'; ui.search = ''; ui.cat = 'all'; ui.animate = true;
      history.pushState({ view: 'group' }, '');
      render(); window.scrollTo(0, 0);
    },
    pickGroup: function (el) { ui.groupId = el.dataset.id; ui.animate = true; render(); },
    newGroup: newGroupSheet,
    joinGroup: function () { joinSheet(''); },
    editGroup: function () { groupSettingsSheet(getGroup(ui.groupId)); },
    addMember: function () { memberSheet(currentGroup(), null); },
    editMember: function (el) { const g = currentGroup(); memberSheet(g, member(g, el.dataset.id)); },
    removeMember: function (el) {
      const g = currentGroup(); const m = member(g, el.dataset.id);
      if (!confirm(t('confirmRemoveMember', { name: m.name }))) return;
      m.deleted = true; m.updatedAt = now();
      if (g._local.meId === m.id) g._local.meId = null;
      closeSheet(); commit(g);
      toast(t('memberRemoved'), function () { m.deleted = false; m.updatedAt = now(); commit(g); });
    },
    deleteGroup: function () {
      const g = currentGroup();
      if (!confirm(t('confirmDeleteGroup', { name: g.name }))) return;
      if (g._local.syncCode && window.Sync) Sync.unwatch(g._local.syncCode);
      state.groups = state.groups.filter(function (x) { return x !== g; });
      closeSheet(); ui.view = 'home'; ui.groupId = null; ui.animate = true;
      commit(null);
      toast(t('groupDeleted'));
    },
    filterCat: function (el) { ui.cat = el.dataset.cat; render(); },
    editExpense: function (el) {
      const g = currentGroup();
      expenseSheet(g, g.expenses.find(function (e) { return e.id === el.dataset.id; }));
    },
    deleteExpense: function (el) {
      const g = currentGroup();
      const e = g.expenses.find(function (x) { return x.id === el.dataset.id; });
      e.deleted = true; e.updatedAt = now();
      closeSheet(); commit(g);
      toast(t('expenseDeleted'), function () { e.deleted = false; e.updatedAt = now(); commit(g); });
    },
    stopRecurring: function (el) {
      const g = currentGroup();
      const r = g.recurring.find(function (x) { return x.id === el.dataset.id; });
      if (!r || !confirm(t('confirmStopRepeat'))) return;
      r.deleted = true; r.updatedAt = now();
      closeSheet(); commit(g); toast(t('repeatStopped'));
    },
    payUpi: function (el) {
      const g = currentGroup(); const p = findPay(g, el.dataset.k); const to = member(g, p.to);
      if (!to.upi) return toast(t('noUpi'));
      window.location.href = Calc.upiLink(to.upi, to.name, p.amount, 'Kharcha Split - ' + g.name);
    },
    remind: function (el) {
      const g = currentGroup(); const p = findPay(g, el.dataset.k);
      const from = member(g, p.from), to = member(g, p.to);
      let msg = t('reminderMsg', { name: from.name, amt: money(p.amount), to: to.name, group: g.name });
      if (to.upi) msg += '\n' + t('reminderUpi', { upi: to.upi });
      window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
    },
    copyUpi: function (el) { copy(el.dataset.upi); },
    copyText: function (el) { copy(el.dataset.text); },
    markPaid: function (el) {
      const g = currentGroup(); const p = findPay(g, el.dataset.k);
      if (!confirm(t('confirmPaid', { from: member(g, p.from).name, to: member(g, p.to).name, amt: money(p.amount) }))) return;
      const s = { id: Calc.uid(), from: p.from, to: p.to, amount: p.amount, date: Calc.isoDate(), createdAt: now(), updatedAt: now() };
      g.settlements.push(s);
      ui.animate = true; commit(g); vibrate([20, 40, 20]);
      toast(t('paymentRecorded'), function () { s.deleted = true; s.updatedAt = now(); commit(g); });
    },
    deleteSettlement: function (el) {
      const g = currentGroup(); const s = g.settlements.find(function (x) { return x.id === el.dataset.id; });
      s.deleted = true; s.updatedAt = now(); commit(g);
      toast(t('paymentDeleted'), function () { s.deleted = false; s.updatedAt = now(); commit(g); });
    },
    month: function (el) { ui.month = Calc.addMonths(ui.month, +el.dataset.d); ui.animate = true; render(); },
    shareSummary: function () {
      const g = currentGroup(); if (!g) return;
      shareText(monthSummaryText(g, ui.tab === 'insights' ? ui.month : Calc.monthKey(Calc.isoDate())));
    },
    shareGroup: function () { const g = currentGroup(); if (g) shareGroupSheet(g); },
    inviteWhatsapp: function (el) {
      const code = el.dataset.code;
      const link = location.origin + location.pathname + '?join=' + code;
      window.open('https://wa.me/?text=' + encodeURIComponent(t('inviteMsg', { group: currentGroup().name, code: code, link: link })), '_blank');
    },
    stopSync: function () {
      const g = currentGroup();
      if (!confirm(t('confirmStopSync'))) return;
      Sync.unwatch(g._local.syncCode); g._local.syncCode = null;
      closeSheet(); commit(null); toast(t('syncStopped'));
    },
    pickMe: function (el) {
      const g = currentGroup(); g._local.meId = el.dataset.id;
      closeSheet(); commit(null); toast(t('joinedGroup', { group: g.name }));
    },
    pickMeNew: function () {
      const g = currentGroup(); const ts = now();
      const m = { id: Calc.uid(), name: state.settings.name || t('you'), upi: '', createdAt: ts, updatedAt: ts };
      g.members.push(m); g._local.meId = m.id;
      closeSheet(); commit(g); toast(t('joinedGroup', { group: g.name }));
    },
    setLang: function (el) { state.settings.lang = el.dataset.lang; Storage.save(state); render(); },
    setLang2: function (el) { state.settings.lang = el.dataset.v; Storage.save(state); render(); },
    setTheme: function (el) { state.settings.theme = el.dataset.v; Storage.save(state); render(); },
    finishWelcome: function (el) {
      const name = $('#w-name').value.trim();
      if (!name) { $('#w-err').textContent = t('errName'); $('#w-err').classList.add('show'); $('#w-name').focus(); return; }
      state.settings.name = name; state.settings.onboarded = true;
      if (el.dataset.demo) addDemoData(name);
      ui.animate = true; commit(null);
      checkJoinLink();
    },
    exportData: function () { Storage.exportFile(state); toast(t('backupSaved')); },
    importData: function () { $('#import-file').click(); },
    resetData: function () {
      if (!confirm(t('confirmReset'))) return;
      if (window.Sync) Sync.unwatchAll();
      localStorage.clear();
      state = Storage.load();
      ui.tab = 'groups'; ui.view = 'home'; ui.groupId = null;
      render();
    },
    installApp: function () {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      deferredInstall.userChoice.finally(function () { deferredInstall = null; render(); });
    },
    closeSheet: function () { closeSheet(); }
  };

  /* ------------------------------------------------------------------
     9. DEMO DATA (from "Try with sample data")
     ------------------------------------------------------------------ */
  function addDemoData(myName) {
    const ts = now();
    const mk = function (name, upi) { return { id: Calc.uid(), name: name, upi: upi || '', createdAt: ts, updatedAt: ts }; };
    const me = mk(myName, 'me@okaxis'), rahul = mk('Rahul', 'rahul.p@okhdfcbank'), sneha = mk('Sneha', 'sneha99@ybl'), amit = mk('Amit', '');
    const all = [me, rahul, sneha, amit].map(function (m) { return m.id; });
    const day = function (n) { const d = new Date(); d.setDate(d.getDate() - n); return Calc.isoDate(d); };
    const ex = function (rupees, desc, cat, payer, ago, among) {
      const amt = Calc.toPaise(rupees);
      return { id: Calc.uid(), amount: amt, desc: desc, category: cat, paidBy: payer.id, date: day(ago), splitType: among ? 'selected' : 'equal', shares: Calc.splitEqual(amt, among || all), createdAt: ts - ago * 1e5, updatedAt: ts };
    };
    const g = Storage.normalizeGroup({
      id: Calc.uid(), name: 'Room 204', emoji: '🏠', metaUpdatedAt: ts, createdAt: ts,
      members: [me, rahul, sneha, amit],
      expenses: [
        ex(4800, 'Mess bill', 'mess', me, 6),
        ex(799, 'Jio Fiber', 'wifi', rahul, 5),
        ex(642.5, 'D-Mart groceries', 'groceries', sneha, 3),
        ex(180, 'Auto to station', 'travel', amit, 2, [amit.id, me.id]),
        ex(1260, 'Electricity bill', 'electricity', me, 1),
        ex(456, 'Pizza night', 'food', sneha, 0)
      ]
    });
    g._local.meId = me.id;
    state.groups.push(g);
    ui.groupId = g.id;
  }

  /* ------------------------------------------------------------------
     10. THEME
     ------------------------------------------------------------------ */
  const darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme() {
    const th = state.settings.theme;
    const dark = th === 'dark' || (th === 'auto' && darkQuery && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0B1410' : '#F4F7F5');
  }
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', function () { render(); });

  /* ------------------------------------------------------------------
     11. EVENT LISTENERS
     ------------------------------------------------------------------ */
  document.addEventListener('click', function (ev) {
    const el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });

  document.addEventListener('input', function (ev) {
    if (ev.target.id === 'search') { ui.search = ev.target.value; render(); }
  });

  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'set-name') {
      const v = ev.target.value.trim();
      if (v) { state.settings.name = v; Storage.save(state); toast(t('saved')); }
    }
    if (ev.target.id === 'import-file' && ev.target.files[0]) {
      Storage.importFile(ev.target.files[0]).then(function (s) {
        if (!confirm(t('confirmImport'))) return;
        if (window.Sync) Sync.unwatchAll();
        state = s; state.settings.onboarded = true;
        ui.view = 'home'; ui.groupId = null; ui.animate = true;
        Storage.save(state); render(); startSync();
        toast(t('backupRestored'));
      }).catch(function () { toast(t('errBackup')); });
      ev.target.value = '';
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && sheetOpen) closeSheet();
    if (ev.key === 'Enter' && sheetOpen && ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox') {
      const btn = $('.sheet-foot .btn.primary');
      if (btn) { ev.preventDefault(); btn.click(); }
    }
    if (ev.key === 'Enter' && ev.target.id === 'w-name') actions.finishWelcome({ dataset: {} });
  });

  // Android back button / browser back: close sheet first, then leave group
  window.addEventListener('popstate', function () {
    if (ignorePop) { ignorePop = false; return; }
    if (sheetOpen) { closeSheet(true); return; }
    if (ui.view === 'group') { ui.view = 'home'; ui.tab = 'groups'; ui.animate = true; render(); }
  });

  /* ------------------------------------------------------------------
     12. PWA: install prompt + service worker (version 2)
     ------------------------------------------------------------------ */
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferredInstall = e;
    const b = $('#install-btn'); if (b) b.hidden = false;
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('SW failed', e); });
    });
  }

  /* ------------------------------------------------------------------
     13. ONLINE SYNC HOOKS (version 2)
     ------------------------------------------------------------------ */
  function startSync() {
    if (!window.Sync || !Sync.available()) return;
    Sync.init({
      // called when a roommate changed something
      onRemote: function (code, remote) {
        const g = state.groups.find(function (x) { return alive(x) && x._local.syncCode === code; });
        if (!g) return null;
        const merged = Calc.mergeGroups(g, Storage.normalizeGroup(remote));
        Object.assign(g, merged);
        Storage.save(state);
        if (!sheetOpen) render();
        return g;
      },
      onStatus: function () { if (ui.tab === 'settings' && !sheetOpen) render(); },
      onMissing: function (code) {
        const g = state.groups.find(function (x) { return alive(x) && x._local.syncCode === code; });
        if (g) Sync.push(g); // cloud copy is gone: upload ours again
      }
    });
    state.groups.filter(function (g) { return alive(g) && g._local.syncCode; }).forEach(function (g) { Sync.watch(g); });
  }

  function checkJoinLink() {
    const code = new URLSearchParams(location.search).get('join');
    if (!code) return;
    history.replaceState(null, '', location.pathname);
    if (state.settings.onboarded) setTimeout(function () { joinSheet(code); }, 400);
  }

  /* ------------------------------------------------------------------
     14. START
     ------------------------------------------------------------------ */
  function start() {
    history.replaceState({ root: true }, '');
    const added = runRecurring();
    render();
    if (added) toast(t('recurringAdded', { n: added }));
    startSync();
    checkJoinLink();
  }

  // Icons (inline SVG so the app works fully offline)
  const svg = function (d, extra) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + d + '</svg>'; };
  const ICONS = {
    groups: svg('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
    scale: svg('<path d="M12 3v18M5 21h14M6 7h12M6 7l-3 7a3 3 0 0 0 6 0zM18 7l-3 7a3 3 0 0 0 6 0z"/>'),
    chart: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    back: svg('<path d="M15 18l-6-6 6-6"/>'),
    chevron: svg('<path d="M9 18l6-6-6-6"/>'),
    dots: svg('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
    close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
    link: svg('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
    cloud: svg('<path d="M17.5 19H7a5 5 0 1 1 1.6-9.7A6 6 0 0 1 20 11a4 4 0 0 1-2.5 8z"/>'),
    share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
    arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
    trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'),
    edit: svg('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    download: svg('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
    upload: svg('<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>'),
    phone: svg('<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>'),
    upi: svg('<path d="M7 4l5 8-5 8M13 4l5 8-5 8"/>'),
    whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>'
  };
  const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#16A34A"/><path d="M20 18h24M20 27h24M28 18c8 0 12 4 12 9s-4 9-12 9h-6l16 14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // expose a few things for debugging in the browser console
  window.KS = { state: function () { return state; }, ui: ui, render: render };

  start();
})();
