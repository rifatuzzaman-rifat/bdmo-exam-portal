// A browser that has the old version saved: an open page moves to the new version by itself, even when a file is refused once.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../', import.meta.url), type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
let release = 'old', refuse = 0;
const server = createServer((q, r) => {
  const path = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
  if (release === 'new' && path === 'home.js' && refuse-- > 0) { r.writeHead(403); return r.end(); }
  let body; try { body = readFileSync(new URL(path, root)); } catch { r.writeHead(404); return r.end(); }
  if (path === 'sw.js') body = String(body).replace(/VERSION = '\w+'/, `VERSION = '${release}'`);
  if (release === 'old' && /\.html$/.test(path)) body = String(body).replace('</main>', '<p id="old">old</p></main>');
  r.writeHead(200, { 'content-type': type[extname(path)] || 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(body);
}).listen(0);
const base = `http://localhost:${server.address().port}`, browser = await chromium.launch();
try {
  for (const page of ['index.html', 'seat.html', 'report.html']) {
    release = 'old'; refuse = 0;
    const ctx = await browser.newContext(), p = await ctx.newPage(); let loads = 0; p.on('load', () => loads++);
    await p.goto(`${base}/${page}`); await p.waitForFunction(() => navigator.serviceWorker.controller); await p.waitForTimeout(500);
    assert.equal(loads, 1, 'a first visit does not reload'); assert.equal(await p.locator('#old').count(), 1);
    release = 'new'; refuse = 1; await p.reload(); assert.equal(await p.locator('#old').count(), 1, 'the saved version opens first');
    if (page === 'report.html') { await p.waitForFunction(async () => (await caches.keys()).includes('bdmo-app-new') && !(await caches.keys()).includes('bdmo-app-old')); await p.waitForTimeout(500); assert.equal(loads, 2, 'a staff page is never reloaded'); }
    else { await p.waitForFunction(() => !document.querySelector('#old') && document.querySelector('main'), null, { timeout: 15000 }); await p.waitForTimeout(800); assert.equal(loads, 3, 'one reload, not a loop'); }
    await ctx.close(); console.log(`ok - ${page}`);
  }
  console.log('ALL PASSED');
} catch (e) { console.log('FAILED', e); process.exitCode = 1; } finally { await browser.close(); server.close(); }
