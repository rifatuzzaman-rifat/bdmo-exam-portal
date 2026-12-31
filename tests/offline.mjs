// What stays on the phone: every case here once lost, hid or misplaced something.
// Run with: npm run test:offline
import { wholeDay } from './whole-day.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, extname, normalize } from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
const { chromium } = createRequire(import.meta.url)('playwright');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\/$/, '/index.html'), f = join(process.cwd(), p === '/data.json' ? 'tests/plan-test.json' : p); // the tests have their own seat plan
  if (p === '/config.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('export const firebaseConfig = null;'); } // never touch the real project
  if (!existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); r.end(readFileSync(f));
}).listen(0);
const base = `http://localhost:${server.address().port}`, rules = readFileSync('firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-bdmo', firestore: { rules, host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
const put = (path, v) => env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), path), v));
const setRules = (t) => fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-bdmo:securityRules', { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'r', content: t }] } }) });
await put('private/codes', { volunteer: 'vol-code-2027', control: 'ctl-code-2027' });
const event = JSON.parse(readFileSync('tests/plan-test.json')).event.id;
const count = (room, key, v) => put(`events/${event}/counts/${room}`, { json: JSON.stringify({ f: { [key]: { h: [{ id: `x${v}`, v, by: 'Control', at: Date.now() }], s: [] } }, n: {} }), by: 'Control', at: serverTimestamp() });

const browser = await chromium.launch();
const has = (page, sel, text, o) => page.locator(sel, { hasText: text }).first().waitFor(o);
const field = (page, name) => page.getByLabel(name, { exact: true });
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failed = 0, n = 0;
// Each case gets its own phone: signed in, approved, and with two rooms.
async function test(name, f) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), who = `P${++n}`;
  await ctx.addInitScript(() => localStorage.setItem('bdmo.emulator', '1'));
  await wholeDay(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000); page.on('dialog', (d) => d.accept());
  const rooms = [[203, 206], [207, 210], [211, 302], [303, 305], [306, 308], [309, 401], [402, 403]][n - 1].map((x) => `s-${x}`);
  try {
    await page.goto(`${base}/report.html`); await page.fill('[name=who]', who); await page.fill('[name=code]', 'vol-code-2027'); await page.click('#join .primary'); await has(page, '#join h2', 'Waiting for approval');
    const id = await page.evaluate(() => JSON.parse(localStorage.getItem('bdmo.who')).uid);
    await put(`members/${id}`, { name: who, role: 'volunteer', code: 'vol-code-2027', state: 'approved', at: serverTimestamp() });
    for (const r of rooms) await put(`assign/${r}`, { uid: id, name: who, by: 'Test', at: serverTimestamp() });
    await has(page, '#rooms .roombtn', rooms[1].slice(2)); await has(page, '#alerts', 'Assigned to you'); await has(page, '#offline', 'Ready to work offline');
    const open = (r) => page.evaluate((x) => { location.hash = x; }, r).then(() => has(page, '#room h2', r.slice(2)));
    const stored = (r, text) => page.waitForFunction(([e, i, t]) => JSON.stringify(JSON.parse(localStorage.getItem(`bdmo.counts.${e}`) || '{}')[i] || '').includes(t), [event, r, text]);
    await f({ ctx, page, rooms, open, stored, id });
    console.log('ok -', name);
  } catch (e) { failed++; console.log('FAILED -', name, '\n  ', String(e.message).split('\n').slice(0, 4).join('\n   ')); }
  await ctx.close();
}
await test('counts others made in my rooms are on the phone before I open them', async ({ ctx, page, rooms: [r], open, stored }) => {
  await count(r, 'J.sent', 44); await stored(r, '"v":44');
  await ctx.setOffline(true); await page.reload(); await open(r); assert.equal(await field(page, 'Junior Sent').inputValue(), '44');
});
await test('a number and a note still being typed survive closing the page', async ({ ctx, page, rooms: [r], open }) => {
  await open(r); await ctx.setOffline(true); await page.fill('[data-note]', 'one torn paper'); await field(page, 'Junior Present').click(); await page.keyboard.type('27');
  await page.reload(); await has(page, '#room h2', r.slice(2)); assert.equal(await page.locator('[data-note]').inputValue(), 'one torn paper'); assert.equal(await field(page, 'Junior Present').inputValue(), '27'); await has(page, '#status', '1 room not sent');
});
await test('a full phone keeps warning, still works, and saves when there is room again', async ({ ctx, page, rooms: [r], open, stored }) => {
  await open(r); await ctx.setOffline(true);
  await page.evaluate(() => { const real = Storage.prototype.setItem; window.room = () => { Storage.prototype.setItem = real; }; Storage.prototype.setItem = function (k, v) { if (k.startsWith('bdmo.counts.')) throw new DOMException('full', 'QuotaExceededError'); real.call(this, k, v); }; });
  await field(page, 'Junior Present').fill('31'); await page.keyboard.press('Enter'); await has(page, '#alerts', 'cannot save');
  await page.click('[data-roomsok]'); await pause(300); assert.ok(await page.locator('#alerts', { hasText: 'cannot save' }).count(), 'another small save must not hide the warning');
  await page.evaluate(() => window.room()); await stored(r, '"v":31'); await page.locator('#alerts', { hasText: 'cannot save' }).waitFor({ state: 'detached' });
});
await test('an old file cannot take a connected phone back to another event', async ({ page, rooms: [r], open }) => {
  await put('portal/current', { json: JSON.stringify({ ...JSON.parse(readFileSync('tests/plan-test.json')), rev: 1 }), rev: 1, at: serverTimestamp() }); await page.reload(); await has(page, '#status', 'Live'); await pause(500);
  const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('bdmo.setup.volunteer') || localStorage.getItem('bdmo.setup')));
  await page.setInputFiles('[data-import]', { name: 'old.txt', mimeType: 'text/plain', buffer: Buffer.from(JSON.stringify({ kind: 'bdmo-portal', v: 1, by: 'Old', at: 1, setup: { ...plan, event: { ...plan.event, id: 'old-event', name: 'Old event' }, rooms: [] }, counts: {} })) });
  await has(page, '#files .banner', 'not the current event'); await has(page, '#rooms .roombtn', r.slice(2));
});
await test('a short refusal, as when new rules are published, does not sign anyone out', async ({ page, rooms: [r], open }) => {
  await open(r); await setRules("rules_version = '2'; service cloud.firestore { match /databases/{d}/documents { match /{x=**} { allow read, write: if false; } } }");
  await field(page, 'Junior Present').fill('19'); await page.keyboard.press('Enter'); await pause(1700); await setRules(rules);
  await pause(2500); assert.equal(await page.locator('#join form').count(), 0); assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bdmo.who')).ok), true);
  await has(page, '#room .roomhead .ok', 'Sent', { timeout: 25000 });
});
await setRules(rules);
await test('entering the code again on a dead line keeps the approval', async ({ ctx, page, open }) => {
  await ctx.route(/:8080\//, (x) => x.abort()); await page.reload(); await page.click('#join [data-edit]'); await page.fill('[name=code]', 'vol-code-2027'); await page.click('#join .primary');
  await has(page, '#join .bad', 'Could not connect', { timeout: 30000 }); await ctx.unroute(/:8080\//); await page.reload(); await has(page, '#status', 'Live', { timeout: 30000 }); await page.locator('#rooms .roombtn').first().waitFor(); assert.equal(await page.locator('#join form').count(), 0);
});
await test('offline, a room this phone never received says so', async ({ ctx, page, rooms: [, r], open }) => {
  await ctx.setOffline(true); await page.reload(); await open(r); await has(page, '#room .warn', 'You are offline');
});
await browser.close(); await env.cleanup(); server.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exitCode = failed ? 1 : 0;
