import type { ReactNode } from "react";
import { getShopProducts, isLoaded, ordersDone, ordersOf, viewDashboard, type ShopOrder } from "../../lib/data/athleteData";
import { externalsText, newWeeks, weekWith } from "../../lib/program/externals";
import { soft } from "../athlete/softText";
import { COACHES, getClients, getTicked, type ClientRow } from "./coachData";
import { programStatus } from "./coachPlanning";
import { mondayOf } from "./coachProgram";
import { fmtRange, localIso } from "./programView";
import { dayName, HEAVY, heavyKey, isTicked, painKey, quietKey, recordKey, signalsOf, weekKey, type Entry, type Kind, type Week } from "./today";

/** Everything that asks something of the coach right now. Shown on Today (TodayView), and what just came in as a small note (LiveNotes). */
export type Item = Entry & { key: string; c: ClientRow; text: ReactNode; /** on top of the day it is from */ extra?: string; when?: string; low?: boolean; good?: boolean; go?: string; /** what clearing it means */ clears: { note: string } | { report: string } | { order: string } | { tick: string } };
export const KINDS: { kind: Kind; title: string; short: string; one: string; hint?: string }[] = [
  { kind: "message", title: "Messages", short: "Messages", one: "Message", hint: "Cleared, the athlete sees that you read it" },
  { kind: "checkin", title: "Check-ins", short: "Check-ins", one: "Check-in", hint: "What plays outside training" },
  { kind: "pr", title: "New records", short: "Records", one: "Record", hint: "Squat, bench and deadlift, heaviest ever" },
  { kind: "pain", title: "Pain in the last session", short: "Pain", one: "Pain" },
  { kind: "quiet", title: "Not trained for a while", short: "Not trained", one: "Not trained", hint: "Cleared, they come back after three days" },
  { kind: "week", title: "Weeks to write", short: "Weeks", one: "Week to write", hint: "Cleared, only the reminder goes" },
  { kind: "order", title: "Shop orders", short: "Orders", one: "Order" },
  { kind: "heavy", title: "Heavy week", short: "Heavy week", one: "Heavy week" },
];
const NOTE_DAYS = 30; // an older message nobody ticked is no news any more; it stays with the athlete, unread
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
const LIFT = { squat: "Squat", bench: "Bench press", deadlift: "Deadlift" } as const;
const kg = (n: number) => String(n).replace(".", ",");
const nextText = (w: Week, today: string) => (w.next ? `${w.next.date === today ? "Today" : new Date(`${w.next.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}: ${soft(w.next.name).replace(/ session$/i, "")}` : w.done >= w.total ? "Week done" : "No sessions left");

export function todayItems(mine: ClientRow[], head: boolean, myCoach: string, everyone: ClientRow[] = head ? getClients(undefined, { includeDisabled: true }) : []): Item[] {
  const today = localIso(new Date()), now = Date.now(), since = localIso(new Date(now - NOTE_DAYS * 86_400_000)), ticked = getTicked(), products = getShopProducts();
  const items: Item[] = [], put = (kind: Kind, c: ClientRow, id: string, x: Omit<Item, "kind" | "c" | "key" | "who">) => items.push({ ...x, kind, c, who: c.athleteId, key: `${kind} ${c.athleteId} ${id}` });
  for (const c of mine) {
    if (!isLoaded(c.athleteId)) continue; // not read yet: nothing to say about them
    const d = viewDashboard(c.athleteId), s = signalsOf(d, today), t = ticked[c.athleteId], open = (key: string) => !isTicked(t, key, now);
    for (const n of c.notes) if (!n.checkedAt && n.date.slice(0, 10) >= since) put("message", c, n.id, { at: n.sentAt || noon(n.date), text: n.text, when: dayName(n.date, today), clears: { note: n.id } });
    for (const w of newWeeks(d.externals, d.externalsSeen, today)) {
      const r = d.externals![w];
      put("checkin", c, w, { at: r.at, text: <>{externalsText(r)}{r.note && <q>{r.note}</q>}</>, extra: w === weekWith(d.externals, today) ? undefined : `for ${fmtRange(w)}`, when: dayName(localIso(new Date(r.at)), today), clears: { report: w } });
    }
    for (const r of s.records) if (open(recordKey(r))) put("pr", c, `${r.date} ${r.lift}`, { at: noon(r.date), text: `${LIFT[r.lift]} ${kg(r.kg)} kg${r.reps ? ` × ${r.reps}` : ""}, ${kg(r.up)} kg more than ever`, good: true, when: dayName(r.date, today), clears: { tick: recordKey(r) } });
    if (s.pain && open(painKey(s.pain.date))) put("pain", c, s.pain.date, { at: noon(s.pain.date), text: `Pain ${s.pain.value} of 10`, low: s.pain.value >= 7, when: dayName(s.pain.date, today), clears: { tick: painKey(s.pain.date) } });
    if (s.quiet && !isTicked(t, quietKey, now, s.quiet)) put("quiet", c, "", { at: now - (s.quiet.days ?? 22) * 86_400_000, text: s.quiet.days == null ? "Nothing logged in three weeks" : `Last trained ${s.quiet.days} days ago`, extra: `${s.quiet.missed} session${s.quiet.missed === 1 ? "" : "s"} missed`, clears: { tick: quietKey } });
    if (!c.checked && (c.due.flagged || (c.due.days !== null && c.due.days <= 3))) {
      const key = weekKey(programStatus(c.athleteId, today).runsOutMonday ?? mondayOf(today));
      if (open(key)) put("week", c, "", { at: now, text: soft(c.due.label), low: c.due.flagged, extra: c.due.sub, go: "Write", clears: { tick: key } });
    }
    if (s.week?.n === HEAVY && open(heavyKey(s.week.start))) put("heavy", c, "", { at: noon(s.week.start), text: nextText(s.week, today), extra: `${s.week.done} of ${s.week.total} sessions`, clears: { tick: heavyKey(s.week.start) } });
  }
  if (head) for (const { c, o } of openOrders(everyone)) {
    const t = orderText(o, products);
    put("order", c, o.at, { at: Date.parse(o.at), text: <>{t.what}{o.note && <q>{o.note}</q>}</>, extra: [`€${t.total}`, c.coachId !== myCoach && `coach ${coachOf(c)}`].filter(Boolean).join(", "), when: dayName(localIso(new Date(o.at)), today), clears: { order: o.at } });
  }
  return items;
}
