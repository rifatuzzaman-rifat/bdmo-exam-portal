// Builds print pages. "Save as PDF" in the phone or computer print screen makes the PDF.
import { CATS, CAT_NAME, FIELD_NAME, summarize, checkIns, CHECK_STATE, ROUND_NAME, rollsLabel, esc, stamp } from './core.js';

const n = (v) => (v === null ? '' : v);
const s = (v) => (v === null ? '' : v > 0 ? `+${v}` : v);
const head = (setup, title) => `<header><img src="logo.png" alt=""><div><b>${esc(setup.event.name)}</b><br>${esc(setup.event.venue)}<br>${esc(setup.event.date)}</div><div class="r"><b>${title}</b><br>Printed ${stamp(Date.now())}</div></header>
`;
const clashText = (r) => r.conflicts.map((c) => `${CAT_NAME[c.cat]} ${FIELD_NAME[c.field]}: ${c.heads.map((h) => `${h.v ?? 'blank'} (${esc(h.by)}, ${stamp(h.at)})`).join(' or ')}`).join('<br>');
const signs = (names) => `<div class="signs">${names.map((x) => `<div><span></span>${x}<br><small>Name, signature, time</small></div>`).join('')}</div>`;

const off = (d) => (d ? ` <b>(${s(d)})</b>` : ''); // difference from the volunteer's number

function sheet(setup, r, unsent, checks) {
  return `<article>${head(setup, 'Room sheet')}<h1>Room ${esc(r.name)}</h1><p>${esc(r.where)}</p>
    ${r.conflicts.length ? `<p class="flag">UNRESOLVED COUNTS. The newest value is shown.<br>${clashText(r)}</p>` : ''}
    ${unsent ? '<p class="flag">These counts had not reached the control room when this was printed.</p>' : ''}
    <table class="tall"><thead><tr><th>Category</th><th>Rolls</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th></tr></thead>
    <tbody>${r.rows.map((x) => `<tr><td>${CAT_NAME[x.cat]}</td><td>${esc(rollsLabel(r.cats[x.cat]?.rolls))}</td><td>${n(x.seats)}</td><td>${n(x.sent)}</td><td>${n(x.returned)}</td><td>${n(x.present)}</td><td>${n(x.used)}</td><td>${s(x.unaccounted)}</td></tr>`).join('')}</tbody></table>
    <p><small>Used = Sent − Returned. Unaccounted = Sent − Returned − Present.</small></p>
    <h2>Handover to the control room</h2><table><thead><tr><th>Category</th><th>Papers</th><th>Received</th><th>Brought by</th><th>Received by</th></tr></thead><tbody>
    ${checks.filter((u) => u.room.id === r.id).flatMap((u) => u.rows.map((x) => `<tr><td>${CAT_NAME[x.cat]}</td><td>${ROUND_NAME[u.round]}</td><td>${n(x.got)}${off(x.diff)}</td><td>${esc(x.broughtBy)}</td><td>${esc(u.receivers.join(', '))}</td></tr>`)).join('')}</tbody></table>
    <h2>Notes</h2>${r.notes.map((x) => `<p>${esc(x.t)} <small>(${esc(x.by)}, ${stamp(x.at)})</small></p>`).join('') || '<div class="lines"></div>'}
    ${signs(['Room invigilator', 'Volunteer', 'Control room'])}</article>`;
}

export function roomSheets(setup, counts, ids, isUnsent = () => false) {
  const checks = checkIns(setup, counts);
  return summarize(setup, counts).rooms.filter((r) => !ids || ids.includes(r.id)).map((r) => sheet(setup, r, isUnsent(r.id), checks)).join('');
}

export function summaryPages(setup, counts, { onlyMismatched = false } = {}) {
  const sum = summarize(setup, counts);
  const rooms = onlyMismatched ? sum.rooms.filter((r) => r.mismatch || r.conflicts.length) : sum.rooms;
  const totals = (name, t) => `<tr><td>${name}</td><td>${t.seats}</td><td>${t.sent}</td><td>${t.returned}</td><td>${t.present}</td><td>${t.used}</td><td>${t.unaccounted}</td><td>${t.incomplete}</td></tr>`;
  return `<article>${head(setup, onlyMismatched ? 'Mismatched rooms' : 'Summary of all rooms')}
    ${sum.conflicts ? `<p class="flag">WARNING: ${sum.conflicts} ${sum.conflicts === 1 ? 'count is' : 'counts are'} still in conflict. The newest value is shown until the control room chooses.</p>` : ''}
    ${sum.total.incomplete ? `<p class="flag">Not final: ${sum.total.incomplete} room and category ${sum.total.incomplete === 1 ? 'entry is' : 'entries are'} incomplete.</p>` : ''}
    <h2>Totals${onlyMismatched ? ' for all rooms' : ''}</h2>
    <table><thead><tr><th>Category</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th><th>Incomplete</th></tr></thead>
    <tbody>${CATS.map((c) => totals(CAT_NAME[c], sum.byCat[c])).join('')}${totals('<b>All</b>', sum.total)}</tbody></table>
    <p><small>Unaccounted adds the size of every room's difference, so +2 in one room does not hide −2 in another.</small></p>
    <h2>${onlyMismatched ? 'Rooms with a mismatch or conflict' : 'Rooms'}</h2>
    ${rooms.length ? `<table><thead><tr><th>Room</th><th>Category</th><th>Seats</th><th>Sent</th><th>Returned</th><th>Present</th><th>Used</th><th>Unaccounted</th><th>Notes and conflicts</th></tr></thead><tbody>
    ${rooms.map((r) => r.rows.map((x, i) => `<tr class="${x.unaccounted || x.conflict ? 'hot' : ''}"><td>${i ? '' : esc(r.name)}</td><td>${CAT_NAME[x.cat]}</td><td>${n(x.seats)}</td><td>${n(x.sent)}</td><td>${n(x.returned)}</td><td>${n(x.present)}</td><td>${n(x.used)}</td><td>${s(x.unaccounted)}</td><td>${i ? '' : [clashText(r), ...r.notes.map((y) => `${esc(y.t)} (${esc(y.by)})`)].filter(Boolean).join('<br>')}</td></tr>`).join('')).join('')}
    </tbody></table>` : '<p>None.</p>'}
    ${signs(['Prepared by', 'Checked by', 'Academic team'])}</article>`;
}

// Papers handed to the control room, compared with the volunteers.
export function checkPages(setup, counts) {
  const all = checkIns(setup, counts);
  return Object.keys(ROUND_NAME).map((round) => {
    const units = all.filter((u) => u.round === round).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)), num = (...st) => units.filter((u) => st.includes(u.state)).length;
    const said = round === 'unused' ? 'Returned' : 'Present';
    return `<article>${head(setup, `Handover: ${ROUND_NAME[round].toLowerCase()}`)}
      <p><b>${num('ok')}</b> match, <b>${num('bad')}</b> do not match, <b>${num('part', 'novol')}</b> not finished, <b>${num('waiting')}</b> not received.</p>
      <table><thead><tr><th>Room</th><th>Category</th><th>${said} (volunteer)</th><th>Received</th><th>Difference</th><th>Result</th><th>Brought by</th><th>Received by</th></tr></thead><tbody>
      ${units.map((u) => u.rows.map((x, i) => `<tr class="${u.state === 'bad' ? 'hot' : ''}"><td>${i ? '' : esc(u.room.name)}</td><td>${CAT_NAME[x.cat]}</td><td>${n(x.said)}</td><td>${n(x.got)}</td><td>${s(x.diff)}</td><td>${i ? '' : CHECK_STATE[u.state]}</td><td>${esc(x.broughtBy)}</td><td>${i ? '' : `${esc(u.receivers.join(', '))}${u.at ? `<br><small>${stamp(u.at)}</small>` : ''}`}</td></tr>`).join('')).join('')}</tbody></table>
      ${signs(['Counted by', 'Checked by', 'Academic team'])}</article>`;
  }).join('');
}

export function printPages(html) {
  document.querySelector('#print').innerHTML = html;
  // Wait for the logo, but never let it hold up printing.
  const logos = [...document.querySelectorAll('#print img')].map((i) => i.decode().catch(() => {}));
  Promise.race([Promise.all(logos), new Promise((r) => setTimeout(r, 1500))]).then(() => window.print());
}
