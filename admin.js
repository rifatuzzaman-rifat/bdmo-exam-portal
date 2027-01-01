import { createStore } from './sync.js';
import { marking, sessionsOf, reminders, reportText, resultsText, winnersCsv, marksCsv, clock, checkIns, checkId, catChecked, allRooms, whoIsWorking, CATS, catMark, CAT_NAME, FIELD_NAME, summarize, masterCsv, publicPlan, planFromFile, parseRanges, formatRanges, roomIdFor, checkPlan, catHasNumbers, roomHasData, calcRow, regValue, isConflict, esc, stamp, toLatinDigits } from './core.js';
import { $, redraw, paint, roomEditor, roomPicker, drawStatus, joinCard, saveBackup, shareBackup, importFiles, offlineReady, freeze, saveTyped, examNow, shareText, download, fileName, signed, shown, timeOf } from './room-editor.js';
import { helpDesk, askHelp } from './help-desk.js';
import { approvals } from './approve.js';
import { assignDesk } from './assign.js';
import { examShown, examChips, chooseExam, catsOf } from './exams.js';
import { checkIn } from './check-in.js';
import { markingDesk, resultsCard } from './marking.js';
import { winnerNames } from './names.js';
import { superDesk } from './super.js';
import { appear } from './motion.js';
import { finalPage, roomSheets, summaryPages, checkPages, marksPage, resultPage, resultPages, printPages } from './print.js';

const store = createStore({ page: 'control' });
const dialog = $('dialog#room');
const editor = roomEditor(dialog, store, { control: true });
const drawJoin = joinCard($('#join'), store, 'control', () => { tab = 'super'; draw(); scrollTo(0, 0); });
const drawApprovals = approvals($('#approve'), store);
const drawHelp = helpDesk($('#help'), store);
// The volunteer's part, for people who do both jobs.
const work = roomEditor($('#workroom'), store, { control: true });
const drawWorkRooms = roomPicker($('#workrooms'), store);
const drawAsk = askHelp($('#askhelp'), $('dialog#ask'), store, () => work.id, { control: true });
const drawAssign = assignDesk($('#assign'), store);
const drawCheck = checkIn($('#check'), store);
const names = winnerNames(() => { if (tab === 'marks') draw(); });
const marks = markingDesk($('#marks'), store, names);
// The winners' names, looked up before they are printed.
const withNames = async (cats) => { await names.ready(cats.flatMap((c) => marking(store.setup, store.counts, c).winners.map((w) => [c, w.name]))); return names.get; };
const desk = superDesk($('#super'), store, { livePlan: () => sitePlan, published: (p) => { sitePlan = p; wasPublished = true; }, updateStudents: () => updateStudents() });
work.onClose = () => { location.hash = ''; };
addEventListener('hashchange', () => { saveTyped(); if (location.hash === '#superadmin') tab = 'super'; else if (location.hash) tab = 'work'; draw(); scrollTo(0, 0); });
let tab = location.hash === '#superadmin' ? 'super' : location.hash ? 'work' : 'live', filter = 'all', results = [], extra = '0', fillNote = '';
let sent = '', gave = '', printExam = 'all'; // printed pages have the whole day, unless somebody chooses one exam here
let view = '', sendingPlan = 0;
let draft = null, planMessage = null, sitePlan = null, wasPublished = false;

editor.onClose = () => dialog.close();
dialog.addEventListener('cancel', saveTyped); // Escape, or Back on a phone
dialog.addEventListener('close', () => { editor.open(null); draw(); }); // the exam may have been changed in the room

// ----- my room -----
function myRoom() {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { /* bad link */ }
  return id && allRooms(store.setup, store.counts).some((r) => r.id === id) ? id : null;
}
function drawWork() {
  work.open(myRoom());
  drawAsk();
  $('#workrooms').hidden = $('#workseat').hidden = !!work.id;
  $('#workprint').hidden = !work.id;
  if (!work.id) drawWorkRooms();
}

// ----- live counts -----
const FILTERS = {
  all: ['All rooms', () => true],
  conflict: ['Conflicts', (r) => r.conflicts.length],
  mismatch: ['Mismatched', (r) => r.mismatch],
  incomplete: ['Incomplete', (r) => !r.complete],
  idle: ['Not started', (r) => !r.started],
};
const ago = (n) => (n < 1 ? 'just now' : n < 60 ? `${n} min ago` : `${Math.floor(n / 60)} h ${n % 60} min ago`);
// Rooms that should have been counted by now, in case a volunteer's phone is in a pocket.
function lateCard() {
  if (store.frozen) return '';
  return reminders(store.setup, store.counts, store.setup.rooms.map((r) => r.id), examNow(store.setup), 35).filter((x) => x.kind === 'count').map((x) =>
    `<div class="banner warn"><p><b>Not counted yet, ${clock(x.start, 'en')} exam: ${x.rooms.length} ${x.rooms.length === 1 ? 'room' : 'rooms'}</b></p><div class="row">${x.rooms.map((r) => `<button class="link" data-for="${x.start}" data-open="${esc(r.id)}">${esc(r.name)}${store.holder(r.id) ? `, ${esc(store.holder(r.id).name)}` : ''}</button>`).join('')}</div></div>`).join('');
}
function teamCard(rooms, shown) {
  if (!store.configured || store.peopleState === 'off') return '';
  if (store.helpState === 'rules') return ''; // the notice at the top covers both
  if (store.peopleState === 'rules') return '<div class="card"><h2>Who is working</h2><p class="banner warn">To turn this on, publish the new security rules in Firebase, then reload this page. Counts are not affected.</p></div>';
  const w = whoIsWorking(store.people, rooms, Date.now() + store.clockGap), byId = new Map(rooms.map((r) => [r.id, r]));
  const empty = whoIsWorking(store.people, shown, Date.now() + store.clockGap).empty;
  const roomLink = (r) => `<button class="link" data-open="${esc(r.id)}">${esc(r.name)}</button>`;
  return `<div class="card team"><div class="cardhead"><h2>Who is working</h2><span class="pill ${w.active ? 'ok' : ''}">${w.active} active now</span></div>
    ${w.crowded.map((c) => `<p class="banner warn">Room ${esc(c.room.name)} is open on ${c.names.length} phones: ${c.names.map(esc).join(', ')}. Ask one of them to stop, so the counts do not clash.</p>`).join('')}
    ${w.list.length ? `<ul class="people">${w.list.map((p) => `<li class="${p.active ? 'on' : ''}"><b>${esc(p.name)}</b><span>${p.room ? `Room ${byId.has(p.room) ? roomLink(byId.get(p.room)) : esc(p.room)}` : p.active ? 'Choosing a room' : 'No room open'}</span><small>${p.active ? 'Active now' : `Last seen ${ago(p.ago)}`}</small></li>`).join('')}</ul>`
      : `<p class="quiet ${store.peopleState === 'loading' ? 'wait' : ''}">${store.peopleState === 'loading' ? 'Loading…' : 'No volunteer has opened the room report yet.'}</p>`}
    ${empty.length ? `<details><summary>${empty.length} unfinished ${empty.length === 1 ? 'room' : 'rooms'} with nobody working</summary><div class="row">${empty.map(roomLink).join('')}</div></details>` : ''}</div>`;
}

function drawLive() {
  const ex = examShown(store), day = summarize(store.setup, store.counts), sum = ex.v === 'all' ? day : summarize(store.setup, store.counts, ex.cats), t = sum.total;
  const done = sum.rooms.filter((r) => r.complete).length, late = new Map();
  // A room can be wrong in both exams, so it is named once, with the times.
  for (const u of checkIns(store.setup, store.counts)) if (u.state === 'bad') late.set(u.room.name, [...(late.get(u.room.name) || []), u.start && clock(u.start, 'en')].filter(Boolean));
  const line = (name, x) => `<tr><th scope="row">${name}</th><td>${x.seats}</td><td>${x.sent}</td><td>${x.returned}</td><td>${x.present}</td><td>${x.used}</td><td class="${x.unaccounted ? 'bad' : ''}">${x.unaccounted}</td></tr>`;
  const rooms = sum.rooms.filter(FILTERS[filter][1]);
  paint($('#live'), `${examChips(ex)}
    ${lateCard()}<div class="tiles">
      <div class="tile main"><span>Rooms complete</span><b data-live="done">${done} of ${sum.rooms.length}</b><progress data-live="bar" max="${sum.rooms.length || 1}" value="${done}"></progress></div>
      <div class="tile ${t.unaccounted ? 'bad' : ''}"><span>Unaccounted papers</span><b data-live="un">${t.unaccounted}</b></div>
      <div class="tile ${day.conflicts ? 'bad' : ''}"><span>Conflicts to settle</span><b data-live="con">${day.conflicts}</b></div></div>
    ${day.conflicts ? `<div class="card"><h2>Settle conflicts</h2>${day.rooms.filter((r) => r.conflicts.length).map((r) => r.conflicts.map((c) =>
      `<div class="settle" data-in="${esc(r.id)} ${c.key}"><p><b>Room ${esc(r.name)}</b>, ${CAT_NAME[c.cat]}, ${FIELD_NAME[c.field]}</p><div class="row">${c.heads.map((h) =>
        `<button data-room="${esc(r.id)}" data-pick="${c.key}" data-seen="${c.heads.map((x) => x.id).join(' ')}" data-v="${h.v ?? ''}">Use ${h.v ?? 'blank'} <small>${esc(h.by)}, ${timeOf(h.at)}</small></button>`).join('')}
        <button class="link" data-open="${esc(r.id)}">Another number</button></div></div>`).join('')).join('')}</div>` : ''}
    ${late.size ? `<div class="banner bad"><p><b>Answer scripts do not match the students present:</b> ${[...late].map(([name, at]) => `${esc(name)}${at.length ? ` (${at.join(' and ')})` : ''}`).join(', ')}</p><div class="row"><button data-tab="check">Open Handover</button></div></div>` : ''}
    ${teamCard(day.rooms, sum.rooms)}
    <div class="scroll"><table class="data totals"><thead><tr><th>Category</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th></tr></thead>
      <tbody>${ex.cats.map((c) => line(catMark(c) + CAT_NAME[c], sum.byCat[c])).join('')}</tbody><tfoot>${line(ex.v === 'all' ? 'All' : 'This exam', t)}</tfoot></table></div>
    <p class="quiet">Unaccounted adds the size of every room's difference, so +2 in one room does not hide −2 in another.</p>
    <div class="chips">${Object.entries(FILTERS).map(([k, [name, f]]) => `<button data-filter="${k}" aria-pressed="${k === filter}">${name} ${sum.rooms.filter(f).length}</button>`).join('')}</div>
    <div class="scroll"><table class="data rooms"><thead><tr><th>Room</th><th>Category</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th><th>Last change</th></tr></thead><tbody>
      ${rooms.map((r) => (r.rows.length ? r.rows : [null]).map((x, i, all) => `<tr class="${i ? '' : 'first'}">
        ${i ? '' : `<th scope="rowgroup" rowspan="${all.length}"><button class="link" data-open="${esc(r.id)}">${esc(r.name)}</button>${r.notes.length ? `<small>${r.notes.length} ${r.notes.length === 1 ? 'note' : 'notes'}</small>` : ''}</th>`}
        ${x ? `<td>${catMark(x.cat)}${CAT_NAME[x.cat]}</td><td>${shown(x.seats)}</td>${['sent', 'returned', 'present', 'used'].map((k) => `<td data-live="${esc(r.id)}.${x.cat}.${k}">${shown(x[k])}</td>`).join('')}
        <td data-live="${esc(r.id)}.${x.cat}.un" class="${x.conflict || x.unaccounted ? 'bad' : x.unaccounted === 0 ? 'ok' : ''}">${x.conflict ? 'Conflict' : signed(x.unaccounted)}</td>` : '<td colspan="7">No category</td>'}
        ${i ? '' : `<td rowspan="${all.length}">${r.last ? `${esc(r.last.by)}<small>${timeOf(r.last.at)}</small>` : '—'}</td>`}</tr>`).join('')).join('') || '<tr><td colspan="9">No rooms here.</td></tr>'}
    </tbody></table></div>
    <div class="card"><h2>Fill in papers sent</h2><p class="quiet">For every category where Sent is still empty, set it to the number of seats plus spare papers.</p>
      <div class="row"><label class="inline">Spare papers <input inputmode="numeric" maxlength="2" value="${esc(extra)}" data-extra data-keep="extra"></label><button data-do="fill">Fill empty Sent boxes</button></div>${fillNote ? `<p class="banner">${esc(fillNote)}</p>` : ''}</div>`);
  freeze($('#live'), store.frozen, '[data-pick], [data-do=fill]');
}

// ----- rooms and times -----
const freshDraft = () => {
  const s = structuredClone(store.setup);
  return { ...s, rev0: s.rev, rooms: s.rooms.map((r) => ({ ...r, text: Object.fromEntries(CATS.map((c) => [c, r.cats[c] ? formatRanges(r.cats[c].rolls) : ''])), seats: Object.fromEntries(CATS.map((c) => [c, String(r.cats[c]?.seats ?? '')])) })) };
};
let dirty = false;
function drawPlan() {
  const locked = store.planLocked, boss = store.who.role === 'super';
  if (locked) dirty = false;
  if (!draft || (!dirty && draft.rev0 !== store.setup.rev) || (!dirty && draft.event.id !== store.setup.event.id)) draft = freshDraft();
  const e = draft.event, clash = store.setupClash;
  const input = (label, path, value, type = 'text') => `<label>${label}<input type="${type}" data-path="${path}" data-keep="${path}" value="${esc(value)}"></label>`;
  const behind = dirty && draft.rev0 !== store.setup.rev;
  const outdated = sitePlan && JSON.stringify(sitePlan) !== JSON.stringify(publicPlan(store.setup));
  paint($('#plan'), `
    ${locked ? `<p class="banner warn"><b>Only the superadmin can change the seat plan.</b> You can read it here.${store.planRefused ? ' A change saved on this device was not sent, and the shared plan is back.' : ''}</p>` : ''}
    ${clash ? `<div class="banner bad"><p>Someone else saved a different plan online (${esc(clash.by || 'unknown')}, ${stamp(clash.at)}).</p><div class="row"><button data-do="theirs">Use the online plan</button><button data-do="mine">Replace it with mine</button></div></div>` : ''}
    ${behind ? `<p class="banner warn"><b>${esc(store.setup.by || 'Somebody else')} changed the seat plan while you were editing.</b> Press Undo changes to see the new plan, then make your change again.</p>` : ''}
    ${store.setupUnsent && !clash ? '<p class="banner warn">This plan has not been sent to volunteers yet. It will send when you are connected.</p>' : ''}
    ${outdated ? '<div class="banner warn"><p><b>Students still see an older plan.</b> ' + (boss ? 'Open the Superadmin tab and press Publish.</p><div class="row"><button data-tab="super">Open Superadmin</button></div></div>' : 'Ask the superadmin to publish it. Without a superadmin, save the student file, then replace data.json with it on GitHub.</p><div class="row"><button data-do="datajson">Save student file</button></div></div>') : ''}
    <div class="card"><h2>Event</h2><div class="grid">
      ${input('Name', 'event.name', e.name)}${input('Name in Bangla', 'event.nameBn', e.nameBn)}${input('Venue', 'event.venue', e.venue)}${input('Venue in Bangla', 'event.venueBn', e.venueBn)}${input('Date', 'event.date', e.date, 'date')}</div></div>
    <div class="card"><h2>Exam times</h2><div class="grid">${CATS.map((c) => `<div class="pair"><span>${catMark(c)}${CAT_NAME[c]}</span>
      <input type="time" aria-label="${CAT_NAME[c]} start" data-path="times.${c}.start" data-keep="times.${c}.start" value="${draft.times[c]?.start || ''}">
      <input type="time" aria-label="${CAT_NAME[c]} end" data-path="times.${c}.end" data-keep="times.${c}.end" value="${draft.times[c]?.end || ''}"></div>`).join('')}</div>
      <p class="quiet">Volunteers are reminded to bring the answer scripts when an exam ends, so fill in the end times too.</p></div>
    <div class="card"><h2>Rooms and rolls</h2>
      <p class="quiet">Write rolls like 114462-539856, or list them one by one with commas. Seats is the number of students, because a range does not tell us that. Leave both empty if the category is not in that room. A locked box already has counts.</p>
      <div class="row"><label class="button">Open a seat plan (CSV or JSON)<input type="file" accept=".csv,.txt,.json,text/csv,application/json" data-csv hidden></label><button data-do="csvsample">Save an example CSV</button></div>
      <div class="scroll"><table class="data edit"><thead><tr><th>Room</th><th>Location</th><th>Location in Bangla</th>${CATS.map((c) => `<th>${catMark(c)}${CAT_NAME[c]}</th>`).join('')}<th></th></tr></thead><tbody>
      ${draft.rooms.map((r, i) => {
        const room = store.room(r.id), used = hasCounts(r.id), cell = (k, v, label) => `<td><input aria-label="${label}, room ${esc(r.name)}" data-row="${i}" data-col="${k}" data-keep="r${i}.${k}" value="${esc(v)}"></td>`;
        return `<tr>${cell('name', r.name, 'Room')}${cell('where', r.where, 'Location')}${cell('whereBn', r.whereBn, 'Location in Bangla')}${CATS.map((c) => { const lock = catLocked(r.id, c); return `<td class="${lock ? 'lock' : ''}"><input aria-label="${CAT_NAME[c]} rolls, room ${esc(r.name)}" placeholder="Rolls" data-row="${i}" data-col="${c}" data-keep="r${i}.${c}" value="${esc(r.text[c])}"><input aria-label="${CAT_NAME[c]} seats, room ${esc(r.name)}" placeholder="Seats" inputmode="numeric" maxlength="4" data-row="${i}" data-seats="${c}" data-keep="r${i}.${c}.n" value="${esc(r.seats[c])}">${lock ? '<small>Locked</small>' : ''}</td>`; }).join('')}
          <td>${used ? '' : `<button class="link" data-del="${i}">Remove</button>`}</td></tr>`;
      }).join('')}</tbody></table></div><button data-do="addroom">Add a room</button></div>
    ${planMessage ? `<div class="banner ${planMessage.ok ? 'good' : 'bad'}">${planMessage.lines.map((x) => `<p>${esc(x)}</p>`).join('')}</div>` : ''}
    ${locked ? '' : `<div class="row savebar"><button class="primary" data-do="saveplan" ${sendingPlan ? 'aria-busy="true"' : ''}>Save plan${!store.configured ? '' : boss && wasPublished ? ' and send to volunteers and students' : ' and send to volunteers'}</button>${dirty ? '<button data-do="undo">Undo changes</button>' : ''}</div>
    <div class="card"><h2>Start fresh counts</h2><p>Use this after a rehearsal or for the next regional. The seat plan above does not change. It saves a backup file of the current counts, and starts everyone from zero.</p>
      <button data-do="fresh">Start fresh</button></div>`}`);
  if (locked) freeze($('#plan'), true, 'input, button:not([data-do=datajson], [data-do=csvsample])');
}

const catLocked = (id, c) => catHasNumbers(store.room(id), c) || catChecked(store.room(checkId(id)), c);
const hasCounts = (id) => roomHasData(store.room(id)) || CATS.some((c) => catChecked(store.room(checkId(id)), c));
function planFromDraft() {
  const lines = [], ids = new Set(), rooms = [];
  for (const r of draft.rooms) {
    const name = r.name.trim();
    if (!name) { lines.push('A room has no name. Name it or remove it.'); continue; }
    let id = r.id;
    if (!id) {
      const base = roomIdFor(name) || 'room';
      id = base;
      for (let n = 2; ids.has(id) || draft.rooms.some((x) => x.id === id); n++) id = `${base}-${n}`;
    }
    ids.add(id);
    const cats = {};
    for (const c of CATS) {
      const text = r.text[c].trim(), seats = toLatinDigits(r.seats[c]).trim();
      if (seats && !/^\d{1,4}$/.test(seats)) lines.push(`Room ${name}, ${CAT_NAME[c]}: seats "${seats}" is not a number.`);
      if (!text && !seats) {
        if (catLocked(id, c)) lines.push(`Room ${name}: ${CAT_NAME[c]} already has counts, so it cannot be removed.`);
        continue;
      }
      try { cats[c] = { rolls: parseRanges(text), ...(seats ? { seats: +seats } : {}) }; } catch (e) { lines.push(`Room ${name}, ${CAT_NAME[c]}: ${e.message}`); }
    }
    rooms.push({ id, name, where: r.where.trim(), whereBn: r.whereBn.trim(), cats });
  }
  for (const r of store.setup.rooms) if (!ids.has(r.id) && hasCounts(r.id)) lines.push(`Room ${r.name} already has counts, so it cannot be removed.`);
  const times = {};
  for (const c of CATS) {
    const t = draft.times[c];
    if (t?.start) times[c] = { start: t.start, ...(t.end ? { end: t.end } : {}) };
    if (t?.start && t.end && t.end <= t.start) lines.push(`${CAT_NAME[c]}: the end time is before the start time.`);
  }
  if (!rooms.length) lines.push('Add at least one room.');
  lines.push(...checkPlan(rooms));
  return { lines: [...new Set(lines)], setup: { event: { ...draft.event, id: store.setup.event.id }, times, rooms } }; // Start fresh may have been pressed elsewhere meanwhile
}
// Once a plan has been published, every plan the superadmin saves goes to students too.
async function updateStudents() {
  if (store.who.role !== 'super' || !wasPublished) return;
  if (store.setupUnsent || store.setupClash) return; // the warnings above explain what is left to do
  try {
    sitePlan = await store.superadmin.publish();
    planMessage = { ok: true, lines: ['Plan saved. Students see it too.'] };
  } catch (e) { planMessage = { ok: false, lines: [`Plan saved, but students still see the older one. ${e.message}`] }; }
}
async function savePlan(change = (s) => s) {
  const { lines, setup } = planFromDraft();
  if (lines.length) { planMessage = { ok: false, lines }; draw(); return false; }
  if (dirty && draft.rev0 !== store.setup.rev && !confirm(`${store.setup.by || 'Somebody else'} changed the seat plan while you were editing. Save yours and lose their changes?`)) { planMessage = { ok: false, lines: ['Not saved. Press Undo changes to see the new plan, then make your change again.'] }; draw(); return false; }
  const saving = store.saveSetup(change(setup)); // on this device at once, online when it can
  dirty = false; draft = freshDraft();
  planMessage = { ok: true, lines: ['Plan saved.'] };
  sendingPlan++; draw();
  try { await saving; await updateStudents(); } finally { sendingPlan--; draw(); }
  return true;
}
const setPath = (o, path, v) => { const ks = path.split('.'), last = ks.pop(); let x = o; for (const k of ks) x = x[k] ||= {}; x[last] = v; };

// ----- print and files -----
function drawFiles() {
  const c = summarize(store.setup, store.counts).conflicts, list = sessionsOf(store.setup);
  if (!list.some((s) => s.start === printExam)) printExam = 'all';
  paint($('#files'), `${c ? `<p class="banner bad">${c} ${c === 1 ? 'conflict is' : 'conflicts are'} not settled. Printed pages will carry a warning.</p>` : ''}
    <div class="card"><h2>Print or save as PDF</h2><p class="quiet">Choose "Save as PDF" in the print screen to keep a file.</p>
      ${examChips({ list, v: printExam }, 'print-exam')}<div class="row"><button data-do="p-sum">Summary</button><button data-do="p-mis">Mismatched rooms</button><button data-do="p-check">Handover list</button><button data-do="p-all">All room sheets</button><button data-do="p-blank">Blank room sheets</button></div></div>
    <div class="card"><h2>Final report</h2><p class="quiet">Attendance by category, papers and scripts that do not match, and help requests. It says "not final" until everything is counted. The printed page also has the notes from the rooms, so read them before you share it.</p>
      <div class="row"><button class="primary" data-do="p-final">Print or save as PDF</button><button data-do="sendreport">Send as a message</button></div>${sent ? `<p class="banner">${esc(sent)}</p>` : ''}</div>
    ${resultsCard(store, gave)}
    <div class="card"><h2>Spreadsheet</h2><div class="row"><button data-do="csv">Save master CSV</button></div></div>
    <div class="card"><h2>Backup and offline files</h2><p class="quiet">Send this file to volunteers who have no internet, and open the files they send back. Opening the same file twice is safe, and settled conflicts stay settled. <b>Send file</b> leaves out script checking. <b>Save file</b> keeps everything, also the winners, so do not give that one to volunteers.</p>
      <div class="row"><button data-do="share">Send file</button><button data-do="save">Save file</button><label class="button">Open files<input type="file" multiple data-import hidden></label></div>
      ${results.map((r) => `<p class="banner ${r.ok ? '' : 'bad'}">${esc(r.text)}</p>`).join('')}</div>
    <div class="card"><h2>Student page</h2><p class="quiet">This file holds rooms, rolls and times only. Students see it from GitHub if the published plan cannot be reached, or if it is newer.</p><div class="row"><button data-do="datajson">Save student file</button></div></div>`);
}

const draw = redraw(() => {
  if (!store.setup) return;
  $('#loading')?.remove();
  drawStatus(store); drawJoin();
  const named = store.open, boss = store.who.role === 'super';
  if (!boss && tab === 'super') tab = 'live';
  $('#tabs [data-tab=super]').hidden = !boss;
  if (tab !== 'super' || !boss) desk.stop();
  $('#tabs').hidden = !named;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
  for (const k of ['live', 'assign', 'work', 'check', 'marks', 'plan', 'files', 'super']) $(`#${k}`).hidden = !named || k !== tab;
  drawApprovals();
  if (!named) { $('#help').hidden = true; desk.stop(); dialog.close(); $('dialog#ask').close(); store.work(null); return; }
  drawHelp();
  store.work(myRoom());
  ({ live: drawLive, assign: drawAssign, work: drawWork, check: drawCheck, marks: () => marks.draw(gave), plan: drawPlan, files: drawFiles, super: desk.draw })[tab]();
  const now = `${tab} ${tab === 'work' ? work.id || '' : ''}`;
  if (view && view !== now) appear($(`#${tab}`)); // a new tab or room, not a redraw
  view = now;
  if (dialog.open) editor.draw();
});

const printCats = () => catsOf(sessionsOf(store.setup), printExam);
const actions = {
  fill() {
    const n = Number(toLatinDigits(extra).trim() || 0);
    if (!Number.isInteger(n) || n < 0) { fillNote = 'Write the spare papers as a number.'; return; }
    let filled = 0, skipped = 0;
    for (const r of store.setup.rooms) for (const c of Object.keys(r.cats)) {
      const reg = store.room(r.id).f[`${c}.sent`];
      if (regValue(reg) !== null || isConflict(reg)) continue;
      const { seats } = calcRow(r.cats[c], store.room(r.id), c);
      if (seats) { store.setValue(r.id, `${c}.sent`, seats + n); filled++; } else skipped++;
    }
    fillNote = `${filled} filled.${skipped ? ` ${skipped} skipped because their seats are not set. Add seats under Rooms & times, or type Sent in the room.` : ''}`;
  },
  datajson: () => download('data.json', `${JSON.stringify({ at: Date.now(), ...publicPlan(store.setup) }, null, 1)}\n`, 'application/json'),
  csvsample: () => download('bdmo-seat-plan-example.csv', '\uFEFFRoom,Location,Category,From,To,Seats\r\nS 401,4th Floor,Primary,114462,539856,40\r\nS 401,,Secondary,101247,310450,35\r\nS 203,2nd Floor,Junior,102667,313060,45\r\n', 'text/csv'),
  addroom() { draft.rooms.push({ id: '', name: '', where: '', whereBn: '', text: Object.fromEntries(CATS.map((c) => [c, ''])), seats: Object.fromEntries(CATS.map((c) => [c, ''])) }); dirty = true; },
  undo() { dirty = false; draft = freshDraft(); planMessage = null; },
  saveplan: () => savePlan(),
  async fresh() {
    // Only the counts start again. Changes typed in the plan but not saved must not slip in with them.
    if (dirty) { planMessage = { ok: false, lines: ['The seat plan has changes that are not saved. Press Save plan or Undo changes first, then Start fresh.'] }; return; }
    if (!confirm('Save a backup and start everyone from zero? Current counts will leave every screen. The seat plan and the assigned rooms stay the same.')) return;
    saveBackup(store);
    const base = roomIdFor(draft.event.name).replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '').slice(0, 40) || 'event';
    // The old counts stay under the old event, so category locks do not apply to the new one.
    if (await savePlan((s) => ({ ...s, event: { ...s.event, id: `${base}-${Date.now().toString(36)}` } }))) planMessage = { ok: true, lines: ['Fresh counts started. Keep the backup file that was just saved.'] };
  },
  theirs() { store.settleSetup(false); dirty = false; draft = freshDraft(); },
  mine: () => store.settleSetup(true),
  'p-one': () => printPages(roomSheets(store.setup, store.counts, [work.id], (id) => store.configured && store.isUnsent(id))),
  'p-sum': () => printPages(summaryPages(store.setup, store.counts, { cats: printCats() })),
  'p-final': () => printPages(finalPage(store.setup, store.counts, store.help, store.configured && store.helpState === 'on')),
  async sendreport() { sent = await shareText(reportText(store.setup, store.counts, store.help)); },
  'p-check': () => printPages(checkPages(store.setup, store.counts, printCats())),
  'p-marks': () => printPages(marksPage(store.setup, store.counts, marks.cat)),
  async 'p-result'({ cat }) { const get = await withNames([cat]); printPages(resultPage(store.setup, store.counts, cat, get)); },
  async 'p-results'() { const get = await withNames(CATS); printPages(resultPages(store.setup, store.counts, get)); },
  async sendresults({ cat }) { gave = await shareText(resultsText(store.setup, store.counts, cat)); },
  winnerscsv: () => download(fileName(store, 'winners', 'csv'), winnersCsv(store.setup, store.counts), 'text/csv'),
  markscsv: () => download(fileName(store, 'marks', 'csv'), marksCsv(store.setup, store.counts), 'text/csv'),
  'p-mis': () => printPages(summaryPages(store.setup, store.counts, { onlyMismatched: true, cats: printCats() })),
  'p-all': () => printPages(roomSheets(store.setup, store.counts, null, undefined, printCats())),
  'p-blank': () => printPages(roomSheets(store.setup, {}, null, undefined, printCats())),
  csv: () => download(fileName(store, 'master', 'csv'), masterCsv(store.setup, store.counts), 'text/csv'),
  share: () => shareBackup(store),
  save: () => saveBackup(store),
};

document.querySelector('main').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (b && 'exam' in b.dataset) { chooseExam(store, b.dataset.exam); draw(); return; }
  if (!b || b.closest('#workroom, #askhelp, #super, #join, #approve, #assign')) return; // these handle their own buttons
  const d = b.dataset;
  if (d.tab) { tab = d.tab; results = []; sent = gave = ''; planMessage = null; draw(); }
  else if (d.printExam) { printExam = d.printExam; draw(); }
  else if (d.filter) { filter = d.filter; draw(); }
  else if (d.open !== undefined) { if (d.for) chooseExam(store, d.for); editor.open(d.open); dialog.showModal(); }
  else if (d.pick) store.setValue(d.room, d.pick, d.v === '' ? null : +d.v, d.seen.split(' '));
  else if (d.del) { draft.rooms.splice(+d.del, 1); dirty = true; draw(); }
  else if (d.do) { await actions[d.do](d); draw(); }
});
document.querySelector('main').addEventListener('input', (e) => {
  const d = e.target.dataset;
  if ('extra' in d) extra = e.target.value;
  if (d.path) { setPath(draft, d.path, e.target.value); dirty = true; }
  if (d.seats) { draft.rooms[+d.row].seats[d.seats] = e.target.value; dirty = true; }
  if (d.col) { const r = draft.rooms[+d.row]; if (CATS.includes(d.col)) r.text[d.col] = e.target.value; else r[d.col] = e.target.value; dirty = true; }
});
document.querySelector('main').addEventListener('change', async (e) => {
  const d = e.target.dataset;
  if ('import' in d) { results = await importFiles(store, [...e.target.files]); e.target.value = ''; draw(); }
  if ('csv' in d && e.target.files[0]) {
    try {
      const { rooms, times } = planFromFile(await e.target.files[0].text());
      // Older plan files have a start time only, so keep the end time we know unless the start moved.
      for (const c of Object.keys(times)) draft.times[c] = { ...(draft.times[c]?.start === times[c].start ? draft.times[c] : {}), ...times[c] };
      const noEnd = CATS.filter((c) => draft.times[c]?.start && !draft.times[c].end).map((c) => CAT_NAME[c]);
      const old = new Map(draft.rooms.map((r) => [r.id, r]));
      draft.rooms = rooms.map((r) => ({ ...r, whereBn: r.whereBn || old.get(r.id)?.whereBn || '', where: r.where || old.get(r.id)?.where || '', text: Object.fromEntries(CATS.map((c) => [c, formatRanges(r.cats[c]?.rolls)])), seats: Object.fromEntries(CATS.map((c) => [c, String(r.cats[c]?.seats ?? '')])) }));
      dirty = true;
      planMessage = { ok: true, lines: [`${rooms.length} rooms read. Check them, then press Save plan.`, ...(noEnd.length ? [`Add the end time for ${noEnd.join(', ')}. The file does not have it.`] : [])] };
    } catch (x) { planMessage = { ok: false, lines: [x.message] }; }
    e.target.value = '';
    draw();
  }
});

store.subscribe(draw);
setInterval(() => { if (!document.hidden) draw(); }, 30000); // keeps "last seen" right
store.start().then(async () => {
  offlineReady();
  const take = (x) => { sitePlan = publicPlan(x.plan); wasPublished ||= x.published; draw(); };
  try { take(await store.loadSitePlan(take)); } catch { /* offline */ }
}, (e) => { $('#loading')?.remove(); $('#alerts').innerHTML = `<p class="banner bad">${esc(e.message)} Open this page once with internet.</p>`; });
