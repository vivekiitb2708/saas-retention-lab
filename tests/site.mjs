// Serves the repository the way GitHub Pages does, then checks the front page, the old dashboard and every link.
// Usage: node tests/site.mjs [chromium|firefox|webkit]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EARLY } from '../src/report.js';
const root = fileURLToPath(new URL('../', import.meta.url)), base = '/saas-retention-lab/';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer((q, s) => {
  let f = decodeURIComponent(q.url.split(/[?#]/)[0]); if (!f.startsWith(base)) { s.writeHead(404).end(); return; }
  f = join(root, f.slice(base.length)); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) { s.writeHead(404).end(); return; } s.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
}).listen(0);
const site = `http://localhost:${server.address().port}${base}`;
const playwright = await import(process.env.PLAYWRIGHT || 'playwright'), which = process.argv[2] || 'chromium';
const browser = await (playwright.default || playwright)[which].launch(), page = await browser.newPage(), bad = [];
page.on('pageerror', (e) => bad.push(String(e))); page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('favicon.ico') && bad.push(`${r.status()} ${r.url()}`));

await page.goto(site); assert.equal(await page.textContent('#early'), EARLY); assert.ok(await page.isVisible('#early'));
await page.click('#example'); await page.waitForSelector('#report h1'); assert.match(await page.textContent('#report .statement'), /\$14,446\.30/);

await page.goto(`${site}frontend/`); await page.waitForFunction(() => /53,172/.test(document.querySelector('#metrics').textContent));
assert.match(await page.textContent('#metrics'), /948/); await page.click('[data-metric="active_customers"]'); assert.match(await page.textContent('#chart-value'), /948/);
await page.selectOption('#month', { index: 0 }); assert.match(await page.textContent('#metrics'), /4,724/);
assert.ok((await page.$$('#cohort-table tr')).length >= 12);

// Links between our own pages and files. Outside links are not fetched here.
let count = 0; const live = 'https://vivekiitb2708.github.io/saas-retention-lab/';
for (const file of ['index.html', 'frontend/index.html', 'README.md', 'LEARNING_GUIDE.md']) {
  const text = readFileSync(join(root, file), 'utf8').replace(/<script[\s\S]*?<\/script>/g, (s) => (/src=/.test(s.slice(0, 80)) ? s : ''));
  for (const m of text.matchAll(/(?:href|src)="([^"]+)"|\]\(([^)\s]+)\)/g)) {
    let to = m[1] || m[2]; if (to.startsWith(live)) to = `/${to.slice(live.length)}`; else if (/^(https?:|data:|mailto:|\$)/.test(to)) continue;
    const [path, id] = to.split('#'); count++;
    const target = path.startsWith('/') ? join(root, path) : join(root, path ? dirname(file) : '', path || file); assert.ok(existsSync(target), `${file} links to missing ${to}`);
    if (id && file.endsWith('.html')) assert.match(text, new RegExp(`id="${id}"`), `${file} has no #${id}`);
  }
}
assert.deepEqual(bad, []); await browser.close(); server.close(); console.log(`${which}: front page and old dashboard work, ${count} internal links resolve`);
