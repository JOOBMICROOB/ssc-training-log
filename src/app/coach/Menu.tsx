import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import type { IconName } from "../athlete/icons";

/**
 * A button that opens a small menu. The menu hangs above the page (not inside the
 * card it belongs to), so a scrolling week can't cut it off.
 */
export function Menu({ button, className = "cc-more", title, children }: { button: ReactNode; className?: string; title?: string; children: (close: () => void) => ReactNode }) {
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  useLayoutEffect(() => {
    if (!open || !btn.current || !box.current) return;
    const place = () => {
      const b = btn.current!.getBoundingClientRect(), m = box.current!;
      const w = m.offsetWidth, h = m.offsetHeight, below = b.bottom + 6 + h < window.innerHeight - 8;
      m.style.left = `${Math.max(8, Math.min(b.right - w < 8 ? b.left : b.right - w, window.innerWidth - w - 8))}px`;
      m.style.top = `${below ? b.bottom + 6 : Math.max(8, b.top - h - 6)}px`;
    };
    place();
    box.current.querySelector<HTMLElement>("button:not(:disabled), select")?.focus({ preventScroll: true });
    const away = (e: Event) => { const t = e.target as HTMLElement; if (!box.current?.contains(t) && !btn.current?.contains(t) && !t.classList?.contains("cc-menu-shade")) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close(); btn.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const all = [...box.current!.querySelectorAll<HTMLElement>(".cc-mi:not(:disabled)")];
      if (!all.length || (e.target as HTMLElement).tagName === "SELECT") return;
      e.preventDefault();
      const i = all.indexOf(document.activeElement as HTMLElement);
      all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("scroll", place, true); // stays with its button
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button ref={btn} type="button" className={className} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>{button}</button>
      {open && createPortal(<>
        {/* only shown on a phone, where the menu is a window from the bottom: a tap beside it closes it and does nothing else */}
        <div className="cc-menu-shade" onClick={(e) => { e.stopPropagation(); close(); }} />
        <div ref={box} className="cc-menu" role="menu" onClick={(e) => e.stopPropagation()}>{children(close)}</div>
      </>, btn.current?.closest(".cc") ?? document.body)}
    </>
  );
}

export function MenuItem({ children, hint, icon, danger, checked, disabled, onClick }: { children: ReactNode; hint?: string; icon?: IconName; danger?: boolean; checked?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`cc-mi${danger ? " cc-mi-bad" : ""}`} role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked} disabled={disabled} onClick={onClick}>
      <span className="cc-mi-ico">{checked === undefined ? icon && <Icon name={icon} className="sm" /> : checked && <Icon name="check" className="sm" />}</span>
      <span>{children}{hint && <small>{hint}</small>}</span>
    </button>
  );
}
export const MenuLine = () => <hr className="cc-menu-line" />;
