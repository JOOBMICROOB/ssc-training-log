import { describe, expect, it } from "vitest";
import { draftNames, isLive, publishSteps, same, withDrafts, type Drafts, type Live } from "./drafts";
import { planOn } from "./calc";
import type { MealPlan, Plan } from "./types";

const T = { kcal: 2000, protein: 150, carbs: 200, fat: 66, water: 2500 }, today = "2026-12-30";
const plan = (id: string, valid_from: string, over: Partial<Plan> = {}): Plan => ({ id, user_id: "u", valid_from, phase: "maintain", label: "", targets: { base: T }, schedule: {}, goal: {}, message: "", deleted: false, client_at: 1, ...over });
const live = (over: Partial<Live> = {}): Live => ({ plans: [], mealPlans: [], guide: {}, checkinOn: true, ...over });
let n = 0; const steps = (l: Live, d: Drafts) => publishSteps(l, d, today, () => `new${++n}`);
/** What the athlete has after Publish. */
const after = (l: Live, d: Drafts) => { let p = [...l.plans]; for (const s of steps(l, d)) if (s.is === "plan") p = [...p.filter((x) => x.id !== s.row.id), ...(s.row.deleted ? [] : [s.row])]; return p; };

describe("what the coach works on", () => {
  it("is what the athlete has with the drafts over it, and leaves the live one alone", () => {
    const l = live({ plans: [plan("a", "2026-12-01"), plan("b", "2027-01-05")], guide: { food: { fiber: { from: 30 } }, rpe: { rpe8: { from: 20 } } } });
    const w = withDrafts(l, { "plan:b": plan("b", "2027-01-05", { deleted: true }), "plan:c": plan("c", "2027-02-01"), "guide:food": { fiber: { from: 35 } }, checkin_on: false });
    expect(w.plans.map((p) => p.id)).toEqual(["a", "c"]); expect(w.guide).toEqual({ food: { fiber: { from: 35 } }, rpe: { rpe8: { from: 20 } } }); expect(w.checkinOn).toBe(false);
    expect(l.plans.length).toBe(2); expect(l.guide.food!.fiber.from).toBe(30); expect(withDrafts(l, {})).toBe(l); expect(withDrafts(live({ checkinOn: null }), { checkin_on: true }).checkinOn).toBeNull();
  });
  it("changed back is no draft, whatever the order of the keys", () => {
    const l = live({ plans: [plan("a", today)], mealPlans: [], guide: { checkin: { day: 1, off: ["hrv"] } } });
    expect(isLive(l, "plan:a", { ...plan("a", today), client_at: 99, updated_at: "x" })).toBe(true); expect(isLive(l, "plan:a", plan("a", today, { label: "x" }))).toBe(false); expect(isLive(l, "guide:checkin", { off: ["hrv"], day: 1 })).toBe(true); expect(isLive(l, "guide:rpe", undefined)).toBe(true);
    expect(isLive(l, "meal:z", { id: "z", deleted: true } as MealPlan)).toBe(true); expect(isLive(l, "plan:a", plan("a", today, { deleted: true }))).toBe(false); expect(isLive(l, "checkin_on", true)).toBe(true);
    expect(same([1, 2], [1])).toBe(false); expect(same({ a: null }, {})).toBe(true); expect(same([], {})).toBe(false);
  });
  it("names what waits, each once", () => { expect(draftNames({ "guide:checkin": {}, checkin_on: true, "plan:a": 1, "plan:b": 1, "guide:food": {} })).toEqual(["Daily targets", "Nutrition", "Check-in"]); });
});

describe("publishing a plan", () => {
  it("one that waited past its start day starts today", () => { const p = after(live(), { "plan:a": plan("a", "2026-12-20") }); expect(p).toEqual([plan("a", today)]); });
  it("one that ran in the meantime stays in the history, its new version follows", () => {
    const old = plan("a", "2026-12-27"), p = after(live({ plans: [old] }), { "plan:a": plan("a", "2026-12-27", { label: "new" }) });
    expect(p.length).toBe(2); expect(p.find((x) => x.id === "a")).toEqual(old); expect(planOn(p, today)).toMatchObject({ label: "new", valid_from: today });
  });
  it("never leaves two plans on the same day", () => {
    const l = live({ plans: [plan("now", today), plan("next", "2027-01-04")] });
    expect(after(l, { "plan:x": plan("x", "2026-12-28", { label: "x" }) }).filter((p) => p.valid_from === today).map((p) => p.label)).toEqual(["x"]);
    const moved = after(l, { "plan:next": plan("next", today, { label: "earlier" }) }); expect(moved.filter((p) => p.valid_from === today).map((p) => p.label)).toEqual(["earlier"]); expect(moved.length).toBe(1);
    const two = after(live(), { "plan:x": plan("x", "2026-12-20", { label: "x" }), "plan:y": plan("y", "2026-12-28", { label: "y" }) }); expect(two.map((p) => [p.label, p.valid_from])).toEqual([["y", today]]);
  });
  it("removing one that started stays history, removing one to come removes it", () => {
    const l = live({ plans: [plan("a", "2026-12-20"), plan("b", "2027-01-04")] });
    expect(after(l, { "plan:a": plan("a", "2026-12-20", { deleted: true }), "plan:b": plan("b", "2027-01-04", { deleted: true }) }).map((p) => p.id)).toEqual(["a"]);
  });
  it("every draft is settled, so none is left behind", () => { const d: Drafts = { "plan:x": plan("x", "2026-12-20"), "plan:y": plan("y", today), "guide:food": {}, checkin_on: false, "meal:m": { id: "m" } }; expect(new Set(steps(live(), d).map((s) => s.item))).toEqual(new Set(Object.keys(d))); });
});
it("a new check-in day counts from the day it is published", () => {
  const g = live({ guide: { checkin: { day: 1, since: "2026-12-01" } } }), of = (d: Drafts) => { const s = steps(g, d)[0]; return s.is === "guide" ? s.part.checkin : null; };
  expect(of({ "guide:checkin": { day: 3, since: "2026-12-10" } })).toEqual({ day: 3, since: today }); expect(of({ "guide:checkin": { day: 1, since: "2026-12-10", off: ["hrv"] } })).toEqual({ day: 1, since: "2026-12-01", off: ["hrv"] });
});
