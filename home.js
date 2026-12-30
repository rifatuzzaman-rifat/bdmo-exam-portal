import { day, esc } from './core.js';
import { getPlan } from './plan.js';

const T = {
  bn: { by: 'তৈরি করেছে', team: 'বিডিএমও একাডেমিক টিম', org: 'বাংলাদেশ গণিত অলিম্পিয়াড', title: 'গণিত উৎসবে স্বাগতম', other: 'English', s1: 'পরীক্ষার্থী', s2: 'আমার রুম খুঁজি', s3: 'ক্যাটাগরি আর রোল নম্বর দাও', h2: 'আসন সহায়ক', h3: 'রোল লিখে পরীক্ষার্থীকে রুম দেখিয়ে দাও', v2: 'রুমের হিসাব', v3: 'রুমের প্রশ্নপত্র ও উপস্থিতির হিসাব', c2: 'কন্ট্রোল রুম', c3: 'সব রুমের হিসাব ও আসন বিন্যাস', code: 'রুমের হিসাব ও কন্ট্রোল রুমের জন্য অ্যাক্সেস কোড লাগবে।' },
  en: { by: 'Created by', team: 'BdMO Academic Team', org: 'Bangladesh Mathematical Olympiad', title: 'Welcome to the Math Festival', other: 'বাংলা', s1: 'Students', s2: 'Find my room', s3: 'Enter your category and roll number', h2: 'Seat helper', h3: 'For volunteers guiding students to rooms', v2: 'Room report', v3: 'Count papers and students in each room', c2: 'Control room', c3: 'All room counts and the seat plan', code: 'The room report and control room need an access code.' },
};
let lang = 'bn', plan = null;
try { if (localStorage.getItem('bdmo.lang') === 'en') lang = 'en'; } catch { /* private mode */ }

function render() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = T[lang][e.dataset.t];
  const b = document.querySelector('#lang');
  b.textContent = T[lang].other;
  b.lang = lang === 'bn' ? 'en' : 'bn';
  if (!plan) return;
  const e = plan.event, pick = (en, bn) => (lang === 'bn' ? bn || en : en || bn);
  document.querySelector('#event').innerHTML = `<p><b>${esc(pick(e.name, e.nameBn))}</b></p><p>${esc(day(e.date, lang))}</p><p>${esc(pick(e.venue, e.venueBn))}</p>`;
}
document.querySelector('#lang').addEventListener('click', () => {
  lang = lang === 'bn' ? 'en' : 'bn';
  try { localStorage.setItem('bdmo.lang', lang); } catch { /* private mode */ }
  render();
});
render();
const take = (x) => { plan = x.plan; document.querySelector('#event').hidden = false; render(); };
getPlan(take).then(take, () => { document.querySelector('#event').hidden = true; });
navigator.serviceWorker?.register('sw.js').catch(() => {}); // also saves the seat finder for offline use
