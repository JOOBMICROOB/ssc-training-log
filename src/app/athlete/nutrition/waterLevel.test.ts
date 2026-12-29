import { describe, expect, it, vi } from "vitest";
vi.mock("../motion", () => ({ reducedMotion: () => true }));
import { waterPart, waterPath } from "./waterLevel";

const points = (d: string) => d.replace("Z", "").split(/[ML]/).filter(Boolean).map((p) => p.split(" ").map(Number));
describe("the water in the button", () => {
  it("is a straight line at rest, as high as the part that was drunk", () => {
    const p = points(waterPath(160, 64, 0.5, 0, 3)), top = p.slice(1, -1);
    expect(new Set(top.map(([, y]) => y))).toEqual(new Set([32]));
    expect([p[0], p[p.length - 1]]).toEqual([[0, 64], [160, 64]]);
  });
  it("is empty without water and never higher than the button", () => {
    expect(waterPath(160, 64, 0, 4, 1)).toBe("");
    expect(Math.min(...points(waterPath(160, 64, 3, 0, 0)).map(([, y]) => y))).toBe(0);
  });
  it("moves around its level, less when there is little", () => {
    const ys = points(waterPath(160, 64, 0.5, 4, 1)).slice(1, -1).map(([, y]) => y);
    expect(Math.max(...ys)).toBeLessThanOrEqual(36); expect(Math.min(...ys)).toBeGreaterThanOrEqual(28); expect(new Set(ys).size).toBeGreaterThan(5);
    expect(Math.max(...points(waterPath(160, 64, 0.03, 4, 1)).map(([, y]) => y))).toBeLessThanOrEqual(64);
  });
  it("lies on the side when the page was turned back", () => {
    expect(new Set(points(waterPath(160, 64, 0.25, 0, 0, "left")).slice(1, -1).map(([x]) => x))).toEqual(new Set([40]));
    expect(new Set(points(waterPath(160, 64, 0.25, 0, 0, "right")).slice(1, -1).map(([x]) => x))).toEqual(new Set([120]));
  });
  it("rises with every glass, with and without a target", () => {
    for (const goal of [0, 3000]) for (let ml = 0; ml < 3000; ml += 250) expect((waterPart(ml + 250, goal) - waterPart(ml, goal)) * 64).toBeGreaterThan(1); // px
    expect(waterPart(9000, 0)).toBeLessThan(0.95); expect(waterPart(9000, 3000)).toBe(1);
  });
});
