import { createStore } from './sync.js';
import { catMark, CAT_NAME, roomCats, calcRow, roomHasData, conflictsIn, allRooms, esc } from './core.js';
import { $, redraw, paint, roomEditor, drawStatus, joinCard, saveBackup, shareBackup, importFiles, offlineReady } from './room-editor.js';
import { askHelp } from './help-desk.js';
import { roomSheets, printPages } from './print.js';

const store = createStore({ page: 'volunteer' });
const editor = roomEditor($('#room'), store);
const drawJoin = joinCard($('#join'), store, 'volunteer');
const drawHelp = askHelp($('#help'), $('dialog#ask'), store, () => editor.id);
let query = '', results = [];

editor.onClose = () => { location.hash = ''; };

function drawRooms() {
  const el = $('#rooms');
  el.hidden = !store.who.name || !!editor.id;
  if (el.hidden) return;
  const all = allRooms(store.setup, store.counts), q = query.trim().toLowerCase();
  const rooms = all.filter((r) => `${r.name} ${r.where}`.toLowerCase().includes(q));
  const doneOf = (r) => { const cs = roomCats(r, store.room(r.id)); return cs.length && cs.every((c) => calcRow(r.cats[c], store.room(r.id), c).unaccounted !== null); };
  paint(el, `<h2>Choose your room</h2>
    <input type="search" data-keep="search" data-search placeholder="Room number or floor" aria-label="Search rooms" value="${esc(query)}">
    <div class="roomgrid">${rooms.map((r) => {
      const room = store.room(r.id), cats = roomCats(r, room);
      const done = doneOf(r);
      const state = conflictsIn(room).length ? ['bad', 'Conflict'] : store.configured && store.isUnsent(r.id) ? ['warn', 'Not sent'] : done ? ['ok', 'Filled in'] : roomHasData(room) ? ['', 'Started'] : ['', ''];
      return `<a class="roombtn" href="#${encodeURIComponent(r.id)}"><b>${esc(r.name)}</b><small>${esc(r.where)}</small><span class="marks">${cats.map((c) => `${catMark(c)}<span title="${CAT_NAME[c]}">${c}</span>`).join('')}</span>${state[1] ? `<em class="${state[0]}">${state[1]}</em>` : ''}</a>`;
    }).join('') || '<p>No room matches.</p>'}</div>`);
}

function drawFiles() {
  const el = $('#files');
  el.hidden = !store.who.name;
  if (el.hidden) return;
  paint(el, `<div class="card"><h2>${editor.id ? 'Finish this room' : 'Backup'}</h2>
    <div class="row">${editor.id ? '<button data-do="print">Print or save PDF</button>' : ''}
    <button data-do="share">Send counts as a file</button><button data-do="save">Save file</button>
    <label class="button">Open a file<input type="file" data-import multiple hidden></label></div>
    <p class="quiet">${store.configured ? 'Counts send by themselves when there is internet. Use a file only if they stay unsent.' : 'Send the file to the control room when you finish.'}</p>
    ${results.map((r) => `<p class="banner ${r.ok ? '' : 'bad'}">${esc(r.text)}</p>`).join('')}</div>`);
}

function route() {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { /* bad link */ }
  const ok = id && store.who.name && allRooms(store.setup, store.counts).some((r) => r.id === id);
  editor.open(ok ? id : null);
  store.watch(ok ? id : null);
}
const draw = redraw(() => {
  if (!store.setup) return;
  $('#loading')?.remove();
  drawStatus(store); drawJoin(); drawHelp(); route(); drawRooms(); drawFiles();
});

store.subscribe(draw);
addEventListener('hashchange', () => { results = []; draw(); scrollTo(0, 0); });
$('#rooms').addEventListener('input', (e) => { if ('search' in e.target.dataset) { query = e.target.value; draw(); } });
$('#files').addEventListener('click', (e) => {
  const what = e.target.dataset.do;
  if (what === 'print') printPages(roomSheets(store.setup, store.counts, [editor.id], (id) => store.configured && store.isUnsent(id)));
  if (what === 'share') shareBackup(store);
  if (what === 'save') saveBackup(store);
});
$('#files').addEventListener('change', async (e) => {
  if ('import' in e.target.dataset) { results = await importFiles(store, [...e.target.files]); e.target.value = ''; draw(); }
});
store.start().then(offlineReady, (e) => { $('#loading')?.remove(); $('#alerts').innerHTML = `<p class="banner bad">${esc(e.message)} Open this page once with internet.</p>`; });
