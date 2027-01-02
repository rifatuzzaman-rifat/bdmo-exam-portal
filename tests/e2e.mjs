// Drives the real pages in Chromium against the Firebase emulators.
// Run with: npm run test:e2e   (screenshots go to SHOTS if it is set)
import { wholeDay } from './whole-day.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, extname, normalize } from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
const { chromium } = createRequire(import.meta.url)('playwright');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\/$/, '/index.html'), f = join(process.cwd(), p === '/data.json' ? 'tests/plan-test.json' : p); // the tests have their own seat plan
  if (p === '/config.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('export const firebaseConfig = null;'); } // never touch the real project
  if (!existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); r.end(readFileSync(f));
}).listen(0);
const base = `http://localhost:${server.address().port}`;
const env = await initializeTestEnvironment({ projectId: 'demo-bdmo', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
await env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), 'private/codes'), { volunteer: 'vol-code-2027', control: 'ctl-code-2027' }));

const browser = await chromium.launch();
const errors = [];
async function device(name, { live = true, width = 390, height = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, acceptDownloads: true });
  if (live) await ctx.addInitScript(() => localStorage.setItem('bdmo.emulator', '1'));
  await ctx.addInitScript(() => { window.print = () => { window.printed = document.querySelector('#print').innerText; }; });
  await wholeDay(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource|Could not reach|WebChannel|status of 4|cleardot/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('dialog', (d) => d.accept());
  return { ctx, page, shot: (n, o = {}) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, ...o }) };
}
const step = (s) => console.log('ok -', s);
const has = (page, sel, text) => page.locator(sel, { hasText: text }).first().waitFor();
const field = (page, name) => page.getByLabel(name, { exact: true });
async function joinAs(page, name, code) {
  await page.fill('[name=who]', name); await page.fill('[name=code]', code); await page.click('#join .primary');
}
// Most steps are not about approval, so somebody approves everyone at once in the background.
let letAll = true, done = false;
const approver = (async () => {
  while (!done) {
    if (letAll) await env.withSecurityRulesDisabled(async (x) => { const q = await getDocs(query(collection(x.firestore(), 'members'), where('state', '==', 'waiting'))); if (letAll) for (const m of q.docs) await updateDoc(m.ref, { state: 'approved' }); }).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
  }
})();
// The same as the control room assigning a room, for steps that are not about assignments.
const give = (name, ...rooms) => env.withSecurityRulesDisabled(async (x) => {
  const q = await getDocs(query(collection(x.firestore(), 'members'), where('name', '==', name), where('role', '==', 'volunteer')));
  for (const id of rooms) await setDoc(doc(x.firestore(), 'assign', id), { uid: q.docs[0].id, name, by: 'Test', at: serverTimestamp() });
});
// Nothing but the sign-in may be on the page.
const bare = async (page) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main > section, main > nav, main > div, dialog[open]')].filter((x) => x.id !== 'join' && x.id !== 'alerts' && x.offsetHeight && x.innerText.trim()).map((x) => x.id || x.className)), []);
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

try {
  // Student
  const s = await device('student', { live: false });
  await s.page.goto(`${base}/`); await has(s.page, '#event', '২ জানুয়ারি ২০২৭'); await s.shot('home-bn', { fullPage: true });
  await has(s.page, '.credit', 'একাডেমিক টিম');
  await s.page.click('#lang'); await has(s.page, 'h1', 'Welcome'); await has(s.page, '.credit', 'BdMO Academic Team'); assert.ok(await wide(s.page) <= 0, 'landing page scrolls sideways');
  if (process.env.SHOTS) { await s.page.setViewportSize({ width: 1280, height: 800 }); await s.shot('home-wide'); await s.page.setViewportSize({ width: 390, height: 844 }); }
  await s.page.click('#lang');
  // Students see only the seat finder. The staff pages are behind Team login in the menu.
  assert.equal(await s.page.locator('a[href="report.html"], a[href="admin.html"]').count(), 0); assert.doesNotMatch(await s.page.locator('body').innerText(), /কন্ট্রোল রুম|রুমের হিসাব/); await has(s.page, '#times', 'সকাল ১০:০০');
  for (const f of ['report.html', 'admin.html']) {
    await s.page.click('.menu summary'); if (f === 'report.html') { await s.page.waitForTimeout(200); await s.shot('menu'); await s.page.keyboard.press('Escape'); await s.page.locator('.team').waitFor({ state: 'hidden' }); await s.page.click('.menu summary'); await s.page.click('h1'); await s.page.locator('.team').waitFor({ state: 'hidden' }); await s.page.click('.menu summary'); }
    await s.page.click('.menu .team'); await s.page.waitForURL('**/team.html'); if (f === 'report.html') await s.shot('team', { fullPage: true });
    await s.page.click(`.door[href="${f}"]`); await s.page.waitForURL(`**/${f}`); await s.page.click('.brand a'); await s.page.waitForURL('**/index.html');
  }
  const videos = []; s.page.on('request', (r) => { if (r.url().endsWith('.mp4')) videos.push(r.url()); });
  await s.page.click('.door[href="seat.html"]'); await s.page.waitForURL('**/seat.html');
  await has(s.page, '.guide summary', 'ভিডিওতে দেখো'); assert.equal(videos.length, 0, 'the guide video waits until it is opened'); await s.page.click('.guide summary'); await s.page.waitForTimeout(300); assert.ok(videos.length, 'opening the guide loads it'); await s.page.click('.guide summary');
  await s.page.locator('#event b').waitFor();
  await s.page.fill('#roll', '১১৪৪৬২'); await s.page.click('.big'); await has(s.page, '#result', 'তোমার ক্যাটাগরি কোনটি');
  await s.page.click('#result [data-switch=P]'); await has(s.page, '.roomno', 'S 401');
  await s.shot('student-bn', { fullPage: true });
  await s.page.fill('#roll', '540000'); await s.page.click('.big');
  await s.page.click('#result [data-switch=J]'); await has(s.page, '.roomno', 'S 302');
  await s.page.click('#lang'); await has(s.page, '.who', 'Junior'); await has(s.page, '.ticket', '2:00 PM – 3:00 PM'); await s.shot('student-en', { fullPage: true });
  await s.page.fill('#roll', '999999'); await s.page.click('.big'); await has(s.page, '#result', 'help desk');
  assert.ok(await wide(s.page) <= 0, 'student page scrolls sideways');
  await has(s.page, '#offline', 'works without internet');
  await s.ctx.setOffline(true); await s.page.reload();
  await s.page.fill('#roll', '114462'); await s.page.click('.cat:has-text("Primary")'); await s.page.click('.big');
  await has(s.page, '.roomno', 'S 401'); await has(s.page, '#offline', 'No internet');
  if (process.env.SHOTS) { await s.page.setViewportSize({ width: 1280, height: 860 }); await s.shot('student-wide', { fullPage: true }); }
  step('landing page links, student lookup in Bangla and English, category switch, offline reload');

  // A slow line shows a loader, the answer moves once, and not at all if the phone asks for less motion
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const ctx = await browser.newContext({ reducedMotion, serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`slow: ${e.message}`)); page.on('console', (m) => { if (/Content Security/.test(m.text())) errors.push(`slow: ${m.text()}`); });
    await page.addInitScript(() => { window.moves = []; const f = Element.prototype.animate; Element.prototype.animate = function (...x) { window.moves.push(this.className); return f.apply(this, x); }; });
    let go; const wait = new Promise((ok) => { go = ok; });
    await page.route('**/plan.json*', (r) => r.fulfill({ json: null })); await page.route('**/data.json', async (r) => { await wait; r.continue(); });
    await page.goto(`${base}/seat.html`); await page.click('.cat:has-text("প্রাইমারি")'); await page.fill('#roll', '114462'); await page.click('.big'); await has(page, '#result .wait', 'আনা হচ্ছে');
    go(); await has(page, '.roomno', 'S 401'); await page.waitForTimeout(300); await page.evaluate(() => dispatchEvent(new Event('online'))); await page.waitForTimeout(300);
    const moves = await page.evaluate(() => window.moves); assert.equal(moves.filter((x) => x.startsWith('ticket')).length, reducedMotion === 'reduce' ? 0 : 1, `ticket moved: ${moves}`);
    await ctx.close();
  }
  step('loader on a slow line, one movement for one answer, none with reduced motion');

  // The old address of the seat helper, also on a phone that is offline
  const h = await device('old-link', { live: false });
  await h.page.goto(`${base}/help.html`); await h.page.waitForURL('**/seat.html'); await has(h.page, '#offline', 'ইন্টারনেট');
  await h.ctx.setOffline(true); await h.page.goto(`${base}/help.html`); await h.page.waitForURL('**/seat.html');
  // One number after another: a tap marks the old one, and the category of the last student is not kept
  await h.page.fill('#roll', 'P-114462'); await h.page.click('.big'); await has(h.page, '.roomno', 'S 401');
  await h.page.click('#roll'); await h.page.keyboard.type('430600'); assert.equal(await h.page.inputValue('#roll'), '430600'); assert.equal(await h.page.locator('#cats :checked').count(), 0);
  await h.page.click('.big'); await has(h.page, '#result', 'কোনটি'); await h.shot('which-category'); await h.page.click('#result [data-switch=S]'); await has(h.page, '.roomno', 'S 404');
  assert.ok(await h.page.locator('.brand img').evaluate((i) => i.decode().then(() => i.naturalWidth > 0, () => false)), 'logo shows offline');
  step('the old seat helper link opens the student page, one student after another');

  // Live sync
  const c = await device('control', { width: 1280, height: 900 }), a = await device('rahim'), b = await device('karim');
  await c.page.goto(`${base}/admin.html`);
  await c.shot('signin'); await bare(c.page);
  await joinAs(c.page, 'Control', 'wrong-code-here'); await has(c.page, '#join', 'not right');
  await joinAs(c.page, 'Control', 'ctl-code-2027'); await has(c.page, '#status', 'Live');
  await c.page.click('[data-tab=plan]');
  await field(c.page, 'Primary seats, room S 401').fill('40'); await field(c.page, 'Secondary seats, room S 401').fill('30');
  await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('control-plan');
  await c.page.click('[data-do=saveplan]'); await has(c.page, '#plan', 'Plan saved'); await has(c.page, '#plan', 'Students still see an older plan');
  await c.page.click('[data-tab=live]'); await c.page.fill('[data-extra]', '2'); await c.page.click('[data-do=fill]'); await has(c.page, '#live', '2 filled');
  for (const [d, n] of [[a, 'Rahim'], [b, 'Karim']]) {
    await d.page.goto(`${base}/report.html`); await joinAs(d.page, n, 'vol-code-2027'); await has(d.page, '#status', 'Live');
    await has(d.page, '#offline', 'Ready to work offline');
  }
  await has(a.page, '#rooms', 'No room is assigned to you yet'); await give('Rahim', 's-401'); await has(a.page, '#alerts', 'Assigned to you: Room S 401'); await a.shot('volunteer-rooms'); await a.page.click('[data-roomsok]');
  await a.page.click('.roombtn:has-text("S 401")');
  await a.page.waitForFunction(() => document.querySelector('[aria-label="Primary Sent"]')?.value === '42');
  await field(a.page, 'Primary Returned').fill('৫'); await field(a.page, 'Primary Present').click(); await a.page.keyboard.type('36');
  await a.page.getByLabel('Primary Present plus one').click();
  await has(a.page, '.calc', 'Unaccounted\n0'.split('\n')[0]);
  await a.page.fill('[data-note]', '=1 torn <b>paper</b>'); await a.page.click('[data-addnote]');
  await has(a.page, '.roomhead', 'Sent'); await has(a.page, '#status', 'all sent');
  assert.equal(await field(a.page, 'Primary Present').inputValue(), '37', 'type then tap + must give 37');
  await c.page.waitForFunction(() => /Primary\s+40\s+42\s+5\s+37\s+37\s+0/.test(document.querySelector('.rooms').innerText));
  await a.shot('volunteer-room', { fullPage: true });
  assert.ok(await wide(a.page) <= 0, 'report page scrolls sideways');
  step('wrong code refused, plan and Sent reach volunteers, counts reach the control room live');

  await has(c.page, '.people .on', 'Rahim'); await has(c.page, '.people .on:has-text("Rahim")', 'Room S 401'); await has(c.page, '.team', '18 unfinished rooms');
  step('control room sees who is active and in which room');

  // Help requests
  await c.page.click('[data-tab=plan]');
  await a.page.click('[data-ask]'); await a.page.click('.ask-form .big'); await has(a.page, '[data-error]', 'Choose what');
  await a.page.click('.kind:has-text("Medical")'); await a.page.locator('[data-urgent]').waitFor(); await a.page.click('.kind:has-text("question papers")');
  assert.equal(await a.page.locator('[data-urgent]').isVisible(), false);
  assert.equal(await a.page.locator('[data-error]').isVisible(), false);
  await a.page.fill('[name=text]', '5 more <Primary>'); await a.shot('help-ask'); await a.page.click('.ask-form .big');
  await has(a.page, '#help .state', 'Waiting for the control room');
  await has(c.page, '.desk .open', '5 more <Primary>'); await has(c.page, '.desk .open', 'Room S 401, Rahim'); assert.equal(await c.page.title(), '(1) Help needed');
  await c.page.click('[data-set=coming]'); await has(a.page, '#help .state', 'Help is on the way');
  await c.page.fill('[data-reply]', 'Sending 5 with Mitu'); await c.page.click('.replybox button'); await has(a.page, '#help .reply', 'Sending 5 with Mitu'); await has(a.page, '#help .state', 'on the way');
  assert.equal(await c.page.locator('[data-reply]').inputValue(), ''); await a.page.evaluate(() => scrollTo(0, 0)); await a.shot('help-volunteer');
  await a.ctx.setOffline(true); await a.page.click('[data-ask]'); await a.page.click('.kind:has-text("Something")'); await a.page.click('.ask-form .big'); await has(a.page, '[data-error]', 'Write what');
  await a.page.fill('[name=text]', 'Projector is broken'); await a.page.click('.ask-form .big'); await has(a.page, '#help .state', 'Nobody has seen this yet');
  await a.page.reload(); await has(a.page, '#help .state', 'Nobody has seen this yet'); await a.shot('help-offline');
  assert.equal(await c.page.locator('.desk .request.open').count(), 0);
  await a.ctx.setOffline(false); await has(c.page, '.desk .open', 'Projector is broken'); await has(a.page, '#help .state', 'Waiting for the control room');
  assert.equal(await c.page.locator('.desk .request.open').count(), 1, 'sent exactly once');
  await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('help-control');
  await a.page.click('.request:has-text("Projector") [data-cancel]'); await has(c.page, '.pill', '0 waiting');
  // Every volunteer sees it and can reply. Only the control room can finish it.
  await has(b.page, '.team-help .coming', '5 more <Primary>'); await has(b.page, '.team-help .coming', 'Rahim'); await has(b.page, '.team-help .reply', 'Sending 5 with Mitu'); await has(b.page, '.team-help summary', '1 finished');
  assert.equal(await b.page.locator('[data-set], [data-cancel]').count(), 0); await b.page.fill('.team-help [data-reply]', 'I have 3 spare'); await b.page.click('.team-help .replybox button');
  for (const x of [a, b, c]) await has(x.page, '.reply', 'I have 3 spare'); await has(c.page, '.desk .reply', 'Karim'); await has(a.page, '#help .state', 'on the way'); assert.equal(await b.page.locator('[data-reply]').inputValue(), '');
  await a.page.fill('#help > .card .replybox input', 'Thank you'); await a.page.click('#help > .card .replybox button'); await has(b.page, '.team-help .reply', 'Thank you'); assert.ok(await wide(b.page) <= 0); await b.shot('help-team');
  await c.page.click('.desk > .request [data-set=resolved]'); await has(a.page, '#help .state', 'Resolved'); await has(c.page, '.desk', '2 finished'); await has(c.page, '.desk', 'No one is waiting');
  assert.equal(await c.page.title(), 'BdMO control room'); await c.page.click('[data-tab=live]');
  step('help request sent, answered, resolved; offline one is marked unsent and goes once');

  // Offline edits on two phones, then a conflict
  await b.page.click('.roombtn:has-text("S 401")');
  await b.page.waitForFunction(() => document.querySelector('[aria-label="Primary Present"]')?.value === '37');
  assert.ok(await field(b.page, 'Primary Present').isDisabled()); assert.equal(await c.page.locator('.team .banner').count(), 0, 'looking at a room is not working in it'); await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('control-team', { fullPage: true });
  await a.ctx.setOffline(true);
  await field(a.page, 'Primary Present').fill('36'); await a.page.keyboard.press('Enter');
  await has(a.page, '#status', '1 room not sent');
  await give('Karim', 's-401'); await field(b.page, 'Primary Present').fill('35'); await b.page.keyboard.press('Enter');
  await c.page.waitForFunction(() => /Primary\s+40\s+42\s+5\s+35/.test(document.querySelector('.rooms').innerText)); await has(b.page, '#status', 'all sent');
  await a.page.reload(); await has(a.page, '.roomhead', 'Not sent yet');
  assert.equal(await field(a.page, 'Primary Present').inputValue(), '36', 'offline count must survive a reload');
  await a.shot('volunteer-offline');
  await a.ctx.setOffline(false);
  // The room went to somebody else meanwhile: the count stays on the phone and goes when it is assigned again
  await has(a.page, '#alerts', 'Not yours any more: Room S 401'); await has(a.page, '#alerts', 'Not sent: Room S 401'); await has(a.page, '#room .banner', 'assigned to Karim'); assert.ok(await a.page.locator('[data-addnote]').isDisabled()); await has(a.page, '#status', 'Live, 1 room not sent');
  await a.page.evaluate(() => scrollTo(0, 0)); await a.shot('room-taken'); assert.equal(await c.page.locator('.settle').count(), 0); await give('Rahim', 's-401');
  await has(c.page, '.settle', 'S 401'); await has(a.page, '.clash', 'Two different counts');
  await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('control-conflict');
  await c.page.click('[data-tab=files]'); await c.page.click('[data-do=p-sum]');
  await c.page.waitForFunction(() => /WARNING: 1 count is still in conflict/.test(window.printed));
  const stale = await b.page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('bdmo.counts.'))));
  await c.page.click('[data-tab=live]'); await c.page.click('.settle button:has-text("Use 36")');
  for (const d of [a, b]) await d.page.waitForFunction(() => document.querySelector('[aria-label="Primary Present"]')?.value === '36');
  step('offline count survives reload, syncs later, conflict shows on every device and is settled once');

  // Old file must not reopen it; locks; files
  const setup = await c.page.evaluate(() => JSON.parse(localStorage.getItem('bdmo.setup')));
  const file = (counts, s2 = setup) => ({ name: 'back.txt', mimeType: 'text/plain', buffer: Buffer.from(JSON.stringify({ kind: 'bdmo-portal', v: 1, by: 'Karim', at: 1, setup: s2, counts })) });
  await c.page.click('[data-tab=files]');
  await c.page.setInputFiles('[data-import]', file(JSON.parse(stale))); await has(c.page, '#files', 'nothing new');
  await c.page.setInputFiles('[data-import]', file({}, { ...setup, event: { ...setup.event, id: 'other', name: 'Other' } })); await has(c.page, '#files', 'not the current event');
  const [csv] = await Promise.all([c.page.waitForEvent('download'), c.page.click('[data-do=csv]')]);
  assert.match(readFileSync(await csv.path(), 'utf8'), /S 401,4th Floor,Primary,[^\n]*,40,42,5,36,37,1,2,Mismatch/);
  await c.page.click('[data-do=p-all]'); await c.page.waitForFunction(() => /Room invigilator/.test(window.printed));
  if (process.env.SHOTS) await c.page.pdf({ path: `${process.env.SHOTS}/sheets.pdf`, preferCSSPageSize: true, pageRanges: '1-9' });
  await c.page.click('[data-tab=plan]');
  await field(c.page, 'Primary rolls, room S 401').fill(''); await field(c.page, 'Primary seats, room S 401').fill('');
  await c.page.click('[data-do=saveplan]'); await has(c.page, '#plan', 'already has counts, so it cannot be removed');
  await c.page.click('[data-do=undo]');
  await c.page.setInputFiles('[data-csv]', { name: 'p.json', mimeType: 'application/json', buffer: readFileSync('tests/plan-2026.json') });
  await has(c.page, '#plan', '19 rooms read'); await has(c.page, '#plan', 'Add the end time for Primary');
  await c.page.click('[data-do=undo]');
  step('old files stay harmless, other events refused, CSV and print correct, categories with counts locked');

  // Handover: the control room counts the answer scripts against Present
  await a.page.reload(); const vol = await a.page.locator('[aria-label="Primary Present"]').inputValue(); assert.ok(+vol > 0);
  // Test counts saved while extra questions were also counted
  await env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), `events/${JSON.parse(readFileSync('tests/plan-test.json')).event.id}/counts/s-402~in`), { json: JSON.stringify({ f: { 'P.unused': { h: [{ id: 'old1', v: 99, by: 'Old', at: 1 }], s: [] } }, n: {} }), by: 'Old', at: serverTimestamp() }));
  await c.page.click('[data-tab=check]'); assert.doesNotMatch(await c.page.locator('#check').innerText(), /extra questions/i);
  await c.page.fill('[data-ci-search]', '401'); await c.page.click('[data-ci-room="s-401"]');
  assert.doesNotMatch(await c.page.locator('.checkin').innerText(), /volunteer entered|Matches/, 'the volunteer count is hidden at first');
  await field(c.page, 'Primary Answer scripts').fill(String(+vol - 1)); await c.page.keyboard.press('Enter');
  await has(c.page, '.checkin .bad', '1 script missing'); await has(c.page, '.checkin .bad', `The volunteer entered ${vol} students`);
  assert.equal(await c.page.evaluate(() => document.activeElement.dataset.ci), 'S.scripts', 'Enter moves to the next box');
  await c.page.fill('[data-ci-by]', 'Rahim'); await c.page.evaluate(() => { document.activeElement.blur(); document.querySelector('#check').scrollIntoView(); }); await has(c.page, '#status', 'all sent'); await c.shot('handover-control');
  await c.page.click('[data-ci-next]'); await has(c.page, '#check .roombtn', 'Does not match'); await has(c.page, '#check .tile.bad', '1'); await c.page.fill('[data-ci-search]', ''); await has(c.page, '[data-ci-room="s-402"]', 'Waiting');
  await c.page.click('[data-tab=live]'); await has(c.page, '#live .banner', 'Answer scripts do not match the students present: S 401');
  assert.equal(await a.page.locator('[aria-label="Primary Present"]').inputValue(), vol, 'the volunteer number is untouched');
  // A second control room device corrects it
  const e2 = await device('control-2'); await e2.page.goto(`${base}/admin.html`); await joinAs(e2.page, 'Nadia', 'ctl-code-2027'); await has(e2.page, '#live .banner', 'S 401');
  await e2.page.click('#live [data-tab=check]'); await e2.page.click('[data-ci-room="s-401"]'); await has(e2.page, '.checkin .bad', '1 script missing');
  await e2.page.waitForFunction(() => document.querySelector('[data-ci-by]').value === 'Rahim'); assert.ok(await wide(e2.page) <= 0, 'handover scrolls sideways');
  await field(e2.page, 'Primary Answer scripts').fill(vol); await e2.page.keyboard.press('Enter'); await has(e2.page, '.checkin .good', `Matches: ${vol} students`); await e2.shot('handover-phone');
  await e2.page.click('[data-ci-next]'); await c.page.locator('#live .banner', { hasText: 'do not match the students' }).waitFor({ state: 'detached' });
  await c.page.click('[data-tab=check]'); await c.page.click('[data-ci-room="s-401"]'); await has(c.page, '.checkin', 'Received by Nadia');
  // Clearing the only number in a room must reach everyone
  await c.page.click('[data-ci-close]'); await c.page.click('[data-ci-room="s-402"]'); await c.page.locator('[data-ci]').first().fill('9'); await c.page.locator('[data-ci]').first().blur(); await has(e2.page, '[data-ci-room="s-402"]', /Not finished|No volunteer/);
  await c.page.locator('[data-ci]').first().fill(''); await c.page.locator('[data-ci]').first().blur(); await has(e2.page, '[data-ci-room="s-402"]', 'Waiting');
  await c.page.click('[data-tab=files]'); await c.page.evaluate(() => { window.printed = ''; }); await c.page.click('[data-do=p-check]'); await c.page.waitForFunction(() => window.printed); assert.match(await c.page.evaluate(() => window.printed), /Handover: answer scripts[\s\S]*Rahim/i); assert.doesNotMatch(await c.page.evaluate(() => window.printed), /extra questions/i);
  // The page follows the exam clock, but not while a room is open
  const at = (t) => e2.page.clock.setFixedTime(new Date(`2027-01-02T${t}:00+06:00`)), on = (x) => has(e2.page, '#check [data-ci-start][aria-pressed=true]', x), again = async () => { await e2.page.fill('[data-ci-search]', 'S'); await e2.page.fill('[data-ci-search]', ''); };
  await at('11:05'); await e2.page.reload(); await e2.page.click('[data-tab=check]'); await on('10:00 AM');
  await e2.page.click('[data-ci-room="s-401"]'); await at('14:01'); await again(); await on('10:00 AM'); await e2.page.click('[data-ci-next]'); await on('2:00 PM');
  await e2.page.click('[data-ci-start="10:00"]'); await again(); await on('10:00 AM');
  await e2.ctx.close(); await c.page.click('[data-tab=plan]');
  step('answer scripts are counted in the control room and compared with Present');

  // Fresh start
  // Plan changes that are typed but not saved never go along with a fresh start
  const venue = await field(c.page, 'Venue').inputValue(); await field(c.page, 'Venue').fill('Not saved'); await c.page.click('[data-do=fresh]'); await has(c.page, '#plan .banner.bad', 'changes that are not saved'); await c.page.click('[data-do=undo]'); await c.page.waitForFunction((v) => document.querySelector('[data-path="event.venue"]').value === v, venue);
  const [backup] = await Promise.all([c.page.waitForEvent('download'), c.page.click('[data-do=fresh]')]);
  assert.ok(JSON.parse(readFileSync(await backup.path(), 'utf8')).counts['s-401']);
  await a.page.waitForFunction(() => document.querySelector('[aria-label="Primary Present"]')?.value === '');
  await c.page.click('[data-tab=live]'); await has(c.page, '.tile', '0 of 19');
  step('fresh start clears every phone and saves a backup');

  // Rules published before this feature: counts must work as before
  const setRules = (t) => fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-bdmo:securityRules', { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'r', content: t }] } }) });
  const rules = readFileSync('firestore.rules', 'utf8'), before = readFileSync('tests/firestore-before-superadmin.rules', 'utf8');
  assert.ok((await setRules(before.replace(/match \/events\/\{eventId\}\/presence[\s\S]*?\n    \}\n/, '').replace(/match \/events\/\{eventId\}\/help[\s\S]*?\n    \}\n/, ''))).ok);
  await c.page.reload(); await has(c.page, '#help .banner', 'publish the new security rules'); await has(c.page, '#status', 'all sent');
  await b.page.reload(); await b.page.getByLabel('Secondary Present plus one').click(); await has(b.page, '#status', 'all sent'); await has(b.page, '.roomhead', 'Sent'); await b.page.locator('[data-ask]').waitFor({ state: 'hidden' });
  await has(c.page, '.rooms', 'Karim');
  // The rules in use today, before superadmins: everything works, and superadmin sign-in explains itself
  await setRules(before); await c.page.reload(); await has(c.page, '.team', 'Who is working');
  await c.page.click('[data-tab=plan]'); await field(c.page, 'Venue').fill('Old rules hall'); await c.page.click('[data-do=saveplan]'); await has(c.page, '#plan', 'Plan saved'); await c.page.locator('#plan .banner', { hasText: 'not been sent' }).waitFor({ state: 'detached' });
  await b.page.getByLabel('Secondary Present plus one').click(); await has(b.page, '#status', 'all sent');
  const account = async (email, password) => (await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json()).localId;
  const bossId = await account('boss@example.com', 'a long password 1');
  const superIn = async (page, email, password) => { await page.click('[data-super]'); await page.fill('[name=email]', email); await page.fill('[name=password]', password); await page.click('[data-superform] .primary'); };
  const w = await device('boss', { width: 1280, height: 900 }); await w.page.goto(`${base}/admin.html`);
  await superIn(w.page, 'boss@example.com', 'a long password 1'); await has(w.page, '#join .bad', 'rules are not published');
  await setRules(rules); await c.page.reload(); await has(c.page, '.team', 'Who is working');
  step('site works the same until the new rules are published');

  // Both staff pages in one browser, as when someone tries the site alone
  const o = await device('one-browser', { width: 1280, height: 900 }), v = await o.ctx.newPage();
  v.setDefaultTimeout(15000);
  await v.goto(`${base}/report.html`); await joinAs(v, 'Solo', 'vol-code-2027'); await has(v, '#status', 'Live');
  await o.page.goto(`${base}/admin.html`); await joinAs(o.page, 'Solo', 'ctl-code-2027'); await has(o.page, '#status', 'Live');
  await o.page.reload(); await has(o.page, '#status', 'Live'); await has(o.page, '#help h2', 'Help requests');
  await v.reload(); await v.click('[data-ask]'); await v.click('.kind:has-text("teacher")'); await v.click('.ask-form .big');
  await has(o.page, '.desk .open', 'Need a teacher'); await o.page.click('[data-set=coming]'); await has(v, '#help .state', 'on the way');
  await has(o.page, '.team', 'Solo'); await o.ctx.close();
  step('control room and room report work side by side in one browser');

  // A plan saved online earlier can still be marked as sample data. Nothing may show that any more.
  await env.withSecurityRulesDisabled(async (x) => {
    const ref = doc(x.firestore(), 'portal/current'), d = (await getDoc(ref)).data(), plan = JSON.parse(d.json);
    await setDoc(ref, { ...d, rev: d.rev + 1, json: JSON.stringify({ sample: true, ...plan, rev: d.rev + 1, event: { ...plan.event, venue: 'Marked plan' } }) });
  });
  await c.page.click('[data-tab=plan]'); await c.page.waitForFunction(() => document.querySelector('[data-path="event.venue"]')?.value === 'Marked plan');
  for (const p of [c.page, b.page]) assert.doesNotMatch(await p.locator('body').innerText(), /sample/i);
  await c.page.click('[data-tab=files]'); await c.page.click('[data-do=p-sum]'); await c.page.waitForFunction(() => window.printed); assert.doesNotMatch(await c.page.evaluate(() => window.printed), /sample/i);
  await c.page.click('[data-tab=live]');
  step('no sample notice, even for a plan saved with the old mark');

  // One person, one page, both jobs, on a phone
  const m = await device('both-jobs');
  await m.page.goto(`${base}/report.html`); await joinAs(m.page, 'Tania', 'ctl-code-2027'); await has(m.page, '#join', 'only on the control room page');
  await m.page.goto(`${base}/admin.html`); await joinAs(m.page, 'Tania', 'ctl-code-2027'); await has(m.page, '#status', 'Live');
  assert.equal(await c.page.locator('.team li', { hasText: 'Tania' }).count(), 0, 'not listed before opening a room');
  await m.page.click('[data-tab=work]'); assert.equal(await m.page.locator('#workseat a').getAttribute('href'), 'seat.html'); await m.page.fill('[data-search]', '305'); await m.shot('both-rooms');
  await m.page.click('.roombtn:has-text("S 305")'); await field(m.page, 'Junior Sent').fill('41'); await m.page.getByLabel('Junior Returned plus one').click();
  await has(m.page, '#workroom .roomhead', 'Sent'); await has(c.page, '.rooms', 'Tania'); await has(c.page, '.team li.on', 'Room S 305');
  await m.page.evaluate(() => scrollTo(0, 0)); await m.shot('both-room');
  assert.ok(await wide(m.page) <= 0, 'my room scrolls sideways');
  await m.page.click('[data-tab=live]'); await has(m.page, '.team li.on', 'Tania'); await m.page.reload(); await has(m.page, '#workroom h2', 'S 305');
  await m.page.click('[data-do=p-one]'); await m.page.waitForFunction(() => window.printed?.includes('S 305'));
  await m.ctx.setOffline(true); await m.page.click('#askhelp [data-ask]'); assert.equal(await m.page.locator('[name=room]').inputValue(), 's-305');
  await m.page.click('.kind:has-text("answer papers")'); await m.page.click('.ask-form .big'); await has(m.page, '#askhelp .state', 'Nobody has seen this yet');
  await m.ctx.setOffline(false); await has(c.page, '.desk .open', 'Room S 305, Tania'); await m.page.locator('#askhelp .request').waitFor({ state: 'detached' });
  await c.page.click('.desk .open [data-set=coming]'); await has(m.page, '.desk .request.coming', 'Need answer papers'); await m.shot('both-help');
  await m.page.click('#workroom [data-close]'); await has(m.page, '#workrooms', 'Choose your room'); await has(c.page, '.team li:not(.on)', 'Tania');
  await m.ctx.close();
  step('one person does both jobs in the control room page');

  // Approval
  letAll = false;
  const [q1, q2, q3, q4] = [await device('new-volunteer'), await device('new-control'), await device('third'), await device('fourth')];
  for (const [d, f] of [[q1, 'report'], [q2, 'admin'], [q3, 'report'], [q4, 'report']]) await d.page.goto(`${base}/${f}.html`);
  await joinAs(q1.page, 'Sadia', 'some-wrong-code'); await has(q1.page, '#join .bad', 'not right'); await bare(q1.page); assert.equal(await q1.page.getByText('offline for now').count(), 0);
  await joinAs(q1.page, 'Sadia', 'vol-code-2027'); await has(q1.page, '#join h2', 'Waiting for approval'); await has(q1.page, '#status', 'Waiting for approval'); await bare(q1.page); await q1.shot('approval-waiting');
  await q1.page.reload(); await has(q1.page, '#join h2', 'Waiting for approval'); await has(q1.page, '#offline', 'Ready to work offline');
  await q1.ctx.setOffline(true); await q1.page.reload(); await has(q1.page, '#join h2', 'Checking your sign-in'); await bare(q1.page); await q1.shot('approval-offline');
  await q1.page.click('[data-edit]'); await q1.page.fill('[name=code]', 'vol-code-2027'); await q1.page.click('#join .primary'); await has(q1.page, '#join .bad', 'No internet'); await bare(q1.page);
  await q1.ctx.setOffline(false); await q1.page.reload(); await has(q1.page, '#join h2', 'Waiting for approval');
  await joinAs(q2.page, 'Imran', 'ctl-code-2027'); await has(q2.page, '#join h2', 'Waiting for approval'); await bare(q2.page);
  await has(c.page, '#approve li', 'Imran'); await has(c.page, '#approve li:has-text("Sadia")', await q1.page.locator('.mynumber').innerText()); await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('approval-list');
  await c.page.evaluate(() => new MutationObserver(() => { if (document.querySelector('#approve [data-ok][aria-busy]')) window.sawBusy = true; }).observe(document.querySelector('#approve'), { childList: true, subtree: true }));
  await c.page.click('#approve li:has-text("Sadia") [data-ok]'); assert.ok(await c.page.evaluate(() => window.sawBusy), 'the pressed button shows that it is working'); await has(q1.page, '#status', 'Live'); await has(q1.page, '.roombtn', 'S 401');
  await c.page.click('#approve li:has-text("Imran") [data-no]'); await has(q2.page, '#alerts', 'was declined'); await bare(q2.page); await q2.shot('approval-declined'); await q2.page.reload(); await has(q2.page, '#join', 'Control room sign-in'); await bare(q2.page);
  await joinAs(q2.page, 'Imran', 'ctl-code-2027'); await c.page.click('#approve li:has-text("Imran") [data-ok]'); await has(q2.page, '#status', 'Live'); await q2.page.locator('#tabs').waitFor();
  // Approved people work offline, also after a reload, and a new name needs no new approval
  await give('Sadia', 's-305'); await has(q1.page, '#alerts', 'Assigned to you: Room S 305'); await q1.ctx.setOffline(true); await q1.page.reload(); await q1.page.click('.roombtn:has-text("S 305")'); await q1.page.getByLabel('Junior Present plus one').click(); await has(q1.page, '#status', '1 room not sent');
  await q1.ctx.setOffline(false); await has(q1.page, '#status', 'all sent'); await q1.page.click('#join [data-edit]'); await joinAs(q1.page, 'Sadia K', 'vol-code-2027'); await has(q1.page, '#join', 'Entering as Sadia K'); await has(q1.page, '#status', 'Live');
  // A wrong code typed by somebody already in does not throw them out
  await q1.page.click('#join [data-edit]'); await joinAs(q1.page, 'Sadia K', 'some-wrong-code'); await has(q1.page, '#join .bad', 'not right'); await q1.page.click('[data-cancel]'); await has(q1.page, '#status', 'Live'); await has(q1.page, '.roomhead', 'S 305');
  await joinAs(q3.page, 'Three', 'vol-code-2027'); await joinAs(q4.page, 'Four', 'vol-code-2027'); await has(q2.page, '#approve', 'Approve all 2'); await q2.page.evaluate(() => scrollTo(0, 0)); await q2.shot('approval-phone'); assert.ok(await wide(q2.page) <= 0, 'approval list scrolls sideways');
  await q2.page.click('[data-ok-all]'); for (const d of [q3, q4]) await has(d.page, '#status', 'Live'); await c.page.locator('#approve').waitFor({ state: 'hidden' });
  // Before the new rules are published, the new pages work as today. After it, those people wait too.
  await setRules(readFileSync('tests/firestore-before-approval.rules', 'utf8')); const q5 = await device('old-rules'); await q5.page.goto(`${base}/report.html`); await joinAs(q5.page, 'Early', 'vol-code-2027'); await has(q5.page, '#status', 'Live'); await q5.page.locator('.roombtn').first().waitFor();
  await setRules(rules); await q5.page.reload(); await has(q5.page, '#join', 'Volunteer sign-in'); await bare(q5.page); await joinAs(q5.page, 'Early', 'vol-code-2027'); await has(q5.page, '#join h2', 'Waiting for approval');
  await c.page.reload(); await c.page.click('#approve li:has-text("Early") [data-ok]'); await has(q5.page, '#status', 'Live');
  for (const d of [q1, q2, q3, q4, q5]) await d.ctx.close();
  await c.page.reload(); await has(c.page, '#status', 'Live'); letAll = true;
  step('nobody sees anything before approval, online or offline; approve, decline, approve all; approved phones work offline');

  // Assigning rooms
  const [y1, y2] = [await device('assign-one'), await device('assign-two')];
  for (const [d, n] of [[y1, 'Farhan'], [y2, 'Mitu']]) { await d.page.goto(`${base}/report.html`); await joinAs(d.page, n, 'vol-code-2027'); await has(d.page, '#rooms', 'No room is assigned to you yet'); }
  await c.page.click('[data-tab=assign]'); await c.page.locator('[data-assign="s-203"] option', { hasText: 'Mitu' }).waitFor({ state: 'attached' });
  const pick = async (page, id, name) => page.selectOption(`[data-assign="${id}"]`, await page.locator(`[data-assign="${id}"] option`, { hasText: name }).getAttribute('value')), held = (page, id, name) => page.waitForFunction(([i, n]) => { const x = document.querySelector(`[data-assign="${i}"]`); return !x.disabled && x.selectedOptions[0].text.startsWith(n); }, [id, name]);
  await pick(c.page, 's-203', 'Farhan'); await held(c.page, 's-203', 'Farhan'); await pick(c.page, 's-302', 'Farhan'); await held(c.page, 's-302', 'Farhan'); await has(y1.page, '#alerts', 'Assigned to you: Rooms S 203, S 302');
  await y1.page.evaluate(() => scrollTo(0, 0)); await y1.shot('assigned'); await y1.page.reload(); await has(y1.page, '#alerts', 'Assigned to you'); await y1.page.click('[data-roomsok]'); await y1.page.locator('.message').waitFor({ state: 'detached' });
  await y1.page.click('.roombtn:has-text("S 203")'); await field(y1.page, 'Junior Present').fill('21'); await y1.page.keyboard.press('Enter'); await has(y1.page, '#status', 'all sent');
  await y2.page.click('.roombtn:has-text("S 203")'); await has(y2.page, '#room .banner', 'assigned to Farhan'); await y2.page.waitForFunction(() => document.querySelector('[aria-label="Junior Present"]')?.value === '21'); assert.ok(await field(y2.page, 'Junior Present').isDisabled()); assert.ok(await y2.page.locator('[data-addnote]').isDisabled()); await y2.page.evaluate(() => scrollTo(0, 0)); await y2.shot('view-only');
  // Moving a room tells both people; the control room can still edit it; removing tells the one who had it
  await pick(c.page, 's-203', 'Mitu'); await has(y1.page, '#alerts', 'Not yours any more: Room S 203'); await has(y2.page, '#alerts', 'Assigned to you: Room S 203'); await field(y2.page, 'Junior Present').fill('22'); await y2.page.keyboard.press('Enter'); await has(y2.page, '#status', 'all sent'); await y1.page.waitForFunction(() => document.querySelector('[aria-label="Junior Present"]')?.value === '22' && document.querySelector('[aria-label="Junior Present"]').disabled);
  await y2.page.click('[data-roomsok]'); await held(c.page, 's-203', 'Mitu'); await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('assign', { fullPage: true });
  await c.page.click('[data-tab=work]'); await c.page.click('#workrooms .roombtn:has-text("S 203")'); await field(c.page, 'Junior Present').fill('23'); await c.page.keyboard.press('Enter'); await y2.page.waitForFunction(() => document.querySelector('[aria-label="Junior Present"]')?.value === '23'); await c.page.click('#workroom [data-close]');
  await c.page.click('[data-tab=assign]'); await c.page.click('[data-unassign="s-203"]'); await has(y2.page, '#alerts', 'Not yours any more: Room S 203'); await held(c.page, 's-203', 'Nobody');
  await c.page.setViewportSize({ width: 390, height: 844 }); assert.ok(await wide(c.page) <= 0, 'assignments scroll sideways'); await c.page.evaluate(() => scrollTo(0, 0)); await c.shot('assign-phone'); await c.page.setViewportSize({ width: 1280, height: 900 });
  // A plan change left unsent on the control room page of the same phone must not hide an assigned room
  await y1.page.click('#room [data-close]'); await y1.page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('bdmo.setup') || localStorage.getItem('bdmo.setup.volunteer')); s.rooms = s.rooms.filter((r) => r.id !== 's-302'); s.event.id = 'left-behind';
    localStorage.setItem('bdmo.setup', JSON.stringify(s)); localStorage.setItem('bdmo.setupUnsent', '{"base":1}'); localStorage.removeItem('bdmo.setup.volunteer');
  });
  await y1.page.reload(); await has(y1.page, '#status', 'Live'); await has(y1.page, '#rooms .roombtn:not(.view)', 'S 302'); assert.equal(await y1.page.locator('#alerts .bad').count(), 0);
  // Before the newest rules are published every volunteer can still change every room, and the page says how to turn it on
  await setRules(readFileSync('tests/firestore-before-assignment.rules', 'utf8')); await y2.page.reload(); await field(y2.page, 'Junior Present').fill('24'); await y2.page.keyboard.press('Enter'); await has(y2.page, '#status', 'all sent');
  await c.page.reload(); await c.page.click('[data-tab=assign]'); await has(c.page, '#assign .banner', 'publish the newest security rules'); await setRules(rules);
  await y1.ctx.close(); await y2.ctx.close(); await c.page.reload(); await has(c.page, '#status', 'Live'); await a.page.reload(); await has(a.page, '#status', 'Live');
  step('rooms are assigned, moved and removed; only the assigned volunteer and the control room can change them');

  // Changing the code locks volunteers out
  await env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), 'private/codes'), { volunteer: 'new-code-2027', control: 'ctl-code-2027' }));
  await a.page.getByLabel('Primary Returned plus one').click();
  await has(a.page, '#status', 'Not connected, 1 room not sent');
  await joinAs(a.page, 'Rahim', 'new-code-2027'); await has(a.page, '#status', 'all sent');
  step('changed code locks out old phones, and unsent counts go through after rejoining');

  // ----- superadmin -----
  assert.equal(await c.page.locator('[data-super]').count(), 0, 'no superadmin link inside the control room'); await c.page.click('#join [data-edit]');
  await superIn(c.page, 'boss@example.com', 'wrong password'); await bare(c.page); await has(c.page, '#join .bad', 'not right'); await c.page.click('[data-codes]'); await c.page.reload(); await has(c.page, '#status', 'Live');
  assert.equal(await c.page.locator('#tabs [data-tab=super]').isVisible(), false, 'the control room has no superadmin tab');
  await w.page.reload(); await superIn(w.page, 'boss@example.com', 'a long password 1'); await has(w.page, '#join .bad', `Your ID: ${bossId}`); await w.shot('super-not-yet');
  await c.page.click('[data-tab=plan]'); await c.page.locator('[data-do=saveplan]').waitFor(); // the control room keeps the plan until a superadmin exists
  await env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), 'admins', bossId), { name: 'Boss' })); // by hand, in the Firebase console
  await w.page.fill('[name=password]', 'a long password 1'); await w.page.click('[data-superform] .primary'); await has(w.page, '#join', 'Superadmin: Boss'); await has(w.page, '#status', 'Live');
  await has(c.page, '#plan .banner', 'Only the superadmin can change'); assert.equal(await c.page.locator('[data-do=saveplan], [data-do=fresh]').count(), 0); assert.ok(await field(c.page, 'Venue').isDisabled());
  await a.page.getByLabel('Primary Returned plus one').click(); await has(a.page, '#status', 'all sent');
  // A change saved offline by the control room before the lock is dropped, not stuck
  await w.page.click('[data-tab=plan]'); await field(w.page, 'Venue').fill('Superadmin hall'); await w.page.click('[data-do=saveplan]'); await has(w.page, '#plan', 'Plan saved'); await c.page.waitForFunction(() => document.querySelector('[data-path="event.venue"]')?.value === 'Superadmin hall');
  await c.page.evaluate(() => localStorage.setItem('bdmo.setupUnsent', '{"base":1}')); await c.page.reload(); await c.page.click('[data-tab=plan]'); await has(c.page, '#plan .banner', 'was not sent, and the shared plan is back');
  step('superadmin sign-in, and the seat plan belongs to the superadmin once set up');

  const su = (x) => w.page.click(`[data-su=${x}]`), note = (t) => has(w.page, '#super .banner', t);
  await w.page.click('[data-tab=super]'); await has(w.page, '.people.plain', 'Rahim');
  await w.page.fill('[data-f=message]', 'The exam starts <b>10 minutes</b> late'); await su('tell'); await note('Sent.');
  for (const d of [a, c]) await has(d.page, '.message', 'The exam starts <b>10 minutes</b> late');
  await a.page.evaluate(() => scrollTo(0, 0)); await a.shot('super-message'); await a.page.click('[data-seen]'); await a.page.reload(); await has(a.page, '#status', 'all sent'); assert.equal(await a.page.locator('.message').count(), 0);
  await su('untell'); await c.page.locator('.message').waitFor({ state: 'detached' });
  step('a message reaches everyone and can be closed or taken down');

  // Lock: also for a phone that was offline when it happened
  const present = field(a.page, 'Primary Present'), had = await present.inputValue();
  await a.ctx.setOffline(true); await present.fill('30'); await a.page.keyboard.press('Enter'); await has(a.page, '#status', '1 room not sent');
  await su('freeze'); await note('Counts are locked.'); await has(c.page, '#alerts', 'Counts are locked'); await a.ctx.setOffline(false);
  await has(a.page, '#status', 'Counts locked, 1 room not sent'); assert.ok(await present.isDisabled()); await a.page.evaluate(() => scrollTo(0, 0)); await a.shot('super-locked');
  assert.equal(await a.page.locator('#join form').count(), 0, 'a lock is not taken for a wrong code');
  await c.page.click('[data-tab=check]'); await c.page.fill('[data-ci-search]', '401'); await c.page.click('[data-ci-room="s-401"]'); assert.ok(await field(c.page, 'Primary Answer scripts').isDisabled());
  await c.page.click('[data-tab=live]'); await c.page.locator('[data-do=fill]:disabled').waitFor();
  await su('unfreeze'); await has(a.page, '#status', 'all sent'); await c.page.waitForFunction(() => /Primary\s+\S+\s+\S+\s+\S+\s+30\s/.test(document.querySelector('.rooms').innerText));
  await has(w.page, '.log', `Primary Present: ${had || 'blank'} → 30`); await has(w.page, '.log', 'Counts reopened'); await has(w.page, '.log', 'Venue: Old rules hall → Superadmin hall'.split(': ')[0]);
  step('lock stops every count, keeps unsent ones, and reopening sends them; the log has old and new values');

  // Restore a backup
  await w.page.click('[data-tab=files]'); const [kept] = await Promise.all([w.page.waitForEvent('download'), w.page.click('[data-do=save]')]), keptText = readFileSync(await kept.path());
  await present.fill('11'); await a.page.keyboard.press('Enter'); await has(a.page, '#status', 'all sent'); await w.page.click('[data-tab=super]'); await has(w.page, '.log', '30 → 11');
  const [auto] = await Promise.all([w.page.waitForEvent('download'), w.page.setInputFiles('[data-restore]', { name: 'kept.json', mimeType: 'application/json', buffer: keptText })]); assert.match(readFileSync(await auto.path(), 'utf8'), /"v":11/);
  await note('1 number changed'); await a.page.waitForFunction(() => document.querySelector('[aria-label="Primary Present"]')?.value === '30'); await has(w.page, '.log', '11 → 30'); assert.equal(await c.page.locator('.settle').count(), 0, 'no conflict after a restore');
  // The whole event, after a fresh start by mistake
  await w.page.click('[data-tab=plan]'); await Promise.all([w.page.waitForEvent('download'), w.page.click('[data-do=fresh]')]); await a.page.waitForFunction(() => document.querySelector('[aria-label="Primary Present"]')?.value === '');
  await w.page.click('[data-tab=super]'); await Promise.all([w.page.waitForEvent('download'), w.page.setInputFiles('[data-restore]', { name: 'kept.json', mimeType: 'application/json', buffer: keptText })]);
  await note('rooms and times are put back'); await a.page.waitForFunction(() => document.querySelector('[aria-label="Primary Present"]')?.value === '30');
  step('a backup restores one number, and a whole event after Start fresh');

  // Publishing: refused until the database rules are in, then students see it, also offline
  const live = (path, o) => fetch(`http://127.0.0.1:9000/${path}.json?ns=demo-bdmo`, { ...o, headers: { authorization: 'Bearer owner' } });
  await live('.settings/rules', { method: 'PUT', body: '{"rules":{".read":false,".write":false}}' });
  const p = await device('student-live'); await p.page.goto(`${base}/seat.html`); await p.page.click('.cat:has-text("প্রাইমারি")'); await p.page.fill('#roll', '114462'); await p.page.click('.big'); await has(p.page, '.roomno', 'S 401');
  await su('publish'); await note('Paste the publishing rules'); await live('.settings/rules', { method: 'PUT', body: await w.page.locator('#super pre').innerText() });
  assert.equal((await fetch('http://127.0.0.1:9000/plan.json?ns=demo-bdmo', { method: 'PUT', body: '{"json":"{}","at":1}' })).status, 401, 'nobody else can publish');
  await w.page.click('[data-tab=plan]'); await field(w.page, 'Room, room S 401').fill('S 999'); await w.page.click('[data-do=saveplan]'); await has(w.page, '#plan', 'Students still see an older plan'); await w.page.click('#plan [data-tab=super]');
  await su('publish'); await note('Published.'); await note('Students see the current seat plan');
  const seen = await (await fetch('http://127.0.0.1:9000/plan.json?ns=demo-bdmo')).json(); assert.deepEqual(Object.keys(JSON.parse(seen.json)).sort(), ['event', 'rooms', 'times'], 'only the plan is public');
  await p.page.reload(); await has(p.page, '.roomno', 'S 999');
  // From now on saving is enough: a new exam time reaches pages that are already open
  await w.page.click('[data-tab=plan]'); for (const [c, t] of [['Primary', '08:15'], ['Junior', '12:30']]) await field(w.page, `${c} start`).fill(t); await w.page.click('[data-do=saveplan]'); await has(w.page, '#plan .good', 'Students see it too');
  const wake = (q) => q.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))); await wake(p.page);
  await has(p.page, '.ticket', '৮:১৫'); await w.page.click('[data-tab=super]');
  await has(p.page, '#offline', 'ইন্টারনেট'); await p.ctx.setOffline(true); await p.page.reload(); await has(p.page, '.roomno', 'S 999'); await p.ctx.close();
  await has(w.page, '#super .people.plain', '(you)'); // the list of superadmins loads again when the tab is opened
  await w.page.setViewportSize({ width: 900, height: 900 }); await w.page.evaluate(() => { document.querySelector('[data-rules]').open = true; });
  assert.ok(await w.page.evaluate(() => { const r = document.querySelector('#super pre'), c = r.closest('.card'); return r.getBoundingClientRect().right <= c.getBoundingClientRect().right; }), 'the rules text stays inside its card'); await w.shot('super-900');
  await w.page.evaluate(() => { document.querySelector('[data-rules]').open = false; }); await w.page.setViewportSize({ width: 1280, height: 900 }); await w.page.evaluate(() => scrollTo(0, 0)); await w.shot('super', { fullPage: true });
  step('one button publishes to students, later saves reach open pages, and it works offline after');

  // Student information: one student at a time for the right username, never the list. All names are invented.
  const q = await device('student-info'), find = async (cat, roll) => { await q.page.goto(`${base}/seat.html`); await q.page.fill('#roll', roll); await q.page.click(`.cat:has-text("${cat}")`); await q.page.click('.big'); await q.page.locator('.ticket').waitFor(); };
  await find('প্রাইমারি', '114462'); await q.page.waitForTimeout(600); assert.equal(await q.page.locator('.ticket .own, .ticket .nomatch').count(), 0, 'nothing is said before a list is online');
  await w.page.setInputFiles('[data-studentfile]', 'tests/students-test.xlsx'); await note('The file is read'); const card = w.page.locator('[data-students]');
  for (const x of ['3 students', '1 lines could not be read', '1 usernames were there twice', '2 of 3 districts', '2 students chosen', 'Everyone chosen has a room']) assert.ok((await card.innerText()).includes(x), x);
  await su('sendstudents'); await note('2 students are online'); await w.shot('students');
  await find('প্রাইমারি', '114462'); await has(q.page, '.own .name', 'Test Student Ayon & Co'); await has(q.page, '.own', 'শ্রেণি ৪'); await has(q.page, '.roomno', 'S 999'); await q.shot('student-info');
  await find('জুনিয়র', '102667'); await has(q.page, '.own .name', 'Test <b>Bold</b>'); await has(q.page, '.own', 'Narsingdi'); assert.doesNotMatch(await q.page.evaluate(() => JSON.stringify(localStorage)), /Bold|Narsingdi/, 'nothing about a student is kept on the phone');
  await find('প্রাইমারি', '539856'); await has(q.page, '.ticket .nomatch', 'তালিকায়'); assert.equal(await q.page.locator('.own').count(), 0, 'a district that was not chosen is not online');
  // The username alone finds the category, and a wrong choice is put right
  const type = async (roll, cat) => { await q.page.fill('#roll', roll); if (cat) await q.page.click(`.cat:has-text("${cat}")`); await q.page.click('.big'); };
  await q.page.evaluate(() => localStorage.clear()); await q.page.goto(`${base}/seat.html`);
  await type('102667'); await has(q.page, '.own .name', 'Test <b>Bold</b>'); await has(q.page, '.ticket .who', 'জুনিয়র'); assert.equal(await q.page.locator('#cats :checked').inputValue(), 'J'); assert.equal(await q.page.locator('.moved').count(), 0); await q.shot('username-only', { fullPage: true });
  // Opened again on a slow line: the room this phone was sure of shows at once
  let slow; const gate = new Promise((ok) => { slow = ok; }); await q.page.route('**/students/**', async (r) => { await gate; r.continue().catch(() => {}); }); await q.page.reload(); await q.page.locator('.ticket').waitFor({ timeout: 3000 }); assert.equal(await q.page.locator('.own').count(), 0); slow(); await has(q.page, '.own .name', 'Bold'); await q.page.unroute('**/students/**');
  await type('114462', 'জুনিয়র'); await has(q.page, '.moved', 'প্রাইমারি'); await has(q.page, '.own .name', 'Ayon'); await has(q.page, '.roomno', 'S 999'); assert.equal(await q.page.locator('#cats :checked').inputValue(), 'P'); await q.shot('switched', { fullPage: true });
  await type('539856'); await has(q.page, '#result', 'কোনটি'); assert.equal(await q.page.locator('.ticket').count(), 0, 'a room is never guessed'); await q.page.click('#result [data-switch=P]'); await has(q.page, '.nomatch', 'তালিকায়');
  // No room is shown while the answer is on its way, and an answer that never comes ends in the question
  let free; const later = new Promise((ok) => { free = ok; }); await q.page.route('**/students/**', async (r) => { await later; r.continue().catch(() => {}); });
  await type('102667'); await has(q.page, '#result .wait', 'খোঁজা'); await has(q.page, '#result', 'কোনটি'); free(); await has(q.page, '.own .name', 'Bold'); await q.page.unroute('**/students/**');
  await find('প্রাইমারি', '114462'); // for the offline check below
  const raw = (path, o) => fetch(`http://127.0.0.1:9000/${path}.json?ns=demo-bdmo${o?.q || ''}`, o).then((r) => r.status);
  for (const path of ['students', '', 'publishers']) assert.equal(await raw(path), 401, `${path || 'everything'} cannot be read`);
  assert.equal(await raw('students', { q: '&shallow=true' }), 401); assert.equal(await raw('students', { q: '&orderBy="$key"&limitToFirst=5' }), 401); assert.equal(await raw('students/P-114462'), 200);
  assert.equal(await raw('students/P-114462', { method: 'PUT', body: '{"n":"x"}' }), 401); assert.equal(await raw('students/P-114462', { method: 'DELETE' }), 401);
  await q.ctx.setOffline(true); await q.page.reload(); await has(q.page, '.roomno', 'S 999'); assert.equal(await q.page.locator('.own').count(), 0); await q.ctx.setOffline(false);
  await su('dropstudents'); await note('is deleted'); assert.equal(await (await live('students')).json(), null); await find('প্রাইমারি', '114462'); await q.page.waitForTimeout(600); assert.equal(await q.page.locator('.ticket .own, .ticket .nomatch').count(), 0); await q.ctx.close();
  step('a student sees their own information, and nobody can read the list');

  // A second superadmin
  await w.page.fill('[data-f=newname]', 'Nadia'); await w.page.fill('[data-f=newmail]', 'nadia@example.com'); await su('add'); await note('Nadia is a superadmin'); await has(w.page, '.people.plain', 'nadia@example.com');
  const mails = (await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-bdmo/oobCodes')).json()).oobCodes, link = mails.filter((x) => x.email === 'nadia@example.com' && x.requestType === 'PASSWORD_RESET').at(-1); assert.ok(link);
  await fetch(`${link.oobLink}&newPassword=nadia-password-1`);
  const n = await device('nadia'); await n.page.goto(`${base}/report.html`); await has(n.page, '#join h2', 'Volunteer sign-in'); assert.equal(await n.page.getByText('Superadmin').count(), 0, 'the volunteer page does not mention superadmins'); await n.shot('signin-volunteer'); await n.page.goto(`${base}/admin.html#superadmin`); await has(n.page, '#join h2', 'Superadmin sign-in'); await bare(n.page); await n.shot('signin-super'); await n.page.click('[data-codes]'); await has(n.page, '#join h2', 'Control room sign-in'); await n.shot('signin-control'); await superIn(n.page, 'nadia@example.com', 'nadia-password-1'); await has(n.page, '#join', 'Superadmin: Nadia'); await has(n.page, '[data-tab=super][aria-selected=true]', 'Superadmin');
  await has(n.page, '#super', 'Only the first superadmin can add or remove'); assert.equal(await n.page.locator('[data-su=drop], [data-su=add]').count(), 0); await has(n.page, '.log', 'Boss'); assert.ok(await wide(n.page) <= 0, 'superadmin page scrolls sideways'); await n.shot('super-phone', { fullPage: true });
  await n.page.click('[data-su=publish]'); await has(n.page, '#super .banner', 'Published.');
  // Somebody registered this address before its owner: no power, and the site says so
  await account('taken@example.com', 'thief password 1'); await w.page.fill('[data-f=newname]', 'Taken'); await w.page.fill('[data-f=newmail]', 'taken@example.com'); await su('add'); await note('may not have been made by its owner'); await w.page.locator('[data-f=newid]').waitFor();
  const x = await device('thief'); await x.page.goto(`${base}/admin.html`); await superIn(x.page, 'taken@example.com', 'thief password 1'); await has(x.page, '#join .bad', 'not a superadmin yet'); await x.ctx.close();
  await w.page.locator('li', { hasText: 'nadia@example.com' }).locator('[data-su=drop]').click(); await note('Nadia is not a superadmin any more');
  await n.page.click('[data-su=publish]'); await has(n.page, '#super .banner, #join .bad, #alerts .banner', /refused|not a superadmin|sign-in ended/); await n.ctx.close();
  step('the first superadmin adds and removes another, and a stolen address gives no power');

  // People and codes
  await w.page.locator('.plain li', { hasText: 'Rahim' }).first().locator('[data-su=remove]').click(); await note('Rahim is removed'); await has(a.page, '#alerts', 'enter the code to ask again'); await bare(a.page); await a.shot('removed');
  await a.page.reload(); await has(a.page, '#alerts', 'enter the code to ask again'); await bare(a.page); // still out after a reload
  await joinAs(a.page, 'Rahim', 'new-code-2027'); await has(a.page, '#status', 'Live'); // asked again, and approved again
  await w.page.fill('[data-f=volunteer]', 'short'); await su('codes'); await note('at least 8'); await su('make'); const fresh = await field(w.page, 'Volunteer code').inputValue(), ctl = await field(w.page, 'Control room code').inputValue(); await su('codes'); await note('Codes changed');
  await has(a.page, '#status', 'Not connected'); await has(c.page, '#status', 'Not connected'); // open pages find out by themselves
  await bare(a.page); await bare(c.page); await joinAs(a.page, 'Rahim', fresh); await has(a.page, '#status', 'all sent');
  await c.page.reload(); await joinAs(c.page, 'Control', ctl); await has(c.page, '#status', 'Live'); await has(w.page, '.log', 'Volunteer and Control room code changed'); assert.ok(!(await w.page.locator('.log').innerText()).includes(fresh), 'codes never enter the log');
  // Hand the plan back, and sign out
  await su('planopen'); await note('The control room can change'); await c.page.click('[data-tab=plan]'); await c.page.locator('[data-do=saveplan]').waitFor(); await w.page.click('[data-signout]'); await has(w.page, '#status', 'Not connected'); assert.equal(await w.page.locator('#tabs [data-tab=super]').isVisible(), false);
  await w.ctx.close();
  step('removing a person, letting them back, changing codes, handing the plan back, signing out');

  // No Firebase at all: files only
  const f = await device('files', { live: false }), g = await device('files-control', { live: false, width: 1280 });
  await f.page.goto(`${base}/report.html`); await f.page.fill('[name=who]', 'Mitu'); await f.page.click('#join .primary');
  await f.page.click('.roombtn:has-text("S 203")'); await field(f.page, 'Junior Sent').fill('45'); await f.page.keyboard.press('Enter');
  const [d1] = await Promise.all([f.page.waitForEvent('download'), f.page.click('[data-do=save]')]);
  await g.page.goto(`${base}/admin.html`); await g.page.fill('[name=who]', 'Control'); await g.page.click('#join .primary');
  await g.page.click('[data-tab=files]'); await g.page.setInputFiles('[data-import]', await d1.path()); await has(g.page, '#files', '1 room updated from Mitu');
  await g.page.click('[data-tab=live]'); await has(g.page, '.rooms', 'Mitu');
  step('file exchange works with no Firebase');
  assert.deepEqual(errors, []);
  console.log('ALL PASSED');
} catch (e) {
  console.error('FAILED', e, errors);
  process.exitCode = 1;
  if (process.env.SHOTS) for (const [i, x] of browser.contexts().entries()) for (const p of x.pages()) await p.screenshot({ path: `${process.env.SHOTS}/fail-${i}.png` }).catch(() => {});
} finally { done = true; await approver; await browser.close(); await env.cleanup(); server.close(); }
