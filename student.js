import { CATS, catMark, floorOf, CAT_NAME, CAT_NAME_BN, cleanSetup, parseRoll, lookup, esc, toBanglaDigits } from './core.js';

const T = {
  bn: {
    title: 'তোমার রুম কোথায়?', category: 'তোমার ক্যাটাগরি', roll: 'রোল নম্বর', go: 'রুম দেখাও', help: 'সমস্যা হলে হেল্প ডেস্কে যোগাযোগ করো।', staff: 'স্বেচ্ছাসেবক', other: 'English',
    sample: 'এটি নমুনা তথ্য। আসল আসন বিন্যাস এখনো দেওয়া হয়নি, তাই এই রুম ও সময় ব্যবহার করবে না।',
    room: 'রুম', rollShort: 'রোল', time: 'সময়', venue: 'কেন্দ্র', noTime: 'সময় হেল্প ডেস্কে জেনে নাও',
    pick: 'আগে তোমার ক্যাটাগরি বেছে নাও।', bad: 'রোল নম্বরটি ঠিক নয়। প্রবেশপত্র দেখে আবার লেখো।',
    none: (c, r) => `${c} ক্যাটাগরিতে রোল ${r} পাওয়া যায়নি। প্রবেশপত্র মিলিয়ে দেখো, তারপর হেল্প ডেস্কে যাও।`,
    found: (c, r) => `রোল ${r} মিলছে ${c} ক্যাটাগরির তালিকায়। প্রবেশপত্রে কি ${c} লেখা আছে?`,
    check: (c) => `প্রবেশপত্রে ক্যাটাগরি ${c} লেখা আছে কি না মিলিয়ে নাও। অন্য ক্যাটাগরিতে এই রোলের রুম আলাদা হতে পারে।`, sampleTag: 'নমুনা, আসল রুম নয়',
    prefix: (c) => `তুমি ${c} ক্যাটাগরির রোল লিখেছ।`, change: (c) => `${c} দেখাও`,
    fail: 'আসন তালিকা লোড হয়নি। ইন্টারনেট চালু করে আবার চেষ্টা করো।',
    ready: 'এই পাতা এখন ইন্টারনেট ছাড়াও চলবে।', old: 'ইন্টারনেট নেই। শেষবার লোড হওয়া তালিকা দেখানো হচ্ছে।',
  },
  en: {
    title: 'Where is your room?', category: 'Your category', roll: 'Roll number', go: 'Show my room', help: 'Any problem? Go to the help desk.', staff: 'Volunteers', other: 'বাংলা',
    sample: 'This is sample data. The real seat plan is not here yet, so do not use these rooms or times.',
    room: 'Room', rollShort: 'Roll', time: 'Time', venue: 'Venue', noTime: 'Ask the help desk for the time',
    pick: 'Choose your category first.', bad: 'That is not a roll number. Check your admit card and type it again.',
    none: (c, r) => `Roll ${r} is not in ${c}. Check your admit card, then go to the help desk.`,
    found: (c, r) => `Roll ${r} fits the ${c} list. Does your admit card say ${c}?`,
    check: (c) => `Make sure your admit card says ${c}. The same roll can have a different room in another category.`, sampleTag: 'Sample, not a real room',
    prefix: (c) => `You typed a ${c} roll number.`, change: (c) => `Show ${c}`,
    fail: 'The seat list did not load. Turn on the internet and try again.',
    ready: 'This page now works without internet.', old: 'No internet. Showing the last seat list this phone loaded.',
  },
};
const $ = (s) => document.querySelector(s);
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

let lang = read('bdmo.lang') === 'en' ? 'en' : 'bn';
let plan = null, cat = null, shown = null, stale = false, ready = false, failed = false;
const t = () => T[lang];
const num = (s) => (lang === 'bn' ? toBanglaDigits(s) : String(s));
const catName = (c) => (lang === 'bn' ? CAT_NAME_BN : CAT_NAME)[c];
const pickText = (en, bn) => (lang === 'bn' ? bn || en : en || bn);

function clock(hm) {
  const [h, m] = hm.split(':').map(Number), h12 = h % 12 || 12, mm = String(m).padStart(2, '0');
  if (lang === 'en') return `${h12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
  const part = h < 4 ? 'রাত' : h < 6 ? 'ভোর' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
  return `${part} ${toBanglaDigits(`${h12}:${mm}`)}`;
}
function day(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number), w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const en = [['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']];
  const bn = [['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'], ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর']];
  const [days, months] = lang === 'bn' ? bn : en;
  return `${days[w]}, ${num(d)} ${months[m - 1]} ${num(y)}`;
}

function render() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t()[e.dataset.t]; });
  $('#lang').textContent = t().other;
  $('#lang').lang = lang === 'bn' ? 'en' : 'bn';
  $('#cats').innerHTML = CATS.map((c) =>
    `<label class="cat"><input type="radio" name="cat" value="${c}" ${c === cat ? 'checked' : ''}><span class="c-${c}">${catMark(c)}${catName(c)}</span></label>`).join('');
  $('#sample').hidden = !plan?.sample;
  $('#sample').textContent = t().sample;
  if (plan) {
    const e = plan.event;
    $('#event').innerHTML = `<p><b>${esc(pickText(e.name, e.nameBn))}</b></p><p>${esc(day(e.date))}</p>`;
  }
  $('#offline').textContent = failed && !plan ? '' : stale ? t().old : ready ? t().ready : '';
  show();
}

function show() {
  const box = $('#result');
  if (failed && !plan) { box.innerHTML = `<p class="banner bad">${t().fail}</p>`; return; }
  if (!shown || !plan) { box.innerHTML = ''; return; }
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
  const time = plan.times[cat], e = plan.event, floor = floorOf(r.room);
  const top = Math.max(0, ...plan.rooms.map((x) => floorOf(x) || 0));
  // A small picture of the building with the right floor lit, when the plan names floors by number.
  const stairs = floor && top <= 12 ? `<ol class="floors" aria-hidden="true">${Array.from({ length: top }, (_, i) => top - i).map((n) => `<li${n === floor ? ' class="here"' : ''}>${num(n)}</li>`).join('')}</ol>` : '';
  box.innerHTML = `<div class="ticket c-${cat}">
    ${plan.sample ? `<p class="flag">${t().sampleTag}</p>` : ''}<p class="who">${catMark(cat)}<b>${catName(cat)}</b><span>${t().rollShort} ${num(roll)}</span></p>
    <div class="place"><div><p class="roomno"><small>${t().room}</small>${esc(r.room.name)}</p>
    <p class="where">${esc(pickText(r.room.where, r.room.whereBn))}</p></div>${stairs}</div>
    <dl><div><dt>${t().time}</dt><dd>${time ? clock(time.start) + (time.end ? ` – ${clock(time.end)}` : '') : t().noTime}</dd></div>
    <div><dt>${t().venue}</dt><dd>${esc(pickText(e.venue, e.venueBn))}</dd></div></dl>${r.others.length ? `<p class="check">${t().check(catName(cat))}</p>` : ''}</div>`;
}

function search() {
  const p = parseRoll($('#roll').value);
  if (!cat && p?.cat) { cat = p.cat; }
  shown = !cat ? { error: 'pick' } : !p ? { error: 'bad' } : { roll: p.roll, typed: p.cat };
  if (shown.roll !== undefined) write('bdmo.last', JSON.stringify({ cat, roll: p.roll }));
  render();
  $('#result').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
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

async function loadPlan() {
  try {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    stale = res.headers.get('x-saved-copy') === '1';
    plan = cleanSetup(await res.json());
    failed = false;
  } catch { failed = true; }
  render();
}

try {
  const last = JSON.parse(read('bdmo.last'));
  if (CATS.includes(last?.cat) && Number.isInteger(last.roll)) { cat = last.cat; shown = { roll: last.roll }; $('#roll').value = last.roll; }
} catch { /* nothing saved */ }
render();
loadPlan();
addEventListener('online', loadPlan);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { ready = true; render(); }).catch(() => {});
}
