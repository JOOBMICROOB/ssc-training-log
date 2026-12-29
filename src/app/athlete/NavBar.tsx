import { useEffect, useLayoutEffect, useRef } from "react";
import { icon, type IconName } from "./icons";
import { hop, shrinkOnScroll } from "./motion";

export type NavItem = { key: string; icon: IconName; label: string; name?: string; tone: string };

/**
 * The bottom menu, the same one in Training and in Nutrition. A lamp on its edge slides to the
 * page that opens and shines on it; while the page scrolls the menu makes itself a little smaller.
 */
export function NavBar({ items, active, onPick, label }: { items: NavItem[]; active: string; onPick: (key: string) => void; label: string }) {
  const nav = useRef<HTMLElement>(null), row = useRef<HTMLDivElement>(null), lamp = useRef<HTMLElement>(null), at = useRef("");
  const i = items.findIndex((n) => n.key === active);

  useLayoutEffect(() => {
    const p = lamp.current!, buttons = [...row.current!.querySelectorAll("button")];
    const place = (glide: boolean) => {
      const b = buttons[i], spot = b ? `translateX(${b.offsetLeft + b.offsetWidth / 2}px)` : "";
      if (spot === at.current) return;
      const fresh = !at.current;
      at.current = spot;
      if (!b) { p.style.opacity = "0"; return; } // a page that is not in the menu
      if (!glide || fresh) p.style.transition = "opacity .2s";
      p.style.transform = spot;
      p.style.color = `var(--c-${items[i].tone}-t)`;
      p.style.opacity = "1";
      if (!glide || fresh) { void p.offsetWidth; p.style.transition = ""; }
      else hop(b.querySelector(".n-i"), p.firstElementChild);
    };
    place(true);
    const ro = new ResizeObserver(() => place(false)); // another width, or the font that arrives
    buttons.forEach((b) => ro.observe(b)); ro.observe(row.current!);
    return () => ro.disconnect();
  }, [i, items]);
  useEffect(() => shrinkOnScroll(nav.current!, ".n-view"), []);

  return (
    <nav className="n-nav" aria-label={label} ref={nav}>
      <div className="row" ref={row}>
        <i className="lamp" ref={lamp} aria-hidden="true"><i /></i>
        {items.map((n) => (
          <button key={n.key} type="button" className={n.key === active ? "on" : ""} style={{ "--ct": `var(--c-${n.tone}-t)` } as React.CSSProperties}
            aria-label={n.name} aria-current={n.key === active ? "page" : undefined} onClick={() => onPick(n.key)}>
            <span className="i" dangerouslySetInnerHTML={{ __html: icon(n.icon) }} /><span data-t={n.label}>{n.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
