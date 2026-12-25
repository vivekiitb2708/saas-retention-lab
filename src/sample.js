// A made-up company with problems planted on purpose. Same output every time.
// Every address uses example.com, which is reserved and belongs to nobody.
const DAY = 86400000;
const stamp = (t) => (t === null ? '' : new Date(t).toISOString().slice(0, 16).replace('T', ' '));
const addMonths = (t, n) => { const d = new Date(t), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.getTime(); };
const csv = (rows) => rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n') + '\n';

export const SAMPLE_CLAIMS = { mrr: 16300, customers: 180, churn: 2.7, nrr: '' };

export function makeSample() {
  let seed = 2708;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const now = Date.UTC(2026, 11, 15, 9, 0), begin = Date.UTC(2024, 5, 3);
  const words = ['amber', 'birch', 'cedar', 'delta', 'ember', 'fjord', 'grove', 'harbor', 'indigo', 'juniper', 'kestrel', 'lumen', 'maple', 'nimbus', 'orchard', 'pebble', 'quartz', 'river', 'saffron', 'thistle', 'umber', 'violet', 'willow', 'zephyr'];
  const kinds = ['studio', 'works', 'labs', 'clinic', 'supply', 'media', 'travel', 'foods', 'legal', 'design'];
  const plans = [['Starter', 29, 290], ['Team', 79, 790], ['Business', 199, 1990]];
  const subs = [['id', 'Customer ID', 'Customer Email', 'Customer Name', 'Product', 'Quantity', 'Currency', 'Cancellation Reason', 'Interval', 'Amount', 'Status', 'Created (UTC)', 'Start (UTC)', 'Start Date (UTC)', 'Current Period Start (UTC)', 'Current Period End (UTC)', 'Trial Start (UTC)', 'Trial End (UTC)', 'Coupon', 'Canceled At (UTC)', 'Cancel At Period End', 'Ended At (UTC)']];
  const pays = [['id', 'Created date (UTC)', 'Amount', 'Amount Refunded', 'Currency', 'Status', 'Customer ID', 'Customer Email']];
  let n = 0, payId = 0; const gone = [], used = new Set();
  const company = () => { for (;;) { const c = `${pick(words)}-${pick(kinds)}`; if (!used.has(c)) { used.add(c); return c; } if (used.size > 200) { const d = `${c}-${used.size}`; used.add(d); return d; } } };

  function add({ start, name = company(), plan = pick([0, 0, 0, 1, 1, 2]), yearly = rnd() < 0.18, qty = 1, coupon = '', life = null, trial = rnd() < 0.7, status = null, cancelAtEnd = false, noPay = false, refund = false }) {
    n++;
    const id = `sub_SAMPLE${String(n).padStart(4, '0')}`, cus = `cus_SAMPLE${String(n).padStart(4, '0')}`, email = `billing@${name}.example.com`;
    const [title, m, y] = plans[plan], step = yearly ? 12 : 1, price = yearly ? y : m;
    const trialEnd = trial ? start + 14 * DAY : null, paidFrom = trialEnd ?? start;
    let ended = null, k = 0;
    if (life !== null) ended = addMonths(paidFrom, Math.ceil(life / step) * step);
    if (ended !== null && ended > now) ended = null;
    while (addMonths(paidFrom, (k + 1) * step) <= (ended ?? now) - (ended ? 1 : 0)) k++;
    const onTrial = trialEnd !== null && trialEnd > now;
    const periodStart = onTrial ? start : addMonths(paidFrom, k * step), periodEnd = onTrial ? trialEnd : addMonths(paidFrom, (k + 1) * step);
    const st = status || (ended ? 'canceled' : onTrial ? 'trialing' : 'active');
    const reason = ended ? (rnd() < 0.24 ? 'payment_failed' : 'cancellation_requested') : '';
    const moved = !ended && !onTrial && rnd() < 0.12 ? Math.min(now - DAY, start + 90 * DAY) : start;
    subs.push([id, cus, email, name, title, qty, 'usd', reason, yearly ? 'year' : 'month', price.toFixed(2), st, stamp(start), stamp(Math.max(moved, start)), stamp(start), stamp(periodStart), stamp(periodEnd), stamp(trial ? start : null), stamp(trialEnd), coupon, stamp(ended ?? (cancelAtEnd ? now - 4 * DAY : null)), cancelAtEnd, stamp(ended)]);
    if (!onTrial) for (let i = 0; i <= k; i++) {
      const t = addMonths(paidFrom, i * step) + 3600000, latest = i === k && !ended, amount = price * qty * (coupon === 'EARLY20' ? 0.8 : 1);
      if (latest && noPay) continue;
      const failed = latest && (st === 'past_due' || st === 'unpaid');
      pays.push([`ch_SAMPLE${String(++payId).padStart(5, '0')}`, stamp(t), amount.toFixed(2), latest && refund ? amount.toFixed(2) : '0.00', 'usd', failed ? 'Failed' : latest && refund ? 'Refunded' : 'Paid', cus, email]);
    }
    if (ended && ended < now - 60 * DAY) gone.push({ name, ended });
  }

  for (let month = 0; month < 30; month++) {
    const joins = 5 + Math.floor(rnd() * 4) + Math.floor(month / 9);
    for (let j = 0; j < joins; j++) {
      const start = begin + month * 30.4 * DAY + rnd() * 28 * DAY;
      if (start > now - 16 * DAY) continue;
      let life = null; for (let a = 1; a < 40; a++) if (rnd() < (a < 4 ? 0.075 : 0.032)) { life = a; break; }
      add({ start: Math.floor(start / 60000) * 60000, life, coupon: rnd() < 0.07 ? 'EARLY20' : '' });
    }
  }
  add({ start: Date.UTC(2025, 1, 10, 10), name: 'granite-logistics', plan: 2, qty: 9, yearly: false, trial: false });
  for (const g of gone.slice(3, 7)) add({ start: g.ended + 35 * DAY, name: g.name, plan: 0, trial: false, yearly: false });
  for (let i = 0; i < 4; i++) add({ start: Date.UTC(2025, 6 + i, 8 + i, 12), plan: 1, trial: false, yearly: false, status: 'past_due' });
  for (let i = 0; i < 3; i++) add({ start: Date.UTC(2025, 3 + i, 20, 12), plan: 1, trial: false, yearly: false, status: 'unpaid' });
  for (let i = 0; i < 5; i++) add({ start: Date.UTC(2025, 9, 20 + i, 12), plan: i % 3, trial: false, yearly: false, cancelAtEnd: true });
  for (let i = 0; i < 3; i++) add({ start: Date.UTC(2026, 7 + i, 18, 12), plan: 2, trial: false, yearly: false, noPay: true });
  add({ start: Date.UTC(2026, 8, 4, 12), plan: 2, trial: false, yearly: false, refund: true });
  for (let i = 0; i < 17; i++) add({ start: now - (1 + (i % 12)) * DAY, plan: i % 3, trial: true, yearly: false });
  pays.splice(1, pays.length - 1, ...pays.slice(1).sort((a, b) => (a[1] < b[1] ? -1 : 1)));
  return { subscriptions: csv(subs), payments: csv(pays) };
}
