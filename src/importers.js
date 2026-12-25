// Turning a table into subscriptions, payments or a month-by-month MRR table.
import { detectDecimal, parseNumber, detectDateOrder, parseDate, parseMonth, decodeBytes, parseTable, sha256 } from './parse.js';

const norm = (h) => h.toLowerCase().replace(/\(utc\)/g, '').replace(/[^a-z0-9]/g, '');

export const FIELDS = {
  subscriptions: [
    ['customer', 'Customer ID', ['customerid', 'customer', 'customeruid', 'accountid', 'account', 'userid', 'companyid', 'company']],
    ['email', 'Customer email', ['customeremail', 'email']],
    ['name', 'Customer name', ['customername', 'name']],
    ['amount', 'Price', ['amount', 'planamount', 'price', 'unitamount', 'mrr', 'value', 'total']],
    ['interval', 'Billing interval', ['interval', 'planinterval', 'billinginterval', 'billingperiod', 'billingcycle', 'frequency', 'term']],
    ['start', 'Start date', ['startdate', 'startedat', 'start', 'subscriptionstart', 'createdat', 'created', 'createddate', 'signupdate']],
    ['ended', 'End date', ['endedat', 'ended', 'enddate', 'subscriptionend', 'churndate', 'churnedat', 'cancellationdate', 'expiredat']],
    ['canceled', 'Cancelled on', ['canceledat', 'cancelledat', 'canceled', 'cancelled', 'canceldate']],
    ['status', 'Status', ['status', 'state', 'subscriptionstatus']],
    ['id', 'Subscription ID', ['id', 'subscriptionid', 'subscription']],
    ['plan', 'Plan', ['product', 'productname', 'plan', 'planname', 'planid', 'tier']],
    ['qty', 'Quantity', ['quantity', 'qty', 'seats']],
    ['currency', 'Currency', ['currency', 'plancurrency']],
    ['trialStart', 'Trial start', ['trialstart', 'trialstartsat']],
    ['trialEnd', 'Trial end', ['trialend', 'trialendsat', 'trialendat']],
    ['periodStart', 'Current period start', ['currentperiodstart']],
    ['periodEnd', 'Current period end', ['currentperiodend', 'renewaldate', 'nextbillingdate', 'renewsat', 'nextrenewal']],
    ['cancelAtEnd', 'Cancels at period end', ['cancelatperiodend']],
    ['coupon', 'Coupon', ['coupon', 'discount', 'discountcoupon', 'couponid']],
    ['inclTax', 'Inclusive tax rate', ['inclusivetaxrate']],
    ['reason', 'Cancellation reason', ['cancellationreason', 'cancelreason', 'churnreason']],
    ['changed', 'Last changed', []],
    ['created', 'Created', []],
  ],
  payments: [
    ['customer', 'Customer ID', ['customerid', 'customer', 'accountid', 'userid']],
    ['email', 'Customer email', ['customeremail', 'email']],
    ['date', 'Payment date', ['created', 'createddate', 'createdat', 'date', 'paymentdate', 'paidat', 'availableon']],
    ['amount', 'Amount', ['amount', 'gross', 'total', 'amountpaid']],
    ['status', 'Status', ['status', 'state']],
    ['refunded', 'Refunded amount', ['amountrefunded', 'refundedamount', 'refunded', 'refund']],
    ['currency', 'Currency', ['currency']],
    ['id', 'Payment ID', ['id', 'paymentid', 'chargeid']],
  ],
  monthly: [
    ['customer', 'Customer', ['customerid', 'customer', 'customername', 'subscriber', 'subscriberid', 'account', 'accountid', 'company', 'customeremail', 'email', 'name']],
    ['month', 'Month', ['month', 'date', 'period', 'monthend', 'reportingmonth']],
    ['mrr', 'MRR', ['mrr', 'monthlyrecurringrevenue', 'amount', 'mrramount', 'value']],
    ['currency', 'Currency', ['currency']],
  ],
};

export function openTable(bytes, name) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const table = parseTable(decodeBytes(data));
  return { ...table, file: { name, size: data.length, sha256: sha256(data) } };
}

const column = (table, i) => table.rows.map((r) => r.cells[i]);

export function recognise(table) {
  const h = table.headers.map(norm);
  const has = (...names) => names.every((n) => h.includes(n));
  const months = table.headers.map((x) => parseMonth(x));
  const monthCols = months.map((m, i) => [m, i]).filter(([m]) => m !== null);
  let kind = 'unknown', source = 'Your own table';
  if (table.headers.includes('Customer ID') && has('interval', 'amount', 'status') && table.headers.some((x) => /\(UTC\)$/.test(x))) {
    kind = 'subscriptions'; source = 'Stripe subscriptions export';
  } else if (has('amount') && !h.includes('interval') && (has('amountrefunded') || column(table, h.indexOf('id') < 0 ? 0 : h.indexOf('id')).slice(0, 5).some((v) => /^(ch|py|pi)_/.test(v)))) {
    kind = 'payments'; source = 'Stripe payments export';
  } else if (monthCols.length >= 3 && new Set(monthCols.map(([m]) => m)).size === monthCols.length) {
    kind = 'monthly'; source = 'Monthly MRR table, one column per month';
  } else if (h.some((x) => ['month', 'monthend', 'reportingmonth'].includes(x)) && h.some((x) => x.includes('mrr'))) {
    kind = 'monthly'; source = 'Monthly MRR table, one row per customer and month';
  }
  return { kind, source, sure: source.startsWith('Stripe'), wideMonths: kind === 'monthly' && monthCols.length >= 3 ? monthCols : null };
}

export function suggestMapping(table, kind, info = {}) {
  const source = info.kind === kind ? info.source : 'Your own table, columns matched by hand';
  const h = table.headers.map(norm), cols = {};
  for (const [field, , aliases] of FIELDS[kind]) {
    const hit = aliases.map((a) => h.indexOf(a)).find((i) => i >= 0);
    cols[field] = hit === undefined ? -1 : hit;
  }
  if (kind === 'subscriptions') {
    // Stripe has both "Start Date" (first start) and "Start" (which can move when a plan changes).
    const first = h.indexOf('startdate'), moved = h.indexOf('start');
    if (first >= 0 && moved >= 0) cols.changed = moved;
    cols.created = h.indexOf('created');
  }
  if (info.wideMonths) { cols.month = -1; cols.mrr = -1; }
  const map = { kind, source, cols, wideMonths: info.wideMonths || null, cents: false, fixedInterval: 'month' };
  return withFormats(table, map);
}

const DATE_FIELDS = ['start', 'ended', 'canceled', 'trialStart', 'trialEnd', 'periodStart', 'periodEnd', 'changed', 'created', 'date', 'month'];
const NUMBER_FIELDS = ['amount', 'refunded', 'mrr'];

export function withFormats(table, map) {
  const used = (fields) => fields.filter((f) => (map.cols[f] ?? -1) >= 0).flatMap((f) => column(table, map.cols[f]));
  const numbers = map.wideMonths ? map.wideMonths.flatMap(([, i]) => column(table, i)) : used(NUMBER_FIELDS);
  const dec = detectDecimal(numbers), ord = detectDateOrder(used(DATE_FIELDS));
  return { ...map, decimal: dec.mark, decimalUnclear: dec.ambiguous, dateOrder: ord.order, dateUnclear: ord.ambiguous };
}

export function missingFields(map) {
  const has = (f) => (map.cols[f] ?? -1) >= 0;
  const out = [];
  if (!has('customer') && !(map.kind !== 'monthly' && has('email'))) out.push('customer');
  if (map.kind === 'subscriptions') { if (!has('amount')) out.push('price'); if (!has('start')) out.push('start date'); }
  if (map.kind === 'payments') { if (!has('amount')) out.push('amount'); if (!has('date')) out.push('payment date'); }
  if (map.kind === 'monthly' && !map.wideMonths) { if (!has('month')) out.push('month'); if (!has('mrr')) out.push('MRR'); }
  return out;
}

const ZERO = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);
export const decimalsOf = (cur) => (ZERO.has(cur) ? 0 : THREE.has(cur) ? 3 : 2);
const minor = (value, cur, cents) => Math.round((cents ? value : value * 10 ** decimalsOf(cur)) * 1e4) / 1e4;

// Interval text -> how many months one payment covers.
export function intervalMonths(text) {
  const s = String(text ?? '').toLowerCase().trim();
  if (!s) return null;
  const n = +(s.match(/\d+/) || [1])[0] || 1;
  if (/semi.?annual|half.?year|biannual/.test(s)) return 6;
  if (/quarter/.test(s)) return 3;
  if (/year|annual|^yr|^12 ?m|p1y/.test(s)) return 12 * (/^12 ?m/.test(s) ? 1 : n);
  if (/month|^mo$|^m$|p1m/.test(s)) return n;
  if (/week/.test(s)) return (n * 12) / 52;
  if (/day|daily/.test(s)) return (n * 12) / 365;
  return null;
}

const STATUS = { cancelled: 'canceled', churned: 'canceled', expired: 'canceled', ended: 'canceled', trial: 'trialing', intrial: 'trialing', pastdue: 'past_due', incompleteexpired: 'incomplete_expired', nonrenewing: 'active', live: 'active' };
const statusOf = (s) => { const k = s.toLowerCase().trim(); return STATUS[k.replace(/[^a-z]/g, '')] || k.replace(/[ -]/g, '_'); };
const yes = (s) => /^(true|yes|1|y)$/i.test(s);

export function readTable(table, map, { defaultCurrency = 'USD' } = {}) {
  const missing = missingFields(map);
  if (missing.length) throw new Error(`Choose the column for: ${missing.join(', ')}.`);
  const cell = (r, f) => ((map.cols[f] ?? -1) >= 0 ? r.cells[map.cols[f]] : '');
  const rejected = [], items = [];
  const cur = (r) => (cell(r, 'currency') || defaultCurrency).toUpperCase().slice(0, 3);
  const reject = (r, why) => rejected.push({ line: r.line, why });
  // A row with more values than columns has usually been split in the wrong place, for example by an unquoted 1,000.
  const rows = table.rows.filter((r) => { if (r.extra) reject(r, 'has more values than there are columns'); return !r.extra; });
  const date = (r, f, label, bad) => {
    const raw = cell(r, f); if (!raw) return null;
    const t = parseDate(raw, map.dateOrder); if (t === null) bad.push(`${label} "${raw}" is not a date`);
    return t;
  };

  if (map.kind === 'monthly') {
    for (const r of rows) {
      const customer = cell(r, 'customer'), currency = cur(r);
      if (!customer || /^(grand )?(sub)?total\b/i.test(customer)) { reject(r, customer ? 'looks like a total row' : 'no customer'); continue; }
      const pairs = map.wideMonths ? map.wideMonths.map(([m, i]) => [m, r.cells[i]]) : [[parseMonth(cell(r, 'month'), map.dateOrder), cell(r, 'mrr')]];
      for (const [month, raw] of pairs) {
        if (month === null) { reject(r, `month "${cell(r, 'month')}" is not a month`); continue; }
        const blank = raw === '' || raw === '-';
        const v = blank ? 0 : parseNumber(raw, map.decimal);
        if (v === null) { reject(r, `MRR "${raw}" is not a number`); continue; }
        if (v < 0) { reject(r, `MRR "${raw}" is negative`); continue; }
        items.push({ line: r.line, customer, month, currency, mrr: minor(v, currency, map.cents) });
      }
    }
  } else if (map.kind === 'payments') {
    for (const r of rows) {
      const bad = [], currency = cur(r), t = date(r, 'date', 'date', bad);
      const v = parseNumber(cell(r, 'amount'), map.decimal), ref = parseNumber(cell(r, 'refunded'), map.decimal) || 0;
      if (t === null && !bad.length) bad.push('no payment date');
      if (v === null) bad.push(`amount "${cell(r, 'amount')}" is not a number`);
      if (bad.length) { reject(r, bad.join('; ')); continue; }
      const status = cell(r, 'status').toLowerCase();
      items.push({
        line: r.line, id: cell(r, 'id'), customer: cell(r, 'customer'), email: cell(r, 'email').toLowerCase(), date: t, currency,
        amount: minor(v, currency, map.cents), refunded: minor(Math.abs(ref), currency, map.cents),
        paid: !status || /^(paid|succeeded|success|complete|completed|captured|refunded|partially refunded|partial_refund|settled|available)$/.test(status), status,
      });
    }
  } else {
    for (const r of rows) {
      const bad = [], currency = cur(r), v = parseNumber(cell(r, 'amount'), map.decimal);
      const intervalText = (map.cols.interval ?? -1) >= 0 ? cell(r, 'interval') : map.fixedInterval;
      const months = intervalMonths(intervalText), email = cell(r, 'email').toLowerCase();
      const customer = cell(r, 'customer') || email;
      if (!customer) bad.push('no customer');
      if (v === null) bad.push(`price "${cell(r, 'amount')}" is not a number`);
      else if (v < 0) bad.push('price is negative');
      if (months === null) bad.push(`billing interval "${intervalText}" is not one this tool knows`);
      const s = {};
      for (const [f, label] of [['start', 'start date'], ['ended', 'end date'], ['canceled', 'cancelled date'], ['trialStart', 'trial start'], ['trialEnd', 'trial end'], ['periodStart', 'period start'], ['periodEnd', 'period end'], ['changed', 'start'], ['created', 'created']]) s[f] = date(r, f, label, bad);
      if (s.start === null) s.start = s.changed ?? s.created;
      if (s.start === null && !bad.length) bad.push('no start date');
      const qtyRaw = cell(r, 'qty'), qty = qtyRaw === '' ? 1 : parseNumber(qtyRaw, map.decimal);
      if (qty === null || qty < 0) bad.push(`quantity "${qtyRaw}" is not a number`);
      if (bad.length) { reject(r, bad.join('; ')); continue; }
      let status = statusOf(cell(r, 'status'));
      if (!status) status = s.ended !== null || s.canceled !== null ? 'canceled' : 'active';
      items.push({
        line: r.line, id: cell(r, 'id'), customer, email, name: cell(r, 'name'), plan: cell(r, 'plan'), currency, months,
        interval: intervalText.toLowerCase(), price: minor(v, currency, map.cents), qty, status, ...s,
        cancelAtEnd: yes(cell(r, 'cancelAtEnd')), coupon: cell(r, 'coupon'), inclTax: parseNumber(cell(r, 'inclTax'), map.decimal) || 0,
        reason: cell(r, 'reason'), raw: r.cells.join('\u0001'),
      });
    }
  }
  if (!items.length) throw new Error(`None of the ${table.rows.length} rows could be read. The first problem: ${rejected[0] ? `row ${rejected[0].line}, ${rejected[0].why}` : 'no rows'}.`);
  return { kind: map.kind, items, rejected, rowCount: table.rows.length, file: { ...table.file, source: map.source }, map };
}
