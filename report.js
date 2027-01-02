import { createStore } from './sync.js';
import { allRooms, reminders, clock, esc } from './core.js';
import { $, redraw, paint, roomEditor, roomPicker, drawStatus, joinCard, saveBackup, shareBackup, importFiles, offlineReady, examNow } from './room-editor.js';
import { chooseExam } from './exams.js';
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

// ----- reminders -----
// The phone buzzes and never makes a sound, because an exam is going on.
let reminded = [], buzzedFor = '';
try { reminded = JSON.parse(localStorage.getItem('bdmo.reminded')) || []; } catch { /* blocked */ }
function remind() {
  if (!store.open || store.frozen) return '';
  const ids = store.limited ? store.setup.rooms.filter((r) => store.canEdit(r.id)).map((r) => r.id) : editor.id ? [editor.id] : [];
  const list = reminders(store.setup, store.counts, ids, examNow(store.setup)).map((x) => ({ ...x, key: [store.setup.event.id, x.kind, x.start, ...x.rooms.map((r) => r.id)].join(' ') }))
    .filter((x) => x.kind === 'count' || !reminded.includes(x.key)); // counting stays on the screen until it is done
  const now = list.map((x) => `${x.kind} ${x.start}`).join(), fresh = list.some((x) => !buzzedFor.includes(`${x.kind} ${x.start}`));
  if (fresh && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.([400, 150, 400, 150, 400]);
  buzzedFor = now;
  return list.map((x) => {
    const names = x.rooms.map((r) => `<a data-for="${x.start}" href="#${encodeURIComponent(r.id)}">${esc(r.name)}</a>`).join(', '), exam = `${clock(x.start, 'en')} exam`;
    return x.kind === 'count' ? `<div class="banner remind" role="status"><p><b>Time to count, ${exam}: ${names}</b></p><p>Fill in Returned and Present. Take the extra question papers to the control room.</p></div>`
      : `<div class="banner remind" role="status"><p><b>The ${exam} has ended: ${names}</b></p><p>Take the answer scripts to the control room.</p><button data-reminded="${esc(x.key)}">Done</button></div>`;
  }).join('');
}
$('#alerts').addEventListener('click', (e) => {
  if (e.target.dataset.for) { chooseExam(store, e.target.dataset.for); draw(); } // the link opens the room at that exam
  const key = e.target.dataset.reminded;
  if (!key) return;
  reminded = [...reminded, key].slice(-40);
  try { localStorage.setItem('bdmo.reminded', JSON.stringify(reminded)); } catch { /* storage full or blocked */ }
  draw();
});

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
  drawJoin(); route(); drawHelp(); drawStatus(store, remind());
  if (!store.open) $('dialog#ask').close();
  $('#rooms').hidden = !store.open || !!editor.id;
  if (!$('#rooms').hidden) drawRooms();
  drawFiles();
  const now = store.open ? editor.id || 'rooms' : '';
  if (view !== null && now && now !== view) appear($(editor.id ? '#room' : '#rooms'));
  view = now;
});

store.subscribe(draw);
setInterval(() => { if (!document.hidden) draw(); }, 20000); // reminders come on time
addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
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
