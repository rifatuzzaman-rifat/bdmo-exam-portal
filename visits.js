// Counts visits to the public pages with Vercel Web Analytics. It uses no cookies, and only the page address is sent:
// everything after ? or # is cut off first. A username is never in the address. The team pages are not counted.
if (location.hostname === 'bdmo-exam-portal.vercel.app') {
  window.va = (...args) => { (window.vaq = window.vaq || []).push(args); };
  window.va('beforeSend', (e) => ({ ...e, url: e.url.split(/[?#]/)[0] }));
  const s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  document.head.append(s);
}
