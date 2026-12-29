import { useEffect, useState, type ReactNode } from "react";
import { markExternalsSeen, markNoteChecked, ordersDone, ordersOf, setOrderDone, teamRead, viewDashboard, getShopProducts, type ShopOrder } from "../../lib/data/athleteData";
import { externalsText, newWeeks, weekWith } from "../../lib/program/externals";
import { soft } from "../athlete/softText";
import { showToast } from "../athlete/toast";
import { Avatar } from "./Avatar";
import { COACHES, getClients, getTicked, refreshTeam, setTicked, teamSummary, type ClientRow } from "./coachData";
import { Icon } from "./Icon";
import { InstallHint } from "./PhoneNav";
import { fmtRange, localIso } from "./programView";
import { HEAVY, isTicked, painKey, quietKey, signalsOf, type Week } from "./today";

/**
 * Dashboard → Today: the page the console opens on. What asks something of the coach, checked off one by one, beside
 * who is in the heavy week and (head coach) how every group is doing. An empty part is not shown: quiet days look quiet.
 */
type Item = { key: string; c: ClientRow; text: ReactNode; meta: string; low?: boolean; /** what the round button does; none = it goes by itself once the work is done */ done?: () => void | Promise<void>; doneHint?: string; go?: string };
type Group = { title: string; hint?: string; items: Item[] };
const SHOWN = 5, HEAVY_SHOWN = 8;
const NOTE_DAYS = 30; // an older message nobody ticked is no news any more; it stays with the athlete, unread

const day = (date: string, today: string) => {
  const n = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return n === 0 ? "Today" : n === 1 ? "Yesterday" : new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
};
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
export async function finishOrder(at: string, done = true) {
  if (!(await setOrderDone(at, done))) showToast("Not saved, there is no connection. Try again in a moment.", 5000);
}

export function TodayView({ mine, head, myCoach, onOpenProgram, onOpenAthlete, onSeeCoach }: {
  mine: ClientRow[]; head: boolean; myCoach: string;
  onOpenProgram: (id: string) => void; onOpenAthlete: (id: string) => void; onSeeCoach: (coachId: string) => void;
}) {
  useEffect(() => { if (head) void refreshTeam(); }, [head]);
  const [allHeavy, setAllHeavy] = useState(false);
  const [undo, setUndo] = useState<{ text: string; back: () => void } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 7000); return () => clearTimeout(t); }, [undo]);

  const today = localIso(new Date()), now = Date.now(), since = localIso(new Date(now - NOTE_DAYS * 86_400_000)), ticked = getTicked(), products = getShopProducts();
  const all = mine.map((c) => ({ c, d: viewDashboard(c.athleteId), s: signalsOf(viewDashboard(c.athleteId), today) }));
  const tick = (c: ClientRow, key: string, text: string) => () => { setTicked(c.athleteId, key, true); setUndo({ text, back: () => setTicked(c.athleteId, key, false) }); };

  const groups: Group[] = [
    { title: "Messages", hint: "The athlete sees that you read it", items: all.flatMap(({ c }) => c.notes.filter((n) => !n.checkedAt && n.date.slice(0, 10) >= since).map((n) => ({ c, n }))).sort((a, b) => b.n.date.localeCompare(a.n.date)).map(({ c, n }): Item => ({ key: `${c.athleteId} ${n.id}`, c, text: n.text, meta: day(n.date, today), done: () => markNoteChecked(c.athleteId, n.id), doneHint: "Read" })) },
    { title: "Check-ins", hint: "What plays outside training", items: all.flatMap(({ c, d }) => newWeeks(d.externals, d.externalsSeen, today).map((w): Item => { const r = d.externals![w]; return { key: `${c.athleteId} ${w}`, c, text: <>{externalsText(r)}{r.note && <q>{r.note}</q>}</>, meta: w === weekWith(d.externals, today) ? day(localIso(new Date(r.at)), today) : `for ${fmtRange(w)}`, done: () => markExternalsSeen(c.athleteId, [w]), doneHint: "Seen" }; })) },
    { title: "Pain in the last session", items: all.flatMap(({ c, s }) => (s.pain && !isTicked(ticked[c.athleteId], painKey(s.pain.date), now) ? [{ key: c.athleteId, c, text: `Pain ${s.pain.value} of 10`, low: s.pain.value >= 7, meta: day(s.pain.date, today), done: tick(c, painKey(s.pain.date), `${c.name}, pain`), doneHint: "Followed up" }] : [])) },
    { title: "Not trained for a while", hint: "Checked off, they come back after three days", items: all.filter(({ c, s }) => s.quiet && !isTicked(ticked[c.athleteId], quietKey, now, s.quiet)).sort((a, b) => (b.s.quiet!.days ?? 99) - (a.s.quiet!.days ?? 99))
      .map(({ c, s }) => ({ key: c.athleteId, c, text: s.quiet!.days == null ? "Nothing logged in three weeks" : `Last trained ${s.quiet!.days} days ago`, meta: `${s.quiet!.missed} session${s.quiet!.missed === 1 ? "" : "s"} missed`, done: tick(c, quietKey, `${c.name}, not trained`), doneHint: "Followed up" })) },
    { title: "Weeks to write", items: mine.filter((c) => !c.checked && (c.due.flagged || (c.due.days !== null && c.due.days <= 3))).sort((a, b) => a.rank - b.rank).map((c) => ({ key: c.athleteId, c, text: soft(c.due.label), low: c.due.flagged, meta: c.due.sub, go: "Write" })) },
    { title: "Shop orders", items: head ? openOrders(getClients(undefined, { includeDisabled: true })).map(({ c, o }) => { const t = orderText(o, products); return { key: o.at, c, text: <>{t.what}{o.note && <q>{o.note}</q>}</>, meta: [`€${t.total}`, c.coachId !== myCoach && `coach ${coachOf(c)}`, day(localIso(new Date(o.at)), today).replace(/^[TY](?=oday|esterday)/, (x) => x.toLowerCase())].filter(Boolean).join(", "), done: async () => { await finishOrder(o.at); setUndo({ text: `Order of ${c.name}`, back: () => void finishOrder(o.at, false) }); }, doneHint: "Handled" }; }) : [] },
  ].filter((g) => g.items.length);
  const open = groups.reduce((n, g) => n + g.items.length, 0);
  const heavy = all.filter(({ s }) => s.week?.n === HEAVY).map(({ c, s }) => ({ c, w: s.week! })).sort((a, b) => a.w.done / a.w.total - b.w.done / b.w.total || a.c.name.localeCompare(b.c.name));

  return (
    <div className="cc-page cc-td">
      <InstallHint />
      <div className="cc-td-head">
        <h1>Today</h1>
        <p className="cc-td-date">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).replace(",", "")}{open > 0 && <>, <b>{open} to look at</b></>}</p>
      </div>
      <div className="cc-td-grid">
        <div className="cc-td-main">
          {groups.map((g) => <Part key={g.title} g={g} onOpen={onOpenProgram} onWho={onOpenAthlete} />)}
          {!open && <div className="cc-td-clear"><Icon name="check" /><b>All clear</b><span>No messages, check-ins or orders waiting, and everyone is training.</span></div>}
        </div>
        <aside className="cc-td-side">
          <section className="cc-panel">
            <h2>Heavy week<span>{heavy.length || ""}</span></h2>
            <p className="cc-cell-s">Athletes in week {HEAVY} of their block now</p>
            {(allHeavy ? heavy : heavy.slice(0, HEAVY_SHOWN)).map(({ c, w }) => <HeavyRow key={c.athleteId} c={c} w={w} today={today} onOpen={() => onOpenProgram(c.athleteId)} />)}
            {!allHeavy && heavy.length > HEAVY_SHOWN && <button type="button" className="cc-xbtn" onClick={() => setAllHeavy(true)}>Show all {heavy.length}</button>}
            {!heavy.length && <p className="cc-td-none">Nobody this week.</p>}
          </section>
          {head && <TeamPart onSeeCoach={onSeeCoach} />}
        </aside>
      </div>
      {undo && <div className="cc-td-undo" role="status"><span>Checked off: {undo.text}</span><button type="button" onClick={() => { undo.back(); setUndo(null); }}>Undo</button></div>}
    </div>
  );
}

function Part({ g, onOpen, onWho }: { g: Group; onOpen: (id: string) => void; onWho: (id: string) => void }) {
  const [more, setMore] = useState(false), shown = more ? g.items : g.items.slice(0, SHOWN);
  return (
    <section className="cc-td-part" aria-label={g.title}>
      <h2>{g.title}<span>{g.items.length}</span>{g.hint && <small>{g.hint}</small>}</h2>
      {shown.map((it) => <Row key={it.key} it={it} onOpen={onOpen} onWho={onWho} />)}
      {g.items.length > shown.length && <button type="button" className="cc-xbtn" onClick={() => setMore(true)}>Show all {g.items.length}</button>}
    </section>
  );
}

function Row({ it, onOpen, onWho }: { it: Item; onOpen: (id: string) => void; onWho: (id: string) => void }) {
  const [busy, setBusy] = useState(false), { c } = it, mine = c.owned || c.shared;
  const open = () => (mine ? onOpen(c.athleteId) : onWho(c.athleteId));
  const done = async () => {
    if (busy) return;
    setBusy(true);
    await new Promise((r) => setTimeout(r, 220)); // the tick is seen before the row goes
    try { await it.done!(); } finally { setBusy(false); }
  };
  return (
    <div className="cc-td-row" data-done={busy || undefined}>
      <button type="button" className="cc-td-open" onClick={open}>
        <Avatar src={c.avatar} name={c.name} size={42} />
        <span className="t"><span className="who"><b>{c.name}</b><small>{it.meta}</small></span><span className={it.low ? "what low" : "what"}>{it.text}</span></span>
      </button>
      {it.done && <button type="button" className="cc-td-tick" title={it.doneHint} aria-label={`${it.doneHint}: ${c.name}`} disabled={busy} onClick={() => void done()}><Icon name="check" /></button>}
      {it.go && <button type="button" className="cc-mini" onClick={open}>{it.go}</button>}
    </div>
  );
}

function HeavyRow({ c, w, today, onOpen }: { c: ClientRow; w: Week; today: string; onOpen: () => void }) {
  const next = w.next && `${w.next.date === today ? "Today" : new Date(`${w.next.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}: ${soft(w.next.name).replace(/ session$/i, "")}`;
  return (
    <button type="button" className="cc-td-heavy" onClick={onOpen}>
      <Avatar src={c.avatar} name={c.name} size={36} />
      <span className="t"><b>{c.name}</b><small>{next || (w.done >= w.total ? "Week done" : "No sessions left")}</small></span>
      <span className="cnt" aria-label={`${w.done} of ${w.total} sessions done`}>{w.done}/{w.total}</span>
    </button>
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
