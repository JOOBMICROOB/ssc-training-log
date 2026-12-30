import { useEffect, useRef, useState, type ReactNode } from "react";
import { markExternalsSeen, markNoteChecked, setOrderDone } from "../../lib/data/athleteData";
import { showToast } from "../athlete/toast";
import { Avatar } from "./Avatar";
import { setTicked, type ClientRow } from "./coachData";
import { Icon } from "./Icon";
import { InstallHint } from "./PhoneNav";
import { freshenPrivate } from "./coachPrivate";
import { TeamBoard } from "./TeamBoard";
import { KINDS, todayItems, type Item } from "./todayItems";
import { localIso } from "./programView";
import { byDay, HEAVY, shows, type Kind, type Order } from "./today";

/**
 * Dashboard → Today: the page the console opens on. What asks something of the coach, to filter, to put in order of time and to
 * clear, beside who is in the heavy week, under how every group is doing (TeamBoard). An empty part is not shown: quiet days look quiet.
 */
const SHOWN = 5, HEAVY_SHOWN = 8, LINE_SHOWN = 20;
const UNDO_MS = 8000;
const ORDER_KEY = "ssc.coach.today.order";
/** One tap, and it says so when the cloud didn't take it. */
export async function finishOrders(ats: string[]) {
  if (!(await setOrderDone(ats, true))) showToast("Not saved, there is no connection. Try again in a moment.", 5000);
}

/** Really clears them, everything of one athlete in one go. */
async function commit(items: Item[]) {
  const notes = new Map<string, string[]>(), weeks = new Map<string, string[]>(), orders: string[] = [];
  const add = (m: Map<string, string[]>, id: string, x: string) => m.set(id, [...(m.get(id) ?? []), x]);
  for (const { who, clears } of items) {
    if ("note" in clears) add(notes, who, clears.note);
    else if ("report" in clears) add(weeks, who, clears.report);
    else if ("order" in clears) orders.push(clears.order);
    else setTicked(who, clears.tick);
  }
  notes.forEach((ids, who) => markNoteChecked(who, ...ids));
  weeks.forEach((w, who) => markExternalsSeen(who, w));
  if (orders.length) await finishOrders(orders);
}

/**
 * Cleared = gone from the page at once, and only really done after a few seconds (or on leaving the page). So everything
 * can be taken back, also what an athlete gets to see, and nothing has to ask "are you sure".
 */
function useClear() {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [bar, setBar] = useState<string | null>(null);
  const wait = useRef<{ items: Item[]; timer: number } | null>(null);
  const back = (items: Item[]) => setGone((g) => { const n = new Set(g); items.forEach((i) => n.delete(i.key)); return n; });
  const take = () => { const w = wait.current; wait.current = null; if (w) clearTimeout(w.timer); setBar(null); return w?.items ?? null; };
  // The page hides them a moment longer than needed: the board behind it follows a little later.
  const flush = () => { const items = take(); if (items) void commit(items).finally(() => setTimeout(() => back(items), 1200)); };
  const clear = (items: Item[]) => {
    if (!items.length) return;
    flush();
    setGone((g) => new Set([...g, ...items.map((i) => i.key)]));
    setBar(items.length === 1 ? `${items[0].c.name}, ${KINDS.find((k) => k.kind === items[0].kind)!.one.toLowerCase()}` : `${items.length} items`);
    wait.current = { items, timer: window.setTimeout(() => now.current(), UNDO_MS) };
  };
  const now = useRef(flush);
  now.current = flush;
  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") now.current(); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); now.current(); };
  }, []);
  return { gone, bar, clear, undo: () => { const items = take(); if (items) back(items); } };
}

export function TodayView({ mine, head, myCoach, onOpenProgram, onOpenAthlete, onSeeCoach }: {
  mine: ClientRow[]; head: boolean; myCoach: string;
  onOpenProgram: (id: string) => void; onOpenAthlete: (id: string) => void; onSeeCoach: (coachId: string) => void;
}) {
  useEffect(freshenPrivate, []);
  const [allHeavy, setAllHeavy] = useState(false), [kind, setKind] = useState<Kind | "all">("all"), [who, setWho] = useState("");
  const [order, setOrder] = useState<Order>(() => { try { const o = localStorage.getItem(ORDER_KEY); return o === "new" || o === "old" ? o : "topic"; } catch { return "topic"; } });
  const pickOrder = (o: Order) => { setOrder(o); try { localStorage.setItem(ORDER_KEY, o); } catch { /* only now then */ } };
  const { gone, bar, clear, undo } = useClear();

  const today = localIso(new Date());
  const items = todayItems(mine, head, myCoach);
  const here = items.filter((i) => !gone.has(i.key)), ofWho = here.filter((i) => !who || i.who === who);
  const list = here.filter((i) => shows(i, kind, who)), heavy = ofWho.filter((i) => i.kind === "heavy").sort((a, b) => a.c.name.localeCompare(b.c.name));
  const all = kind === "all" ? ofWho : list; // what "Clear all" takes: on All really everything, the heavy week beside it too
  const people = [...new Map(here.map((i) => [i.who, i.c.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  if (who && !people.some(([id]) => id === who)) { const c = items.find((i) => i.who === who)?.c; people.push([who, c?.name ?? "Nobody"]); }
  const rank = (i: Item) => (i.kind === "week" ? i.c.rank : i.kind === "quiet" || i.kind === "order" ? i.at : -i.at); // what waits longest first, news newest first
  const parts = order === "topic"
    ? KINDS.map((k) => ({ title: k.title, hint: k.hint, items: list.filter((i) => i.kind === k.kind).sort((a, b) => rank(a) - rank(b)) })).filter((g) => g.items.length)
    : byDay(list, today, order).map((g) => ({ ...g, hint: undefined }));
  const row = (it: Item) => <Row key={it.key} it={it} line={order !== "topic"} onDone={() => clear([it])} onOpen={() => (it.c.owned || it.c.shared ? onOpenProgram : onOpenAthlete)(it.who)} />;

  return (
    <div className="cc-page cc-td">
      <InstallHint />
      <div className="cc-td-head">
        <h1>Today</h1>
        <p className="cc-td-date">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).replace(",", "")}{here.length > 0 && <>, <b>{here.length} to look at</b></>}</p>
      </div>
      <TeamBoard onOpen={(c) => (c.owned || c.shared ? onOpenProgram : onOpenAthlete)(c.athleteId)} onSeeCoach={onSeeCoach} />
      <div className="cc-td-bar">
        <div className="cc-chips" role="group" aria-label="Show">
          <button type="button" className="cc-chip" aria-current={kind === "all"} onClick={() => setKind("all")}>All<span>{ofWho.length}</span></button>
          {KINDS.map((k) => ({ ...k, n: here.filter((i) => shows(i, k.kind, who)).length })).filter((k) => k.n || kind === k.kind).map((k) => (
            <button type="button" key={k.kind} className="cc-chip" aria-current={kind === k.kind} onClick={() => setKind(k.kind)}>{k.short}<span>{k.n}</span></button>
          ))}
        </div>
        <div className="cc-td-tools">
          <select className="cc-sel" aria-label="Athlete" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          <select className="cc-sel" aria-label="Order" value={order} onChange={(e) => pickOrder(e.target.value as Order)}><option value="topic">By topic</option><option value="new">Newest</option><option value="old">Oldest</option></select>
          <button type="button" className="cc-mini" disabled={!all.length} onClick={() => clear(all)}>Clear all{all.length > 0 && ` ${all.length}`}</button>
        </div>
      </div>
      <div className="cc-td-grid">
        <div className="cc-td-main">
          {order === "topic" ? parts.map((g) => <Part key={g.title + (kind !== "all" || !!who)} g={g} max={kind === "all" && !who ? SHOWN : LINE_SHOWN} row={row} />) : <Line parts={parts} total={list.length} row={row} />}
          {!list.length && (kind === "all" && !who
            ? <div className="cc-td-clear"><Icon name="check" /><b>All clear</b><span>Nothing is waiting for you right now.</span></div>
            : <div className="cc-td-clear"><Icon name="check" /><b>Nothing left here</b><button type="button" className="cc-mini" onClick={() => { setKind("all"); setWho(""); }}>Show everything</button></div>)}
        </div>
        {kind !== "heavy" && <aside className="cc-td-side">
          <section className="cc-panel">
            <h2>Heavy week<span>{heavy.length || ""}</span></h2>
            <p className="cc-cell-s">Athletes in week {HEAVY} of their block now</p>
            {(allHeavy ? heavy : heavy.slice(0, HEAVY_SHOWN)).map((it) => <HeavyRow key={it.key} it={it} onOpen={() => onOpenProgram(it.who)} onDone={() => clear([it])} />)}
            {!allHeavy && heavy.length > HEAVY_SHOWN && <button type="button" className="cc-xbtn" onClick={() => setAllHeavy(true)}>Show all {heavy.length}</button>}
            {!heavy.length && <p className="cc-td-none">Nobody to follow right now.</p>}
          </section>
        </aside>}
      </div>
      {bar && <div className="cc-td-undo" role="status"><span>Cleared: {bar}</span><button type="button" onClick={undo}>Undo</button></div>}
    </div>
  );
}

type Shown = { title: string; hint?: string; items: Item[] };
const Head = ({ g }: { g: Shown }) => <h2>{g.title}<span>{g.items.length}</span>{g.hint && <small>{g.hint}</small>}</h2>;
function Part({ g, max, row }: { g: Shown; max: number; row: (it: Item) => ReactNode }) {
  const [more, setMore] = useState(false), shown = more ? g.items : g.items.slice(0, max);
  return (
    <section className="cc-td-part" aria-label={g.title}>
      <Head g={g} />
      {shown.map(row)}
      {g.items.length > shown.length && <button type="button" className="cc-xbtn" onClick={() => setMore(true)}>Show all {g.items.length}</button>}
    </section>
  );
}
/** Everything in order of time, a heading per day. */
function Line({ parts, total, row }: { parts: Shown[]; total: number; row: (it: Item) => ReactNode }) {
  const [more, setMore] = useState(false);
  let left = more ? Infinity : LINE_SHOWN;
  return <>
    {parts.map((g) => { const shown = g.items.slice(0, Math.max(0, left)); left -= shown.length; return shown.length > 0 && <section key={g.title} className="cc-td-part" aria-label={g.title}><Head g={g} />{shown.map(row)}</section>; })}
    {!more && total > LINE_SHOWN && <button type="button" className="cc-xbtn cc-td-all" onClick={() => setMore(true)}>Show all {total}</button>}
  </>;
}

function useTick(onDone: () => void): [boolean, () => void] {
  const [busy, setBusy] = useState(false);
  return [busy, () => { if (busy) return; setBusy(true); setTimeout(() => { onDone(); setBusy(false); }, 220); }]; // the tick is seen before the row goes
}
const Tick = ({ name, busy, go }: { name: string; busy: boolean; go: () => void }) => <button type="button" className="cc-td-tick" title="Clear" aria-label={`Clear: ${name}`} disabled={busy} onClick={go}><Icon name="check" /></button>;

function Row({ it, line, onOpen, onDone }: { it: Item; line: boolean; onOpen: () => void; onDone: () => void }) {
  const [busy, go] = useTick(onDone), { c } = it, topic = KINDS.find((k) => k.kind === it.kind)!.one;
  return (
    <div className="cc-td-row" data-done={busy || undefined}>
      <button type="button" className="cc-td-open" onClick={onOpen}>
        <Avatar src={c.avatar} name={c.name} size={42} />
        <span className="t"><span className="who"><b>{c.name}</b><small>{(line ? [topic, it.extra] : [it.extra, it.extra ? it.when?.replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase()) : it.when]).filter(Boolean).join(", ")}</small></span><span className={`what${it.low ? " low" : it.good ? " good" : ""}`}>{it.text}</span></span>
      </button>
      {it.go && <button type="button" className="cc-mini" onClick={onOpen}>{it.go}</button>}
      <Tick name={`${c.name}, ${topic}`} busy={busy} go={go} />
    </div>
  );
}

function HeavyRow({ it, onOpen, onDone }: { it: Item; onOpen: () => void; onDone: () => void }) {
  const [busy, go] = useTick(onDone);
  return (
    <div className="cc-td-heavy" data-done={busy || undefined}>
      <button type="button" onClick={onOpen}><Avatar src={it.c.avatar} name={it.c.name} size={36} /><span className="t"><b>{it.c.name}</b><small>{it.text}</small><small>{it.extra}</small></span></button>
      <Tick name={`${it.c.name}, heavy week`} busy={busy} go={go} />
    </div>
  );
}
