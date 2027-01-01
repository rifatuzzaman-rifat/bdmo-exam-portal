import { clock, day, CATS, catMark, placeText, floorPicture, CAT_NAME, CAT_NAME_BN, parseRoll, lookup, esc, toBanglaDigits } from './core.js';
import { getPlan, lastPlan, findStudent } from './plan.js';
import { appear, pop, smooth } from './motion.js';

const T = {
  bn: { guide: 'ভিডিওতে দেখো কীভাবে রুম খুঁজবে', guideSize: '১ মিনিট ২৬ সেকেন্ড, প্রায় ৩ MB', guideBad: 'ভিডিও চলছে না। ইন্টারনেট দেখে আবার চেষ্টা করো।',
    by: 'তৈরি করেছে', team: 'বিডিএমও একাডেমিক টিম',
    title: 'তোমার রুম কোথায়?', category: 'ক্যাটাগরি', optional: 'না জানলে খালি রাখো', choose: 'তোমার ক্যাটাগরি কোনটি?', finding: 'খোঁজা হচ্ছে…', roll: 'ইউজারনেম (রোল নম্বর)', go: 'রুম দেখাও', help: 'সমস্যা হলে হেল্প ডেস্কে যোগাযোগ করো।', home: 'প্রথম পাতা', other: 'English',
    room: 'রুম', rollShort: 'রোল', time: 'সময়', venue: 'কেন্দ্র', noTime: 'সময় হেল্প ডেস্কে জেনে নাও',
    bad: 'রোল নম্বরটি ঠিক নয়। প্রবেশপত্র দেখে আবার লেখো।',
    none: (r) => `${r} নম্বরের কোনো রুম পাওয়া যায়নি। প্রবেশপত্র মিলিয়ে দেখো, তারপর হেল্প ডেস্কে যাও।`,
    found: (c, r) => `রোল ${r} মিলছে ${c} ক্যাটাগরির তালিকায়। প্রবেশপত্রে কি ${c} লেখা আছে?`,
    check: (c) => `প্রবেশপত্রে ক্যাটাগরি ${c} লেখা আছে কি না মিলিয়ে নাও। অন্য ক্যাটাগরিতে এই রোলের রুম আলাদা হতে পারে।`,
    cls: 'শ্রেণি', district: 'জেলা', division: 'বিভাগ', noMatch: (c) => `এই ইউজারনেম আমাদের তালিকায় পাওয়া যায়নি। প্রবেশপত্রের নম্বর আর ক্যাটাগরি (${c}) মিলিয়ে দেখো। দুটোই ঠিক থাকলে হেল্প ডেস্কে জিজ্ঞেস করো।`,
    moved: (c) => `এই ইউজারনেম ${c} ক্যাটাগরির, তাই ${c} দেখানো হচ্ছে।`, change: (c) => `${c} দেখাও`,
    load: 'আসন তালিকা আনা হচ্ছে…', fail: 'আসন তালিকা লোড হয়নি। ইন্টারনেট চালু করে আবার চেষ্টা করো।',
    ready: 'এই পাতা এখন ইন্টারনেট ছাড়াও চলবে।', old: 'ইন্টারনেট নেই। শেষবার লোড হওয়া তালিকা দেখানো হচ্ছে।',
  },
  en: { guide: 'Watch how to find your room', guideSize: 'Video in Bangla, 1 minute 26 seconds, about 3 MB', guideBad: 'The video is not playing. Check the internet and try again.',
    by: 'Created by', team: 'BdMO Academic Team',
    title: 'Where is your room?', category: 'Category', optional: 'Leave it empty if you are not sure', choose: 'Which is your category?', finding: 'Looking for you…', roll: 'Username (roll number)', go: 'Show my room', help: 'Any problem? Go to the help desk.', home: 'Home', other: 'বাংলা',
    room: 'Room', rollShort: 'Roll', time: 'Time', venue: 'Venue', noTime: 'Ask the help desk for the time',
    bad: 'That is not a roll number. Check your admit card and type it again.',
    none: (r) => `No room was found for ${r}. Check your admit card, then go to the help desk.`,
    found: (c, r) => `Roll ${r} fits the ${c} list. Does your admit card say ${c}?`,
    check: (c) => `Make sure your admit card says ${c}. The same roll can have a different room in another category.`,
    cls: 'Class', district: 'District', division: 'Division', noMatch: (c) => `This username is not in our student list. Check the number and the category (${c}) on your admit card. If both are right, ask at the help desk.`,
    moved: (c) => `This username is in ${c}, so ${c} is shown.`, change: (c) => `Show ${c}`,
    load: 'Getting the seat list…', fail: 'The seat list did not load. Turn on the internet and try again.',
    ready: 'This page now works without internet.', old: 'No internet. Showing the last seat list this phone loaded.',
  },
};
const $ = (s) => document.querySelector(s);
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

let lang = read('bdmo.lang') === 'en' ? 'en' : 'bn';
const last = lastPlan(); // only for the heading, until the plan is checked
// "picked" is the category somebody chose, "cat" the one that is shown.
let plan = null, cat = null, picked = null, shown = null, stale = false, ready = false, failed = false;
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

// The username finds the category and the student's own information. That needs internet, and the information
// is never kept on the phone, because phones are shared. Without it, the chosen category decides.
const WAIT = 5000;
function find() {
  const mine = shown;
  if (!plan || mine?.roll === undefined) return;
  mine.fit = CATS.filter((c) => lookup(plan, c, mine.roll).room);
  if (mine.busy || mine.who) return;
  settle(mine);
  if (!mine.fit.length) return;
  mine.busy = true;
  mine.asking = !mine.asked; // asking again later is silent
  mine.asked = true; // a room this phone was sure of shows at once when the page opens again
  setTimeout(() => { if (mine.asking) { mine.asking = false; if (mine === shown) render(); } }, WAIT); // a late answer still counts
  findStudent(mine.roll, mine.fit).then((x) => {
    mine.busy = mine.asking = false;
    if (mine !== shown) return;
    mine.who = x ? x.who : x;
    if (x) { mine.moved = !!picked && picked !== x.cat; cat = x.cat; remember(); } else settle(mine);
    render();
  });
}
// Without an answer: the category in the username, such as P-114462, then the chosen one, then the only one with a room.
function settle(mine) { cat = mine.typed || picked || (mine.fit.length === 1 ? mine.fit[0] : null); }
const remember = () => write('bdmo.last', JSON.stringify({ cat, roll: shown.roll, sure: !!shown.who }));
const classText = (s) => { const n = /^class\s*(\d+)$/i.exec(s || '')?.[1]; return n && lang === 'bn' ? toBanglaDigits(n) : n || s; };

let seen = '';
function show() {
  draw();
  // Only a new answer moves, not a redraw of the same one.
  const key = shown && (plan || shown.error) ? JSON.stringify([cat, shown.roll, shown.error, shown.asking]) : '';
  if (key && key !== seen) { appear($('#result').firstElementChild); pop($('#result .here'), { delay: 260, iterations: 2 }); }
  seen = key;
}
function draw() {
  const box = $('#result');
  if (failed && !plan) { box.innerHTML = `<p class="banner bad">${t().fail}</p>`; return; }
  if (!shown) { box.innerHTML = ''; return; }
  if (!shown.fit && !shown.error) { box.innerHTML = `<p class="banner wait">${t().load}</p>`; return; }
  if (shown.error) { box.innerHTML = `<p class="banner bad">${t()[shown.error]}</p>`; return; }
  const { roll, fit, who } = shown;
  const button = (c) => `<button type="button" class="primary" data-switch="${c}">${t().change(catName(c))}</button>`;
  if (!fit.length) { box.innerHTML = `<p class="banner bad">${t().none(num(roll))}</p>`; return; }
  // Almost every username fits a room in every category, so a room is shown only when the category is sure.
  if (shown.asking && fit.length > 1) { box.innerHTML = `<p class="banner wait">${t().finding}</p>`; return; }
  if (!cat) { box.innerHTML = `<div class="banner warn"><p><b>${t().choose}</b></p><div class="row">${fit.map(button).join('')}</div></div>`; return; }
  const r = lookup(plan, cat, roll);
  if (!r.room) { box.innerHTML = fit.map((c) => `<div class="banner warn"><p>${t().found(catName(c), num(roll))}</p>${button(c)}</div>`).join(''); return; }
  const time = plan.times[cat], e = plan.event;
  const own = who ? `${shown.moved ? `<p class="check moved">${t().moved(catName(cat))}</p>` : ''}<div class="own"><p class="name">${esc(who.n)}</p><p>${[who.c && `${t().cls} ${esc(classText(who.c))}`, who.d && `${t().district} ${esc(who.d)}`, who.v && `${t().division} ${esc(who.v)}`].filter(Boolean).join(' · ')}</p></div>` : who === null ? `<p class="check nomatch">${t().noMatch(catName(cat))}</p>` : '';
  box.innerHTML = `<div class="ticket c-${cat}">
    <p class="who">${catMark(cat)}<b>${catName(cat)}</b><span>${t().rollShort} ${num(roll)}</span></p>${own}
    <div class="place"><div><p class="roomno"><small>${t().room}</small>${esc(r.room.name)}</p>
    <p class="where">${esc(placeText(plan, r.room, lang))}</p></div>${floorPicture(plan, r.room, lang)}</div>
    <dl><div><dt>${t().time}</dt><dd>${time ? clock(time.start, lang) + (time.end ? ` – ${clock(time.end, lang)}` : '') : t().noTime}</dd></div>
    <div><dt>${t().venue}</dt><dd>${esc(pickText(e.venue, e.venueBn))}</dd></div></dl>${r.others.length && who === undefined ? `<p class="check">${t().check(catName(cat))}</p>` : ''}</div>`;
}

function search() {
  const p = parseRoll($('#roll').value);
  shown = p ? { roll: p.roll, typed: p.cat } : { error: 'bad' };
  if (!p) cat = picked;
  find();
  if (p && cat) remember();
  render();
  $('#result').scrollIntoView({ block: 'nearest', behavior: smooth() });
}

$('#find').addEventListener('submit', (e) => { e.preventDefault(); $('#roll').blur(); search(); });
$('#cats').addEventListener('change', (e) => { cat = picked = e.target.value; if (shown) { if ($('#roll').value.trim()) search(); else { shown = null; show(); } } });
$('#roll').addEventListener('input', () => { if (shown) { shown = null; cat = picked = null; render(); } }); // the next student can be in another category
$('#roll').addEventListener('focus', (e) => { if (shown) e.target.select(); }); // so that the next number replaces this one
$('#lang').addEventListener('click', () => { lang = lang === 'bn' ? 'en' : 'bn'; write('bdmo.lang', lang); render(); });
$('#result').addEventListener('click', (e) => {
  const c = e.target.dataset?.switch;
  if (!c) return;
  picked = c;
  $('#roll').value = String(shown.roll);
  search();
});

const take = (x) => { ({ plan, stale } = x); failed = false; };
async function loadPlan() {
  try {
    take(await getPlan((x) => { take(x); find(); render(); }));
    find();
  } catch { failed = true; }
  render();
}

try {
  const was = JSON.parse(read('bdmo.last'));
  if (CATS.includes(was?.cat) && Number.isInteger(was.roll)) { cat = picked = was.cat; shown = { roll: was.roll, asked: was.sure }; $('#roll').value = was.roll; }
} catch { /* nothing saved */ }
render();
loadPlan();
addEventListener('online', loadPlan);
addEventListener('visibilitychange', () => { if (!document.hidden) loadPlan(); }); // a corrected plan reaches a page left open
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { ready = true; render(); }).catch(() => {});
}
