import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { install, isApple, isInstalled, useInstallOffer, useOnline, usePhone } from "./phone";
import type { IconName } from "../athlete/icons";
import { shrinkOnScroll } from "../athlete/motion";
import { Mark, useLamp } from "../athlete/NavBar";

/** A window from the bottom of the screen, above the bottom bar and the keyboard. */
export function Sheet({ title, onClose, children, tall }: { title: ReactNode; onClose: () => void; children: ReactNode; tall?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return createPortal(
    <div className="cc-modal-scrim" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className={`cc-modal cc-sheet${tall ? " cc-sheet-tall" : ""}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="cc-sheet-head"><b>{title}</b><button type="button" className="cc-round" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        {children}
      </div>
    </div>, document.querySelector(".cc") ?? document.body);
}

export type NavItem = { label: string; icon: IconName; on: boolean; go: () => void; /** how many wait there */ n?: number };
/** What used to be two rows of tabs: the pages a coach opens all day, one tap away, at the thumb. */
export function PhoneNav({ items, more, moreOn = false, moreNew }: { items: NavItem[]; more: (close: () => void) => ReactNode; moreOn?: boolean; /** something new behind More */ moreNew?: number | "dot" }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false), bar = useRef<HTMLElement>(null), lamp = useRef<HTMLElement>(null);
  useEffect(() => (bar.current ? shrinkOnScroll(bar.current) : undefined), [phone]);
  const lit = items.findIndex((it) => it.on);
  useLamp(bar, lamp, lit < 0 && moreOn ? items.length : lit, undefined, phone);
  if (!phone) return null;
  const close = () => setOpen(false);
  return <>
    <nav className="cc-tabbar" aria-label="Main" ref={bar}>
      <i className="lamp" ref={lamp} aria-hidden="true"><i /></i>
      {items.map((it) => <button key={it.label} type="button" aria-current={it.on ? "page" : undefined} onClick={it.go}><Icon name={it.icon} /><span>{it.label}</span>{!!it.n && <em className="cn-count" aria-label={`${it.n} waiting`}>{it.n}</em>}</button>)}
      <button type="button" aria-current={moreOn ? "page" : undefined} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="more" /><span>More</span>{moreNew && <Mark n={moreNew} className="cc-new" />}</button>
    </nav>
    {open && <Sheet title="More" onClose={close}><div className="cc-more-list">{more(close)}</div></Sheet>}
  </>;
}
export function MoreItem({ icon, children, hint, on, n, onClick }: { icon: IconName; children: ReactNode; hint?: string; on?: boolean; n?: number | "dot"; onClick: () => void }) {
  return <button type="button" className="cc-more-item" aria-current={on || undefined} onClick={onClick}><Icon name={icon} /><span>{children}{hint && <small>{hint}</small>}</span>{n && <Mark n={n} className="cc-new" />}</button>;
}
export const MoreWho = ({ name, photo }: { name: string; photo?: string }) => <div className="cc-more-who"><Avatar src={photo} name={name} size={40} /><span>Signed in as<b>{name}</b></span></div>;

/* -------------------------------------------------- the console on the home screen --- */
export const canInstall = () => !isInstalled();
export function InstallSheet({ onClose }: { onClose: () => void }) {
  const offer = useInstallOffer(), apple = isApple();
  return (
    <Sheet title="Put it on your home screen" onClose={onClose}>
      <p className="cc-install-why">It then opens like any other app, full screen and straight on your athletes.</p>
      {offer ? <button type="button" className="cc-primary cc-install-go" onClick={() => void install(offer).then(onClose)}>Install SSC Coach</button>
        : apple ? <ol className="cc-steps"><li>Open this page in <b>Safari</b>.</li><li>Tap <b>Share</b>, the square with the arrow up.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>
        : <ol className="cc-steps"><li>Open this page in <b>Chrome</b>.</li><li>Tap the <b>⋮</b> menu at the top right.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li></ol>}
      <p className="cc-install-why">You sign in once more in the new app. After that it remembers you.</p>
    </Sheet>
  );
}
const HINT_KEY = "ssc.coach.installHint";
/** One quiet line on a phone's browser, gone for good once closed or installed. */
export function InstallHint() {
  const phone = usePhone();
  const [gone, setGone] = useState(() => { try { return localStorage.getItem(HINT_KEY) === "1"; } catch { return false; } });
  const [open, setOpen] = useState(false);
  if (!phone || gone || !canInstall()) return null;
  const hide = () => { setGone(true); try { localStorage.setItem(HINT_KEY, "1"); } catch { /* shows again next time */ } };
  return <>
    <div className="cc-install"><button type="button" onClick={() => setOpen(true)}><Icon name="home" /><span><b>Use this as an app</b>Put it on your home screen</span></button><button type="button" className="cc-ico" aria-label="Don't show this again" onClick={hide}><Icon name="x" className="sm" /></button></div>
    {open && <InstallSheet onClose={() => { setOpen(false); hide(); }} />}
  </>;
}

/** Without internet the console keeps working; this says what that means. */
export function NetBar() {
  return useOnline() ? null : <div className="cc-net" role="status"><b>No connection.</b> Keep this open: your changes are sent as soon as you're back online.</div>;
}

/** Two halves of a page that sit next to each other on a desktop: on a phone, one at a time. */
export function PhoneTabs<K extends string>({ value, onPick, options }: { value: K; onPick: (k: K) => void; options: readonly (readonly [K, string])[] }) {
  if (!usePhone()) return null;
  return <div className="cc-panes" role="tablist">{options.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onPick(k)}>{label}</button>)}</div>;
}

/** Something that sits beside the work on a desktop: on a phone it folds away until it's needed. */
export function PhoneFold({ title, children }: { title: string; children: ReactNode }) {
  if (!usePhone()) return <>{children}</>;
  return <details className="cc-fold"><summary>{title}<Icon name="down" className="sm" /></summary>{children}</details>;
}

/** A note that is never lost: a phone doesn't always leave the field before it changes page or app. */
export function PhoneNote({ id, value, onSave }: { id: string; value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  const now = useRef({ text, value, onSave });
  now.current = { text, value, onSave };
  useEffect(() => setText(value), [value]);
  const save = () => { const n = now.current; if (n.text !== n.value) n.onSave(n.text); };
  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); save(); };
  }, []);
  return <input id={id} className="cc-db-search" value={text} placeholder="Write a note" enterKeyHint="done" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}
