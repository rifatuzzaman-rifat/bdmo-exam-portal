import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as c from '../core.js';
import { version } from '../tools/stamp.mjs';

const old = readFileSync(new URL('plan-2026.json', import.meta.url), 'utf8');
const plan = c.planFromJson(old);
const put = (room, key, v, by = 'A', at = 1) => c.mergeRoom(room, { f: { [key]: c.setReg(room?.f?.[key], v, by, at) }, n: {} });

test('reads the 2026 seat plan', () => {
  assert.equal(plan.rooms.length, 19);
  assert.equal(plan.times.P.start, '09:45');
  assert.deepEqual(c.checkPlan(plan.rooms), []);
  assert.equal(c.lookup(plan, 'P', 114462).room.name, 'S 401');
  assert.equal(c.lookup(plan, 'P', 540000).room, null, 'rolls between two rooms belong to nobody');
  assert.equal(c.lookup(plan, 'J', 751582).room.name, 'S 309');
  assert.equal(c.plannedSeats(plan.rooms[0].cats.J), null, 'a range must not be read as a seat count');
});
test('roll input accepts Bangla digits and prefixes', () => {
  assert.deepEqual(c.parseRoll('১১৪৪৬২'), { cat: null, roll: 114462 });
  assert.deepEqual(c.parseRoll(' HS-0012 '), { cat: 'HS', roll: 12 });
  assert.deepEqual(c.parseRoll('জুনিয়র ১২'), { cat: 'J', roll: 12 });
  for (const bad of ['', 'abc', 'X-12', '12a', '1234567890']) assert.equal(c.parseRoll(bad), null);
});
test('CSV by range, with seats, and one student per line', () => {
  const [r] = c.planFromCsv('Room,Location,Category,From,To,Seats\r\n"S 401","4th, east",Primary,1,400,38\r\n');
  assert.equal(r.where, '4th, east'); assert.equal(c.plannedSeats(r.cats.P), 38);
  const [e] = c.planFromCsv('Room,Category,Roll\nS 1,P,500\nS 1,P,3\n');
  assert.deepEqual(e.cats.P.rolls, [[3, 3], [500, 500]]); assert.equal(c.plannedSeats(e.cats.P), 2);
  assert.throws(() => c.planFromCsv('Room,Category,Roll\nS 1,Q,5\n'), /Line 2/);
});
test('overlaps within a category are caught', () => {
  const rooms = c.planFromCsv('Room,Category,From,To\nA,P,1,100\nB,P,5,6\nC,P,90,120\nD,J,1,100\n');
  assert.equal(c.checkPlan(rooms).length, 2);
});
test('later edit wins, separate edits conflict, resolution sticks', () => {
  const base = put(null, 'P.sent', 40);
  const a = put(base, 'P.sent', 41, 'A', 2), b = put(base, 'P.sent', 38, 'B', 3);
  assert.equal(c.regValue(c.mergeRoom(base, a).f['P.sent']), 41);
  const m = c.mergeRoom(a, b);
  assert.equal(c.conflictsIn(m).length, 1);
  const solved = put(m, 'P.sent', 38, 'Control', 4);
  for (const stale of [a, b, m, base]) {
    const again = c.mergeRoom(solved, stale);
    assert.equal(c.conflictsIn(again).length, 0, 'an old file must not reopen a settled conflict');
    assert.equal(c.regValue(again.f['P.sent']), 38);
  }
  assert.equal(c.conflictsIn(c.mergeRoom(put(base, 'P.sent', 9, 'A'), put(base, 'P.sent', 9, 'B'))).length, 0, 'same number is not a conflict');
});
test('merge gives one answer in any order, including repeats', () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 300; i++) {
    const copies = [c.emptyRoom(), c.emptyRoom(), c.emptyRoom()];
    for (let k = 0; k < 12; k++) {
      const x = rnd(3);
      copies[x] = rnd(3) ? put(copies[x], `P.${c.FIELDS[rnd(2)]}`, rnd(5), 'x', rnd(9)) : c.mergeRoom(copies[x], copies[rnd(3)]);
    }
    const [x, y, z] = copies, p = c.packRoom, m = c.mergeRoom;
    assert.equal(p(m(m(x, y), z)), p(m(x, m(y, z))));
    assert.equal(p(m(x, y)), p(m(y, x)));
    assert.equal(p(m(m(x, y), y)), p(m(x, y)));
  }
});
test('an unseen value that arrives while typing is kept', () => {
  const mine = put(null, 'P.sent', 5), arrived = put(mine, 'P.sent', 6, 'B', 2);
  const r = c.setReg(arrived.f['P.sent'], 7, 'A', 3, mine.f['P.sent'].h.map((h) => h.id));
  assert.equal(c.isConflict(r), true);
});
test('totals do not cancel, blanks stay incomplete', () => {
  const setup = { event: { name: 'E' }, rooms: c.planFromCsv('Room,Category,From,To,Seats\nA,P,1,9,40\nB,P,10,19,40\nC,P,20,29,40\n') };
  const fill = (s, r, p) => put(put(put(null, 'P.sent', s), 'P.returned', r), 'P.present', p);
  const counts = { a: fill(40, 2, 36), b: fill(40, 0, 42), c: put(null, 'P.sent', 40) };
  const s = c.summarize(setup, counts);
  assert.equal(s.total.unaccounted, 4); assert.equal(s.total.incomplete, 1); assert.equal(s.total.used, 78);
  assert.equal(s.rooms[1].rows[0].unaccounted, -2); assert.equal(s.rooms[2].rows[0].unaccounted, null);
});
test('seat helper follows the clock and the plan', () => {
  const at = (h, m, date = '2027-01-02') => ({ date, at: h * 60 + m });
  const p = c.cleanSetup({ event: { id: 'e', date: '2027-01-02' }, rooms: plan.rooms, times: { P: { start: '10:00', end: '11:00' }, S: { start: '10:00', end: '11:00' }, J: { start: '14:00', end: '15:00' }, HS: { start: '14:00' } } });
  const cats = (now, x = p) => { const s = c.sessionNow(x, now); return s.list[s.index].cats.join(); };
  assert.equal(cats(at(7, 0)), 'P,S'); assert.equal(cats(at(10, 59)), 'P,S'); assert.equal(cats(at(11, 0)), 'J,HS'); assert.equal(cats(at(20, 0)), 'J,HS');
  assert.equal(cats(at(15, 0, '2027-01-01')), 'P,S', 'another day starts with the first session');
  const noEnd = { ...p, times: { P: { start: '10:00' }, J: { start: '14:00' } } };
  assert.equal(cats(at(10, 59), noEnd), 'P'); assert.equal(cats(at(11, 0), noEnd), 'J', 'no end time means one hour');
  assert.equal(cats(at(10, 16), { ...p, times: { P: { start: '10:00' }, J: { start: '10:15' } } }), 'J', 'never later than the next start');
  assert.deepEqual(c.sessionNow({ ...p, times: {} }, at(9, 0)).list, []);
  assert.deepEqual(c.dhakaNow(Date.UTC(2027, 0, 1, 19, 5)), at(1, 5));
  const both = c.findSeats(p, 430600, ['P', 'S']);
  assert.deepEqual(both.here.map((x) => x.room.name), ['S 401', 'S 404'], 'both possible rooms are shown');
  assert.deepEqual(c.findSeats(p, 200000, ['P', 'S']).here.map((x) => [x.room.name, x.cats.join()]), [['S 401', 'P,S']], 'one card when both sit in one room');
});
test('who is working', () => {
  const now = 1e12, m = 60000, rooms = [{ id: 'a' }, { id: 'b' }, { id: 'c', complete: true }, { id: 'd' }];
  const p = (id, room, min, state = 'here') => ({ id, name: id, room, state, at: now - min * m });
  const w = c.whoIsWorking([p('x', 'a', 1), p('y', 'a', 5), p('z', 'b', 9), p('q', 'd', 1, 'away'), p('old', 'b', 900)], rooms, now);
  assert.equal(w.active, 2); assert.deepEqual(w.crowded[0].names, ['x', 'y']);
  assert.deepEqual(w.empty.map((r) => r.id), ['b', 'd']); assert.deepEqual(w.list.map((x) => x.id), ['x', 'y', 'q', 'z']);
});
test('scripts handed over are compared with Present and never mixed with it', () => {
  const setup = { ...plan, event: { name: 'E' } }, id = 's-401', k = c.checkId(id);
  let room = null, check = null;
  for (const [f, v] of [['sent', 42], ['returned', 5], ['present', 37]]) room = put(put(room, `P.${f}`, v), `S.${f}`, v);
  const at = (counts = { [id]: room, [k]: check }) => c.checkIns(setup, counts).find((u) => u.room.id === id);
  assert.equal(at().state, 'waiting');
  // Extra questions were counted here for a short time. Old numbers must be ignored.
  const old = { f: { 'P.unused': { h: [{ id: 'a', v: 1, by: 'C', at: 1 }], s: [] }, 'P.unusedBy': { h: [{ id: 'b', v: 'X', by: 'C', at: 1 }], s: [] } }, n: {} };
  assert.equal(at({ [id]: room, [k]: old }).state, 'waiting'); assert.equal(c.packRoom(old), c.packRoom(null)); assert.equal(c.allRooms({ rooms: [] }, { [k]: old }).length, 0);
  check = put(check, 'P.scripts', 36, 'C'); assert.equal(at().state, 'bad'); assert.equal(at().rows[0].diff, -1);
  check = put(check, 'P.scripts', 37, 'C', 2); assert.equal(at().state, 'part');
  check = put(put(check, 'S.scripts', 37, 'C'), 'P.scriptsBy', 'Karim'); assert.equal(at().state, 'ok'); assert.equal(at().rows[0].broughtBy, 'Karim'); assert.deepEqual(at().receivers, ['C']);
  const both = c.summarize(setup, { [id]: room, [k]: check });
  assert.equal(both.rooms.length, 19, 'the check is not listed as a room'); assert.equal(both.total.present, 74, 'the check does not enter the totals');
  assert.equal(at({ [k]: check }).state, 'novol');
  assert.match(c.masterCsv(setup, { [id]: room, [k]: check }), /S 401,.*Primary.*,37,0,Match,Karim,C\r\n/);
  check = c.mergeRoom(put(check, 'P.scripts', 36, 'C', 3), put(check, 'P.scripts', 35, 'D', 3)); assert.equal(at().state, 'bad'); assert.ok(at().rows[0].clash);
  assert.equal(c.regValue(c.cleanRoom({ f: { 'P.scriptsBy': { h: [{ id: 'a', v: 7 }] } } }).f['P.scriptsBy']), null);
  assert.equal(c.allRooms({ rooms: [] }, { [k]: check })[0].id, id, 'a removed room with a check is still shown');
});
test('CSV export neutralises formulas and quotes', () => {
  const setup = { event: { name: 'E' }, rooms: c.planFromCsv('Room,Category,From,To\n=1+1,P,1,9\n') };
  assert.match(c.masterCsv(setup, {}), /,'=1\+1,/);
});
test('damaged files are refused and hostile content is cleaned', () => {
  assert.throws(() => c.readBundle('nope')); assert.throws(() => c.readBundle('{"kind":"x"}'));
  const r = c.cleanRoom({ f: { 'P.sent': { h: [{ id: 'a1', v: '<b>', by: 5, at: 'x' }], s: null }, evil: {} }, n: { '<x>': { t: 'a' } } });
  assert.deepEqual(r, { f: { 'P.sent': { h: [{ id: 'a1', v: null, by: '', at: 0 }], s: [] } }, n: {} });
});
test('files survive a round trip', () => {
  const setup = c.cleanSetup({ event: { id: 'e' }, ...plan }), counts = { 's-401': put(null, 'P.sent', 3) };
  assert.deepEqual(c.readBundle(c.makeBundle(setup, counts, 'A')).counts, counts);
});
test('activity log lines carry old and new values', () => {
  const put = (r, k, v, by, at) => ({ f: { ...r?.f, [k]: c.setReg(r?.f?.[k], v, by, at) }, n: r?.n || {} });
  const a = put(null, 'P.present', 36, 'Rahim', 1), b = put(a, 'P.present', 35, 'Rahim', 2);
  assert.deepEqual(c.countChanges(null, a, 'Rahim'), ['Primary Present: blank → 36']);
  assert.deepEqual(c.countChanges(a, b, 'Control'), ['Primary Present: 36 → 35 (Rahim)']);
  assert.deepEqual(c.countChanges(b, b, 'x'), []);
  const both = c.mergeRoom(b, put(a, 'P.present', 40, 'Karim', 3));
  assert.match(c.countChanges(b, both, 'x')[0], /two different numbers, .*35 \(Rahim\).*/);
  assert.match(c.countChanges(both, put(both, 'P.present', 40, 'C', 4), 'C')[0], /35 or 40 settled as 40|40 or 35 settled as 40/);
  assert.deepEqual(c.countChanges(a, { ...a, n: { x1: { by: 'Rahim', at: 1, t: 'torn' } } }, 'Rahim'), ['Note: torn']);
  const plan = c.cleanSetup(JSON.parse(readFileSync(new URL('../data.json', import.meta.url)))), next = structuredClone(plan);
  assert.deepEqual(c.planChanges(plan, next), []);
  next.rooms[0].cats[Object.keys(next.rooms[0].cats)[0]].seats = 7; const gone = next.rooms.pop(); next.times.P = { start: '09:00' }; next.event.id = 'new';
  const lines = c.planChanges(plan, next);
  assert.ok(lines.some((l) => /seats: .* → 7$/.test(l)) && lines.includes(`Room ${gone.name} removed`) && lines.some((l) => /^Primary time: .* → 09:00$/.test(l)) && /from zero/.test(lines[0]));
  const long = c.logText(Array.from({ length: 900 }, (_, i) => `line number ${i}`)); assert.ok(long.length < 3000); assert.match(long, /and \d+ more changes$/);
});
test('a backup puts every number back, and the edits win over what is there', () => {
  const set = (v, id = 'a') => ({ f: { 'P.sent': c.setReg(null, v, 'x', 1) }, n: {}, id });
  const now = { r1: set(5), r2: set(9), r3: set(3) }, old = { r1: set(5), r2: set(8), r4: set(1) };
  assert.deepEqual(c.restoreEdits(now, old).sort(), [['r2', 'P.sent', 8], ['r3', 'P.sent', null], ['r4', 'P.sent', 1]]);
  assert.match(c.newCode('vol'), /^vol-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.ok(JSON.parse(c.publishRules('abc')).rules.plan['.read']);
});
test('published seat file is valid and sw.js is stamped', () => {
  const d = JSON.parse(readFileSync(new URL('../data.json', import.meta.url)));
  assert.deepEqual(c.checkPlan(c.cleanSetup(d).rooms), []);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), new RegExp(`VERSION = '${version()}'`), 'run: npm run stamp');
});
test('one exam at a time, reminders and the final report', () => {
  const setup = c.cleanSetup({ event: { id: 'e', name: 'Dhaka', date: '2027-01-02' }, times: { P: { start: '10:00', end: '11:00' }, J: { start: '14:00', end: '15:00' } },
    rooms: [{ id: 'a', name: 'A', cats: { P: { rolls: [], seats: 40 }, J: { rolls: [], seats: 30 } } }, { id: 'b', name: 'B', cats: { J: { rolls: [], seats: 20 } } }] });
  let a = put(null, 'P.sent', 45); a = put(a, 'P.returned', 8); a = put(a, 'P.present', 36);
  const counts = { a }, at = (hm, date = '2027-01-02') => ({ date, at: +hm.slice(0, 2) * 60 + +hm.slice(3) }), what = (x) => x.map((y) => `${y.kind} ${y.start} ${y.rooms.map((r) => r.name)}`);
  const am = c.summarize(setup, counts, ['P']); assert.deepEqual(am.rooms.map((r) => [r.name, r.complete]), [['A', true]]); assert.equal(c.summarize(setup, counts).rooms[0].complete, false);
  assert.equal(c.startedLast(['14:00', '10:00'], '2027-01-02', at('13:59')), '10:00'); assert.equal(c.startedLast(['14:00', '10:00'], '2027-01-02', at('14:00')), '14:00'); assert.equal(c.startedLast(['14:00', '10:00'], '2027-01-02', at('15:00', '2027-01-01')), '10:00');
  assert.deepEqual(what(c.reminders(setup, {}, ['a', 'b'], at('10:19'))), []); assert.deepEqual(what(c.reminders(setup, {}, ['a', 'b'], at('10:20'))), ['count 10:00 A']); assert.deepEqual(what(c.reminders(setup, counts, ['a', 'b'], at('10:20'))), []);
  assert.deepEqual(what(c.reminders(setup, counts, ['a'], at('11:00'))), ['end 10:00 A']); assert.deepEqual(what(c.reminders(setup, counts, ['b'], at('14:30'))), ['count 14:00 B']); assert.deepEqual(what(c.reminders(setup, {}, ['a'], at('10:30', '2027-01-01'))), []);
  const f = c.finalReport(setup, counts, [{ state: 'open', kind: 'medical', roomName: 'A' }]); assert.equal(f.total.present, 36); assert.equal(f.cats[0].rate, 90); assert.equal(f.cats[0].absent, 4); assert.deepEqual(c.reportLines(f).papers, ['Room A, Primary: 1 paper missing']);
  const text = c.reportText(setup, counts); assert.match(text, /NOT FINAL: 2 categories not counted, 3 script counts missing/); assert.match(text, /Primary: 36 of 40 \(90%\)/); assert.match(text, /^Present: 36$/m, 'no share of seats while rooms are missing');
});
test('rolls and rooms are found however they are written', () => {
  assert.deepEqual(c.parseRoll('114 462'), { cat: null, roll: 114462 }); assert.deepEqual(c.parseRoll('HS ১১৪,৪৬২'), { cat: 'HS', roll: 114462 });
  for (const q of ['s401', '৪০১', 'S-401', 's 401', '4th fl', '']) assert.ok(c.finds(['S 401', '4th Floor'], q), q);
  assert.ok(!c.finds(['S 401', '4th Floor'], '14')); assert.ok(!c.finds(['S 401', '4th Floor'], '402'));
});
