// The seat plan that students see. It comes from two places: the plan a superadmin published
// with one button (Firebase Realtime Database, which has its own free limits, so student visits
// cannot use up the limits the counts need), and data.json on this site. The newer one wins.
import { cleanSetup } from './core.js';
import { firebaseConfig } from './config.js';

export const testing = ['localhost', '127.0.0.1'].includes(location.hostname) && (() => { try { return localStorage.getItem('bdmo.emulator'); } catch { return null; } })();
const base = testing ? 'http://127.0.0.1:9000' : firebaseConfig?.databaseURL;
export const liveUrl = (path, token) => {
  if (!base) return null;
  const q = new URLSearchParams({ ...(testing ? { ns: 'demo-bdmo' } : {}), ...(token ? { auth: token } : {}) });
  return `${base}/${path}.json${String(q) ? `?${q}` : ''}`;
};

const KEY = 'bdmo.published', WAIT = 4000;
const read = (d) => ({ plan: cleanSetup(JSON.parse(d.json)), at: Number(d.at) || 0 });
const saved = () => { try { return read(JSON.parse(localStorage.getItem(KEY))); } catch { return null; } };
const keep = (d) => { try { if (d) localStorage.setItem(KEY, JSON.stringify(d)); else localStorage.removeItem(KEY); } catch { /* private mode */ } };

// The last published plan this phone saw. Good for a heading at once, but not for telling anyone a room: ask getPlan for that.
export const lastPlan = () => saved()?.plan || null;

async function fromSite() {
  const res = await fetch('data.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('The seat plan could not be loaded.');
  const d = await res.json();
  return { plan: cleanSetup(d), at: Number(d.at) || 0, old: res.headers.get('x-saved-copy') === '1' };
}
async function published() {
  const url = liveUrl('plan');
  if (!url) return null;
  const res = await fetch(url, { cache: 'no-store' });
  if ([401, 404].includes(res.status)) return null; // publishing is not set up
  if (!res.ok) throw new Error(res.status);
  const d = await res.json(), out = d && read(d);
  keep(d);
  return out;
}

// Which of these categories a username belongs to, with the student's name, class and district. Gives
// { cat, who }, null when the uploaded list has no such student, or undefined when that cannot be known.
export async function findStudent(roll, cats) {
  const ask = async (path) => { const res = await fetch(liveUrl(path), { cache: 'no-store' }); if (!res.ok) throw new Error(res.status); return res.json(); };
  if (!base || navigator.onLine === false) return undefined;
  const all = await Promise.all(cats.map((cat) => ask(`students/${cat}-${roll}`).then((who) => ({ cat, who }), () => null))), hit = all.find((x) => x?.who);
  if (hit) return hit;
  if (all.includes(null)) return undefined;
  try { return (await ask('studentsInfo')) ? null : undefined; } catch { return undefined; }
}
export const studentsInfo = async () => { const res = await fetch(liveUrl('studentsInfo'), { cache: 'no-store' }); if (!res.ok) throw new Error(res.status); return res.json(); };

// Gives { plan, published, stale }. If the published plan arrives late and is different, "update" is called with it.
export async function getPlan(update) {
  let site = null, live = null;
  const pick = () => {
    const pub = live || saved();
    if (!site && !pub) return null;
    const published = !!pub; // a superadmin has published at least once
    return pub && (!site || pub.at >= site.at) ? { plan: pub.plan, published, stale: !live && (!site || site.old) } : { plan: site.plan, published, stale: site.old };
  };
  // A failed try must not keep anyone waiting: show what we have, then ask again quietly.
  const ask = () => published().then((x) => { live = x; return true; }, () => false);
  const again = async (left) => {
    if (!left || !site || site.old) return; // no internet: the page asks again when it is back
    await new Promise((ok) => setTimeout(ok, 5000));
    if (!(await ask())) await again(left - 1);
  };
  const a = fromSite().then((x) => { site = x; }, () => {}), b = ask();
  await Promise.all([a, Promise.race([b, new Promise((ok) => setTimeout(ok, WAIT))])]);
  const first = pick();
  b.then((done) => done || again(2)).then(() => { const x = pick(); if (x && JSON.stringify(x) !== JSON.stringify(first)) update?.(x); });
  if (!first) throw new Error('The seat plan could not be loaded.');
  return first;
}
