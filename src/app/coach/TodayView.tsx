import { useEffect, useRef, useState, type ReactNode } from "react";
import { markExternalsSeen, markNoteChecked, ordersDone, ordersOf, setOrderDone, teamRead, viewDashboard, getShopProducts, type ShopOrder } from "../../lib/data/athleteData";
import { externalsText, newWeeks, weekWith } from "../../lib/program/externals";
import { soft } from "../athlete/softText";
import { showToast } from "../athlete/toast";
import { Avatar } from "./Avatar";
import { COACHES, getClients, getTicked, refreshTeam, setTicked, teamSummary, type ClientRow } from "./coachData";
import { Icon } from "./Icon";
import { InstallHint } from "./PhoneNav";
import { fmtRange, localIso } from "./programView";
import { byDay, dayName, HEAVY, heavyKey, isTicked, painKey, quietKey, shows, signalsOf, weekKey, type Entry, type Kind, type Order, type Week } from "./today";
import { programStatus } from "./coachPlanning";
import { mondayOf } from "./coachProgram";

/**
 * Dashboard → Today: the page the console opens on. What asks something of the coach, to filter, to put in order of time and to
 * clear, beside who is in the heavy week and (head coach) how every group is doing. An empty part is not shown: quiet days look quiet.
 */
type Item = Entry & { key: string; c: ClientRow; text: ReactNode; /** on top of the day it is from */ extra?: string; when?: string; low?: boolean; go?: string; /** what clearing it means */ clears: { note: string } | { report: string } | { order: string } | { tick: string } };
const KINDS: { kind: Kind; title: string; short: string; one: string; hint?: string }[] = [
  { kind: "message", title: "Messages", short: "Messages", one: "Message", hint: "Cleared, the athlete sees that you read it" },
  { kind: "checkin", title: "Check-ins", short: "Check-ins", one: "Check-in", hint: "What plays outside training" },
  { kind: "pain", title: "Pain in the last session", short: "Pain", one: "Pain" },
  { kind: "quiet", title: "Not trained for a while", short: "Not trained", one: "Not trained", hint: "Cleared, they come back after three days" },
  { kind: "week", title: "Weeks to write", short: "Weeks", one: "Week to write", hint: "Cleared, only the reminder goes" },
  { kind: "order", title: "Shop orders", short: "Orders", one: "Order" },
  { kind: "heavy", title: "Heavy week", short: "Heavy week", one: "Heavy week" },
];
const SHOWN = 5, HEAVY_SHOWN = 8, LINE_SHOWN = 20;
const UNDO_MS = 8000;
const NOTE_DAYS = 30; // an older message nobody ticked is no news any more; it stays with the athlete, unread
const ORDER_KEY = "ssc.coach.today.order";
const noon = (date: string) => Date.parse(`${date.slice(0, 10)}T12:00:00`);

const coachOf = (c: ClientRow) => COACHES.find((x) => x.id === c.coachId)?.name.split(" ")[0] ?? "";
/** "2 × Team tee, size M" */
export function orderText(o: ShopOrder, products: { id: string; name: string; price: number }[]): { what: string; total: number } {
  const lines = Object.entries(o.cart).filter(([, n]) => n > 0).map(([id, n]) => ({ n, p: products.find((x) => x.id === id), id }));
  return { what: `${lines.map((l) => `${l.n} × ${soft(l.p?.name ?? l.id)}`).join(", ")}${o.size ? `, size ${o.size}` : ""}`, total: lines.reduce((s, l) => s + (l.p?.price ?? 0) * l.n, 0) };
}
/** Open orders of these athletes, the one that waits longest first. */
export function openOrders(clients: ClientRow[]): { c: ClientRow; o: ShopOrder }[] {
  const done = new Set(ordersDone());
  return clients.flatMap((c) => ordersOf(viewDashboard(c.athleteId)).filter((o) => !done.has(o.at)).map((o) => ({ c, o }))).sort((a, b) => a.o.at.localeCompare(b.o.at));
}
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
  useEffect(() => { if (head) void refreshTeam(); }, [head]);
  const [allHeavy, setAllHeavy] = useState(false), [kind, setKind] = useState<Kind | "all">("all"), [who, setWho] = useState("");
  const [order, setOrder] = useState<Order>(() => { try { const o = localStorage.getItem(ORDER_KEY); return o === "new" || o === "old" ? o : "topic"; } catch { return "topic"; } });
  const pickOrder = (o: Order) => { setOrder(o); try { localStorage.setItem(ORDER_KEY, o); } catch { /* only now then */ } };
  const { gone, bar, clear, undo } = useClear();

  const today = localIso(new Date()), now = Date.now(), since = localIso(new Date(now - NOTE_DAYS * 86_400_000)), ticked = getTicked(), products = getShopProducts();
  const items: Item[] = [], put = (kind: Kind, c: ClientRow, id: string, x: Omit<Item, "kind" | "c" | "key" | "who">) => items.push({ ...x, kind, c, who: c.athleteId, key: `${kind} ${c.athleteId} ${id}` });
  for (const c of mine) {
    const d = viewDashboard(c.athleteId), s = signalsOf(d, today), t = ticked[c.athleteId], open = (key: string) => !isTicked(t, key, now);
    for (const n of c.notes) if (!n.checkedAt && n.date.slice(0, 10) >= since) put("message", c, n.id, { at: n.sentAt || noon(n.date), text: n.text, when: dayName(n.date, today), clears: { note: n.id } });
    for (const w of newWeeks(d.externals, d.externalsSeen, today)) {
      const r = d.externals![w];
      put("checkin", c, w, { at: r.at, text: <>{externalsText(r)}{r.note && <q>{r.note}</q>}</>, extra: w === weekWith(d.externals, today) ? undefined : `for ${fmtRange(w)}`, when: dayName(localIso(new Date(r.at)), today), clears: { report: w } });
    }
    if (s.pain && open(painKey(s.pain.date))) put("pain", c, s.pain.date, { at: noon(s.pain.date), text: `Pain ${s.pain.value} of 10`, low: s.pain.value >= 7, when: dayName(s.pain.date, today), clears: { tick: painKey(s.pain.date) } });
    if (s.quiet && !isTicked(t, quietKey, now, s.quiet)) put("quiet", c, "", { at: now - (s.quiet.days ?? 22) * 86_400_000, text: s.quiet.days == null ? "Nothing logged in three weeks" : `Last trained ${s.quiet.days} days ago`, extra: `${s.quiet.missed} session${s.quiet.missed === 1 ? "" : "s"} missed`, clears: { tick: quietKey } });
    if (!c.checked && (c.due.flagged || (c.due.days !== null && c.due.days <= 3))) {
      const key = weekKey(programStatus(c.athleteId, today).runsOutMonday ?? mondayOf(today));
      if (open(key)) put("week", c, "", { at: now, text: soft(c.due.label), low: c.due.flagged, extra: c.due.sub, go: "Write", clears: { tick: key } });
    }
    if (s.week?.n === HEAVY && open(heavyKey(s.week.start))) put("heavy", c, "", { at: noon(s.week.start), text: nextText(s.week, today), extra: `${s.week.done} of ${s.week.total} sessions`, clears: { tick: heavyKey(s.week.start) } });
  }
  if (head) for (const { c, o } of openOrders(getClients(undefined, { includeDisabled: true }))) {
    const t = orderText(o, products);
    put("order", c, o.at, { at: Date.parse(o.at), text: <>{t.what}{o.note && <q>{o.note}</q>}</>, extra: [`€${t.total}`, c.coachId !== myCoach && `coach ${coachOf(c)}`].filter(Boolean).join(", "), when: dayName(localIso(new Date(o.at)), today), clears: { order: o.at } });
  }
  const here = items.filter((i) => !gone.has(i.key)), total = here.filter((i) => shows(i, "all", "")).length;
  const list = here.filter((i) => shows(i, kind, who)), heavy = here.filter((i) => i.kind === "heavy").sort((a, b) => a.c.name.localeCompare(b.c.name));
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
        <p className="cc-td-date">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).replace(",", "")}{total > 0 && <>, <b>{total} to look at</b></>}</p>
      </div>
      <div className="cc-td-bar">
        <div className="cc-chips" role="group" aria-label="Show">
          <button type="button" className="cc-chip" aria-current={kind === "all"} onClick={() => setKind("all")}>All<span>{here.filter((i) => shows(i, "all", who)).length}</span></button>
          {KINDS.map((k) => ({ ...k, n: here.filter((i) => shows(i, k.kind, who)).length })).filter((k) => k.n || kind === k.kind).map((k) => (
            <button type="button" key={k.kind} className="cc-chip" aria-current={kind === k.kind} onClick={() => setKind(k.kind)}>{k.short}<span>{k.n}</span></button>
          ))}
        </div>
        <div className="cc-td-tools">
          <select className="cc-sel" aria-label="Athlete" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          <select className="cc-sel" aria-label="Order" value={order} onChange={(e) => pickOrder(e.target.value as Order)}><option value="topic">By topic</option><option value="new">Newest</option><option value="old">Oldest</option></select>
          <button type="button" className="cc-mini" disabled={!list.length} onClick={() => clear(list)}>Clear all{list.length > 0 && ` ${list.length}`}</button>
        </div>
      </div>
      <div className="cc-td-grid">
        <div className="cc-td-main">
          {order === "topic" ? parts.map((g) => <Part key={g.title + (kind !== "all" || !!who)} g={g} max={kind === "all" && !who ? SHOWN : LINE_SHOWN} row={row} />) : <Line parts={parts} total={list.length} row={row} />}
          {!list.length && (kind === "all" && !who
            ? <div className="cc-td-clear"><Icon name="check" /><b>All clear</b><span>Nothing is waiting for you right now.</span></div>
            : <div className="cc-td-clear"><Icon name="check" /><b>Nothing left here</b><button type="button" className="cc-mini" onClick={() => { setKind("all"); setWho(""); }}>Show everything</button></div>)}
        </div>
        <aside className="cc-td-side">
          {kind !== "heavy" && <section className="cc-panel">
            <h2>Heavy week<span>{heavy.length || ""}</span></h2>
            <p className="cc-cell-s">Athletes in week {HEAVY} of their block now</p>
            {(allHeavy ? heavy : heavy.slice(0, HEAVY_SHOWN)).map((it) => <HeavyRow key={it.key} it={it} onOpen={() => onOpenProgram(it.who)} onDone={() => clear([it])} />)}
            {!allHeavy && heavy.length > HEAVY_SHOWN && <button type="button" className="cc-xbtn" onClick={() => setAllHeavy(true)}>Show all {heavy.length}</button>}
            {!heavy.length && <p className="cc-td-none">Nobody to follow right now.</p>}
          </section>}
          {head && <TeamPart onSeeCoach={onSeeCoach} />}
        </aside>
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
        <span className="t"><span className="who"><b>{c.name}</b><small>{(line ? [topic, it.extra] : [it.extra, it.extra ? it.when?.replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase()) : it.when]).filter(Boolean).join(", ")}</small></span><span className={it.low ? "what low" : "what"}>{it.text}</span></span>
      </button>
      {it.go && <button type="button" className="cc-mini" onClick={onOpen}>{it.go}</button>}
      <Tick name={`${c.name}, ${topic}`} busy={busy} go={go} />
    </div>
  );
}

const nextText = (w: Week, today: string) => (w.next ? `${w.next.date === today ? "Today" : new Date(`${w.next.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}: ${soft(w.next.name).replace(/ session$/i, "")}` : w.done >= w.total ? "Week done" : "No sessions left");
function HeavyRow({ it, onOpen, onDone }: { it: Item; onOpen: () => void; onDone: () => void }) {
  const [busy, go] = useTick(onDone);
  return (
    <div className="cc-td-heavy" data-done={busy || undefined}>
      <button type="button" onClick={onOpen}><Avatar src={it.c.avatar} name={it.c.name} size={36} /><span className="t"><b>{it.c.name}</b><small>{it.text}</small><small>{it.extra}</small></span></button>
      <Tick name={`${it.c.name}, heavy week`} busy={busy} go={go} />
    </div>
  );
}

function TeamPart({ onSeeCoach }: { onSeeCoach: (coachId: string) => void }) {
  const [busy, setBusy] = useState(false);
  const none = teamRead.asked > 0 && !teamRead.got && !teamRead.failed;
  return (
    <section className="cc-panel">
      <h2>Team</h2>
      <p className="cc-cell-s">Average adherence of every group</p>
      {(teamRead.failed || none) && <p className="cc-td-warn" role="status">{none ? "The database doesn't give the other coaches' athletes yet." : "The other coaches' athletes couldn't all be read."}
        <button type="button" className="cc-xbtn" disabled={busy} onClick={() => { setBusy(true); void refreshTeam(true).finally(() => setBusy(false)); }}>{busy ? "Reading…" : "Try again"}</button></p>}
      {teamSummary().filter((r) => r.count).map((r) => (
        <button type="button" key={r.coach.id} className="cc-td-team" onClick={() => onSeeCoach(r.coach.id)} title={`See the athletes of ${r.coach.name}`}>
          <span className="top"><b>{r.coach.name.split(" ")[0]}</b><small>{r.count} athlete{r.count === 1 ? "" : "s"}</small><strong>{r.avgAdherence == null ? "–" : `${r.avgAdherence}%`}</strong></span>
          <span className="cc-bar-track"><span className="cc-bar-fill" style={{ display: "block", width: `${r.avgAdherence ?? 0}%` }} /></span>
          <span className="cc-td-faces">{r.names.slice(0, 14).map((n, i) => <Avatar key={n + i} src={r.avatars[i]} name={n} size={32} />)}{r.count > 14 && <small>+{r.count - 14}</small>}</span>
        </button>
      ))}
    </section>
  );
}
