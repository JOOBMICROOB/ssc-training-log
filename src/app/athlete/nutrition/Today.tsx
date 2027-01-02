import { LOCALE, T, upper } from "../../../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, amountText, fineText, itemNutrients, kcalText, kgText, range, sum, uid, weekStart } from "../../../lib/nutrition/calc";
import { logState } from "../../../lib/nutrition/insights";
import { itemOf, lastMeal } from "../../../lib/nutrition/suggest";
import { DAY_TYPE_LABEL, type DayType, type Entry, type MealSlot, type Nutrients, type Targets } from "../../../lib/nutrition/types";
import { avg7 } from "../../../lib/nutrition/weight";
import { AddFood } from "./AddFood";
import { checkinStatus, STATUS_TEXT } from "./checkin";
import { CheckinForm } from "./CheckinPage";
import { WeighSheet } from "./DaySheets";
import { AmountSheet } from "./FoodSheets";
import { dayFacts, dayName, isSnack, longDate, mealsOf, shortDate, useNutri } from "./state";
import { Count, Fold, I, MacroLine, Sheet, SheetHead, mealLook, Tile, useFold } from "./ui";
import { signOut } from "../../../lib/auth/authClient";
import { openAppearance } from "../appearance";
import { openLanguage } from "../languageSheet";
import { sparks } from "../motion";
import { DataSheet } from "./More";
import { WeeklyRow } from "./Weekly";
import { WaterButton } from "./Water";
import { GoalSheet, Locked } from "./GoalSheet";
import { isOwnPlan, shares } from "../../../lib/nutrition/goal";

/** The day: what is left, what was eaten, and one tap to add something. */
export function Today({ date, setDate, onlyModule, onRecipes }: { date: string; setDate: (d: string) => void; onlyModule: boolean; onRecipes: () => void }) {
  const n = useNutri(), { store, today } = n;
  const list = n.byDay.get(date) ?? [], day = n.data.days.get(date), { type, target, plan } = dayFacts(n, date), eaten = useMemo(() => sum(list), [list]);
  const [adding, setAdding] = useState<MealSlot | "ask" | null>(null), [edit, setEdit] = useState<Entry | null>(null), [menu, setMenu] = useState<MealSlot | "day" | null>(null), [cal, setCal] = useState(false), [types, setTypes] = useState(false), [weigh, setWeigh] = useState(false), [more, setMore] = useState(false), [form, setForm] = useState(false), [aim, setAim] = useState(false), [data, setData] = useState(false), part = target ? null : shares(eaten);
  useEffect(() => { void store.ensureFrom(addDays(date, -14)); }, [date]);
  const left = target ? target.kcal - eaten.kcal : null, pct = target ? Math.min(1, eaten.kcal / target.kcal) : 0, C = 2 * Math.PI * 45;
  const w = n.data.weights, avg = avg7(w, date), wToday = w.find((x) => x.date === date), check = checkinStatus(n.checkinOn, day?.checkin ?? {}, n.guide.checkin?.off), hero = useRef<HTMLElement>(null);
  // Protein reached by something added just now (not by opening the day or a sync): a small reward.
  // Calories never get one: eating more or less is not something to win.
  const protein = target?.protein ? eaten.protein / target.protein : 0, was = useRef({ date, protein });
  useEffect(() => {
    const before = was.current; was.current = { date, protein };
    if (before.date === date && before.protein < 1 && protein >= 1 && list.some((e) => Date.now() - e.sort < 4000)) sparks(hero.current?.querySelector(`[data-macro="${T("Protein")}"]`) ?? null);
  }, [date, protein, list]);
  const week = range(weekStart(date, n.side.startsOn), addDays(weekStart(date, n.side.startsOn), 6)).filter((d) => logState(n.data.totals.get(d), dayFacts(n, d).target) === "full").length;
  return <>
    <div className="n-between nu-day">
      <button className="nu-day" style={{ minWidth: 0 }} aria-label={T`${dayName(date, today)}, open the calendar`} onClick={() => setCal(true)}><h1>{dayName(date, today)}<I n="down" /></h1><span className="n-2">{longDate(date)}{week > 0 && <span className="nu-wk"><span className="n-2">, </span>{week === 7 ? T("whole week logged") : T`${week} day${week === 1 ? "" : "s"} logged`}</span>}</span></button>
      <button className="n-round" aria-label={T("More for this day, and settings")} onClick={() => setMenu("day")}><I n="more" /></button>
    </div>
    <WeekStrip date={date} setDate={setDate} />

    {date <= today && (check.state === "off"
      ? <div className="n-row box nu-check off"><Tile n="lock" tone="blue" /><span className="t"><b>{T("Daily check-in")}</b><span className="n-s">{T("Not switched on by your coach")}</span></span><span className="nu-state">{STATUS_TEXT.off}</span></div>
      : <button className={`n-row box nu-check ${check.state}`} onClick={() => setForm(true)}><Tile n={check.state === "done" ? "check" : "care"} tone={check.state === "done" ? "green" : "coral"} /><span className="t"><b>{T("Daily check-in")}</b><span className="n-s n-num">{check.state === "none" ? T("How was your day?") : T`${check.filled} of ${check.of} filled in`}</span></span><span className="nu-state">{STATUS_TEXT[check.state]}</span></button>)}

    {date === today && <WeeklyRow />}

    <section className="nu-hero" ref={hero} aria-label={T("Today's numbers")}>
      <button className="nu-main" aria-label={T`${target ? left! >= 0 ? T`${kcalText(left!)} kcal left` : T`${kcalText(-left!)} kcal over` : T`${kcalText(eaten.kcal)} kcal eaten`}, more nutrients`} onClick={() => setMore(true)}>
        <div className="n-ring" role="img" aria-label={target ? T`${kcalText(eaten.kcal)} of ${kcalText(target.kcal)} kcal` : `${kcalText(eaten.kcal)} kcal`}>
          <svg viewBox="0 0 100 100" fill="none" strokeWidth="10" strokeLinecap="round"><circle cx="50" cy="50" r="45" stroke="rgba(255,255,255,.13)" />{pct > 0.004 && <circle cx="50" cy="50" r="45" stroke="var(--h-green)" strokeDasharray={`${C * pct} ${C}`} style={{ transition: "stroke-dasharray .6s var(--n-ease)" }} />}</svg>
          <b className="n-num"><Count key={date} value={left == null ? eaten.kcal : Math.abs(left)} fmt={kcalText} /><small>{left == null ? T("kcal eaten") : left >= 0 ? T("kcal left") : T("kcal over")}</small></b>
        </div>
        <div className="nu-macros"><MacroLine tick tone="blue" name={T("Protein")} value={eaten.protein} target={target?.protein ?? null} share={part?.protein} /><MacroLine tone="gold" name={T("Carbs")} value={eaten.carbs} target={target?.carbs ?? null} share={part?.carbs} /><MacroLine tone="violet" name={T("Fat")} value={eaten.fat} target={target?.fat ?? null} share={part?.fat} /></div>
      </button>
      <div className="n-between" style={{ marginTop: 10, minHeight: 44 }}>
        <button className="nu-more n-s n-num" onClick={() => setMore(true)}>{target ? T`${kcalText(eaten.kcal)} eaten of ${kcalText(target.kcal)}` : T("More nutrients")}<I n="go" /></button>
        {!target && !n.goalLocked ? <button className="nu-type" onClick={() => setAim(true)}>{T("Set your goal")}<I n="go" /></button> : plan && !isOwnPlan(plan) && (type || Object.keys(plan.targets).length > 1) ? <button className="nu-type" onClick={() => setTypes(true)}>{type ? DAY_TYPE_LABEL[type] : T("Kind of day")}<I n="down" /></button> : null}
      </div>
    </section>

    {date <= today && <div className="nu-quick n-num">
      <button className="c-blue" onClick={() => setWeigh(true)}><I n="scale" /><span><b>{wToday ? `${kgText(wToday.kg)} kg` : T("Log weight")}</b><span className="n-s">{avg == null ? T("No average yet") : T`Average ${kgText(avg)}`}</span></span></button>
      <WaterButton key={date} date={date} />
    </div>}

    <button className="n-btn nu-log" onClick={() => setAdding("ask")}><I n="plus" />{T("Log Food")}</button>

    {mealsOf(n, list).filter((m) => !isSnack(m.id) || list.some((e) => e.meal === m.id)).map((m) => <Meal key={`${date}${m.id}`} m={m} list={list.filter((e) => e.meal === m.id)} date={date} onEdit={setEdit} onMenu={() => setMenu(m)} />)}

    <button className="n-row box nu-torec c-gold" onClick={onRecipes}><Tile n="book" tone="gold" /><span className="t"><b>{T("Recipes")}</b><span className="n-s">{T("From your coaches, and your own")}</span></span><I n="go" cls="go" /></button>

    {adding && <AddFood date={date} meal={adding === "ask" ? undefined : adding} onClose={() => setAdding(null)} />}
    {edit && <EditEntry e={edit} onClose={() => setEdit(null)} />}
    {menu && menu !== "day" && <MealMenu m={menu} date={date} list={list.filter((e) => e.meal === menu.id)} onAdd={() => setAdding(menu)} onClose={() => setMenu(null)} />}
    {menu === "day" && <DayMenu date={date} list={list} onlyModule={onlyModule} onData={() => setData(true)} onClose={() => setMenu(null)} />}
    {data && <DataSheet onClose={() => setData(false)} />}
    {cal && <MonthSheet date={date} onPick={setDate} onClose={() => setCal(false)} />}
    {types && <TypeSheet date={date} now={type} own={day?.day_type ?? null} onClose={() => setTypes(false)} />}
    {weigh && <WeighSheet date={date} onClose={() => setWeigh(false)} />}
    {more && <NutrientsSheet eaten={eaten} list={list} target={target} onGoal={() => { setMore(false); setAim(true); }} onClose={() => setMore(false)} />}
    {aim && <GoalSheet onClose={() => setAim(false)} />}
    {form && <CheckinForm date={date} had={day?.checkin ?? {}} onClose={() => setForm(false)} />}
  </>;
}

/** Tap on the calories: every number of the day, next to its target where the coach set one. */
function NutrientsSheet({ eaten, list, target, onGoal, onClose }: { eaten: Nutrients; list: Entry[]; target: Targets | null; onGoal: () => void; onClose: () => void }) {
  const { goalLocked } = useNutri();
  // Labels give salt; sodium is 40% of it (EU 1169/2011: salt = sodium x 2.5).
  const rows: [string, keyof Nutrients & string, number, string, number | null, string][] = [[T("Calories"), "kcal", 1, "kcal", target?.kcal ?? null, "green"], [T("Protein"), "protein", 1, "g", target?.protein ?? null, "blue"], [T("Carbohydrates"), "carbs", 1, "g", target?.carbs ?? null, "gold"], [T("Fat"), "fat", 1, "g", target?.fat ?? null, "violet"], [T("Fiber"), "fiber", 1, "g", null, ""], [T("Sugar"), "sugars", 1, "g", null, ""], [T("Saturated Fat"), "sat_fat", 1, "g", null, ""], [T("Sodium"), "salt", 400, "mg", null, ""]];
  const known = (k: string) => list.filter((e) => e.nutrients[k] != null).length, gaps = list.length > 0 && rows.some(([, k]) => known(k) < list.length);
  return (
    <Sheet label={T("More nutrients")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("More nutrients")} sub={list.length ? undefined : T("Nothing logged on this day yet")} onClose={() => close()} />
      <div className="n-num" style={{ marginTop: 10 }}>{rows.map(([name, k, times, unit, goal, tone]) => { const v = (eaten[k] ?? 0) * times, show = (x: number) => (unit === "g" && goal == null ? fineText(x) : kcalText(x)), left = goal == null ? 0 : goal - v; return (
        <div key={k} className={`nu-nut${tone ? ` c-${tone}` : ""}`}><div className="n-between"><span>{name}{list.length > 0 && known(k) < list.length && <span className="n-s">{" "}{T`from ${known(k)} of ${list.length} foods`}</span>}</span><b>{list.length && !known(k) ? "—" : <>{show(v)}{goal != null && <small> / {kcalText(goal)}</small>} <small>{unit}</small></>}</b></div>
          {goal != null && <><span className="n-track"><i style={{ width: `${Math.min(100, (v / Math.max(1, goal)) * 100)}%` }} /></span><span className="n-s">{kcalText(Math.abs(left))} {unit} {left >= 0 ? T("left") : T("over")}</span></>}</div>); })}</div>
      {gaps && <p className="n-s" style={{ marginTop: 12 }}>{T("Not every label lists everything, so the real amount can be higher.")}</p>}
      {goalLocked ? <Locked /> : <button className="n-btn q" style={{ marginTop: 16 }} onClick={onGoal}>{target ? T("Change my goal") : T("Set your goal")}</button>}
    </>}</Sheet>
  );
}

function WeekStrip({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const n = useNutri(), start = weekStart(date, n.side.startsOn);
  return (
    <div className="n-days" role="group" aria-label={T("Choose a day")}>
      <button className="wk" aria-label={T("Week before")} onClick={() => setDate(addDays(date, -7))}><I n="back" sm /></button>
      {range(start, addDays(start, 6)).map((d) => { const s = logState(n.data.totals.get(d), dayFacts(n, d).target); return (
        <button key={d} className={`${s === "full" ? "tr dn" : s === "part" ? "tr" : d === n.today ? "tr" : ""}${d === date ? " on" : ""}`} aria-pressed={d === date} aria-label={`${shortDate(d)}${s === "full" ? T(", logged") : s === "part" ? T(", partly logged") : ""}`} onClick={() => setDate(d)}>
          <span>{new Date(`${d}T12:00`).toLocaleDateString(LOCALE, { weekday: "narrow" })}</span><b className="n-num">{+d.slice(8)}</b>{s === "full" ? <I n="check" cls="ok" /> : <i style={s === "none" ? { background: "none" } : undefined} />}</button>); })}
      <button className="wk" aria-label={T("Week after")} onClick={() => setDate(addDays(date, 7))}><I n="go" sm /></button>
    </div>
  );
}

/** Tap the heading to fold the meal; the three dots are a button of their own next to it. Food goes in with Log Food. */
function Meal({ m, list, date, onEdit, onMenu }: { m: MealSlot; list: Entry[]; date: string; onEdit: (e: Entry) => void; onMenu: () => void }) {
  const n = useNutri(), [ic, tone] = mealLook(m.id), t = sum(list), count = useRef(list.length);
  const before = useMemo(() => (list.length ? null : lastMeal(n.entries, m.id, date)), [list.length, n.entries, m.id, date]), [open, setOpen] = useFold(`${date}|${m.id}`, list.length > 0 || !!before);
  useEffect(() => { if (list.length > count.current && !open) setOpen(true); count.current = list.length; }, [list.length]); // something was added: show it
  return (
    <section className={`nu-meal nu-slot c-${tone}`} aria-label={m.name}>
      <div className="n-head"><Tile n={ic} tone={tone} /><button className="ti" aria-expanded={open} onClick={() => setOpen(!open)}><h2>{m.name}<I n="down" sm cls="fo" /></h2><span className="n-s n-num sm">{list.length > 0 ? <>{kcalText(t.kcal)} kcal <span>· {T`P ${Math.round(t.protein)} · C ${Math.round(t.carbs)} · F ${Math.round(t.fat)}`}</span></> : T("Nothing logged yet")}</span></button>
        <button className="n-round sm" style={{ background: "none" }} aria-label={T`More for ${m.name}`} onClick={onMenu}><I n="more" /></button></div>
      <Fold open={open}>
        {list.map((e) => <button key={e.id} className={`n-row sm${Date.now() - e.sort < 1500 ? " new" : ""}`} onClick={() => onEdit(e)}><span className="t"><b>{e.name}</b><span className="n-s n-num">{amountText(e)}</span></span><span className="v n-num">{kcalText(itemNutrients(e).kcal)}</span></button>)}
        {before && <button className="nu-copy" onClick={() => n.add(before.items.map((e) => n.now(itemOf(e))), date, m.id)}><I n="copy" /><span>{T`Same as ${before.date === addDays(date, -1) ? T("yesterday") : shortDate(before.date)}`}{" "}<span className="n-s n-num">{kcalText(sum(before.items).kcal)} kcal</span></span></button>}
        {!list.length && !before && <p className="n-s nu-nothing">{T`What you log for ${m.name.toLowerCase()} shows here.`}</p>}
      </Fold>
    </section>
  );
}
function EditEntry({ e, onClose }: { e: Entry; onClose: () => void }) {
  const n = useNutri(), [meal, setMeal] = useState(e.meal);
  return <AmountSheet item={itemOf(e)} cta={T("Save")} meals={mealsOf(n, [e])} meal={meal} onMeal={setMeal} onSave={(it) => n.change(e, { amount: it.amount, serving_size: it.serving_size, serving_label: it.serving_label, meal })} onDelete={() => n.remove([e], T`${e.name} removed`)} onClose={onClose} />;
}

/** Where a copy goes: which day and, for one meal, which meal. */
function CopyTo({ from, meal, count, onCopy, onClose }: { from: string; meal?: MealSlot; count: number; onCopy: (date: string, meal: string) => void; onClose: () => void }) {
  const n = useNutri(), [date, setDate] = useState(from === n.today ? addDays(from, 1) : n.today), [to, setTo] = useState(meal?.id ?? "");
  return (
    <Sheet label={T("Copy")} onClose={onClose}>{(close) => <>
      <SheetHead title={meal ? T`Copy ${meal.name.toLowerCase()}` : T("Copy this day")} sub={T`${count} item${count === 1 ? "" : "s"} from ${shortDate(from)}`} onClose={() => close()} />
      <div className="nu-chips" style={{ marginTop: 16 }}>{[-1, 0, 1].map((d) => addDays(n.today, d)).filter((d) => meal || d !== from).map((d) => <button key={d} className={d === date ? "on" : ""} aria-pressed={d === date} onClick={() => setDate(d)}>{dayName(d, n.today)}</button>)}</div>
      <label className="n-label" htmlFor="cp-date">{T("Another day")}</label><input id="cp-date" type="date" className="n-field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      {meal && <><span className="n-label">{T("Meal")}</span><div className="nu-chips" style={{ marginTop: 0 }}>{n.meals.map((m) => <button key={m.id} className={m.id === to ? "on" : ""} aria-pressed={m.id === to} onClick={() => setTo(m.id)}>{m.name}</button>)}</div></>}
      <button className="n-btn" style={{ marginTop: 18 }} onClick={() => close(() => onCopy(date, to))}>{T`Copy to ${dayName(date, n.today).toLowerCase()}`}</button>
    </>}</Sheet>
  );
}
function MealMenu({ m, date, list, onAdd, onClose }: { m: MealSlot; date: string; list: Entry[]; onAdd: () => void; onClose: () => void }) {
  const n = useNutri(), [copy, setCopy] = useState(false), [name, setName] = useState<string | null>(null);
  if (copy) return <CopyTo from={date} meal={m} count={list.length} onCopy={(d, to) => n.add(list.map(itemOf), d, to)} onClose={onClose} />;
  return (
    <Sheet label={m.name} onClose={onClose}>{(close) => <>
      <SheetHead title={m.name} sub={list.length ? T`${list.length} item${list.length === 1 ? "" : "s"} · ${kcalText(sum(list).kcal)} kcal` : T("Nothing logged yet")} onClose={() => close()} />
      {name != null ? <form onSubmit={(e) => { e.preventDefault(); const t = name.trim(); if (!t) return; close(() => { n.store.put("nutri_recipes", { id: uid(), user_id: n.userId, kind: "meal", name: t, servings: 1, items: list.map(itemOf), steps: "", image: null, deleted: false }); n.say(T`${t} saved, find it in Log Food under Recipes`); }); }}>
        <label className="n-label" htmlFor="mm-name">{T("Name")}</label><input id="mm-name" className="n-field" autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /><button className="n-btn" style={{ marginTop: 14 }} disabled={!name.trim()}>{T("Save meal")}</button></form>
        : <div className="n-opts"><button onClick={() => close(onAdd)}>{T("Log food here")}<I n="plus" /></button>{list.length > 0 && <><button onClick={() => setCopy(true)}>{T("Copy to another day or meal")}<I n="copy" /></button><button onClick={() => setName(T`My ${m.name.toLowerCase()}`)}>{T("Save as a meal")}<I n="book" /></button><button className="n-bad" onClick={() => close(() => n.remove(list, T`${m.name} cleared`))}>{T("Clear this meal")}<I n="bin" /></button></>}</div>}
    </>}</Sheet>
  );
}
function DayMenu({ date, list, onlyModule, onData, onClose }: { date: string; list: Entry[]; onlyModule: boolean; onData: () => void; onClose: () => void }) {
  const n = useNutri(), [copy, setCopy] = useState(false), prev = [...n.byDay.keys()].filter((d) => d < date).sort().pop();
  if (copy) return <CopyTo from={date} count={list.length} onCopy={(d) => { for (const m of mealsOf(n, list)) { const items = list.filter((e) => e.meal === m.id); if (items.length) n.add(items.map(itemOf), d, m.id, true); } n.say(T`Day copied to ${dayName(d, n.today).toLowerCase()}`); }} onClose={onClose} />;
  const copyHere = (from: string) => { const src = n.byDay.get(from) ?? [], rows = mealsOf(n, src).flatMap((m) => { const items = src.filter((e) => e.meal === m.id); return items.length ? n.add(items.map(itemOf), date, m.id, true) : []; }); n.say(T`${rows.length} items copied`, () => n.remove(rows)); };
  return (
    <Sheet label={T("This day")} onClose={onClose}>{(close) => <>
      <SheetHead title={shortDate(date)} onClose={() => close()} />
      <div className="n-opts">
        {list.length > 0 && <button onClick={() => setCopy(true)}>{T("Copy this day to another day")}<I n="copy" /></button>}
        {prev && <button onClick={() => close(() => copyHere(prev))}><span>{T`Copy ${shortDate(prev)} to here`}<br /><span className="n-s n-num">{kcalText(sum(n.byDay.get(prev)!).kcal)} kcal</span></span><I n="redo" /></button>}
        {date !== n.today && list.length === 0 && !prev && <p className="n-lead">{T("Nothing to copy yet.")}</p>}
      </div>
      <h3 className="n-sub" style={{ margin: "20px 0 -8px" }}>{T("Settings")}</h3>
      <div className="n-opts">
        <button onClick={() => close(onData)}>{T("My Data & Privacy")}<I n="lock" /></button>
        <button onClick={() => close(() => openAppearance())}>{T("Appearance")}<I n="moon" /></button>
        <button onClick={() => close(openLanguage)}>{T("Language")}<I n="globe" /></button>
        {onlyModule && <button onClick={() => { if (confirm(T("Log out of the app?"))) void signOut(); }}>{T("Log out")}<I n="out" /></button>}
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
    <Sheet label={T("Choose a day")} onClose={onClose}>{(close) => <>
      <div className="n-head"><button className="n-round" aria-label={T("Month before")} onClick={() => move(-1)}><I n="back" /></button><h2>{upper(new Date(`${first}T12:00`).toLocaleDateString(LOCALE, { month: "long", year: "numeric" }))}</h2><button className="n-round" aria-label={T("Month after")} onClick={() => move(1)}><I n="go" /></button></div>
      <div className="n-cal n-num" style={{ marginTop: 10 }}>{days.slice(0, 7).map((d) => <span key={d} className="h">{new Date(`${d}T12:00`).toLocaleDateString(LOCALE, { weekday: "narrow" })}</span>)}
        {days.map((d) => { const s = logState(n.data.totals.get(d), dayFacts(n, d).target); return d.slice(0, 7) !== month ? <span key={d} /> : <button key={d} className={`${s === "full" ? "on" : s === "part" ? "plan" : ""}${d === date ? " now" : d === n.today ? " today" : ""}`} aria-label={`${shortDate(d)}${s === "full" ? T(", logged") : s === "part" ? T(", partly logged") : ""}`} onClick={() => close(() => onPick(d))}>{+d.slice(8)}</button>; })}</div>
      <div className="n-key n-s"><span><i style={{ background: "var(--n-tint)" }} />{T("Logged")}</span><span><i style={{ boxShadow: "inset 0 0 0 1.5px var(--n-faint)" }} />{T("Partly")}</span></div>
      <p className="n-lead n-num" style={{ marginTop: 14 }}>{full.length ? T`${full.length} days logged, ${kcalText(mean!)} kcal a day on average.` : T("Nothing logged this month.")}</p>
      {date !== n.today && <button className="n-btn q" style={{ marginTop: 14 }} onClick={() => close(() => onPick(n.today))}>{T("Go to today")}</button>}
    </>}</Sheet>
  );
}
function TypeSheet({ date, now, own, onClose }: { date: string; now: DayType | null; own: DayType | null; onClose: () => void }) {
  const n = useNutri(), { plan } = dayFacts(n, date), base = plan?.targets.base;
  const of = (t: DayType) => (t === "meet" ? plan?.targets.meet ?? plan?.targets.heavy ?? plan?.targets.training : t === "heavy" ? plan?.targets.heavy ?? plan?.targets.training : plan?.targets[t]) ?? base;
  return (
    <Sheet label={T("Kind of day")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("What kind of day is it?")} sub={T("Your targets follow your training. Change it here when the day turns out differently.")} onClose={() => close()} />
      <div className="n-opts n-num">{(["training", "heavy", "rest", "meet"] as DayType[]).map((t) => <button key={t} className={t === now ? "on" : ""} aria-pressed={t === now} onClick={() => close(() => n.store.setDay(date, { day_type: t }))}><span>{DAY_TYPE_LABEL[t]}</span><span className="n-s">{of(t) ? `${kcalText(of(t)!.kcal)} kcal` : ""}</span></button>)}</div>
      {own && <button className="n-quiet" onClick={() => close(() => n.store.setDay(date, { day_type: null }))}>{T("Follow my training again")}</button>}
    </>}</Sheet>
  );
}
