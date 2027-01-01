// Pure logic shared by every page. No DOM, storage or network access here.

export const CATS = ['P', 'J', 'S', 'HS'];
export const CAT_NAME = { P: 'Primary', J: 'Junior', S: 'Secondary', HS: 'Higher Secondary' };
export const CAT_NAME_BN = { P: 'প্রাইমারি', J: 'জুনিয়র', S: 'সেকেন্ডারি', HS: 'হায়ার সেকেন্ডারি' };
// Each category has one shape and colour on every page.
export const catMark = (c) => `<i class="mark m-${c}" aria-hidden="true"></i>`;
export const floorOf = (room) => {
  const m = String(room?.where || '').match(/(\d{1,2})(?:st|nd|rd|th)\s+floor/i);
  return m && +m[1] > 0 ? +m[1] : null;
};
// St. Joseph has two buildings: rooms like "N 202" are in the North one and "S 202" in the South one.
// Only a plan that has both kinds of names is read this way.
const BUILDINGS = { N: { en: 'North', bn: 'উত্তর' }, S: { en: 'South', bn: 'দক্ষিণ' } };
const sideOf = (room) => /^([NS])[\s-]*\d/i.exec(room?.name || '')?.[1].toUpperCase() || null;
const twoBuildings = (plan) => ['N', 'S'].every((k) => plan.rooms.some((r) => sideOf(r) === k));
// "South Building, 2nd Floor"
export function placeText(plan, room, lang) {
  const bn = lang === 'bn', where = bn ? room.whereBn || room.where : room.where || room.whereBn, side = twoBuildings(plan) && BUILDINGS[sideOf(room)];
  // The spaces inside each part do not break, so a floor never splits over two lines.
  return side ? [bn ? `${side.bn} ভবন` : `${side.en} Building`, where].filter(Boolean).map((x) => x.replaceAll(' ', '\u00a0')).join(', ') : where;
}
// A small picture of the building with the right floor lit, when the plan names floors by number.
// With two buildings, North stands on the left and South on the right.
export function floorPicture(plan, room, lang) {
  const floor = floorOf(room), two = twoBuildings(plan) && sideOf(room), num = (n) => (lang === 'bn' ? toBanglaDigits(n) : n);
  const block = (rooms, here) => { const top = Math.max(0, ...rooms.map((x) => floorOf(x) || 0)); return top > 12 ? '' : `<ol class="floors">${Array.from({ length: top }, (_, i) => top - i).map((n) => `<li${here && n === floor ? ' class="here"' : ''}>${num(n)}</li>`).join('')}</ol>`; };
  if (!floor) return '';
  if (!two) return `<div class="blocks" aria-hidden="true">${block(plan.rooms, true)}</div>`;
  return `<div class="blocks two" aria-hidden="true">${['N', 'S'].map((k) => `<div class="${k === two ? 'mine' : ''}">${block(plan.rooms.filter((r) => sideOf(r) === k), k === two)}<b>${BUILDINGS[k][lang === 'bn' ? 'bn' : 'en']}</b></div>`).join('')}</div>`;
}
export const FIELDS = ['seats', 'sent', 'returned', 'present'];
export const FIELD_NAME = { seats: 'Seats', sent: 'Sent', returned: 'Returned', present: 'Present' };
export const MAX_COUNT = 9999;

export const uid = () => {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(b, (x) => (x % 36).toString(36)).join('') + (Date.now() % 1679616).toString(36);
};
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const toLatinDigits = (s) => String(s ?? '').replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
export const toBanglaDigits = (s) => String(s ?? '').replace(/[0-9]/g, (d) => String.fromCharCode(0x09e6 + +d));

// Finds "S 401" also when somebody types s401, S-401 or ৪০১.
const plain = (s) => toLatinDigits(s).toLowerCase().trim();
const tight = (s) => plain(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
export const finds = (texts, query) => plain(texts.join(' ')).includes(plain(query)) || (!!tight(query) && texts.some((t) => tight(t).includes(tight(query))));

// ---------------------------------------------------------------------------
// Counts. Each number is a small register: h = current value(s), s = ids of the
// edits those values replaced. Merging two copies keeps every value that the
// other copy had not seen. More than one different value left is a conflict.
// The same merge is used for live sync, two tabs and imported files, and gives
// the same answer in any order.

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cleanInt = (v) => (Number.isInteger(v) && v >= 0 && v <= MAX_COUNT ? v : null);
const cleanStr = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const ID = /^[a-z0-9]{1,24}$/;

function cleanReg(r, text) {
  const h = (Array.isArray(r?.h) ? r.h : [])
    .filter((x) => x && ID.test(x.id))
    .map((x) => ({ id: x.id, v: text ? cleanStr(x.v, 60) || null : cleanInt(x.v), by: cleanStr(x.by, 60), at: Number.isFinite(x.at) ? x.at : 0 }));
  const s = (Array.isArray(r?.s) ? r.s : []).filter((x) => typeof x === 'string' && ID.test(x));
  return { h, s };
}

export function mergeReg(a, b) {
  const seen = new Set([...(a?.s || []), ...(b?.s || [])]);
  const heads = new Map();
  for (const x of [...(a?.h || []), ...(b?.h || [])]) if (!seen.has(x.id)) heads.set(x.id, x);
  return { h: [...heads.values()].sort((x, y) => cmp(x.id, y.id)), s: [...seen].sort() };
}

// seenIds: the edits the person could see when they typed. Values that arrived
// meanwhile are kept, so they surface as a conflict instead of vanishing.
export function setReg(reg, v, by, at = Date.now(), seenIds = null) {
  const r = reg || { h: [], s: [] };
  const replaced = r.h.map((x) => x.id).filter((id) => !seenIds || seenIds.includes(id));
  return mergeReg(r, { h: [{ id: uid(), v: typeof v === 'string' ? cleanStr(v, 60) || null : cleanInt(v), by: cleanStr(by, 60), at }], s: replaced });
}

const latest = (reg) => (reg?.h || []).reduce((m, x) => (!m || x.at > m.at || (x.at === m.at && x.id > m.id) ? x : m), null);
export const regValue = (reg) => latest(reg)?.v ?? null;
export const isConflict = (reg) => new Set((reg?.h || []).map((x) => x.v)).size > 1;

export const emptyRoom = () => ({ f: {}, n: {} });
// scripts and who brought them belong to the control room's own count, see checkId below.
// The last line is for script checking, see marksId below.
const FIELD_KEY = /^(P|J|S|HS)\.(seats|sent|returned|present|scripts|scriptsBy|cut|[ab][0-8]|c[0-8]([ud][1-9]\d?)?|w[a-z0-9]{1,24})$/;
const TEXT_KEY = /\.(scriptsBy|w[a-z0-9]+)$/;

export function cleanRoom(r) {
  const out = emptyRoom();
  for (const k of Object.keys(r?.f || {}).sort()) if (FIELD_KEY.test(k)) out.f[k] = mergeReg(cleanReg(r.f[k], TEXT_KEY.test(k)), null);
  for (const id of Object.keys(r?.n || {}).sort()) {
    const x = r.n[id];
    if (ID.test(id) && x) out.n[id] = { by: cleanStr(x.by, 60), at: Number.isFinite(x.at) ? x.at : 0, t: cleanStr(x.t, 500) };
  }
  return out;
}

export function mergeRoom(a, b) {
  const x = cleanRoom(a), y = cleanRoom(b), out = emptyRoom();
  for (const k of [...new Set([...Object.keys(x.f), ...Object.keys(y.f)])].sort()) out.f[k] = mergeReg(x.f[k], y.f[k]);
  // A note never changes after it is written, so joining is a plain union.
  for (const id of [...new Set([...Object.keys(x.n), ...Object.keys(y.n)])].sort()) out.n[id] = x.n[id] || y.n[id];
  return out;
}

export function mergeCounts(a, b) {
  const out = {};
  for (const id of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) out[id] = mergeRoom(a?.[id], b?.[id]);
  return out;
}

export const packRoom = (r) => JSON.stringify(cleanRoom(r));
export const notesOf = (room) => Object.entries(room?.n || {}).map(([id, x]) => ({ id, ...x })).sort((a, b) => a.at - b.at || cmp(a.id, b.id));

export function conflictsIn(room) {
  return Object.keys(room?.f || {}).filter((k) => isConflict(room.f[k])).map((key) => {
    const [cat, field] = key.split('.');
    return { key, cat, field, heads: [...room.f[key].h].sort((a, b) => a.at - b.at) };
  });
}

// ---------------------------------------------------------------------------
// Totals

// Real rolls are sparse six-digit numbers, so the width of a range says nothing about
// how many students sit there. Seats are known only if someone gave the number, or if
// the plan lists every roll one by one.
export const isExact = (setupCat) => !!setupCat?.rolls?.length && setupCat.rolls.every(([a, b]) => a === b);
export const plannedSeats = (setupCat) => setupCat?.seats ?? (isExact(setupCat) ? setupCat.rolls.length : null);
export const catHasNumbers = (room, cat) => FIELDS.some((f) => regValue(room?.f?.[`${cat}.${f}`]) !== null || isConflict(room?.f?.[`${cat}.${f}`]));
export const roomHasData = (room) => CATS.some((c) => catHasNumbers(room, c)) || Object.keys(room?.n || {}).length > 0;

// Categories in the plan, plus any that already hold numbers, so nothing entered is ever hidden.
export const roomCats = (setupRoom, room, check) => CATS.filter((c) => setupRoom?.cats?.[c] || catHasNumbers(room, c) || catChecked(check, c));

export function calcRow(setupCat, room, cat) {
  const get = (f) => regValue(room?.f?.[`${cat}.${f}`]);
  const seats = get('seats') ?? plannedSeats(setupCat);
  const sent = get('sent'), returned = get('returned'), present = get('present');
  const used = sent !== null && returned !== null ? sent - returned : null;
  const unaccounted = used !== null && present !== null ? used - present : null;
  return {
    cat, seats, sent, returned, present, used, unaccounted,
    extra: sent !== null && seats !== null ? sent - seats : null,
    conflict: FIELDS.some((f) => isConflict(room?.f?.[`${cat}.${f}`])),
  };
}

// Rooms in the plan first, then rooms that only exist in the counts.
export function allRooms(setup, counts) {
  const planned = setup?.rooms || [];
  const known = new Set(planned.map((r) => r.id));
  const used = Object.keys(counts || {}).filter((id) => !isMarking(id) && (isCheckId(id) ? CATS.some((c) => catChecked(counts[id], c)) : roomHasData(counts[id])));
  // An earlier version could save a number to a room called "null" when a room was closed. It never was a room.
  const extra = [...new Set(used.map(baseId))].filter((id) => !known.has(id) && id !== 'null').sort()
    .map((id) => ({ id, name: id, where: 'Not in the seat plan', cats: {}, unplanned: true }));
  return [...planned, ...extra];
}

// The control room's own count of the papers it receives. It is kept apart from the volunteer's
// room, so neither count can overwrite the other, and a phone with an older page cannot drop it.
const CHECK_END = '~in';
export const checkId = (roomId) => `${roomId}${CHECK_END}`;
const isCheckId = (id) => id.endsWith(CHECK_END);
const baseId = (id) => (isCheckId(id) ? id.slice(0, -CHECK_END.length) : id);
export const catChecked = (check, cat) => ['scripts', 'scriptsBy'].some((f) => { const r = check?.f?.[`${cat}.${f}`]; return regValue(r) !== null || isConflict(r); });

export const CHECK_STATE = { waiting: 'Not received', part: 'Not finished', bad: 'DOES NOT MATCH', novol: 'No volunteer count', ok: 'Match' };

// One entry for each room and session. The scripts received should equal Present.
export function checkIns(setup, counts) {
  const out = [];
  for (const r of allRooms(setup, counts)) {
    const room = counts?.[r.id], check = counts?.[checkId(r.id)], sessions = new Map();
    for (const cat of roomCats(r, room, check)) {
      const start = setup.times?.[cat]?.start || '';
      sessions.set(start, [...(sessions.get(start) || []), cat]);
    }
    for (const [start, cats] of sessions) {
      const reg = (cat, f) => check?.f?.[`${cat}.${f}`];
      const rows = cats.map((cat) => {
        const got = regValue(reg(cat, 'scripts')), present = room?.f?.[`${cat}.present`], said = regValue(present);
        return { cat, got, said, diff: got === null || said === null ? null : got - said, broughtBy: regValue(reg(cat, 'scriptsBy')) || '', clash: isConflict(reg(cat, 'scripts')), unsettled: isConflict(present) };
      });
      const heads = cats.flatMap((cat) => reg(cat, 'scripts')?.h || []).filter((h) => h.v !== null), some = (f) => rows.some(f);
      out.push({
        room: r, start, rows,
        state: rows.every((x) => x.got === null && !x.broughtBy && !x.clash) ? 'waiting' : some((x) => x.clash || x.diff) ? 'bad'
          : some((x) => x.got === null) ? 'part' : some((x) => x.said === null || x.unsettled) ? 'novol' : 'ok',
        receivers: [...new Set(heads.map((h) => h.by))].filter(Boolean), at: Math.max(0, ...heads.map((h) => h.at)),
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Script checking. Each category has two entries among the counts: one for the numbers of scripts with each
// mark, and one for the winners, which volunteers may not read. Fields: a0 to a8 after the first check, b0 to
// b8 after the second (only what changed), cut the cutmark, and w... one winner each. After the rough check,
// c3 is the scripts with mark 3 and no arrow left over, c3u2 those with two up arrows and c3d1 with one down.
// An up and a down arrow on one script cancel out. Arrows only order scripts inside a mark: 2 with any number
// of up arrows still comes after 3 with any number of down arrows.
export const MARKS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const PLACES = { 1: 'Champion', 2: '1st Runner-up', 3: '2nd Runner-up', H: 'Honorable Mention' };
// Net arrows are one number: 2 for two up, -1 for one down, 0 for none.
export const roughKey = (mark, net) => `c${mark}${net ? `${net > 0 ? 'u' : 'd'}${Math.abs(net)}` : ''}`;
export function readRough(key) {
  const m = /^c([0-8])(?:([ud])([1-9]\d?))?$/.exec(key || '');
  return m && { key, mark: +m[1], net: m[2] ? (m[2] === 'u' ? 1 : -1) * m[3] : 0 };
}
export const arrowsText = (net) => { const n = Math.abs(net), a = net > 0 ? '↑' : '↓'; return n > 3 ? `${a}×${n}` : a.repeat(n); };
const byMark = (x, y) => (y.mark ?? -1) - (x.mark ?? -1) || y.net - x.net;
export const marksId = (cat) => `${cat}~marks`;
export const prizesId = (cat) => `${cat}~prizes`;
export const isMarking = (id) => /~(marks|prizes)$/.test(id);
// A winner is one short text, such as "14u2:12345": place, mark and arrows, then the username.
export const winnerText = ({ place, mark, net, name }) => `${place}${mark === null ? '-' : roughKey(mark, net).slice(1)}:${name}`;
export function readWinner(text) {
  const m = /^([123H])(-|[0-8](?:[ud][1-9]\d?)?):(.+)$/.exec(text || '');
  const { mark, net } = (m && readRough(`c${m[2]}`)) || { mark: null, net: 0 };
  return m && { place: m[1], mark, net, name: m[3] };
}
// Somebody presses Finish when every winner is in. It remembers which winners there were, so a later change opens
// the list again. The key starts with w, like a winner, so pages that are still on an older version keep it.
export const DONE = 'wdone';
export function doneText(winners) {
  let h = 7;
  for (const ch of winners.map(winnerText).sort().join('|')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `done:${h.toString(36)}`;
}
const addUp = (list) => (list.some((v) => v === null) ? null : list.reduce((a, b) => a + b, 0));
export function marking(setup, counts, cat) {
  const f = counts?.[marksId(cat)]?.f || {}, all = (k) => MARKS.map((i) => regValue(f[`${cat}.${k}${i}`]));
  const units = checkIns(setup, counts).flatMap((u) => u.rows.filter((r) => r.cat === cat)), got = units.filter((r) => r.got !== null);
  const first = all('a'), second = all('b').map((v, i) => v ?? first[i]), cut = regValue(f[`${cat}.cut`]);
  const firstTotal = addUp(first), from = MARKS.filter((i) => cut !== null && i >= cut), sent = cut === null || firstTotal === null ? null : addUp(from.map((i) => second[i]));
  // Every mark has a row without arrows. Rows with arrows exist only when somebody added them.
  const rough = [...new Set([...MARKS.map((i) => `c${i}`), ...Object.keys(f).map((k) => k.split('.')[1]).filter((k) => readRough(k) && (regValue(f[`${cat}.${k}`]) !== null || isConflict(f[`${cat}.${k}`])))])]
    .map((k) => ({ ...readRough(k), n: regValue(f[`${cat}.${k}`]) })).sort(byMark);
  const final = MARKS.map((i) => { const got = rough.filter((r) => r.mark === i && r.n !== null); return got.length ? got.reduce((a, r) => a + r.n, 0) : null; });
  // Marks under the cutmark are counted only if somebody sorted them too.
  const expected = sent === null ? null : MARKS.reduce((a, i) => a + (i >= cut || final[i] !== null ? second[i] : 0), 0);
  const finalTotal = sent === null || rough.some((r) => r.n === null && (r.mark >= cut || final[r.mark] !== null)) ? null : final.reduce((a, v) => a + (v || 0), 0);
  let sum = 0;
  const ranks = finalTotal === null ? [] : rough.filter((r) => r.n).map((r) => ({ ...r, sum: sum += r.n }));
  const w = counts?.[prizesId(cat)]?.f || {}, at = (x) => ({ 1: 0, 2: 1, 3: 2, H: 3 })[x.place];
  const winners = Object.keys(w).map((k) => ({ key: k.split('.')[1], ...readWinner(regValue(w[k])) })).filter((x) => x.place)
    .sort((x, y) => at(x) - at(y) || byMark(x, y) || cmp(x.name, y.name));
  const clashes = [f, w].reduce((n, x) => n + Object.entries(x).filter(([k, v]) => isConflict(v) && !k.endsWith(`.${DONE}`)).length, 0);
  const done = regValue(w[`${cat}.${DONE}`]), closed = winners.length > 0 && done === doneText(winners) && !isConflict(w[`${cat}.${DONE}`]);
  return {
    cat, clashes, used: units.length > 0 || firstTotal !== null, received: got.length ? got.reduce((a, r) => a + r.got, 0) : null, waiting: units.length - got.length,
    twoCounts: units.filter((r) => r.clash).length, uncounted: units.filter((r) => r.said === null || r.unsettled).length, unequal: units.filter((r) => r.diff && !r.clash && !r.unsettled).length,
    first, firstTotal, second, secondTotal: addUp(second), cut, sent, rough, final, expected, finalTotal, ranks, winners, closed, reopened: !!done && !closed,
    state: winners.length ? 'done' : finalTotal !== null ? 'winners' : final.some((v) => v !== null) ? 'rough' : sent !== null ? 'second' : first.some((v) => v !== null) ? 'first' : 'none',
  };
}

// With "cats", only the rooms and categories of one exam.
export function summarize(setup, counts, cats = CATS) {
  const blank = () => ({ seats: 0, sent: 0, returned: 0, present: 0, used: 0, unaccounted: 0, incomplete: 0 });
  const byCat = Object.fromEntries(CATS.map((c) => [c, blank()]));
  const total = blank();
  const rooms = allRooms(setup, counts).map((r) => {
    const room = counts?.[r.id];
    const rows = roomCats(r, room, counts?.[checkId(r.id)]).filter((c) => cats.includes(c)).map((c) => calcRow(r.cats[c], room, c));
    for (const row of rows) {
      for (const t of [byCat[row.cat], total]) {
        for (const f of ['seats', 'sent', 'returned', 'present', 'used']) t[f] += row[f] ?? 0;
        t.unaccounted += Math.abs(row.unaccounted ?? 0); // +2 and -2 must not cancel out
        if (row.unaccounted === null) t.incomplete++;
      }
    }
    const heads = Object.values(room?.f || {}).flatMap((x) => x.h);
    const last = [...heads, ...notesOf(room)].reduce((m, x) => (!m || x.at > m.at ? x : m), null);
    return {
      ...r, rows, conflicts: conflictsIn(room).filter((c) => cats.includes(c.cat)), notes: notesOf(room), last,
      started: cats === CATS ? roomHasData(room) : rows.some((x) => catHasNumbers(room, x.cat)),
      complete: rows.length > 0 && rows.every((x) => x.unaccounted !== null),
      mismatch: rows.reduce((t, x) => t + Math.abs(x.unaccounted ?? 0), 0),
    };
  }).filter((r) => cats === CATS || r.rows.length);
  return { rooms, byCat, total, conflicts: rooms.reduce((t, r) => t + r.conflicts.length, 0) };
}

// ---------------------------------------------------------------------------
// Seat plan

export function parseRanges(text) {
  const out = [];
  for (const part of toLatinDigits(text).split(/[,;،\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = part.match(/^(\d{1,9})(?:\s*(?:-|–|—|to)\s*(\d{1,9}))?$/i);
    if (!m) throw new Error(`"${part}" is not a roll range. Write it like 1-40.`);
    const a = +m[1], b = m[2] === undefined ? a : +m[2];
    if (b < a) throw new Error(`"${part}" runs backwards.`);
    out.push([a, b]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}
export const formatRanges = (rolls) => (rolls || []).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');

export const rollsLabel = (rolls) => (rolls?.length > 4 ? `${rolls[0][0]} to ${rolls.at(-1)[1]} (${isExact({ rolls }) ? `${rolls.length} rolls` : `${rolls.length} ranges`})` : formatRanges(rolls));

export const roomIdFor = (name) =>
  toLatinDigits(name).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export function checkPlan(rooms) {
  const problems = [], ids = new Set(), names = new Set();
  for (const r of rooms) {
    if (!r.id || !r.name?.trim()) problems.push('A room has no name.');
    if (ids.has(r.id) || names.has(r.name)) problems.push(`Room ${r.name} is listed twice.`);
    ids.add(r.id); names.add(r.name);
    if (!Object.keys(r.cats || {}).length) problems.push(`Room ${r.name} has no category.`);
  }
  for (const c of CATS) {
    const all = rooms.flatMap((r) => (r.cats?.[c]?.rolls || []).map(([a, b]) => ({ a, b, room: r.name }))).sort((x, y) => x.a - y.a);
    let widest = null;
    for (const x of all) {
      if (widest && x.a <= widest.b) problems.push(`${CAT_NAME[c]} roll ${x.a} is in both room ${widest.room} and room ${x.room}.`);
      if (!widest || x.b > widest.b) widest = x;
    }
  }
  return problems;
}

export function cleanSetup(s) {
  const e = s?.event;
  if (!e || typeof e.id !== 'string' || !/^[a-z0-9-]{1,60}$/.test(e.id) || !Array.isArray(s.rooms)) throw new Error('The seat plan is not valid.');
  const times = {};
  for (const c of CATS) {
    const t = s.times?.[c];
    if (t && /^\d\d:\d\d$/.test(t.start)) times[c] = { start: t.start, ...(/^\d\d:\d\d$/.test(t.end) ? { end: t.end } : {}) };
  }
  return {
    rev: Number.isInteger(s.rev) ? s.rev : 0,
    by: cleanStr(s.by, 60),
    at: Number.isFinite(s.at) ? s.at : 0,
    event: {
      id: e.id, name: cleanStr(e.name, 120), nameBn: cleanStr(e.nameBn, 120), venue: cleanStr(e.venue, 160),
      venueBn: cleanStr(e.venueBn, 160), date: /^\d{4}-\d\d-\d\d$/.test(e.date) ? e.date : '',
    },
    times,
    rooms: s.rooms.slice(0, 500).map((r) => {
      const cats = {};
      for (const c of CATS) {
        const x = r?.cats?.[c];
        if (!x) continue;
        const rolls = (Array.isArray(x.rolls) ? x.rolls : [])
          .filter((p) => Array.isArray(p) && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0] >= 0 && p[1] >= p[0]).map((p) => [p[0], p[1]]);
        cats[c] = { rolls, ...(cleanInt(x.seats) !== null ? { seats: x.seats } : {}) };
      }
      return { id: String(r?.id ?? '').replaceAll('/', '-').slice(0, 60), name: cleanStr(String(r?.name ?? ''), 60), where: cleanStr(r?.where, 120), whereBn: cleanStr(r?.whereBn, 120), cats };
    }).filter((r) => r.id && r.id !== '.' && r.id !== '..' && !/^__.*__$/.test(r.id)),
  };
}

// What students see: everything except who edited the plan and when.
export function publicPlan(setup) {
  const { event, times, rooms } = cleanSetup(setup);
  return { event, times, rooms };
}

export function planFromCsv(text) {
  const rows = parseCsv(text).filter((r) => r.some((x) => x.trim()));
  const head = (rows.shift() || []).map((x) => x.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iRoom = col('room', 'room no', 'room number'), iCat = col('category', 'cat'), iFrom = col('from', 'roll from', 'start', 'roll', 'roll no', 'roll number'),
    iSeats = col('seats', 'students'), iTo = col('to', 'roll to', 'end'), iWhere = col('location', 'where', 'floor', 'building'), iWhereBn = col('location bangla');
  if (iRoom < 0 || iCat < 0 || iFrom < 0) throw new Error('The first line needs Room, Category, From and To, or Room, Category and Roll with one student on each line. Location and Seats are optional.');
  const rooms = new Map();
  rows.forEach((r, n) => {
    const name = (r[iRoom] || '').trim(), cat = findCat(r[iCat]);
    if (!name) throw new Error(`Line ${n + 2} has no room.`);
    if (!cat) throw new Error(`Line ${n + 2}: category "${r[iCat] || ''}" should be P, J, S or HS.`);
    const id = roomIdFor(name);
    if (!rooms.has(id)) rooms.set(id, { id, name, where: '', whereBn: '', cats: {} });
    const room = rooms.get(id);
    if (iWhere >= 0 && r[iWhere]?.trim()) room.where = r[iWhere].trim();
    if (iWhereBn >= 0 && r[iWhereBn]?.trim()) room.whereBn = r[iWhereBn].trim();
    const c = (room.cats[cat] ||= { rolls: [] });
    c.rolls.push(...parseRanges(`${r[iFrom]}-${r[iTo]?.trim() || r[iFrom]}`));
    const seats = iSeats >= 0 ? toLatinDigits(r[iSeats]).trim() : '';
    if (seats && !/^\d{1,4}$/.test(seats)) throw new Error(`Line ${n + 2}: seats "${r[iSeats]}" is not a number.`);
    if (seats) c.seats = (c.seats || 0) + +seats;
    c.rolls.sort((x, y) => x[0] - y[0]);
  });
  return [...rooms.values()];
}

// Reads the seat plan file used in 2026: categories, each with a time and room ranges.
export function planFromJson(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('This file is not complete JSON.'); }
  if (Array.isArray(j?.rooms)) { const s = cleanSetup({ ...j, event: j.event || { id: 'x' } }); return { rooms: s.rooms, times: s.times }; }
  if (!j?.categories) throw new Error('This file has no categories.');
  const rooms = new Map(), times = {};
  for (const [key, x] of Object.entries(j.categories)) {
    const cat = findCat(key) || findCat(x.label);
    if (!cat) throw new Error(`Category "${key}" should be Primary, Junior, Secondary or Higher Secondary.`);
    const t = String(x.time || '').match(/(\d{1,2}):(\d\d)\s*(AM|PM)/i);
    if (t) times[cat] = { start: `${String((+t[1] % 12) + (/pm/i.test(t[3]) ? 12 : 0)).padStart(2, '0')}:${t[2]}` };
    for (const r of x.ranges || []) {
      const m = String(r.room || '').match(/^(.*?)\s*(?:\((.*)\))?\s*$/), name = m[1], id = roomIdFor(name);
      if (!id) throw new Error(`${x.label || key} has a range with no room.`);
      if (!rooms.has(id)) rooms.set(id, { id, name, where: m[2] || '', whereBn: '', cats: {} });
      const c = (rooms.get(id).cats[cat] ||= { rolls: [] });
      c.rolls.push(...parseRanges(`${r.start}-${r.end}`));
      c.rolls.sort((a, b) => a[0] - b[0]);
      if (cleanInt(r.seats) !== null) c.seats = (c.seats || 0) + r.seats;
    }
  }
  return { rooms: [...rooms.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), times };
}
export const planFromFile = (text) => (/^\s*\{/.test(String(text).replace(/^\uFEFF/, '')) ? planFromJson(text) : { rooms: planFromCsv(text), times: {} });

export function findCat(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');
  const map = { p: 'P', primary: 'P', j: 'J', junior: 'J', s: 'S', secondary: 'S', h: 'HS', hs: 'HS', highersecondary: 'HS' };
  for (const c of CATS) map[CAT_NAME_BN[c].replace(/[^\p{L}\p{M}]/gu, '')] = c;
  return map[t] || null;
}

// Reads "12", "১২", "0012", "P-12", "HS 12" and "114 462".
export function parseRoll(text) {
  const t = toLatinDigits(text).trim().replace(/(\d)[\s,]+(?=\d)/g, '$1');
  const m = t.match(/^([\p{L}\p{M}]*)[\s\-_/.]*(\d{1,9})$/u);
  if (!m) return null;
  const cat = m[1] ? findCat(m[1]) : null;
  if (m[1] && !cat) return null;
  return { cat, roll: +m[2] };
}

export function lookup(plan, cat, roll) {
  const inCat = (c) => plan.rooms.find((r) => r.cats[c]?.rolls.some(([a, b]) => roll >= a && roll <= b));
  return { room: inCat(cat) || null, exact: plan.rooms.every((r) => !r.cats[cat]?.rolls.length || isExact(r.cats[cat])), others: CATS.filter((c) => c !== cat && inCat(c)) };
}

// ---------------------------------------------------------------------------
// The exam clock: which categories sit together, and what is due now

const minutes = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3);

// Categories that start together form one session, earliest first.
export function sessionsOf(plan) {
  const used = CATS.filter((c) => plan.times[c] && plan.rooms.some((r) => r.cats[c]));
  const by = new Map();
  for (const c of used) {
    const { start, end } = plan.times[c];
    if (!by.has(start)) by.set(start, { start, end: end || '', at: minutes(start), cats: [] });
    const s = by.get(start);
    s.cats.push(c);
    if (end && end > s.end) s.end = end;
  }
  return [...by.values()].sort((a, b) => a.at - b.at);
}

// Bangladesh is always UTC+6, so a phone set to another time zone still gets it right.
export function dhakaNow(ms = Date.now()) {
  const d = new Date(ms + 6 * 3600000).toISOString();
  return { date: d.slice(0, 10), at: minutes(d.slice(11, 16)) };
}

// The last exam that has started, for people who count. On another day, the first one.
export const startedLast = (starts, date, now = dhakaNow()) =>
  (now.date === date && starts.filter((x) => x && minutes(x) <= now.at).sort().at(-1)) || [...starts].sort()[0];

// What a volunteer should do now: count 20 minutes after the start, bring the scripts after the end.
// A room leaves the first list by itself when Returned and Present are filled in.
export function reminders(setup, counts, roomIds, now = dhakaNow(), after = 20) {
  if (now.date !== setup.event.date) return [];
  const out = [];
  for (const s of sessionsOf(setup)) {
    const rooms = setup.rooms.filter((r) => roomIds.includes(r.id) && s.cats.some((c) => r.cats[c])), end = s.end ? minutes(s.end) : null;
    if (!rooms.length || now.at < s.at + after || now.at > (end ?? s.at + 60) + 120) continue;
    const left = rooms.filter((r) => s.cats.some((c) => { if (!r.cats[c]) return false; const x = calcRow(r.cats[c], counts?.[r.id], c); return x.returned === null || x.present === null; }));
    if (left.length) out.push({ kind: 'count', start: s.start, rooms: left });
    if (end !== null && now.at >= end) out.push({ kind: 'end', start: s.start, rooms });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dates and times for students, lang is 'bn' or 'en'

export function clock(hm, lang) {
  const [h, m] = hm.split(':').map(Number), h12 = h % 12 || 12, mm = String(m).padStart(2, '0');
  if (lang === 'en') return `${h12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
  const part = h < 4 ? 'রাত' : h < 6 ? 'ভোর' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
  return `${part} ${toBanglaDigits(`${h12}:${mm}`)}`;
}
export function day(iso, lang) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number), w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const en = [['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']];
  const bn = [['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'], ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর']];
  const digits = lang === 'bn' ? toBanglaDigits : String;
  const [days, months] = lang === 'bn' ? bn : en;
  return `${days[w]}, ${digits(d)} ${months[m - 1]} ${digits(y)}`;
}

// ---------------------------------------------------------------------------
// CSV

export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const sep = src.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}

const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running notes as formulas
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const stamp = (ms) => {
  if (!ms) return '';
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// Everything the final report says, for the printed page and for the text to send.
export function finalReport(setup, counts, help = []) {
  const sum = summarize(setup, counts), units = checkIns(setup, counts);
  const line = (name, rows, checks) => {
    const known = rows.filter((x) => x.seats !== null && x.present !== null), add = (list, f) => list.reduce((t, x) => t + (x[f] ?? 0), 0);
    const seats = add(known, 'seats'), here = add(known, 'present');
    return { name, seats: add(rows, 'seats'), present: add(rows, 'present'), absent: known.length ? Math.max(0, seats - here) : null, rate: seats ? Math.round((here / seats) * 100) : null, partial: known.length < rows.length,
      used: add(rows, 'used'), unaccounted: rows.reduce((t, x) => t + Math.abs(x.unaccounted ?? 0), 0), scripts: add(checks, 'got') };
  };
  const all = sum.rooms.flatMap((r) => r.rows), got = units.flatMap((u) => u.rows);
  const cats = CATS.filter((c) => all.some((x) => x.cat === c)).map((c) => line(CAT_NAME[c], all.filter((x) => x.cat === c), got.filter((x) => x.cat === c)));
  const left = [
    [sum.conflicts, 'count in conflict', 'counts in conflict'], [sum.total.incomplete, 'category not counted', 'categories not counted'],
    [got.filter((x) => x.clash).length, 'script count in conflict', 'script counts in conflict'], [got.filter((x) => x.got === null && !x.clash).length, 'script count missing', 'script counts missing'],
    [help.filter((x) => ['open', 'seen', 'coming'].includes(x.state)).length, 'help request open', 'help requests open'],
  ].filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  const papers = sum.rooms.flatMap((r) => r.rows.filter((x) => x.unaccounted).map((x) => ({ room: r.name, cat: CAT_NAME[x.cat], diff: x.unaccounted })));
  const scripts = units.flatMap((u) => u.rows.filter((x) => x.diff).map((x) => ({ room: u.room.name, cat: CAT_NAME[x.cat], diff: x.diff, present: x.said, got: x.got })));
  const asked = help.filter((x) => !['cancelled', 'unsent'].includes(x.state));
  return {
    rooms: sum.rooms.length, cats, total: line('All', all, got), left, papers, scripts,
    help: Object.keys(HELP_KINDS).map((k) => ({ kind: k, name: HELP_KINDS[k], n: asked.filter((x) => x.kind === k).length, rooms: [...new Set(asked.filter((x) => x.kind === k).map((x) => x.roomName).filter(Boolean))] })).filter((x) => x.n),
    notes: sum.rooms.flatMap((r) => r.notes.map((n) => ({ room: r.name, t: n.t, by: n.by }))),
  };
}
const paperText = (x) => `${Math.abs(x.diff)} ${Math.abs(x.diff) === 1 ? 'paper' : 'papers'} ${x.diff > 0 ? 'missing' : 'too many'}`;
const scriptText = (x) => `${Math.abs(x.diff)} ${Math.abs(x.diff) === 1 ? 'script' : 'scripts'} ${x.diff < 0 ? 'missing' : 'too many'} (${x.present} present, ${x.got} received)`;
export const reportLines = (f) => ({ papers: f.papers.map((x) => `Room ${x.room}, ${x.cat}: ${paperText(x)}`), scripts: f.scripts.map((x) => `Room ${x.room}, ${x.cat}: ${scriptText(x)}`), help: f.help.map((x) => `${x.name}: ${x.n}${x.rooms.length ? ` (${x.rooms.join(', ')})` : ''}`) });
// A share of the seats is only true when every room has both numbers.
const share = (x) => (x.partial || x.rate === null ? '' : ` of ${x.seats} (${x.rate}%)`);
// Short enough for a chat. Notes stay on the printed page, because people may write anything there.
export function reportText(setup, counts, help) {
  const f = finalReport(setup, counts, help), l = reportLines(f), t = f.total, part = (title, list) => (list.length ? ['', title, ...list.map((x) => `- ${x}`)] : []);
  return [setup.event.name, [day(setup.event.date, 'en'), setup.event.venue].filter(Boolean).join(', '), f.left.length ? `NOT FINAL: ${f.left.join(', ')}` : 'FINAL REPORT', '',
    `Present: ${t.present}${share(t)}`, ...f.cats.map((c) => `- ${c.name}: ${c.present}${share(c)}`), `Rooms: ${f.rooms}`, `Answer scripts received: ${t.scripts}`,
    ...(f.papers.length ? part('Question papers', l.papers) : ['Question papers: no difference found']), ...part('Answer scripts', l.scripts), ...part('Help requests', l.help)].join('\n');
}

// Script checking for the results report. Every category is final on its own, and "left" is what stops it.
const TODO = { none: 'not started', first: 'first check not finished', second: 'rough check not finished', rough: 'rough check not finished' };
export const markText = (x) => (x.mark === null ? '' : `${x.mark}${arrowsText(x.net)}`);
export function markProblems(m) {
  const order = Object.keys(PLACES), known = m.winners.filter((w) => w.mark !== null), out = [];
  if (m.clashes) out.push(`${m.clashes} ${m.clashes === 1 ? 'number is' : 'numbers are'} in conflict`);
  if (m.firstTotal !== null && m.received !== null && m.firstTotal !== m.received) out.push(`the first check has ${m.firstTotal} scripts and Handover has ${m.received}`);
  if (m.secondTotal !== m.firstTotal) out.push(`the total changed from ${m.firstTotal} to ${m.secondTotal} in the second check`);
  if (m.finalTotal !== null && m.finalTotal !== m.expected) out.push(`the rough check has ${m.finalTotal} scripts, not ${m.expected}`);
  if (m.finalTotal !== null) for (const r of m.rough) {
    const n = known.filter((w) => w.mark === r.mark && w.net === r.net).length;
    if (n > (r.n || 0)) out.push(`${n} ${n === 1 ? 'winner has' : 'winners have'} the mark ${markText(r)}, but the rough check has ${r.n || 0}`);
  }
  // Two people can add the same winner at the same time.
  for (const name of new Set(m.winners.map((w) => w.name))) { const n = m.winners.filter((w) => w.name === name).length; if (n > 1) out.push(`${name} is in the list ${n === 2 ? 'twice' : `${n} times`}`); }
  for (let i = 1; i < order.length; i++) {
    const better = known.filter((w) => order.indexOf(w.place) < i), here = known.filter((w) => w.place === order[i]), high = here.find((w) => better.some((b) => byMark(w, b) < 0));
    if (high) out.push(`${PLACES[order[i]]} ${high.name} has a higher mark than somebody with a better prize`);
  }
  return out;
}
export function results(setup, counts) {
  const attendance = finalReport(setup, counts).cats, cats = CATS.map((c) => marking(setup, counts, c)).filter((m) => m.used).map((m) => {
    const left = [...(m.waiting ? [`${m.waiting} ${m.waiting === 1 ? 'room has' : 'rooms have'} not handed in scripts`] : []), ...(m.twoCounts ? [`${m.twoCounts} ${m.twoCounts === 1 ? 'room has' : 'rooms have'} two different script counts in Handover`] : []),
      ...(m.finalTotal === null ? [m.state === 'first' && m.firstTotal !== null ? 'cutmark not set' : TODO[m.state] || TODO.rough] : []), ...markProblems(m)];
    const ready = !left.length && m.winners.length > 0; // only Finish is left
    if (!m.winners.length) { if (m.finalTotal !== null) left.push('no winners entered'); } else if (!m.closed) left.push(m.reopened ? 'the winners changed after Finish was pressed' : 'the list of winners is not finished');
    // Worth knowing, but no reason to hold up the results.
    const plain = m.winners.filter((w) => w.mark === null).length, rooms = (n) => `${n} ${n === 1 ? 'room' : 'rooms'}`;
    const notes = [...(m.unequal ? [`scripts and students present are different in ${rooms(m.unequal)}, see Handover`] : []), ...(m.uncounted ? [`Present is not settled in ${rooms(m.uncounted)}, so that number is not complete`] : []),
      ...(plain ? [`${plain} ${plain === 1 ? 'winner has' : 'winners have'} no mark, so the order could not be checked`] : [])];
    return { ...m, notes, name: CAT_NAME[m.cat], present: attendance.find((x) => x.name === CAT_NAME[m.cat])?.present || null, left, ready, isFinal: !left.length };
  });
  return { cats, isFinal: cats.length > 0 && cats.every((m) => m.isFinal), left: cats.length ? cats.flatMap((m) => m.left.map((x) => `${m.name}: ${x}`)) : ['no scripts yet'] };
}
export const prizeList = (m) => Object.entries(PLACES).map(([place, name]) => ({ place, name, list: m.winners.filter((w) => w.place === place) }));
// One category, or all of them when no category is given.
export function resultsText(setup, counts, cat) {
  const r = results(setup, counts), cats = r.cats.filter((m) => !cat || m.cat === cat), ready = cats.filter((m) => m.isFinal).length;
  return [setup.event.name, [day(setup.event.date, 'en'), setup.event.venue].filter(Boolean).join(', '), ...(cat ? [] : [!cats.length ? 'RESULTS: no scripts yet' : r.isFinal ? 'RESULTS, FINAL' : `RESULTS: ${ready} of ${cats.length} categories final`]),
    ...cats.flatMap((m) => ['', `${m.name}: ${m.isFinal ? 'FINAL' : 'NOT FINAL'}, ${m.winners.length} ${m.winners.length === 1 ? 'winner' : 'winners'}`, ...m.left.map((x) => `- ${x}`), ...prizeList(m).filter((p) => p.list.length).map((p) => `${p.name} (${p.list.length}): ${p.list.map((w) => w.name).join(', ')}`)])].join('\n');
}
const csvFile = (lines) => '\uFEFF' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
export const winnersCsv = (setup, counts) => csvFile([['Category', 'Prize', 'Username', 'Mark', 'Arrows', 'Mark with arrows'],
  ...results(setup, counts).cats.flatMap((m) => m.winners.map((w) => [m.name, PLACES[w.place], w.name, w.mark, w.mark === null ? null : w.net, markText(w)]))]);
export const marksCsv = (setup, counts) => csvFile([['Category', 'Step', ...MARKS.map((i) => `Mark ${i}`), 'Total'],
  ...results(setup, counts).cats.flatMap((m) => [['First check', m.first, m.firstTotal], ['After second check', m.second, m.secondTotal], ['After rough check', m.final, m.finalTotal], ...arrowRows(m).map((x) => [x.name, x.list, null])].map(([name, list, total]) => [m.name, name, ...list, total]))]);
// The rough check again, one line for each number of arrows.
export function arrowRows(m) {
  const nets = [...new Set(m.rough.map((r) => r.net))].sort((a, b) => b - a);
  return nets.length < 2 ? [] : nets.map((x) => ({ name: x ? `Of these, ${arrowsText(x)}` : 'Of these, no arrow', list: MARKS.map((i) => m.rough.find((r) => r.mark === i && r.net === x)?.n ?? null) }));
}

export function masterCsv(setup, counts) {
  const sum = summarize(setup, counts);
  const lines = [['Event', 'Room', 'Location', 'Category', 'Rolls', 'Seats', 'Sent', 'Returned', 'Present', 'Used', 'Unaccounted', 'Sent minus seats', 'Status', 'Conflicting values', 'Notes', 'Last change', 'Changed by', 'Scripts received', 'Scripts minus present', 'Scripts check', 'Scripts brought by', 'Scripts received by']];
  const checks = checkIns(setup, counts);
  for (const r of sum.rooms) {
    for (const row of r.rows) {
      const u = checks.find((k) => k.room.id === r.id && k.rows.some((y) => y.cat === row.cat)), x = u?.rows.find((y) => y.cat === row.cat);
      const mine = r.conflicts.filter((c) => c.cat === row.cat);
      const status = mine.length ? 'CONFLICT' : row.unaccounted === null ? 'Incomplete' : row.unaccounted ? 'Mismatch' : 'OK';
      lines.push([
        setup.event.name, r.name, r.where, CAT_NAME[row.cat], rollsLabel(r.cats[row.cat]?.rolls), row.seats, row.sent, row.returned, row.present,
        row.used, row.unaccounted, row.extra, status,
        mine.map((c) => `${FIELD_NAME[c.field]}: ${c.heads.map((h) => `${h.v ?? 'blank'} (${h.by}, ${stamp(h.at)})`).join(' or ')}`).join('; '),
        r.notes.map((n) => `${n.by}: ${n.t}`).join(' | '), stamp(r.last?.at), r.last?.by || '',
        x?.got ?? null, x?.diff ?? null, u ? CHECK_STATE[u.state] : '', x?.broughtBy || '', u?.receivers.join(', ') || '',
      ]);
    }
  }
  return csvFile(lines);
}

// ---------------------------------------------------------------------------
// Help requests

export const HELP_KINDS = {
  questions: 'Need question papers', papers: 'Need answer papers', people: 'Need more volunteers',
  teacher: 'Need a teacher', medical: 'Medical help', other: 'Something else',
};
export function cleanHelp(id, x) {
  const ms = (t) => t?.toMillis?.() || (Number.isFinite(t) ? t : 0);
  return {
    id, uid: cleanStr(x.uid, 128), name: cleanStr(x.name, 60) || 'Unknown', room: cleanStr(x.room, 60), roomName: cleanStr(x.roomName, 60),
    kind: Object.hasOwn(HELP_KINDS, x.kind) ? x.kind : 'other', text: cleanStr(x.text, 300),
    state: ['unsent', 'open', 'seen', 'coming', 'resolved', 'cancelled'].includes(x.state) ? x.state : 'open',
    by: cleanStr(x.by, 60), made: ms(x.made), stateAt: ms(x.stateAt) || ms(x.made),
    replies: (Array.isArray(x.replies) ? x.replies : []).map((r) => ({ t: cleanStr(r?.t, 300), by: cleanStr(r?.by, 60), at: ms(r?.at) })),
  };
}

// ---------------------------------------------------------------------------
// Who is working. Phones report every five minutes while the page is open.

export function whoIsWorking(people, rooms, now) {
  const list = people.filter((p) => now - p.at < 12 * 3600000)
    .map((p) => ({ ...p, ago: Math.max(0, Math.floor((now - p.at) / 60000)), active: p.state === 'here' && now - p.at < 6.5 * 60000 }))
    .sort((a, b) => b.active - a.active || (a.active ? a.name.localeCompare(b.name) : a.ago - b.ago));
  const inRoom = (id) => list.filter((p) => p.active && p.room === id);
  return {
    list,
    active: list.filter((p) => p.active).length,
    crowded: rooms.filter((r) => inRoom(r.id).length > 1).map((r) => ({ room: r, names: inRoom(r.id).map((p) => p.name) })),
    empty: rooms.filter((r) => !r.complete && !inRoom(r.id).length),
  };
}

// ---------------------------------------------------------------------------
// Superadmin: the locks and message everyone follows, and the activity log

export const NO_STATE = { planLocked: false, frozen: '', message: {} };
export function cleanState(x) {
  const m = x?.message || {};
  return {
    planLocked: x?.planLocked === true, frozen: cleanStr(x?.frozen, 60),
    message: m.text ? { id: cleanStr(m.id, 40), text: cleanStr(m.text, 300), by: cleanStr(m.by, 60), at: Number.isFinite(m.at) ? m.at : 0 } : {},
  };
}
const LOG_NAME = { ...FIELD_NAME, scripts: 'Answer scripts', scriptsBy: 'Brought by' };
const STEP = { a: 'after the first check', b: 'after the second check', c: 'after the rough check' };
const logName = (f) => LOG_NAME[f] || (f === 'cut' ? 'Cutmark' : f === DONE ? 'list of winners' : f[0] === 'w' ? 'winner' : `mark ${f[1]}${arrowsText(readRough(f)?.net || 0)} ${STEP[f[0]]}`);
const said = (v) => { if (/^done:/.test(v)) return 'finished'; const w = typeof v === 'string' && readWinner(v); return w ? `${PLACES[w.place]}, ${w.name}${w.mark === null ? '' : `, ${w.mark}${arrowsText(w.net)}`}` : v ?? 'blank'; };
// What a person would say changed between two copies of a room, with the old and new values.
export function countChanges(before, after, name) {
  const out = [], sign = (by) => (by && by !== name ? ` (${by})` : '');
  for (const key of Object.keys(after?.f || {})) {
    const a = before?.f?.[key], b = after.f[key], [cat, f] = key.split('.'), label = `${CAT_NAME[cat]} ${logName(f)}`;
    if (isConflict(b)) {
      if (!isConflict(a) || a.h.length !== b.h.length) out.push(`${label}: two different numbers, ${b.h.map((h) => `${said(h.v)} (${h.by})`).join(' and ')}`);
    } else if (isConflict(a)) out.push(`${label}: ${a.h.map((h) => said(h.v)).join(' or ')} settled as ${said(regValue(b))}${sign(latest(b)?.by)}`);
    else if (regValue(a) !== regValue(b)) out.push(`${label}: ${said(regValue(a))} → ${said(regValue(b))}${sign(latest(b)?.by)}`);
  }
  for (const [id, n] of Object.entries(after?.n || {})) if (!before?.n?.[id]) out.push(`Note: ${n.t}${sign(n.by)}`);
  return out;
}
export function planChanges(a, b) {
  if (!a) return ['First seat plan saved'];
  const out = [], line = (label, x, y) => { if ((x ?? '') !== (y ?? '')) out.push(`${label}: ${x || 'blank'} → ${y || 'blank'}`); };
  if (a.event.id !== b.event.id) out.push('Counts started again from zero, or moved to another event');
  for (const [k, label] of [['name', 'Event name'], ['nameBn', 'Event name in Bangla'], ['venue', 'Venue'], ['venueBn', 'Venue in Bangla'], ['date', 'Date']]) line(label, a.event[k], b.event[k]);
  const time = (t) => (t ? `${t.start}${t.end ? ` to ${t.end}` : ''}` : '');
  for (const c of CATS) line(`${CAT_NAME[c]} time`, time(a.times[c]), time(b.times[c]));
  const old = new Map(a.rooms.map((r) => [r.id, r]));
  for (const r of b.rooms) {
    const o = old.get(r.id);
    old.delete(r.id);
    if (!o) { out.push(`Room ${r.name} added`); continue; }
    line(`Room ${o.name} name`, o.name, r.name); line(`Room ${r.name} location`, o.where, r.where); line(`Room ${r.name} location in Bangla`, o.whereBn, r.whereBn);
    for (const c of CATS) {
      line(`Room ${r.name}, ${CAT_NAME[c]} rolls`, rollsLabel(o.cats[c]?.rolls), rollsLabel(r.cats[c]?.rolls));
      if (rollsLabel(o.cats[c]?.rolls) === rollsLabel(r.cats[c]?.rolls) && formatRanges(o.cats[c]?.rolls) !== formatRanges(r.cats[c]?.rolls)) out.push(`Room ${r.name}, ${CAT_NAME[c]}: roll list changed`);
      line(`Room ${r.name}, ${CAT_NAME[c]} seats`, String(o.cats[c]?.seats ?? ''), String(r.cats[c]?.seats ?? ''));
    }
  }
  for (const o of old.values()) out.push(`Room ${o.name} removed`);
  return out;
}
// Long lists are cut, so that a log entry can never be too big to save.
export function logText(lines, max = 2800) {
  let text = '', n = 0;
  for (const l of lines) { if (text.length + l.length > max) break; text += (n++ ? '\n' : '') + l; }
  return n < lines.length ? `${text}${n ? '\n' : ''}and ${lines.length - n} more changes` : text;
}
// The edits that bring counts back to a backup, as [room, field, value]. Nothing is removed from the history.
export function restoreEdits(now, backup) {
  const out = [];
  for (const id of new Set([...Object.keys(now), ...Object.keys(backup)])) {
    for (const key of new Set([...Object.keys(now[id]?.f || {}), ...Object.keys(backup[id]?.f || {})])) {
      const have = now[id]?.f?.[key], want = regValue(backup[id]?.f?.[key]);
      if (regValue(have) !== want || isConflict(have)) out.push([id, key, want]);
    }
  }
  return out;
}
// A code that is easy to read aloud: no letters or digits that look alike.
export function newCode(word) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint32Array(8));
  const c = Array.from(b, (x) => abc[x % abc.length]).join('');
  return `${word}-${c.slice(0, 4)}-${c.slice(4)}`;
}
// Rules for the Realtime Database, which holds only the published seat plan.
export const publishRules = (firstId) => JSON.stringify({ rules: {
  plan: {
    '.read': true,
    '.write': `auth != null && (auth.uid === '${firstId}' || root.child('publishers').child(auth.uid).val() === true)`,
    '.validate': "newData.child('json').isString() && newData.child('json').val().length < 400000 && newData.child('at').val() === now",
    $other: { '.validate': "$other === 'json' || $other === 'at'" },
  },
  // Student information: one student can be asked for by category and username, but the list cannot be read by anyone.
  students: {
    '.write': `auth != null && (auth.uid === '${firstId}' || root.child('publishers').child(auth.uid).val() === true)`,
    $key: {
      '.read': true, '.validate': "newData.hasChildren(['n'])",
      $field: { '.validate': "$field.matches(/^[ncdv]$/) && newData.isString() && newData.val().length <= 80" },
    },
  },
  studentsInfo: {
    '.read': true, '.write': `auth != null && (auth.uid === '${firstId}' || root.child('publishers').child(auth.uid).val() === true)`,
    '.validate': "newData.child('at').val() === now && newData.child('count').isNumber()",
    $other: { '.validate': "$other === 'at' || $other === 'count' || $other === 'districts'" },
  },
  publishers: { '.read': `auth != null && auth.uid === '${firstId}'`, '.write': `auth != null && auth.uid === '${firstId}'`, $uid: { '.validate': 'newData.isBoolean()' } },
} }, null, 2);

// ---------------------------------------------------------------------------
// Backup files

export function makeBundle(setup, counts, by) {
  return JSON.stringify({ kind: 'bdmo-portal', v: 1, by, at: Date.now(), setup, counts });
}
export function readBundle(text) {
  let b;
  try { b = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('This file is damaged or is not a portal file.'); }
  if (b?.kind !== 'bdmo-portal' || b.v !== 1) throw new Error('This is not a BdMO portal file.');
  const counts = {};
  for (const [id, r] of Object.entries(b.counts || {})) if (!['__proto__', 'constructor', 'prototype'].includes(id)) counts[id] = cleanRoom(r);
  return { by: cleanStr(b.by, 60), at: b.at, setup: cleanSetup(b.setup), counts };
}
