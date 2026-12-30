// Short movements that show what is new. Nothing waits for them, and a phone that asks for
// less motion, or a browser that cannot do them, simply shows the result.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const smooth = () => (calm.matches ? 'auto' : 'smooth');
const move = (el, frames, ms, more) => { if (!el || calm.matches) return; try { el.animate(frames, { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', ...more }); } catch { /* old browser */ } };

export const appear = (el, more) => move(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 260, more);
export const pop = (el, more) => move(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }], 420, more);
const flash = (el) => move(el, [{ backgroundColor: '#8cc6fb' }, { backgroundColor: getComputedStyle(el).backgroundColor }], 1600, { easing: 'ease-out' });

const texts = (el) => new Map([...el.querySelectorAll('[data-live]')].map((x) => [x.dataset.live, x.localName === 'progress' ? x.value : x.textContent]));
function fill(bar, from) {
  const to = bar.value, start = performance.now();
  if (calm.matches || from === to) return;
  bar.value = from;
  const step = (now) => { const k = Math.min(1, Math.max(0, (now - start) / 600)); bar.value = from + (to - from) * (1 - (1 - k) ** 3); if (k < 1 && bar.isConnected) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
// A redraw replaces the whole section, so compare it with the one before: things with a new "data-in"
// key slide in, and things whose "data-live" text changed light up. Call before drawing, then call the result.
export function compare(el) {
  const keys = new Set([...el.querySelectorAll('[data-in]')].map((x) => x.dataset.in)), was = texts(el);
  return () => {
    for (const x of el.querySelectorAll('[data-in]')) if (!keys.has(x.dataset.in)) appear(x);
    for (const x of el.querySelectorAll('[data-live]')) {
      const old = was.get(x.dataset.live);
      if (old === undefined) continue;
      if (x.localName === 'progress') fill(x, old);
      else if (old !== x.textContent) (x.localName === 'td' ? flash : pop)(x);
    }
  };
}
