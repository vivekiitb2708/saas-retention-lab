// The calculation. Money is held in minor units (cents). Each customer's month-end MRR is
// rounded to a whole minor unit once, so every total and bridge adds up exactly.
import { decimalsOf } from './importers.js';
import { monthOf, monthStart, monthLabel, dateLabel } from './parse.js';

export const VERSION = '0.1.0';
export const DAY = 86400000;
const endOfDay = (t) => Math.floor(t / DAY) * DAY + DAY;
const daysInInterval = (months) => (months * 365) / 12;

export const ROW_GROUPS = [
  ['counted', 'Counted in MRR on the report date', true],
  ['ended', 'Stopped paying before the report date, used for churn and history', true],
  ['trial', 'Free trial that has not become a paid plan', false],
  ['unread', 'Could not be read', false],
  ['repeated', 'Exact repeat of another row', false],
  ['norate', 'Currency with no exchange rate', false],
  ['free', 'Price is zero', false],
  ['incomplete', 'First payment never completed', false],
  ['noend', 'Cancelled, with no end date', false],
  ['neverpaid', 'No paid period, such as paused or unpaid from the start', false],
  ['later', 'Starts after the report date', false],
];

export const DEFAULTS = {
  asOf: null, base: null, fx: {}, identity: 'id', coupons: {},
  includePastDue: true, includeTrials: false, includeUnpaid: false, keepTax: false, ignoreQty: false,
};

// Limits used by the checks. They are this tool's choices, not an industry standard.
export const LIMITS = {
  topCustomerWarn: 0.10, topCustomerFail: 0.25, topFiveWarn: 0.30, untestedAnnual: 0.20, pastDue: 0.03,
  scheduled: 0.03, surgeMultiple: 2, paymentWarn: 0.98, paymentFail: 0.90, minOpening: 30, graceDays: 10,
};

export function money(minor, cur, { whole = false } = {}) {
  const d = decimalsOf(cur);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, minimumFractionDigits: whole ? 0 : d, maximumFractionDigits: whole ? 0 : d }).format(minor / 10 ** d);
  } catch { return `${(minor / 10 ** d).toFixed(whole ? 0 : d)} ${cur}`; }
}
export const pct = (x, digits = 1) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : `${(x * 100).toFixed(digits)}%`);
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const sum = (list, f = (x) => x) => list.reduce((a, x) => a + f(x), 0);

const NEVER = new Set(['incomplete', 'incomplete_expired', 'draft']);
const KNOWN = new Set(['active', 'past_due', 'trialing', 'canceled', 'unpaid', 'paused', ...NEVER]);

// When did this subscription count towards MRR? Returns [from, to); to = null means still running.
export function paidSpan(s, set) {
  if (NEVER.has(s.status)) return null;
  let from = s.start;
  const laterTrial = s.trialStart !== null && s.trialStart - s.start > 2 * DAY;
  if (!set.includeTrials) {
    if (s.trialEnd !== null && s.trialEnd > s.start && !laterTrial) from = s.trialEnd;
    else if (s.status === 'trialing' && s.trialEnd === null) return null;
    if (s.status === 'trialing' && laterTrial) return null;
  }
  let to = s.ended;
  if (to === null) {
    if (s.status === 'canceled') { to = (s.cancelAtEnd ? s.periodEnd : null) ?? s.canceled ?? s.periodEnd; if (to === null) return null; }
    else if (s.status === 'unpaid' && !set.includeUnpaid) to = s.periodStart ?? s.canceled ?? from;
    else if (s.status === 'paused') to = s.periodStart ?? from;
    else if (s.status === 'past_due' && !set.includePastDue) to = s.periodStart ?? from;
  }
  if (set.dropScheduled && to === null && s.cancelAtEnd) to = from;
  if (set.recentCancelled && to !== null && s.status === 'canceled') to += 30 * DAY;
  return to !== null && to <= from ? null : [from, to];
}

export function monthlyValue(s, set) {
  if (s.currency !== set.base && !set.ignoreFx && !(set.fx[s.currency] > 0)) return null;
  let v = (s.price * (set.ignoreQty ? 1 : s.qty)) / (set.fullAnnual && s.months > 1 ? 1 : s.months);
  if (s.inclTax > 0 && !set.keepTax) v /= 1 + s.inclTax / 100;
  const off = set.ignoreCoupons ? 0 : Number(set.coupons[s.coupon]) || 0;
  if (s.coupon && off > 0) v *= 1 - Math.min(off, 100) / 100;
  if (s.currency !== set.base) v *= (set.ignoreFx ? 1 : set.fx[s.currency]) * 10 ** (decimalsOf(set.base) - decimalsOf(s.currency));
  return v;
}

const keyOf = (s, set) => (set.identity === 'email' && s.email ? s.email : s.customer);
const liveAt = (span, p) => span && span[0] < p && (span[1] === null || span[1] >= p);

// MRR and customers on one date under any definition. The claim check uses this repeatedly.
export function snapshot(subs, set, p) {
  const by = new Map();
  for (const s of subs) {
    const v = monthlyValue(s, set);
    if (!v || !liveAt(paidSpan(s, set), p)) continue;
    const k = keyOf(s, set); by.set(k, (by.get(k) || 0) + v);
  }
  let mrr = 0, customers = 0;
  for (const v of by.values()) { const r = Math.round(v); if (r > 0) { mrr += r; customers++; } }
  return { mrr, customers };
}

export function guessAsOf(subs) {
  // A period cannot start after the export was made, so the latest event date is close to the export date.
  let t = -Infinity;
  for (const s of subs) for (const d of [s.created, s.canceled, s.ended, s.periodStart, s.changed]) if (d !== null && d > t) t = d;
  if (t === -Infinity) for (const s of subs) t = Math.max(t, s.start);
  return Math.floor(t / DAY) * DAY;
}

function mostUsed(items, value) {
  const by = new Map(); for (const x of items) by.set(x.currency, (by.get(x.currency) || 0) + value(x));
  return [...by.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

function buildPanel(entries, first, last, pointAt) {
  // entries: {key, label, line, add(i)->value}
  const M = last - first + 1, by = new Map();
  for (const e of entries) {
    let c = by.get(e.key);
    if (!c) by.set(e.key, c = { key: e.key, label: e.label, lines: [], mrr: new Array(M).fill(0) });
    if (!c.lines.includes(e.line)) c.lines.push(e.line);
    for (let i = Math.max(0, e.fromIndex); i <= Math.min(M - 1, e.toIndex); i++) if (e.at(first + i, pointAt)) c.mrr[i] += e.value;
  }
  for (const c of by.values()) c.mrr = c.mrr.map(Math.round);
  return [...by.values()].filter((c) => c.mrr.some((v) => v > 0));
}

function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

export function movements(customers, M, seenBefore) {
  const out = [];
  for (let i = 0; i < M; i++) {
    const r = { i, opening: 0, new: 0, reactivated: 0, expansion: 0, contraction: 0, churned: 0, closing: 0, openingCustomers: 0, newCustomers: 0, reactivatedCustomers: 0, churnedCustomers: 0, customers: 0 };
    for (const c of customers) {
      const a = i ? c.mrr[i - 1] : 0, b = c.mrr[i];
      if (a > 0) { r.opening += a; r.openingCustomers++; }
      if (b > 0) { r.closing += b; r.customers++; }
      if (!a && b) { if (c.first < i) { r.reactivated += b; r.reactivatedCustomers++; } else { r.new += b; r.newCustomers++; } }
      else if (a && !b) { r.churned += a; r.churnedCustomers++; }
      else if (b > a) r.expansion += b - a;
      else r.contraction += a - b;
    }
    r.baseline = seenBefore && i === 0;
    out.push(r);
  }
  return out;
}

export function analyse({ data, payments = null, claims = {}, settings = {} }) {
  const set = { ...DEFAULTS, ...settings, fx: { ...(settings.fx || {}) }, coupons: { ...(settings.coupons || {}) } };
  const monthly = data.kind === 'monthly';
  const checks = [], withheld = {};
  const check = (id, status, title, text, extra = {}) => checks.push({ id, status, title, text, ...extra });

  // 1. Repeated rows: an identical row is counted once and reported.
  let subs = data.items; const repeats = [];
  if (!monthly) {
    const seen = new Set();
    subs = subs.filter((s) => { if (s.id && seen.has(s.raw)) { repeats.push(s); return false; } seen.add(s.raw); return true; });
  }
  set.base = set.base || mostUsed(subs, (s) => (monthly ? s.mrr : s.price / s.months));
  const cur = set.base, $ = (v) => money(v, cur);

  // 2. Dates and the customer-by-month table.
  let first, last, p, customers, asOf;
  const pointAt = (m) => Math.min(monthStart(m + 1), p);
  const spans = new Map();
  if (monthly) {
    const months = subs.map((s) => s.month);
    first = months.reduce((a, b) => Math.min(a, b)); last = months.reduce((a, b) => Math.max(a, b));
    if (set.asOf !== null) last = Math.max(first, Math.min(last, monthOf(endOfDay(set.asOf)) - (endOfDay(set.asOf) === monthStart(monthOf(endOfDay(set.asOf))) ? 1 : 0)));
    p = monthStart(last + 1); asOf = p - DAY;
    const entries = subs.filter((s) => s.month <= last && (s.currency === cur || set.fx[s.currency] > 0)).map((s) => ({
      key: s.customer, label: s.customer, line: s.line, fromIndex: s.month - first, toIndex: s.month - first, at: () => true,
      value: s.currency === cur ? s.mrr : s.mrr * set.fx[s.currency] * 10 ** (decimalsOf(cur) - decimalsOf(s.currency)),
    }));
    customers = buildPanel(entries, first, last, pointAt);
  } else {
    asOf = set.asOf ?? guessAsOf(subs); p = endOfDay(asOf);
    const entries = [];
    first = Infinity;
    for (const s of subs) {
      const span = paidSpan(s, set), v = monthlyValue(s, set);
      spans.set(s, span);
      if (!span || v === null || v <= 0 || span[0] >= p) continue;
      first = Math.min(first, monthOf(span[0]));
      entries.push({ s, span, v });
    }
    if (!entries.length) throw new Error(`No paying subscription started before ${dateLabel(asOf)}. Check the report date and the column choices.`);
    last = monthOf(p - 1);
    customers = buildPanel(entries.map(({ s, span, v }) => ({
      key: keyOf(s, set), label: s.email || s.name || s.customer, line: s.line, value: v,
      fromIndex: monthOf(span[0]) - first, toIndex: span[1] === null ? last - first : monthOf(span[1]) - first, at: (m, at) => liveAt(span, at(m)),
    })), first, last, pointAt);
  }
  set.asOf = asOf;
  const M = last - first + 1;
  for (const c of customers) c.first = c.mrr.findIndex((v) => v > 0);
  const months = movements(customers, M, monthly).map((r) => ({ ...r, month: first + r.i, label: monthLabel(first + r.i) }));
  const complete = p >= monthStart(last + 1);
  if (!complete) { months[M - 1].partial = true; months[M - 1].label += ` (to ${dateLabel(asOf)})`; }
  const now = months[M - 1], full = complete ? M - 1 : M - 2;
  const active = customers.filter((c) => c.mrr[M - 1] > 0).sort((a, b) => b.mrr[M - 1] - a.mrr[M - 1] || (a.key < b.key ? -1 : 1));
  const live = monthly ? [] : subs.filter((s) => liveAt(spans.get(s), p) && monthlyValue(s, set) > 0);
  const val = (s) => Math.round(monthlyValue(s, set) || 0);
  const row = (s, detail) => ({ key: keyOf(s, set), label: s.email || s.name || s.customer, lines: [s.line], detail, mrr: val(s) });

  // 3. Rates over the last 12 complete months.
  const from12 = Math.max(1, full - 11);
  const window = months.slice(from12, full + 1).filter((m) => m.openingCustomers > 0);
  const opened = sum(window, (m) => m.openingCustomers), lost = sum(window, (m) => m.churnedCustomers), openedMrr = sum(window, (m) => m.opening);
  const rates = {
    months: window.length, from: window[0]?.label, to: window.at(-1)?.label, opened, lost,
    customerChurn: opened ? lost / opened : null, range: wilson(lost, opened),
    stripeChurn: opened ? sum(window, (m) => m.churnedCustomers) / sum(window, (m) => m.openingCustomers + m.newCustomers) : null,
    cancelledMrr: openedMrr ? sum(window, (m) => m.churned) / openedMrr : null,
    grossMrr: openedMrr ? sum(window, (m) => m.churned + m.contraction) / openedMrr : null,
    netMrr: openedMrr ? sum(window, (m) => m.churned + m.contraction - m.expansion - m.reactivated) / openedMrr : null,
  };
  const yearAgo = full - 12;
  let annual = null;
  if (yearAgo >= 0) {
    const base = customers.filter((c) => c.mrr[yearAgo] > 0), start = sum(base, (c) => c.mrr[yearAgo]);
    if (start) annual = {
      from: months[yearAgo].label, to: months[full].label, customers: base.length, start, kept: base.filter((c) => c.mrr[full] > 0).length,
      end: sum(base, (c) => c.mrr[full]), capped: sum(base, (c) => Math.min(c.mrr[full], c.mrr[yearAgo])),
      logo: base.filter((c) => c.mrr[full] > 0).length / base.length,
      nrr: sum(base, (c) => c.mrr[full]) / start, grr: sum(base, (c) => Math.min(c.mrr[full], c.mrr[yearAgo])) / start,
    };
  }

  // 4. Cohorts by first paying month. In a monthly table, customers already there in month one have an unknown start.
  const cohorts = [];
  for (let k = monthly ? 1 : 0; k <= full; k++) {
    const group = customers.filter((c) => c.first === k); if (!group.length) continue;
    const start = sum(group, (c) => c.mrr[k]), logos = [], revenue = [];
    for (let i = k; i <= full; i++) { logos.push(group.filter((c) => c.mrr[i] > 0).length); revenue.push(sum(group, (c) => c.mrr[i])); }
    cohorts.push({ month: first + k, label: monthLabel(first + k), size: group.length, start, logos, revenue });
  }
  const byAge = [];
  for (let a = 0; cohorts.some((c) => c.logos.length > a); a++) {
    const old = cohorts.filter((c) => c.logos.length > a);
    byAge.push({ age: a, customers: sum(old, (c) => c.size), kept: sum(old, (c) => c.logos[a]), logo: sum(old, (c) => c.logos[a]) / sum(old, (c) => c.size), revenue: sum(old, (c) => c.revenue[a]) / sum(old, (c) => c.start) });
  }

  // 5. Checks: can the file support the numbers?
  if (data.rejected.length) check('unread', 'fail', `${plural(data.rejected.length, 'row')} could not be read`, `They are left out of every number. The file has ${plural(data.rowCount, 'row')}.`, { lines: data.rejected, ask: 'Please re-export the file, or explain the rows listed as unreadable.' });
  else check('unread', 'pass', 'Every row was read', `${plural(data.rowCount, 'row')}, none skipped.`);

  const currencies = [...new Set(subs.map((s) => s.currency))], noRate = currencies.filter((c) => c !== cur && !(set.fx[c] > 0));
  if (noRate.length) {
    const left = subs.filter((s) => noRate.includes(s.currency));
    check('currency', 'fail', `${noRate.join(', ')} has no exchange rate, so it is left out`, `${plural(left.length, 'row')} not in ${cur} ${left.length === 1 ? 'is' : 'are'} missing from every total. Enter a rate under "How it is counted" to include them.`, { ask: 'Which exchange rate and date did you use when you combined currencies?' });
  } else if (currencies.length > 1) check('currency', 'warn', 'Several currencies are combined at one fixed rate', currencies.filter((c) => c !== cur).map((c) => `1 ${c} = ${set.fx[c]} ${cur}`).join(', ') + '. The same rate is used for every month, so currency swings are not shown.', { ask: 'Which exchange rate and date did you use when you combined currencies?' });
  else check('currency', 'pass', 'One currency', `Every row is in ${cur}.`);

  let tie = null;
  if (!monthly) {
    const ended = subs.filter((s) => { const x = spans.get(s); return (x && x[1] !== null) || s.status === 'canceled'; });
    if (!ended.length && subs.length >= 5) {
      withheld.churn = 'The file has no cancelled subscriptions, so churn and retention cannot be worked out from it.';
      check('cancelled', 'fail', 'The file has no cancelled subscriptions', 'Exports often list only current subscriptions. With the cancelled ones missing, retention would look like 100%, so churn and cohorts are withheld.', { ask: 'Please export subscriptions again with every status selected, including cancelled.' });
    } else check('cancelled', 'pass', 'Cancelled subscriptions are in the file', `${plural(ended.length, 'ended subscription')} found.`);

    withheld.nrr = "A subscriptions export shows only today's price for each subscription. Past upgrades and downgrades are not in it, so net revenue retention cannot be worked out.";
    const moved = live.filter((s) => s.changed !== null && s.created !== null && s.changed - s.start > 2 * DAY);
    check('history', 'warn', 'Past price changes are not in this file', `${withheld.nrr} Earlier months use today's prices.${moved.length ? ` ${plural(moved.length, 'live subscription')} worth ${$(sum(moved, val))} a month may have changed since starting.` : ''}`, { rows: moved.map((s) => row(s, `Started ${dateLabel(s.start)}, "Start" moved to ${dateLabel(s.changed)}`)), ask: 'Please also send the "MRR per subscriber per month" report from Stripe Billing.' });

    const dead = subs.filter((s) => s.status === 'canceled' && s.ended === null && s.canceled === null && s.periodEnd === null);
    if (dead.length) check('noend', 'fail', `${plural(dead.length, 'cancelled subscription')} ${dead.length === 1 ? 'has' : 'have'} no end date`, 'They cannot be placed in time, so they are left out. Churn is understated by an unknown amount.', { rows: dead.map((s) => row(s, 'No end date')), ask: 'When did these subscriptions end?' });
    const odd = subs.filter((s) => !KNOWN.has(s.status));
    if (odd.length) check('status', 'warn', `Unknown status: ${[...new Set(odd.map((s) => `"${s.status}"`))].join(', ')}`, `${plural(odd.length, 'row')} counted as active unless an end date says otherwise.`, { rows: odd.map((s) => row(s, s.status)), ask: 'What do these statuses mean?' });

    if (repeats.length) check('repeat', 'warn', `${plural(repeats.length, 'row')} repeated exactly`, 'Each is counted once.', { rows: repeats.map((s) => row(s, `Repeats ${s.id}`)) });

    const wrong = live.filter((s) => s.periodStart !== null && s.periodEnd !== null && !s.cancelAtEnd && (s.trialEnd === null || s.periodEnd > s.trialEnd) && Math.abs((s.periodEnd - s.periodStart) / DAY / daysInInterval(s.months) - 1) > 0.35);
    if (wrong.length) {
      const fixed = sum(wrong, (s) => Math.round(monthlyValue(s, set) * s.months / Math.max(0.03, (s.periodEnd - s.periodStart) / DAY / (365 / 12))));
      check('interval', 'fail', `${plural(wrong.length, 'subscription')} bill for a different period than the interval says`, `They add ${$(sum(wrong, val))} to MRR as labelled. Going by the actual billing dates it would be about ${$(fixed)}.`, { rows: wrong.map((s) => row(s, `Interval "${s.interval}", but the period is ${Math.round((s.periodEnd - s.periodStart) / DAY)} days`)), ask: 'How often are these customers really billed?' });
    } else if (live.some((s) => s.periodStart !== null && s.periodEnd !== null)) check('interval', 'pass', 'Billing dates agree with the billing interval', 'Monthly plans run about a month, yearly plans about a year.');

    const pd = live.filter((s) => s.status === 'past_due'), pdMrr = sum(pd, val);
    if (pd.length) check('pastdue', pdMrr / now.closing > LIMITS.pastDue ? 'warn' : 'note', `${$(pdMrr)} of MRR is past due`, `${plural(pd.length, 'subscription')} counted as paying although the latest payment failed. Stripe's own MRR counts them too.`, { rows: pd.map((s) => row(s, 'Past due')), ask: 'How long has each past-due account been unpaid, and how many usually recover?' });

    const trials = subs.filter((s) => s.status === 'trialing' && !liveAt(spans.get(s), p));
    if (trials.length) check('trials', 'note', `${plural(trials.length, 'trial')} left out of MRR`, `They would add ${$(sum(trials, val))} if every one converted.`, { rows: trials.map((s) => row(s, s.trialEnd ? `Trial ends ${dateLabel(s.trialEnd)}` : 'On trial')) });

    const leaving = live.filter((s) => s.cancelAtEnd), leavingMrr = sum(leaving, val);
    if (leaving.length) check('leaving', leavingMrr / now.closing > LIMITS.scheduled ? 'warn' : 'note', `${$(leavingMrr)} of MRR is already set to cancel`, `${plural(leaving.length, 'subscription')} will end when the paid period runs out. Still counted today.`, { rows: leaving.map((s) => row(s, s.periodEnd ? `Ends ${dateLabel(s.periodEnd)}` : 'Ends at period end')), ask: 'Why are these customers leaving?' });

    const coupons = live.filter((s) => s.coupon), unknown = coupons.filter((s) => !(set.coupons[s.coupon] >= 0) || set.coupons[s.coupon] === '');
    if (unknown.length) check('coupon', 'warn', `${$(sum(unknown, val))} of MRR is on a coupon and shown at full price`, 'The export names the coupon but not its value, so the true figure is lower. Enter the discount under "How it is counted".', { rows: unknown.map((s) => row(s, `Coupon ${s.coupon}`)), ask: `What discount does each coupon give, and when does it end? (${[...new Set(unknown.map((s) => s.coupon))].slice(0, 8).join(', ')})` });

    const long = live.filter((s) => s.months >= 6), untested = long.filter((s) => (p - spans.get(s)[0]) / DAY < daysInInterval(s.months)), uMrr = sum(untested, val);
    if (untested.length) check('untested', uMrr / now.closing > LIMITS.untestedAnnual ? 'warn' : 'note', `${pct(uMrr / now.closing)} of MRR is on long plans that have never come up for renewal`, `${plural(untested.length, 'subscription')} could not have cancelled yet, so churn looks lower than it may turn out to be.`, { rows: untested.map((s) => row(s, `Started ${dateLabel(spans.get(s)[0])}${s.periodEnd ? `, renews ${dateLabel(s.periodEnd)}` : ''}`)), ask: 'What share of yearly customers renewed in past years?' });

    if (set.identity === 'id') {
      const byEmail = new Map(); for (const s of subs) if (s.email && spans.get(s)) byEmail.set(s.email, (byEmail.get(s.email) || new Map()).set(s.customer, s));
      const twins = [...byEmail].filter(([, m]) => m.size > 1);
      if (twins.length) check('twins', 'warn', `${plural(twins.length, 'email address', 'email addresses')} ${twins.length === 1 ? 'appears' : 'appear'} under more than one customer ID`, 'Someone who cancels and signs up again gets a new ID. That shows as one lost customer and one new one. Switch "Same customer means" to email to join them.', { rows: twins.map(([email, m]) => ({ key: email, label: email, lines: [...m.values()].map((s) => s.line), detail: `${m.size} customer IDs`, mrr: sum([...m.values()].filter((s) => liveAt(spans.get(s), p)), val) })), ask: 'Are these returning customers, or separate accounts?' });
    }
    const blink = new Set(subs.filter((s) => spans.get(s) && spans.get(s)[0] < p && monthlyValue(s, set) > 0).map((s) => keyOf(s, set)));
    for (const c of customers) blink.delete(c.key);
    if (blink.size) check('blink', 'note', `${plural(blink.size, 'customer')} came and went inside one month`, 'They were never there at a month end, so monthly churn does not include them.', { rows: subs.filter((s) => blink.has(keyOf(s, set))).map((s) => row(s, 'Started and ended within a month')) });

    if (payments) tie = tieOut({ live, known: subs, payments, p, set, val, row });
  } else {
    check('starts', 'note', `${plural(months[0].customers, 'customer')} ${months[0].customers === 1 ? 'was' : 'were'} already there in the first month`, `Their real start date is not in the file, so they are left out of the cohort table. They are included everywhere else.`);
    const present = new Set(subs.map((s) => s.month)), gaps = [];
    for (let m = first; m <= last; m++) if (!present.has(m)) gaps.push(monthLabel(m));
    if (gaps.length) { withheld.churn = `The table has no data for ${gaps.join(', ')}, so customers would wrongly look lost.`; withheld.nrr = withheld.churn; check('gaps', 'fail', `No data for ${gaps.join(', ')}`, 'A missing month looks like every customer leaving, so churn and cohorts are withheld.', { ask: `Please send the missing months: ${gaps.join(', ')}.` }); }
    const seen = new Map(); for (const s of subs) { const k = `${s.customer}\u0001${s.month}`; seen.set(k, (seen.get(k) || 0) + 1); }
    const twice = [...seen].filter(([, n]) => n > 1);
    if (twice.length) check('twice', 'warn', `${plural(twice.length, 'customer month', 'customer months')} listed more than once`, 'The amounts are added together, which is right for several subscriptions and wrong for repeated rows.', { ask: 'Do these customers have several subscriptions, or are the rows repeated?' });
  }

  // 6. Checks on what the numbers say.
  const top = active[0], topShare = top ? top.mrr[M - 1] / now.closing : 0, five = sum(active.slice(0, 5), (c) => c.mrr[M - 1]) / (now.closing || 1);
  const shareRows = active.slice(0, 10).map((c) => ({ key: c.key, label: c.label, lines: c.lines, detail: pct(c.mrr[M - 1] / now.closing), mrr: c.mrr[M - 1] }));
  if (active.length) check('top', topShare >= LIMITS.topCustomerFail ? 'fail' : topShare >= LIMITS.topCustomerWarn || five >= LIMITS.topFiveWarn ? 'warn' : 'pass', `The largest customer is ${pct(topShare)} of MRR`, `The five largest are ${pct(five)}. This check warns from ${pct(LIMITS.topCustomerWarn, 0)} for one customer or ${pct(LIMITS.topFiveWarn, 0)} for five.`, { rows: shareRows, ask: topShare >= LIMITS.topCustomerWarn ? 'What contract covers the largest customer, and can it be transferred to a buyer?' : null });

  if (full >= 8) {
    const recent = months.slice(full - 1, full + 1), before = months.slice(full - 7, full - 1);
    const a = sum(recent, (m) => m.new) / 2, b = sum(before, (m) => m.new) / 6;
    if (b > 0 && a > LIMITS.surgeMultiple * b) check('surge', 'warn', `New MRR jumped to ${(a / b).toFixed(1)} times its usual level in the last two months`, `${$(a)} a month, against ${$(b)} a month in the six months before.`, { rows: customers.filter((c) => c.first >= full - 1 && c.first <= full).sort((x, y) => y.mrr[y.first] - x.mrr[x.first]).map((c) => ({ key: c.key, label: c.label, lines: c.lines, detail: `First paid ${months[c.first].label}`, mrr: c.mrr[c.first] })), ask: 'What caused the recent jump in new customers?' });
    else check('surge', 'pass', 'No unusual jump in new customers just before the export', `New MRR over the last two months averages ${$(a)}, against ${$(b)} in the six months before.`);
  }
  if (!withheld.churn && opened && window.some((m) => m.openingCustomers < LIMITS.minOpening)) check('small', 'note', 'Few customers, so monthly churn jumps around', `Some months open with fewer than ${LIMITS.minOpening} customers. Read the 12-month rate and its range, not single months.`);

  if (tie) {
    const s = tie.backed / (tie.total - tie.unknown || 1), status = tie.unknown === tie.total ? 'warn' : s < LIMITS.paymentFail ? 'fail' : s < LIMITS.paymentWarn ? 'warn' : 'pass';
    check('payments', status, tie.unknown === tie.total ? 'The payments file does not cover the current billing periods' : `${$(tie.none + tie.part)} of MRR has no full payment behind it`, `${$(tie.backed)} of ${$(tie.total)} is backed by a successful payment for the current period.${tie.unknown ? ` ${$(tie.unknown)} could not be checked because the payments file does not go back far enough.` : ''}`, { rows: tie.rows, ask: tie.none + tie.part > 0 ? 'Please show how each of these customers paid for the current period.' : null });
  }

  // 7. Every row in the file ends up in exactly one of these groups.
  const groups = new Map(), put = (id, x) => { if (!groups.has(id)) groups.set(id, []); groups.get(id).push(x); };
  if (!monthly) {
    for (const s of repeats) put('repeated', s);
    for (const s of subs) {
      const v = monthlyValue(s, set), x = spans.get(s);
      if (v === null) put('norate', s);
      else if (v === 0) put('free', s);
      else if (!x) put(NEVER.has(s.status) ? 'incomplete' : s.status === 'canceled' && s.ended === null && s.canceled === null && s.periodEnd === null ? 'noend' : s.status === 'trialing' || (s.trialEnd !== null && s.trialEnd > s.start) ? 'trial' : 'neverpaid', s);
      else if (x[0] >= p) put(s.status === 'trialing' ? 'trial' : 'later', s);
      else put(liveAt(x, p) ? 'counted' : 'ended', s);
    }
  } else {
    const byLine = new Map(); for (const s of subs) byLine.set(s.line, [...(byLine.get(s.line) || []), s]);
    for (const list of byLine.values()) {
      const rated = list.filter((s) => s.currency === cur || set.fx[s.currency] > 0), inside = rated.filter((s) => s.month <= last);
      put(!rated.length ? 'norate' : !inside.length ? 'later' : inside.every((s) => !s.mrr) ? 'free' : inside.some((s) => s.month === last && s.mrr) ? 'counted' : 'ended', list[0]);
    }
  }
  const readLines = new Set(monthly ? subs.map((s) => s.line) : []), unread = new Map();
  for (const x of data.rejected) if (!readLines.has(x.line)) unread.set(x.line, [...(unread.get(x.line) || []), x.why]);
  const accounting = ROW_GROUPS.map(([id, text, used]) => ({ id, text, used, count: id === 'unread' ? unread.size : (groups.get(id) || []).length,
    rows: used ? [] : id === 'unread' ? [...unread].map(([line, why]) => ({ key: '', label: '', lines: [line], detail: why.join('; '), mrr: null })) : (groups.get(id) || []).map((s) => ({ key: monthly ? s.customer : keyOf(s, set), label: monthly ? s.customer : s.email || s.name || s.customer, lines: [s.line], detail: text, mrr: null })) })).filter((g) => g.count);

  const order = { fail: 0, warn: 1, note: 2, pass: 3 };
  checks.sort((a, b) => order[a.status] - order[b.status]);
  const long = live.filter((s) => s.months >= 6 && s.periodEnd !== null && s.periodEnd >= p), renewals = [];
  for (let m = monthOf(p); m < monthOf(p) + 12; m++) { const due = long.filter((s) => monthOf(s.periodEnd) === m); renewals.push({ label: monthLabel(m), count: due.length, mrr: sum(due, val) }); }
  const reasons = new Map();
  if (!monthly) for (const s of subs) { const x = spans.get(s); if (s.reason && x && x[1] !== null && x[1] < p && x[1] >= p - 365 * DAY) { const r = reasons.get(s.reason) || { reason: s.reason, count: 0, mrr: 0 }; r.count++; r.mrr += val(s); reasons.set(s.reason, r); } }

  return {
    version: VERSION, mode: monthly ? 'monthly' : 'subscriptions', currency: cur, currencies, settings: set, asOf, first, last, full, months, customers, active, now, rates, annual, cohorts, byAge,
    concentration: { top: topShare, five, ten: sum(active.slice(0, 10), (c) => c.mrr[M - 1]) / (now.closing || 1), rows: shareRows },
    accounting, liveRows: live.length, renewals: long.length ? renewals : null, reasons: [...reasons.values()].sort((a, b) => b.mrr - a.mrr), checks, withheld, tie,
    coupons: monthly ? [] : [...new Set(live.filter((s) => s.coupon).map((s) => s.coupon))],
    claims: checkClaims({ claims, subs: monthly ? null : subs, set, p, now, rates, annual, withheld, cur }),
    files: { data: data.file, payments: payments?.file || null }, paymentsUnread: payments?.rejected || [], rows: { read: data.items.length, total: data.rowCount, rejected: data.rejected.length },
  };
}

// Is each paying customer's current period backed by money that arrived?
function tieOut({ live, known, payments, p, set, val, row }) {
  const idx = new Map(), add = (k, x) => { if (k) idx.set(k, [...(idx.get(k) || []), x]); };
  const good = payments.items.filter((x) => x.paid && x.date < p).map((x) => ({ ...x, left: x.amount - x.refunded }));
  for (const x of good) { add(`c:${x.customer}`, x); if (x.email) add(`e:${x.email}`, x); }
  const dates = payments.items.map((x) => x.date), first = dates.reduce((a, b) => Math.min(a, b)), last = dates.reduce((a, b) => Math.max(a, b));
  const inFile = new Set(known.flatMap((s) => [`c:${s.customer}`, s.email ? `e:${s.email}` : '']));
  const out = { total: 0, backed: 0, part: 0, none: 0, unknown: 0, rows: [], first, last };
  const gap = Math.max(0, p - DAY - last);
  for (const s of [...live].sort((a, b) => b.price * b.qty - a.price * a.qty)) {
    const v = val(s), off = Number(set.coupons[s.coupon]) || 0;
    const bill = s.price * (set.ignoreQty ? 1 : s.qty) * (1 - off / 100);
    const since = p - (daysInInterval(s.months) + LIMITS.graceDays) * DAY - Math.min(gap, 35 * DAY);
    const mine = [...new Set([...(idx.get(`c:${s.customer}`) || []), ...(s.email ? idx.get(`e:${s.email}`) || [] : [])])].filter((x) => x.currency === s.currency && x.date >= since && x.left > 0);
    out.total += v;
    const whole = mine.filter((x) => x.left >= bill * 0.99).sort((a, b) => a.left - b.left)[0];
    const pool = sum(mine, (x) => x.left);
    if (whole || pool >= bill * 0.99) {
      let need = bill; for (const x of whole ? [whole] : mine) { const t = Math.min(need, x.left); x.left -= t; need -= t; if (t > 0) x.used = true; }
      out.backed += v;
    } else if (gap > 35 * DAY || (first > since + LIMITS.graceDays * DAY && pool === 0)) out.unknown += v;
    else if (pool > 0) { out.part += v; mine.forEach((x) => { x.left = 0; x.used = true; }); out.rows.push(row(s, `Paid ${money(pool, s.currency)} of ${money(bill, s.currency)}${s.coupon ? `, coupon ${s.coupon}` : ''}`)); }
    else { out.none += v; out.rows.push(row(s, `No successful payment since ${dateLabel(since)}${s.status === 'past_due' ? ', past due' : ''}`)); }
  }
  out.rows.sort((a, b) => b.mrr - a.mrr);
  const left = good.filter((x) => !x.used), stranger = (x) => !inFile.has(`c:${x.customer}`) && !(x.email && inFile.has(`e:${x.email}`));
  out.accounting = [
    ['Matched to a paying customer for the current period', good.length - left.length],
    ['Successful, for an earlier period or not needed', left.filter((x) => x.amount > x.refunded && !stranger(x)).length],
    ['Successful, but the customer is not in the revenue file', left.filter((x) => x.amount > x.refunded && stranger(x)).length],
    ['Fully refunded', left.filter((x) => x.amount <= x.refunded).length],
    ['Failed or not completed', payments.items.filter((x) => !x.paid && x.date < p).length],
    ['Dated after the report date', payments.items.filter((x) => x.date >= p).length],
    ['Could not be read', payments.rejected.length],
  ].filter(([, n]) => n);
  out.totalRows = payments.rowCount;
  return out;
}

export const VARIANTS = [
  ['includeTrials', 'counting free trials as paying'],
  ['includeUnpaid', 'counting accounts marked unpaid'],
  ['recentCancelled', 'still counting customers who cancelled in the last 30 days'],
  ['fullAnnual', 'counting a whole yearly payment as one month'],
  ['ignoreFx', 'adding different currencies together without converting'],
  ['ignoreCoupons', 'ignoring coupon discounts'],
  ['keepTax', 'including sales tax'],
  ['ignoreQty', 'ignoring quantities'],
  ['noPastDue', 'leaving out past-due accounts'],
  ['dropScheduled', 'leaving out customers already set to cancel'],
];
const applyVariants = (set, keys) => { const s = { ...set }; for (const k of keys) k === 'noPastDue' ? (s.includePastDue = false) : (s[k] = true); return s; };

function checkClaims({ claims, subs, set, p, now, rates, annual, withheld, cur }) {
  const unit = 10 ** decimalsOf(cur), given = (k) => claims[k] !== null && claims[k] !== undefined && claims[k] !== '' && Number.isFinite(+claims[k]);
  const out = { any: false };
  if (given('mrr')) {
    out.any = true;
    const claim = +claims.mrr * unit, wantCustomers = given('customers') ? +claims.customers : null;
    // A claim in round hundreds or thousands may itself be rounded.
    const step = [1000, 500, 100, 50, 10].find((s) => +claims.mrr % s === 0) || 1;
    const tolerance = Math.max(claim * 0.001, unit, Math.min((step / 2) * unit, claim * 0.005));
    const m = { claim, rebuilt: now.closing, gap: claim - now.closing, tolerance, matches: Math.abs(claim - now.closing) <= tolerance, effects: [], explanations: [], tried: 0 };
    if (subs) {
      m.effects = VARIANTS.map(([key, text]) => { const s = snapshot(subs, applyVariants(set, [key]), p); return { key, text, effect: s.mrr - now.closing, customers: s.customers - now.customers }; }).filter((e) => e.effect !== 0);
      if (!m.matches) {
        const keys = m.effects.map((e) => e.key), combos = [];
        const grow = (start, have) => { for (let i = start; i < keys.length; i++) { const c = [...have, keys[i]]; combos.push(c); if (c.length < (wantCustomers === null ? 2 : 3)) grow(i + 1, c); } };
        grow(0, []);
        const steps = (c) => { let before = now.closing; return c.map((k, i) => { const s = snapshot(subs, applyVariants(set, c.slice(0, i + 1)), p), d = s.mrr - before; before = s.mrr; return { text: VARIANTS.find((v) => v[0] === k)[1], amount: d }; }); };
        for (const c of combos) {
          const s = snapshot(subs, applyVariants(set, c), p); m.tried++;
          if (Math.abs(s.mrr - claim) <= tolerance) m.explanations.push({ steps: steps(c), keys: c, texts: c.map((k) => VARIANTS.find((v) => v[0] === k)[1]), mrr: s.mrr, customers: s.customers, customersMatch: wantCustomers === null ? null : s.customers === wantCustomers });
        }
        m.explanations.sort((a, b) => (b.customersMatch === true) - (a.customersMatch === true) || a.keys.length - b.keys.length || Math.abs(a.mrr - claim) - Math.abs(b.mrr - claim));
      }
    }
    out.mrr = m;
  }
  if (given('customers')) { out.any = true; out.customers = { claim: +claims.customers, rebuilt: now.customers, gap: +claims.customers - now.customers, matches: +claims.customers === now.customers }; }
  if (given('churn')) {
    out.any = true; const claim = +claims.churn / 100;
    const ways = withheld.churn ? [] : [
      ['Customers lost, divided by customers at the start of the month', rates.customerChurn],
      ["Stripe's formula, which also counts new customers in the divisor", rates.stripeChurn],
      ['MRR lost to cancellations', rates.cancelledMrr],
      ...(subs ? [] : [['MRR lost to cancellations and downgrades', rates.grossMrr], ['The same, less MRR gained from existing customers', rates.netMrr]]),
    ].map(([text, value]) => ({ text, value, matches: value !== null && Math.abs(value - claim) < 0.00105 }));
    out.churn = { claim, rebuilt: withheld.churn ? null : rates.customerChurn, ways, matches: !!ways[0]?.matches, withheld: withheld.churn || null };
  }
  if (given('nrr')) { out.any = true; const claim = +claims.nrr / 100, v = withheld.nrr ? null : annual?.nrr ?? null; out.nrr = { claim, rebuilt: v, matches: v !== null && Math.abs(v - claim) < 0.0051, withheld: withheld.nrr || (annual ? null : 'The file covers less than 13 complete months.') }; }
  return out;
}

// The figures a saved project must reproduce exactly.
export function fingerprintOf(r) {
  return JSON.stringify([r.version, r.currency, r.asOf, r.months.map((m) => [m.month, m.closing, m.customers, m.new, m.reactivated, m.expansion, m.contraction, m.churned, m.churnedCustomers]), r.cohorts.map((c) => [c.month, c.size, c.logos, c.revenue]), r.checks.map((c) => [c.id, c.status, c.title]), r.tie && [r.tie.backed, r.tie.part, r.tie.none, r.tie.unknown]]);
}
