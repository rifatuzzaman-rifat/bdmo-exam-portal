// Room pages show one exam at a time and follow the clock. Tests about counting look at the whole day,
// so they give the same result on any date. A page opened with ?at= keeps following that time.
export const wholeDay = (ctx) => ctx.addInitScript(() => {
  if (new URLSearchParams(location.search).has('at')) return;
  const press = () => document.querySelector(':is(#live, #rooms, #room, #workrooms, #workroom) [data-exam=all][aria-pressed=false]')?.click();
  new MutationObserver(press).observe(document, { childList: true, subtree: true });
});
