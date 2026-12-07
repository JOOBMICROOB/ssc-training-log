import { describe, it, expect } from "vitest";
import { bwLogRows } from "./bwChart";

describe("bwLogRows", () => {
  it("lists every weigh-in newest first with the change vs the one before", () => {
    const rows = bwLogRows([
      { date: "2026-12-03", kg: 72.4 },
      { date: "2026-12-01", kg: 72.9 },
      { date: "2026-12-05", kg: 72.6 },
    ]);
    expect(rows.map((r) => [r.date, r.kg, r.delta])).toEqual([
      ["2026-12-05", 72.6, 0.2],
      ["2026-12-03", 72.4, -0.5],
      ["2026-12-01", 72.9, null],
    ]);
  });

  it("orders two weigh-ins on the same day by time", () => {
    const rows = bwLogRows([
      { date: "2026-12-05", kg: 73.1, at: 2000 },
      { date: "2026-12-05", kg: 72.5, at: 1000 },
    ]);
    expect(rows[0]).toMatchObject({ kg: 73.1, delta: 0.6 });
    expect(rows[1]).toMatchObject({ kg: 72.5, delta: null });
  });

  it("handles no weigh-ins", () => {
    expect(bwLogRows([])).toEqual([]);
  });
});
