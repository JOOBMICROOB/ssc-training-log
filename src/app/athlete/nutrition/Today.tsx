import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addDays, amountText, fineText, itemNutrients, kcalText, kgText, litres, NUTRIENT_KEYS, NUTRIENT_LABEL, range, sum, uid, weekStart } from "../../../lib/nutrition/calc";
import { logState } from "../../../lib/nutrition/insights";
import { itemOf, lastMeal } from "../../../lib/nutrition/suggest";
import { DAY_TYPE_LABEL, type DayType, type Entry, type MealSlot } from "../../../lib/nutrition/types";
import { avg7 } from "../../../lib/nutrition/weight";
import { AddFood } from "./AddFood";
import { CheckinSheet, WeighSheet } from "./DaySheets";
import { AmountSheet } from "./FoodSheets";
import { checkinFields, dayFacts, dayName, longDate, mealsOf, shortDate, useNutri } from "./state";
import type { IconName } from "../icons";
import { Count, I, MacroLine, Num, Sheet, SheetHead, sparks, Tile, type Tone } from "./ui";

/** Each meal its own icon and colour; a meal the athlete made up gets the plate. */
const MEAL_LOOK: Record<string, [IconName, Tone]> = { breakfast: ["rise", "gold"], lunch: ["sun", "green"], dinner: ["moon", "violet"], snacks: ["apple", "coral"] };

/** The day: what is left, what was eaten, and one tap to add something. */
export function Today({ date, setDate, top, onCoach, onWeight }: { date: string; setDate: (d: string) => void; top?: ReactNode; onCoach: () => void; onWeight: () => void }) {
  const n = useNutri(), { store, today } = n;
  const list = n.byDay.get(date) ?? [], day = n.data.days.get(date), { type, target, plan } = dayFacts(n, date), eaten = useMemo(() => sum(list), [list]);
  const [adding, setAdding] = useState<MealSlot | null>(null), [edit, setEdit] = useState<Entry | null>(null), [menu, setMenu] = useState<MealSlot | "day" | null>(null), [cal, setCal] = useState(false), [types, setTypes] = useState(false), [weigh, setWeigh] = useState(false), [check, setCheck] = useState(false), [water, setWater] = useState(false), [more, setMore] = useState(false);
  useEffect(() => { void store.ensureFrom(addDays(date, -14)); }, [date]);
  const unread = store.all("nutri_notes").filter((m) => !m.deleted && !m.from_athlete && !m.seen_at);
  const left = target ? target.kcal - eaten.kcal : null, pct = target ? Math.min(1, eaten.kcal / target.kcal) : 0, C = 2 * Math.PI * 45;
  const w = n.data.weights, avg = avg7(w, date), wToday = w.find((x) => x.date === date), ml = day?.water_ml ?? 0, checkin = day?.checkin ?? {}, answered = Object.keys(checkin).length;
  const waterBox = useRef<HTMLDivElement>(null), hero = useRef<HTMLElement>(null), goal = target?.water ?? 0;
  const setMl = (x: number) => { const to = Math.max(0, Math.min(20000, x)); if (goal && ml < goal && to >= goal) sparks(waterBox.current); store.setDay(date, { water_ml: to }); };
  // Protein reached by something added just now (not by opening the day or a sync): a small reward.
  // Calories never get one: eating more or less is not something to win.
  const protein = target?.protein ? eaten.protein / target.protein : 0, was = useRef({ date, protein });
  useEffect(() => {
    const before = was.current; was.current = { date, protein };
    if (before.date === date && before.protein < 1 && protein >= 1 && list.some((e) => Date.now() - e.sort < 4000)) sparks(hero.current?.querySelector('[data-macro="Protein"]') ?? null);
  }, [date, protein, list]);
  const week = range(weekStart(date, n.side.startsOn), addDays(weekStart(date, n.side.startsOn), 6)).filter((d) => logState(n.data.totals.get(d), dayFacts(n, d).target) === "full").length;
  return <>
    {top}
    <div className="n-between nu-day">
      <button className="nu-day" style={{ minWidth: 0 }} aria-label={`${dayName(date, today)}, open the calendar`} onClick={() => setCal(true)}><h1>{dayName(date, today)}<I n="down" /></h1><span className="n-2">{longDate(date)}{week > 0 && <span className="nu-wk"> · {week === 7 ? "whole week logged" : `${week} day${week === 1 ? "" : "s"} logged`}</span>}</span></button>
      <button className="n-round" aria-label="More for this day" onClick={() => setMenu("day")}><I n="more" /></button>
    </div>
    <WeekStrip date={date} setDate={setDate} />

    {unread.length > 0 && <button className="n-row box" style={{ marginBottom: 18 }} onClick={onCoach}><Tile n="note" tone="blue" /><span className="t"><b>{unread.length === 1 ? "Message" : `${unread.length} messages`} from {unread[unread.length - 1].author_name.split(" ")[0] || "your coach"}</b><span className="n-s" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{unread[unread.length - 1].text}</span></span><I n="go" cls="go" /></button>}

    <section className="nu-hero" ref={hero} aria-label="Today's numbers">
      <div className="nu-main">
        <div className="n-ring" role="img" aria-label={target ? `${kcalText(eaten.kcal)} of ${kcalText(target.kcal)} kcal` : `${kcalText(eaten.kcal)} kcal`}>
          <svg viewBox="0 0 100 100" fill="none" strokeWidth="10" strokeLinecap="round"><circle cx="50" cy="50" r="45" stroke="rgba(255,255,255,.13)" />{pct > 0.004 && <circle cx="50" cy="50" r="45" stroke="var(--h-green)" strokeDasharray={`${C * pct} ${C}`} style={{ transition: "stroke-dasharray .6s var(--n-ease)" }} />}</svg>
          <b className="n-num"><Count key={date} value={left == null ? eaten.kcal : Math.abs(left)} fmt={kcalText} /><small>{left == null ? "kcal eaten" : left >= 0 ? "kcal left" : "kcal over"}</small></b>
        </div>
        <div className="nu-macros"><MacroLine tick tone="blue" name="Protein" value={eaten.protein} target={target?.protein ?? null} /><MacroLine tone="gold" name="Carbs" value={eaten.carbs} target={target?.carbs ?? null} /><MacroLine tone="violet" name="Fat" value={eaten.fat} target={target?.fat ?? null} /></div>
      </div>
      <div className="n-between" style={{ marginTop: 14, minHeight: 36 }}>
        <span className="n-s n-num">{target ? `${kcalText(eaten.kcal)} eaten of ${kcalText(target.kcal)}` : "Your coach hasn't set targets yet"}</span>
        {plan && (type || Object.keys(plan.targets).length > 1) ? <button className="nu-type" onClick={() => setTypes(true)}>{type ? DAY_TYPE_LABEL[type] : "Kind of day"}<I n="down" /></button> : null}
      </div>
    </section>

    {mealsOf(n, list).map((m) => <Meal key={m.id} m={m} list={list.filter((e) => e.meal === m.id)} date={date} onAdd={() => setAdding(m)} onEdit={setEdit} onMenu={() => setMenu(m)} />)}

    <div className="n-two nu-tiles n-num">
      <button className="n-tot c-blue" onClick={() => (wToday || w.length ? onWeight() : setWeigh(true))}><span className="n-s">7-day average</span><b>{avg == null ? "—" : kgText(avg)} <small>kg</small></b><span className="n-s">{wToday ? `${kgText(wToday.kg)} ${date === today ? "today" : "that day"}` : "Not weighed"}</span></button>
      <div className="n-tot c-cyan nu-glass" ref={waterBox}><i className="lvl" aria-hidden="true" style={{ transform: `translateY(${100 - (goal ? Math.min(1, ml / goal) : Math.min(1, ml / 2500)) * 100}%)` }} /><button style={{ textAlign: "left", width: "100%" }} aria-label="Set the amount of water" onClick={() => setWater(true)}><span className="n-s">Water{goal > 0 && ml >= goal && <I n="check" sm />}</span><b style={{ fontSize: 20, display: "block" }}>{litres(ml)}{target?.water ? <small className="n-s" style={{ fontWeight: 400 }}> / {litres(target.water)}</small> : null}</b></button><div className="nu-water"><button aria-label="250 ml less" disabled={!ml} onClick={() => setMl(ml - 250)}>−</button><button aria-label="250 ml more" onClick={() => setMl(ml + 250)}>+ 250 ml</button></div></div>
    </div>
    {!wToday && date <= today && <button className="n-btn q" style={{ marginTop: 12 }} onClick={() => setWeigh(true)}>Log weight</button>}
    {checkinFields(n.settings).length > 0 && date <= today && <button className="n-row box" style={{ marginTop: 14 }} onClick={() => setCheck(true)}><Tile n={answered ? "check" : "care"} tone={answered ? "green" : "coral"} /><span className="t"><b>Daily check-in</b><span className="n-s">{answered ? "Filled in, tap to change" : "Sleep, energy, recovery. Ten seconds, optional"}</span></span><I n="go" cls="go" /></button>}

    {list.length > 0 && <div className="n-sec"><button className="n-row" onClick={() => setMore(!more)} aria-expanded={more}><span className="t"><b>More nutrients</b></span><I n="down" cls="go" /></button>
      {more && <div className="n-num">{NUTRIENT_KEYS.slice(4).map((k) => { const known = list.filter((e) => e.nutrients[k] != null).length; return <div key={k} className="n-between" style={{ minHeight: 40 }}><span>{NUTRIENT_LABEL[k]}{known < list.length && known > 0 && <span className="n-s"> known for {known} of {list.length}</span>}</span><b style={{ fontWeight: 600 }}>{known ? `${fineText(eaten[k] ?? 0)} g` : "—"}</b></div>; })}</div>}</div>}

    {adding && <AddFood date={date} meal={adding} onClose={() => setAdding(null)} />}
    {edit && <EditEntry e={edit} onClose={() => setEdit(null)} />}
    {menu && menu !== "day" && <MealMenu m={menu} date={date} list={list.filter((e) => e.meal === menu.id)} onClose={() => setMenu(null)} />}
    {menu === "day" && <DayMenu date={date} list={list} onClose={() => setMenu(null)} />}
    {cal && <MonthSheet date={date} onPick={setDate} onClose={() => setCal(false)} />}
    {types && <TypeSheet date={date} now={type} own={day?.day_type ?? null} onClose={() => setTypes(false)} />}
    {weigh && <WeighSheet date={date} onClose={() => setWeigh(false)} />}
    {check && <CheckinSheet date={date} onClose={() => setCheck(false)} />}
    {water && <WaterSheet ml={ml} target={target?.water ?? null} onSave={setMl} onClose={() => setWater(false)} />}
  </>;
}

function WeekStrip({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const n = useNutri(), start = weekStart(date, n.side.startsOn);
  return (
    <div className="n-days" role="group" aria-label="Choose a day">
      <button className="wk" aria-label="Week before" onClick={() => setDate(addDays(date, -7))}><I n="back" sm /></button>
      {range(start, addDays(start, 6)).map((d) => { const s = logState(n.data.totals.get(d), dayFacts(n, d).target); return (
        <button key={d} className={`${s === "full" ? "tr dn" : s === "part" ? "tr" : d === n.today ? "tr" : ""}${d === date ? " on" : ""}`} aria-pressed={d === date} aria-label={`${shortDate(d)}${s === "full" ? ", logged" : s === "part" ? ", partly logged" : ""}`} onClick={() => setDate(d)}>
          <span>{new Date(`${d}T12:00`).toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2)}</span><b className="n-num">{+d.slice(8)}</b>{s === "full" ? <I n="check" cls="ok" /> : <i style={s === "none" ? { background: "none" } : undefined} />}</button>); })}
      <button className="wk" aria-label="Week after" onClick={() => setDate(addDays(date, 7))}><I n="go" sm /></button>
    </div>
  );
}

function Meal({ m, list, date, onAdd, onEdit, onMenu }: { m: MealSlot; list: Entry[]; date: string; onAdd: () => void; onEdit: (e: Entry) => void; onMenu: () => void }) {
  const [ic, tone] = MEAL_LOOK[m.id] ?? ["food", "blue"];
  const n = useNutri(), t = sum(list), before = useMemo(() => (list.length ? null : lastMeal(n.entries, m.id, date)), [list.length, n.entries, m.id, date]);
  return (
    <section className={`nu-meal c-${tone}`} aria-label={m.name}>
      <div className="n-head"><Tile n={ic} tone={tone} /><button className="ti" onClick={list.length ? onMenu : onAdd}><h2>{m.name}</h2>{list.length > 0 && <span className="n-s n-num">{kcalText(t.kcal)} kcal · {Math.round(t.protein)} g protein</span>}</button>
        {list.length > 0 && <button className="n-round sm" style={{ background: "none" }} aria-label={`More for ${m.name}`} onClick={onMenu}><I n="more" /></button>}<button className="n-round sm nu-plus" aria-label={`Add to ${m.name}`} onClick={onAdd}><I n="plus" /></button></div>
      {list.map((e) => <button key={e.id} className={`n-row sm${Date.now() - e.sort < 1500 ? " new" : ""}`} onClick={() => onEdit(e)}><span className="t"><b>{e.name}</b><span className="n-s n-num">{amountText(e)}</span></span><span className="v n-num">{kcalText(itemNutrients(e).kcal)}</span></button>)}
      {before && <button className="nu-copy" onClick={() => n.add(before.items.map(itemOf), date, m.id)}><I n="copy" /><span>Same as {before.date === addDays(date, -1) ? "yesterday" : shortDate(before.date)} <span className="n-s n-num">{kcalText(sum(before.items).kcal)} kcal</span></span></button>}
    </section>
  );
}
function EditEntry({ e, onClose }: { e: Entry; onClose: () => void }) {
  const n = useNutri(), [meal, setMeal] = useState(e.meal);
  return <AmountSheet item={itemOf(e)} cta="Save" meals={mealsOf(n, [e])} meal={meal} onMeal={setMeal} onSave={(it) => n.change(e, { amount: it.amount, meal })} onDelete={() => n.remove([e], `${e.name} removed`)} onClose={onClose} />;
}

/** Where a copy goes: which day and, for one meal, which meal. */
function CopyTo({ from, meal, count, onCopy, onClose }: { from: string; meal?: MealSlot; count: number; onCopy: (date: string, meal: string) => void; onClose: () => void }) {
  const n = useNutri(), [date, setDate] = useState(from === n.today ? addDays(from, 1) : n.today), [to, setTo] = useState(meal?.id ?? "");
  return (
    <Sheet label="Copy" onClose={onClose}>{(close) => <>
      <SheetHead title={meal ? `Copy ${meal.name.toLowerCase()}` : "Copy this day"} sub={`${count} item${count === 1 ? "" : "s"} from ${shortDate(from)}`} onClose={() => close()} />
      <div className="nu-chips" style={{ marginTop: 16 }}>{[-1, 0, 1].map((d) => addDays(n.today, d)).filter((d) => meal || d !== from).map((d) => <button key={d} className={d === date ? "on" : ""} aria-pressed={d === date} onClick={() => setDate(d)}>{dayName(d, n.today)}</button>)}</div>
      <label className="n-label" htmlFor="cp-date">Another day</label><input id="cp-date" type="date" className="n-field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      {meal && <><span className="n-label">Meal</span><div className="nu-chips" style={{ marginTop: 0 }}>{n.meals.map((m) => <button key={m.id} className={m.id === to ? "on" : ""} aria-pressed={m.id === to} onClick={() => setTo(m.id)}>{m.name}</button>)}</div></>}
      <button className="n-btn" style={{ marginTop: 18 }} onClick={() => close(() => onCopy(date, to))}>Copy to {dayName(date, n.today).toLowerCase()}</button>
    </>}</Sheet>
  );
}
function MealMenu({ m, date, list, onClose }: { m: MealSlot; date: string; list: Entry[]; onClose: () => void }) {
  const n = useNutri(), [copy, setCopy] = useState(false), [name, setName] = useState<string | null>(null);
  if (copy) return <CopyTo from={date} meal={m} count={list.length} onCopy={(d, to) => n.add(list.map(itemOf), d, to)} onClose={onClose} />;
  return (
    <Sheet label={m.name} onClose={onClose}>{(close) => <>
      <SheetHead title={m.name} sub={`${list.length} item${list.length === 1 ? "" : "s"} · ${kcalText(sum(list).kcal)} kcal`} onClose={() => close()} />
      {name != null ? <form onSubmit={(e) => { e.preventDefault(); const t = name.trim(); if (!t) return; close(() => { n.store.put("nutri_recipes", { id: uid(), user_id: n.userId, kind: "meal", name: t, servings: 1, items: list.map(itemOf), steps: "", image: null, deleted: false }); n.say(`${t} saved under Meals`); }); }}>
        <label className="n-label" htmlFor="mm-name">Name</label><input id="mm-name" className="n-field" autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /><button className="n-btn" style={{ marginTop: 14 }} disabled={!name.trim()}>Save meal</button></form>
        : <div className="n-opts"><button onClick={() => setCopy(true)}>Copy to another day or meal<I n="copy" /></button><button onClick={() => setName(`My ${m.name.toLowerCase()}`)}>Save as a meal<I n="book" /></button><button className="n-bad" onClick={() => close(() => n.remove(list, `${m.name} cleared`))}>Clear this meal<I n="bin" /></button></div>}
    </>}</Sheet>
  );
}
function DayMenu({ date, list, onClose }: { date: string; list: Entry[]; onClose: () => void }) {
  const n = useNutri(), [copy, setCopy] = useState(false), prev = [...n.byDay.keys()].filter((d) => d < date).sort().pop();
  if (copy) return <CopyTo from={date} count={list.length} onCopy={(d) => { for (const m of mealsOf(n, list)) { const items = list.filter((e) => e.meal === m.id); if (items.length) n.add(items.map(itemOf), d, m.id, true); } n.say(`Day copied to ${dayName(d, n.today).toLowerCase()}`); }} onClose={onClose} />;
  const copyHere = (from: string) => { const src = n.byDay.get(from) ?? [], rows = mealsOf(n, src).flatMap((m) => { const items = src.filter((e) => e.meal === m.id); return items.length ? n.add(items.map(itemOf), date, m.id, true) : []; }); n.say(`${rows.length} items copied`, () => n.remove(rows)); };
  return (
    <Sheet label="This day" onClose={onClose}>{(close) => <>
      <SheetHead title={shortDate(date)} onClose={() => close()} />
      <div className="n-opts">
        {list.length > 0 && <button onClick={() => setCopy(true)}>Copy this day to another day<I n="copy" /></button>}
        {prev && <button onClick={() => close(() => copyHere(prev))}><span>Copy {shortDate(prev)} to here<br /><span className="n-s n-num">{kcalText(sum(n.byDay.get(prev)!).kcal)} kcal</span></span><I n="redo" /></button>}
        {date !== n.today && list.length === 0 && !prev && <p className="n-lead">Nothing to copy yet.</p>}
      </div>
    </>}</Sheet>
  );
}
function MonthSheet({ date, onPick, onClose }: { date: string; onPick: (d: string) => void; onClose: () => void }) {
  const n = useNutri(), [month, setMonth] = useState(date.slice(0, 7)), first = `${month}-01`, start = weekStart(first, n.side.startsOn);
  const move = (k: number) => { const d = new Date(`${first}T12:00`); d.setMonth(d.getMonth() + k); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); };
  useEffect(() => { void n.store.ensureFrom(first); }, [first]);
  const days = range(start, addDays(start, 41)).filter((_, i, a) => i < 35 || a[35].slice(0, 7) === month), inMonth = days.filter((d) => d.slice(0, 7) === month), full = inMonth.filter((d) => logState(n.data.totals.get(d), dayFacts(n, d).target) === "full");
  const mean = full.length ? full.reduce((s, d) => s + n.data.totals.get(d)!.kcal, 0) / full.length : null;
  return (
    <Sheet label="Choose a day" onClose={onClose}>{(close) => <>
      <div className="n-head"><button className="n-round" aria-label="Month before" onClick={() => move(-1)}><I n="back" /></button><h2>{new Date(`${first}T12:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2><button className="n-round" aria-label="Month after" onClick={() => move(1)}><I n="go" /></button></div>
      <div className="n-cal n-num" style={{ marginTop: 10 }}>{days.slice(0, 7).map((d) => <span key={d} className="h">{new Date(`${d}T12:00`).toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2)}</span>)}
        {days.map((d) => { const s = logState(n.data.totals.get(d), dayFacts(n, d).target); return d.slice(0, 7) !== month ? <span key={d} /> : <button key={d} className={`${s === "full" ? "on" : s === "part" ? "plan" : ""}${d === date ? " now" : d === n.today ? " today" : ""}`} aria-label={`${shortDate(d)}${s === "full" ? ", logged" : s === "part" ? ", partly logged" : ""}`} onClick={() => close(() => onPick(d))}>{+d.slice(8)}</button>; })}</div>
      <div className="n-key n-s"><span><i style={{ background: "var(--n-tint)" }} />Logged</span><span><i style={{ boxShadow: "inset 0 0 0 1.5px var(--n-faint)" }} />Partly</span></div>
      <p className="n-lead n-num" style={{ marginTop: 14 }}>{full.length ? `${full.length} days logged, ${kcalText(mean!)} kcal a day on average.` : "Nothing logged this month."}</p>
      {date !== n.today && <button className="n-btn q" style={{ marginTop: 14 }} onClick={() => close(() => onPick(n.today))}>Go to today</button>}
    </>}</Sheet>
  );
}
function TypeSheet({ date, now, own, onClose }: { date: string; now: DayType | null; own: DayType | null; onClose: () => void }) {
  const n = useNutri(), { plan } = dayFacts(n, date), base = plan?.targets.base;
  const of = (t: DayType) => (t === "meet" ? plan?.targets.meet ?? plan?.targets.heavy ?? plan?.targets.training : t === "heavy" ? plan?.targets.heavy ?? plan?.targets.training : plan?.targets[t]) ?? base;
  return (
    <Sheet label="Kind of day" onClose={onClose}>{(close) => <>
      <SheetHead title="What kind of day is it?" sub="Your targets follow your training. Change it here when the day turns out differently." onClose={() => close()} />
      <div className="n-opts n-num">{(["training", "heavy", "rest", "meet"] as DayType[]).map((t) => <button key={t} className={t === now ? "on" : ""} aria-pressed={t === now} onClick={() => close(() => n.store.setDay(date, { day_type: t }))}><span>{DAY_TYPE_LABEL[t]}</span><span className="n-s">{of(t) ? `${kcalText(of(t)!.kcal)} kcal` : ""}</span></button>)}</div>
      {own && <button className="n-quiet" onClick={() => close(() => n.store.setDay(date, { day_type: null }))}>Follow my training again</button>}
    </>}</Sheet>
  );
}
function WaterSheet({ ml, target, onSave, onClose }: { ml: number; target: number | null; onSave: (ml: number) => void; onClose: () => void }) {
  const [v, setV] = useState<number | null>(ml);
  return (
    <Sheet label="Water" onClose={onClose}>{(close) => <>
      <SheetHead title="Water" sub={target ? `Goal ${litres(target)}` : undefined} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); close(() => onSave(Math.round(v ?? 0))); }}><div style={{ marginTop: 14 }}><Num big label="Water today" unit="ml" value={v} onValue={setV} /></div>
        <div className="nu-chips">{[200, 330, 500, 750].map((x) => <button key={x} type="button" onClick={() => setV((v ?? 0) + x)}>+ {x} ml</button>)}</div><button className="n-btn">Save</button></form>
    </>}</Sheet>
  );
}
