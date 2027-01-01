// Script checking: how many scripts got each mark after every check, the scripts for the second
// check, and the winners. Only the control room and superadmins have this page.
import { CATS, CAT_NAME, catMark, MARKS, MAX_COUNT, PLACES, arrowsText, markText, markProblems, roughKey, readRough, marksId, prizesId, marking, results, DONE, doneText, winnerText, isConflict, regValue, esc, uid, toLatinDigits } from './core.js';
import { $, paint, timeOf, freeze } from './room-editor.js';
import { classOf } from './names.js';

const STATE = { none: ['', 'Not started'], first: ['warn', 'First check'], second: ['warn', 'Second check'], rough: ['warn', 'Rough check'], winners: ['warn', 'Winners left'], done: ['ok', 'Winners saved'] };
const scripts = (n) => `${n} ${n === 1 ? 'script' : 'scripts'}`;

// The results, each category on its own or all together. Also shown under Print & files.
export function resultsCard(store, note) {
  if (!store.marksPrivate) return '<div class="card"><h2>Results report</h2><p class="quiet">This opens together with Winners, after the new security rules are published in Firebase.</p></div>';
  const r = results(store.setup, store.counts), buttons = (c, name) => `<div class="row"><button ${c ? `data-do="p-result" data-cat="${c}"` : 'class="primary" data-do="p-results"'} aria-label="Print ${name}">Print or PDF</button><button data-do="sendresults" ${c ? `data-cat="${c}"` : ''} aria-label="Send ${name}">Send</button></div>`;
  return `<div class="card"><h2>Results report</h2><p class="quiet">Each category becomes final on its own, so you can give its results without waiting for the others. The reports have the winners, so send them only to people who may know them.</p>
  <ul class="reslist">${r.cats.map((m) => `<li><div><b>${catMark(m.cat)}${m.name}</b> <span class="pill ${m.isFinal ? 'ok' : 'warn'}">${m.isFinal ? 'Final' : 'Not final'}</span><small>${m.isFinal ? `${m.winners.length} ${m.winners.length === 1 ? 'winner' : 'winners'}` : esc(m.left.join('; '))}</small>${m.notes.map((x) => `<small>Note: ${esc(x)}</small>`).join('')}</div>${buttons(m.cat, m.name)}</li>`).join('')}
  <li class="whole"><div><b>All categories together</b><small>${r.cats.filter((m) => m.isFinal).length} of ${r.cats.length} final. One page that compares them, then a page for each category.</small></div>${buttons('', 'all categories')}</li></ul>
  <div class="row"><button data-do="winnerscsv">Winners for Excel</button><button data-do="markscsv">Marks for Excel</button></div>${note ? `<p class="banner">${esc(note)}</p>` : ''}</div>`;
}

// The student behind a winner's username, or why nothing can be shown.
const whoLine = (x) => { const about = x.who && [x.who.n, classOf(x.who), x.who.d].filter(Boolean).map(esc).join(', ');
  return x.state === 'ok' ? `<small>${about}</small>` : x.state === 'asking' ? '<small>Looking for the name…</small>'
    : x.state === 'other' ? `<small class="odd"><b>This username is in ${CAT_NAME[x.cat]}:</b> ${about}</small>`
      : x.state === 'none' ? '<small class="odd"><b>Not in the student list.</b> Check the number on the script.</small>' : '<small>Name not available now</small>'; };

export function markingDesk(el, store, names) {
  let cat = null, seen = null, note = '', move = { from: null, to: null, n: '1' }, said = null;
  const blank = () => ({ place: '1', name: '', row: '' });
  const emptyPile = (mark = null) => ({ mark, up: '', down: '', n: '' });
  let add = blank(), pile = emptyPile();
  const reg = (key) => store.room(marksId(cat)).f[`${cat}.${key}`];
  const idsOf = (r) => (r?.h || []).map((h) => h.id);
  const put = (key, v, ids = idsOf(reg(key))) => store.setValue(marksId(cat), `${cat}.${key}`, v, ids);

  // One box. "value" is what it shows, which for the second check can come from the first.
  const box = (key, label, value) => {
    const r = reg(key), clash = isConflict(r);
    return `<input inputmode="numeric" maxlength="4" data-mk="${key}" data-keep="mk.${cat}.${key}" aria-label="${label}" value="${clash ? '' : value ?? ''}" placeholder="–" ${clash ? 'class="clash"' : ''}>`;
  };
  const clashes = (keys, name) => keys.filter((k) => isConflict(reg(k))).map((k) => `<p class="banner bad">Two different numbers for ${name(k)}: ${reg(k).h.map((h) => `${h.v ?? 'blank'} (${esc(h.by)}, ${timeOf(h.at)})`).join(' and ')}. Count again and type the right one.</p>`).join('');
  const stacks = (step, m, values, label) => `<div class="stacks">${MARKS.map((i) => { const old = step === 'b' && m.first[i] !== null && values[i] !== m.first[i];
    return `<label class="${m.cut !== null && i >= m.cut ? 'go' : ''}"><span>Mark ${i}</span>${box(step + i, `${label}, mark ${i}`, values[i])}<small>${old ? `was ${m.first[i]}` : ''}</small></label>`; }).join('')}</div>`;

  function firstCard(m) {
    const empty = m.first.filter((v) => v === null).length;
    const check = m.firstTotal === null ? '' : m.received === null ? '<p class="banner warn">No scripts are entered under Handover for this category yet, so the total cannot be compared.</p>'
      : m.firstTotal === m.received ? `<p class="banner ${m.waiting ? 'warn' : 'good'}">Total ${m.firstTotal}. It matches the scripts received in Handover${m.waiting ? `, but ${m.waiting} ${m.waiting === 1 ? 'room has' : 'rooms have'} not come in yet` : ''}.</p>`
        : `<p class="banner bad"><b>${scripts(Math.abs(m.firstTotal - m.received))} ${m.firstTotal < m.received ? 'missing' : 'too many'}.</b> The stacks add up to ${m.firstTotal}, and Handover has ${m.received}${m.waiting ? ` with ${m.waiting} ${m.waiting === 1 ? 'room' : 'rooms'} still to come` : ''}. Count the stacks again.</p>`;
    return `<div class="card"><h2>1. First check</h2><p class="quiet">Sort the scripts into 9 stacks by mark. Type how many are in each stack.</p>
      ${stacks('a', m, m.first, 'First check')}${clashes(MARKS.map((i) => `a${i}`), (k) => `mark ${k[1]}`)}
      ${empty && empty < 9 ? `<div class="row"><button data-mk-do="zero">Put 0 in the ${empty === 1 ? 'empty box' : `${empty} empty boxes`}</button></div>` : ''}${check}</div>`;
  }
  function secondCard(m) {
    if (m.firstTotal === null) return '<div class="card later"><h2>2. Second check</h2><p class="quiet">Fill in all 9 stacks of the first check to open this.</p></div>';
    const options = (v) => MARKS.map((i) => `<option value="${i}" ${v === i ? 'selected' : ''}>${i}</option>`).join('');
    const from = move.from ?? Math.max(0, (m.cut ?? 1) - 1), to = move.to ?? Math.min(8, from + 1);
    return `<div class="card"><h2>2. Second check</h2>
      <label class="cinum"><span>Cutmark: this mark or more goes to the second check</span>${box('cut', 'Cutmark', m.cut)}</label>${clashes(['cut'], () => 'the cutmark')}
      ${m.cut === null ? '' : `<p><b>${scripts(m.sent)}</b> ${m.sent === 1 ? 'goes' : 'go'} to the second check.${m.cut > 0 ? ` Look at the stack with mark ${m.cut - 1} once more, in case a correct answer was missed.` : ''}</p>
      <h3>A mark was corrected</h3><div class="row moves"><label class="inline">Move <input inputmode="numeric" maxlength="4" data-mv="n" data-keep="mv.n" aria-label="How many scripts to move" value="${esc(move.n)}"></label><label class="inline">from mark <select data-mv="from" data-keep="mv.from" aria-label="From mark">${options(from)}</select></label><label class="inline">to mark <select data-mv="to" data-keep="mv.to" aria-label="To mark">${options(to)}</select></label><button data-mk-do="move" data-from="${from}" data-to="${to}">Move</button></div>${note ? `<p class="banner warn">${esc(note)}</p>` : ''}
      <h3>Scripts now</h3><p class="quiet">The first numbers are kept. You can also type here. Clear a box to go back to its first number.</p>
      ${stacks('b', m, m.second, 'Second check')}${clashes(MARKS.map((i) => `b${i}`), (k) => `mark ${k[1]}`)}
      ${m.secondTotal === m.firstTotal ? '' : `<p class="banner bad"><b>The total changed from ${m.firstTotal} to ${m.secondTotal}.</b> When a script leaves one stack it must join another.</p>`}`}</div>`;
  }
  function roughCard(m) {
    if (m.firstTotal === null || m.cut === null) return '<div class="card later"><h2>3. Rough check</h2><p class="quiet">Set the cutmark to open this.</p></div>';
    const name = (r) => `${r.mark}${arrowsText(r.net)}`, spoken = (r) => `Rough check, mark ${r.mark}${r.net ? `, ${Math.abs(r.net)} ${r.net > 0 ? 'up' : 'down'} ${Math.abs(r.net) === 1 ? 'arrow' : 'arrows'}` : ', no arrow'}`;
    const empty = m.rough.filter((r) => r.n === null && r.mark >= m.cut).length, mark = pile.mark ?? m.cut, net = netOf();
    return `<div class="card"><h2>3. Rough check</h2><p class="quiet">Sort the checked scripts again by mark, then by arrows. An up and a down arrow on the same script cancel out, so 1 up and 2 down is the same as 1 down. Arrows never change the mark. If a mark was corrected, use Move above.</p>
      <div class="scroll"><table class="data rough"><thead><tr><th>Mark</th><th>Scripts</th><th>Whole mark</th></tr></thead><tbody>
      ${m.rough.map((r) => { const got = m.final[r.mark], full = got !== null && !m.rough.some((x) => x.mark === r.mark && x.n === null), top = m.rough.find((x) => x.mark === r.mark) === r, size = m.rough.filter((x) => x.mark === r.mark).length;
    return `${top && r.mark === m.cut - 1 ? '<tr class="under"><td colspan="3">Under the cutmark. Fill in only if you sort these too.</td></tr>' : ''}<tr class="${top ? 'lead' : ''}"><th scope="row">${name(r)}</th><td>${box(r.key, spoken(r), r.n)}</td>${top ? `<td rowspan="${size}" class="${full && got !== m.second[r.mark] ? 'bad' : ''}">${got ?? '–'} of ${m.second[r.mark]}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>
      ${clashes(m.rough.map((r) => r.key), (k) => name(readRough(k)))}
      ${empty ? `<div class="row"><button data-mk-do="zero-rough">Put 0 in the ${empty === 1 ? 'empty box' : `${empty} empty boxes`} from mark ${m.cut} up</button></div>` : ''}
      <form data-mk-pile class="winadd pile"><h3>Add scripts with arrows</h3>
        <label>Mark<select data-pile="mark" data-keep="pile.mark">${MARKS.map((i) => `<option value="${i}" ${i === mark ? 'selected' : ''}>${i}</option>`).reverse().join('')}</select></label>
        ${[['up', '↑ Up arrows', '0'], ['down', '↓ Down arrows', '0'], ['n', 'Scripts', '–']].map(([k, text, hint]) => `<label>${text}<input inputmode="numeric" maxlength="${k === 'n' ? 4 : 2}" data-pile="${k}" data-keep="pile.${k}" autocomplete="off" placeholder="${hint}" value="${esc(pile[k])}"></label>`).join('')}
        <button class="primary">Add to ${mark}${arrowsText(net)}</button></form>
      ${said ? `<p class="banner ${said.bad ? 'warn' : 'good'}">${esc(said.text)}</p>` : ''}
      <p class="quiet">To correct a line, type the right number in its box. Clear the box to remove a line with arrows.</p>
      ${m.finalTotal === null ? '' : m.finalTotal === m.expected ? `<p class="banner good">All ${scripts(m.expected)} came back.</p>` : `<p class="banner bad"><b>${scripts(Math.abs(m.finalTotal - m.expected))} ${m.finalTotal < m.expected ? 'missing' : 'too many'}.</b> There should be ${m.expected}, and the lines add up to ${m.finalTotal}.</p>`}</div>`;
  }
  function winnersCard(m) {
    const ready = m.finalTotal !== null;
    if (!store.marksPrivate) return `<div class="card later"><h2>4. Winners</h2>${store.marksRules === 'old' ? '<p class="banner warn"><b>Winners are off until the new security rules are published in Firebase.</b> Until then a volunteer could read the names. The marks above already work.</p>' : '<p class="quiet">Connect to the internet once to open this.</p>'}</div>`;
    const option = (v, now, text) => `<option value="${v}" ${String(now) === String(v) ? 'selected' : ''}>${text}</option>`;
    return `<div class="card"><h2>4. Winners</h2>
      ${ready && m.ranks.length ? `<p class="quiet">To decide the number of prizes, see how many students each line includes. A higher mark always comes first. In the same mark, more up arrows come first and more down arrows last.</p>
      <div class="scroll"><table class="data ranks"><thead><tr><th>Mark</th><th>Scripts</th><th>Students so far</th></tr></thead><tbody>${m.ranks.map((r) => `<tr><th scope="row">${r.mark}${arrowsText(r.net)}</th><td>${r.n}</td><td>${r.sum}</td></tr>`).join('')}</tbody></table></div>` : `<p class="quiet">Fill in the rough check to see how many students each mark includes.</p>`}
      ${Object.entries(PLACES).map(([k, name]) => { const list = m.winners.filter((w) => w.place === k); return list.length ? `<h3>${name} (${list.length})</h3><ul class="winners">${list.map((w) => `<li data-in="${w.key}"><div><b>${esc(w.name)}</b>${whoLine(names.get(cat, w.name))}</div><span>${markText(w)}</span><button class="link" data-mk-del="${w.key}">Remove</button></li>`).join('')}</ul>` : ''; }).join('')}
      ${m.winners.length ? markProblems({ ...m, received: null, clashes: 0, secondTotal: m.firstTotal, finalTotal: m.finalTotal === null ? null : m.expected }).map((x) => `<p class="banner warn">Check again: ${esc(x)}.</p>`).join('') : ''}
      <p class="quiet">Every prize can have as many winners as you need. Add them one by one.</p>
      <form data-mk-add class="winadd"><label>Prize<select data-add="place" data-keep="add.place">${Object.entries(PLACES).map(([k, name]) => option(k, add.place, name)).join('')}</select></label>
        <label>Username<input data-add="name" data-keep="add.name" inputmode="numeric" maxlength="20" autocomplete="off" placeholder="Numbers only" value="${esc(add.name)}"></label>
        <label>Mark<select data-add="row" data-keep="add.row">${option('', add.row, '–')}${m.rough.map((r) => option(r.key, add.row, `${r.mark}${arrowsText(r.net)}`)).join('')}</select></label>
        ${typedName() ? `<p class="typed">${whoLine(names.get(cat, typedName()))}</p>` : ''}<button class="primary">Add winner</button></form>
      <p class="quiet">Only the control room and superadmins can see this list.</p>${finish(m)}</div>`;
  }
  // The last step. The category is then final, whatever the other categories are doing.
  function finish(m) {
    const r = results(store.setup, store.counts).cats.find((x) => x.cat === cat);
    if (!r || !m.winners.length) return '';
    if (r.isFinal) return `<div class="banner good"><b>${r.name} is final.</b> You can give its results now. If you change a winner, press Finish again.<div class="row"><button class="primary" data-do="p-result" data-cat="${cat}">Print ${r.name} results</button></div></div>`;
    if (!r.ready) return `<p class="banner warn"><b>Before ${r.name} can be final:</b> ${esc(r.left.join('; '))}.</p>`;
    return `<div class="banner"><b>${m.reopened ? 'The winners changed after Finish was pressed.' : 'Is every winner in the list?'}</b> Then finish ${r.name}. You do not need to wait for the other categories.<div class="row"><button class="primary" data-mk-do="finish">Finish ${r.name}</button></div></div>`;
  }
  // The username in the box, once somebody stopped typing it.
  let settled = '', wait;
  const typedName = () => { const t = toLatinDigits(add.name).trim(); return t && t === settled ? t : ''; };
  const units = () => Object.fromEntries(CATS.map((c) => [c, marking(store.setup, store.counts, c)]));

  function draw(sent = '') {
    const all = units(), isFinal = new Set(results(store.setup, store.counts).cats.filter((x) => x.isFinal).map((x) => x.cat));
    cat ||= CATS.find((c) => all[c].used) || CATS[0];
    const m = all[cat];
    paint(el, `<div class="catpick" role="group" aria-label="Category">${CATS.map((c) => `<button class="c-${c}" data-mk-cat="${c}" aria-pressed="${c === cat}"><span>${catMark(c)}${CAT_NAME[c]}</span><small data-live="mk.${c}">${isFinal.has(c) ? 'Final' : STATE[all[c].state][1]}</small></button>`).join('')}</div>
      <div class="tiles"><div class="tile main"><span>Scripts received in Handover</span><b>${m.received ?? '–'}</b></div><div class="tile"><span>Sent to second check</span><b>${m.sent ?? '–'}</b></div><div class="tile"><span>Winners</span><b>${store.marksPrivate ? m.winners.length : '–'}</b></div></div>
      ${firstCard(m)}${secondCard(m)}${roughCard(m)}${winnersCard(m)}
      ${resultsCard(store, sent)}
      <div class="card"><h2>Marks without winners</h2><p class="quiet">One page with the numbers of ${CAT_NAME[cat]}, safe to show to anybody in the room.</p><div class="row"><button data-do="p-marks">Print marks only</button></div></div>`);
    freeze(el, store.frozen, '[data-mk], [data-mv], [data-add], [data-pile], [data-mk-do], [data-mk-del], [data-mk-add] button');
  }

  // The scripts of one pile, by the arrows on each script. Up and down arrows cancel out.
  const netOf = () => (+toLatinDigits(pile.up).trim() || 0) - (+toLatinDigits(pile.down).trim() || 0);
  function addPile() {
    const m = marking(store.setup, store.counts, cat), mark = pile.mark ?? m.cut, n = +toLatinDigits(pile.n).trim(), net = netOf(), whole = (v) => /^\d{0,2}$/.test(toLatinDigits(v).trim());
    const key = roughKey(mark, net), name = `${mark}${arrowsText(net)}`, old = reg(key);
    const wrong = !whole(pile.up) || !whole(pile.down) ? 'Write the arrows as numbers.' : !Number.isInteger(n) || n < 1 ? 'Write how many scripts there are.'
      : isConflict(old) ? `Settle the two different numbers for ${name} first.` : '';
    if (wrong) { said = { bad: true, text: wrong }; draw(); return; }
    const before = regValue(old) || 0, now = Math.min(before + n, MAX_COUNT);
    put(key, now);
    said = { text: before ? `${scripts(n)} added to ${name}. It now has ${now}.` : `${name} has ${scripts(now)}.` };
    pile = emptyPile(mark);
    draw();
  }

  el.addEventListener('focusin', (e) => { const key = e.target.dataset.mk; if (key && seen?.key !== cat + key) seen = { key: cat + key, ids: idsOf(reg(key)) }; });
  el.addEventListener('change', (e) => {
    const key = e.target.dataset.mk;
    if (!key) return;
    const text = toLatinDigits(e.target.value).trim(), old = reg(key), clash = isConflict(old);
    const ids = !clash && seen?.key === cat + key ? seen.ids : idsOf(old);
    seen = null;
    if (!/^\d{0,4}$/.test(text) || (clash && !text) || (key === 'cut' && +text > 8)) { e.target.value = e.target.defaultValue; return; }
    const v = text === '' ? null : Math.min(+text, MAX_COUNT);
    if (!clash && v === regValue(old)) { e.target.value = text === '' ? e.target.defaultValue : v; if (text === '') draw(); return; }
    // Typing the number that is already shown from the first check changes nothing.
    if (!clash && key[0] === 'b' && regValue(old) === null && v === regValue(reg(`a${key[1]}`))) { e.target.value = v; return; }
    said = null;
    put(key, v, ids);
    seen = { key: cat + key, ids: idsOf(reg(key)) };
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.dataset.mk) return;
    e.preventDefault();
    const boxes = [...el.querySelectorAll('[data-mk]')], next = boxes[boxes.indexOf(e.target) + 1]?.dataset.mk;
    e.target.blur();
    $(`[data-mk="${next}"]`, el)?.focus();
  });
  el.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (d.mv) { move[d.mv] = d.mv === 'n' ? e.target.value : +e.target.value; note = ''; if (d.mv !== 'n') draw(); }
    if (d.add) add[d.add] = e.target.value;
    if (d.add === 'name') {
      clearTimeout(wait);
      if (settled) { settled = ''; draw(); }
      wait = setTimeout(() => { const t = toLatinDigits(add.name).trim(); if (/^\d{6,9}$/.test(t)) { settled = t; draw(); } }, 500);
    }
    if (d.pile) { pile[d.pile] = d.pile === 'mark' ? +e.target.value : e.target.value; said = null; draw(); }
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('[data-mk-pile]')) { addPile(); return; }
    const name = toLatinDigits(add.name).trim(), row = readRough(add.row), field = $('[data-add=name]', el);
    field.setCustomValidity(/^\d+$/.test(name) ? '' : 'Write the username with numbers only.');
    if (!field.reportValidity()) { field.addEventListener('input', () => field.setCustomValidity(''), { once: true }); return; }
    const twin = CATS.map((c) => [c, marking(store.setup, store.counts, c).winners.find((w) => w.name === name)]).find(([, w]) => w);
    if (twin && !confirm(`${name} is already in ${CAT_NAME[twin[0]]} as ${PLACES[twin[1].place]}. Add again?`)) return;
    store.setValue(prizesId(cat), `${cat}.w${uid()}`, winnerText({ place: add.place, mark: row ? row.mark : null, net: row ? row.net : 0, name }), []);
    add = { ...blank(), place: add.place };
    draw();
    const box = $('[data-add=name]', el); box.value = ''; box.focus();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'), d = b?.dataset;
    if (!d) return;
    // iPhones keep the cursor in the box when a button is tapped, so save the typed number first.
    if (el.contains(document.activeElement) && document.activeElement.matches('[data-mk]')) document.activeElement.blur();
    seen = null;
    if (d.mkCat) { cat = d.mkCat; note = ''; move = { from: null, to: null, n: '1' }; add = blank(); pile = emptyPile(); said = null; draw(); }
    else if (d.mkDel) {
      const key = `${cat}.${d.mkDel}`, w = marking(store.setup, store.counts, cat).winners.find((x) => x.key === d.mkDel);
      if (w && confirm(`Remove ${w.name} from the winners?`)) store.setValue(prizesId(cat), key, null, idsOf(store.room(prizesId(cat)).f[key]));
    } else if (d.mkDo === 'finish') { const key = `${cat}.${DONE}`; store.setValue(prizesId(cat), key, doneText(marking(store.setup, store.counts, cat).winners), idsOf(store.room(prizesId(cat)).f[key])); }
    else if (d.mkDo === 'zero') { for (const i of MARKS) if (regValue(reg(`a${i}`)) === null && !isConflict(reg(`a${i}`))) put(`a${i}`, 0); }
    else if (d.mkDo === 'zero-rough') { const m = marking(store.setup, store.counts, cat); for (const r of m.rough) if (r.n === null && r.mark >= m.cut && !isConflict(reg(r.key))) put(r.key, 0); }
    else if (d.mkDo === 'move') {
      const m = marking(store.setup, store.counts, cat), from = +d.from, to = +d.to, n = +toLatinDigits(move.n).trim();
      note = !Number.isInteger(n) || n < 1 ? 'Write how many scripts to move.' : from === to ? 'Choose two different marks.' : n > m.second[from] ? `Mark ${from} has only ${scripts(m.second[from])}.` : '';
      if (!note) { put(`b${from}`, m.second[from] - n); put(`b${to}`, m.second[to] + n); move.n = '1'; }
      draw();
    }
  });
  return { draw, get cat() { return cat; } };
}
