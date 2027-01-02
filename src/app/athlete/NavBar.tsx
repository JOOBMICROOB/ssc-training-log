import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { T } from "../../lib/i18n";
import { icon, type IconName } from "./icons";
import { hop } from "./motion";
import { followScroll } from "./navFollow";

export type NavItem = { key: string; icon: IconName; label: string; name?: string; tone: string; /** a round button in the middle that does something instead of opening a page */ act?: boolean; /** how many wait there, or only a dot */ n?: number | "dot" };

/** The number on a page in the menu. */
export const Mark = ({ n, className = "cnt" }: { n: number | "dot"; className?: string }) => <em className={`${className}${n === "dot" ? " dot" : ""}`} aria-hidden="true">{n === "dot" ? "" : n > 99 ? "99+" : n}</em>;

/** Puts the lamp above button `i` of `row`; -1 = a page that is not in the menu. `on` = the menu is there. */
export function useLamp(row: RefObject<HTMLElement>, lamp: RefObject<HTMLElement>, i: number, tone?: string, on = true) {
  const at = useRef("");
  useLayoutEffect(() => {
    if (!on || !row.current || !lamp.current) { at.current = ""; return; }
    const p = lamp.current, buttons = [...row.current.querySelectorAll("button")];
    const place = (glide: boolean) => {
      const b = buttons[i], spot = b ? `translateX(${b.offsetLeft + b.offsetWidth / 2}px)` : "";
      if (spot === at.current) return;
      const fresh = !at.current;
      at.current = spot;
      if (!b) { p.style.opacity = "0"; return; }
      if (!glide || fresh) p.style.transition = "opacity .2s";
      p.style.transform = spot;
      if (tone) p.style.color = tone;
      p.style.opacity = "1";
      if (!glide || fresh) { void p.offsetWidth; p.style.transition = ""; }
      else hop(b.querySelector(".n-i"), p.firstElementChild);
    };
    place(true);
    const ro = new ResizeObserver(() => place(false)); // another width, or the font that arrives
    buttons.forEach((b) => ro.observe(b)); ro.observe(row.current);
    return () => ro.disconnect();
  }, [i, tone, on]);
}

/**
 * The bottom menu, the same one in Training and in Nutrition. A lamp on its edge slides to the
 * page that opens and shines on it; while the page scrolls the menu makes itself a little smaller.
 */
export function NavBar({ items, active, onPick, label }: { items: NavItem[]; active: string; onPick: (key: string) => void; label: string }) {
  const nav = useRef<HTMLElement>(null), row = useRef<HTMLDivElement>(null), lamp = useRef<HTMLElement>(null);
  const i = items.findIndex((n) => n.key === active);
  useLamp(row, lamp, i, items[i] && `var(--c-${items[i].tone}-t)`);
  useEffect(() => followScroll(nav.current!, ".n-view"), []);

  return (
    <nav className="n-nav" aria-label={label} ref={nav}>
      <div className="row" ref={row}>
        <i className="lamp" ref={lamp} aria-hidden="true"><i /></i>
        {items.map((n) => (
          <button key={n.key} type="button" className={n.act ? "act" : n.key === active ? "on" : ""} style={{ "--ct": `var(--c-${n.tone}-t)` } as React.CSSProperties}
            aria-label={n.n ? `${n.name ?? n.label}, ${T("new")}` : n.name} aria-current={n.key === active ? "page" : undefined} onClick={() => onPick(n.key)}>
            <span className="i" dangerouslySetInnerHTML={{ __html: icon(n.icon) }} />{n.n && <Mark n={n.n} />}{!n.act && <span data-t={n.label}>{n.label}</span>}
          </button>
        ))}
      </div>
    </nav>
  );
}
