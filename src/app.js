import { openTable, recognise, suggestMapping, withFormats, readTable, missingFields, FIELDS } from './importers.js';
import { analyse, fingerprintOf, money, VERSION } from './engine.js';
import { parseDate, isoDay, sha256, dateLabel } from './parse.js';
import { renderReport, standalone, monthlyCsv, exceptionsCsv, evidence, namer, esc, EARLY } from './report.js';
import { errorReport } from './diagnostics.js';
import { makeSample, SAMPLE_CLAIMS } from './sample.js';

const $ = (id) => document.getElementById(id), show = (id) => { for (const x of ['start', 'mapping', 'work']) $(x).hidden = x !== id; };
const blank = () => ({ data: null, payments: null, claims: {}, settings: {}, company: '', sample: false, mask: true, maps: {}, expected: null });
let S = blank(), R = null, role = 'data', previous = 'start';
let lastError = null, seen = {}; // what the error report may count, never quote
const fail = (e, { plain = false } = {}) => { $('error').textContent = e ? e.message || String(e) : ''; lastError = e && !plain ? e : null;
  if (lastError) { const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = 'Make an error report'; b.onclick = showErrorReport; $('error').append(' ', b); }
  if (e) $('error').scrollIntoView({ block: 'center' }); };
const bytesOf = (text) => new TextEncoder().encode(text);

// ---------- opening files
function pick(which) { role = which; seen = {}; $('file').value = ''; $('file').click(); }
async function take(file) {
  if (!file) return;
  fail(null);
  try {
    if (/\.json$/i.test(file.name)) return openProject(JSON.parse(await file.text()));
    if (file.size > 150e6) throw new Error('This file is over 150 MB, which is more than a browser tab can handle safely. Export a shorter period.');
    route(openTable(new Uint8Array(await file.arrayBuffer()), file.name));
  } catch (e) { fail(e); }
}
function route(table) {
  const info = recognise(table); seen = { table, info }; const saved = S.expected?.maps?.[role];
  if (role === 'data' && info.kind === 'payments') throw new Error('This is a payments export. Open the subscriptions export first (in Stripe: Billing, Subscriptions, Export, with every status selected). You can add payments afterwards.');
  if (role === 'payments' && info.kind !== 'payments' && info.kind !== 'unknown') throw new Error('This looks like a revenue file, not a list of payments. In Stripe, export it from Payments.');
  const kind = role === 'payments' ? 'payments' : info.kind === 'unknown' ? 'subscriptions' : info.kind;
  if (saved && saved.kind === kind) return finish(table, saved);
  const map = suggestMapping(table, kind, info);
  if (info.sure && !missingFields(map).length && !map.decimalUnclear && !map.dateUnclear) return finish(table, map);
  mapping(table, map, info);
}
function finish(table, map) {
  seen.map = map;
  const read = readTable(table, map);
  if (role === 'data') { const keep = S.expected ? S : { ...blank(), maps: {} }; S = { ...keep, data: read, sample: false }; if (!S.expected) { S.payments = null; S.claims = {}; } } else S.payments = read;
  S.maps[role] = map;
  if (S.expected && S.expected.files?.payments && role === 'data') { role = 'payments'; run(); fail(new Error(`Now open the payments file "${S.expected.files.payments.name}" to finish checking this project.`), { plain: true }); return; }
  run();
  if (S.expected) verify();
}

function mapping(table, map, info) {
  previous = R ? 'work' : 'start';
  const el = $('mapping'), kind = map.kind, options = (v) => `<option value="-1">Not in this file</option>${table.headers.map((h, i) => `<option value="${i}"${i === v ? ' selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('')}`;
  const need = { subscriptions: ['customer', 'amount', 'start'], payments: ['customer', 'amount', 'date'], monthly: map.wideMonths ? ['customer'] : ['customer', 'month', 'mrr'] }[kind];
  const fields = FIELDS[kind].filter(([f, , a]) => a.length && !(map.wideMonths && ['month', 'mrr'].includes(f)));
  el.innerHTML = `<h1>Match the columns</h1><p>${info.kind === 'unknown' ? 'This layout is new, so please say what each column holds.' : `This looks like: ${esc(info.source.toLowerCase())}. Check the columns before going on.`} Nothing is guessed for you after this step.</p>
  ${role === 'data' ? `<div class="grid"><label><span>What is one row?</span><select id="m-kind"><option value="subscriptions"${kind === 'subscriptions' ? ' selected' : ''}>One subscription</option><option value="monthly"${kind === 'monthly' ? ' selected' : ''}>${info.wideMonths ? 'One customer, a column per month' : 'One customer in one month'}</option></select></label></div>` : ''}
  <div class="scroll"><table class="preview"><thead><tr>${table.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${table.rows.slice(0, 5).map((r) => `<tr>${r.cells.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="grid">${fields.map(([f, label]) => `<label class="${need.includes(f) ? 'need' : ''}"><span>${label}${need.includes(f) ? ' (needed)' : ''}</span><select data-col="${f}">${options(map.cols[f])}</select></label>`).join('')}
  ${kind === 'subscriptions' ? `<label id="m-int"><span>If there is no interval column, every price is</span><select id="m-fixed"><option value="month">Monthly</option><option value="year">Yearly</option><option value="quarter">Quarterly</option></select></label>` : ''}</div>
  <h2 style="margin-top:2rem">How numbers and dates are written</h2>
  <div class="grid"><label><span>Decimal mark</span><select id="m-dec"><option value="">Work it out from the file</option><option value=".">1,234.50 (point)</option><option value=",">1.234,50 (comma)</option></select></label>
  <label><span>Order of dates like 03/04/2026</span><select id="m-date"><option value="">Work it out from the file</option><option value="dmy">Day first: 3 April</option><option value="mdy">Month first: 4 March</option></select></label></div>
  <label class="tick"><input type="checkbox" id="m-cents"> Amounts are in cents (1999 means 19.99)</label>
  <div class="actions"><button class="btn" id="m-go" type="button">Use these columns</button><button class="btn plain" id="m-back" type="button">Go back</button></div><p><button class="link" id="m-report" type="button">Make an error report</button></p>`;
  show('mapping'); scrollTo(0, 0);
  $('m-kind')?.addEventListener('change', (e) => { const k = e.target.value; mapping(table, suggestMapping(table, k, k === 'monthly' ? info : {}), { ...info, kind: k === info.kind ? info.kind : 'unknown' }); });
  $('m-report').onclick = showErrorReport;
  $('m-back').onclick = () => { fail(null); show(previous); };
  $('m-go').onclick = () => {
    fail(null);
    try {
      const cols = { ...map.cols }; el.querySelectorAll('[data-col]').forEach((s) => { cols[s.dataset.col] = +s.value; });
      const next = withFormats(table, { ...map, cols, cents: $('m-cents').checked, fixedInterval: $('m-fixed')?.value || 'month' });
      if (!$('m-date').value && next.dateUnclear) throw new Error('The dates could be day first or month first. Choose the order below.');
      if (!$('m-dec').value && next.decimalUnclear) throw new Error('The amounts could use a decimal point or a comma. Choose the decimal mark below.');
      if ($('m-dec').value) next.decimal = $('m-dec').value;
      if ($('m-date').value) next.dateOrder = $('m-date').value;
      finish(table, next);
    } catch (e) { fail(e); }
  };
}

// ---------- the report
const options = () => ({ mask: S.mask, company: S.company, sample: S.sample });
function run({ panel = true } = {}) {
  try {
    R = analyse(S); fail(null);
    $('report').innerHTML = renderReport(R, { ...options(), live: true });
    if (panel) drawPanel();
    if ($('work').hidden) { show('work'); scrollTo(0, 0); $('report').focus({ preventScroll: true }); }
  } catch (e) { fail(e); }
}

function drawPanel() {
  const c = S.claims, s = R.settings, subs = R.mode === 'subscriptions', v = (x) => esc(x ?? '');
  const others = R.currencies.filter((x) => x !== R.currency);
  $('panel').innerHTML = `
  <fieldset><legend>What the seller claims</legend>
    <label class="field"><span>MRR (${esc(R.currency)})</span><input data-claim="mrr" inputmode="decimal" value="${v(c.mrr)}"></label>
    <label class="field"><span>Customers</span><input data-claim="customers" inputmode="numeric" value="${v(c.customers)}"></label>
    <label class="field"><span>Monthly churn %</span><input data-claim="churn" inputmode="decimal" value="${v(c.churn)}"></label>
    <label class="field"><span>Net revenue retention %</span><input data-claim="nrr" inputmode="decimal" value="${v(c.nrr)}"></label></fieldset>
  ${subs ? `<fieldset><legend>Payments</legend>${S.payments ? `<p>Using ${esc(S.payments.file.name)}: ${S.payments.items.length.toLocaleString('en-US')} rows${S.payments.rejected.length ? `, ${S.payments.rejected.length} unreadable` : ''}.</p>` : '<p>Add the payments export to see whether each customer really paid.</p>'}<button class="btn${S.payments ? ' plain' : ''}" data-do="payments" type="button">${S.payments ? 'Change payments file' : 'Add payments file'}</button></fieldset>` : ''}
  <fieldset><legend>How it is counted</legend>
    <label class="field"><span>Report date</span><input type="date" data-set="asOf" value="${isoDay(R.asOf)}"></label>
    ${subs ? `<label class="field tall"><span>Same customer means</span><select data-set="identity"><option value="id">Same customer ID</option><option value="email"${s.identity === 'email' ? ' selected' : ''}>Same email</option></select></label>
    ${[['includePastDue', 'Count past-due accounts'], ['includeTrials', 'Count free trials'], ['includeUnpaid', 'Count unpaid accounts'], ['ignoreQty', 'Price already covers the full quantity'], ['keepTax', 'Keep tax in the price']].map(([k, t]) => `<label class="tick"><input type="checkbox" data-set="${k}"${s[k] ? ' checked' : ''}> ${t}</label>`).join('')}
    ${[...new Set([...R.coupons, ...Object.keys(s.coupons)])].slice(0, 12).map((k) => `<label class="field"><span>Coupon ${esc(k)}, % off</span><input data-coupon="${esc(k)}" inputmode="decimal" value="${v(s.coupons[k])}"></label>`).join('')}` : ''}
    ${others.length ? `<label class="field"><span>Report in</span><select data-set="base">${R.currencies.map((x) => `<option${x === R.currency ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>${others.map((x) => `<label class="field"><span>1 ${esc(x)} in ${esc(R.currency)}</span><input data-fx="${esc(x)}" inputmode="decimal" value="${v(s.fx[x])}"></label>`).join('')}` : ''}</fieldset>
  <fieldset><legend>Save</legend>
    <label class="field tall"><span>Business name on the report</span><input data-company value="${v(S.company)}"></label>
    <label class="tick"><input type="checkbox" data-mask${S.mask ? ' checked' : ''}> Hide customer names</label>
    <button class="btn" data-do="html" type="button">Save report</button><button class="btn plain" data-do="print" type="button">Print or save as PDF</button>
    <button class="btn plain" data-do="months" type="button">Monthly numbers (CSV)</button><button class="btn plain" data-do="issues" type="button">Exceptions (CSV)</button>
    <button class="btn plain" data-do="project" type="button">Save project</button></fieldset>
  <p><button class="link" data-do="data" type="button">Open a different export</button></p><p><button class="link" data-do="error" type="button">Make an error report</button></p>`;
}

const number = (raw) => { const t = raw.trim().replace(/[\s,%$€£₹]/g, ''); if (t === '') return ''; const n = Number(t); if (!Number.isFinite(n) || n < 0) throw new Error(`"${raw}" is not a number. Use digits and a decimal point, such as 14200.50.`); return n; };
$('panel').addEventListener('change', (e) => {
  const t = e.target, d = t.dataset; fail(null);
  try {
    let panel = false;
    if (d.claim) S.claims[d.claim] = number(t.value);
    else if (d.coupon) { const n = number(t.value); if (n > 100) throw new Error('A discount cannot be more than 100%.'); S.settings.coupons = { ...S.settings.coupons, [d.coupon]: n }; }
    else if (d.fx) S.settings.fx = { ...S.settings.fx, [d.fx]: number(t.value) };
    else if (d.set === 'asOf') { if (!t.value) return; S.settings.asOf = parseDate(t.value); }
    else if (d.set === 'base') { S.settings.base = t.value; S.settings.fx = {}; S.claims.mrr = ''; panel = true; }
    else if (d.set) S.settings[d.set] = t.type === 'checkbox' ? t.checked : t.value;
    else if ('company' in d) S.company = t.value;
    else if ('mask' in d) S.mask = t.checked;
    run({ panel });
  } catch (x) { fail(x); }
});

function save(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const css = () => document.querySelector('style').textContent;
$('panel').addEventListener('click', (e) => {
  const what = e.target.closest('[data-do]')?.dataset.do; if (!what) return;
  const day = isoDay(R.asOf), today = dateLabel(Date.now());
  if (what === 'payments' || what === 'data') { if (what === 'data') S.expected = null; pick(what); }
  if (what === 'error') showErrorReport();
  if (what === 'html') save(`revenue-check-${day}.html`, standalone(R, css(), { ...options(), cap: 200, made: today }), 'text/html');
  if (what === 'print') print();
  if (what === 'months') save(`monthly-mrr-${day}.csv`, monthlyCsv(R), 'text/csv');
  if (what === 'issues') save(`exceptions-${day}.csv`, exceptionsCsv(R, S.mask), 'text/csv');
  if (what === 'project') save(`revenue-check-${day}.json`, JSON.stringify({ type: 'retention-lab-project', version: VERSION, company: S.company, sample: S.sample, mask: S.mask, files: R.files, maps: S.maps, claims: S.claims, settings: R.settings, result: sha256(fingerprintOf(R)) }, null, 2), 'application/json');
});

function openProject(p) {
  if (p?.type !== 'retention-lab-project' || !p.files?.data) throw new Error('This JSON file is not a saved project from Retention Lab.');
  S = { ...blank(), claims: { ...p.claims }, settings: { ...p.settings }, company: String(p.company || ''), mask: p.mask !== false, expected: p };
  if (p.sample) return openSample(p);
  role = 'data'; show('start');
  fail(new Error(`Project opened. Now open "${p.files.data.name}" so it can be recalculated. Saved projects never contain customer data.`), { plain: true });
}
function verify() {
  const p = S.expected, same = (a, b) => (!a && !b) || a?.sha256 === b?.sha256, problems = [];
  if (!same(p.files.data, R.files.data)) problems.push('the revenue file is not the same file');
  if (!same(p.files.payments, R.files.payments)) problems.push('the payments file is not the same file');
  if (p.version !== VERSION) problems.push(`it was saved with version ${p.version} and this is ${VERSION}`);
  const equal = sha256(fingerprintOf(R)) === p.result; S.expected = null;
  dialog(equal ? 'Every number matches the saved project' : 'The numbers differ from the saved project', `<p>${equal ? 'The report was recalculated from the original files and came out the same.' : 'The report on screen is the new calculation.'}${problems.length ? ` Note that ${esc(problems.join(', and '))}.` : ''}</p>`);
}
function openSample(expected = null) {
  const s = makeSample(), read = (text, name, which) => { const t = openTable(bytesOf(text), name), i = recognise(t), m = suggestMapping(t, i.kind, i); S.maps[which] = m; return readTable(t, m); };
  if (!expected) S = { ...blank(), claims: { ...SAMPLE_CLAIMS } };
  S.data = read(s.subscriptions, 'synthetic-stripe-subscriptions.csv', 'data'); S.payments = read(s.payments, 'synthetic-stripe-payments.csv', 'payments');
  S.sample = true; if (!expected) S.company = 'Example company'; run(); if (expected) verify();
}

// ---------- small things
function showErrorReport() {
  const step = !$('work').hidden ? 'reading the report' : !$('mapping').hidden ? 'matching columns' : seen.table || lastError ? 'opening a file' : '';
  const text = errorReport({ step, error: lastError, ...seen, data: S.data, payments: S.payments, result: R, ua: navigator.userAgent });
  dialog('Error report', `<p>This is everything in the report. Read it before you send it. It holds counts and fixed words only: no names, emails, IDs, amounts or file names.</p><pre class="diag" tabindex="0">${esc(text)}</pre><button class="btn" id="save-report" type="button">Save as a text file</button> `);
  $('save-report').onclick = () => save('error-report.txt', text, 'text/plain');
}
addEventListener('error', (e) => { if (e.error) fail(e.error); });
function dialog(title, body) { $('dialog').innerHTML = `<h2 id="dialog-title">${esc(title)}</h2>${body}<button class="btn" type="button">Close</button>`; $('dialog').querySelector('.btn:last-child').onclick = () => $('dialog').close(); $('dialog').showModal(); }
$('report').addEventListener('click', (e) => {
  const ev = e.target.closest('[data-ev]')?.dataset.ev; if (!ev) return;
  const [n, kind] = ev.split(':'), i = +n, m = R.months[i], was = (c) => (i ? c.mrr[i - 1] : 0);
  const test = { new: (c) => !was(c) && c.mrr[i] && c.first === i, reactivated: (c) => !was(c) && c.mrr[i] && c.first < i, churned: (c) => was(c) && !c.mrr[i], expansion: (c) => was(c) && c.mrr[i] > was(c), contraction: (c) => c.mrr[i] && c.mrr[i] < was(c) }[kind];
  const words = { new: 'New', reactivated: 'Returned', churned: 'Lost', expansion: 'Upgrades', contraction: 'Downgrades' }[kind];
  const rows = R.customers.filter(test).map((c) => ({ key: c.key, label: c.label, lines: c.lines, detail: `${money(was(c), R.currency)} before, ${money(c.mrr[i], R.currency)} after`, mrr: Math.abs(c.mrr[i] - was(c)) })).sort((a, b) => b.mrr - a.mrr);
  dialog(`${words} in ${m.label}: ${money(m[kind], R.currency)}`, evidence(rows, R, namer(R, S.mask)));
});
const tip = $('tip');
const place = (el, x, y) => { tip.textContent = el.dataset.tip; tip.hidden = false; tip.style.left = `${Math.min(x + 12, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${Math.max(8, y - tip.offsetHeight - 10)}px`; };
document.addEventListener('pointermove', (e) => { const b = e.target.closest?.('.bar'); if (b) place(b, e.clientX, e.clientY); else tip.hidden = true; });
document.addEventListener('focusin', (e) => { const b = e.target.closest?.('.bar'); if (b) { const r = b.getBoundingClientRect(); place(b, r.left, r.top + 30); } else tip.hidden = true; });

$('file').addEventListener('change', (e) => take(e.target.files[0]));
$('open').onclick = () => pick('data'); $('example').onclick = () => openSample();
$('home').onclick = (e) => { e.preventDefault(); fail(null); R = null; S = blank(); show('start'); };
$('early').textContent = EARLY;
const drop = $('drop');
for (const n of ['dragover', 'drop']) document.addEventListener(n, (e) => e.preventDefault());
drop.addEventListener('dragover', () => drop.classList.add('over')); drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { drop.classList.remove('over'); role = 'data'; take(e.dataTransfer.files[0]); });

// The example on the front page is calculated, not typed in.
(() => {
  openSampleQuiet();
  function openSampleQuiet() {
    const s = makeSample(), read = (text, name) => { const t = openTable(bytesOf(text), name), i = recognise(t); return readTable(t, suggestMapping(t, i.kind, i)); };
    const r = analyse({ data: read(s.subscriptions, 'a'), payments: read(s.payments, 'b'), claims: SAMPLE_CLAIMS });
    const box = document.createElement('div'); box.innerHTML = renderReport(r, {});
    $('hero').innerHTML = `<p class="quiet">Made-up company, to show what you get</p>`;
    const h = document.createElement('h2'); h.textContent = box.querySelector('h1').textContent; $('hero').append(h, box.querySelector('.statement'), box.querySelector('.after'));
  }
})();
