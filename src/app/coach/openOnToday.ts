/** Scroll only when needed: what already sits in the upper half stays put, heading included. */
function place(el: Element | null) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const high = r.top < window.innerHeight / 2;
  if (high && r.left >= 0 && r.right <= window.innerWidth) return;
  el.scrollIntoView({ block: high ? "nearest" : "start", inline: "center" });
}

/** Put the page on the running week, and on today's session inside it. */
export function openOnToday(weekSelector: string, todaySelector: string) {
  window.scrollTo(0, 0);
  if (weekSelector) place(document.querySelector(weekSelector));
  place(document.querySelector(todaySelector));
}

/** One week on screen: the page stays at the top, only the row of days slides to today. */
export function slideToToday(todaySelector: string) {
  window.scrollTo(0, 0);
  const day = document.querySelector<HTMLElement>(todaySelector), row = day?.parentElement;
  if (!day || !row) return;
  const d = day.getBoundingClientRect(), r = row.getBoundingClientRect();
  if (d.right > r.right || d.left < r.left) row.scrollLeft += d.left - r.left - 16;
}
