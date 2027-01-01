// Builds print pages. "Save as PDF" in the phone or computer print screen makes the PDF.
import { classOf } from './names.js';
import { CATS, CAT_NAME, FIELD_NAME, finalReport, reportLines, day, clock, summarize, checkIns, CHECK_STATE, marking, MARKS, PLACES, markText, markProblems, arrowRows, results, prizeList, rollsLabel, esc, stamp } from './core.js';

// Says on the paper which exam it is, when it is not the whole day.
const only = (setup, cats) => (cats === CATS ? '' : `<p><b>Only the ${clock(setup.times[cats[0]].start, 'en')} exam: ${cats.map((c) => CAT_NAME[c]).join(', ')}</b></p>`);
const n = (v) => (v === null ? '' : v);
const s = (v) => (v === null ? '' : v > 0 ? `+${v}` : v);
const head = (setup, title) => `<header><img src="logo.png" alt=""><div><b>${esc(setup.event.name)}</b><br>${esc(setup.event.venue)}<br>${esc(setup.event.date)}</div><div class="r"><b>${title}</b><br>Printed ${stamp(Date.now())}</div></header>
`;
const clashText = (r) => r.conflicts.map((c) => `${CAT_NAME[c.cat]} ${FIELD_NAME[c.field]}: ${c.heads.map((h) => `${h.v ?? 'blank'} (${esc(h.by)}, ${stamp(h.at)})`).join(' or ')}`).join('<br>');
const signs = (names) => `<div class="signs">${names.map((x) => `<div><span></span>${x}<br><small>Name, signature, time</small></div>`).join('')}</div>`;

const off = (d) => (d ? ` <b>(${s(d)})</b>` : ''); // difference from the volunteer's number

function sheet(setup, r, unsent, checks, cats) {
  return `<article>${head(setup, 'Room sheet')}<h1>Room ${esc(r.name)}</h1><p>${esc(r.where)}</p>${only(setup, cats)}
    ${r.conflicts.length ? `<p class="flag">UNRESOLVED COUNTS. The newest value is shown.<br>${clashText(r)}</p>` : ''}
    ${unsent ? '<p class="flag">These counts had not reached the control room when this was printed.</p>' : ''}
    <table class="tall"><thead><tr><th>Category</th><th>Rolls</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th></tr></thead>
    <tbody>${r.rows.map((x) => `<tr><td>${CAT_NAME[x.cat]}</td><td>${esc(rollsLabel(r.cats[x.cat]?.rolls))}</td><td>${n(x.seats)}</td><td>${n(x.sent)}</td><td>${n(x.returned)}</td><td>${n(x.present)}</td><td>${n(x.used)}</td><td>${s(x.unaccounted)}</td></tr>`).join('')}</tbody></table>
    <p><small>Used = Sent − Returned. Unaccounted = Sent − Returned − Present.</small></p>
    <h2>Answer scripts received by the control room</h2><table><thead><tr><th>Category</th><th>Scripts</th><th>Brought by</th><th>Received by</th></tr></thead><tbody>
    ${checks.filter((u) => u.room.id === r.id).flatMap((u) => u.rows.filter((x) => cats.includes(x.cat)).map((x) => `<tr><td>${CAT_NAME[x.cat]}</td><td>${n(x.got)}${off(x.diff)}</td><td>${esc(x.broughtBy)}</td><td>${esc(u.receivers.join(', '))}</td></tr>`)).join('')}</tbody></table>
    <h2>Notes</h2>${r.notes.map((x) => `<p>${esc(x.t)} <small>(${esc(x.by)}, ${stamp(x.at)})</small></p>`).join('') || '<div class="lines"></div>'}
    ${signs(['Room invigilator', 'Volunteer', 'Control room'])}</article>`;
}

export function roomSheets(setup, counts, ids, isUnsent = () => false, cats = CATS) {
  const checks = checkIns(setup, counts);
  return summarize(setup, counts, cats).rooms.filter((r) => !ids || ids.includes(r.id)).map((r) => sheet(setup, r, isUnsent(r.id), checks, cats)).join('');
}

export function summaryPages(setup, counts, { onlyMismatched = false, cats = CATS } = {}) {
  const sum = summarize(setup, counts, cats);
  const rooms = onlyMismatched ? sum.rooms.filter((r) => r.mismatch || r.conflicts.length) : sum.rooms;
  const totals = (name, t) => `<tr><td>${name}</td><td>${t.seats}</td><td>${t.sent}</td><td>${t.returned}</td><td>${t.present}</td><td>${t.used}</td><td>${t.unaccounted}</td><td>${t.incomplete}</td></tr>`;
  return `<article>${head(setup, onlyMismatched ? 'Mismatched rooms' : 'Summary of all rooms')}${only(setup, cats)}
    ${sum.conflicts ? `<p class="flag">WARNING: ${sum.conflicts} ${sum.conflicts === 1 ? 'count is' : 'counts are'} still in conflict. The newest value is shown until the control room chooses.</p>` : ''}
    ${sum.total.incomplete ? `<p class="flag">Not final: ${sum.total.incomplete} room and category ${sum.total.incomplete === 1 ? 'entry is' : 'entries are'} incomplete.</p>` : ''}
    <h2>Totals${onlyMismatched ? ` for all rooms${cats === CATS ? '' : ' of this exam'}` : ''}</h2>
    <table><thead><tr><th>Category</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th><th>Incomplete</th></tr></thead>
    <tbody>${cats.map((c) => totals(CAT_NAME[c], sum.byCat[c])).join('')}${totals('<b>All</b>', sum.total)}</tbody></table>
    <p><small>Unaccounted adds the size of every room's difference, so +2 in one room does not hide −2 in another.</small></p>
    <h2>${onlyMismatched ? 'Rooms with a mismatch or conflict' : 'Rooms'}</h2>
    ${rooms.length ? `<table class="byroom"><thead><tr><th>Room</th><th>Category</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th><th>Notes and conflicts</th></tr></thead>
    ${rooms.map((r) => `<tbody>${r.rows.map((x, i) => `<tr class="${x.unaccounted || x.conflict ? 'hot' : ''}"><td>${i ? '' : esc(r.name)}</td><td>${CAT_NAME[x.cat]}</td><td>${n(x.seats)}</td><td>${n(x.sent)}</td><td>${n(x.returned)}</td><td>${n(x.present)}</td><td>${n(x.used)}</td><td>${s(x.unaccounted)}</td><td>${i ? '' : [clashText(r), ...r.notes.map((y) => `${esc(y.t)} (${esc(y.by)})`)].filter(Boolean).join('<br>')}</td></tr>`).join('')}</tbody>`).join('')}
    </table>` : '<p>None.</p>'}
    ${signs(['Prepared by', 'Checked by', 'Academic team'])}</article>`;
}

// One page for the academic team: attendance, papers, scripts and problems.
export function finalPage(setup, counts, help, helpKnown = true) {
  const f = finalReport(setup, counts, help), l = reportLines(f), list = (a, none) => (a.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${none}</p>`);
  const row = (x) => `<tr><td>${x.name}</td><td>${x.seats}</td><td>${x.present}</td><td>${n(x.absent)}${x.partial && x.absent !== null ? '*' : ''}</td><td>${x.rate === null ? '' : `${x.rate}%${x.partial ? '*' : ''}`}</td><td>${x.used}</td><td>${x.unaccounted}</td><td>${x.scripts}</td></tr>`;
  return `<article class="final">${head(setup, 'Final report')}<h1>${f.total.present} students present</h1><p>${esc(day(setup.event.date, 'en'))}, ${f.rooms} rooms</p>
    ${f.left.length ? `<p class="flag">NOT FINAL: ${f.left.join(', ')}.</p>` : ''}
    <table><thead><tr><th>Category</th><th>Seats</th><th>Present</th><th>Absent</th><th>Attendance</th><th>Papers used</th><th>Papers unaccounted</th><th>Scripts received</th></tr></thead><tbody>${f.cats.map(row).join('')}${row({ ...f.total, name: '<b>All</b>' })}</tbody></table>
    ${f.total.partial ? '<p><small>* Only from rooms where both Seats and Present are filled in.</small></p>' : ''}
    <h2>Question papers that do not match</h2>${list(l.papers, 'None found.')}<h2>Answer scripts that do not match</h2>${list(l.scripts, 'None found.')}
    <h2>Help requests</h2>${helpKnown ? list(l.help, 'None.') : '<p>Not known. This device could not read them.</p>'}
    ${f.notes.length ? `<h2>Notes from the rooms</h2>${list(f.notes.map((x) => `Room ${x.room}: ${x.t} (${x.by})`))}` : ''}
    ${signs(['Prepared by', 'Checked by', 'Academic team'])}</article>`;
}

// Answer scripts handed to the control room, compared with the students the volunteers counted.
export function checkPages(setup, counts, cats = CATS) {
  const units = checkIns(setup, counts).filter((u) => u.rows.some((x) => cats.includes(x.cat))).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)), num = (...st) => units.filter((u) => st.includes(u.state)).length;
  return `<article>${head(setup, 'Handover: answer scripts')}${only(setup, cats)}
    <p><b>${num('ok')}</b> match, <b>${num('bad')}</b> do not match, <b>${num('part', 'novol')}</b> not finished, <b>${num('waiting')}</b> not received.</p>
    <table class="byroom"><thead><tr><th>Room</th><th>Category</th><th>Present (volunteer)</th><th>Scripts received</th><th>Difference</th><th>Result</th><th>Brought by</th><th>Received by</th></tr></thead>
    ${units.map((u) => `<tbody>${u.rows.map((x, i) => `<tr class="${u.state === 'bad' ? 'hot' : ''}"><td>${i ? '' : esc(u.room.name)}</td><td>${CAT_NAME[x.cat]}</td><td>${n(x.said)}</td><td>${n(x.got)}</td><td>${s(x.diff)}</td><td>${i ? '' : CHECK_STATE[u.state]}</td><td>${esc(x.broughtBy)}</td><td>${i ? '' : `${esc(u.receivers.join(', '))}${u.at ? `<br><small>${stamp(u.at)}</small>` : ''}`}</td></tr>`).join('')}</tbody>`).join('')}</table>
    ${signs(['Counted by', 'Checked by', 'Academic team'])}</article>`;
}

// The winners of one category, prize by prize. Names come from the student list. Without the list, or without
// internet, only usernames are printed.
function winnersTable(m, get) {
  const all = new Map(m.winners.map((w) => [w, get?.(m.cat, w.name) || {}])), named = [...all.values()].some((x) => x.who || x.state === 'none');
  const note = (x) => (x.state === 'ok' ? '' : `<small>Check: ${x.state === 'other' ? `this username is in ${CAT_NAME[x.cat]}` : x.state === 'none' ? 'not in the student list' : 'the name could not be loaded'}</small>`);
  const cols = named ? ['', 'Username', 'Name', 'Class', 'District', 'Mark'] : ['', 'Username', 'Mark'];
  return `<table class="win${named ? ' named' : ''}"><thead><tr class="what"><th colspan="${cols.length}">${m.name}: winners</th></tr><tr>${cols.map((x) => `<th>${x}</th>`).join('')}</tr></thead>${prizeList(m).filter((p) => p.list.length).map((p) => `<tbody><tr class="prize"><th colspan="${cols.length}">${p.name} <span>${p.list.length}</span></th></tr>${p.list.map((w, i) => { const x = all.get(w), { who } = x; return `<tr><td>${i + 1}</td><td><b>${esc(w.name)}</b></td>${named ? `<td>${esc(who?.n || '')}${note(x)}</td><td>${esc(classOf(who) || '–')}</td><td>${esc(who?.d || '–')}</td>` : ''}<td>${markText(w)}</td></tr>`; }).join('')}</tbody>`).join('')}</table>`;
}
function marksTable(m) {
  const line = (name, list, total) => `<tr><td>${name}</td>${list.map((v) => `<td>${n(v)}</td>`).join('')}<td><b>${n(total)}</b></td></tr>`;
  return `<table class="nums"><thead><tr><th>Mark</th>${MARKS.map((i) => `<th>${i}</th>`).join('')}<th>Total</th></tr></thead><tbody>${line('First check', m.first, m.firstTotal)}${line('After second check', m.second, m.secondTotal)}${line('After rough check', m.final, m.finalTotal)}${arrowRows(m).map((x) => line(x.name, x.list, null)).join('')}</tbody></table>`;
}

// Script checking for one category, without the winners.
export function marksPage(setup, counts, cat) {
  const m = marking(setup, counts, cat);
  return `<article>${head(setup, 'Script checking')}<h1>${CAT_NAME[cat]}</h1><p>Scripts received in Handover: <b>${m.received ?? 'not entered'}</b>. Cutmark: <b>${m.cut ?? 'not set'}</b>.${m.sent === null ? '' : ` Sent to the second check: <b>${m.sent}</b>.`}</p>
    ${markProblems(m).map((x) => `<p class="flag">Check again: ${esc(x)}.</p>`).join('')}${marksTable(m)}${signs(['Counted by', 'Checked by', 'Academic team'])}</article>`;
}

const band = (title, state, ok) => `<div class="band"><h1>${title}</h1><b class="${ok ? 'yes' : ''}">${state}</b></div>`;
const facts = (list) => `<div class="facts">${list.map(([name, v]) => `<div><b>${v ?? '–'}</b>${name}</div>`).join('')}</div>`;
const leftBox = (title, list) => (list.length ? `<div class="left"><b>${title}</b><ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
const categoryResult = (setup, m, get) => `<article class="result r-${m.cat}">${head(setup, 'Results')}${band(m.name, m.isFinal ? 'FINAL' : 'NOT FINAL', m.isFinal)}
    ${leftBox('Still to do', m.left)}${facts([['Present', m.present], ['Scripts', m.received], ['Cutmark', m.cut], ['Second check', m.sent], ['Winners', m.winners.length]])}
    ${leftBox('Note', m.notes)}${m.winners.length ? winnersTable(m, get) : '<h2>Winners</h2><p>None entered.</p>'}<div class="keep"><h2>Script checking</h2>${marksTable(m)}</div>${signs(['Counted by', 'Checked by', 'Academic team'])}</article>`;
// Results of one category, as soon as it is finished.
export const resultPage = (setup, counts, cat, get = null) => { const m = results(setup, counts).cats.find((x) => x.cat === cat); return m ? categoryResult(setup, m, get) : marksPage(setup, counts, cat); };
// Results of all categories: one page that compares them, then the page of each category.
export function resultPages(setup, counts, get = null) {
  const r = results(setup, counts), sum = (f) => (r.cats.some((m) => f(m) === null) ? null : r.cats.reduce((a, m) => a + f(m), 0)), ready = r.cats.filter((m) => m.isFinal).length;
  const prizes = prizeList({ winners: [] });
  return `<article class="result">${head(setup, 'Results report')}${band('All categories', r.isFinal ? 'FINAL' : `${ready} of ${r.cats.length} final`, r.isFinal)}
    ${facts([['Present', sum((m) => m.present)], ['Scripts', sum((m) => m.received)], ['Second check', sum((m) => m.sent)], ['Winners', sum((m) => m.winners.length)]])}
    <table class="nums"><thead><tr><th>Category</th><th>Present</th><th>Scripts</th><th>Cutmark</th><th>Second check</th>${prizes.map((p) => `<th>${p.name}</th>`).join('')}<th>All winners</th><th>Result</th></tr></thead><tbody>
    ${r.cats.map((m) => `<tr><td><b>${m.name}</b></td><td>${n(m.present)}</td><td>${n(m.received)}</td><td>${n(m.cut)}</td><td>${n(m.sent)}</td>${prizeList(m).map((p) => `<td>${p.list.length}</td>`).join('')}<td><b>${m.winners.length}</b></td><td>${m.isFinal ? '<b>Final</b>' : 'Not final'}</td></tr>`).join('')}</tbody></table>
    ${leftBox('Still to do', r.left)}${leftBox('Note', r.cats.flatMap((m) => m.notes.map((x) => `${m.name}: ${x}`)))}${signs(['Prepared by', 'Checked by', 'Academic team'])}</article>${r.cats.filter((m) => m.state !== 'none').map((m) => categoryResult(setup, m, get)).join('')}`;
}

export function printPages(html) {
  document.querySelector('#print').innerHTML = html;
  // Wait for the logo, but never let it hold up printing.
  const logos = [...document.querySelectorAll('#print img')].map((i) => i.decode().catch(() => {}));
  Promise.race([Promise.all(logos), new Promise((r) => setTimeout(r, 1500))]).then(() => window.print());
}
