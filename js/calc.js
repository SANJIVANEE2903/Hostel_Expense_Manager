/* =====================================================================
   Kharcha Split — calc.js
   Pure calculation helpers. No DOM access here, so this file can also
   be tested with Node (see tests/calc.test.js).

   IMPORTANT: all money is stored as whole PAISE (integers).
   ₹350.50 is stored as 35050. This avoids floating point errors, so
   balances in a group always add up to exactly zero.
   ===================================================================== */
(function (root) {
  'use strict';

  const Calc = {};

  /* ---------- Money conversion & formatting ---------- */

  // "350.5" or 350.5  ->  35050 paise
  Calc.toPaise = function (rupees) {
    const n = Number(String(rupees).replace(/,/g, '').trim());
    if (!isFinite(n)) return NaN;
    return Math.round(n * 100);
  };

  // 35050 -> 350.5
  Calc.fromPaise = function (paise) {
    return Math.round(paise) / 100;
  };

  // Indian number format: 12500000 paise -> "₹1,25,000"
  Calc.formatINR = function (paise, opts) {
    opts = opts || {};
    const abs = Math.abs(Math.round(paise));
    const hasPaise = abs % 100 !== 0;
    const s = (abs / 100).toLocaleString('en-IN', {
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: 2
    });
    const sign = paise < 0 && !opts.noSign ? '−' : '';
    return sign + '₹' + s;
  };

  /* ---------- Splitting ---------- */

  // Split total paise equally. Leftover paise go to the first people
  // so the shares always add up to the exact total.
  // splitEqual(1000, ['a','b','c']) -> {a:334, b:333, c:333}
  Calc.splitEqual = function (totalPaise, memberIds) {
    const shares = {};
    const n = memberIds.length;
    if (!n) return shares;
    const base = Math.floor(totalPaise / n);
    let rem = totalPaise - base * n;
    memberIds.forEach(function (id) {
      shares[id] = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
    });
    return shares;
  };

  Calc.sumValues = function (obj) {
    return Object.keys(obj || {}).reduce(function (s, k) { return s + (obj[k] || 0); }, 0);
  };

  /* ---------- Balances ---------- */

  const alive = function (x) { return x && !x.deleted; };

  // Net balance of each member in paise.
  // positive = should get money back, negative = owes money.
  Calc.balances = function (group) {
    const bal = {};
    (group.members || []).forEach(function (m) { bal[m.id] = 0; });
    const add = function (id, v) { bal[id] = (bal[id] || 0) + v; };

    (group.expenses || []).filter(alive).forEach(function (e) {
      add(e.paidBy, e.amount);
      Object.keys(e.shares || {}).forEach(function (id) { add(id, -e.shares[id]); });
    });
    (group.settlements || []).filter(alive).forEach(function (s) {
      // "from" paid "to": from's debt goes down, to's credit goes down
      add(s.from, s.amount);
      add(s.to, -s.amount);
    });
    return bal;
  };

  // Debt simplification: fewest payments to settle everyone.
  // Greedy: always match the biggest debtor with the biggest creditor.
  // Returns [{from, to, amount}] where "from" pays "to".
  Calc.simplify = function (balances) {
    const debtors = [], creditors = [];
    Object.keys(balances).forEach(function (id) {
      const v = Math.round(balances[id]);
      if (v < 0) debtors.push({ id: id, amt: -v });
      else if (v > 0) creditors.push({ id: id, amt: v });
    });
    const byAmt = function (a, b) { return b.amt - a.amt || (a.id < b.id ? -1 : 1); };
    const out = [];
    debtors.sort(byAmt); creditors.sort(byAmt);
    while (debtors.length && creditors.length) {
      const d = debtors[0], c = creditors[0];
      const pay = Math.min(d.amt, c.amt);
      if (pay > 0) out.push({ from: d.id, to: c.id, amount: pay });
      d.amt -= pay; c.amt -= pay;
      if (d.amt === 0) debtors.shift();
      if (c.amt === 0) creditors.shift();
      debtors.sort(byAmt); creditors.sort(byAmt);
    }
    return out;
  };

  /* ---------- Dates & months ---------- */

  const pad = function (n) { return (n < 10 ? '0' : '') + n; };

  // Date -> "2026-12-09"
  Calc.isoDate = function (d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  // "2026-12-09" -> "2026-12"
  Calc.monthKey = function (isoDate) { return String(isoDate).slice(0, 7); };

  Calc.addMonths = function (monthKey, n) {
    const y = +monthKey.slice(0, 4), m = +monthKey.slice(5, 7) - 1 + n;
    const d = new Date(y, m, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  };

  Calc.daysInMonth = function (monthKey) {
    const y = +monthKey.slice(0, 4), m = +monthKey.slice(5, 7);
    return new Date(y, m, 0).getDate();
  };

  // Which months need a recurring expense created?
  // rec = {day, startMonth, lastGenerated}; today = Date
  Calc.dueRecurringMonths = function (rec, today) {
    const out = [];
    if (rec.deleted || rec.paused) return out;
    const nowKey = Calc.monthKey(Calc.isoDate(today));
    let k = rec.lastGenerated ? Calc.addMonths(rec.lastGenerated, 1) : rec.startMonth;
    let guard = 0;
    while (k <= nowKey && guard++ < 120) {
      const day = Math.min(rec.day, Calc.daysInMonth(k));
      if (k < nowKey || today.getDate() >= day) out.push(k);
      k = Calc.addMonths(k, 1);
    }
    return out;
  };

  /* ---------- Insights ---------- */

  Calc.monthStats = function (group, monthKey) {
    const byCat = {}, byPerson = {}, paidBy = {};
    let total = 0, count = 0;
    (group.expenses || []).filter(alive).forEach(function (e) {
      if (Calc.monthKey(e.date) !== monthKey) return;
      total += e.amount; count++;
      byCat[e.category] = (byCat[e.category] || 0) + e.amount;
      paidBy[e.paidBy] = (paidBy[e.paidBy] || 0) + e.amount;
      Object.keys(e.shares || {}).forEach(function (id) {
        byPerson[id] = (byPerson[id] || 0) + e.shares[id];
      });
    });
    return { total: total, count: count, byCat: byCat, byPerson: byPerson, paidBy: paidBy };
  };

  /* ---------- Sync merge (version 2) ----------
     Two copies of a group (this phone + cloud) are merged item by item.
     For every member / expense / settlement / recurring rule, the copy
     with the newest "updatedAt" wins. Deleted items are kept with
     deleted:true ("tombstones") so a delete also syncs.            */
  Calc.mergeList = function (a, b) {
    const map = {};
    (a || []).forEach(function (x) { map[x.id] = x; });
    (b || []).forEach(function (x) {
      const cur = map[x.id];
      if (!cur || (x.updatedAt || 0) >= (cur.updatedAt || 0)) map[x.id] = x;
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  };

  Calc.mergeGroups = function (local, remote) {
    if (!remote) return local;
    if (!local) return remote;
    const newerMeta = (remote.metaUpdatedAt || 0) > (local.metaUpdatedAt || 0) ? remote : local;
    return Object.assign({}, local, {
      name: newerMeta.name,
      emoji: newerMeta.emoji,
      metaUpdatedAt: newerMeta.metaUpdatedAt || 0,
      members: Calc.mergeList(local.members, remote.members),
      expenses: Calc.mergeList(local.expenses, remote.expenses),
      settlements: Calc.mergeList(local.settlements, remote.settlements),
      recurring: Calc.mergeList(local.recurring, remote.recurring),
      _local: local._local // per-phone info (who am I, sync code) never comes from the cloud
    });
  };

  /* ---------- UPI ---------- */

  Calc.isValidUpi = function (upi) {
    return /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/.test(String(upi || '').trim());
  };

  Calc.upiLink = function (upiId, name, paise, note) {
    const q = [
      'pa=' + encodeURIComponent(upiId.trim()).replace(/%40/g, '@'),
      'pn=' + encodeURIComponent(name || ''),
      'am=' + (paise / 100).toFixed(2),
      'cu=INR',
      'tn=' + encodeURIComponent(note || 'Kharcha Split')
    ];
    return 'upi://pay?' + q.join('&');
  };

  /* ---------- Misc ---------- */

  Calc.uid = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };

  // Invite codes avoid confusing characters like 0/O and 1/I
  Calc.inviteCode = function () {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Calc;
  else root.Calc = Calc;
})(typeof window !== 'undefined' ? window : globalThis);
