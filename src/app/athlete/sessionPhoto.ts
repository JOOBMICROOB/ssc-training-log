/**
 * The photo behind "Today's session": another one every time the athlete comes back to the
 * dashboard, all of them once in a random order before one returns.
 *
 * Privacy: these are real athletes at meets. Each file in public/assets/session is blurred evenly,
 * no more than needed: the larger the faces in it, the stronger (about 14% of the width of the
 * largest face), so that nobody can be recognised; they carry no metadata. That blur is in the
 * pixels. Never put a sharp face there and blur it with CSS: anyone could open the file.
 */
export const SESSION_PHOTOS = 24;
/** From 13 on: the ones with a white background get a vignette; 23 is taken at a meet, like the first twelve. */
const onPaper = (n: number) => n > 12 && n !== 23;
const KEY = "ssc.session.photo.2027"; // a new name: the new photos are mixed in at once, not after the old round

/** The photos still to come, the one on screen first. Never the same one twice in a row. */
export function nextPhotos(left: number[], rnd: () => number = Math.random): number[] {
  const shown = left[0], rest = left.slice(1).filter((n) => Number.isInteger(n) && n >= 1 && n <= SESSION_PHOTOS);
  if (rest.length) return rest;
  const all = Array.from({ length: SESSION_PHOTOS }, (_, i) => i + 1);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  if (all[0] === shown) all.push(all.shift()!);
  return all;
}

export const photoFile = (n: number) => `/assets/session/${String(n).padStart(2, "0")}.${n > 12 ? "webp" : "jpg"}`;
let left: number[] | null = null;
const list = (): number[] => {
  if (!left) { try { const s: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); left = Array.isArray(s) ? s : []; } catch { left = []; } }
  return left;
};

const remember = (queue: number[]) => {
  left = queue;
  try { localStorage.setItem(KEY, JSON.stringify(queue)); } catch { /* then it starts over next time */ }
};
/** The last photo of a round: the next round is drawn now, so that its first one can be fetched ahead. */
export const withNext = (queue: number[]): number[] => (queue.length > 1 ? queue : [...queue, ...nextPhotos(queue)]);

/** Photos that are here completely: the one on screen and the one after it. */
const ready = new Map<number, HTMLImageElement>();
const coming = new Map<number, Promise<boolean>>();

/** Fetches a whole photo and unpacks it. Half a file counts as none; `stored` = only what is on the phone already. */
function fetchPhoto(n: number, stored = false): Promise<boolean> {
  if (ready.has(n)) return Promise.resolve(true);
  const busy = coming.get(n);
  if (busy && !stored) return busy;
  const job = (async () => {
    try {
      const res = stored ? await caches.match(photoFile(n)) : await fetch(photoFile(n));
      if (!res?.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return false; // a missing file comes back as the page
      const img = new Image(), url = URL.createObjectURL(await res.blob());
      img.className = onPaper(n) ? "ph paper" : "ph"; img.alt = ""; img.decoding = "sync"; img.draggable = false; img.src = url;
      try { await img.decode(); } catch { URL.revokeObjectURL(url); return false; }
      ready.set(n, img);
      return true;
    } catch { return false; } finally { coming.delete(n); }
  })();
  if (!stored) coming.set(n, job);
  return job;
}

/** What to show now: the next photo if it is here, else the one of last time if that is, else wait for the next. */
export function choosePhoto(queue: number[], here: (n: number) => boolean, rnd?: () => number): { queue: number[]; wait: boolean } {
  const next = nextPhotos(queue, rnd);
  if (here(next[0])) return { queue: next, wait: false };
  return queue.length && here(queue[0]) ? { queue, wait: false } : { queue: next, wait: true };
}

function put(hero: HTMLElement, n: number, soft: boolean) {
  const img = ready.get(n)!.cloneNode() as HTMLImageElement;
  if (soft) img.classList.add("late");
  hero.querySelector(".ph")?.remove();
  hero.prepend(img);
  hero.classList.remove("wait");
  remember(withNext(list()));
  const after = list()[1];
  void fetchPhoto(after);
  for (const [k, old] of ready) if (k !== n && k !== after) { URL.revokeObjectURL(old.src); ready.delete(k); }
}

/**
 * The dashboard opens: another photo, but only one that is here completely, so it is never seen half. Until there is one the
 * card shows that it is loading (`.wait` in look.css); without internet any photo on the phone will do, or else the plain card.
 */
export async function showSessionPhoto(hero: HTMLElement): Promise<void> {
  if (hero.dataset.photo) return; // once per visit, not with every sync
  hero.dataset.photo = "1";
  const { queue, wait } = choosePhoto(list(), (n) => ready.has(n));
  remember(queue);
  if (!wait) { put(hero, queue[0], false); return; }
  hero.classList.add("wait");
  if (await fetchPhoto(queue[0])) { put(hero, queue[0], true); return; }
  for (let n = 1; n <= SESSION_PHOTOS; n++) if (await fetchPhoto(n, true)) { put(hero, n, true); return; }
  hero.classList.remove("wait");
  window.addEventListener("online", () => { delete hero.dataset.photo; if (hero.isConnected) void showSessionPhoto(hero); }, { once: true });
}
