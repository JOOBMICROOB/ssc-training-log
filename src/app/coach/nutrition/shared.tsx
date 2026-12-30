import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { viewDashboard } from "../../../lib/data/athleteData";
import { getAthleteUserId, NUTRITIONISTS } from "../coachData";
import { kgText, localIso, parseNum } from "../../../lib/nutrition/calc";
import type { CoachNutri, Person } from "../../../lib/nutrition/coach";
import { withDrafts } from "../../../lib/nutrition/drafts";
import type { AthleteData } from "../../../lib/nutrition/insights";
import { trainingSide, type TrainingSide } from "../../../lib/nutrition/training";
import type { ClientRow } from "../coachData";

export const CoachCtx = createContext<CoachNutri | null>(null);
/** The coach's nutrition data; the screen redraws when it changes. */
export function useCoach(): CoachNutri {
  const c = useContext(CoachCtx)!;
  useSyncExternalStore(c.subscribe, c.snapshot);
  useSyncExternalStore(c.foods.subscribe, c.foods.snapshot);
  useSyncExternalStore(c.library.subscribe, c.library.snapshot);
  return c;
}
export type View = { client: ClientRow; userId: string; /** with my unpublished changes over it: what the panels show and edit */ person: Person; /** what the athlete has now */ live: Person; side: TrainingSide; data: AthleteData; /** the nutritionist who coaches this athlete, when that isn't me: I follow along, the database refuses my changes (0029) */ by: string | null };
/** The nutritionist, as the athlete's card says it; without a name just the word. */
export const nutritionistOf = (athleteId?: string) => (athleteId && viewDashboard(athleteId).nutritionist?.name) || (NUTRITIONISTS.length === 1 ? NUTRITIONISTS[0].name : "") || "the nutritionist";
export const firstName = (name: string) => (name.startsWith("the ") ? name : name.split(" ")[0]);
/** One athlete: what they logged and what the coach set, next to their training side. */
export function viewOf(c: CoachNutri, client: ClientRow): View | null {
  const userId = getAthleteUserId(client.athleteId);
  if (!userId) return null;
  const live = c.person(userId), by = client.nutrition && !c.me.nutritionist ? nutritionistOf(client.athleteId) : null, person = by ? live : withDrafts(live, live.drafts), side = trainingSide(client.athleteId);
  return { client, userId, person, live, side, by, data: { plans: live.plans, totals: live.totals, days: live.days, notes: live.notes, weights: side.weights, info: side.info, classLimit: side.classLimit, className: side.className, meet: side.meet } };
}
export const today = () => localIso();
export const day = (iso: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", o);
export const longDay = (iso: string) => day(iso, { day: "numeric", month: "long", ...(iso.slice(0, 4) === localIso().slice(0, 4) ? {} : { year: "numeric" }) });

/** Where a number comes from: the athlete wrote it, the coach set it, or only coaches see it. */
export const From = ({ who }: { who: "athlete" | "coach" | "private" }) => <span className={`cn-from ${who}`}>{who === "athlete" ? "Logged by athlete" : who === "coach" ? "Set by coach" : "Coaches only"}</span>;

/** The coach changed it, the athlete doesn't have it yet. */
export const Waiting = ({ v, item }: { v: View; /** the draft, or the start of its name */ item: string }) => (!v.by && Object.keys(v.live.drafts).some((k) => k.startsWith(item)) ? <span className="cn-tag cn-waits">Not published</span> : null);

export function Tabs<T extends string>({ value, options, onPick, label }: { value: T; options: [T, string][]; onPick: (v: T) => void; label: string }) {
  return <div className="cc-copy-seg cn-tabs" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" aria-current={v === value} aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}</div>;
}
/** Number field that takes comma or point. */
export function NumIn({ label, value, onValue, unit, hint, optional, bad, width, aria }: { label: string; aria?: string; value: number | null; onValue: (n: number | null) => void; unit?: string; hint?: ReactNode; optional?: boolean; bad?: boolean; width?: number }) {
  const show = (n: number | null) => (n == null || Number.isNaN(n) ? "" : String(Math.round(n * 100) / 100).replace(".", ","));
  const [text, setText] = useState(show(value)), typing = useRef(false), id = useId();
  useEffect(() => { if (!typing.current) setText(show(value)); }, [value]);
  return <div className="cn-num" style={width ? { width } : undefined}>{label && <label htmlFor={id}>{label}{optional && <span> optional</span>}</label>}<span className="cn-numbox"><input id={id} className="cc-db-search" inputMode="decimal" autoComplete="off" aria-label={aria} aria-invalid={bad} value={text} onFocus={(e) => { typing.current = true; e.currentTarget.select(); }} onBlur={() => { typing.current = false; setText(show(value)); }} onChange={(e) => { const t = e.target.value.replace(/[^\d.,-]/g, ""); setText(t); onValue(t.startsWith("-") ? (parseNum(t.slice(1)) == null ? null : -parseNum(t.slice(1))!) : parseNum(t)); }} />{unit && <i>{unit}</i>}</span>{hint && <small>{hint}</small>}</div>;
}
export const kg = (n: number) => `${kgText(n)} kg`;
