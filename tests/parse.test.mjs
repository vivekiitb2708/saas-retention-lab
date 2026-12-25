import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseNumber, detectDecimal, parseDate, detectDateOrder, parseMonth, parseTable, decodeBytes, sha256, monthLabel } from '../src/parse.js';
import { intervalMonths, openTable, recognise, suggestMapping } from '../src/importers.js';
import { load, bytes } from './helpers.mjs';
const day = (t) => new Date(t).toISOString().slice(0, 10);

test('numbers in both writing styles', () => {
  assert.equal(parseNumber('$1,234.50'), 1234.5); assert.equal(parseNumber('1.234,50 €', ','), 1234.5);
  assert.equal(parseNumber('(12.00)'), -12); assert.equal(parseNumber('1 234,5', ','), 1234.5);
  assert.equal(parseNumber(''), null); assert.equal(parseNumber('n/a'), null); assert.equal(parseNumber('1.2.3'), null);
  for (const s of ['5k', '1.2m', '10 users', 'ZQ004x', '10 to 20', '3 lac', '2bn']) assert.equal(parseNumber(s), null, s);
  for (const [s, v] of [['USD 10', 10], ['10 kr', 10], ['Rs. 500', 500], ['Rs.500.50', 500.5], ['(USD 5.00)', -5], ['R$ 9.50', 9.5], ['₹1,200.00', 1200], ['-5', -5]]) assert.equal(parseNumber(s), v, s);
});
test('decimal mark is decided per column, and doubt is reported', () => {
  assert.deepEqual(detectDecimal(['49,00', '1.200,00']), { mark: ',', ambiguous: false });
  assert.deepEqual(detectDecimal(['49.00', '1,200.00']), { mark: '.', ambiguous: false });
  assert.equal(detectDecimal(['1,200', '3,400']).ambiguous, true);
  assert.equal(detectDecimal(['49.00', '49,00']).conflict, true);
  assert.equal(detectDecimal(['49', '120']).ambiguous, false);
  assert.deepEqual(detectDecimal(['Rs. 500', 'Rs. 49,50']), { mark: ',', ambiguous: false });
});
test('dates: ISO, day first, month first, names, Unix time, impossible days', () => {
  assert.equal(day(parseDate('2026-02-28 23:59')), '2026-02-28'); assert.equal(day(parseDate('03/04/2026', 'dmy')), '2026-04-03');
  assert.equal(day(parseDate('03/04/2026', 'mdy')), '2026-03-04'); assert.equal(day(parseDate('5 Jan 2026')), '2026-01-05');
  assert.equal(day(parseDate('January 5, 2026')), '2026-01-05'); assert.equal(day(parseDate('1767571200')), '2026-01-05');
  assert.equal(parseDate('2026-02-30'), null); assert.equal(parseDate('soon'), null);
});
test('date order doubt is reported, never guessed quietly', () => {
  assert.equal(detectDateOrder(['03/04/2026', '05/06/2026']).ambiguous, true);
  assert.deepEqual(detectDateOrder(['03/04/2026', '25/06/2026']), { order: 'dmy', ambiguous: false });
  assert.deepEqual(detectDateOrder(['03/25/2026']), { order: 'mdy', ambiguous: false });
  assert.equal(detectDateOrder(['25/03/2026', '03/25/2026']).conflict, true);
});
test('month headings', () => {
  for (const s of ['2026-01', 'Jan 2026', 'Jan-26', '01/2026', '2026-01-31', 'January 2026', '202601']) assert.equal(monthLabel(parseMonth(s)), 'Jan 2026', s);
  for (const s of ['MRR', '42', 'May', 'Customer 2026']) assert.equal(parseMonth(s), null, s);
});
test('quoted commas, quotes and line breaks keep their row numbers', () => {
  const t = parseTable('a,b\n"x, ""y""\nz",1\nlast,2\n');
  assert.deepEqual(t.rows.map((r) => [r.line, ...r.cells]), [[2, 'x, "y"\nz', '1'], [4, 'last', '2']]);
  assert.throws(() => parseTable('a,b\n"never closed,1\n'), /never closed/);
});
test('UTF-16 with tabs, and semicolons with decimal commas, both import', () => {
  const text = 'Customer\tPrice\tInterval\tStart date\nZoë\t10.50\tmonth\t2026-01-05\n';
  const u16 = new Uint8Array(2 + text.length * 2); u16.set([0xff, 0xfe]); [...text].forEach((c, i) => { u16[2 + i * 2] = c.charCodeAt(0) & 255; u16[3 + i * 2] = c.charCodeAt(0) >> 8; });
  assert.equal(load(u16).items[0].customer, 'Zoë'); assert.equal(load(u16).items[0].price, 1050);
  const eu = load('Customer;Price;Interval;Start date;End date\nA;1.049,00;Yearly;25/01/2026;\nB;49,90;monthly;03/02/2026;\n');
  assert.deepEqual(eu.items.map((s) => [s.price, s.months, day(s.start)]), [[104900, 12, '2026-01-25'], [4990, 1, '2026-02-03']]);
});
test('an Excel file gets a clear instruction', () => assert.throws(() => decodeBytes(new Uint8Array([0x50, 0x4b, 3, 4])), /Save As/));
test('billing intervals', () => {
  assert.deepEqual(['month', 'Monthly', 'year', 'annual', '3 months', 'quarterly', '2 years', '12 months', 'every 6 months'].map(intervalMonths), [1, 1, 12, 12, 3, 3, 24, 12, 6]);
  assert.ok(Math.abs(intervalMonths('week') - 12 / 52) < 1e-12); assert.equal(intervalMonths('sometimes'), null);
});
test('unreadable rows are listed with their row number, not dropped', () => {
  const d = load('Customer,Price,Interval,Start date\nA,10,month,2026-01-05\nB,ten,month,2026-01-05\nC,10,month,someday\nD,10,fortnightly?,2026-01-05\n');
  assert.equal(d.items.length, 1); assert.deepEqual(d.rejected.map((r) => r.line), [3, 4, 5]); assert.match(d.rejected[0].why, /not a number/);
});
test('Stripe layout is recognised and first start wins over last change', () => {
  const t = openTable(bytes('id,Customer ID,Interval,Amount,Status,Created (UTC),Start (UTC),Start Date (UTC)\ns,c,month,5.00,active,2026-01-01 10:00,2026-03-01 10:00,2026-01-01 10:00\n'), 'x');
  const i = recognise(t); assert.equal(i.source, 'Stripe subscriptions export'); assert.equal(suggestMapping(t, i.kind, i).cols.start, 7);
});
test('Japanese yen has no cents', () => assert.equal(load('Customer,Price,Interval,Start date,Currency\nA,1500,month,2026-01-05,jpy\n').items[0].price, 1500));
test('SHA-256 equals Node crypto', () => { for (const n of [0, 1, 55, 56, 63, 64, 65, 1000]) { const b = Uint8Array.from({ length: n }, (_, i) => (i * 7) & 255); assert.equal(sha256(b), createHash('sha256').update(b).digest('hex')); } });
