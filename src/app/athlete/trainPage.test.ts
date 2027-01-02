import { expect, test } from "vitest";
import { nextSize, wanted } from "./navFollow";
import { sessionParts } from "./trainPage";
import type { Session } from "../../lib/program/program";

const open = { weightKg: null }, done = { weightKg: 100 }, not = { weightKg: null, repsDone: 0 };
const session = (...ex: { sets: object[]; skipped?: object }[]) => ({ exercises: ex }) as unknown as Pick<Session, "exercises">;

test("skipped sets have their own part of the bar and never count as done", () => {
  expect(sessionParts(session({ sets: [done, not, open, open] }))).toEqual({ done: 25, skipped: 25 });
  expect(sessionParts(session({ sets: [done, done] }, { sets: [open, open], skipped: { at: 1 } }))).toEqual({ done: 50, skipped: 50 });
  expect(sessionParts(session({ sets: [] }))).toEqual({ done: 0, skipped: 0 });
});

test("the menu follows the speed without steps", () => {
  expect(wanted(0)).toBe(0);
  expect(wanted(0.1)).toBe(0); // reading along: it stays as it is
  expect(wanted(-5)).toBe(1);
  let was = 0;
  for (let v = 0; v <= 3; v += 0.01) { const w = wanted(v); expect(w).toBeGreaterThanOrEqual(was); expect(w - was).toBeLessThan(0.01); was = w; }
});

test("60 and 120 frames a second give the same movement", () => {
  let a = 0, b = 0;
  for (let i = 0; i < 10; i++) a = nextSize(a, 1, 16);
  for (let i = 0; i < 20; i++) b = nextSize(b, 1, 8);
  expect(a).toBeCloseTo(b, 6);
});
