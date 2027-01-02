import { T } from "../../lib/i18n";
import { getDashboard, subscribeDashboard, setShopSize, setShopQty, setShopNote, submitShopOrder, type DashboardData } from "../../lib/data/athleteData";
import { showToast } from "./toast";
import { icon } from "./icons";
import { soft } from "./softText";
import { closeSheet, openSheet, repaint } from "./motion";

/**
 * Team shop (design 5b). Coach-managed catalogue + the athlete's request — no
 * checkout, payment by invoice, kit collected at the gym. Size (apparel only),
 * quantities and note persist. The comp tee's first unit is free until the
 * athlete's free-tee allowance is used (coach-toggled); extras are paid.
 */

const SIZES = ["XS", "S", "M", "L", "XL"];
type Product = DashboardData["shopProducts"][number];

const freeUnits = (p: Product, athlete: DashboardData["athlete"]) =>
  p.freeEligible && !athlete.freeTeeUsed ? 1 : 0;

export function wireShop(host: HTMLElement, athleteId: string): () => void {
  const sizesEl = host.querySelector<HTMLElement>("#shopSizes");
  const listEl = host.querySelector<HTMLElement>("#shopProducts");
  const noteEl = host.querySelector<HTMLTextAreaElement>("#shopNote");
  const countEl = host.querySelector<HTMLElement>("#shopCount");
  const totalEl = host.querySelector<HTMLElement>("#shopTotal");
  const submitEl = host.querySelector<HTMLElement>("#shopSubmit");
  const submitTxt = host.querySelector<HTMLElement>("#shopSubmitTxt");

  // Photo lightbox (supports up to 3 images, horizontal scroll-snap).
  const light = document.createElement("div");
  light.className = "n-shade";
  document.body.appendChild(light);
  const openLightbox = (images: string[]) => {
    light.innerHTML = `<div class="n-sheet">
      <div class="n-head"><h2>${T("Photos")}</h2><button data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <div style="display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;border-radius:22px;margin-top:12px">${images.map((src) => `<img src="${src}" alt="" style="flex:0 0 100%;scroll-snap-align:center;width:100%;aspect-ratio:1/1;object-fit:contain;background:#fff;border-radius:22px;display:block">`).join("")}</div>
      ${images.length > 1 ? `<p class="n-s" style="text-align:center;margin-top:10px">${T`Swipe for more, ${images.length} photos`}</p>` : ""}
    </div>`;
    openSheet(light);
  };
  light.addEventListener("click", (e) => {
    if (e.target === light || (e.target as HTMLElement).closest("[data-close]")) closeSheet(light);
  });

  function render() {
    const d = getDashboard(athleteId);
    const { size, cart } = d.shopOrder;

    if (sizesEl)
      sizesEl.innerHTML = SIZES.map((s) => `<button data-size="${s}" class="${s === size ? "on" : ""}">${s}</button>`).join("");

    if (listEl)
      repaint(listEl, d.shopProducts
        .map((p) => {
          const qty = cart[p.id] ?? 0;
          const imgs = p.images ?? [];
          // Show "1st free" only until the free unit is actually in the cart.
          const freeRemaining = freeUnits(p, d.athlete) > qty;
          const meta = [p.desc, p.sized ? T`size ${size}` : null].filter(Boolean).join(", ");
          const price = freeRemaining ? T("1st free") : `€${p.price}`;
          return `<div class="n-row" data-flip="${p.id}"><button data-photo="${p.id}" class="n-thumb" aria-label="${T`Photos of ${soft(p.name)}`}">${imgs[0] ? `<img src="${imgs[0]}" alt="">` : ""}</button>
            <span class="t"><b>${soft(p.name)}</b><span class="n-s">${meta}</span><br><span class="n-num ${freeRemaining ? "n-good" : ""}" style="font-weight:600">${price}</span></span>
            <span class="n-qty n-num"><button data-minus="${p.id}" aria-label="${T("One less")}">−</button><b data-tick="${p.id}" data-on="${qty ? 1 : 0}" style="position:relative">${qty}</b><button data-plus="${p.id}" aria-label="${T("One more")}">+</button></span></div>`;
        })
        .join(""));

    if (noteEl && document.activeElement !== noteEl) noteEl.value = d.shopOrder.note;

    const items = Object.values(cart).reduce((a, b) => a + b, 0);
    const total = d.shopProducts.reduce((sum, p) => sum + Math.max(0, (cart[p.id] ?? 0) - freeUnits(p, d.athlete)) * p.price, 0);
    if (countEl) countEl.textContent = items === 0 ? T("Nothing selected") : T`${items} item${items === 1 ? "" : "s"}, size ${size}`;
    if (totalEl) totalEl.textContent = `€${total}`;
    if (submitTxt) submitTxt.textContent = items === 0 ? T("Pick something first") : T("Send request to coach");
    submitEl?.classList.toggle("wait", items === 0);
  }

  sizesEl?.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-size]");
    if (b?.dataset.size) setShopSize(athleteId, b.dataset.size);
  });
  listEl?.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const photo = t.closest<HTMLElement>("[data-photo]");
    if (photo?.dataset.photo) {
      const p = getDashboard(athleteId).shopProducts.find((x) => x.id === photo.dataset.photo);
      if (p) openLightbox(p.images);
      return;
    }
    const plus = t.closest<HTMLElement>("[data-plus]");
    if (plus?.dataset.plus) return setShopQty(athleteId, plus.dataset.plus, 1);
    const minus = t.closest<HTMLElement>("[data-minus]");
    if (minus?.dataset.minus) return setShopQty(athleteId, minus.dataset.minus, -1);
  });
  noteEl?.addEventListener("input", () => setShopNote(athleteId, noteEl.value));
  submitEl?.addEventListener("click", () => {
    const d = getDashboard(athleteId);
    const items = Object.values(d.shopOrder.cart).reduce((a, b) => a + b, 0);
    if (items === 0) return;
    if (confirm(T("Send this request to your coach? Payment by invoice."))) {
      submitShopOrder(athleteId);
      showToast(T("Request sent. Your coach will invoice you."));
    }
  });

  const unsub = subscribeDashboard(render);
  render();
  return () => {
    unsub();
    light.remove();
  };
}
