// People who typed the right code and wait to be let in. The control room and superadmins see this on every tab.
import { esc, stamp } from './core.js';
import { paint } from './room-editor.js';

export const shortId = (id) => String(id || '').slice(-4).toUpperCase();
export function approvals(el, store) {
  let error = '', busy = false;
  function draw() {
    const list = store.waiting;
    el.hidden = !store.open || !list.length;
    if (el.hidden) { error = ''; return; }
    const off = busy ? 'disabled' : '';
    paint(el, `<div class="card approve"><div class="cardhead"><h2>Waiting for approval</h2><span class="pill warn">${list.length}</span></div>
      <p class="quiet">They typed the right code. Approve only people you know. The number is also on their screen, so you can check it with them.</p>
      <ul class="people plain">${list.map((m) => `<li><b>${esc(m.name || 'Unknown')} <span class="pill">${esc(shortId(m.id))}</span></b><span class="row"><button class="primary" data-ok="${esc(m.id)}" ${off}>Approve</button><button data-no="${esc(m.id)}" ${off}>Decline</button></span><small>${m.role === 'control' ? '<b>Control room, can change every count</b>' : 'Volunteer'}, asked ${stamp(m.at)}</small></li>`).join('')}</ul>
      ${list.length > 1 ? `<button data-ok-all ${off}>Approve all ${list.length}</button>` : ''}${error ? `<p class="banner bad">${esc(error)}</p>` : ''}</div>`);
  }
  el.addEventListener('click', async (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d || busy) return;
    const all = store.waiting, one = all.find((m) => m.id === (d.ok || d.no));
    const list = 'okAll' in d ? all : one ? [one] : [];
    if (!list.length) return;
    const boss = list.filter((m) => m.role === 'control').length;
    if ('okAll' in d && !confirm(`Approve all ${list.length} people?${boss ? ` ${boss} of them asked for the control room.` : ''}`)) return;
    busy = true; error = ''; draw();
    try { for (const m of list) await store.approve(m, !d.no); } catch (x) { error = x.message; }
    busy = false; draw();
  });
  return draw;
}
