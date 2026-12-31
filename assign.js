// The control room decides who counts in which room. One volunteer for each room, any number of rooms for each volunteer.
import { finds, esc, stamp } from './core.js';
import { paint } from './room-editor.js';
import { shortId } from './approve.js';
import { examShown, examChips, timesOf } from './exams.js';

export function assignDesk(el, store) {
  let error = '', busy = null, query = '';
  const roomName = (id) => store.setup.rooms.find((r) => r.id === id)?.name || id;
  // Two people can have the same name, and then the number on their request tells them apart.
  const nameOf = (p, all) => `${p.name || 'Unknown'}${all.filter((x) => x.name === p.name).length > 1 ? ` (${shortId(p.id)})` : ''}`;
  function draw() {
    if (store.assignState !== 'on') {
      paint(el, `<div class="card"><h2>Assign rooms</h2><p class="${store.assignState === 'rules' ? 'banner warn' : store.configured && navigator.onLine ? 'quiet wait' : 'quiet'}">${store.assignState === 'rules' ? 'To turn this on, publish the newest security rules in Firebase. It starts within a minute. Until then every volunteer can change every room.' : store.configured ? 'Loading. This needs internet.' : 'This needs the live connection to Firebase.'}</p></div>`);
      return;
    }
    const people = store.volunteers, rooms = store.setup.rooms, off = busy ? 'disabled' : '';
    const of = (id) => rooms.filter((r) => store.holder(r.id)?.uid === id);
    // Assignments belong to the room, so one volunteer has it for every exam in that room.
    const ex = examShown(store), whole = ex.v === 'all', inExam = (r) => whole || ex.cats.some((c) => r.cats[c]);
    const here = rooms.filter(inExam), empty = here.filter((r) => !store.holder(r.id)), elsewhere = rooms.filter((r) => !inExam(r) && !store.holder(r.id)).length;
    const list = (query.trim() ? rooms : here).filter((r) => finds([r.name, r.where, store.holder(r.id)?.name || ''], query));
    // A room that left the seat plan can still be somebody's. It must be possible to take it back.
    const stray = store.strayRooms;
    const free = people.filter((p) => !of(p.id).some(inExam));
    paint(el, `<div class="card"><div class="cardhead"><h2>Assign rooms</h2><span class="pill ${empty.length ? 'warn' : 'ok'}" data-live="assigned">${here.length - empty.length} of ${here.length} assigned</span></div>
      ${examChips(ex)}${elsewhere ? `<p class="banner warn">${elsewhere} ${elsewhere === 1 ? 'room' : 'rooms'} of the other exam ${elsewhere === 1 ? 'has' : 'have'} nobody yet.</p>` : ''}
      <p class="quiet">Only the assigned volunteer can change a room. Other volunteers can only look at it. The control room can work in every room. The volunteer gets a message when a room is assigned or removed.</p>
      ${people.length ? '' : '<p class="banner warn">No volunteer is approved yet. They must sign in first.</p>'}${error ? `<p class="banner bad">${esc(error)}</p>` : ''}
      <input type="search" data-keep="assign.search" data-assign-search placeholder="Room, floor or volunteer" aria-label="Search rooms to assign" value="${esc(query)}">
      <ul class="assign">${list.map((r) => {
        const h = store.holder(r.id), gone = h && !people.some((p) => p.id === h.uid);
        return `<li class="${h ? '' : 'none'}"><label><span><b>${esc(r.name)}</b> <small>${[r.where, ex.list.length > 1 ? timesOf(ex.list, Object.keys(r.cats)) : ''].filter(Boolean).map(esc).join(', ')}</small></span><select data-assign="${esc(r.id)}" aria-label="Volunteer for room ${esc(r.name)}" ${off}>
          <option value="">Nobody</option>${gone ? `<option value="${esc(h.uid)}" selected>${esc(h.name)} (not signed in)</option>` : ''}
          ${people.map((p) => { const n = of(p.id).length; return `<option value="${esc(p.id)}" ${h?.uid === p.id ? 'selected' : ''}>${esc(nameOf(p, people))}${n && h?.uid !== p.id ? `, ${n} ${n === 1 ? 'room' : 'rooms'}` : ''}</option>`; }).join('')}</select></label>
          ${busy?.has(r.id) ? '<small class="wait">Saving…</small>' : h ? `<small>By ${esc(h.by || 'Control room')}, ${stamp(h.at).slice(5)}</small>` : ''}</li>`;
      }).join('') || '<li>No room matches.</li>'}</ul></div>
      <div class="card"><div class="cardhead"><h2>Volunteers</h2>${free.length ? `<span class="pill warn">${free.length} without a room${whole ? '' : ' in this exam'}</span>` : ''}</div>
        <ul class="people plain">${people.map((p) => { const mine = of(p.id); return `<li><b>${esc(nameOf(p, people))}</b><span class="row">${mine.map((r) => `<button data-unassign="${esc(r.id)}" aria-label="Remove room ${esc(r.name)} from ${esc(p.name)}" data-in="${esc(p.id)} ${esc(r.id)}" ${off} ${busy?.has(r.id) ? 'aria-busy="true"' : ''}>${esc(r.name)} ✕</button>`).join('') || '<span class="pill">No room</span>'}</span></li>`; }).join('') || '<li>Nobody yet.</li>'}</ul>
        ${stray.length ? `<div class="banner warn"><p><b>Still assigned, but not in the seat plan now.</b> Remove these, so the volunteers do not look for them.</p><div class="row">${stray.map((id) => `<button data-unassign="${esc(id)}" ${off}>${esc(id)}, ${esc(store.holder(id).name)} ✕</button>`).join('')}</div></div>` : ''}
        ${here.length - empty.length ? `<button data-unassign-all ${off}>Remove all assignments${whole ? '' : ' of this exam'}</button>` : ''}</div>`);
  }
  async function run(list) {
    busy = new Set(list.map(([id]) => id)); error = ''; draw();
    try { for (const [id, p] of list) { await store.assign(id, p); busy.delete(id); draw(); } } catch (x) { error = x.message; }
    busy = null; draw();
  }
  el.addEventListener('input', (e) => { if ('assignSearch' in e.target.dataset) { query = e.target.value; draw(); } });
  el.addEventListener('change', async (e) => {
    const id = e.target.dataset.assign;
    if (!id) return;
    const h = store.holder(id), p = store.volunteers.find((x) => x.id === e.target.value) || null;
    if (h && !confirm(p ? `Move room ${roomName(id)} from ${h.name} to ${p.name}?` : `Remove room ${roomName(id)} from ${h.name}?`)) { e.target.value = h.uid; return; }
    await run([[id, p]]);
    [...el.querySelectorAll('[data-assign]')].find((x) => x.dataset.assign === id)?.focus({ preventScroll: true });
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = b.dataset.unassign;
    if (id && confirm(`Remove room ${roomName(id)} from ${store.holder(id)?.name}?`)) run([[id, null]]);
    if ('unassignAll' in b.dataset) {
      const ex = examShown(store), list = store.setup.rooms.filter((r) => store.holder(r.id) && (ex.v === 'all' || ex.cats.some((c) => r.cats[c])));
      if (confirm(`Remove the volunteers from ${list.length} ${list.length === 1 ? 'room' : 'rooms'}${ex.v === 'all' ? '' : ' of this exam'}? They can then only look at ${list.length === 1 ? 'it' : 'them'}.`)) run(list.map((r) => [r.id, null]));
    }
  });
  return draw;
}

// On the volunteer's phone: what changed since they last pressed OK, and counts that can no longer be sent.
let buzzed = '';
export function roomNews(store) {
  if (!store.open || !store.limited) return '';
  const { added, removed } = store.roomNews, names = (ids) => ids.map((id) => esc(store.setup.rooms.find((r) => r.id === id)?.name || id).replaceAll(' ', '\u00a0')).join(', ');
  const key = JSON.stringify([added, removed]), stuck = store.blocked(), lost = store.lostRooms;
  if (key !== buzzed) { buzzed = key; if (added.length + removed.length && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.([300, 120, 300]); }
  return `${added.length + removed.length ? `<div class="banner message" role="alert">${added.length ? `<p><b>Assigned to you: ${added.length === 1 ? 'Room' : 'Rooms'} ${names(added)}</b></p>` : ''}${removed.length ? `<p><b>Not yours any more: ${removed.length === 1 ? 'Room' : 'Rooms'} ${names(removed)}</b></p>` : ''}<button data-roomsok>OK, I have read it</button></div>` : ''}
    ${lost.length ? `<p class="banner bad"><b>Assigned to you, but not in the seat plan on this phone: ${names(lost)}.</b> Reload this page with internet. If it stays, tell the control room.</p>` : ''}
    ${stuck.length ? `<p class="banner warn"><b>Not sent: ${stuck.length === 1 ? 'Room' : 'Rooms'} ${names(stuck)}.</b> The counts are safe on this phone, but the room is not assigned to you now. Tell the control room. They can assign it to you again, or open the file you send them.</p>` : ''}`;
}
