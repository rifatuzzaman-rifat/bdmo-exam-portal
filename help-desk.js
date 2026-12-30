// Help requests: the volunteer's side and the control room's side.
import { HELP_KINDS, esc } from './core.js';
import { $, paint, timeOf } from './room-editor.js';
import { smooth } from './motion.js';

const STATE = {
  unsent: ['bad', 'Not sent. No internet. Nobody has seen this yet.'],
  open: ['warn', 'Sent. Waiting for the control room.'],
  seen: ['info', 'Seen by the control room'],
  coming: ['ok', 'Help is on the way'],
  resolved: ['ok', 'Resolved'],
  cancelled: ['', 'Cancelled by the volunteer'],
};
const isActive = (x) => ['unsent', 'open', 'seen', 'coming'].includes(x.state);
const where = (x) => (x.room ? `Room ${esc(x.roomName || x.room)}` : 'No room');
const replies = (x) => x.replies.map((r) => `<p class="reply"><b>${esc(r.by || 'Control room')}:</b> ${esc(r.t)} <small>${timeOf(r.at)}</small></p>`).join('');

// ----- volunteer -----
export function askHelp(el, dialog, store, currentRoom, { control = false } = {}) {
  let kind = null, error = '', known = null;
  const open = () => {
    kind = null; error = '';
    dialog.innerHTML = `<form class="ask-form"><div class="roomhead"><div><h2>Ask for help</h2></div><button type="button" data-close>Close</button></div>
      <label>Room<select name="room"><option value="">Not in a room</option>${store.setup.rooms.map((r) => `<option value="${esc(r.id)}" ${r.id === currentRoom() ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <fieldset><legend>What do you need?</legend><div class="kinds">${Object.entries(HELP_KINDS).map(([k, v]) => `<label class="kind"><input type="radio" name="kind" value="${k}"><span>${v}</span></label>`).join('')}</div></fieldset>
      <p class="banner bad" data-urgent hidden>If it is an emergency, call 999 too. Do not wait for a reply here.</p>
      <label>Message <small>For example, how many. Do not write a student's name.</small><textarea name="text" rows="2" maxlength="300"></textarea></label>
      <p class="banner bad" data-error hidden></p>
      <button class="primary big">Send to control room</button></form>`;
    dialog.showModal();
  };
  // On input, not change: change also fires when Send is tapped, and would move the button from under the finger.
  dialog.addEventListener('input', () => { $('[data-error]', dialog).hidden = true; });
  dialog.addEventListener('change', (e) => { if (e.target.name === 'kind') { kind = e.target.value; $('[data-urgent]', dialog).hidden = kind !== 'medical'; } });
  dialog.addEventListener('click', (e) => { if ('close' in e.target.dataset) dialog.close(); });
  dialog.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target.elements, text = f.text.value.trim();
    error = !kind ? 'Choose what you need.' : kind === 'other' && !text ? 'Write what you need.' : '';
    if (error) { $('[data-error]', dialog).textContent = error; $('[data-error]', dialog).hidden = false; return; }
    const room = store.setup.rooms.find((r) => r.id === f.room.value);
    store.askHelp({ kind, text, room: room?.id || '', roomName: room?.name || '' });
    dialog.close();
    scrollTo({ top: 0, behavior: smooth() });
  });
  el.addEventListener('click', (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if ('ask' in d) open();
    if (d.cancel) store.cancelHelp(d.cancel).then((ok) => { if (!ok) alert('That did not send. Check the internet and try again.'); });
  });
  return () => {
    const usable = store.configured && store.open && store.helpState !== 'rules';
    el.hidden = !usable;
    if (!usable) return;
    const all = store.help, now = Date.now() + store.clockGap;
    // The control room follows its own requests in the list at the top, so only unsent ones show here.
    const show = control ? all.filter((x) => x.state === 'unsent') : all.filter((x) => isActive(x) || (x.state === 'resolved' && now - x.stateAt < 20 * 60000));
    // Buzz when the control room answers, in case the phone is in a pocket with the page open.
    const answers = JSON.stringify(all.map((x) => [x.id, x.state, x.replies.length]).filter((x) => x[1] !== 'unsent' && x[1] !== 'open'));
    if (!control && known !== null && answers !== known) navigator.vibrate?.([200, 100, 200]);
    known = answers;
    paint(el, `<button class="helpbtn" data-ask>Ask for help</button>
      ${show.map((x) => `<div class="card request ${x.state}" data-in="${x.id}"><div class="cardhead"><b>${HELP_KINDS[x.kind]}</b><small>${where(x)}, ${timeOf(x.made)}</small></div>
        ${x.text ? `<p>${esc(x.text)}</p>` : ''}<p class="state ${STATE[x.state][0]}" data-live="${x.id}">${STATE[x.state][1]}${x.by && x.state !== 'open' ? ` <small>${esc(x.by)}, ${timeOf(x.stateAt)}</small>` : ''}</p>${replies(x)}
        ${x.state === 'unsent' ? '<p class="quiet">It will send by itself when the internet returns. If you cannot wait, send someone to the control room.</p>' : ''}
        ${isActive(x) ? `<button class="link" data-cancel="${x.id}">I no longer need this</button>` : ''}</div>`).join('')}`);
  };
}

// ----- control room -----
export function helpDesk(el, store) {
  let sound = true, audio = null, lastRing = 0, note = '';
  const sending = new Map(); // request id → the button that was pressed
  const drafts = {}, title = document.title;
  const waiting = () => store.help.filter((x) => x.state === 'open');
  // Browsers allow sound only after a click on the page, so get it ready on the first one.
  addEventListener('pointerdown', () => { try { audio ||= new AudioContext(); audio.resume(); } catch { /* no sound here */ } }, true);
  function ring() {
    lastRing = Date.now();
    if (!sound || audio?.state !== 'running') return;
    [0, 0.25, 0.5].forEach((t, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + t;
      o.frequency.value = [660, 880, 660][i];
      g.gain.setValueAtTime(0.25, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.23);
    });
  }
  let count = 0;
  const check = () => {
    const n = waiting().length, ringing = waiting().filter((x) => x.uid !== store.uid).length; // no need to ring for your own request
    document.title = n ? `(${n}) Help needed` : title;
    if (ringing > count || (ringing && Date.now() - lastRing > 30000)) ring(); // keeps ringing until someone marks it seen
    count = ringing;
  };
  setInterval(check, 5000);
  const act = async (id, state, reply) => {
    if (sending.has(id)) return;
    note = ''; sending.set(id, reply ? 'reply' : state); draw();
    const ok = await store.answerHelp(id, state, reply);
    sending.delete(id);
    if (!ok) note = 'That did not send. Check the internet and try again.';
    else if (reply) delete drafts[id];
    draw();
  };
  el.addEventListener('input', (e) => { if (e.target.dataset.reply) drafts[e.target.dataset.reply] = e.target.value; });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = e.target.dataset.form, t = (drafts[id] || '').trim();
    if (!t) return;
    const x = store.help.find((y) => y.id === id), box = $('[data-reply]', e.target);
    box.blur(); // so the cleared box is not filled again with the old text
    act(id, x.state === 'open' ? 'seen' : x.state, t);
  });
  el.addEventListener('click', (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if ('sound' in d) { sound = !sound; if (sound) ring(); draw(); }
    if (d.set) act(d.id, d.set);
  });
  const ago = (x) => { const n = Math.max(0, Math.floor((Date.now() + store.clockGap - x.made) / 60000)); return n < 1 ? 'just now' : `${n} min ago`; };
  const head = (x) => `<div class="cardhead"><b>${HELP_KINDS[x.kind]}</b><small>${where(x)}, ${esc(x.name)}, ${isActive(x) ? ago(x) : timeOf(x.made)}</small></div>${x.text ? `<p>${esc(x.text)}</p>` : ''}`;
  const wait = (x, what) => (sending.has(x.id) ? `disabled ${sending.get(x.id) === what ? 'aria-busy="true"' : ''}` : '');
  function draw() {
    if (!store.configured || store.helpState === 'off' || !store.open) { el.hidden = true; return; }
    el.hidden = false;
    if (store.helpState === 'rules') { paint(el, '<p class="banner warn">Help requests and "Who is working" are off. To turn them on, publish the new security rules in Firebase. They can take up to 10 minutes to arrive, and this page checks again every minute. Counts are not affected.</p>'); return; }
    const rank = { open: 0, seen: 1, coming: 2 };
    const active = store.help.filter((x) => isActive(x) && x.state !== 'unsent').sort((a, b) => rank[a.state] - rank[b.state] || (b.kind === 'medical') - (a.kind === 'medical') || a.made - b.made);
    const done = store.help.filter((x) => !isActive(x)).sort((a, b) => b.stateAt - a.stateAt);
    paint(el, `<div class="card desk ${waiting().length ? 'ringing' : ''}"><div class="cardhead"><h2>Help requests</h2><div class="row"><span class="pill ${waiting().length ? 'warn' : ''}">${waiting().length} waiting</span><button class="link" data-sound aria-pressed="${sound}">Sound ${sound ? 'on' : 'off'}</button></div></div>
      ${note ? `<p class="banner bad">${note}</p>` : ''}
      ${active.length ? '' : '<p class="quiet">No one is waiting for help.</p>'}
      ${active.map((x) => `<div class="request ${x.state} ${x.kind === 'medical' ? 'urgent' : ''}" data-in="${x.id}">${head(x)}
        ${x.state === 'open' ? '' : `<p class="state ${STATE[x.state][0]}">${x.state === 'seen' ? 'Seen' : 'Help is on the way'} <small>${esc(x.by)}, ${timeOf(x.stateAt)}</small></p>`}${replies(x)}
        <div class="row">${x.state === 'open' ? `<button data-set="seen" data-id="${x.id}" ${wait(x, 'seen')}>Seen</button>` : ''}${x.state === 'coming' ? '' : `<button class="primary" data-set="coming" data-id="${x.id}" ${wait(x, 'coming')}>Help is on the way</button>`}<button data-set="resolved" data-id="${x.id}" ${wait(x, 'resolved')}>Mark resolved</button></div>
        <form class="replybox" data-form="${x.id}"><input data-reply="${x.id}" data-keep="reply-${x.id}" maxlength="300" placeholder="Write a reply" aria-label="Reply to ${esc(x.name)}" value="${esc(drafts[x.id] || '')}"><button ${wait(x, 'reply')}>Reply</button></form></div>`).join('')}
      ${done.length ? `<details><summary>${done.length} finished</summary>${done.map((x) => `<div class="request">${head(x)}${replies(x)}<p class="quiet">${STATE[x.state][1]}, ${timeOf(x.stateAt)}${x.state === 'resolved' ? ` by ${esc(x.by)} <button class="link" data-set="seen" data-id="${x.id}" ${wait(x, 'seen')}>Open again</button>` : ''}</p></div>`).join('')}</details>` : ''}</div>`);
    check();
  }
  return draw;
}
