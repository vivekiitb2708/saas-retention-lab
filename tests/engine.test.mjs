// Each expected value below was worked out by hand in the comment beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, sub, stripe, run, find, month, at } from './helpers.mjs';
import { fingerprintOf } from '../src/engine.js';
import { renderReport, standalone, monthlyCsv, exceptionsCsv } from '../src/report.js';
import { makeSample, SAMPLE_CLAIMS } from '../src/sample.js';

test('yearly / 12, quantity and weekly plans', () => {
  // 1200/12 = 100; 50 x 3 = 150; 12 x 52/12 = 52. Total 302.
  const r = run(stripe(sub({ int: 'year', amt: '1200.00' }), sub({ amt: '50.00', qty: 3 }), sub({ int: 'week', amt: '12.00' })), { asOf: at('2026-02-15') });
  assert.equal(r.now.closing, 30200); assert.equal(r.now.customers, 3);
});
test('new, lost, returned: every month adds up', () => {
  // A: Jan 10 to Mar 5. Returns May 2. B: from Feb 1. C: Feb 3 to Apr 1 00:00 exactly.
  const r = run(stripe(sub({ c: 'A', end: '2026-03-05 00:00' }), sub({ c: 'A', start: '2026-05-02 00:00' }), sub({ c: 'B', start: '2026-02-01 00:00', amt: '40.00' }), sub({ c: 'C', start: '2026-02-03 00:00', amt: '60.00', end: '2026-04-01 00:00' })), { asOf: at('2026-05-31') });
  assert.deepEqual(r.months.map((m) => m.closing), [10000, 20000, 10000, 4000, 14000]);
  // C ended at the first instant of April, so it was still paying at the close of March and is lost in April.
  assert.deepEqual(r.months.map((m) => m.churned), [0, 0, 10000, 6000, 0]);
  assert.equal(month(r, 'May').reactivated, 10000); assert.equal(month(r, 'May').new, 0);
  for (const m of r.months) assert.equal(m.opening + m.new + m.reactivated + m.expansion - m.contraction - m.churned, m.closing);
  // Churn: lost 2 (A, C) over openings 1+3+2+1 = 7.
  assert.equal(r.rates.lost, 2); assert.equal(r.rates.opened, 7);
});
test('one customer with two subscriptions is one customer, and dropping one is a downgrade', () => {
  const r = run(stripe(sub({ c: 'A' }), sub({ c: 'A', amt: '30.00', end: '2026-02-10 00:00' })), { asOf: at('2026-02-28') });
  assert.equal(r.months[0].customers, 1); assert.equal(r.months[1].contraction, 3000); assert.equal(r.months[1].churnedCustomers, 0);
});
test('a trial counts only after it ends, and a cancelled trial never counts', () => {
  const csv = stripe(sub({ te: '2026-02-05 00:00', ts: '2026-01-10 00:00' }), sub({ st: 'trialing', start: '2026-02-20 00:00', ts: '2026-02-20 00:00', te: '2026-03-20 00:00' }), sub({ ts: '2026-01-10 00:00', te: '2026-02-05 00:00', end: '2026-01-20 00:00' }));
  const r = run(csv, { asOf: at('2026-02-28') });
  assert.equal(r.months[0].label, 'Feb 2026'); assert.equal(r.now.closing, 10000); assert.equal(find(r, 'trials').rows.length, 1);
  assert.equal(run(csv, { asOf: at('2026-02-28'), includeTrials: true }).now.closing, 20000);
});
test('a later free period does not erase earlier paid months', () => {
  const r = run(stripe(sub({ ts: '2026-05-01 00:00', te: '2026-05-31 00:00' })), { asOf: at('2026-06-30') });
  assert.equal(r.months[0].label, 'Jan 2026');
});
test('past due counts, unpaid stops at the unpaid period, set-to-cancel still counts', () => {
  const r = run(stripe(sub({ st: 'past_due', ps: '2026-03-10 00:00', pe: '2026-04-10 00:00' }), sub({ st: 'unpaid', amt: '20.00', ps: '2026-03-10 00:00', pe: '2026-04-10 00:00' }), sub({ amt: '5.00', cape: true, can: '2026-03-12 00:00', ps: '2026-03-10 00:00', pe: '2026-04-10 00:00' })), { asOf: at('2026-03-31') });
  assert.deepEqual(r.months.map((m) => m.closing), [12500, 12500, 10500]);
  assert.equal(find(r, 'pastdue').status, 'warn'); assert.equal(find(r, 'leaving').rows[0].mrr, 500);
  assert.equal(run(stripe(sub({ st: 'past_due', ps: '2026-03-10 00:00' }), sub({})), { asOf: at('2026-03-31'), includePastDue: false }).now.closing, 10000);
});
test('inclusive tax and coupons', () => {
  // 120 with 20% tax inside is 100. 100 with a 25% coupon is 75.
  const csv = stripe(sub({ amt: '120.00', tax: 20 }), sub({ coupon: 'Q' }));
  assert.equal(run(csv, { asOf: at('2026-01-31'), coupons: { Q: 25 } }).now.closing, 17500);
  assert.ok(find(run(csv, { asOf: at('2026-01-31') }), 'coupon')); assert.equal(find(run(csv, { asOf: at('2026-01-31'), coupons: { Q: 25 } }), 'coupon'), undefined);
});

test('FAILURE CAUGHT: export without cancelled customers does not show perfect retention', () => {
  const r = run(stripe(...Array.from({ length: 8 }, () => sub({}))), { asOf: at('2026-06-30') });
  assert.equal(find(r, 'cancelled').status, 'fail'); assert.ok(r.withheld.churn);
  const html = renderReport(r); assert.match(html, /Withheld/); assert.doesNotMatch(html, /class="cohort"/); assert.doesNotMatch(monthlyCsv(r), /First paid/);
});
test('FAILURE CAUGHT: a quarterly plan labelled monthly', () => {
  // 300 billed every ~90 days is about 100 a month, not 300.
  const r = run(stripe(sub({ amt: '300.00', ps: '2026-01-10 00:00', pe: '2026-04-10 00:00' }), sub({ end: '2026-01-20 00:00' })), { asOf: at('2026-01-31') });
  assert.equal(find(r, 'interval').status, 'fail'); assert.match(find(r, 'interval').text, /\$300\.00.*about \$101\.39/);
});
test('FAILURE CAUGHT: a second currency is never added as if it were the same money', () => {
  const csv = stripe(sub({}), sub({ cur: 'eur', amt: '50.00' }));
  const r = run(csv, { asOf: at('2026-01-31'), base: 'USD' }); assert.equal(r.now.closing, 10000); assert.equal(find(r, 'currency').status, 'fail');
  assert.equal(run(csv, { asOf: at('2026-01-31'), base: 'USD', fx: { EUR: 1.1 } }).now.closing, 15500);
  assert.equal(run(stripe(sub({}), sub({ cur: 'jpy', amt: '1500' })), { asOf: at('2026-01-31'), base: 'USD', fx: { JPY: 0.01 } }).now.closing, 11500);
});
test('FAILURE CAUGHT: repeated rows are counted once and reported', () => {
  const row = sub({ c: 'A' }), r = run(stripe(row, row), { asOf: at('2026-01-31') });
  assert.equal(r.now.closing, 10000); assert.equal(find(r, 'repeat').rows.length, 1);
});
test('FAILURE CAUGHT: returning customer under a new ID', () => {
  const csv = stripe(sub({ c: 'A', email: 'x@example.com', end: '2026-02-10 00:00' }), sub({ c: 'B', email: 'X@example.com', start: '2026-02-20 00:00' }));
  const r = run(csv, { asOf: at('2026-02-28') }); assert.equal(r.months[1].churnedCustomers, 1); assert.equal(find(r, 'twins').rows.length, 1);
  assert.equal(run(csv, { asOf: at('2026-02-28'), identity: 'email' }).months[1].churnedCustomers, 0);
});
test('cancelled with no end date is reported and left out', () => {
  const r = run(stripe(sub({}), sub({ st: 'canceled' })), { asOf: at('2026-01-31') }); assert.equal(r.now.closing, 10000); assert.equal(find(r, 'noend').status, 'fail');
});
test('a customer inside one month is mentioned', () => assert.ok(find(run(stripe(sub({}), sub({ end: '2026-01-20 00:00' })), { asOf: at('2026-01-31') }), 'blink')));
test('last month in progress is marked and kept out of churn', () => {
  const r = run(stripe(sub({}), sub({ end: '2026-03-05 00:00' })), { asOf: at('2026-03-10') });
  assert.equal(r.now.partial, true); assert.equal(r.rates.lost, 0); assert.equal(r.rates.to, 'Feb 2026');
});

const pays = (...rows) => load(`id,Created date (UTC),Amount,Amount Refunded,Currency,Status,Customer ID\n${rows.map((r, i) => `ch_${i},${r}`).join('\n')}\n`);
test('payments: paid, part, refunded, missing, failed, other currency', () => {
  const csv = stripe(...['A', 'B', 'C', 'D', 'E', 'F'].map((c) => sub({ c })), sub({ end: '2026-02-01 00:00' }));
  const p = pays('2026-03-10 00:00,100.00,0,usd,Paid,A', '2026-03-10 00:00,60.00,0,usd,Paid,B', '2026-03-10 00:00,100.00,100.00,usd,Refunded,C', '2026-01-10 00:00,100.00,0,usd,Paid,D', '2026-03-10 00:00,100.00,0,usd,Failed,E', '2026-03-10 00:00,100.00,0,eur,Paid,F');
  const t = run(csv, { asOf: at('2026-03-31') }, { payments: p }).tie;
  assert.deepEqual([t.backed, t.part, t.none, t.unknown], [10000, 10000, 40000, 0]); assert.equal(t.total, t.backed + t.part + t.none + t.unknown);
});
test('one payment cannot back two subscriptions, one invoice for both can', () => {
  const csv = stripe(sub({ c: 'A' }), sub({ c: 'A' }), sub({ end: '2026-02-01 00:00' })), old = '2026-01-01 00:00,1.00,0,usd,Paid,Z';
  assert.equal(run(csv, { asOf: at('2026-03-31') }, { payments: pays(old, '2026-03-10 00:00,100.00,0,usd,Paid,A') }).tie.backed, 10000);
  assert.equal(run(csv, { asOf: at('2026-03-31') }, { payments: pays(old, '2026-03-10 00:00,200.00,0,usd,Paid,A') }).tie.backed, 20000);
});
test('a yearly plan paid before the payments file starts is "cannot tell", not "unpaid"', () => {
  const t = run(stripe(sub({ int: 'year', amt: '1200.00', start: '2025-08-01 00:00' })), { asOf: at('2026-03-31') }, { payments: pays('2026-02-01 00:00,5.00,0,usd,Paid,Z', '2026-03-30 00:00,5.00,0,usd,Paid,Z') }).tie;
  assert.equal(t.unknown, 10000); assert.equal(t.none, 0);
});

test('claim check finds the counting difference, and admits when it cannot', () => {
  const csv = stripe(sub({ amt: '1000.00' }), sub({ st: 'trialing', amt: '230.00', start: '2026-01-25 00:00', te: '2026-02-25 00:00' }), sub({ st: 'unpaid', amt: '71.00', ps: '2026-01-20 00:00' }), sub({ end: '2026-01-12 00:00' }));
  const go = (mrr, customers = '') => run(csv, { asOf: at('2026-01-31') }, { claims: { mrr, customers } }).claims.mrr;
  assert.equal(go(1000).matches, true); assert.deepEqual(go(1230).explanations[0].keys, ['includeTrials']);
  assert.deepEqual(go(1301, 3).explanations[0].keys, ['includeTrials', 'includeUnpaid']); assert.equal(go(1301, 3).explanations[0].customersMatch, true);
  assert.equal(go(1777).explanations.length, 0);
});

test('monthly table: net and gross retention', () => {
  // A 100 -> 150, B 100 -> 70, C 100 -> 0, D arrives. Net (150+70)/300 = 73.3%. Gross (100+70)/300 = 56.7%.
  const cols = Array.from({ length: 13 }, (_, i) => `${i < 12 ? 2025 : 2026}-${String((i % 12) + 1).padStart(2, '0')}`), line = (n, a, b) => [n, ...Array.from({ length: 13 }, (_, i) => (i < 6 ? a : b))].join(',');
  const r = run(`Customer,${cols.join(',')}\n${line('A', 100, 150)}\n${line('B', 100, 70)}\n${line('C', 100, 0)}\n${line('D', '', 500)}\nTotal,1,1,1,1,1,1,1,1,1,1,1,1,1\n`);
  assert.ok(Math.abs(r.annual.nrr - 220 / 300) < 1e-12); assert.ok(Math.abs(r.annual.grr - 170 / 300) < 1e-12); assert.equal(r.annual.logo, 2 / 3);
  assert.equal(month(r, 'Jul').expansion, 5000); assert.equal(month(r, 'Jul').contraction, 3000); assert.equal(month(r, 'Jul').churned, 10000); assert.equal(month(r, 'Jul').new, 50000);
  assert.equal(r.cohorts.length, 1, 'customers already present in month one have no known start'); assert.match(find(r, 'unread').lines[0].why, /total/); assert.equal(r.withheld.nrr, undefined);
});
test('monthly table in long form, with a missing month', () => {
  const r = run('Customer,Month,MRR\nA,2026-01,10\nA,2026-02,10\nA,2026-04,10\n'); assert.equal(find(r, 'gaps').status, 'fail'); assert.ok(r.withheld.churn);
  const ok = run('Customer,Month,MRR\nA,2026-01,10\nA,2026-02,12\nB,2026-02,5\n'); assert.deepEqual(ok.months.map((m) => m.closing), [1000, 1700]); assert.equal(ok.months[1].expansion, 200);
});

test('hostile text in a file cannot run in the report or in Excel', () => {
  const r = run(stripe(sub({ email: '<img src=x onerror=alert(1)>', st: 'past_due' }), sub({ email: '=cmd|calc', st: 'past_due' }), sub({ end: '2026-01-20 00:00' })), { asOf: at('2026-01-31') });
  const html = standalone(r, '', { mask: false, company: '<script>x</script>' }); assert.doesNotMatch(html, /<img|<script/); assert.match(exceptionsCsv(r, false), /'=cmd/);
});
test('names are hidden by default', () => { const r = run(stripe(sub({ email: 'secret@example.com' }), sub({ end: '2026-01-20 00:00' })), { asOf: at('2026-01-31') }); assert.doesNotMatch(standalone(r, '', {}), /secret@/); assert.match(renderReport(r, { mask: false }), /secret@/); });

test('sample: totals agree, claim is explained, and a second run is identical', () => {
  const s = makeSample(), go = () => run(s.subscriptions, {}, { payments: load(s.payments), claims: SAMPLE_CLAIMS }), r = go();
  for (const m of r.months) assert.equal(m.opening + m.new + m.reactivated + m.expansion - m.contraction - m.churned, m.closing);
  assert.equal(r.tie.total, r.now.closing); assert.deepEqual(r.claims.mrr.explanations[0].keys, ['includeTrials', 'includeUnpaid']); assert.equal(fingerprintOf(r), fingerprintOf(go()));
});
test('row order does not change a single number', () => {
  const s = makeSample(), [h, ...rows] = s.subscriptions.trim().split('\n');
  assert.equal(fingerprintOf(run(s.subscriptions)), fingerprintOf(run([h, ...rows.reverse()].join('\n'))));
});
