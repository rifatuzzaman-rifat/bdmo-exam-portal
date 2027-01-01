import { day, esc, clock, sessionsOf, catMark, CAT_NAME, CAT_NAME_BN } from './core.js';
import { getPlan, lastPlan } from './plan.js';

const T = {
  bn: { by: 'তৈরি করেছে', team: 'বিডিএমও একাডেমিক টিম', title: 'গণিত উৎসবে স্বাগতম', other: 'English', s1: 'পরীক্ষার্থী', s2: 'আমার রুম খুঁজি', s3: 'ইউজারনেম (রোল নম্বর) দাও', s4: 'রুম, তলা ও পরীক্ষার সময় দেখো', staff: 'স্বেচ্ছাসেবক ও আয়োজকদের জন্য', times: 'পরীক্ষার সময়', menu: 'মেনু', login: 'টিম লগইন', home: 'প্রথম পাতা', v2: 'রুমের হিসাব', v3: 'রুমের প্রশ্নপত্র ও উপস্থিতির হিসাব', c2: 'কন্ট্রোল রুম', c3: 'সব রুমের হিসাব ও আসন বিন্যাস', code: 'ঢুকতে অ্যাক্সেস কোড লাগবে।' },
  en: { by: 'Created by', team: 'BdMO Academic Team', title: 'Welcome to the Math Festival', other: 'বাংলা', s1: 'Students', s2: 'Find my room', s3: 'Enter your username (roll number)', s4: 'See your room, floor and exam time', staff: 'For volunteers and organisers', times: 'Exam times', menu: 'Menu', login: 'Team login', home: 'Home', v2: 'Room report', v3: 'Count papers and students in each room', c2: 'Control room', c3: 'All room counts and the seat plan', code: 'You need an access code to enter.' },
};
const $ = (s) => document.querySelector(s);
let lang = 'bn', plan = lastPlan();
try { if (localStorage.getItem('bdmo.lang') === 'en') lang = 'en'; } catch { /* private mode */ }

function render() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = T[lang][e.dataset.t];
  const b = $('#lang');
  b.textContent = T[lang].other;
  b.lang = lang === 'bn' ? 'en' : 'bn';
  if (!plan || !$('#event')) return; // the team page shows no event
  const e = plan.event, pick = (en, bn) => (lang === 'bn' ? bn || en : en || bn);
  $('#event').innerHTML = `<p><b>${esc(pick(e.name, e.nameBn))}</b></p><p>${esc(day(e.date, lang))}</p><p>${esc(pick(e.venue, e.venueBn))}</p>`;
  const list = sessionsOf(plan), name = lang === 'bn' ? CAT_NAME_BN : CAT_NAME;
  $('#times').hidden = !list.length;
  $('#times').innerHTML = `<h2>${T[lang].times}</h2><ul>${list.map((s) => `<li><b>${clock(s.start, lang)}${s.end ? ` – ${clock(s.end, lang)}` : ''}</b><span>${s.cats.map((c) => `<span class="c-${c}">${catMark(c)}${name[c]}</span>`).join('')}</span></li>`).join('')}</ul>`;
}
$('#lang').addEventListener('click', () => {
  lang = lang === 'bn' ? 'en' : 'bn';
  try { localStorage.setItem('bdmo.lang', lang); } catch { /* private mode */ }
  render();
});
render();
const take = (x) => { plan = x.plan; $('#event').hidden = false; render(); };
if ($('#event')) getPlan(take).then(take, () => { $('#event').hidden = true; });
// The menu closes with a tap outside it or the Escape key.
const menu = $('.menu');
document.addEventListener('click', (e) => { if (menu?.open && !menu.contains(e.target)) menu.open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu?.open) { menu.open = false; menu.querySelector('summary').focus(); } });
navigator.serviceWorker?.register('sw.js').catch(() => {}); // also saves the seat finder for offline use
