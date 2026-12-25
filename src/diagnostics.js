// An error report that is safe to send. It is built only from the fixed words below and from counts.
// No text from the file is ever copied: not a heading, a status, a file name or an error message.
import { VERSION } from './engine.js';
import { FIELDS } from './importers.js';

const norm = (h) => h.toLowerCase().replace(/\(utc\)/g, '').replace(/[^a-z0-9]/g, '');
const REASONS = [
  [/more values than/, 'more values than columns'], [/total row/, 'looks like a total row'], [/no customer/, 'no customer'], [/not a date/, 'date not understood'],
  [/no start date|no payment date/, 'no date'], [/^price is negative|is negative/, 'negative amount'], [/interval/, 'billing interval not known'],
  [/quantity/, 'quantity not a number'], [/is not a month/, 'month not understood'], [/not a number/, 'amount not a number'],
];
const PROBLEMS = [
  [/^This is an Excel/, 'Excel file opened'], [/quotation mark/, 'quotation mark never closed'], [/no data rows/, 'file has no data rows'], [/^None of the/, 'no row could be read'],
  [/^Choose the column/, 'a needed column was not chosen'], [/^This is a payments export/, 'payments file opened as revenue'], [/^This looks like a revenue/, 'revenue file opened as payments'],
  [/^No paying subscription/, 'no paying subscription before the report date'], [/over 150 MB/, 'file too large'], [/^The dates could/, 'date order unclear'], [/^The amounts could/, 'decimal mark unclear'],
  [/is not a number\. Use digits/, 'typed value not a number'], [/JSON|saved project/, 'saved project not understood'],
];
const first = (list, text) => list.find(([re]) => re.test(text))?.[1] || 'something else';
const tally = (items) => { const m = new Map(); for (const x of items) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(', ') || 'none'; };
const range = (n) => { for (const top of [0, 10, 50, 100, 500, 1000, 5000, 10000, 50000, 100000]) if (n <= top) return top === 0 ? 'none' : `up to ${top}`; return 'over 100000'; };
const STATUSES = new Set(['active', 'past_due', 'trialing', 'canceled', 'unpaid', 'paused', 'incomplete', 'incomplete_expired']);
const INTERVALS = { 1: 'monthly', 3: 'quarterly', 6: 'half-yearly', 12: 'yearly', 24: 'two-yearly' };
const LAYOUTS = new Set(['Stripe subscriptions export', 'Stripe payments export', 'Monthly MRR table, one column per month', 'Monthly MRR table, one row per customer and month']);

function browserName(ua) {
  const m = [['Edge', /Edg\/(\d+)/], ['Firefox', /Firefox\/(\d+)/], ['Chrome', /Chrome\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/]].find(([, re]) => re.test(ua));
  const os = [['Windows', /Windows/], ['iPhone or iPad', /iPhone|iPad/], ['Android', /Android/], ['Mac', /Mac OS/], ['Linux', /Linux/]].find(([, re]) => re.test(ua));
  return `${m ? `${m[0]} ${ua.match(m[1])[1]}` : 'other'} on ${os ? os[0] : 'other'}`;
}
function describeTable(label, t, info, map) {
  const known = new Set(Object.values(FIELDS).flatMap((f) => f.flatMap(([, , a]) => a))), strange = t.headers.filter((h) => !known.has(norm(h))).length;
  const out = [`${label}`, `  Layout: ${LAYOUTS.has(info?.source) ? info.source : 'not recognised'}`, `  Separator: ${{ ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'bar' }[t.delimiter]}`, `  Columns: ${t.headers.length}, of which ${strange} have names this tool does not use`, `  Rows: ${range(t.rows.length)}`];
  if (map) {
    out.push(`  Columns matched: ${FIELDS[map.kind].filter(([f]) => map.cols[f] >= 0).map(([, l]) => l).join(', ') || 'none'}`, `  Decimal mark: ${map.decimal === ',' ? 'comma' : 'point'}${map.decimalUnclear ? ', unclear' : ''}. Date order: ${map.dateOrder === 'mdy' ? 'month first' : 'day first'}${map.dateUnclear ? ', unclear' : ''}. Amounts in cents: ${map.cents ? 'yes' : 'no'}`);
  }
  return out;
}

export function errorReport({ step = '', error = null, table = null, info = null, map = null, data = null, payments = null, result = null, ua = '' }) {
  const L = ['Retention Lab error report', 'This report holds counts and fixed words only. It has no names, emails, IDs, amounts or file names.', '', `Version: ${VERSION}`, `Browser: ${browserName(ua)}`, `Step: ${['opening a file', 'matching columns', 'reading the report'].includes(step) ? step : 'start page'}`];
  if (error) L.push(`Problem: ${first(PROBLEMS, String(error.message || error))}`, `Kind: ${['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'].includes(error.name) ? error.name : 'message shown to the user'}`, `Place in the code: ${[...String(error.stack || '').matchAll(/:(\d{1,6}):(\d{1,6})\)?$/gm)].slice(0, 4).map((m) => `${m[1]}:${m[2]}`).join(' ') || 'not known'}`);
  if (table) L.push('', ...describeTable('Last file opened', table, info, map));
  for (const [label, d] of [['Revenue rows', data], ['Payment rows', payments]]) if (d) {
    L.push('', label, `  Unreadable, by reason: ${tally(d.rejected.flatMap((r) => r.why.split('; ').map((w) => first(REASONS, w))))}`);
    if (d.kind === 'subscriptions') L.push(`  Status: ${tally(d.items.map((s) => (STATUSES.has(s.status) ? s.status : 'other')))}`, `  Billing: ${tally(d.items.map((s) => INTERVALS[s.months] || (s.months < 1 ? 'shorter than a month' : 'other')))}`, `  Quantity above 1: ${d.items.filter((s) => s.qty > 1).length}. With a coupon: ${d.items.filter((s) => s.coupon).length}. With tax inside the price: ${d.items.filter((s) => s.inclTax > 0).length}`);
    L.push(`  Different currencies: ${new Set(d.items.map((s) => s.currency)).size}`);
  }
  if (result) {
    L.push('', 'Report', `  Paying customers: ${range(result.now.customers)}. Months covered: ${result.months.length}`, `  Rows: ${result.accounting.map((g) => `${g.id} ${g.count}`).join(', ')}`, `  Checks: ${result.checks.map((c) => `${c.id} ${c.status}`).join(', ')}`, `  Withheld: ${Object.keys(result.withheld).join(', ') || 'nothing'}`);
    const c = result.claims, gap = (x) => {
      if (!x.claim) return 'not known';
      const d = (x.rebuilt / x.claim - 1) * 100;
      return Math.abs(d) > 25 ? 'more than 25% apart' : `${d.toFixed(1)}%`; // a wild guess typed in must not reveal the true size
    };
    if (c.mrr) L.push(`  Our MRR compared with the figure typed in: ${gap(c.mrr)}`);
    if (c.customers) L.push(`  Our customers compared with the figure typed in: ${gap(c.customers)}`);
    if (c.churn && c.churn.rebuilt !== null) L.push(`  Our monthly churn compared with the figure typed in: ${((c.churn.rebuilt - c.churn.claim) * 100).toFixed(2)} points`);
    if (c.nrr && c.nrr.rebuilt !== null) L.push(`  Our net revenue retention compared with the figure typed in: ${((c.nrr.rebuilt - c.nrr.claim) * 100).toFixed(1)} points`);
  }
  return `${L.join('\n')}\n`;
}
