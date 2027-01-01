// Pieces both staff pages share: the room editor, status line, sign-in card and file helpers.
import { shortId } from './approve.js';
import { roomNews } from './assign.js';
import { examToCount, examChips, chooseExam, catsShown, timesOf } from './exams.js';
import { compare, appear } from './motion.js';
import { dhakaNow, finds, roomHasData, conflictsIn, allRooms, CAT_NAME, catMark, FIELDS, FIELD_NAME, MAX_COUNT, calcRow, roomCats, isConflict, notesOf, rollsLabel, esc, stamp, toLatinDigits } from './core.js';

export const $ = (s, root = document) => root.querySelector(s);
export const signed = (n) => (n === null ? '—' : n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const shown = (n) => (n === null ? '—' : String(n));
export const timeOf = (ms) => stamp(ms).slice(11);

// report.html?at=10:25 and admin.html?at=10:25 behave as at that time on exam day, for training.
const testAt = /^([01]\d|2[0-3]):[0-5]\d$/.exec(new URLSearchParams(location.search).get('at') || '')?.[0];
export const examNow = (setup) => (testAt ? { date: setup.event.date, at: +testAt.slice(0, 2) * 60 + +testAt.slice(3) } : dhakaNow());

// Redrawing while a finger is down would swallow the tap, so wait until it lifts.
let down = false, waiting = null;
const lift = () => setTimeout(() => { down = false; const f = waiting; waiting = null; f?.(); }, 60);
addEventListener('pointerdown', () => { down = true; }, true);
addEventListener('pointerup', lift, true);
addEventListener('pointercancel', lift, true);
export function redraw(f) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    const run = () => { queued = false; f(); };
    if (down) { const prev = waiting; waiting = () => { prev?.(); run(); }; } else requestAnimationFrame(run);
  };
}

// Replaces a section but keeps what the person is typing, and where.
const typed = (a) => !('defaultValue' in a) || a.value !== a.defaultValue;
const painted = new WeakMap();
export function paint(el, html, force = false) {
  // Leaving an unchanged section alone keeps open date and time pickers open.
  if (!force && painted.get(el) === html && el.innerHTML) return;
  const settle = painted.get(el) ? compare(el) : null; // the first drawing is not news
  painted.set(el, html);
  const a = document.activeElement, keep = el.contains(a) && a.dataset.keep;
  // Only what the person typed is kept. A box they merely stand in takes the new number.
  const value = keep && 'value' in a && typed(a) ? a.value : null;
  let sel = null;
  try { sel = keep ? [a.selectionStart, a.selectionEnd] : null; } catch { /* not a text box */ }
  // A file box must survive a redraw, or a file picked while live counts arrive is lost.
  const files = [...el.querySelectorAll('input[type=file]')];
  const open = [...el.querySelectorAll('details')].map((d) => d.open);
  el.innerHTML = html;
  el.querySelectorAll('details').forEach((d, i) => { d.open = !!open[i]; });
  for (const n of el.querySelectorAll('input[type=file]')) {
    const old = files.find((f) => Object.keys(f.dataset).join() === Object.keys(n.dataset).join());
    if (old) n.replaceWith(old);
  }
  settle?.();
  if (!keep) return;
  const n = el.querySelector(`[data-keep="${CSS.escape(keep)}"]`);
  if (!n) return;
  n.focus({ preventScroll: true });
  if (value !== null) n.value = value;
  try { if (sel?.[0] !== null) n.setSelectionRange(...sel); } catch { /* not a text box */ }
}

// Counts can be read but not changed while the superadmin has them locked.
export const freeze = (el, on, what) => el.querySelectorAll(what).forEach((x) => { x.disabled = on; });

export function roomEditor(el, store, { control = false } = {}) {
  let id = null, shownId = null, shownExam = null, focusSeen = null, noteDraft = '';
  // A note that is typed but not added yet survives closing the page.
  const draftKey = () => `bdmo.note.${id}`;
  const keepDraft = () => { try { if (noteDraft) localStorage.setItem(draftKey(), noteDraft); else localStorage.removeItem(draftKey()); } catch { /* storage full or blocked */ } };
  const seenOf = (key) => (store.room(id).f[key]?.h || []).map((h) => h.id);
  const who = (h) => `${esc(h.by || 'Unknown')}, ${timeOf(h.at)}`;

  function fieldHtml(room, row, f) {
    const key = `${row.cat}.${f}`, reg = room.f[key], v = row[f];
    if (isConflict(reg)) {
      const heads = [...reg.h].sort((a, b) => a.at - b.at);
      return `<div class="field clash"><span class="name">${FIELD_NAME[f]}</span><div>
        <p><b>Two different counts</b></p>
        ${heads.map((h) => control
          ? `<button class="pick" data-pick="${key}" data-v="${h.v ?? ''}">Use ${h.v ?? 'blank'} <small>${who(h)}</small></button>`
          : `<p>${h.v ?? 'blank'} <small>${who(h)}</small></p>`).join('')}
        ${control ? `<label class="other">Other number <input inputmode="numeric" maxlength="4" data-num="${key}" data-keep="${key}"></label>` : '<p class="quiet">Recount if you can and tell the control room which number is right. They will choose it.</p>'}
      </div></div>`;
    }
    return `<div class="field"><span class="name">${FIELD_NAME[f]}</span>
      <div class="step"><button data-step="-1" data-key="${key}" aria-label="${CAT_NAME[row.cat]} ${FIELD_NAME[f]} minus one">−</button>
      <input inputmode="numeric" maxlength="4" value="${v ?? ''}" placeholder="–" data-num="${key}" data-keep="${key}" aria-label="${CAT_NAME[row.cat]} ${FIELD_NAME[f]}">
      <button data-step="1" data-key="${key}" aria-label="${CAT_NAME[row.cat]} ${FIELD_NAME[f]} plus one">+</button></div></div>`;
  }

  function draw(force = false) {
    if (!id) { paint(el, '', true); shownId = null; return; }
    const plan = store.setup.rooms.find((r) => r.id === id) || { id, name: id, where: 'Not in the seat plan', cats: {} };
    const room = store.room(id), all = roomCats(plan, room), notes = notesOf(room), ex = examToCount(store), now = catsShown(ex, all);
    // The other exam's categories wait behind the chips. Two different counts always show, or nobody would find them.
    const clash = conflictsIn(room).map((x) => x.cat), cats = all.filter((c) => now.includes(c) || clash.includes(c));
    if (shownId === id && shownExam !== null && shownExam !== ex.v && el.contains(document.activeElement)) saveTyped(); // the next exam started while somebody typed
    shownExam = ex.v;
    const list = ex.list.filter((s) => s.cats.some((c) => all.includes(c))), other = all.length > now.length && ex.v !== 'all';
    const mine = store.canEdit(id), holder = store.holder(id);
    const state = !store.configured ? '' : store.isUnsent(id) ? `<span class="pill warn" data-live="${esc(id)}.sent">Not sent yet</span>` : Object.keys(room.f).length || notes.length ? `<span class="pill ok" data-live="${esc(id)}.sent">Sent</span>` : '';
    paint(el, `<div class="roomhead"><div><h2>Room ${esc(plan.name)}</h2><p class="quiet">${esc(plan.where)}</p></div>${state}<button data-close>Close</button></div>
      ${mine ? '' : `<p class="banner"><b>You can only look at this room.</b> ${holder ? `It is assigned to ${esc(holder.name)}.` : 'It is not assigned to anyone.'} The control room can assign it to you.</p>`}
      ${store.unseen(id) ? '<p class="banner warn">You are offline. If somebody has already counted here, you cannot see it yet.</p>' : ''}
      ${ex.list.length > 1 && (list.length > 1 || other) ? examChips({ ...ex, list: list.length > 1 ? list : ex.list }) : ''}
      ${all.length ? cats.length ? '' : '<p class="banner">No category sits in this room in this exam. Choose the other exam above to see it.</p>' : '<p class="banner warn">The seat plan has no category in this room.</p>'}
      ${cats.map((c) => {
        const row = calcRow(plan.cats[c], room, c), u = row.unaccounted;
        return `<div class="card catcard c-${c}"><h3>${catMark(c)}${CAT_NAME[c]} <small>Rolls ${esc(rollsLabel(plan.cats[c]?.rolls)) || 'not set'}</small></h3>
          ${FIELDS.map((f) => fieldHtml(room, row, f)).join('')}
          <div class="calc"><div><span>Used</span><b>${shown(row.used)}</b></div>
          <div class="${u === null ? '' : u ? 'bad' : 'ok'}"><span>Unaccounted</span><b>${signed(u)}</b></div></div>
          <p class="quiet">${u === null ? 'Fill in Sent, Returned and Present to check the papers.' : u > 0 ? `${u} used ${u === 1 ? 'paper has' : 'papers have'} no student. Recount returned papers and scripts.` : u < 0 ? `${-u} more ${u === -1 ? 'student' : 'students'} than used papers. Recount students and returned papers.` : 'Papers and students match.'}
          ${row.extra ? ` For information: ${Math.abs(row.extra)} ${row.extra > 0 ? 'more' : 'fewer'} papers sent than seats.` : ''}</p></div>`;
      }).join('')}
      <div class="card"><h3>Notes</h3>
        ${notes.map((n) => `<p class="note" data-in="${esc(n.t)}${n.at}">${esc(n.t)} <small>${who(n)}</small></p>`).join('')}
        <textarea rows="2" maxlength="500" data-note data-keep="note" placeholder="Example: 1 torn paper replaced. Do not write student names.">${esc(noteDraft)}</textarea>
        <button data-addnote>Add note</button></div>`, force);
    freeze(el, store.frozen || !mine, '[data-num], [data-key], [data-pick], [data-note], [data-addnote]');
    shownId = id;
  }

  const parse = (s) => {
    const x = toLatinDigits(s).trim();
    if (x === '') return null;
    return /^\d{1,4}$/.test(x) ? Math.min(+x, MAX_COUNT) : undefined;
  };
  el.addEventListener('focusin', (e) => { if (e.target.dataset.num) { focusSeen = focusSeen?.key === e.target.dataset.num ? focusSeen : { key: e.target.dataset.num, ids: seenOf(e.target.dataset.num) }; } });
  el.addEventListener('change', (e) => {
    const key = e.target.dataset.num;
    // Closing a room takes its boxes away, and a browser can report the last one as changed once more.
    // By then this is no room, or another one, and the number is saved already.
    if (!key || !id || shownId !== id) return;
    const v = parse(e.target.value), [cat, f] = key.split('.');
    const ids = focusSeen?.key === key ? focusSeen.ids : null;
    focusSeen = null;
    const clash = isConflict(store.room(id).f[key]);
    if (v === undefined || (clash && v === null)) { e.target.value = clash ? '' : e.target.defaultValue; return; }
    const plan = store.setup.rooms.find((r) => r.id === id);
    if (!clash && v === calcRow(plan?.cats[cat], store.room(id), cat)[f]) { e.target.value = v ?? ''; return; }
    store.setValue(id, key, v, clash ? seenOf(key) : ids);
    if (document.activeElement === e.target) focusSeen = { key, ids: seenOf(key) };
  });
  el.addEventListener('focusout', () => { focusSeen = null; });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.num) e.target.blur(); });
  el.addEventListener('input', (e) => { if ('note' in e.target.dataset) { noteDraft = e.target.value; keepDraft(); } });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    // iPhones leave the cursor in the box when a button is tapped, so save the typed number first.
    if (el.contains(document.activeElement) && document.activeElement.dataset.num) document.activeElement.blur();
    if ('exam' in b.dataset) { chooseExam(store, b.dataset.exam); draw(); return; }
    if (b.dataset.step) {
      const [cat, f] = b.dataset.key.split('.'), plan = store.setup.rooms.find((r) => r.id === id);
      const now = calcRow(plan?.cats[cat], store.room(id), cat)[f] ?? 0;
      if (isConflict(store.room(id).f[b.dataset.key])) return;
      store.setValue(id, b.dataset.key, Math.min(MAX_COUNT, Math.max(0, now + +b.dataset.step)));
      draw();
    } else if (b.dataset.pick) {
      store.setValue(id, b.dataset.pick, b.dataset.v === '' ? null : +b.dataset.v, seenOf(b.dataset.pick));
      draw();
    } else if ('addnote' in b.dataset) { const t = noteDraft; noteDraft = ''; store.addNote(id, t); keepDraft(); draw(); }
    else if ('close' in b.dataset) api.onClose?.();
  });
  const api = { open(x) { if (x !== id) { if (el.contains(document.activeElement)) saveTyped(); id = x; noteDraft = ''; try { if (id) noteDraft = localStorage.getItem(draftKey()) || ''; } catch { /* blocked */ } focusSeen = null; } draw(); }, draw, get id() { return id; }, onClose: null };
  return api;
}

// The list of rooms to choose from. Each one links to #room-id.
export function roomPicker(el, store) {
  let query = '';
  const doneOf = (r, cs) => cs.length && cs.every((c) => calcRow(r.cats[c], store.room(r.id), c).unaccounted !== null);
  function draw() {
    const rooms = allRooms(store.setup, store.counts).filter((r) => finds([r.name, r.where], query));
    const ex = examToCount(store), { list } = ex, catsOfRoom = (r) => roomCats(r, store.room(r.id)), inExam = (r) => ex.v === 'all' || !catsOfRoom(r).length || catsShown(ex, catsOfRoom(r)).length;
    const card = (r) => {
        // A room of the other exam shows its own categories and time, so nobody takes it for this one.
        const room = store.room(r.id), all = roomCats(r, room), now = catsShown(ex, all), cats = now.length ? now : all, h = store.holder(r.id);
        const started = now.length === all.length ? roomHasData(room) : cats.some((c) => FIELDS.some((f) => room.f[`${c}.${f}`]));
        const state = conflictsIn(room).length ? ['bad', 'Conflict'] : store.configured && store.isUnsent(r.id) ? ['warn', 'Not sent'] : doneOf(r, cats) ? ['ok', 'Filled in'] : started ? ['', 'Started'] : ['', ''];
        return `<a class="roombtn ${store.canEdit(r.id) ? '' : 'view'}" href="#${encodeURIComponent(r.id)}" ${store.limited && store.canEdit(r.id) ? `data-in="${esc(r.id)}"` : ''}><b>${esc(r.name)}</b><small>${esc(r.where)}</small>${list.length > 1 && cats.length ? `<small>${timesOf(list, cats)}</small>` : ''}<span class="marks">${cats.map((c) => `<span title="${CAT_NAME[c]}">${catMark(c)}${c}</span>`).join('')}</span>${h && !(store.limited && store.canEdit(r.id)) ? `<small>${esc(h.name)}</small>` : ''}${state[1] ? `<em class="${state[0]}" data-live="${esc(r.id)}">${state[1]}</em>` : ''}</a>`;
    };
    const search = `<input type="search" data-keep="search" data-search placeholder="Room number or floor" aria-label="Search rooms" value="${esc(query)}">`;
    if (store.limited) {
      const mine = allRooms(store.setup, store.counts).filter((r) => store.canEdit(r.id)), rest = rooms.filter((r) => !store.canEdit(r.id) && (query.trim() || inExam(r)));
      paint(el, `<h2>Your rooms</h2>${examChips(ex)}${mine.length ? `<div class="roomgrid">${mine.map(card).join('')}</div>` : '<p class="banner">No room is assigned to you yet. Keep this page open. A message comes when the control room assigns one.</p>'}
        <h2>Other rooms</h2><p class="quiet">You can look at these but not change them.</p>${search}<div class="roomgrid">${rest.map(card).join('') || '<p>No room matches.</p>'}</div>`);
      return;
    }
    // A search looks at every room, so a room of the other exam is never "missing".
    const here = query.trim() ? rooms : rooms.filter(inExam);
    paint(el, `<h2>Choose your room</h2>
      ${examChips(ex)}${search}
      <div class="roomgrid">${here.map(card).join('') || '<p>No room matches.</p>'}</div>`);
  }
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-exam]'); if (b) { chooseExam(store, b.dataset.exam); draw(); } });
  el.addEventListener('input', (e) => { if ('search' in e.target.dataset) { query = e.target.value; draw(); } });
  return draw;
}

// A number is saved when the cursor leaves its box. A phone that is locked or closed never gets there,
// so save it as soon as the page goes out of sight, or the room is closed with the Back button.
const saveBox = (a) => { if (a?.matches?.('[data-num], [data-ci], [data-ci-by], [data-mk]') && typed(a)) a.dispatchEvent(new Event('change', { bubbles: true })); };
export const saveTyped = () => saveBox(document.activeElement);
// Some browsers report no change for a box that was redrawn while somebody typed in it.
document.addEventListener('focusout', (e) => saveBox(e.target), true);
addEventListener('pagehide', saveTyped);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveTyped(); });

// The superadmin's message, until this person closes it. It buzzes once when it arrives.
let buzzed = null, messageRead = null;
function messageBanner(store) {
  const m = store.message;
  let read = messageRead;
  try { read ||= localStorage.getItem('bdmo.msgSeen'); } catch { /* blocked */ }
  if (!m || !store.open || read === m.id) return '';
  if (buzzed !== m.id) { buzzed = m.id; navigator.vibrate?.([300, 120, 300]); }
  return `<div class="banner message" role="alert"><p><b>${esc(m.text)}</b></p><p><small>${esc(m.by)}, ${timeOf(m.at)}</small></p><button data-seen="${esc(m.id)}">OK, I have read it</button></div>`;
}
document.addEventListener('click', (e) => {
  const id = e.target.closest?.('.banner.message') && e.target.dataset.seen; // the buttons that settle a conflict have their own data-seen
  if (e.target.dataset && 'roomsok' in e.target.dataset) current?.seenRooms();
  if (id) { messageRead = id; try { localStorage.setItem('bdmo.msgSeen', id); } catch { /* private mode */ } e.target.closest('.banner').remove(); }
});

let alerts = '', current = null;
export function drawStatus(store, more = '') {
  current = store;
  const n = store.unsent().length, stuck = store.blocked().length, el = $('#status');
  const rooms = `${n} ${n === 1 ? 'room' : 'rooms'} not sent`;
  const [cls, text] = {
    files: ['', 'Saved on this device'],
    connecting: navigator.onLine ? ['', n ? `Connecting, ${rooms}` : 'Connecting…'] : ['warn', n ? `Offline, ${rooms}` : 'Offline'],
    waiting: ['warn', n ? `Waiting, ${rooms}` : 'Waiting for approval'],
    needcode: ['warn', n ? `Not connected, ${rooms}` : 'Not connected'],
    live: store.frozen ? ['warn', n ? `Counts locked, ${rooms}` : 'Counts locked'] : n ? ['warn', `Sending ${n === 1 ? '1 room' : `${n} rooms`}…`] : stuck ? ['warn', `Live, ${stuck} ${stuck === 1 ? 'room' : 'rooms'} not sent`] : ['ok', 'Live, all sent'],
    offline: ['warn', n ? `Offline, ${rooms}` : 'Offline'],
  }[store.status];
  el.className = `pill ${cls}${navigator.onLine && (store.status === 'connecting' || (store.status === 'live' && n && !store.frozen)) ? ' busy' : ''}`;
  el.textContent = text;
  const a = [];
  if (store.problem) a.push(`<p class="banner bad">${esc(store.problem)}</p>`);
  if (store.storageFailed) a.push('<p class="banner bad">This browser cannot save. Turn off private browsing or free some space, or your counts will be lost.</p>');
  if (store.setupClash && store.open) a.push('<p class="banner bad"><b>This device shows a different seat plan than everyone else.</b> Open Rooms &amp; times and choose which plan to use.</p>');
  if (!store.configured) a.push('<p class="banner">Live sync is not set up yet. Counts stay on this device. Share them as a file.</p>');
  if (store.frozen && store.open) a.push(`<p class="banner warn"><b>Counts are locked by the superadmin.</b> You can read them but not change them.${n ? ' Counts that are not sent stay on this device, and send if the counts are reopened. Do not clear this browser.' : ''}</p>`);
  if (testAt && store.open) a.push(`<p class="banner warn"><b>Test time ${testAt}.</b> The page behaves as at this time on exam day. Counts are real.</p>`);
  a.push(more);
  a.push(roomNews(store));
  a.push(messageBanner(store));
  // Drawn only when it changes, so that a tap on the message is never lost.
  if (a.join('') !== alerts) {
    const before = new Set([...$('#alerts').children].map((x) => x.textContent));
    alerts = a.join(''); $('#alerts').innerHTML = alerts;
    for (const x of $('#alerts').children) if (!before.has(x.textContent)) appear(x);
  }
}

// Name first, then an access code if the site is connected to Firebase.
export function joinCard(el, store, role, onSuper) {
  let editing = false, message = '', busy = false, asSuper = role === 'control' && location.hash === '#superadmin', email = '', done = '';
  // The control room sign-in is also the only place where a superadmin signs in.
  const roles = (on) => (!store.configured || role !== 'control' ? '' : `<div class="roles" role="group" aria-label="Sign in as"><button type="button" data-codes aria-pressed="${on === 'code'}">Control room</button><button type="button" data-super aria-pressed="${on === 'super'}">Superadmin</button></div>`);
  const label = role === 'control' ? 'Control room code' : 'Volunteer code';
  function draw() {
    const w = store.who, isSuper = w.role === 'super';
    const inside = isSuper && store.open;
    if (inside) asSuper = false;
    document.body.classList.toggle('signing', asSuper); // the superadmin sign-in stands alone, also over an open control room
    if (inside) { paint(el, `<p class="signed">Superadmin: <b>${esc(w.name)}</b> <button class="link" data-signout>Sign out</button></p>`); return; }
    if (asSuper || (isSuper && !editing)) return drawSuper();
    const needCode = store.status === 'needcode';
    if (!editing && store.open) {
      paint(el, `<p class="signed">Entering as <b>${esc(w.name)}</b> <button class="link" data-edit>Change</button></p>`);
      return;
    }
    if (store.configured && w.role && !needCode && !editing) {
      const n = store.unsent().length;
      paint(el, `<div class="card join" role="status"><h2 class="${navigator.onLine ? 'wait' : ''}">${store.status === 'waiting' ? 'Waiting for approval' : 'Checking your sign-in'}</h2>
        ${store.status === 'waiting' ? `<p>Your code is right, <b>${esc(w.name)}</b>. ${role === 'control' ? 'Someone already in the control room, or a superadmin,' : 'The control room'} must let you in. Keep this page open. It opens by itself.</p><p class="quiet">Your number, if they ask</p><p class="mynumber">${esc(shortId(store.uid))}</p>` : '<p class="quiet">This needs internet. The page opens by itself when the answer arrives.</p>'}
        ${n ? `<p class="banner warn">${n} ${n === 1 ? 'room is' : 'rooms are'} not sent. The counts are safe on this device and go after you are let in. Do not clear this browser.</p>` : ''}
        <div class="row"><button class="link" data-edit>Change name or code</button></div></div>`);
      return;
    }
    const code = store.configured;
    paint(el, `<form class="card join">${roles('code')}<div><h2>${role === 'control' ? 'Control room' : 'Volunteer'} sign-in</h2><p class="quiet">${code ? 'Use your own name, so everyone can see who counted.' : 'Your name is saved with every count.'}</p></div>
      <label>Your name<input name="who" maxlength="60" required value="${esc(w.name || '')}" data-keep="who" autocomplete="name"></label>
      ${code ? `<label>${label}<input name="code" placeholder="From the academic team" maxlength="60" data-keep="code" autocomplete="off" autocapitalize="none" spellcheck="false"></label>` : ''}
      ${message ? `<p class="banner bad">${esc(message)}</p>` : ''}
      <button class="primary" ${busy ? 'disabled aria-busy="true"' : ''}>${busy ? 'Connecting…' : code ? 'Connect' : 'Start'}</button>
      ${store.open ? '<button type="button" class="link" data-cancel>Cancel</button>' : ''}${code ? '<p class="quiet">After the right code, wait until you are approved. Then the page also works without internet.</p>' : ''}${code && role !== 'control' ? '<p class="quiet">The control room can see your name and which room you have open.</p>' : ''}</form>`);
  }
  function drawSuper() {
    paint(el, `<form class="card join" data-superform>${roles('super')}<div><h2>Superadmin sign-in</h2><p class="quiet">Use your own email and password, not an access code.</p></div>
      <label>Email<input name="email" type="email" maxlength="200" required value="${esc(email)}" data-keep="email" autocomplete="username"></label>
      <label>Password<input name="password" type="password" maxlength="200" data-keep="password" autocomplete="current-password"></label>
      ${message ? `<p class="banner bad">${esc(message)}</p>` : ''}${done ? `<p class="banner good">${esc(done)}</p>` : ''}
      <button class="primary" ${busy ? 'disabled' : ''} ${busy === true ? 'aria-busy="true"' : ''}>${busy === true ? 'Signing in…' : 'Sign in'}</button>
      <div class="row"><button type="button" class="link" data-forgot ${busy ? 'disabled' : ''} ${busy === 'forgot' ? 'aria-busy="true"' : ''}>${busy === 'forgot' ? 'Sending the email…' : 'Forgot password'}</button>${store.open ? '<button type="button" class="link" data-codes>Cancel</button>' : ''}</div></form>`);
  }
  async function submitSuper(f) {
    email = f.email.value.trim(); const password = f.password.value;
    message = done = '';
    if (!password) { message = 'Enter your password.'; return draw(); }
    busy = true; f.password.blur(); draw();
    try { await store.superadmin.signIn(email, password); asSuper = editing = false; if (location.hash === '#superadmin') history.replaceState(null, '', location.pathname + location.search); onSuper?.(); } catch (x) { message = x.message + (x.id ? ` Your ID: ${x.id}` : ''); asSuper = true; }
    busy = false; draw();
  }
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    if ('superform' in e.target.dataset) return submitSuper(e.target.elements);
    const f = e.target.elements, name = f.who.value.trim(), code = f.code?.value.trim();
    if (!name) return;
    if (!store.configured) { store.setName(name); editing = false; return draw(); }
    if (!code) {
      if (store.open) { store.setName(name); editing = false; return draw(); }
      message = 'Enter the access code.'; return draw();
    }
    busy = true; message = ''; draw();
    try { await store.join(name, role, code); editing = false; document.activeElement?.blur(); } catch (x) { message = x.message; editing = true; }
    busy = false; draw();
  });
  el.addEventListener('click', async (e) => {
    const d = e.target.dataset;
    if ('super' in d) { asSuper = true; message = done = ''; draw(); }
    if ('codes' in d) { if (asSuper) editing = !store.open; asSuper = false; message = done = ''; draw(); }
    if ('signout' in d && confirm('Sign out as superadmin on this device?')) { await store.superadmin.signOut(); draw(); }
    if ('forgot' in d) {
      email = $('[name=email]', el).value.trim(); message = done = '';
      if (!email) message = 'Write your email first.';
      else try { busy = 'forgot'; draw(); await store.superadmin.forgot(email); done = 'If that address has an account, an email with a link is on its way. Look in the spam folder too.'; } catch (x) { message = x.message; }
      busy = false; draw();
    }
    if ('edit' in e.target.dataset) { editing = true; draw(); }
    if ('cancel' in d) { editing = false; message = ''; draw(); }
  });
  if (role === 'control') addEventListener('hashchange', () => { if (location.hash === '#superadmin') { asSuper = true; message = done = ''; draw(); } });
  return draw;
}

export async function shareText(text) {
  if (navigator.share) { try { await navigator.share({ text }); return ''; } catch (e) { if (e.name === 'AbortError') return ''; } }
  try { await navigator.clipboard.writeText(text); return 'Copied. Paste it into your chat.'; } catch { return 'This browser cannot copy it. Print the report instead.'; }
}
export function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const slug = (s) => String(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
export const fileName = (store, what, ext) => `bdmo-${store.setup.event.id}-${slug(what)}-${stamp(Date.now()).replace(/[: ]/g, '').replace(/^(\d{4}-\d\d-\d\d)/, '$1-')}.${ext}`;
export const saveBackup = (store, all = true) => download(fileName(store, store.who.name || 'counts', 'json'), store.exportText(all), 'application/json');
export async function shareBackup(store) {
  // This file goes to volunteers, so it leaves out script checking and the winners.
  // Phones refuse to share .json files, so the shared copy is a .txt with the same contents.
  const file = new File([store.exportText(false)], fileName(store, store.who.name || 'counts', 'txt'), { type: 'text/plain' });
  if (!navigator.canShare?.({ files: [file] })) return saveBackup(store, false);
  try { await navigator.share({ files: [file], title: 'BdMO room counts' }); } catch (e) { if (e.name !== 'AbortError') saveBackup(store, false); }
}
export async function importFiles(store, files) {
  const out = [];
  for (const f of files) {
    try {
      const r = store.importText(await f.text());
      out.push({ ok: true, text: `${f.name}: ${r.changed ? `${r.changed} ${r.changed === 1 ? 'room' : 'rooms'} updated` : 'nothing new'}${r.by ? ` from ${r.by}` : ''}${r.conflicts > 0 ? `, ${r.conflicts} new ${r.conflicts === 1 ? 'conflict' : 'conflicts'}` : ''}.` });
    } catch (e) { out.push({ ok: false, text: `${f.name}: ${e.message}` }); }
  }
  return out;
}

export function offlineReady() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then((r) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => { $('#offline').textContent = e.data === 'ready' ? 'Ready to work offline' : 'Not ready for offline use. Reload on good internet.'; };
    r.active.postMessage('cache-staff', [ch.port2]);
  }).catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}
