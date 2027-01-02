import { describe, expect, it } from "vitest";
import { BACKDROPS, otherThan } from "./backdrop";

describe("photo behind the chat", () => {
  it("only names photos on white paper that exist", () => {
    const files = Object.keys(import.meta.glob("/public/assets/session/*.webp")).map((f) => Number(f.match(/(\d+)\.webp$/)![1]));
    expect(BACKDROPS.map((b) => b.n).sort((a, b) => a - b)).toEqual(files.filter((n) => n !== 23).sort((a, b) => a - b));
    const upright = Object.keys(import.meta.glob("/public/assets/socials/*.webp")).map((f) => Number(f.match(/(\d+)\.webp$/)![1]));
    expect(upright.sort((a, b) => a - b)).toEqual(BACKDROPS.map((b) => b.n).sort((a, b) => a - b));
  });
  it("is another one at every visit", () => {
    for (const { n } of BACKDROPS) for (const r of [0, 0.5, 0.999, 1]) expect(otherThan(n, () => r).n).not.toBe(n);
  });
});
