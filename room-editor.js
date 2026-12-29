// Pieces both staff pages share: the room editor, status line, sign-in card and file helpers.
import { roomHasData, conflictsIn, allRooms, CAT_NAME, catMark, FIELDS, FIELD_NAME, MAX_COUNT, calcRow, roomCats, isConflict, notesOf, rollsLabel, esc, stamp, toLatinDigits } from './core.js';

export const $ = (s, root = document) => root.querySelector(s);
export const signed = (n) => (n === null ? '—' : n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const shown = (n) => (n === null ? '—' : String(n));
export const timeOf = (ms) => stamp(ms).slice(11);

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
const painted = new WeakMap();
export function paint(el, html, force = false) {
  // Leaving an unchanged section alone keeps open date and time pickers open.
  if (!force && painted.get(el) === html && el.innerHTML) return;
  painted.set(el, html);
  const a = document.activeElement, keep = el.contains(a) && a.dataset.keep;
  const value = keep && 'value' in a ? a.value : null;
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
  if (!keep) return;
  const n = el.querySelector(`[data-keep="${CSS.escape(keep)}"]`);
  if (!n) return;
  n.focus({ preventScroll: true });
  if (value !== null) n.value = value;
  try { if (sel?.[0] !== null) n.setSelectionRange(...sel); } catch { /* not a text box */ }
}

export function roomEditor(el, store, { control = false } = {}) {
  let id = null, focusSeen = null, noteDraft = '';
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
    if (!id) { paint(el, '', true); return; }
    const plan = store.setup.rooms.find((r) => r.id === id) || { id, name: id, where: 'Not in the seat plan', cats: {} };
    const room = store.room(id), cats = roomCats(plan, room), notes = notesOf(room);
    const state = !store.configured ? '' : store.isUnsent(id) ? '<span class="pill warn">Not sent yet</span>' : Object.keys(room.f).length || notes.length ? '<span class="pill ok">Sent</span>' : '';
    paint(el, `<div class="roomhead"><div><h2>Room ${esc(plan.name)}</h2><p class="quiet">${esc(plan.where)}</p></div>${state}<button data-close>Close</button></div>
      ${cats.length ? '' : '<p class="banner warn">The seat plan has no category in this room.</p>'}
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
        ${notes.map((n) => `<p class="note">${esc(n.t)} <small>${who(n)}</small></p>`).join('')}
        <textarea rows="2" maxlength="500" data-note data-keep="note" placeholder="Example: 1 torn paper replaced. Do not write student names.">${esc(noteDraft)}</textarea>
        <button data-addnote>Add note</button></div>`, force);
  }

  const parse = (s) => {
    const x = toLatinDigits(s).trim();
    if (x === '') return null;
    return /^\d{1,4}$/.test(x) ? Math.min(+x, MAX_COUNT) : undefined;
  };
  el.addEventListener('focusin', (e) => { if (e.target.dataset.num) { focusSeen = focusSeen?.key === e.target.dataset.num ? focusSeen : { key: e.target.dataset.num, ids: seenOf(e.target.dataset.num) }; } });
  el.addEventListener('change', (e) => {
    const key = e.target.dataset.num;
    if (!key) return;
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
  el.addEventListener('input', (e) => { if ('note' in e.target.dataset) noteDraft = e.target.value; });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    // iPhones leave the cursor in the box when a button is tapped, so save the typed number first.
    if (el.contains(document.activeElement) && document.activeElement.dataset.num) document.activeElement.blur();
    if (b.dataset.step) {
      const [cat, f] = b.dataset.key.split('.'), plan = store.setup.rooms.find((r) => r.id === id);
      const now = calcRow(plan?.cats[cat], store.room(id), cat)[f] ?? 0;
      if (isConflict(store.room(id).f[b.dataset.key])) return;
      store.setValue(id, b.dataset.key, Math.min(MAX_COUNT, Math.max(0, now + +b.dataset.step)));
      draw();
    } else if (b.dataset.pick) {
      store.setValue(id, b.dataset.pick, b.dataset.v === '' ? null : +b.dataset.v, seenOf(b.dataset.pick));
      draw();
    } else if ('addnote' in b.dataset) { const t = noteDraft; noteDraft = ''; store.addNote(id, t); draw(); }
    else if ('close' in b.dataset) api.onClose?.();
  });
  const api = { open(x) { if (x !== id) { id = x; noteDraft = ''; focusSeen = null; } draw(); }, draw, get id() { return id; }, onClose: null };
  return api;
}

// The list of rooms to choose from. Each one links to #room-id.
export function roomPicker(el, store) {
  let query = '';
  const doneOf = (r) => { const cs = roomCats(r, store.room(r.id)); return cs.length && cs.every((c) => calcRow(r.cats[c], store.room(r.id), c).unaccounted !== null); };
  function draw() {
    const q = query.trim().toLowerCase();
    const rooms = allRooms(store.setup, store.counts).filter((r) => `${r.name} ${r.where}`.toLowerCase().includes(q));
    paint(el, `<h2>Choose your room</h2>
      <input type="search" data-keep="search" data-search placeholder="Room number or floor" aria-label="Search rooms" value="${esc(query)}">
      <div class="roomgrid">${rooms.map((r) => {
        const room = store.room(r.id), cats = roomCats(r, room);
        const state = conflictsIn(room).length ? ['bad', 'Conflict'] : store.configured && store.isUnsent(r.id) ? ['warn', 'Not sent'] : doneOf(r) ? ['ok', 'Filled in'] : roomHasData(room) ? ['', 'Started'] : ['', ''];
        return `<a class="roombtn" href="#${encodeURIComponent(r.id)}"><b>${esc(r.name)}</b><small>${esc(r.where)}</small><span class="marks">${cats.map((c) => `${catMark(c)}<span title="${CAT_NAME[c]}">${c}</span>`).join('')}</span>${state[1] ? `<em class="${state[0]}">${state[1]}</em>` : ''}</a>`;
      }).join('') || '<p>No room matches.</p>'}</div>`);
  }
  el.addEventListener('input', (e) => { if ('search' in e.target.dataset) { query = e.target.value; draw(); } });
  return draw;
}

export function drawStatus(store) {
  const n = store.unsent().length, el = $('#status');
  const rooms = `${n} ${n === 1 ? 'room' : 'rooms'} not sent`;
  const [cls, text] = {
    files: ['', 'Saved on this device'],
    connecting: ['', 'Connecting…'],
    needcode: ['warn', n ? `Not connected, ${rooms}` : 'Not connected'],
    live: n ? ['warn', `Sending ${n === 1 ? '1 room' : `${n} rooms`}…`] : ['ok', 'Live, all sent'],
    offline: ['warn', n ? `Offline, ${rooms}` : 'Offline'],
  }[store.status];
  el.className = `pill ${cls}`;
  el.textContent = text;
  const a = [];
  if (store.setup?.sample) a.push('<p class="banner warn">Sample seat plan. Use it for practice only.</p>');
  if (store.problem) a.push(`<p class="banner bad">${esc(store.problem)}</p>`);
  if (store.storageFailed) a.push('<p class="banner bad">This browser cannot save. Turn off private browsing or free some space, or your counts will be lost.</p>');
  if (!store.configured) a.push('<p class="banner">Live sync is not set up yet. Counts stay on this device. Share them as a file.</p>');
  $('#alerts').innerHTML = a.join('');
}

// Name first, then an access code if the site is connected to Firebase.
export function joinCard(el, store, role) {
  let editing = false, message = '', busy = false;
  const label = role === 'control' ? 'Control room code' : 'Volunteer code';
  function draw() {
    const w = store.who, needCode = store.status === 'needcode', needName = !w.name;
    if (!editing && !needName && !needCode) {
      paint(el, `<p class="signed">Entering as <b>${esc(w.name)}</b> <button class="link" data-edit>Change</button></p>`);
      return;
    }
    if (needCode && !editing && !needName && el.dataset.later) {
      paint(el, `<p class="signed">Entering as <b>${esc(w.name)}</b>, not connected <button class="link" data-edit>Enter code</button></p>`);
      return;
    }
    const code = store.configured;
    paint(el, `<form class="card join"><div><h2>${role === 'control' ? 'Control room' : 'Volunteer'} sign-in</h2><p class="quiet">${code ? 'Use your own name, so everyone can see who counted.' : 'Your name is saved with every count.'}</p></div>
      <label>Your name<input name="who" maxlength="60" required value="${esc(w.name || '')}" data-keep="who" autocomplete="name"></label>
      ${code ? `<label>${label}<input name="code" placeholder="From the academic team" maxlength="60" data-keep="code" autocomplete="off" autocapitalize="none" spellcheck="false"></label>` : ''}
      ${message ? `<p class="banner bad">${esc(message)}</p>` : ''}
      <button class="primary" ${busy ? 'disabled' : ''}>${busy ? 'Connecting…' : code ? 'Connect' : 'Start'}</button>
      ${code ? '<button type="button" class="link" data-later>Work offline for now</button>' : ''}${code && role !== 'control' ? '<p class="quiet">The control room can see your name and which room you have open.</p>' : ''}</form>`);
  }
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements, name = f.who.value.trim(), code = f.code?.value.trim();
    if (!name) return;
    if (!store.configured) { store.setName(name); editing = false; return draw(); }
    if (!code) {
      if (store.who.role && store.status !== 'needcode') { store.setName(name); editing = false; return draw(); }
      message = 'Enter the access code, or choose to work offline.'; return draw();
    }
    busy = true; message = ''; draw();
    try { await store.join(name, role, code); editing = false; delete el.dataset.later; document.activeElement?.blur(); } catch (x) { message = x.message; editing = true; }
    busy = false; draw();
  });
  el.addEventListener('click', (e) => {
    if ('edit' in e.target.dataset) { editing = true; delete el.dataset.later; draw(); }
    if ('later' in e.target.dataset) {
      const name = $('[name=who]', el).value.trim();
      if (!name) { message = 'Enter your name first, so the control room knows who counted.'; return draw(); }
      store.setName(name); editing = false; message = ''; el.dataset.later = '1'; draw();
    }
  });
  return draw;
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
export const saveBackup = (store) => download(fileName(store, store.who.name || 'counts', 'json'), store.exportText(), 'application/json');
export async function shareBackup(store) {
  // Phones refuse to share .json files, so the shared copy is a .txt with the same contents.
  const file = new File([store.exportText()], fileName(store, store.who.name || 'counts', 'txt'), { type: 'text/plain' });
  if (!navigator.canShare?.({ files: [file] })) return saveBackup(store);
  try { await navigator.share({ files: [file], title: 'BdMO room counts' }); } catch (e) { if (e.name !== 'AbortError') saveBackup(store); }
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
