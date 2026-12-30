// Handover: the control room counts each room's answer scripts when they arrive, and compares with the students present.
import { finds, CATS, CAT_NAME, catMark, MAX_COUNT, checkId, checkIns, isConflict, regValue, dhakaNow, clock, esc, toLatinDigits } from './core.js';
import { $, paint, timeOf, freeze } from './room-editor.js';

const STATE = { waiting: ['', 'Waiting'], part: ['warn', 'Not finished'], bad: ['bad', 'Does not match'], novol: ['warn', 'No volunteer count'], ok: ['ok', 'Matches'] };
const FILTERS = { all: ['All', () => true], waiting: ['Waiting', (u) => u.state === 'waiting'], bad: ['Do not match', (u) => u.state === 'bad'], part: ['Not finished', (u) => u.state === 'part' || u.state === 'novol'], ok: ['Match', (u) => u.state === 'ok'] };
export function checkIn(el, store) {
  let openRoom = null, pick = null, filter = 'all', query = '', seen = null;
  const reg = (u, key) => store.room(checkId(u.room.id)).f[key];
  const idsOf = (r) => (r?.h || []).map((h) => h.id);

  // Follow the clock: the last exam that has started. A choice made by hand lasts until the clock
  // moves on, and nothing changes while a room is open.
  function now(units) {
    const starts = [...new Set(units.map((u) => u.start))].sort(), t = dhakaNow();
    const hm = `${String(Math.floor(t.at / 60)).padStart(2, '0')}:${String(t.at % 60).padStart(2, '0')}`;
    const auto = (t.date === store.setup.event.date && starts.filter((x) => x && x <= hm).at(-1)) || starts[0];
    if (pick && (!starts.includes(pick.start) || (!openRoom && pick.auto !== auto))) pick = null;
    return { starts, auto, start: pick?.start ?? auto };
  }

  function result(u, row) {
    const r = reg(u, `${row.cat}.scripts`);
    if (row.clash) return `<p class="banner bad">Two different counts: ${r.h.map((h) => `${h.v ?? 'blank'} (${esc(h.by)}, ${timeOf(h.at)})`).join(' and ')}. Count again and type the right number.</p>`;
    if (row.got === null) return '';
    if (row.unsettled) return '<p class="banner warn">The volunteers entered two different numbers for Present. Settle that first under Live counts.</p>';
    if (row.said === null) return '<p class="banner warn">The volunteer has not filled in Present yet.</p>';
    if (!row.diff) return `<p class="banner good">Matches: ${row.said} students present.</p>`;
    const n = Math.abs(row.diff);
    return `<p class="banner bad"><b>${n} ${n === 1 ? 'script' : 'scripts'} ${row.diff < 0 ? 'missing' : 'too many'}.</b> The volunteer entered ${row.said} students present, you counted ${row.got} scripts. Count again.</p>`;
  }
  function card(u) {
    const brought = reg(u, `${u.rows[0].cat}.scriptsBy`), by = isConflict(brought) ? brought.h.map((h) => h.v).filter(Boolean).join(' or ') : regValue(brought) || '';
    const names = [...new Set([...store.people.map((p) => p.name), ...Object.values(store.room(u.room.id).f).flatMap((r) => r.h.map((h) => h.by))])].filter(Boolean).sort();
    return `<div class="card checkin" data-in="${esc(u.room.id)}"><div class="roomhead"><div><h2>Room ${esc(u.room.name)}</h2><p class="quiet">${esc(u.room.where)} <span class="pill ${STATE[u.state][0]}">${STATE[u.state][1]}</span></p></div><button data-ci-close>Close</button></div>
      <p class="quiet">Count the scripts first. The volunteer's number shows after you type yours, so the two counts stay independent.</p>
      <div class="cicats">${u.rows.map((row) => { const key = `${row.cat}.scripts`; return `<div class="cicat c-${row.cat}"><h3>${catMark(row.cat)}${CAT_NAME[row.cat]}</h3>
        <label class="cinum"><span>Answer scripts received</span><input inputmode="numeric" maxlength="4" data-ci="${key}" data-keep="ci.${key}" aria-label="${CAT_NAME[row.cat]} Answer scripts" value="${row.clash ? '' : row.got ?? ''}" placeholder="–"></label>${result(u, row)}</div>`; }).join('')}</div>
      <label>Brought by<input data-ci-by data-keep="ci.by" maxlength="60" list="ci-names" autocomplete="off" value="${esc(by)}" placeholder="Volunteer's name"></label><datalist id="ci-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${u.receivers.length ? `<p class="quiet">Received by ${u.receivers.map(esc).join(', ')}, ${timeOf(u.at)}</p>` : ''}
      <div class="row"><button class="primary" data-ci-next>Received, next room</button><button data-open="${esc(u.room.id)}">See the volunteer's report</button></div></div>`;
  }

  const choose = (start) => { const v = now(units()); pick = { start: start ?? v.start, auto: v.auto }; };
  const units = () => checkIns(store.setup, store.counts);
  function current() { const all = units(), v = now(all); return all.find((u) => u.room.id === openRoom && u.start === v.start); }
  function draw() {
    const all = units(), v = now(all), here = all.filter((u) => u.start === v.start);
    const n = (s) => here.filter((u) => u.state === s).length, open = here.find((u) => u.room.id === openRoom);
    const list = here.filter((u) => FILTERS[filter][1](u) && finds([u.room.name, u.room.where], query));
    const catsAt = (s) => CATS.filter((c) => all.some((u) => u.start === s && u.rows.some((r) => r.cat === c))).map((c) => CAT_NAME[c]).join(', ');
    paint(el, `${v.starts.length > 1 ? `<div class="chips">${v.starts.map((s) => `<button data-ci-start="${s}" aria-pressed="${s === v.start}">${s ? clock(s, 'en') : 'No time set'} ${catsAt(s)}</button>`).join('')}</div>` : ''}
      <div class="tiles"><div class="tile main"><span>Rooms received and matching</span><b data-live="ok">${n('ok')} of ${here.length}</b><progress data-live="bar" max="${here.length || 1}" value="${n('ok')}"></progress></div>
        <div class="tile ${n('bad') ? 'bad' : ''}"><span>Do not match</span><b data-live="bad">${n('bad')}</b></div><div class="tile"><span>Still to come</span><b data-live="left">${n('waiting')}</b></div></div>
      ${open ? card(open) : ''}
      <input type="search" data-ci-search data-keep="ci.search" placeholder="Which room has arrived?" aria-label="Search rooms to receive" value="${esc(query)}">
      <div class="chips">${Object.entries(FILTERS).map(([k, [name, f]]) => `<button data-ci-filter="${k}" aria-pressed="${k === filter}">${name} ${here.filter(f).length}</button>`).join('')}</div>
      <div class="roomgrid">${list.map((u) => `<button class="roombtn" data-ci-room="${esc(u.room.id)}"><b>${esc(u.room.name)}</b><small>${esc(u.room.where)}</small><span class="marks">${u.rows.map((r) => `${catMark(r.cat)}<span title="${CAT_NAME[r.cat]}">${r.cat}</span>`).join('')}</span><em class="${STATE[u.state][0]}" data-live="${esc(u.room.id)}">${STATE[u.state][1]}</em></button>`).join('') || '<p>No rooms here.</p>'}</div>`);
    freeze(el, store.frozen, '[data-ci], [data-ci-by]');
  }

  el.addEventListener('focusin', (e) => { const key = e.target.dataset.ci, u = key && current(); if (u && seen?.key !== key) seen = { key, ids: idsOf(reg(u, key)) }; });
  el.addEventListener('change', (e) => {
    const d = e.target.dataset, u = (d.ci || 'ciBy' in d) && current();
    if (!u) return;
    if (d.ci) {
      const text = toLatinDigits(e.target.value).trim(), old = reg(u, d.ci), clash = isConflict(old);
      const ids = !clash && seen?.key === d.ci ? seen.ids : idsOf(old);
      seen = null;
      if (!/^\d{0,4}$/.test(text) || (clash && !text)) { e.target.value = e.target.defaultValue; return; }
      const v = text === '' ? null : Math.min(+text, MAX_COUNT);
      if (!clash && v === regValue(old)) { e.target.value = v ?? ''; return; }
      store.setValue(checkId(u.room.id), d.ci, v, ids);
      seen = { key: d.ci, ids: idsOf(reg(u, d.ci)) };
    } else for (const { cat } of u.rows) { const key = `${cat}.scriptsBy`; if (!isConflict(reg(u, key)) && (regValue(reg(u, key)) || '') === e.target.value.trim()) continue; store.setValue(checkId(u.room.id), key, e.target.value.trim() || null, idsOf(reg(u, key))); }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target.dataset.ci || 'ciBy' in e.target.dataset)) return;
    e.preventDefault();
    const all = [...el.querySelectorAll('[data-ci], [data-ci-by]')];
    (all[all.indexOf(e.target) + 1] || $('[data-ci-next]', el)).focus();
  });
  el.addEventListener('input', (e) => { if ('ciSearch' in e.target.dataset) { query = e.target.value; draw(); } });
  el.addEventListener('click', (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    // iPhones keep the cursor in the box when a button is tapped, so save the typed number first.
    if (el.contains(document.activeElement) && document.activeElement.matches('[data-ci], [data-ci-by]')) document.activeElement.blur();
    seen = null;
    if (d.ciRoom) { choose(); openRoom = d.ciRoom; draw(); $('.checkin', el).scrollIntoView({ block: 'start' }); $('[data-ci]', el).focus({ preventScroll: true }); }
    else if ('ciClose' in d) { openRoom = null; draw(); }
    else if ('ciNext' in d) { openRoom = null; query = ''; draw(); const s = $('[data-ci-search]', el); s.value = ''; s.focus(); }
    else if (d.ciFilter) { filter = d.ciFilter; draw(); }
    else if ('ciStart' in d) { openRoom = null; choose(d.ciStart); draw(); }
  });
  return draw;
}
