// Script checking: how many scripts got each mark after every check, the scripts for the second
// check, and the winners. Only the control room and superadmins have this page.
import { CATS, CAT_NAME, catMark, MARKS, MAX_COUNT, PLACES, ARROWS, marksId, prizesId, marking, winnerText, isConflict, regValue, esc, uid, toLatinDigits } from './core.js';
import { $, paint, timeOf, freeze } from './room-editor.js';

const STATE = { none: ['', 'Not started'], first: ['warn', 'First check'], second: ['warn', 'Second check'], rough: ['warn', 'Rough check'], winners: ['warn', 'Winners left'], done: ['ok', 'Winners saved'] };
const scripts = (n) => `${n} ${n === 1 ? 'script' : 'scripts'}`;

export function markingDesk(el, store) {
  let cat = null, seen = null, note = '', move = { from: null, to: null, n: '1' };
  const blank = () => ({ place: '1', name: '', mark: '', arrow: '-' });
  let add = blank();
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
    const rows = MARKS.filter((i) => i >= m.cut || m.final[i] !== null || m.up[i] !== null || m.down[i] !== null).reverse();
    return `<div class="card"><h2>3. Rough check</h2><p class="quiet">Sort the checked scripts again and type each stack. The arrows never change the mark. Count how many scripts in the stack have an up arrow, and how many have a down arrow.</p>
      <table class="data rough"><thead><tr><th>Mark</th><th>Scripts</th><th><span aria-hidden="true">↑</span> Up</th><th><span aria-hidden="true">↓</span> Down</th></tr></thead><tbody>
      ${rows.map((i) => `<tr><th scope="row">${i}<small>${m.second[i]} sent</small></th><td class="${m.final[i] !== null && m.final[i] !== (i >= m.cut ? m.second[i] : 0) ? 'bad' : ''}">${box(`c${i}`, `Rough check, mark ${i}`, m.final[i])}</td><td>${box(`u${i}`, `Mark ${i}, up arrow`, m.up[i])}</td><td>${box(`d${i}`, `Mark ${i}, down arrow`, m.down[i])}</td></tr>`).join('')}</tbody></table>
      ${clashes(MARKS.flatMap((i) => [`c${i}`, `u${i}`, `d${i}`]), (k) => `mark ${k[1]}${{ u: ', up arrow', d: ', down arrow' }[k[0]] || ''}`)}
      ${rows.filter((i) => m.final[i] !== null && (m.up[i] || 0) + (m.down[i] || 0) > m.final[i]).map((i) => `<p class="banner bad">Mark ${i} has more arrows than scripts. Count one arrow for each script.</p>`).join('')}
      ${m.finalTotal === null ? '' : m.finalTotal === m.sent ? `<p class="banner good">All ${scripts(m.sent)} came back.</p>` : `<p class="banner bad"><b>${scripts(Math.abs(m.finalTotal - m.sent))} ${m.finalTotal < m.sent ? 'missing' : 'too many'}.</b> ${m.sent} went to the second check, and the stacks now add up to ${m.finalTotal}.</p>`}</div>`;
  }
  function winnersCard(m) {
    const ready = m.finalTotal !== null;
    if (!store.marksPrivate) return `<div class="card later"><h2>4. Winners</h2>${store.marksRules === 'old' ? '<p class="banner warn"><b>Winners are off until the new security rules are published in Firebase.</b> Until then a volunteer could read the names. The marks above already work.</p>' : '<p class="quiet">Connect to the internet once to open this.</p>'}</div>`;
    const option = (v, now, text) => `<option value="${v}" ${String(now) === String(v) ? 'selected' : ''}>${text}</option>`;
    return `<div class="card"><h2>4. Winners</h2>
      ${ready && m.ranks.length ? `<p class="quiet">To decide the number of prizes, see how many students each line includes. In the same mark, an up arrow comes first and a down arrow last.</p>
      <div class="scroll"><table class="data ranks"><thead><tr><th>Mark</th><th>Scripts</th><th>Students so far</th></tr></thead><tbody>${m.ranks.map((r) => `<tr><th scope="row">${r.mark}${ARROWS[r.arrow]}</th><td>${r.n}</td><td>${r.sum}</td></tr>`).join('')}</tbody></table></div>` : `<p class="quiet">Fill in the rough check to see how many students each mark includes.</p>`}
      ${Object.entries(PLACES).map(([k, name]) => { const list = m.winners.filter((w) => w.place === k); return list.length ? `<h3>${name}</h3><ul class="winners">${list.map((w) => `<li data-in="${w.key}"><b>${esc(w.name)}</b><span>${w.mark === null ? '' : `${w.mark}${ARROWS[w.arrow]}`}</span><button class="link" data-mk-del="${w.key}">Remove</button></li>`).join('')}</ul>` : ''; }).join('')}
      <form data-mk-add class="winadd"><label>Prize<select data-add="place" data-keep="add.place">${Object.entries(PLACES).map(([k, name]) => option(k, add.place, name)).join('')}</select></label>
        <label>Username<input data-add="name" data-keep="add.name" maxlength="50" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(add.name)}"></label>
        <label>Mark<select data-add="mark" data-keep="add.mark">${option('', add.mark, '–')}${[...MARKS].reverse().map((i) => option(i, add.mark, i)).join('')}</select></label>
        <label>Arrow<select data-add="arrow" data-keep="add.arrow">${option('-', add.arrow, 'None')}${option('u', add.arrow, '↑ Up')}${option('d', add.arrow, '↓ Down')}</select></label>
        <button class="primary">Add winner</button></form>
      <p class="quiet">Only the control room and superadmins can see this list.</p></div>`;
  }
  const units = () => Object.fromEntries(CATS.map((c) => [c, marking(store.setup, store.counts, c)]));

  function draw() {
    const all = units();
    cat ||= CATS.find((c) => all[c].used) || CATS[0];
    const m = all[cat];
    paint(el, `<div class="catpick" role="group" aria-label="Category">${CATS.map((c) => `<button class="c-${c}" data-mk-cat="${c}" aria-pressed="${c === cat}"><span>${catMark(c)}${CAT_NAME[c]}</span><small data-live="mk.${c}">${STATE[all[c].state][1]}</small></button>`).join('')}</div>
      <div class="tiles"><div class="tile main"><span>Scripts received in Handover</span><b>${m.received ?? '–'}</b></div><div class="tile"><span>Sent to second check</span><b>${m.sent ?? '–'}</b></div><div class="tile"><span>Winners</span><b>${store.marksPrivate ? m.winners.length : '–'}</b></div></div>
      ${firstCard(m)}${secondCard(m)}${roughCard(m)}${winnersCard(m)}
      <div class="card"><h2>Print</h2><p class="quiet">One page for ${CAT_NAME[cat]} with every number above.</p><div class="row"><button data-do="p-marks">Marks only</button>${store.marksPrivate ? '<button data-do="p-prizes">Marks and winners</button>' : ''}</div></div>`);
    freeze(el, store.frozen, '[data-mk], [data-mv], [data-add], [data-mk-do], [data-mk-del], [data-mk-add] button');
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
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = add.name.trim();
    if (!name) { $('[data-add=name]', el).focus(); return; }
    const twin = CATS.map((c) => [c, marking(store.setup, store.counts, c).winners.find((w) => w.name.toLowerCase() === name.toLowerCase())]).find(([, w]) => w);
    if (twin && !confirm(`${name} is already in ${CAT_NAME[twin[0]]} as ${PLACES[twin[1].place]}. Add again?`)) return;
    store.setValue(prizesId(cat), `${cat}.w${uid()}`, winnerText({ ...add, name }), []);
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
    if (d.mkCat) { cat = d.mkCat; note = ''; move = { from: null, to: null, n: '1' }; add = blank(); draw(); }
    else if (d.mkDel) {
      const key = `${cat}.${d.mkDel}`, w = marking(store.setup, store.counts, cat).winners.find((x) => x.key === d.mkDel);
      if (w && confirm(`Remove ${w.name} from the winners?`)) store.setValue(prizesId(cat), key, null, idsOf(store.room(prizesId(cat)).f[key]));
    } else if (d.mkDo === 'zero') { for (const i of MARKS) if (regValue(reg(`a${i}`)) === null && !isConflict(reg(`a${i}`))) put(`a${i}`, 0); }
    else if (d.mkDo === 'move') {
      const m = marking(store.setup, store.counts, cat), from = +d.from, to = +d.to, n = +toLatinDigits(move.n).trim();
      note = !Number.isInteger(n) || n < 1 ? 'Write how many scripts to move.' : from === to ? 'Choose two different marks.' : n > m.second[from] ? `Mark ${from} has only ${scripts(m.second[from])}.` : '';
      if (!note) { put(`b${from}`, m.second[from] - n); put(`b${to}`, m.second[to] + n); move.n = '1'; }
      draw();
    }
  });
  return { draw, get cat() { return cat; } };
}
