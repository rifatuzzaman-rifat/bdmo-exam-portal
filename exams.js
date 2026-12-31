// Which exam the control room looks at. Live counts, Assign rooms and Room report share one choice.
import { CATS, CAT_NAME, sessionsOf, startedLast, clock } from './core.js';
import { examNow } from './room-editor.js';

let pick = null;
// On exam day it follows the clock. A choice made by hand lasts until the next exam starts.
export function examShown(store) {
  const list = sessionsOf(store.setup), now = examNow(store.setup);
  const auto = list.length > 1 && now.date === store.setup.event.date ? startedLast(list.map((s) => s.start), now.date, now) : 'all';
  if (pick && (pick.auto !== auto || (pick.v !== 'all' && !list.some((s) => s.start === pick.v)))) pick = null;
  const v = pick?.v ?? auto;
  return { list, auto, v, cats: catsOf(list, v) };
}
export const catsOf = (list, v) => list.find((s) => s.start === v)?.cats || CATS;
export const chooseExam = (store, v) => { const { auto } = examShown(store); pick = v ? { v, auto } : null; };
export const examChips = ({ list, v, auto = v }, key = 'exam') => (list.length < 2 ? '' : `<div class="exams"><div class="chips" role="group" aria-label="Which exam">${list.map((s) => `<button data-${key}="${s.start}" aria-pressed="${v === s.start}">${clock(s.start, 'en')} ${s.cats.map((c) => CAT_NAME[c]).join(', ')}</button>`).join('')}<button data-${key}="all" aria-pressed="${v === 'all'}">Whole day</button></div>${v === auto ? '' : `<button class="link" data-${key}="">Follow the clock</button>`}</div>`);
// The rooms people count in show one exam at a time, also before the exam day, when Live counts still shows the whole day.
export function examToCount(store) {
  const x = examShown(store), { date } = store.setup.event, early = x.list.length > 1 && x.auto === 'all' && examNow(store.setup).date < date;
  if (!early) return x;
  const auto = x.list[0].start, v = pick?.v ?? auto;
  return { ...x, auto, v, cats: catsOf(x.list, v) };
}
// The categories of one room to show. A category with no exam time belongs to every exam, so it is never lost.
export const catsShown = ({ list, v, cats }, all) => (v === 'all' ? all : all.filter((c) => cats.includes(c) || !list.some((s) => s.cats.includes(c))));
// The times a room is used, such as "10:00 AM, 2:00 PM".
export const timesOf = (list, cats) => list.filter((s) => s.cats.some((c) => cats.includes(c))).map((s) => clock(s.start, 'en').replace(' ', '\u00a0')).join(', ');
