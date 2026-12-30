// People who typed the right code and wait to be let in. The control room and superadmins see this on every tab.
import { esc, stamp } from './core.js';
import { paint } from './room-editor.js';
import { appear } from './motion.js';

export const shortId = (id) => String(id || '').slice(-4).toUpperCase();
export function approvals(el, store) {
  let error = '', busy = ''; // the button whose answer is on its way
  function draw() {
    const list = store.waiting, hidden = el.hidden;
    el.hidden = !store.open || !list.length;
    if (el.hidden) { error = ''; return; }
    const off = busy ? 'disabled' : '', on = (what) => (busy === what ? 'aria-busy="true"' : '');
    paint(el, `<div class="card approve"><div class="cardhead"><h2>Waiting for approval</h2><span class="pill warn">${list.length}</span></div>
      <p class="quiet">They typed the right code. Approve only people you know. The number is also on their screen, so you can check it with them.</p>
      <ul class="people plain">${list.map((m) => `<li data-in="${esc(m.id)}"><b>${esc(m.name || 'Unknown')} <span class="pill">${esc(shortId(m.id))}</span></b><span class="row"><button class="primary" data-ok="${esc(m.id)}" ${off} ${on(`ok ${m.id}`)}>Approve</button><button data-no="${esc(m.id)}" ${off} ${on(`no ${m.id}`)}>Decline</button></span><small>${m.role === 'control' ? '<b>Control room, can change every count</b>' : 'Volunteer'}, asked ${stamp(m.at)}</small></li>`).join('')}</ul>
      ${list.length > 1 ? `<button data-ok-all ${off} ${on('all')}>Approve all ${list.length}</button>` : ''}${error ? `<p class="banner bad">${esc(error)}</p>` : ''}</div>`);
    if (hidden) appear(el);
  }
  el.addEventListener('click', async (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d || busy) return;
    const all = store.waiting, one = all.find((m) => m.id === (d.ok || d.no));
    const list = 'okAll' in d ? all : one ? [one] : [];
    if (!list.length) return;
    const boss = list.filter((m) => m.role === 'control').length;
    if ('okAll' in d && !confirm(`Approve all ${list.length} people?${boss ? ` ${boss} of them asked for the control room.` : ''}`)) return;
    busy = 'okAll' in d ? 'all' : `${d.no ? 'no' : 'ok'} ${one.id}`; error = ''; draw();
    try { for (const m of list) await store.approve(m, !d.no); } catch (x) { error = x.message; }
    busy = ''; draw();
  });
  return draw;
}
