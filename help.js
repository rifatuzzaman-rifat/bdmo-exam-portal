// For volunteers who guide students to their rooms. The clock and the plan's exam times
// choose the categories, so most of the time the volunteer only types a roll number.
import { CATS, CAT_NAME, CAT_NAME_BN, catMark, sessionNow, dhakaNow, findSeats, parseRoll, clock, day, placeText, floorPicture, esc, toBanglaDigits } from './core.js';
import { getPlan, lastPlan } from './plan.js';
import { appear } from './motion.js';

const T = {
  bn: { by: 'তৈরি করেছে', team: 'বিডিএমও একাডেমিক টিম', home: 'প্রথম পাতা',
    title: 'আসন সহায়ক', other: 'English', roll: 'পরীক্ষার্থীর রোল নম্বর', next: 'পরের জন', report: 'রুমের হিসাব', student: 'পরীক্ষার্থীদের পাতা', and: ' ও ', or: ' বা ',
    all: 'সব ক্যাটাগরি', now: (t) => `এখন ${t}`, test: 'পরীক্ষামূলক সময়', soon: (n) => `শুরু হতে ${n} বাকি`, begun: (n) => `${n} আগে শুরু হয়েছে`, over: 'পরীক্ষা শেষ',
    notToday: (d) => `পরীক্ষার দিন ${d}। এখন প্রথম পর্ব দেখানো হচ্ছে।`, later: (t, c) => `${t}-এ নিজে থেকেই ${c} দেখাবে।`, last: 'এটিই শেষ পর্ব।',
    manual: 'তুমি নিজে বেছেছ।', auto: 'সময় অনুযায়ী দেখাও',
    room: 'রুম', which: 'এই রোল একাধিক রুমে মিলছে। প্রবেশপত্রে কোন ক্যাটাগরি লেখা, দেখে নাও।', check: (c) => `প্রবেশপত্রে ${c} লেখা আছে কি না দেখে নাও।`,
    other_: 'অন্য পর্বের রুম', wrong: 'এই পর্বে রোলটি নেই। প্রবেশপত্রে ক্যাটাগরি দেখে নাও:', none: (r) => `রোল ${r} তালিকায় নেই। নম্বরটি আবার মিলিয়ে দেখো, না হলে হেল্প ডেস্কে পাঠাও।`, bad: 'রোল নম্বরটি ঠিক নয়।',
    ready: 'ইন্টারনেট ছাড়াও চলবে', old: 'ইন্টারনেট নেই, শেষবারের তালিকা দেখানো হচ্ছে', fail: 'আসন তালিকা লোড হয়নি। ইন্টারনেট চালু করে আবার চেষ্টা করো।', h: 'ঘণ্টা', m: 'মিনিট',
  },
  en: { by: 'Created by', team: 'BdMO Academic Team', home: 'Home',
    title: 'Seat helper', other: 'বাংলা', roll: "Student's roll number", next: 'Next', report: 'Room report', student: 'Student page', and: ' and ', or: ' or ',
    all: 'All categories', now: (t) => `Now ${t}`, test: 'Test time', soon: (n) => `Starts in ${n}`, begun: (n) => `Started ${n} ago`, over: 'Exam over',
    notToday: (d) => `The exam is on ${d}. Showing the first session.`, later: (t, c) => `Changes to ${c} by itself at ${t}.`, last: 'This is the last session.',
    manual: 'You chose this.', auto: 'Follow the clock',
    room: 'Room', which: 'This roll fits more than one room. Check which category is on the admit card.', check: (c) => `Check that the admit card says ${c}.`,
    other_: 'Rooms in other sessions', wrong: 'This roll is not in this session. Check the category on the admit card:', none: (r) => `Roll ${r} is not on the list. Check the number again, or send the student to the help desk.`, bad: 'That is not a roll number.',
    ready: 'Works without internet', old: 'No internet, showing the last saved list', fail: 'The seat list did not load. Turn on the internet and try again.', h: 'h', m: 'min',
  },
};
const $ = (s) => document.querySelector(s);
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
// help.html?at=13:30 shows how the page behaves at that time on exam day, for training.
const testAt = /^([01]\d|2[0-3]):[0-5]\d$/.exec(new URLSearchParams(location.search).get('at') || '')?.[0];

let lang = store('bdmo.lang') === 'en' ? 'en' : 'bn';
let checked = false; // until the plan is checked, the last one shows the exams but gives no rooms
let plan = lastPlan(), manual = null, autoWas = null, stale = false, ready = false, failed = false;
const t = () => T[lang];
const num = (n) => (lang === 'bn' ? toBanglaDigits(n) : String(n));
const name = (c) => (lang === 'bn' ? CAT_NAME_BN : CAT_NAME)[c];
const names = (cats) => cats.map(name).join(t().and);
const hm = (at) => `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
const span = (n) => [n >= 60 ? `${num(Math.floor(n / 60))} ${t().h}` : '', n % 60 || n < 60 ? `${num(n % 60)} ${t().m}` : ''].filter(Boolean).join(' ');
const nowIs = () => (testAt ? { date: plan.event.date, at: +testAt.slice(0, 2) * 60 + +testAt.slice(3) } : dhakaNow());

function state() {
  const now = nowIs(), s = sessionNow(plan, now);
  // A choice made by hand lasts until the clock moves on, so a forgotten one cannot mislead all afternoon.
  if (autoWas !== null && autoWas !== s.index) manual = null;
  autoWas = s.index;
  if (manual !== 'all' && manual !== null && !s.list[manual]) manual = null;
  const pick = s.list.length ? manual ?? s.index : 'all';
  return { ...s, now, pick, cats: pick === 'all' ? CATS : s.list[pick].cats };
}

function drawNow(s) {
  const x = s.pick === 'all' ? null : s.list[s.pick], next = s.list[s.index + 1];
  const end = x?.end ? +x.end.slice(0, 2) * 60 + +x.end.slice(3) : null;
  const when = !x || !s.today ? '' : s.now.at < x.at ? t().soon(span(x.at - s.now.at)) : end !== null && s.now.at >= end ? t().over : t().begun(span(s.now.at - x.at));
  const html = `<p class="clock">${testAt ? `<b class="pill warn">${t().test}</b> ` : ''}${t().now(clock(hm(s.now.at), lang))}${when ? ` <b>${when}</b>` : ''}</p>
    <div class="turns" role="group">${s.list.map((y, i) => `<button type="button" data-pick="${i}" class="c-${y.cats[0]}" aria-pressed="${s.pick === i}"><span>${y.cats.map((c) => `<span>${catMark(c)}${name(c)}</span>`).join('')}</span><small>${clock(y.start, lang)}</small></button>`).join('')}
    <button type="button" data-pick="all" aria-pressed="${s.pick === 'all'}">${t().all}</button></div>
    <p class="quiet">${manual !== null && manual !== s.index ? `${t().manual} <button type="button" class="link" data-pick="auto">${t().auto}</button>` : !s.today ? esc(t().notToday(day(plan.event.date, lang))) : s.switchAt !== null && next ? t().later(clock(hm(s.switchAt), lang), names(next.cats)) : s.list.length > 1 ? t().last : ''}</p>`;
  if ($('#now').dataset.html !== html) { $('#now').innerHTML = html; $('#now').dataset.html = html; }
}

const card = ({ room, cats }, small) => {
  const time = plan.times[cats[0]];
  return `<div class="seat ${small ? 'small' : ''} c-${cats[0]}"><p class="who">${cats.map((c) => `<span>${catMark(c)}${name(c)}</span>`).join('')}${time ? `<small>${clock(time.start, lang)}</small>` : ''}</p>
    <div class="place"><div><p class="roomno"><small>${t().room}</small>${esc(room.name)}</p><p class="where">${esc(placeText(plan, room, lang))}</p></div>${small ? '' : floorPicture(plan, room, lang)}</div></div>`;
};

function drawResult(s) {
  const box = $('#result'), text = $('#roll').value.trim();
  let html = '';
  if (text) {
    const p = parseRoll(text);
    const shortest = Math.min(...plan.rooms.flatMap((r) => Object.values(r.cats).flatMap((c) => c.rolls.map(([a]) => String(a).length))));
    if (!p) html = `<p class="banner bad">${t().bad}</p>`;
    else if (String(p.roll).length >= shortest || $('#roll').dataset.done) {
      const f = p.cat ? { here: findSeats(plan, p.roll, [p.cat]).here, elsewhere: [] } : findSeats(plan, p.roll, s.cats);
      if (f.here.length) {
        html = `${f.here.length > 1 ? `<p class="banner warn"><b>${t().which}</b></p>` : ''}<div class="seats">${f.here.map((x) => card(x)).join('')}</div>
          ${f.here.length === 1 && !p.cat ? `<p class="quiet">${t().check(f.here[0].cats.map(name).join(t().or))}</p>` : ''}
          ${f.elsewhere.length ? `<details><summary>${t().other_}</summary><div class="seats">${f.elsewhere.map((x) => card(x, true)).join('')}</div></details>` : ''}`;
      } else if (f.elsewhere.length) html = `<p class="banner warn"><b>${t().wrong}</b></p><div class="seats">${f.elsewhere.map((x) => card(x)).join('')}</div>`;
      else html = `<p class="banner bad">${t().none(num(p.roll))}</p>`;
    }
  }
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; for (const x of box.children) appear(x); }
}

function draw() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t()[e.dataset.t];
  $('#lang').textContent = t().other;
  $('#lang').lang = lang === 'bn' ? 'en' : 'bn';
  if (!plan || (failed && !checked)) { if (failed) { $('#now').innerHTML = ''; $('#result').innerHTML = `<p class="banner bad">${t().fail}</p>`; } return; }
  $('#offline').textContent = stale ? t().old : ready ? t().ready : '';
  const s = state();
  drawNow(s);
  if (checked) drawResult(s);
}

$('#roll').addEventListener('input', () => { delete $('#roll').dataset.done; if (plan) draw(); });
$('#roll').addEventListener('focus', () => $('#roll').select());
$('#find').addEventListener('submit', (e) => { e.preventDefault(); $('#roll').dataset.done = '1'; $('#roll').blur(); draw(); });
$('#next').addEventListener('click', () => { $('#roll').value = ''; delete $('#roll').dataset.done; draw(); $('#roll').focus(); });
$('#now').addEventListener('click', (e) => {
  const p = e.target.closest('[data-pick]')?.dataset.pick;
  if (p === undefined) return;
  manual = p === 'auto' ? null : p === 'all' ? 'all' : +p;
  draw();
});
$('#lang').addEventListener('click', () => { lang = lang === 'bn' ? 'en' : 'bn'; store('bdmo.lang', lang); draw(); });

const take = (x) => { ({ plan, stale } = x); checked = true; failed = false; };
async function load() {
  try {
    take(await getPlan((x) => { take(x); draw(); }));
  } catch { failed = true; }
  if (plan && failed) stale = true;
  draw();
}
draw();
load();
setInterval(() => plan && draw(), 5000); // keeps the clock right and changes session on time
setInterval(() => { if (!document.hidden) load(); }, 180000); // picks up a corrected plan during the day
addEventListener('online', load);
addEventListener('visibilitychange', () => { if (document.hidden) return; if (plan) draw(); load(); });
navigator.serviceWorker?.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { ready = true; draw(); }).catch(() => {});
