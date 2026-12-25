// The promises made on the page: every row accounted for, every number explained, nothing private in an error report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, sub, stripe, run, at, bytes } from './helpers.mjs';
import { errorReport } from '../src/diagnostics.js';
import { openTable, recognise, suggestMapping, readTable } from '../src/importers.js';
import { standalone, exceptionsCsv, EARLY } from '../src/report.js';
import { analyse } from '../src/engine.js';
import { makeSample, SAMPLE_CLAIMS } from '../src/sample.js';
const total = (r) => r.accounting.reduce((a, g) => a + g.count, 0), count = (r, id) => r.accounting.find((g) => g.id === id)?.count || 0;

test('every row lands in exactly one group', () => {
  const again = sub({ id: 'dup', c: 'dup' });
  const csv = stripe(again, again, sub({}), sub({ end: '2026-02-05 00:00' }), sub({ st: 'trialing', start: '2026-03-20 00:00', te: '2026-04-20 00:00' }), sub({ ts: '2026-01-10 00:00', te: '2026-02-05 00:00', end: '2026-01-20 00:00' }),
    sub({ cur: 'eur' }), sub({ amt: '0.00' }), sub({ st: 'incomplete_expired' }), sub({ st: 'canceled' }), sub({ st: 'paused' }), sub({ start: '2026-05-01 00:00' }), sub({ amt: 'free' }));
  const r = run(csv, { asOf: at('2026-03-31'), base: 'USD' });
  assert.equal(total(r), 13);
  for (const [id, n] of Object.entries({ counted: 2, ended: 1, trial: 2, unread: 1, repeated: 1, norate: 1, free: 1, incomplete: 1, noend: 1, neverpaid: 1, later: 1 })) assert.equal(count(r, id), n, id);
  assert.equal(r.accounting.filter((g) => !g.used).reduce((a, g) => a + g.rows.length, 0), 10, 'each left-out row is listed');
});
test('sample and monthly tables also add up to the rows in the file', () => {
  const s = makeSample(), r = run(s.subscriptions, {}, { payments: load(s.payments) }); assert.equal(total(r), 269); assert.equal(count(r, 'counted'), r.liveRows);
  assert.equal(r.tie.accounting.reduce((a, [, n]) => a + n, 0), r.tie.totalRows); assert.equal(r.tie.totalRows, 2019);
  const m = run('Customer,2026-01,2026-02,2026-03\nA,10,10,10\nB,10,0,0\nC,,,\nTotal,20,10,10\nD,x,5,5\n'); assert.equal(total(m), 5); assert.deepEqual([count(m, 'counted'), count(m, 'ended'), count(m, 'free'), count(m, 'unread')], [2, 1, 1, 1]);
});
test('a row split by an unquoted comma is refused, not misread', () => {
  const d = load('Customer,Price,Interval,Start date\nA,10,month,2026-01-05\nB,1,000,month,2026-01-05\nC,10,month,2026-01-05,,\n');
  assert.deepEqual(d.rejected, [{ line: 3, why: 'has more values than there are columns' }]); assert.equal(d.items.length, 2);
});
test('unreadable payment rows are shown', () => {
  const p = load('id,Created date (UTC),Amount,Amount Refunded,Currency,Status,Customer ID\nch_1,2026-03-10,100,0,usd,Paid,A\nch_2,whenever,100,0,usd,Paid,A\n');
  const html = standalone(run(stripe(sub({ c: 'A' }), sub({ end: '2026-02-01 00:00' })), { asOf: at('2026-03-31') }, { payments: p }), '', {}); assert.match(html, /Show the 1 unreadable row</);
});
test('every kind of report shows source, workings, left-out rows and the disclaimer', () => {
  const s = makeSample(), results = [run(s.subscriptions), run(s.subscriptions, {}, { payments: load(s.payments), claims: SAMPLE_CLAIMS }), run(stripe(...Array.from({ length: 6 }, () => sub({})))), run('Customer,2026-01,2026-02,2026-03\nA,10,10,10\n'), run(load('Customer,Price,Interval,Start date\nA,10,month,2026-01-05\n'))];
  for (const r of results) { const h = standalone(r, '', {}); for (const need of ['Where the data came from', 'Where every row went', 'How each number was worked out', 'All rows in the file', 'This is not an audit, a valuation or financial advice.', EARLY, r.files.data.sha256, r.files.data.source]) assert.ok(h.includes(need), need); }
  assert.match(exceptionsCsv(results[0], true), /Rows left out of MRR/);
});

test('ERROR REPORT: nothing planted in any cell, heading, file name or message comes out', () => {
  // One unique secret per place it could hide.
  const secret = (i) => `ZQ${String(i).padStart(3, '0')}secret`; let i = 0; const next = () => secret(i++), planted = [];
  const mark = (extra = '') => { const v = next() + extra; planted.push(v); return v; };
  const heads = ['id', 'Customer ID', 'Customer Email', 'Customer Name', 'Product', 'Quantity', 'Currency', 'Interval', 'Amount', 'Status', 'Created (UTC)', 'Start Date (UTC)', 'Ended At (UTC)', 'Coupon', 'Cancellation Reason', mark(), `Notes for ${mark()}`];
  const good = [mark(), mark(), mark('@example.com'), mark(), mark(), '3', 'usd', 'month', '98765.43', 'active', '2026-01-05 10:00', '2026-01-05 10:00', '', mark(), mark(), mark(), mark()];
  const rows = [good]; for (const [col, v] of [[5, `7${'7'.repeat(5)}${mark()}`], [6, mark()], [7, mark()], [8, mark()], [9, mark()], [10, mark()], [11, `2026-99-99 ${mark()}`], [12, mark()], [1, '']]) { const r = [...good]; r[0] = mark(); r[2] = ''; r[col] = v; rows.push(r); }
  rows.push([...good, mark()]);
  const csv = [heads, ...rows].map((r) => r.join(',')).join('\n'), name = `${mark()}.csv`;
  const table = openTable(bytes(csv), name), info = recognise(table), map = suggestMapping(table, 'subscriptions', info), data = readTable(table, map);
  assert.ok(data.rejected.length >= 6);
  const result = analyse({ data, claims: { mrr: 312345.67, customers: 4321, churn: 3.21, nrr: 101 }, settings: {} });
  const error = new TypeError(`price "${mark()}" broke in /Users/${mark()}/file.html`); error.stack = `TypeError: ${mark()}:12:34\n    at x (file:///Users/${mark()}/retention-lab.html:812:15)`;
  const text = errorReport({ step: mark(), error, table, info, map, data, payments: data, result, ua: `Mozilla/5.0 (Windows NT 10.0) ${mark()} Chrome/131.0.0.0 Safari/537.36` });
  assert.ok(planted.length > 30); for (const p of planted) assert.ok(!text.includes(p.slice(0, 5)), `leaked ${p}`);
  for (const amount of ['98765', '296296', '312345', '4321', '777777']) assert.ok(!text.replace(/,/g, '').includes(amount), `leaked amount ${amount}`);
  assert.doesNotMatch(text, /@|Users|\.csv|secret|\$/i); assert.match(text, /Chrome 131 on Windows/); assert.match(text, /amount not a number: \d/); assert.match(text, /Our MRR compared.*more than 25% apart/);
  const near = errorReport({ result: analyse({ data, claims: { mrr: 1 }, settings: {} }) }); assert.match(near, /more than 25% apart/); assert.match(text, /812:15/);
});
test('error report works before any file is open', () => assert.match(errorReport({}), /Step: start page/));
