/* Run with:  node tests/calc.test.js
   Checks the money maths, debt simplification, recurring and sync merge. */
const assert = require('assert');
const Calc = require('../js/calc.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('Kharcha Split — calc tests');

test('toPaise handles decimals and commas', () => {
  assert.strictEqual(Calc.toPaise('350.50'), 35050);
  assert.strictEqual(Calc.toPaise('1,250'), 125000);
  assert.strictEqual(Calc.toPaise(0.1 + 0.2), 30);
  assert.ok(isNaN(Calc.toPaise('abc')));
});

test('formatINR uses Indian grouping', () => {
  assert.strictEqual(Calc.formatINR(12500000), '₹1,25,000');
  assert.strictEqual(Calc.formatINR(35050), '₹350.50');
  assert.strictEqual(Calc.formatINR(-1000), '−₹10');
});

test('splitEqual always adds up to the total', () => {
  const s = Calc.splitEqual(1000, ['a', 'b', 'c']);
  assert.deepStrictEqual(s, { a: 334, b: 333, c: 333 });
  for (let t = 1; t < 5000; t += 37) {
    for (let n = 1; n <= 7; n++) {
      const ids = Array.from({ length: n }, (_, i) => 'm' + i);
      assert.strictEqual(Calc.sumValues(Calc.splitEqual(t, ids)), t);
    }
  }
});

function makeGroup() {
  const ids = ['amit', 'rahul', 'sneha', 'priya'];
  const g = { members: ids.map(id => ({ id, name: id })), expenses: [], settlements: [] };
  const add = (paidBy, rupees, among) => g.expenses.push({
    id: Calc.uid(), paidBy, amount: Calc.toPaise(rupees),
    shares: Calc.splitEqual(Calc.toPaise(rupees), among || ids), date: '2026-12-01', category: 'mess'
  });
  add('amit', 4000);           // mess bill
  add('rahul', 799);           // wifi
  add('sneha', 333.33, ['amit', 'sneha', 'priya']); // groceries
  add('priya', 120, ['priya', 'rahul']); // auto
  return g;
}

test('balances always sum to zero', () => {
  const g = makeGroup();
  const b = Calc.balances(g);
  assert.strictEqual(Calc.sumValues(b), 0);
});

test('simplify settles everyone with at most n-1 payments', () => {
  const g = makeGroup();
  const b = Calc.balances(g);
  const pays = Calc.simplify(b);
  assert.ok(pays.length <= g.members.length - 1);
  pays.forEach(p => g.settlements.push(Object.assign({ id: Calc.uid() }, p)));
  const after = Calc.balances(g);
  Object.values(after).forEach(v => assert.strictEqual(v, 0));
});

test('chain A->B->C becomes A->C', () => {
  const pays = Calc.simplify({ a: -500, b: 0, c: 500 });
  assert.deepStrictEqual(pays, [{ from: 'a', to: 'c', amount: 500 }]);
});

test('deleted expenses are ignored', () => {
  const g = makeGroup();
  g.expenses.forEach(e => (e.deleted = true));
  Object.values(Calc.balances(g)).forEach(v => assert.strictEqual(v, 0));
});

test('recurring: catches up missed months and respects the day', () => {
  const rec = { day: 5, startMonth: '2026-09', lastGenerated: null };
  assert.deepStrictEqual(Calc.dueRecurringMonths(rec, new Date(2026, 11, 9)), ['2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepStrictEqual(Calc.dueRecurringMonths(rec, new Date(2026, 11, 3)), ['2026-09', '2026-10', '2026-11']);
  rec.lastGenerated = '2026-12';
  assert.deepStrictEqual(Calc.dueRecurringMonths(rec, new Date(2026, 11, 20)), []);
  const r31 = { day: 31, startMonth: '2027-02', lastGenerated: null };
  assert.deepStrictEqual(Calc.dueRecurringMonths(r31, new Date(2027, 1, 28)), ['2027-02']);
});

test('sync merge keeps newest version of each item and keeps deletes', () => {
  const local = {
    name: 'Room 204', metaUpdatedAt: 1, _local: { meId: 'amit' },
    members: [{ id: 'm1', name: 'Amit', updatedAt: 1 }],
    expenses: [{ id: 'e1', amount: 100, updatedAt: 5 }, { id: 'e2', amount: 200, updatedAt: 1 }],
    settlements: [], recurring: []
  };
  const remote = {
    name: 'Room 204 (new)', metaUpdatedAt: 2,
    members: [{ id: 'm1', name: 'Amit', updatedAt: 1 }, { id: 'm2', name: 'Rahul', updatedAt: 3 }],
    expenses: [{ id: 'e1', amount: 999, updatedAt: 2 }, { id: 'e2', amount: 200, updatedAt: 4, deleted: true }, { id: 'e3', amount: 50, updatedAt: 4 }],
    settlements: [], recurring: []
  };
  const m = Calc.mergeGroups(local, remote);
  const byId = Object.fromEntries(m.expenses.map(e => [e.id, e]));
  assert.strictEqual(m.name, 'Room 204 (new)');
  assert.strictEqual(m.members.length, 2);
  assert.strictEqual(byId.e1.amount, 100);   // local edit was newer
  assert.strictEqual(byId.e2.deleted, true); // remote delete was newer
  assert.ok(byId.e3);                         // remote-only item added
  assert.strictEqual(m._local.meId, 'amit');  // per-phone data kept
});

test('UPI link and validation', () => {
  assert.ok(Calc.isValidUpi('rahul@okaxis'));
  assert.ok(Calc.isValidUpi('98765.43210@ybl'));
  assert.ok(!Calc.isValidUpi('rahul'));
  assert.strictEqual(Calc.upiLink('amit@oksbi', 'Amit K', 35000, 'Kharcha Split'),
    'upi://pay?pa=amit@oksbi&pn=Amit%20K&am=350.00&cu=INR&tn=Kharcha%20Split');
});

console.log(`\n${passed} tests passed`);
