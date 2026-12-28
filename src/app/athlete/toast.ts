// Lightweight, non-blocking toast for the athlete app — a floating pill at the top
// (clear of the bottom sheets) that fades out on its own. Replaces blocking alert()s for reassurances
// (e.g. "going lighter is fine") so logging never stops to wait for a click.
let el: HTMLDivElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function showToast(message: string, ms = 3400) {
  if (!el) {
    el = document.createElement("div");
    el.setAttribute("role", "status");
    el.className = "n-toast";
    document.body.appendChild(el);
  }
  el.textContent = message;
  requestAnimationFrame(() => el?.classList.add("on"));
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => el?.classList.remove("on"), ms);
}
