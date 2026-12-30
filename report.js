import { createStore } from './sync.js';
import { allRooms, esc } from './core.js';
import { $, redraw, paint, roomEditor, roomPicker, drawStatus, joinCard, saveBackup, shareBackup, importFiles, offlineReady } from './room-editor.js';
import { askHelp } from './help-desk.js';
import { appear } from './motion.js';
import { roomSheets, printPages } from './print.js';

const store = createStore({ page: 'volunteer' });
const editor = roomEditor($('#room'), store);
const drawJoin = joinCard($('#join'), store, 'volunteer');
const drawHelp = askHelp($('#help'), $('dialog#ask'), store, () => editor.id);
const drawRooms = roomPicker($('#rooms'), store);
let results = [], view = null;

editor.onClose = () => { location.hash = ''; };

function drawFiles() {
  const el = $('#files');
  el.hidden = !store.open;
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
  const ok = id && store.open && allRooms(store.setup, store.counts).some((r) => r.id === id);
  editor.open(ok ? id : null);
  store.watch(ok ? id : null);
}
const draw = redraw(() => {
  if (!store.setup) return;
  $('#loading')?.remove();
  drawStatus(store); drawJoin(); drawHelp(); route();
  if (!store.open) $('dialog#ask').close();
  $('#rooms').hidden = !store.open || !!editor.id;
  if (!$('#rooms').hidden) drawRooms();
  drawFiles();
  const now = store.open ? editor.id || 'rooms' : '';
  if (view !== null && now && now !== view) appear($(editor.id ? '#room' : '#rooms'));
  view = now;
});

store.subscribe(draw);
addEventListener('hashchange', () => { results = []; draw(); scrollTo(0, 0); });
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
