import { clock, day, CATS, catMark, placeText, floorPicture, CAT_NAME, CAT_NAME_BN, parseRoll, lookup, esc, toBanglaDigits } from './core.js';
import { getPlan, lastPlan, getStudent } from './plan.js';
import { appear, pop, smooth } from './motion.js';

const T = {
  bn: { by: 'তৈরি করেছে', team: 'বিডিএমও একাডেমিক টিম',
    title: 'তোমার রুম কোথায়?', category: 'তোমার ক্যাটাগরি', roll: 'ইউজারনেম (রোল নম্বর)', go: 'রুম দেখাও', help: 'সমস্যা হলে হেল্প ডেস্কে যোগাযোগ করো।', home: 'প্রথম পাতা', other: 'English',
    room: 'রুম', rollShort: 'রোল', time: 'সময়', venue: 'কেন্দ্র', noTime: 'সময় হেল্প ডেস্কে জেনে নাও',
    pick: 'আগে তোমার ক্যাটাগরি বেছে নাও।', bad: 'রোল নম্বরটি ঠিক নয়। প্রবেশপত্র দেখে আবার লেখো।',
    none: (c, r) => `${c} ক্যাটাগরিতে রোল ${r} পাওয়া যায়নি। প্রবেশপত্র মিলিয়ে দেখো, তারপর হেল্প ডেস্কে যাও।`,
    found: (c, r) => `রোল ${r} মিলছে ${c} ক্যাটাগরির তালিকায়। প্রবেশপত্রে কি ${c} লেখা আছে?`,
    check: (c) => `প্রবেশপত্রে ক্যাটাগরি ${c} লেখা আছে কি না মিলিয়ে নাও। অন্য ক্যাটাগরিতে এই রোলের রুম আলাদা হতে পারে।`,
    cls: 'শ্রেণি', district: 'জেলা', division: 'বিভাগ', noMatch: (c) => `এই ইউজারনেম আর ${c} ক্যাটাগরি আমাদের তালিকায় একসঙ্গে মেলেনি। প্রবেশপত্র মিলিয়ে দেখো। দুটোই ঠিক থাকলে হেল্প ডেস্কে যাও।`,
    prefix: (c) => `তুমি ${c} ক্যাটাগরির রোল লিখেছ।`, change: (c) => `${c} দেখাও`,
    load: 'আসন তালিকা আনা হচ্ছে…', fail: 'আসন তালিকা লোড হয়নি। ইন্টারনেট চালু করে আবার চেষ্টা করো।',
    ready: 'এই পাতা এখন ইন্টারনেট ছাড়াও চলবে।', old: 'ইন্টারনেট নেই। শেষবার লোড হওয়া তালিকা দেখানো হচ্ছে।',
  },
  en: { by: 'Created by', team: 'BdMO Academic Team',
    title: 'Where is your room?', category: 'Your category', roll: 'Username (roll number)', go: 'Show my room', help: 'Any problem? Go to the help desk.', home: 'Home', other: 'বাংলা',
    room: 'Room', rollShort: 'Roll', time: 'Time', venue: 'Venue', noTime: 'Ask the help desk for the time',
    pick: 'Choose your category first.', bad: 'That is not a roll number. Check your admit card and type it again.',
    none: (c, r) => `Roll ${r} is not in ${c}. Check your admit card, then go to the help desk.`,
    found: (c, r) => `Roll ${r} fits the ${c} list. Does your admit card say ${c}?`,
    check: (c) => `Make sure your admit card says ${c}. The same roll can have a different room in another category.`,
    cls: 'Class', district: 'District', division: 'Division', noMatch: (c) => `This username and the category ${c} do not match in our list. Check your admit card. If both are right, go to the help desk.`,
    prefix: (c) => `You typed a ${c} roll number.`, change: (c) => `Show ${c}`,
    load: 'Getting the seat list…', fail: 'The seat list did not load. Turn on the internet and try again.',
    ready: 'This page now works without internet.', old: 'No internet. Showing the last seat list this phone loaded.',
  },
};
const $ = (s) => document.querySelector(s);
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

let lang = read('bdmo.lang') === 'en' ? 'en' : 'bn';
const last = lastPlan(); // only for the heading, until the plan is checked
let plan = null, cat = null, shown = null, stale = false, ready = false, failed = false;
const t = () => T[lang];
const num = (s) => (lang === 'bn' ? toBanglaDigits(s) : String(s));
const catName = (c) => (lang === 'bn' ? CAT_NAME_BN : CAT_NAME)[c];
const pickText = (en, bn) => (lang === 'bn' ? bn || en : en || bn);

function render() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t()[e.dataset.t]; });
  $('#lang').textContent = t().other;
  $('#lang').lang = lang === 'bn' ? 'en' : 'bn';
  $('#cats').innerHTML = CATS.map((c) =>
    `<label class="cat"><input type="radio" name="cat" value="${c}" ${c === cat ? 'checked' : ''}><span class="c-${c}">${catMark(c)}${catName(c)}</span></label>`).join('');
  if (plan || last) {
    const e = (plan || last).event;
    $('#event').innerHTML = `<p><b>${esc(pickText(e.name, e.nameBn))}</b></p><p>${esc(day(e.date, lang))}</p>`;
  }
  $('#event').hidden = failed && !plan;
  $('#offline').textContent = failed && !plan ? '' : stale ? t().old : ready ? t().ready : '';
  show();
}

// The student's own information. It needs internet and is never kept on the phone, because phones are shared.
// The room shows at once and never waits for it.
let info = null;
function askInfo() {
  const key = `${cat}-${shown.roll}`;
  if (info?.key === key) return;
  const mine = info = { key };
  getStudent(cat, shown.roll).then((who) => { if (info !== mine) return; info = { key, who }; if (shown) show(); });
}
const retryInfo = () => { if (!info?.who) info = null; }; // no answer yet, or the list may be new
const classText = (s) => { const n = /^class\s*(\d+)$/i.exec(s || '')?.[1]; return n && lang === 'bn' ? toBanglaDigits(n) : n || s; };

let seen = '';
function show() {
  draw();
  // Only a new answer moves, not a redraw of the same one.
  const key = shown && (plan || shown.error) ? JSON.stringify([cat, shown]) : '';
  if (key && key !== seen) { appear($('#result').firstElementChild); pop($('#result .here'), { delay: 260, iterations: 2 }); }
  seen = key;
}
function draw() {
  const box = $('#result');
  if (failed && !plan) { box.innerHTML = `<p class="banner bad">${t().fail}</p>`; return; }
  if (!shown) { box.innerHTML = ''; return; }
  if (!plan && !shown.error) { box.innerHTML = `<p class="banner wait">${t().load}</p>`; return; }
  if (shown.error) { box.innerHTML = `<p class="banner bad">${t()[shown.error]}</p>`; return; }
  const { roll, typed } = shown, r = lookup(plan, cat, roll);
  const button = (c) => `<button type="button" class="primary" data-switch="${c}">${t().change(catName(c))}</button>`;
  if (typed && typed !== cat) { box.innerHTML = `<div class="banner warn"><p>${t().prefix(catName(typed))}</p>${button(typed)}</div>`; return; }
  if (!r.room) {
    box.innerHTML = r.others.length
      ? r.others.map((c) => `<div class="banner warn"><p>${t().found(catName(c), num(roll))}</p>${button(c)}</div>`).join('')
      : `<p class="banner bad">${t().none(catName(cat), num(roll))}</p>`;
    return;
  }
  askInfo();
  const time = plan.times[cat], e = plan.event, who = info.who;
  const own = who ? `<div class="own"><p class="name">${esc(who.n)}</p><p>${[who.c && `${t().cls} ${esc(classText(who.c))}`, who.d && `${t().district} ${esc(who.d)}`, who.v && `${t().division} ${esc(who.v)}`].filter(Boolean).join(' · ')}</p></div>` : who === null ? `<p class="check nomatch">${t().noMatch(catName(cat))}</p>` : '';
  box.innerHTML = `<div class="ticket c-${cat}">
    <p class="who">${catMark(cat)}<b>${catName(cat)}</b><span>${t().rollShort} ${num(roll)}</span></p>${own}
    <div class="place"><div><p class="roomno"><small>${t().room}</small>${esc(r.room.name)}</p>
    <p class="where">${esc(placeText(plan, r.room, lang))}</p></div>${floorPicture(plan, r.room, lang)}</div>
    <dl><div><dt>${t().time}</dt><dd>${time ? clock(time.start, lang) + (time.end ? ` – ${clock(time.end, lang)}` : '') : t().noTime}</dd></div>
    <div><dt>${t().venue}</dt><dd>${esc(pickText(e.venue, e.venueBn))}</dd></div></dl>${r.others.length && who === undefined ? `<p class="check">${t().check(catName(cat))}</p>` : ''}</div>`;
}

function search() {
  retryInfo();
  const p = parseRoll($('#roll').value);
  if (!cat && p?.cat) { cat = p.cat; }
  shown = !cat ? { error: 'pick' } : !p ? { error: 'bad' } : { roll: p.roll, typed: p.cat };
  if (shown.roll !== undefined) write('bdmo.last', JSON.stringify({ cat, roll: p.roll }));
  render();
  $('#result').scrollIntoView({ block: 'nearest', behavior: smooth() });
}

$('#find').addEventListener('submit', (e) => { e.preventDefault(); $('#roll').blur(); search(); });
$('#cats').addEventListener('change', (e) => { cat = e.target.value; if (shown) { if ($('#roll').value.trim()) search(); else { shown = null; show(); } } });
$('#roll').addEventListener('input', () => { if (shown) { shown = null; show(); } });
$('#lang').addEventListener('click', () => { lang = lang === 'bn' ? 'en' : 'bn'; write('bdmo.lang', lang); render(); });
$('#result').addEventListener('click', (e) => {
  const c = e.target.dataset?.switch;
  if (!c) return;
  cat = c;
  $('#roll').value = String(shown.roll);
  search();
});

const take = (x) => { ({ plan, stale } = x); failed = false; };
async function loadPlan() {
  retryInfo();
  try {
    take(await getPlan((x) => { take(x); render(); }));
  } catch { failed = true; }
  render();
}

try {
  const was = JSON.parse(read('bdmo.last'));
  if (CATS.includes(was?.cat) && Number.isInteger(was.roll)) { cat = was.cat; shown = { roll: was.roll }; $('#roll').value = was.roll; }
} catch { /* nothing saved */ }
render();
loadPlan();
addEventListener('online', loadPlan);
addEventListener('visibilitychange', () => { if (!document.hidden) loadPlan(); }); // a corrected plan reaches a page left open
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { ready = true; render(); }).catch(() => {});
}
