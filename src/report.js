// Turns a result into HTML and CSV. The page and the saved report use the same functions.
import { money, pct, LIMITS } from './engine.js';
import { dateLabel, isoDay } from './parse.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const EARLY = 'Early version. Tested on sample data only, not yet on a real company export.';
const STATUS = { fail: ['✕', 'Problem'], warn: ['!', 'Look into this'], note: ['i', 'Good to know'], pass: ['✓', 'Fine'] };

export function namer(r, mask) {
  if (!mask) return (key, label) => label;
  const ranked = [...r.customers].sort((a, b) => b.mrr[r.now.i] - a.mrr[r.now.i] || (a.key < b.key ? -1 : 1));
  const ids = new Map(ranked.map((c, i) => [c.key, `Customer ${i + 1}`]));
  return (key) => { if (!ids.has(key)) ids.set(key, `Customer ${ids.size + 1}`); return ids.get(key); };
}

const linesText = (lines) => `${lines.length > 1 ? 'rows' : 'row'} ${lines.slice(0, 6).join(', ')}${lines.length > 6 ? ` and ${lines.length - 6} more` : ''}`;
export function evidence(rows, r, name, cap = 1e9) {
  if (!rows?.length) return '';
  const shown = rows.slice(0, cap);
  return `<div class="scroll"><table class="ev"><thead><tr><th>Customer</th><th>What the file shows</th><th>Where</th><th class="n">MRR</th></tr></thead><tbody>${shown.map((x) => `<tr><td>${esc(name(x.key, x.label))}</td><td>${esc(x.detail)}</td><td>${esc(linesText(x.lines))}</td><td class="n">${x.mrr === null ? '' : money(x.mrr, r.currency)}</td></tr>`).join('')}</tbody></table></div>${rows.length > cap ? `<p class="quiet">Showing ${cap} of ${rows.length}. The full list is in the exceptions CSV.</p>` : ''}`;
}

export function headline(r) {
  const whole = (v) => money(v, r.currency, { whole: true }), c = r.claims;
  const upload = `The file supports ${whole(r.now.closing)} of monthly recurring revenue.`;
  if (c.mrr) return c.mrr.matches ? `The seller says ${whole(c.mrr.claim)}. The file agrees.` : `The seller says ${whole(c.mrr.claim)}. The file supports ${whole(r.now.closing)}.`;
  return upload;
}

function statement(r) {
  const $ = (v) => (v < 0 ? `(${money(-v, r.currency)})` : money(v, r.currency)), m = r.claims.mrr, best = m?.explanations[0], out = [];
  const line = (text, value, cls = '') => out.push(`<tr class="${cls}"><th scope="row">${text}</th><td class="n">${value}</td></tr>`);
  if (m) {
    line('MRR the seller claims', $(m.claim), 'head');
    if (best) {
      for (const s of best.steps) line(`Remove the effect of ${esc(s.text)}`, $(-s.amount), 'step');
      const rest = -(m.claim - r.now.closing - best.steps.reduce((a, s) => a + s.amount, 0));
      if (Math.abs(rest) > 0) line('Rounding', $(rest), 'step');
    } else if (m.gap) line(m.matches ? 'Rounding' : 'Difference with no simple explanation', $(-m.gap), m.matches ? 'step' : 'step bad');
  }
  line(`MRR in the file on ${dateLabel(r.asOf)}`, $(r.now.closing), 'total');
  if (r.tie) {
    const t = r.tie;
    line('Backed by a successful payment', $(t.backed), 'sub');
    if (t.part) line('Paid, but less than the full price', $(t.part), 'sub');
    if (t.none) line('No successful payment found', $(t.none), t.none ? 'sub bad' : 'sub');
    if (t.unknown) line('Outside the dates of the payments file', $(t.unknown), 'sub');
  }
  let note = '';
  if (best) {
    const others = m.explanations.length - 1;
    note = `${best.texts.length > 1 ? 'Together, these' : 'This'} would give ${money(best.mrr, r.currency)}${best.customersMatch ? `, and exactly the ${best.customers} customers claimed` : best.customersMatch === false ? `, but ${best.customers} customers instead of the ${r.claims.customers.claim} claimed` : ''}. It is a likely explanation, not proof. ${m.tried} combinations were tried${others ? ` and ${others} other${others > 1 ? 's' : ''} also came close` : ''}.`;
  } else if (m && !m.matches && m.tried) note = `None of the ${m.tried} usual counting differences tried explains the gap. Ask the seller how the figure was worked out.`;
  if (r.claims.customers) note += `${note ? ' ' : ''}Customers claimed: ${r.claims.customers.claim.toLocaleString('en-US')}. In the file: ${r.now.customers.toLocaleString('en-US')}.`;
  return `<table class="statement"><tbody>${out.join('')}</tbody></table>${note ? `<p class="after">${esc(note)}</p>` : ''}`;
}

function figures(r) {
  const x = r.rates, a = r.annual, out = [];
  const add = (t, v, d) => out.push(`<div><dt>${t}</dt><dd><strong>${v}</strong><span>${d}</span></dd></div>`);
  add('Paying customers', r.now.customers.toLocaleString('en-US'), `${money(r.now.customers ? r.now.closing / r.now.customers : 0, r.currency)} each on average`);
  if (r.withheld.churn) add('Customer churn', 'Withheld', esc(r.withheld.churn));
  else if (x.customerChurn === null) add('Customer churn', 'Not yet known', 'The file needs at least two complete months.');
  else add('Customer churn a month', pct(x.customerChurn), `Likely between ${pct(x.range[0])} and ${pct(x.range[1])}. ${x.lost} lost over ${x.months} months.`);
  if (!r.withheld.churn) add('Customers kept for a year', a ? pct(a.logo) : 'Not yet known', a ? `Of the ${a.customers} paying in ${esc(a.from)}, still paying in ${esc(a.to)}` : 'The file covers less than 13 complete months.');
  if (r.withheld.nrr) add('Net revenue retention', 'Withheld', r.mode === 'subscriptions' ? "Needs month-by-month MRR. This export only has today's prices." : esc(r.withheld.nrr));
  else { add('Net revenue retention', a ? pct(a.nrr) : 'Not yet known', a ? `${esc(a.from)} to ${esc(a.to)}. Gross: ${pct(a.grr)}` : 'The file covers less than 13 complete months.'); }
  return `<dl class="figures">${out.join('')}</dl>`;
}

function churnClaim(r) {
  const c = r.claims.churn, n = r.claims.nrr; let h = '';
  if (c) h += c.withheld ? `<p>The seller claims ${pct(c.claim, 2)} monthly churn. ${esc(c.withheld)}</p>` : `<p>The seller claims ${pct(c.claim, 2)} monthly churn. "Churn" is measured in several ways, so each is shown.</p><div class="scroll"><table><thead><tr><th>Way of measuring</th><th class="n">From the file</th><th>Close to the claim?</th></tr></thead><tbody>${c.ways.map((w) => `<tr><td>${esc(w.text)}</td><td class="n">${pct(w.value, 2)}</td><td>${w.matches ? 'Yes' : 'No'}</td></tr>`).join('')}</tbody></table></div>`;
  if (n) h += `<p>The seller claims ${pct(n.claim)} net revenue retention. ${n.rebuilt === null ? esc(n.withheld) : `The file gives ${pct(n.rebuilt)}.`}</p>`;
  return h ? `<section><h2>Churn and retention claims</h2>${h}</section>` : '';
}

function chart(r) {
  const list = r.months.slice(-24), top = Math.max(...list.map((m) => m.closing), 1), unit = 10 ** Math.floor(Math.log10(top / 4)), step = [1, 2, 2.5, 5, 10].map((k) => k * unit).find((k) => k * 4 >= top), max = Math.ceil(top / step) * step;
  const W = 760, H = 250, L = 62, B = 34, T = 20, slot = (W - L) / list.length, bar = Math.min(24, slot - 4), y = (v) => T + (H - T - B) * (1 - v / max);
  let s = '';
  for (let v = 0; v <= max + 1; v += step) s += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${esc(money(v, r.currency, { whole: true }))}</text>`;
  list.forEach((m, i) => {
    const x = L + i * slot + (slot - bar) / 2, h = Math.max(0, y(0) - y(m.closing)), q = Math.min(4, h);
    s += `<g class="bar" tabindex="0" role="img" aria-label="${esc(`${m.label}: ${money(m.closing, r.currency)}, ${m.customers} customers`)}" data-tip="${esc(`${m.label}\n${money(m.closing, r.currency)}\n${m.customers} customers`)}"><rect x="${L + i * slot}" y="${T}" width="${slot}" height="${H - T - B}" fill="transparent"/><path d="M${x},${y(0)}v${-(h - q)}q0,${-q} ${q},${-q}h${bar - 2 * q}q${q},0 ${q},${q}v${h - q}z" class="${m.partial ? 'part' : 'full'}"/><title>${esc(`${m.label}: ${money(m.closing, r.currency)}, ${m.customers} customers`)}</title></g>`;
    if (i % Math.ceil(list.length / 8) === (list.length - 1) % Math.ceil(list.length / 8)) s += `<text x="${Math.min(x + bar / 2, W - 28)}" y="${H - 12}" text-anchor="middle">${esc(m.label.slice(0, 8))}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="MRR at the end of each month">${s}</svg>${r.now.partial ? '<p class="quiet">The lighter bar is the month in progress.</p>' : ''}`;
}

function bridge(r, live) {
  const list = r.months.slice(-13), hide = !!r.withheld.churn, $ = (v, m, kind) => { const t = v ? money(v, r.currency) : '0'; return live && v ? `<button type="button" class="link" data-ev="${m.i}:${kind}">${t}</button>` : t; };
  const col = [['opening', 'Opening'], ['new', 'New'], ['reactivated', 'Returned'], ['expansion', 'Upgrades'], ['contraction', 'Downgrades'], ['churned', 'Lost'], ['closing', 'Closing']];
  return `<div class="scroll"><table class="bridge"><thead><tr><th>Month</th>${col.map(([, t]) => `<th class="n">${t}</th>`).join('')}<th class="n">Customers lost</th></tr></thead><tbody>${list.map((m) => `<tr><th scope="row">${esc(m.label)}</th>${m.baseline ? `<td colspan="6" class="quiet">First month in the file</td><td class="n">${money(m.closing, r.currency)}</td><td></td>` : col.map(([k]) => `<td class="n">${hide && ['churned', 'contraction', 'reactivated'].includes(k) ? '—' : k === 'opening' || k === 'closing' ? money(m[k], r.currency) : $(m[k], m, k)}</td>`).join('') + `<td class="n">${hide ? '—' : `${m.churnedCustomers} of ${m.openingCustomers}`}</td>`}</tr>`).join('')}</tbody></table></div>
<p class="quiet">Opening, plus new, returned and upgrades, minus downgrades and lost, equals closing in every row.${r.mode === 'subscriptions' ? " Upgrades and downgrades here only reflect added or removed subscriptions, because the file has today's prices only." : ''}</p>`;
}

function cohortTable(r) {
  if (r.withheld.churn) return `<p>${esc(r.withheld.churn)}</p>`;
  if (!r.cohorts.length) return '<p>No customer started inside the period this file covers, so there are no cohorts to follow.</p>';
  const list = r.cohorts.slice(-18), ages = Math.min(13, Math.max(...r.cohorts.map((c) => c.logos.length)));
  const shade = (v) => `style="--s:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%" class="n heat${v > 0.62 ? ' dark' : ''}"`;
  return `<div class="scroll"><table class="cohort"><thead><tr><th>First paid</th><th class="n">Customers</th>${Array.from({ length: ages }, (_, a) => `<th class="n">${a}</th>`).join('')}</tr></thead><tbody>
<tr class="all"><th scope="row">All months</th><td class="n">${r.byAge[0].customers}</td>${r.byAge.slice(0, ages).map((a) => `<td ${shade(a.logo)}>${Math.round(a.logo * 100)}</td>`).join('')}${'<td></td>'.repeat(Math.max(0, ages - r.byAge.length))}</tr>
${list.map((c) => `<tr><th scope="row">${esc(c.label)}</th><td class="n">${c.size}</td>${Array.from({ length: ages }, (_, a) => (a < c.logos.length ? `<td ${shade(c.logos[a] / c.size)}>${Math.round((c.logos[a] / c.size) * 100)}</td>` : '<td></td>')).join('')}</tr>`).join('')}</tbody></table></div>
<p class="quiet">Percent of customers still paying, by months since the first paid month. Empty cells have not happened yet. "All months" uses only cohorts old enough to have reached that age.${r.cohorts.length > 18 ? ' The latest 18 are shown; the CSV has all of them.' : ''}</p>`;
}

function checksList(r, name, cap) {
  const item = (c) => { const [icon, word] = STATUS[c.status], ev = c.rows?.length ? evidence(c.rows, r, name, cap) : c.lines?.length ? `<ul class="lines">${c.lines.slice(0, 50).map((l) => `<li>Row ${l.line}: ${esc(l.why)}</li>`).join('')}</ul>` : '';
    return `<li class="check ${c.status}"><span class="mark" title="${word}" aria-label="${word}">${icon}</span><div><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p>${ev ? `<details><summary>Show the ${c.rows ? `${c.rows.length} ${c.rows.length === 1 ? 'entry' : 'entries'}` : 'rows'}</summary>${ev}</details>` : ''}</div></li>`; };
  const open = r.checks.filter((c) => c.status !== 'pass'), fine = r.checks.filter((c) => c.status === 'pass');
  return `<ul class="checks">${open.map(item).join('')}</ul>${fine.length ? `<details class="passed"><summary>${fine.length} ${fine.length === 1 ? 'check' : 'checks'} passed</summary><ul class="checks">${fine.map(item).join('')}</ul></details>` : ''}`;
}

function method(r) {
  const s = r.settings, subs = r.mode === 'subscriptions', L = [];
  if (subs) L.push(`<li><b>Counted as paying:</b> active${s.includePastDue ? ' and past-due' : ''} subscriptions${s.includeTrials ? ', free trials' : ''}${s.includeUnpaid ? ', unpaid accounts' : ''}. ${s.includeTrials ? '' : 'Free trials are left out until the trial ends. '}${s.includePastDue ? '' : 'Past-due accounts stop counting at the start of the unpaid period. '}${s.includeUnpaid ? '' : 'Unpaid accounts stop counting at the start of the unpaid period. '}A customer set to cancel counts until the paid period ends.</li>`,
    `<li><b>Tax</b> ${s.keepTax ? 'is left in where prices include it' : 'is removed where the file says prices include it'}. <b>Quantity</b> ${s.ignoreQty ? 'is ignored' : 'multiplies the price'}.</li>`,
    `<li><b>Same customer</b> means the same ${s.identity === 'email' ? 'email address' : 'customer ID'}.</li>`);
  const co = Object.entries(s.coupons).filter(([, v]) => v !== '' && v !== null); if (co.length) L.push(`<li><b>Coupon discounts entered by hand:</b> ${co.map(([k, v]) => `${esc(k)} ${esc(v)}%`).join(', ')}. Applied to the whole life of the subscription.</li>`);
  const fx = Object.entries(s.fx).filter(([, v]) => v > 0); if (fx.length) L.push(`<li><b>Exchange rates entered by hand:</b> ${fx.map(([k, v]) => `1 ${esc(k)} = ${esc(v)} ${esc(r.currency)}`).join(', ')}.</li>`);
  return `<ul class="method">${L.join('')}</ul>`;
}

function workings(r) {
  const $ = (v) => money(v, r.currency), n = (v) => v.toLocaleString('en-US'), x = r.rates, a = r.annual, top = r.active[0], t = r.tie, subs = r.mode === 'subscriptions', L = [];
  const add = (name, how, sum) => L.push(`<tr><th scope="row">${name}</th><td>${how}</td><td>${sum}</td></tr>`);
  add('MRR', subs ? 'Price times quantity, turned into a monthly amount and added up at the last moment of the day or month (UTC). Yearly prices are divided by 12, weekly multiplied by 52/12, daily by 365/12.' : 'The amounts in your table for the last month, added up.', `${n(r.accounting.find((g) => g.id === 'counted')?.count || 0)} rows add up to ${$(r.now.closing)}`);
  if (r.now.customers) add('Average per customer', 'MRR divided by paying customers.', `${$(r.now.closing)} ÷ ${n(r.now.customers)} = ${$(r.now.closing / r.now.customers)}`);
  if (r.withheld.churn) add('Customer churn', 'Customers lost divided by customers at the start of the month.', 'Withheld');
  else if (x.opened) add('Customer churn a month', `Customers lost divided by customers at the start of each month, over ${x.months} complete months (${esc(x.from)} to ${esc(x.to)}). The range is a 95% Wilson interval.`, `${n(x.lost)} ÷ ${n(x.opened)} = ${pct(x.customerChurn, 2)}`);
  if (a && !r.withheld.churn) add('Customers kept for a year', `Customers paying in ${esc(a.from)} who were still paying in ${esc(a.to)}.`, `${n(a.kept)} ÷ ${n(a.customers)} = ${pct(a.logo)}`);
  if (r.withheld.nrr) add('Net revenue retention', 'MRR now from customers who paid 12 months ago, divided by their MRR then.', 'Withheld');
  else if (a) { add('Net revenue retention', `MRR in ${esc(a.to)} from customers who paid in ${esc(a.from)}, divided by their MRR then.`, `${$(a.end)} ÷ ${$(a.start)} = ${pct(a.nrr)}`); add('Gross revenue retention', 'The same, but a customer who pays more now counts only at the old amount.', `${$(a.capped)} ÷ ${$(a.start)} = ${pct(a.grr)}`); }
  if (!r.withheld.churn && r.byAge.length > 1) add('Cohort percentages', 'Customers still paying at each age, divided by all customers in cohorts old enough to have reached it.', `Month 1: ${n(r.byAge[1].kept)} ÷ ${n(r.byAge[1].customers)} = ${pct(r.byAge[1].logo)}`);
  if (top) add('Largest customer', "That customer's MRR divided by total MRR.", `${$(top.mrr[r.now.i])} ÷ ${$(r.now.closing)} = ${pct(r.concentration.top)}`);
  if (t) add('Backed by a payment', `Each customer's MRR counts when successful payments, after refunds, cover at least 99% of the price within one billing period plus ${LIMITS.graceDays} days.`, `${$(t.backed)} backed + ${$(t.part)} part paid + ${$(t.none)} not found + ${$(t.unknown)} outside the file = ${$(t.total)}`);
  return `<div class="scroll"><table class="work-out"><thead><tr><th>Number</th><th>How it is worked out</th><th>In this report</th></tr></thead><tbody>${L.join('')}</tbody></table></div>`;
}

function rowsAccount(r, name, cap) {
  const n = (v) => v.toLocaleString('en-US'), out = r.accounting.filter((g) => !g.used), left = out.reduce((a, g) => a + g.count, 0), total = r.accounting.reduce((a, g) => a + g.count, 0);
  const pay = r.tie, lines = r.paymentsUnread;
  return `<h3>${esc(r.files.data.name)}</h3><div class="scroll"><table class="rows"><thead><tr><th>What happened to the row</th><th class="n">Rows</th></tr></thead><tbody>${r.accounting.map((g) => `<tr><td>${esc(g.text)}</td><td class="n">${n(g.count)}</td></tr>`).join('')}<tr class="all"><th scope="row">All rows in the file</th><td class="n">${n(total)}</td></tr></tbody></table></div>
${left ? `<details><summary>Show the ${n(left)} ${left === 1 ? 'row' : 'rows'} left out of MRR</summary>${evidence(out.flatMap((g) => g.rows), r, (k, l) => (k ? name(k, l) : 'Not known'), cap).replace('<th class="n">MRR</th>', '<th></th>')}</details>` : '<p>No rows were left out.</p>'}
${pay ? `<h3 class="next">${esc(r.files.payments.name)}</h3><div class="scroll"><table class="rows"><thead><tr><th>What happened to the row</th><th class="n">Rows</th></tr></thead><tbody>${pay.accounting.map(([t, c]) => `<tr><td>${esc(t)}</td><td class="n">${n(c)}</td></tr>`).join('')}<tr class="all"><th scope="row">All rows in the file</th><td class="n">${n(pay.totalRows)}</td></tr></tbody></table></div>${lines.length ? `<details><summary>Show the ${n(lines.length)} unreadable ${lines.length === 1 ? 'row' : 'rows'}</summary><ul class="lines">${lines.slice(0, cap).map((l) => `<li>Row ${l.line}: ${esc(l.why)}</li>`).join('')}</ul></details>` : ''}` : ''}`;
}

// Shown on screen only: the figures to hold against Stripe's own dashboard.
function compare(r) {
  const list = r.months.slice(Math.max(0, r.full - 2), r.full + 1).reverse(), hide = !!r.withheld.churn; if (!list.length) return '';
  return `<details class="compare no-print"><summary>Figures to compare with your Stripe dashboard</summary><div class="scroll"><table><thead><tr><th>Month end (UTC)</th><th class="n">MRR</th><th class="n">Paying customers</th><th class="n">New customers</th><th class="n">Customers lost</th><th class="n">Churn, Stripe's formula</th></tr></thead><tbody>${list.map((m) => `<tr><th scope="row">${esc(m.label)}</th><td class="n">${money(m.closing, r.currency)}</td><td class="n">${m.customers}</td><td class="n">${m.newCustomers}</td><td class="n">${hide ? 'Withheld' : m.churnedCustomers}</td><td class="n">${hide ? 'Withheld' : pct(m.churnedCustomers / (m.openingCustomers + m.newCustomers), 2)}</td></tr>`).join('')}</tbody></table></div><p class="quiet">Stripe divides customers lost by customers at the start plus new ones. Its charts use your account's time zone and its downloaded reports use UTC, so compare with the downloaded reports.</p></details>`;
}

const fileRow = (label, f) => (f ? `<tr><th scope="row">${label}</th><td>${esc(f.name)}<br><span class="quiet">${esc(f.source)}</span></td><td class="n">${f.size.toLocaleString('en-US')} bytes</td><td class="hash">${esc(f.sha256)}</td></tr>` : '');

export function renderReport(r, { mask = true, live = false, company = '', sample = false, cap = 25, made = null } = {}) {
  const name = namer(r, mask), asks = r.checks.filter((c) => c.ask && c.status !== 'pass').map((c) => c.ask);
  if (r.claims.mrr && !r.claims.mrr.matches) asks.unshift('How exactly was the MRR figure worked out, and on what date?');
  const k = r.concentration;
  return `${sample ? '<p class="made">Made-up company. Every customer, price and payment here was generated to show how the report works.</p>' : ''}
<header class="top"><p>${company ? `${esc(company)}, revenue check` : 'Revenue check'} on ${dateLabel(r.asOf)}</p><h1>${esc(headline(r))}</h1></header>
${statement(r)}${figures(r)}${live ? compare(r) : ''}
<section><h2>What needs attention</h2>${checksList(r, name, cap)}</section>
${asks.length ? `<section><h2>Questions to send the seller</h2><ol class="asks">${[...new Set(asks)].map((a) => `<li>${esc(a)}</li>`).join('')}</ol></section>` : ''}
${churnClaim(r)}
<section><h2>MRR at each month end</h2>${chart(r)}${bridge(r, live)}</section>
<section><h2>How long customers stay</h2>${cohortTable(r)}</section>
<section><h2>Largest customers</h2><p>The top customer is ${pct(k.top)} of MRR, the top five ${pct(k.five)} and the top ten ${pct(k.ten)}.</p>${evidence(k.rows.map((x) => ({ ...x, detail: `${x.detail} of MRR` })), r, name)}</section>
${r.renewals ? `<section><h2>Long plans coming up for renewal</h2><div class="scroll"><table><thead><tr><th>Month</th><th class="n">Subscriptions</th><th class="n">MRR up for renewal</th></tr></thead><tbody>${r.renewals.map((x) => `<tr><th scope="row">${esc(x.label)}</th><td class="n">${x.count}</td><td class="n">${money(x.mrr, r.currency)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
${r.reasons.length ? `<section><h2>Why subscriptions ended, last 12 months</h2><div class="scroll"><table><thead><tr><th>Reason in the file</th><th class="n">Subscriptions</th><th class="n">MRR</th></tr></thead><tbody>${r.reasons.map((x) => `<tr><td>${esc(x.reason.replace(/_/g, ' '))}</td><td class="n">${x.count}</td><td class="n">${money(x.mrr, r.currency)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
<section><h2>Where the data came from</h2><div class="scroll"><table class="files"><tbody>${fileRow('Revenue', r.files.data)}${fileRow('Payments', r.files.payments)}</tbody></table></div>
<p class="quiet">The long codes are SHA-256 fingerprints. Anyone with the same files can confirm they have not changed since this report. Retention Lab ${esc(r.version)}${made ? `, made ${esc(made)}` : ''}.</p></section>
<section><h2>Where every row went</h2>${rowsAccount(r, name, cap)}</section>
<section><h2>How each number was worked out</h2>${workings(r)}<h3 class="next">What was counted</h3>${method(r)}</section>
<section class="limits"><h2>What this report cannot tell you</h2><p>It checks the files it was given. It cannot tell whether someone edited a file before sending it. Watch the seller make the export on a screen share, and match payouts to bank statements. This is not an audit, a valuation or financial advice.</p><p>${EARLY}</p></section>`;
}

export function standalone(r, css, options) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:"><title>Revenue check ${isoDay(r.asOf)}</title><style>${css}</style></head><body><main class="report">${renderReport(r, { ...options, live: false })}</main></body></html>`;
}

// A cell starting with = + - or @ could run as a formula in Excel, so text cells get a leading apostrophe.
const cell = (v) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => `\uFEFF${rows.map((x) => x.map(cell).join(',')).join('\r\n')}\r\n`;

export function monthlyCsv(r) {
  const u = Number(money(1, r.currency).replace(/[^\d.]/g, '')) || 0.01, v = (x) => +(x * u).toFixed(3), hide = !!r.withheld.churn;
  return csv([['Month', 'Currency', 'Opening MRR', 'New', 'Returned', 'Upgrades', 'Downgrades', 'Lost', 'Closing MRR', 'Customers at start', 'New customers', 'Returned customers', 'Lost customers', 'Customers at end'],
    ...r.months.map((m) => [m.label, r.currency, v(m.opening), v(m.new), hide ? '' : v(m.reactivated), v(m.expansion), hide ? '' : v(m.contraction), hide ? '' : v(m.churned), v(m.closing), m.openingCustomers, m.newCustomers, hide ? '' : m.reactivatedCustomers, hide ? '' : m.churnedCustomers, m.customers]),
    ...(hide ? [] : [[], ['First paid', 'Customers', ...r.byAge.map((a) => `Month ${a.age}`)], ...r.cohorts.map((c) => [c.label, c.size, ...c.logos])])]);
}
export function exceptionsCsv(r, mask) {
  const name = namer(r, mask), u = Number(money(1, r.currency).replace(/[^\d.]/g, '')) || 0.01;
  return csv([['Check', 'Result', 'Customer', 'What the file shows', 'File rows', `MRR (${r.currency})`],
    ...r.checks.flatMap((c) => [...(c.rows || []).map((x) => [c.title, STATUS[c.status][1], name(x.key, x.label), x.detail, x.lines.join(' '), +(x.mrr * u).toFixed(3)]), ...(c.lines || []).map((l) => [c.title, STATUS[c.status][1], '', l.why, String(l.line), ''])]),
    ...r.accounting.filter((g) => !g.used && g.id !== 'unread').flatMap((g) => g.rows.map((x) => ['Rows left out of MRR', 'Left out', name(x.key, x.label), x.detail, x.lines.join(' '), ''])),
    ...r.paymentsUnread.map((l) => ['Payments file', 'Left out', '', l.why, String(l.line), ''])]);
}
