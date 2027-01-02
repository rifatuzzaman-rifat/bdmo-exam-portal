// Things people do on exam day that once lost a number, hid something or said something wrong.
// Run with: npm run test:situations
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
// A signed-in, approved person on their own device.
async function person(role, rooms = []) {
  const ctx = await browser.newContext({ viewport: { width: role === 'control' ? 1200 : 390, height: 844 } }), name = `P${++n}`, said = [];
  await ctx.addInitScript(() => localStorage.setItem('bdmo.emulator', '1'));
  await wholeDay(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000); page.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  await page.goto(`${base}/${role === 'control' ? 'admin' : 'report'}.html`); await page.fill('[name=who]', name); await page.fill('[name=code]', `${role.slice(0, 3)}-code-2027`.replace('con-', 'ctl-')); await page.click('#join .primary'); await has(page, '#join h2', 'Waiting for approval');
  const id = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).uid, role === 'control' ? 'bdmo.who.control' : 'bdmo.who');
  await put(`members/${id}`, { name, role, code: role === 'control' ? 'ctl-code-2027' : 'vol-code-2027', state: 'approved', at: serverTimestamp() });
  for (const r of rooms) await put(`assign/${r}`, { uid: id, name, by: 'Test', at: serverTimestamp() });
  await has(page, '#status', 'Live');
  const open = async (r) => { await page.evaluate((x) => { location.hash = x; }, r); await has(page, role === 'control' ? '#workroom h2' : '#room h2', r.slice(2)); await field(page, 'Junior Present').waitFor(); };
  const stored = (r, text) => page.waitForFunction(([e, i, t]) => JSON.stringify(JSON.parse(localStorage.getItem(`bdmo.counts.${e}`) || '{}')[i] || '').includes(t), [event, r, text], { timeout: 4000 });
  return { ctx, page, id, name, open, stored, said };
}
async function test(name, f) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  const all = [], who = async (...a) => { const p = await person(...a); all.push(p); return p; };
  try { await f(who); console.log('ok -', name); } catch (e) { failed++; console.log('FAILED -', name, '\n  ', String(e.message).split('\n').slice(0, 4).join('\n   '), String(e.stack).match(/situations.mjs:\d+/g)?.[0]); }
  for (const p of all) await p.ctx.close();
}
await test('script checking goes from the stacks to the winners', async (who) => {
  const a = await who('control'), b = await who('control'), shot = async (p, name) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/marks-${name}.png`, fullPage: true }); };
  const p = a.page, box = (k) => p.locator(`[data-mk="${k}"]`), type = async (k, v) => { await box(k).fill(String(v)); await box(k).blur(); };
  await count('s-203~in', 'J.scripts', 40);
  await p.click('[data-tab=marks]'); await p.click('[data-mk-cat=J]'); await has(p, '#marks .tile', '40');
  await p.locator('[data-mk=a0]').click(); for (const v of [9, 10, 8, 6]) { await p.keyboard.type(String(v)); await p.keyboard.press('Enter'); }
  await type('a4', 3); await type('a6', 2); await type('a7', 1); await p.click('[data-mk-do=zero]'); await has(p, '#marks .bad', '1 script missing');
  await type('a4', 4); await has(p, '#marks .warn', 'Total 40'); assert.equal(await box('a8').inputValue(), '0');
  await type('cut', 9); assert.equal(await box('cut').inputValue(), ''); await type('cut', 4); await has(p, '#marks', '7 scripts go to the second check');
  await p.click('[data-mk-do=move]'); await has(p, '#marks', '8 scripts go'); assert.equal(await box('b3').inputValue(), '5'); assert.equal(await box('b4').inputValue(), '5'); assert.equal(await box('a3').inputValue(), '6'); await has(p, '.stacks small', 'was 6');
  for (const [k, v] of [['c8', 0], ['c7', 1], ['c6', 2], ['c5', 0], ['c4', 1]]) await type(k, v); await has(p, '#marks .bad', '4 scripts missing');
  assert.ok(await p.evaluate(() => { const [h, r] = ['.rough thead', '.rough tbody'].map((x) => [...document.querySelector(`${x} tr`).children].map((c) => Math.round(c.getBoundingClientRect().left))); return h.join() === r.join(); }), 'the columns line up');
  const pile = async (mark, up, down, n) => { await p.selectOption('[data-pile=mark]', mark); for (const [k, v] of [['up', up], ['down', down], ['n', n]]) await p.fill(`[data-pile=${k}]`, v); await p.click('.pile button'); };
  await pile('4', '2', '', '2'); await has(p, '#marks .good', '4↑↑ has 2 scripts'); await pile('4', '1', '2', '1'); await has(p, '#marks .good', '4↓ has 1 script'); await p.fill('[data-pile=down]', '1'); await has(p, '.pile button', 'Add to 4↓'); await pile('4', '', '1', '1'); await has(p, '#marks .good', '4↓. It now has 2'); await has(p, '#marks .good', 'All 8 scripts came back');
  await pile('4', '5', '', 'x'); await has(p, '#marks .warn', 'Write how many scripts'); await pile('4', '1', '1', '1'); assert.equal(await box('c4').inputValue(), '2'); await type('c4', 1); await pile('7', '', '1', '1'); await type('c7d1', ''); assert.equal(await box('c7d1').count(), 0); await has(p, '.ranks tr', '4↑↑');
  const win = async (name, place, mark) => { await p.selectOption('[data-add=place]', place); await p.fill('[data-add=name]', name); await p.selectOption('[data-add=row]', mark); await p.click('.winadd:not(.pile) button'); await has(p, '.winners li', name); };
  await p.fill('[data-add=name]', 'user_one'); await p.click('.winadd:not(.pile) button'); assert.equal(await p.locator('.winners li').count(), 0, 'numbers only');
  await win('5550001', '1', 'c7'); await win('5550002', '2', 'c6'); await win('5550003', 'H', 'c4u2'); assert.equal(await p.locator('.winners li').count(), 3);
  // Everybody in the control room sees it, and only they do
  await b.page.click('[data-tab=marks]'); await b.page.click('[data-mk-cat=J]'); await has(b.page, '.winners li', '5550002'); await has(b.page, '[data-mk-cat=J]', 'Winners saved');
  await b.page.locator('.winners li', { hasText: '5550002' }).locator('button').click(); await p.waitForFunction(() => document.querySelectorAll('.winners li').length === 2);
  await b.page.click('[data-mk-cat=P]'); assert.equal(await b.page.locator('.winners li').count(), 0); assert.equal(await b.page.locator('[data-mk=a0]').inputValue(), '');
  await shot(p, 'computer'); await p.setViewportSize({ width: 390, height: 844 }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); await shot(p, 'phone'); await p.setViewportSize({ width: 320, height: 640 }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); await p.setViewportSize({ width: 1200, height: 844 });
  // The file for volunteers has neither marks nor winners, the backup has both
  await p.click('[data-tab=files]'); const file = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return readFileSync(await d.path(), 'utf8'); };
  assert.doesNotMatch(await file('[data-do=share]'), /5550001|~marks|~prizes/); assert.match(await file('[data-do=save]'), /5550001/);
  await p.evaluate(() => { window.print = () => {}; }); await p.click('[data-tab=marks]'); await p.click('[data-do=p-marks]'); assert.doesNotMatch(await p.locator('#print').innerHTML(), /5550001/); await p.click('[data-do=p-result][data-cat=J]'); await p.waitForFunction(() => /5550001/.test(document.querySelector('#print').innerHTML));
  // The report of all categories, from both places
  await p.evaluate(() => { navigator.share = async (x) => { window.shared = x.text; }; }); await p.click('#marks .whole [data-do=sendresults]'); await p.waitForFunction(() => /NOT FINAL[\s\S]*Champion \(1\): 5550001/.test(window.shared));
  const csv = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return readFileSync(await d.path(), 'utf8'); }; assert.match(await csv('#marks [data-do=winnerscsv]'), /Junior,Honorable Mention,5550003,4,2,4↑↑/); assert.match(await csv('#marks [data-do=markscsv]'), /Junior,First check,9,10,8,6,4,0,2,1,0,40/);
  await p.click('[data-tab=files]'); await p.click('#files [data-do=p-results]'); await p.waitForFunction(() => /Results report[\s\S]*5550003/.test(document.querySelector('#print').innerHTML));
  if (process.env.SHOTS) await p.pdf({ path: `${process.env.SHOTS}/marks.pdf`, preferCSSPageSize: true });
});
// All names are invented.
await test('winners show the name, class and district, and a wrong username is noticed', async (who) => {
  const live = (path, v) => fetch(`http://127.0.0.1:9000/${path}.json?ns=demo-bdmo`, { method: 'PUT', headers: { authorization: 'Bearer owner' }, body: JSON.stringify(v) });
  const open = await fetch('http://127.0.0.1:9000/.settings/rules.json?ns=demo-bdmo', { method: 'PUT', headers: { authorization: 'Bearer owner' }, body: JSON.stringify({ rules: { studentsInfo: { '.read': true }, students: { $id: { '.read': true } } } }) }); assert.ok(open.ok);
  await live('students', { 'P-700001': { n: 'Anika Test & Co', c: 'Class 5', d: 'Dhaka', v: 'Dhaka' }, 'J-700002': { n: 'Karim Sample', c: '7', d: 'Narsingdi', v: 'Dhaka' } }); await live('studentsInfo', { at: 1, count: 2, districts: 'Dhaka' });
  const a = await who('control'), p = a.page, shot = async (name) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/names-${name}.png`, fullPage: true }); };
  await p.evaluate(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; });
  await p.click('[data-tab=marks]'); await p.click('[data-mk-cat=P]');
  const type = (v) => p.locator('[data-add=name]').pressSequentially(v), add = async (v) => { await p.fill('[data-add=name]', v); await p.click('.winadd:not(.pile) button'); await has(p, '.winners li', v); };
  // While typing, before it is added
  await type('700001'); await has(p, '.typed', 'Anika Test & Co, Class 5, Dhaka'); assert.equal(await p.evaluate(() => document.activeElement.dataset.add), 'name'); await type('9'); await has(p, '.typed', 'Not in the student list'); await p.fill('[data-add=name]', '');
  await add('700001'); await has(p, '.winners li', 'Anika Test & Co, Class 5, Dhaka');
  await add('700002'); await has(p, '.winners .odd', 'This username is in Junior'); await has(p, '.winners li', 'Karim Sample, Class 7, Narsingdi');
  await add('700003'); await has(p, '.winners .odd', 'Not in the student list');
  await p.setViewportSize({ width: 320, height: 700 }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); await p.setViewportSize({ width: 390, height: 844 }); await type('700001'); await has(p, '.typed', 'Anika'); await shot('phone'); await p.fill('[data-add=name]', '');
  const paper = async (sel) => { const n = await p.evaluate(() => window.printed || 0); await p.click(sel); await p.waitForFunction((x) => window.printed > x, n); return p.locator('#print').innerText(); }, html = () => p.locator('#print').innerHTML();
  await paper('[data-do=p-result][data-cat=P]'); assert.match(await html(), /700001<\/b><\/td><td>Anika Test &amp; Co<\/td><td>Class 5<\/td><td>Dhaka/);
  // From the other tab on a page just opened, when nothing was looked up yet
  await p.reload(); await has(p, '#status', 'Live'); await p.evaluate(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; }); await p.click('[data-tab=files]');
  await paper('#files [data-do=p-results]'); const h = await html(); assert.match(h, /Karim Sample<small>Check: this username is in Junior<\/small><\/td><td>Class 7/); assert.match(h, /700003<\/b><\/td><td><small>Check: not in the student list/);
  if (process.env.SHOTS) await p.pdf({ path: `${process.env.SHOTS}/names.pdf`, preferCSSPageSize: true });
  assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /Anika|Karim/, 'names are not kept on the device');
  // No answer at all: winners are still added and printed
  await p.route('**/students**', () => {}); await p.reload(); await has(p, '#status', 'Live'); await p.evaluate(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; }); await p.click('[data-tab=marks]'); await p.click('[data-mk-cat=P]'); await add('700004'); await paper('[data-do=p-result][data-cat=P]'); assert.match(await html(), /700004/);
  await a.ctx.setOffline(true); await p.unroute('**/students**'); await add('700005'); await has(p, '.winners li', '700005'); await a.ctx.setOffline(false);
  await live('students', null); await live('studentsInfo', null);
  await live('.settings/rules', JSON.parse(readFileSync('tests/database-closed.rules.json', 'utf8')));
});
await test('script checking works offline, and two people counting the same stack see both numbers', async (who) => {
  const a = await who('control'), b = await who('control');
  for (const x of [a, b]) { await x.page.click('[data-tab=marks]'); await x.page.click('[data-mk-cat=S]'); }
  const type = async (x, v) => { await x.page.fill('[data-mk=a2]', v); await x.page.locator('[data-mk=a2]').blur(); };
  await a.ctx.setOffline(true); await b.ctx.setOffline(true); await type(a, '11'); await type(b, '12'); await a.ctx.setOffline(false); await b.ctx.setOffline(false);
  await has(a.page, '#marks .bad', 'Two different numbers for mark 2', { timeout: 30000 }); await type(a, '12'); await b.page.waitForFunction(() => document.querySelector('[data-mk=a2]').value === '12' && !document.querySelector('#marks .bad'));
});
// Each category is final on its own. All names are invented.
await test('a finished category is given out while the others are still open', async (who) => {
  const plan = JSON.parse(readFileSync('tests/plan-test.json')), rooms = plan.rooms.filter((r) => r.cats?.S).map((r) => r.id), owner = { authorization: 'Bearer owner' };
  const live = (path, v) => fetch(`http://127.0.0.1:9000/${path}.json?ns=demo-bdmo`, { method: 'PUT', headers: owner, body: JSON.stringify(v) });
  await live('.settings/rules', { rules: { studentsInfo: { '.read': true }, students: { $id: { '.read': true } } } });
  const names = ['Arif Sample', 'Bina Sample', 'Chandan Sample', 'Dola Sample', 'Emon Sample', 'Farah Sample', 'Gazi Sample', 'Hena Sample', 'Imran Sample', 'Jui Sample'], marks = [8, 7, 7, 6, 6, 6, 5, 5, 5, 5];
  await live('students', Object.fromEntries(names.map((n, i) => [`S-80000${i}`, { n, c: i % 2 ? 'Class 9' : 'Class 10', d: i % 3 ? 'Dhaka' : 'Narsingdi', v: 'Dhaka' }]))); await live('studentsInfo', { at: 1, count: 10, districts: 'Dhaka' });
  const text = (v, i) => ({ h: [{ id: `q${i}`, v, by: 'Control', at: Date.now() }], s: [] }), fields = (id, o) => put(`events/${event}/counts/${id}`, { json: JSON.stringify({ f: Object.fromEntries(Object.entries(o).map(([k, v], i) => [`S.${k}`, text(v, i)])), n: {} }), by: 'Control', at: serverTimestamp() });
  for (const r of rooms.slice(1)) await count(`${r}~in`, 'S.scripts', 0);
  await fields('S~marks', { a0: 4, a1: 6, a2: 8, a3: 7, a4: 5, a5: 4, a6: 3, a7: 2, a8: 1, cut: 4, c4: 5, c5: 4, c6: 3, c7: 2, c8: 1 });
  await fields('S~prizes', Object.fromEntries(names.map((_, i) => [`wn${i}`, `${i < 1 ? 1 : i < 3 ? 2 : i < 6 ? 3 : 'H'}${marks[i]}:80000${i}`])));
  const a = await who('control'), b = await who('control'), p = a.page, shot = async (q, name) => { if (process.env.SHOTS) await q.screenshot({ path: `${process.env.SHOTS}/final-${name}.png`, fullPage: true }); };
  await p.evaluate(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; navigator.share = async (x) => { window.shared = x.text; }; });
  const paper = async (sel) => { const n = await p.evaluate(() => window.printed || 0); await p.click(sel); await p.waitForFunction((x) => window.printed > x, n); return p.locator('#print').innerHTML(); };
  await p.click('[data-tab=marks]'); await p.click('[data-mk-cat=S]'); const row = p.locator('.reslist li', { hasText: 'Higher Secondary' }), mine = p.locator('#marks .reslist li').filter({ has: p.locator('[data-cat=S]') });
  await has(p, '#marks .warn', 'Before Secondary can be final: 1 room has not handed in scripts'); assert.equal(await p.locator('[data-mk-do=finish]').count(), 0);
  await count(`${rooms[0]}~in`, 'S.scripts', 40); await p.locator('[data-mk-do=finish]').waitFor(); await shot(p, 'before');
  assert.match(await paper('#marks [data-do=p-result][data-cat=S]'), /NOT FINAL[\s\S]*the list of winners is not finished/);
  await p.click('[data-mk-do=finish]'); await has(p, '#marks .good', 'Secondary is final'); await has(p, '[data-mk-cat=S]', 'Final'); assert.match(await mine.innerText(), /Final[\s\S]*10 winners/); assert.match(await row.innerText(), /Not final/);
  await b.page.click('[data-tab=marks]'); await has(b.page, '[data-mk-cat=S]', 'Final');
  const one = await paper('#marks .reslist [data-do=p-result][data-cat=S]'); assert.match(one, /class="yes">FINAL</); assert.doesNotMatch(one, /Still to do|Primary|Junior/); assert.equal(await p.locator('#print article').count(), 1); assert.match(one, /800000<\/b><\/td><td>Arif Sample/);
  if (process.env.SHOTS) await p.pdf({ path: `${process.env.SHOTS}/one.pdf`, preferCSSPageSize: true });
  await mine.locator('[data-do=sendresults]').click(); await p.waitForFunction(() => /Secondary: FINAL, 10 winners\nChampion \(1\): 800000/.test(window.shared)); assert.doesNotMatch(await p.evaluate(() => window.shared), /Primary|Junior|NOT FINAL/);
  const all = await paper('#marks [data-do=p-results]'); assert.match(all, /of 4 final/); assert.match(all, /Primary: /); if (process.env.SHOTS) await p.pdf({ path: `${process.env.SHOTS}/all.pdf`, preferCSSPageSize: true });
  for (const width of [390, 320]) { await p.setViewportSize({ width, height: 800 }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); if (width === 390) await shot(p, 'phone'); }
  // Somebody removes a winner later: not final any more, until Finish is pressed again
  await b.page.click('[data-mk-cat=S]'); await b.page.locator('.winners li', { hasText: '800009' }).locator('button').click(); await has(p, '#marks .banner', 'The winners changed after Finish'); await p.click('[data-mk-do=finish]'); await has(p, '#marks .good', 'Secondary is final'); await has(b.page, '#marks .good', 'Secondary is final');
  await live('students', null); await live('studentsInfo', null);
  await live('.settings/rules', JSON.parse(readFileSync('tests/database-closed.rules.json', 'utf8')));
});
await test('winners stay closed until the new rules are published, and the marks work', async (who) => {
  const old = rules.replace(/match \/private\/marking \{[^}]*\}/, '').replace(/allow get: if control\(\) \|\| \(staff\(\) && !roomId[^;]*;\s*allow list: if control\(\);/, 'allow read: if staff();');
  assert.notEqual(old, rules); assert.match(old, /allow read: if staff\(\);\s*allow create, update: if staff\(\) && \(control/); await setRules(old); await pause(500);
  try {
    const { page } = await who('control'); await page.click('[data-tab=marks]'); await page.click('[data-mk-cat=HS]'); await has(page, '#marks', 'Winners are off until'); assert.equal(await page.locator('.winadd').count(), 0);
    await page.fill('[data-mk=a1]', '5'); await page.locator('[data-mk=a1]').blur(); await has(page, '#status', 'all sent');
  } finally { await setRules(rules); }
});
await test('a number being typed is saved although somebody else changed the room meanwhile', async (who) => {
  const { page, open, stored } = await who('volunteer', ['s-203']); await open('s-203');
  await field(page, 'Junior Present').click(); await page.keyboard.type('27'); await count('s-203', 'J.sent', 44); await page.waitForFunction(() => document.querySelector('[data-num="J.sent"]').value === '44');
  await page.click('#room h2'); await stored('s-203', '"v":27');
});
await test('a number being typed is saved when the person goes back to the rooms', async (who) => {
  const { page, open, stored } = await who('volunteer', ['s-206']); await open('s-206');
  await field(page, 'Junior Present').click(); await page.keyboard.type('28'); await page.goBack(); await page.locator('#rooms .roombtn').first().waitFor(); await stored('s-206', '"v":28');
});
await test('a number typed in the control room window is saved when Escape closes it', async (who) => {
  const { page, stored } = await who('control'); await page.click('#live .rooms [data-open="s-207"]'); await field(page, 'Junior Present').click(); await page.keyboard.type('29'); await page.keyboard.press('Escape'); await stored('s-207', '"v":29');
});
await test('a number typed in the control room is saved once when the person goes back, not also to a room that does not exist', async (who) => {
  const { page, open, stored } = await who('control'); await page.click('[data-tab=work]'); await open('s-207'); await field(page, 'Junior Present').click(); await page.keyboard.type('31'); await page.goBack(); await stored('s-207', '"v":31'); await pause(600);
  assert.deepEqual(await page.evaluate((e) => Object.keys(JSON.parse(localStorage.getItem(`bdmo.counts.${e}`))).filter((id) => !/^s-|~/.test(id)), event), []); await page.click('[data-tab=live]'); assert.doesNotMatch(await page.locator('#live .rooms').innerText(), /null/);
});
await test('answer scripts being typed are saved when another tab is opened', async (who) => {
  const { page, stored } = await who('control'); await page.click('[data-tab=check]'); await page.locator('[data-ci-start]').last().click(); await page.click('[data-ci-room="s-210"]'); await field(page, 'Junior Answer scripts').click(); await page.keyboard.type('26');
  await count('s-210', 'J.present', 26); await pause(1500); await page.click('[data-tab=live]'); await stored('s-210~in', '"v":26');
});
await test('the page says Live again after the internet was gone for a moment', async (who) => {
  const { ctx, page } = await who('volunteer', ['s-211']); await pause(1500);
  await ctx.setOffline(true); await has(page, '#status', 'Offline'); await pause(400); await ctx.setOffline(false); await has(page, '#status', 'Live', { timeout: 20000 });
});
await test('a plan changed by two people at once is not overwritten without asking', async (who) => {
  const a = await who('control'), b = await who('control');
  for (const x of [a, b]) await x.page.click('[data-tab=plan]');
  await a.page.fill('[data-path="event.venue"]', 'Venue from A'); await b.page.fill('[data-path="times.J.end"]', '15:30'); await b.page.click('[data-do=saveplan]'); await has(b.page, '#plan .good', 'Plan saved');
  await pause(2000); await a.page.click('[data-do=saveplan]'); await pause(1500); const s = a.said.join(); assert.match(s, /changed/i, `asked: ${s}`);
});
await test('rooms are found by number in any way of writing', async (who) => {
  const { page } = await who('volunteer'); for (const q of ['s401', '৪০১', 'S-401']) { await page.fill('[data-search]', q); await pause(150); assert.equal(await page.locator('#rooms .roombtn').count(), 1, q); }
});
await test('spare papers can be typed in Bangla digits', async (who) => {
  const { page, stored } = await who('control'); await count('s-302', 'J.seats', 30); await pause(1000); await page.fill('[data-extra]', '৫'); await page.click('[data-do=fill]'); await stored('s-302', '"v":35');
});
await test('a number that somebody else corrected is not put back by a phone that only stands in the box', async (who) => {
  const { page, open, stored } = await who('volunteer', ['s-303']); await open('s-303');
  await field(page, 'Junior Present').click(); await page.keyboard.type('30'); await page.keyboard.press('Tab'); await stored('s-303', '"v":30'); await field(page, 'Junior Present').click(); await pause(1500);
  const old = await page.evaluate((e) => JSON.parse(localStorage.getItem(`bdmo.counts.${e}`))['s-303'].f['J.present'].h[0].id, event);
  await put(`events/${event}/counts/s-303`, { json: JSON.stringify({ f: { 'J.present': { h: [{ id: 'fixed', v: 35, by: 'Control', at: Date.now() }], s: [old] } }, n: {} }), by: 'Control', at: serverTimestamp() });
  await stored('s-303', '"v":35'); await pause(300); assert.equal(await field(page, 'Junior Present').inputValue(), '35');
  await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await pause(300); assert.equal(await page.locator('#room .clash').count(), 0);
});
await test('a room that left the seat plan can be taken back from the volunteer', async (who) => {
  const v = await who('volunteer', ['old-room']), c = await who('control'); await has(v.page, '#alerts', 'not in the seat plan'); await c.page.click('[data-tab=assign]'); await c.page.click('[data-unassign="old-room"]'); await v.page.locator('#alerts', { hasText: 'not in the seat plan' }).waitFor({ state: 'detached' });
});
await test('a volunteer is reminded to count and then to bring the scripts', async (who) => {
  const { page, open } = await who('volunteer', ['s-401', 's-302']); const at = (t) => page.goto(`${base}/report.html?at=${t}`).then(() => has(page, '#status', 'Live'));
  await at('10:10'); await pause(600); assert.equal(await page.locator('.remind').count(), 0); await at('10:25'); await has(page, '.remind', 'Time to count, 10:00 AM exam: S 401'); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/remind.png` });
  await page.click('.remind a'); await field(page, 'Primary Present').waitFor(); for (const c of ['Primary', 'Secondary']) for (const [f, v] of [['Returned', '4'], ['Present', '30']]) { await field(page, `${c} ${f}`).fill(v); await field(page, `${c} ${f}`).blur(); }
  await page.locator('.remind').waitFor({ state: 'detached' }); await at('11:02'); await has(page, '.remind', 'has ended: S 401'); await page.click('[data-reminded]'); await page.locator('.remind').waitFor({ state: 'detached' }); await at('11:05'); await pause(600); assert.equal(await page.locator('.remind').count(), 0);
});
await test('the control room sees the exam that is running, and sends the final report', async (who) => {
  const { page } = await who('control'); await page.addInitScript(() => { navigator.share = async (x) => { window.shared = x.text; }; window.print = () => { window.printed = document.querySelector('#print').innerText; }; });
  await page.goto(`${base}/admin.html?at=10:40`); await has(page, '#live [data-exam][aria-pressed=true]', '10:00 AM Primary, Secondary'); await has(page, '#live .banner', 'Not counted yet, 10:00 AM exam'); assert.equal(await page.locator('#live .rooms td', { hasText: 'Junior' }).count(), 0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/exam.png` });
  await page.click('[data-exam=all]'); await has(page, '#live .rooms td', 'Junior'); await page.click('.exams .link'); await page.locator('#live .rooms td', { hasText: 'Junior' }).first().waitFor({ state: 'detached' }); await page.goto(`${base}/admin.html?at=14:01`); await has(page, '#live [data-exam][aria-pressed=true]', '2:00 PM Junior');
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'scrolls sideways'); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/exam-phone.png` });
  await page.click('[data-tab=files]'); await page.click('[data-do=sendreport]'); await page.waitForFunction(() => /NOT FINAL/.test(window.shared)); await page.click('[data-do=p-final]'); await page.waitForFunction(() => /students present[\s\S]*Question papers that do not match/i.test(window.printed));
  if (process.env.SHOTS) { await page.setViewportSize({ width: 794, height: 1123 }); await page.emulateMedia({ media: 'print' }); await page.screenshot({ path: `${process.env.SHOTS}/final.png` }); }
});
await test('the exam filter also works in Assign rooms, Room report and the printed pages', async (who) => {
  const v = await who('volunteer', ['s-402', 's-303']), { page } = await who('control'), rooms = (sel) => page.locator(sel).count(); await page.addInitScript(() => { window.print = () => { window.printed = document.querySelector('#print').innerText; }; });
  await page.goto(`${base}/admin.html?at=10:40`); await page.click('[data-tab=assign]'); await page.locator('[data-assign="s-402"]').waitFor(); await has(page, '#assign [aria-pressed=true]', '10:00 AM');
  assert.equal(await rooms('[data-assign="s-303"]'), 0); await has(page, '#assign .banner', 'of the other exam'); await page.fill('[data-assign-search]', '303'); await page.locator('[data-assign="s-303"]').waitFor(); await page.fill('[data-assign-search]', '');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/assign-exam.png` });
  await page.click('[data-unassign-all]'); await page.waitForFunction(() => document.querySelector('[data-assign="s-402"]')?.value === ''); await page.click('#assign [data-exam=all]'); await page.waitForFunction((id) => document.querySelector('[data-assign="s-303"]')?.value === id, v.id);
  await page.click('#assign [data-exam="14:00"]'); await page.click('[data-tab=work]'); await has(page, '#workrooms [aria-pressed=true]', '2:00 PM'); assert.equal(await rooms('#workrooms [href="#s-402"]'), 0); assert.equal(await rooms('#workrooms [href="#s-303"]'), 1); await page.fill('[data-search]', '402'); await page.locator('#workrooms [href="#s-402"]').waitFor();
  await page.click('[data-tab=files]'); const print = async (what, exam) => { await page.click(`[data-print-exam="${exam}"]`); await page.evaluate(() => { window.printed = ''; }); await page.click(`[data-do=${what}]`); await page.waitForFunction(() => window.printed); return page.evaluate(() => window.printed); };
  for (const what of ['p-sum', 'p-check', 'p-all', 'p-blank']) { const am = await print(what, '10:00'); assert.match(am, /Only the 10:00 AM exam: Primary, Secondary/, what); assert.ok(am.includes('S 402') && !am.includes('S 303'), what); const day = await print(what, 'all'); assert.ok(!/Only the/.test(day) && day.includes('S 303'), what); }
  await page.setViewportSize({ width: 390, height: 844 }); for (const t of ['assign', 'work', 'check', 'files']) { await page.click(`[data-tab=${t}]`); await pause(400); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${t} scrolls sideways`); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/f-${t}.png` }); }
});
// Last, because it changes the plan for everybody.
await test('the real seat plan, where one room has all four categories, fits a phone and is named once', async (who) => {
  const real = JSON.parse(readFileSync('data.json')), room = real.rooms.find((r) => Object.keys(r.cats).length === 4);
  const reg = (v) => ({ h: [{ id: `y${v}`, v, by: 'T', at: Date.now() }], s: [] }), save = (id, f) => put(`events/${event}/counts/${id}`, { json: JSON.stringify({ f: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, reg(v)])), n: {} }), by: 'T', at: serverTimestamp() });
  await put('portal/current', { json: JSON.stringify({ ...real, event: { ...real.event, id: event }, rev: 900, by: 'T', at: Date.now() }), rev: 900, at: serverTimestamp() });
  await save(room.id, { 'P.present': 30, 'J.present': 31 }); await save(`${room.id}~in`, { 'P.scripts': 29, 'J.scripts': 30 });
  const v = await who('volunteer', [room.id]), c = await who('control');
  for (const w of [320, 360, 390, 412]) { await v.page.setViewportSize({ width: w, height: 800 }); assert.equal(await v.page.evaluate(() => [...document.querySelectorAll('.roombtn .marks span')].filter((x) => x.getBoundingClientRect().right > x.closest('.roombtn').getBoundingClientRect().right - 8).length), 0, `width ${w}`); }
  await has(c.page, '#live .banner.bad', `${room.name} (10:00 AM and 2:00 PM)`);
});
await test('messages reach the whole team, also when the rules are published later', async (who) => {
  const old = readFileSync('tests/firestore-before-team-messages.rules', 'utf8'); await setRules(old); await pause(300);
  const a = await who('volunteer', ['s-401']), b = await who('volunteer', ['s-305']), c = await who('control');
  const send = async (p, text) => { await p.click('[data-ask]'); await p.click('.kind:has-text("Something")'); await p.fill('[name=text]', text); await p.click('.ask-form .big'); };
  await send(a.page, 'Fan is broken'); await has(c.page, '.desk .open', 'Fan is broken'); await has(a.page, '#help .state', 'Waiting for the control room');
  assert.equal(await b.page.locator('.team-help, [data-reply]').count(), 0); await b.page.locator('[data-ask]').waitFor(); assert.equal(await a.page.locator('[data-reply]').count(), 0);
  await setRules(rules); await b.page.reload(); await has(b.page, '.team-help .open', 'Fan is broken'); await has(b.page, '.team-help .open', a.name);
  // A message that comes while numbers are typed does not move the room
  await b.open('s-305'); assert.equal(await b.page.locator('.team-help .request').count(), 0); const top = () => b.page.locator('#room').evaluate((x) => x.offsetTop), before = await top();
  await c.page.click('[data-tab=work]'); await send(c.page, 'All rooms: collect the scripts now'); await has(b.page, '.team-help .pill', '2 open'); assert.equal(await top(), before);
  await b.page.click('[data-team]'); await has(b.page, '.team-help .open', 'All rooms: collect'); await has(b.page, '.team-help .open', c.name);
  await b.page.locator('.team-help .request', { hasText: 'Fan' }).locator('input').fill('My reply'); await b.ctx.setOffline(true); await b.page.locator('.team-help .request', { hasText: 'Fan' }).locator('.replybox button').click(); await has(b.page, '#help .banner', 'did not send');
  assert.equal(await b.page.locator('.team-help .request', { hasText: 'Fan' }).locator('input').inputValue(), 'My reply'); await b.ctx.setOffline(false); await b.page.locator('.team-help .request', { hasText: 'Fan' }).locator('.replybox button').click(); await has(c.page, '.desk .reply', 'My reply');
  await has(c.page, '.desk .open .reply', 'My reply'); // still waiting for the control room
  await c.page.locator('.desk .request', { hasText: 'Fan' }).locator('[data-set=resolved]').click(); await has(b.page, '.team-help summary', '1 finished');
  await b.page.setViewportSize({ width: 320, height: 800 }); assert.equal(await b.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await c.page.locator('.desk .request', { hasText: 'All rooms' }).locator('[data-set=resolved]').click(); await has(b.page, '.team-help .pill', '0 open');
});
await test('the room report shows only the exam that is running', async (who) => {
  const real = JSON.parse(readFileSync('data.json')), { rooms } = real, four = rooms.filter((r) => Object.keys(r.cats).length === 4)[1].id, late = rooms.find((r) => Object.keys(r.cats).join() === 'HS').id;
  await put('portal/current', { json: JSON.stringify({ ...real, event: { ...real.event, id: event }, rev: 901, by: 'T', at: Date.now() }), rev: 901, at: serverTimestamp() });
  const v = await who('volunteer', [four, late]), { page } = v, at = (t, r = '') => page.goto(`${base}/report.html?at=${t}${r && `#${r}`}`).then(() => has(page, '#status', 'Live'));
  const cards = async (sel = '#room') => (await page.locator(`${sel} .catcard h3`).allInnerTexts()).map((x) => x.split('Rolls')[0].trim()), shot = (f, x = page) => process.env.SHOTS && x.screenshot({ path: `${process.env.SHOTS}/${f}.png` });
  // One of the rooms has all four categories, the other only the afternoon exam
  await at('09:00'); await has(page, '#rooms [aria-pressed=true]', '10:00 AM Primary, Secondary'); assert.equal(await page.locator('#rooms .roomgrid').first().locator('.roombtn').count(), 2, 'own rooms always show'); assert.equal((await page.locator(`#rooms [href="#${four}"] .marks`).innerText()).replace(/\s/g, ''), 'PS'); await shot('one-exam-list');
  await page.click(`#rooms [href="#${four}"]`); await has(page, '#room h2', 'Room'); assert.deepEqual(await cards(), ['Primary', 'Secondary']); await shot('one-exam-room');
  // The other exam is one tap away, and a number typed just before the tap is kept
  await field(page, 'Primary Sent').click(); await page.keyboard.type('33'); await page.click('#room [data-exam="14:00"]'); await field(page, 'Junior Sent').waitFor(); assert.deepEqual(await cards(), ['Junior', 'Higher Secondary']); await v.stored(four, '"v":33');
  await page.click('#room .exams .link'); await field(page, 'Primary Sent').waitFor(); assert.equal(await field(page, 'Primary Sent').inputValue(), '33');
  await at('14:01', four); await field(page, 'Junior Sent').waitFor(); assert.deepEqual(await cards(), ['Junior', 'Higher Secondary']);
  // Two different counts in the other exam are never hidden
  await put(`events/${event}/counts/${four}`, { json: JSON.stringify({ f: { 'P.present': { h: [{ id: 'a1', v: 30, by: 'A', at: 1 }, { id: 'b1', v: 31, by: 'B', at: 2 }], s: [] } }, n: {} }), by: 'A', at: serverTimestamp() }); await has(page, '#room .clash', 'Two different counts'); assert.deepEqual(await cards(), ['Primary', 'Junior', 'Higher Secondary']);
  const c = await who('control'); await c.page.goto(`${base}/admin.html?at=10:10#${late}`); await has(c.page, '#workroom .banner', 'No category sits in this room in this exam'); await c.page.click('#workroom [data-exam=all]'); await field(c.page, 'Higher Secondary Sent').waitFor(); await c.page.click('#workroom [data-close]');
  await c.page.click('#workrooms .exams .link'); await has(c.page, '#workrooms [aria-pressed=true]', '10:00 AM'); assert.equal(await c.page.locator(`#workrooms [href="#${late}"]`).count(), 0); await c.page.click(`#workrooms [href="#${four}"]`); await field(c.page, 'Secondary Sent').waitFor(); await shot('one-exam-control', c.page);
  // Handover of the earlier exam opens the volunteer's report at that exam, also in the afternoon
  await c.page.goto(`${base}/admin.html?at=14:10`); await c.page.click('[data-tab=check]'); await c.page.click('[data-ci-start="10:00"]'); await c.page.click(`[data-ci-room="${four}"]`); await c.page.click('#check [data-open]'); await field(c.page, 'Secondary Sent').waitFor(); assert.equal(await field(c.page, 'Junior Sent').count(), 0); await c.page.click('dialog#room [data-close]');
  // Settling two different counts is not the same as reading the superadmin's message
  const errors = []; c.page.on('pageerror', (e) => errors.push(e.message)); await c.page.click('[data-tab=live]'); await c.page.click('.settle [data-pick="P.present"]'); await c.page.locator('.settle [data-pick="P.present"]').first().waitFor({ state: 'detached' });
  assert.deepEqual(errors, []); assert.equal(await c.page.evaluate(() => localStorage.getItem('bdmo.msgSeen')), null);
});
await browser.close(); await env.cleanup(); server.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exitCode = failed ? 1 : 0;
