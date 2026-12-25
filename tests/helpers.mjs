import { openTable, recognise, suggestMapping, readTable } from '../src/importers.js';
import { analyse } from '../src/engine.js';
export const bytes = (s) => new TextEncoder().encode(s);
export function load(text, { map = {}, name = 'test.csv', opts } = {}) {
  const t = openTable(typeof text === 'string' ? bytes(text) : text, name), i = recognise(t);
  const m = suggestMapping(t, map.kind || (i.kind === 'unknown' ? 'subscriptions' : i.kind), i);
  return readTable(t, { ...m, ...map, cols: { ...m.cols, ...(map.cols || {}) } }, opts);
}
const H = ['id', 'Customer ID', 'Customer Email', 'Product', 'Quantity', 'Currency', 'Interval', 'Amount', 'Status', 'Created (UTC)', 'Start (UTC)', 'Start Date (UTC)', 'Current Period Start (UTC)', 'Current Period End (UTC)', 'Trial Start (UTC)', 'Trial End (UTC)', 'Coupon', 'Canceled At (UTC)', 'Cancel At Period End', 'Ended At (UTC)', 'Inclusive Tax Rate'];
let n = 0;
// One Stripe-style row. Only the parts a test cares about need naming.
export function sub(o) {
  n++; const start = o.start || '2026-01-10 00:00';
  const v = { id: o.id || `sub_${n}`, 'Customer ID': o.c || `cus_${n}`, 'Customer Email': o.email || '', Product: 'Plan', Quantity: o.qty ?? 1, Currency: o.cur || 'usd', Interval: o.int || 'month', Amount: o.amt ?? '100.00', Status: o.st || (o.end ? 'canceled' : 'active'), 'Created (UTC)': start, 'Start (UTC)': o.moved || start, 'Start Date (UTC)': start, 'Current Period Start (UTC)': o.ps || '', 'Current Period End (UTC)': o.pe || '', 'Trial Start (UTC)': o.ts || '', 'Trial End (UTC)': o.te || '', Coupon: o.coupon || '', 'Canceled At (UTC)': o.can || o.end || '', 'Cancel At Period End': o.cape || false, 'Ended At (UTC)': o.end || '', 'Inclusive Tax Rate': o.tax || '' };
  return H.map((h) => (/[",\n]/.test(v[h]) ? `"${String(v[h]).replace(/"/g, '""')}"` : v[h])).join(',');
}
export const stripe = (...rows) => `${H.join(',')}\n${rows.join('\n')}\n`;
export const at = (s) => Date.parse(`${s}T00:00:00Z`);
export const run = (csv, settings = {}, more = {}) => analyse({ data: typeof csv === 'string' ? load(csv) : csv, settings, ...more });
export const find = (r, id) => r.checks.find((c) => c.id === id);
export const month = (r, label) => r.months.find((m) => m.label.startsWith(label));
