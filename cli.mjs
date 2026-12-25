#!/usr/bin/env node
// The same check from the command line. Reads local files, writes local files, opens no connection.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { openTable, recognise, suggestMapping, readTable, missingFields } from './src/importers.js';
import { analyse, money, pct } from './src/engine.js';
import { parseDate, dateLabel } from './src/parse.js';
import { standalone, monthlyCsv, exceptionsCsv, headline } from './src/report.js';
import { styles } from './scripts/build.mjs';

const HELP = `Usage: node cli.mjs <export.csv> [options]
  --payments <file>        Stripe payments export
  --claim-mrr <n>          what the seller claims, in the main currency
  --claim-customers <n>  --claim-churn <percent a month>  --claim-nrr <percent>
  --as-of <YYYY-MM-DD>     report date (default: the latest date in the export)
  --base <CUR>  --fx EUR=1.08  --coupon EARLY20=20      rates and discounts (repeatable)
  --same-email             treat one email address as one customer
  --date-order <dmy|mdy>  --decimal <point|comma>       needed when a file is unclear
  --name <text>            business name on the report
  --html <file>  --csv <file>  --exceptions <file>      what to write
  --show-customers         do not hide customer names
Exit code: 0 done, 1 could not run, 2 done but at least one check found a problem.`;

try {
  const s = { type: 'string' }, many = { type: 'string', multiple: true }, b = { type: 'boolean' };
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { payments: s, 'claim-mrr': s, 'claim-customers': s, 'claim-churn': s, 'claim-nrr': s, 'as-of': s, base: s, fx: many, coupon: many, 'same-email': b, 'date-order': s, decimal: s, name: s, html: s, csv: s, exceptions: s, 'show-customers': b, help: b } });
  if (o.help || positionals.length !== 1) { console.log(HELP); process.exit(o.help ? 0 : 1); }
  const load = (path, payments) => {
    const t = openTable(readFileSync(path), basename(path)), info = recognise(t);
    if (info.kind === 'unknown' || (info.kind === 'payments') !== payments) throw new Error(`${basename(path)} is not a layout the command line knows${payments ? ' as payments' : ' as revenue'}. Open it in the page, where you can match the columns.`);
    const m = suggestMapping(t, info.kind, info), miss = missingFields(m);
    if (miss.length) throw new Error(`${basename(path)} has no column for: ${miss.join(', ')}.`);
    if (o['date-order']) m.dateOrder = o['date-order']; else if (m.dateUnclear) throw new Error(`Dates in ${basename(path)} could be day first or month first. Add --date-order dmy or mdy.`);
    if (o.decimal) m.decimal = o.decimal === 'comma' ? ',' : '.'; else if (m.decimalUnclear) throw new Error(`Numbers in ${basename(path)} could use a decimal point or comma. Add --decimal point or comma.`);
    return readTable(t, m);
  };
  const pairs = (list) => Object.fromEntries((list || []).map((x) => { const [k, v] = x.split('='); if (!(+v >= 0)) throw new Error(`"${x}" should look like NAME=number.`); return [k, +v]; }));
  const num = (k) => { if (o[k] === undefined) return ''; if (!(+o[k] >= 0)) throw new Error(`--${k} needs a number.`); return +o[k]; };
  const asOf = o['as-of'] ? parseDate(o['as-of']) : null; if (o['as-of'] && asOf === null) throw new Error('--as-of should look like 2026-12-31.');
  const r = analyse({
    data: load(positionals[0], false), payments: o.payments ? load(o.payments, true) : null,
    claims: { mrr: num('claim-mrr'), customers: num('claim-customers'), churn: num('claim-churn'), nrr: num('claim-nrr') },
    settings: { asOf, base: o.base?.toUpperCase() || null, fx: pairs(o.fx), coupons: pairs(o.coupon), identity: o['same-email'] ? 'email' : 'id' },
  });
  const mask = !o['show-customers'];
  if (o.html) writeFileSync(o.html, standalone(r, styles(), { mask, company: o.name || '', cap: 200, made: dateLabel(Date.now()) }));
  if (o.csv) writeFileSync(o.csv, monthlyCsv(r));
  if (o.exceptions) writeFileSync(o.exceptions, exceptionsCsv(r, mask));
  console.log(`${headline(r)}\n${r.now.customers} customers on ${dateLabel(r.asOf)}. Monthly customer churn: ${r.withheld.churn ? 'withheld' : pct(r.rates.customerChurn)}.`);
  if (r.tie) console.log(`Backed by a payment: ${money(r.tie.backed, r.currency)} of ${money(r.tie.total, r.currency)}.`);
  for (const c of r.checks) if (c.status === 'fail' || c.status === 'warn') console.log(`${c.status === 'fail' ? 'PROBLEM' : 'LOOK AT'}  ${c.title}`);
  process.exit(r.checks.some((c) => c.status === 'fail') ? 2 : 0);
} catch (e) { console.error(e.message); process.exit(1); }
