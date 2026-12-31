// VERSION is written by "npm run stamp". It changes whenever a site file changes,
// which makes phones fetch the new files together.
const VERSION = 'c3a21a0282';
const STUDENT = ['./', 'index.html', 'home.js', 'seat.html', 'help.html', 'help.js', 'styles.css', 'core.js', 'student.js', 'plan.js', 'motion.js', 'manifest.webmanifest', 'school.svg', 'logo.png', 'logo-mark.png', 'festival.webp', 'slogan.webp', 'footer.svg', 'icon-192.png'];
const FONTS = ['fonts/anek-bengali.woff2', 'fonts/anek-latin.woff2'];
const STAFF = ['students.js', 'help-desk.js', 'check-in.js', 'marking.js', 'report.html', 'admin.html', 'report.js', 'admin.js', 'super.js', 'approve.js', 'assign.js', 'exams.js', 'sync.js', 'print.js', 'room-editor.js', 'vendor/firebase.js'];
const LATEST = ['data.json', 'config.js']; // can be edited on GitHub at any time, so ask the network first
const APP = `bdmo-app-${VERSION}`, STAFF_CACHE = `bdmo-staff-${VERSION}`, DATA = 'bdmo-data';
// Always asks the site, but a file that did not change (such as the fonts) is not sent again.
const fresh = (list) => list.map((u) => new Request(u, { cache: 'no-cache' }));

self.addEventListener('install', (e) => e.waitUntil((async () => {
  await (await caches.open(APP)).addAll(fresh(STUDENT));
  // The pages still read well in the phone's own font, so a slow download must not block offline use.
  await (await caches.open(APP)).addAll(fresh(FONTS)).catch(() => {});
  await (await caches.open(DATA)).addAll(fresh(LATEST));
  // Phones that already used the staff pages keep them working offline after an update.
  if ((await caches.keys()).some((k) => k.startsWith('bdmo-staff-'))) await (await caches.open(STAFF_CACHE)).addAll(fresh(STAFF));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('bdmo-') && ![APP, STAFF_CACHE, DATA].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('message', (e) => {
  if (e.data !== 'cache-staff') return;
  e.waitUntil((async () => {
    try {
      const c = await caches.open(STAFF_CACHE);
      if ((await c.keys()).length < STAFF.length) await c.addAll(fresh(STAFF));
      e.ports[0]?.postMessage('ready');
    } catch { await caches.delete(STAFF_CACHE); e.ports[0]?.postMessage('failed'); }
  })());
});

async function latest(req) {
  const c = await caches.open(DATA), key = req.url.split('?')[0];
  const net = fetch(req).then(async (r) => { if (!r.ok) throw new Error(r.status); await c.put(key, r.clone()).catch(() => {}); return r; /* a full phone still gets the answer */ });
  try {
    return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3500))]);
  } catch {
    const saved = await c.match(key);
    if (!saved) return net;
    net.catch(() => {});
    const headers = new Headers(saved.headers);
    headers.set('x-saved-copy', '1');
    return new Response(await saved.blob(), { headers });
  }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), base = new URL('./', self.location);
  if (e.request.method !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  const path = url.pathname.slice(base.pathname.length);
  if (LATEST.includes(path)) return e.respondWith(latest(e.request));
  e.respondWith((async () => {
    for (const name of [APP, STAFF_CACHE]) {
      const hit = await (await caches.open(name)).match(e.request, { ignoreSearch: true });
      if (hit) return hit;
    }
    return fetch(e.request);
  })());
});
