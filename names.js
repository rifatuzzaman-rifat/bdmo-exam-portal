// Who a winner is, from the student list a superadmin uploaded. It only helps people to check and read the
// winners: it is never saved on the device, and a winner can always be added without it.
import { CATS, parseRoll } from './core.js';
import { findStudent } from './plan.js';

const AGAIN = 60000, PRINT_WAIT = 4000;
export function winnerNames(changed) {
  const kept = new Map(); // "J 114462" -> { state, who, cat, at, asking }
  const roll = (name) => parseRoll(name)?.roll;
  async function look(cat, name) {
    const mine = await findStudent(roll(name), [cat]);
    if (mine) return { state: 'ok', who: mine.who, cat };
    if (mine === undefined) return { state: 'unknown' };
    const other = await findStudent(roll(name), CATS.filter((c) => c !== cat));
    return other ? { state: 'other', who: other.who, cat: other.cat } : { state: other === null ? 'none' : 'unknown' };
  }
  function ask(cat, name) {
    const key = `${cat} ${roll(name)}`, old = kept.get(key);
    if (old && (old.asking || old.state === 'ok' || Date.now() - old.at < AGAIN)) return old;
    const x = { state: old?.state || 'asking', who: old?.who, cat: old?.cat, at: Date.now() };
    kept.set(key, x);
    x.asking = look(cat, name).catch(() => ({ state: 'unknown' })).then((now) => { Object.assign(x, { who: undefined, cat: undefined }, now, { at: Date.now(), asking: null }); changed(); });
    return x;
  }
  addEventListener('online', () => { for (const [k, x] of kept) if (x.state === 'unknown' && !x.asking) kept.delete(k); changed(); });
  return {
    // { state, who, cat }. The state is ok, other (in another category), none (not in the list), unknown or asking.
    get: (cat, name) => (roll(name) === undefined ? { state: 'none' } : ask(cat, name)),
    // Before printing. A slow line never holds the paper up for long.
    ready(list) {
      const open = list.filter(([, name]) => roll(name) !== undefined).map(([cat, name]) => ask(cat, name).asking).filter(Boolean);
      return open.length ? Promise.race([Promise.all(open), new Promise((ok) => setTimeout(ok, PRINT_WAIT))]) : Promise.resolve();
    },
  };
}
// "Class 5" stays as it is, and "5" becomes "Class 5".
export const classOf = (who) => (/^\d+$/.test(who?.c || '') ? `Class ${who.c}` : who?.c || '');
