// The superadmin's tab: locks, message, publishing, codes, people, backups and the activity log.
import { results, esc, stamp, newCode, publishRules, publicPlan, readBundle } from './core.js';
import { paint, saveBackup } from './room-editor.js';
import { studentsInfo } from './plan.js';
import { readStudents, districtsOf, withoutRoom, seatsIn } from './students.js';

// The districts that sit in the Dhaka regional. A later regional starts from what was chosen last.
const DHAKA = ['Dhaka', 'Manikganj', 'Munshiganj', 'Narayanganj', 'Narsingdi'];

const KIND = { assign: 'Room assignments', approve: 'Approvals', counts: 'Counts', plan: 'Seat plan', locks: 'Locks', message: 'Message', codes: 'Codes', people: 'People', publish: 'Published', restore: 'Backup', students: 'Student information' };

export function superDesk(el, store, { livePlan, published, updateStudents }) {
  const s = store.superadmin;
  const form = {}; // what is typed, so that a redraw never loses it
  const notes = {}; // one answer under each card
  let info, askedInfo = false, sheet = null; // the list online, and the file that was opened
  let busy = '', showCodes = false, needId = false, size = 50, filter = 'all', rulesOpen = false;

  const val = (k) => esc(form[k] ?? '');
  // Buttons say "Working…" themselves. Small links and files have no room for that, so the card says it.
  let busyCard = '';
  const note = (k) => (busy && busyCard === k && ['remove', 'allow', 'mail', 'drop', 'restore', 'readstudents'].includes(busy) ? '<p class="wait" role="status">Working…</p>' : notes[k] ? `<p class="banner ${notes[k].ok ? 'good' : 'bad'}">${esc(notes[k].text)}</p>` : '');
  const button = (what, text, more = '') => `<button data-su="${what}" ${more} ${busy ? 'disabled' : ''} ${busy === what ? 'aria-busy="true"' : ''}>${busy === what ? 'Working…' : text}</button>`;

  function lockCard() {
    return `<div class="card"><h2>Lock the exam</h2>
      ${store.frozen ? '<p class="banner warn"><b>Counts are locked.</b> Nobody can change a number until you reopen them.</p>' : '<p>When the exam and the script checking are finished, lock the counts so that no number can change. You can reopen them. A phone that is offline keeps its unsent counts and sends them only if you reopen.</p>'}
      ${button(store.frozen ? 'unfreeze' : 'freeze', store.frozen ? 'Reopen counts' : 'Lock all counts')}${note('lock')}
      <h3>Seat plan</h3><p>${store.locks.planLocked ? 'Only superadmins can change the seat plan or start fresh.' : 'The control room can also change the seat plan and start fresh.'}</p>
      ${button(store.locks.planLocked ? 'planopen' : 'planlock', store.locks.planLocked ? 'Let the control room change it' : 'Only superadmins')}${note('plan')}</div>`;
  }
  function messageCard() {
    const m = store.message;
    return `<div class="card"><h2>Message to everyone</h2>
      ${m ? `<p class="reply">${esc(m.text)} <small>${esc(m.by)}, ${stamp(m.at)}</small></p>${button('untell', 'Take it down')}` : '<p class="quiet">Shows at the top of every volunteer and control room screen.</p>'}
      <label>${m ? 'New message' : 'Message'}<textarea rows="2" maxlength="300" data-f="message" data-keep="su.message" placeholder="Example: The exam starts 10 minutes late.">${val('message')}</textarea></label>
      ${button('tell', 'Send to everyone')}${note('message')}</div>`;
  }
  function publishCard() {
    const live = livePlan(), same = live && JSON.stringify(live) === JSON.stringify(publicPlan(store.setup));
    return `<div class="card"><h2>Student page</h2>
      <p class="banner ${same ? 'good' : 'warn'}">${same ? 'Students see the current seat plan.' : 'Students do not see the current seat plan yet.'}</p>
      ${button('publish', 'Publish seat plan to students')}${note('publish')}
      <p class="quiet">After the first time, saving the plan under Rooms &amp; times publishes it too. Only rooms, rolls and exam times are published. When the plan is final, also save the student file under Print &amp; files and put it on GitHub, as a spare.</p>
      ${s.first ? `<details data-rules><summary>Set up publishing, one time</summary><p>In Firebase, open Realtime Database, create it in the United States in locked mode, open Rules, replace everything there with this, and press Publish.</p><pre>${esc(publishRules(s.id))}</pre><button data-su="copyrules">Copy the rules</button>${note('rules')}</details>` : ''}</div>`;
  }
  const chosen = () => sheet.list.filter((x) => sheet.picked.has(x.district));
  function studentsCard() {
    if (!askedInfo) { askedInfo = true; studentsInfo().then((x) => { info = x; draw(); }, () => {}); }
    const list = sheet && chosen(), lost = sheet && withoutRoom(store.setup, list), names = sheet && districtsOf(sheet.list);
    return `<div class="card" data-students><h2>Student information</h2><p>The student page finds the category from the username with this list, and shows the student's name, class and district. Nobody can open or download the list, but a person who guesses a username sees that one student.</p>
      ${info ? `<p class="banner good">${Number(info.count)} students are online since ${stamp(info.at)}.<br><small>${esc(info.districts || '')}</small></p>` : info === null ? '<p class="banner warn">No student information is online.</p>' : ''}
      <label class="button">Choose the student list (Excel or CSV)<input type="file" data-studentfile hidden accept=".xlsx,.csv,.txt"></label>
      ${sheet ? `<p><b>${esc(sheet.name)}</b>: ${sheet.list.length} students.${sheet.bad ? ` ${sheet.bad} lines could not be read.` : ''}${sheet.twice ? ` ${sheet.twice} usernames were there twice, and the first one is used.` : ''}</p>
        ${names.length > 1 ? `<details><summary>${sheet.picked.size} of ${names.length} districts chosen</summary><p class="quiet">Choose the districts of this regional. The others are not sent.</p><div class="chips">${names.map((x) => `<button data-su="district" data-id="${esc(x.name)}" aria-pressed="${sheet.picked.has(x.name)}">${esc(x.name || 'No district')} ${x.count}</button>`).join('')}</div><div class="row"><button class="link" data-su="alldistricts">All districts</button><button class="link" data-su="nodistricts">None</button></div></details>` : ''}
        <p class="banner ${lost ? 'warn' : 'info'}"><b>${list.length} students chosen.</b> The seat plan has ${seatsIn(store.setup)} seats.${lost ? ` ${lost} of them have no room in it.` : ' Everyone chosen has a room.'}</p>
        ${button('sendstudents', `Put ${list.length} students online`, list.length ? '' : 'disabled')}` : ''}
      ${info ? button('dropstudents', 'Delete student information') : ''}${note('students')}</div>`;
  }
  function codesCard(d) {
    const box = (k, label) => `<label>${label}<input data-f="${k}" data-keep="su.${k}" maxlength="60" autocomplete="off" autocapitalize="none" spellcheck="false" type="${showCodes ? 'text' : 'password'}" value="${esc(form[k] ?? d.codes?.[k] ?? '')}"></label>`;
    return `<div class="card"><h2>Access codes</h2><p>Changing a code signs out everyone who used the old one. Until they type the new code and are approved again, their pages show nothing. Counts already on their phones are kept.</p>
      ${d.codes ? `<div class="grid">${box('volunteer', 'Volunteer code')}${box('control', 'Control room code')}</div>
      <div class="row">${button('codes', 'Save codes')}<button data-su="show">${showCodes ? 'Hide codes' : 'Show codes'}</button><button data-su="make">Suggest new codes</button></div>` : '<p class="quiet wait">Loading…</p>'}${note('codes')}</div>`;
  }
  function peopleCard(d) {
    const seen = new Map(store.people.map((p) => [p.id, p])), codes = d.codes || {};
    const list = d.members.filter((m) => m.role !== 'removed' && !['waiting', 'declined'].includes(m.state) && m.code === codes[m.role]).sort((a, b) => b.at - a.at), out = d.members.filter((m) => m.role === 'removed');
    const row = (m, action) => { const p = seen.get(m.id); return `<li><b>${esc(m.name || 'Unknown')}</b><span>${action}</span><small>${m.role === 'removed' ? 'Removed' : m.role === 'control' ? 'Control room' : 'Volunteer'}, ${m.role === 'removed' ? '' : 'signed in '}${stamp(m.at)}${p ? `, last seen ${stamp(p.at)}` : ''}</small></li>`; };
    return `<div class="card"><div class="cardhead"><h2>Who is signed in</h2><span class="pill">${list.length}</span></div>
      <p class="quiet">One line for each phone or computer. A removed person is signed out at once. If they still know the code they can ask again, and they get in only if somebody approves them.</p>
      ${list.length ? `<ul class="people plain">${list.map((m) => row(m, `<button class="link" data-su="remove" data-id="${esc(m.id)}">Remove</button>`)).join('')}</ul>` : '<p class="quiet">Nobody is signed in with the current codes.</p>'}
      ${out.length ? `<details><summary>${out.length} removed</summary><ul class="people plain">${out.map((m) => row(m, `<button class="link" data-su="allow" data-id="${esc(m.id)}">Let back in</button>`)).join('')}</ul></details>` : ''}${note('people')}</div>`;
  }
  function adminsCard(d) {
    return `<div class="card"><h2>Superadmins</h2>
      <ul class="people plain">${d.admins.map((a) => `<li><b>${esc(a.name || 'No name')}${a.id === s.id ? ' (you)' : ''}</b><span>${s.first && a.addedBy ? `<button class="link" data-su="drop" data-id="${esc(a.id)}">Remove</button>` : ''}</span><small>${a.addedBy ? `${esc(a.email)}${s.first && a.email ? ` <button class="link" data-su="mail" data-id="${esc(a.id)}">Send the password email again</button>` : ''}` : 'First superadmin, cannot be removed from the site'}</small></li>`).join('')}</ul>
      ${s.first ? `<h3>Add a superadmin</h3><p class="quiet">They get an email with a link to choose their own password. They will be able to do everything here except add or remove superadmins.</p>
        <div class="grid"><label>Name<input data-f="newname" data-keep="su.newname" maxlength="60" autocomplete="off" value="${val('newname')}"></label><label>Email<input type="email" data-f="newmail" data-keep="su.newmail" maxlength="200" autocomplete="off" value="${val('newmail')}"></label>
        ${needId ? `<label>Their ID<input data-f="newid" data-keep="su.newid" maxlength="128" autocomplete="off" spellcheck="false" value="${val('newid')}"></label>` : ''}</div>${button('add', 'Add superadmin')}` : '<p class="quiet">Only the first superadmin can add or remove others.</p>'}${note('admins')}</div>`;
  }
  function logCard(d) {
    const rows = (d.log || []).filter((x) => filter === 'all' || x.kind === filter);
    const kinds = ['all', ...new Set((d.log || []).map((x) => x.kind))];
    if (!kinds.includes(filter)) kinds.push(filter);
    const nameOf = new Map(d.members.map((m) => [m.id, m.name]));
    return `<div class="card"><h2>Activity log</h2><p class="quiet">Nobody can change or delete these lines. Offline counts are listed when they reach the internet.</p>
      <div class="chips">${kinds.map((k) => `<button data-su-filter="${esc(k)}" aria-pressed="${k === filter}">${k === 'all' ? 'All' : KIND[k] || esc(k)}</button>`).join('')}</div>
      ${!d.log ? '<p class="quiet wait">Loading…</p>' : rows.length ? `<ul class="log">${rows.map((x) => `<li><small>${stamp(x.at)}</small><b>${esc(x.name)}${nameOf.get(x.uid) && nameOf.get(x.uid) !== x.name ? ` <small>signed in as ${esc(nameOf.get(x.uid))}</small>` : ''}</b><span>${x.room ? `Room ${esc(x.room)}` : KIND[x.kind] || esc(x.kind)}</span><p>${esc(x.text)}</p></li>`).join('')}</ul>` : '<p class="quiet">Nothing yet.</p>'}
      ${d.log?.length >= size ? '<button data-su="older">Show older</button>' : ''}</div>`;
  }
  function draw() {
    s.watch(true, size);
    const d = s.data;
    if (!d || !store.open) { paint(el, '<p class="banner warn">Connect to the internet to use the superadmin page. The other tabs keep working.</p>'); return; }
    paint(el, `<div class="desks">${lockCard()}${messageCard()}${publishCard()}${studentsCard()}${codesCard(d)}${peopleCard(d)}${adminsCard(d)}
      <div class="card"><h2>Open an earlier backup</h2><p>Puts the rooms, times and every number back to what a backup file says. A backup of the present counts is saved first. Notes written since then stay.</p>
        <label class="button">Choose a backup file<input type="file" data-restore hidden accept=".json,.txt,application/json,text/plain"></label>${note('restore')}</div></div>${logCard(d)}`);
    if (rulesOpen) { rulesOpen = false; const r = el.querySelector('[data-rules]'); if (r) r.open = true; }
  }

  const by = (list, b) => s.data[list].find((x) => x.id === b.dataset.id);
  const run = async (what, card, fn, done) => {
    if (busy) return;
    busy = what; busyCard = card; delete notes[card]; draw();
    try { const r = await fn(); notes[card] = { ok: true, text: typeof done === 'function' ? done(r) : done }; } catch (e) {
      notes[card] = { ok: false, text: e.message };
      if (e.setup) rulesOpen = true;
      if (e.needId) needId = true;
    }
    busy = ''; draw();
  };
  // Finish does not work while the counts are locked.
  const unfinished = () => { const open = store.marksPrivate ? results(store.setup, store.counts).cats.filter((m) => !m.isFinal).map((m) => m.name) : []; return open.length ? `\n\nResults not final yet: ${open.join(', ')}. Press Finish in Script checking before you lock.` : ''; };
  const actions = {
    freeze: () => confirm(`Lock all counts? Nobody can change a number until you reopen them.${unfinished()}`) && run('freeze', 'lock', () => s.freeze(true), 'Counts are locked.'),
    unfreeze: () => run('unfreeze', 'lock', () => s.freeze(false), 'Counts are open again.'),
    planlock: () => run('planlock', 'plan', () => s.lockPlan(true), 'Only superadmins can change the seat plan now.'),
    planopen: () => run('planopen', 'plan', () => s.lockPlan(false), 'The control room can change the seat plan now.'),
    tell() {
      if (!form.message?.trim()) { notes.message = { ok: false, text: 'Write the message first.' }; return draw(); }
      return run('tell', 'message', async () => { await s.tell(form.message); form.message = ''; }, 'Sent. Phones that are offline show it when they connect.');
    },
    untell: () => run('untell', 'message', () => s.untell(), 'The message is gone from every screen.'),
    publish: () => run('publish', 'publish', async () => published(await s.publish()), 'Published. Students see it when they open or reload the page.'),
    district(b) { const n = b.dataset.id; if (!sheet.picked.delete(n)) sheet.picked.add(n); draw(); },
    alldistricts() { sheet.picked = new Set(sheet.list.map((x) => x.district)); draw(); },
    nodistricts() { sheet.picked.clear(); draw(); },
    sendstudents: () => confirm(`Put the information of ${chosen().length} students online? It replaces the list that is there now.`) && run('sendstudents', 'students', async () => { const list = chosen(); await s.putStudents(list, [...sheet.picked].filter(Boolean).sort()); sheet = null; info = await studentsInfo().catch(() => info); return list.length; }, (n) => `${n} students are online. Try one username on the student page.`),
    dropstudents: () => confirm('Delete the student information from the internet? Students can still find their room.\n\nPrint the final results first, because the names of the winners come from this list.') && run('dropstudents', 'students', async () => { await s.putStudents([], []); info = null; }, 'The student information is deleted.'),
    async copyrules() { try { await navigator.clipboard.writeText(publishRules(s.id)); notes.rules = { ok: true, text: 'Copied.' }; } catch { notes.rules = { ok: false, text: 'Select the text and copy it yourself.' }; } rulesOpen = true; draw(); },
    show() { showCodes = !showCodes; draw(); },
    make() { form.volunteer = newCode('vol'); form.control = newCode('ctl'); showCodes = true; notes.codes = { ok: true, text: 'Not saved yet. Press Save codes to start using these.' }; draw(); },
    codes() {
      const c = { volunteer: (form.volunteer ?? s.data.codes.volunteer).trim(), control: (form.control ?? s.data.codes.control).trim() }, old = s.data.codes;
      const wrong = Math.min(c.volunteer.length, c.control.length) < 8 ? 'Each code needs at least 8 characters.' : c.volunteer === c.control ? 'The two codes must be different.' : c.volunteer === old.volunteer && c.control === old.control ? 'These are already the codes in use.' : '';
      if (wrong) { notes.codes = { ok: false, text: wrong }; return draw(); }
      if (!confirm('Save the new codes? Everyone who used a code that changed is signed out, must type the new one, and waits for approval again.')) return;
      return run('codes', 'codes', async () => { await s.setCodes(c); delete form.volunteer; delete form.control; }, 'Codes changed. Give the new ones to your team.');
    },
    remove(b) { const m = by('members', b); if (confirm(`Remove ${m.name}?`)) return run('remove', 'people', () => s.remove(m), `${m.name} is removed. They can ask again with the code, and then wait for approval.`); },
    allow(b) { const m = by('members', b); return run('allow', 'people', () => s.allow(m), `${m.name} can enter the code again, and then waits for approval.`); },
    add() {
      const name = form.newname?.trim(), mail = form.newmail?.trim(), id = needId ? form.newid?.trim() : '';
      if (!name || !/^\S+@\S+\.\S+$/.test(mail || '')) { notes.admins = { ok: false, text: 'Write a name and an email address.' }; return draw(); }
      if (id && !/^[\w-]{10,128}$/.test(id)) { notes.admins = { ok: false, text: 'That ID is not right.' }; return draw(); }
      if (!confirm(`Give ${name} (${mail}) superadmin power?`)) return;
      return run('add', 'admins', async () => { const r = await s.add(name, mail, id); form.newname = form.newmail = form.newid = ''; needId = false; return r; }, (r) => `${name} is a superadmin.${id ? '' : ' An email with a link to choose a password is on its way. It may be in the spam folder.'}${r.canPublish ? '' : ' They cannot publish the seat plan until publishing is set up and they are added again.'}`);
    },
    mail(b) { const a = by('admins', b); return run('mail', 'admins', () => s.forgot(a.email), `Email sent to ${a.email}.`); },
    drop(b) { const a = by('admins', b); if (confirm(`Take superadmin power away from ${a.name}?`)) return run('drop', 'admins', () => s.drop(a), `${a.name} is not a superadmin any more. They have seen the access codes, so change those too.`); },
    older() { size += 100; draw(); },
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.suFilter) { filter = b.dataset.suFilter; draw(); } else actions[b.dataset.su]?.(b);
  });
  el.addEventListener('input', (e) => { if (e.target.dataset.f) form[e.target.dataset.f] = e.target.value; });
  el.addEventListener('change', async (e) => {
    if ('studentfile' in e.target.dataset && e.target.files[0]) {
      const file = e.target.files[0];
      e.target.value = '';
      return run('readstudents', 'students', async () => {
        const read = await readStudents(file), all = new Set(read.list.map((x) => x.district)), want = info?.districts ? info.districts.split(', ') : DHAKA, some = want.filter((x) => all.has(x));
        sheet = { ...read, name: file.name, picked: new Set(some.length ? some : all) };
      }, 'The file is read. Nothing is online yet. Check the numbers, then press the button.');
    }
    if (!('restore' in e.target.dataset) || !e.target.files[0]) return;
    const file = e.target.files[0], text = await file.text();
    e.target.value = '';
    // An old backup also brings back its old seat plan, and people must know that before they press OK.
    let old = null;
    try { old = readBundle(text).setup; } catch { /* restore says what is wrong with the file */ }
    const other = old && JSON.stringify(publicPlan(old).rooms) !== JSON.stringify(publicPlan(store.setup).rooms);
    if (!confirm(`Put everything back to ${file.name}? A backup of the present counts is saved first.${other ? `\n\nWARNING: this file has a different seat plan (${old.rooms.length} rooms, now ${store.setup.rooms.length}). The present seat plan will be replaced, for students too.` : ''}`)) return;
    saveBackup(store);
    run('restore', 'restore', async () => { const r = await s.restore(text); if (r.plan) await updateStudents(); return r; }, (r) => `Done. ${r.changed} ${r.changed === 1 ? 'number' : 'numbers'} changed${r.plan ? ', and the rooms and times are put back' : ''}.`);
  });
  return { draw, stop: () => s.watch(false) };
}
