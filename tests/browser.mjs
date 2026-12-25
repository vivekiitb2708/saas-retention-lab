// Opens the built page from disk in a real browser and uses it like a person would.
// Needs Playwright: npm install --no-save playwright && npx playwright install
// Usage: node tests/browser.mjs [chromium|firefox|webkit]
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const playwright = await import(process.env.PLAYWRIGHT || 'playwright');
const which = process.argv[2] || 'chromium', engine = (playwright.default || playwright)[which];
const root = new URL('../', import.meta.url), dir = mkdtempSync(join(tmpdir(), 'rl-')), sample = (n) => fileURLToPath(new URL(`samples/${n}`, root));
const browser = await engine.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } }), problems = [], requests = [];
page.on('pageerror', (e) => problems.push(String(e))); page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url()); });
const open = async (button, file, input = '#file') => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]); await c.setFiles(file); };
const save = async (what) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(`[data-do="${what}"]`)]); const p = join(dir, d.suggestedFilename()); await d.saveAs(p); return p; };
const text = (s) => page.textContent(s), claim = async (k, v) => { await page.fill(`[data-claim="${k}"]`, v); await page.press(`[data-claim="${k}"]`, 'Tab'); };

await page.goto(new URL('index.html', root).href);
assert.match(await text('#hero'), /Made-up company/);

// Stripe export: straight to the report, then claims, then payments.
await open('#open', sample('synthetic-stripe-subscriptions.csv')); await page.waitForSelector('#report h1');
assert.match(await text('#report h1'), /supports \$14,446/);
await claim('mrr', '16,300'); await claim('customers', '180');
assert.match(await text('#report .statement'), /counting free trials/);
await open('[data-do="payments"]', sample('synthetic-stripe-payments.csv')); await page.waitForFunction(() => /Backed by/.test(document.querySelector('#report .statement').textContent));
assert.match(await text('#report .statement'), /\$13,071\.79/);
await page.fill('[data-coupon="EARLY20"]', '20'); await page.press('[data-coupon="EARLY20"]', 'Tab');
assert.doesNotMatch(await text('#report .statement'), /less than the full price/);
await claim('mrr', 'lots'); assert.match(await text('#error'), /not a number/); await claim('mrr', '16300'); assert.equal(await text('#error'), '');

// Error report: shown in full before saving, and free of customer details.
await page.click('[data-do="error"]'); const diag = await text('.diag'); assert.match(diag, /Paying customers: up to 500/); assert.doesNotMatch(diag, /@|cus_|billing|14,?446|\$/);
{ const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-report')]); const p = join(dir, 'e.txt'); await d.saveAs(p); assert.equal(readFileSync(p, 'utf8'), diag); }
await page.click('#dialog .btn:last-child');
await page.click('.compare summary'); assert.match(await text('.compare'), /Nov 2026/);

// Evidence behind a figure.
await page.click('[data-ev$=":churned"] >> nth=0'); assert.match(await text('#dialog'), /Lost in/); assert.match(await text('#dialog'), /row/); await page.click('#dialog .btn');

// Saved files.
const html = readFileSync(await save('html'), 'utf8'); assert.match(html, /Questions to send the seller/); assert.doesNotMatch(html, /<script|billing@/);
assert.match(readFileSync(await save('months'), 'utf8'), /Closing MRR/); assert.match(readFileSync(await save('issues'), 'utf8'), /No successful payment/);
const project = await save('project'); assert.doesNotMatch(readFileSync(project, 'utf8'), /billing@|cus_SAMPLE/);

// Reopen the project with the same files: every number must match.
await page.reload(); await open('#open', project); await page.waitForFunction(() => /Project opened/.test(document.querySelector('#error').textContent));
await open('#open', sample('synthetic-stripe-subscriptions.csv')); await page.waitForFunction(() => /payments file/.test(document.querySelector('#error').textContent));
await open('[data-do="payments"]', sample('synthetic-stripe-payments.csv')); await page.waitForSelector('#dialog[open]');
assert.match(await text('#dialog'), /Every number matches/); await page.click('#dialog .btn');

// Someone's own table with unclear dates: the page must ask before it calculates.
const own = join(dir, 'own.csv'); writeFileSync(own, 'Who;Fee;Billed;Joined;Left\nAcme;49,00;monthly;03/04/2026;\nBolt;99,00;monthly;05/04/2026;02/06/2026\n');
await page.click('#home'); await open('#open', own); await page.waitForSelector('#m-go');
for (const [f, v] of [['customer', '0'], ['amount', '1'], ['interval', '2'], ['start', '3'], ['ended', '4']]) await page.selectOption(`[data-col="${f}"]`, v);
await page.click('#m-go'); assert.match(await text('#error'), /day first or month first/);
await page.selectOption('#m-date', 'dmy'); await page.selectOption('#m-dec', ','); await page.click('#m-go'); await page.waitForSelector('#report h1');
assert.match(await text('#report .bridge'), /Apr 2026/); assert.match(await text('#report .bridge'), /\$148\.00/);

// Phone width must not scroll sideways.
await page.setViewportSize({ width: 375, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways on a phone');
assert.deepEqual(problems, []); assert.deepEqual(requests, [], 'the page made a network request');
await browser.close(); console.log(`${which}: page works from disk, saved project reproduces, no network requests`);
