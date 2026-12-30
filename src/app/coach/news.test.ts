import { describe, expect, it } from "vitest";
import { News } from "./news";
import type { Kind } from "./today";

const it1 = (who: string, kind: Kind, id = "1") => ({ key: `${kind} ${who} ${id}`, kind, who, at: 0 });
const ids = (r: { fresh: { id: string }[] }) => r.fresh.map((f) => f.id);

describe("live notes", () => {
  it("says nothing about what was already there, also not when athletes come in one by one", () => {
    const n = new News();
    expect(ids(n.take([it1("a", "message")], ["a"], "u", 0))).toEqual([]);
    expect(ids(n.take([it1("a", "message"), it1("b", "message"), it1("b", "pain")], ["a", "b"], "u", 90_000))).toEqual([]);
    expect(n.take([it1("a", "message"), it1("b", "message"), it1("b", "pain")], ["a", "b"], "u", 200_000)).toEqual({ fresh: [], again: 0 });
  });
  it("tells one new message once, also from who had nothing open, and not what the calendar brings", () => {
    const n = new News();
    n.take([], ["a"], "u", 0);
    const now = [it1("a", "message"), it1("a", "week"), it1("a", "heavy"), it1("a", "quiet")];
    expect(n.take(now, ["a"], "u", 1000)).toEqual({ fresh: [], again: 1500 });
    expect(ids(n.take(now, ["a"], "u", 2500))).toEqual(["message a 1"]);
    expect(ids(n.take(now, ["a"], "u", 9000))).toEqual([]);
    expect(ids(n.take([], ["a"], "u", 9500))).toEqual([]); // cleared
    expect(ids(n.take(now, ["a"], "u", 20_000))).toEqual([]); // and taken back
  });
  it("waits a minute with a record, so a wrongly typed load that is put right never shows", () => {
    const n = new News();
    n.take([], ["a"], "u", 0);
    n.take([it1("a", "pr")], ["a"], "u", 1000);
    expect(ids(n.take([it1("a", "pr")], ["a"], "u", 40_000))).toEqual([]);
    n.take([], ["a"], "u", 45_000);
    expect(ids(n.take([it1("a", "pr")], ["a"], "u", 70_000))).toEqual([]);
    expect(ids(n.take([it1("a", "pr")], ["a"], "u", 131_000))).toEqual(["pr a 1"]);
  });
  it("starts over for another coach on the same computer", () => {
    const n = new News();
    n.take([], ["a"], "u", 0);
    expect(ids(n.take([it1("a", "order")], ["a"], "other", 5000))).toEqual([]);
  });
});
