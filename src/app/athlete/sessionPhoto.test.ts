import { describe, expect, it } from "vitest";
import { nextPhotos, SESSION_PHOTOS } from "./sessionPhoto";

const all = Array.from({ length: SESSION_PHOTOS }, (_, i) => i + 1);

describe("photo of today's session", () => {
  it("shows every photo once before one returns", () => {
    let left: number[] = [];
    const seen: number[] = [];
    for (let i = 0; i < SESSION_PHOTOS; i++) { left = nextPhotos(left); seen.push(left[0]); }
    expect([...seen].sort((a, b) => a - b)).toEqual(all);
  });
  it("is another one every time, also when it starts over", () => {
    let left: number[] = [], before = 0;
    for (let i = 0; i < SESSION_PHOTOS * 20; i++) { left = nextPhotos(left); expect(left[0]).not.toBe(before); before = left[0]; }
    for (const shown of all) expect(nextPhotos([shown], () => 0.999)[0]).not.toBe(shown);
  });
  it("survives a list from an older version", () => {
    expect(nextPhotos([1, 99, 0, 4])).toEqual([4]);
  });
  it("only names files that exist", () => {
    const files = Object.keys(import.meta.glob("/public/assets/session/*.jpg")).map((f) => Number(f.match(/(\d+)\.jpg$/)![1]));
    expect(files.sort((a, b) => a - b)).toEqual(all);
  });
});
