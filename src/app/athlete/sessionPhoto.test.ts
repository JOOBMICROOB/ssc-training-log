import { describe, expect, it } from "vitest";
import { choosePhoto, nextPhotos, SESSION_PHOTOS, withNext } from "./sessionPhoto";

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
    const files = Object.keys(import.meta.glob("/public/assets/session/*.{jpg,webp}")).map((f) => Number(f.match(/(\d+)\.(jpg|webp)$/)![1]));
    expect(files.sort((a, b) => a - b)).toEqual(all);
  });
  it("never picks one that isn't here yet: then the one of last time stays, and only without that one it waits", () => {
    const here = (...n: number[]) => (x: number) => n.includes(x);
    expect(choosePhoto([3, 7, 9], here(3, 7))).toEqual({ queue: [7, 9], wait: false });
    expect(choosePhoto([3, 7, 9], here(3))).toEqual({ queue: [3, 7, 9], wait: false });
    expect(choosePhoto([3, 7, 9], here())).toEqual({ queue: [7, 9], wait: true });
    expect(choosePhoto([], here()).wait).toBe(true);
  });
  it("goes on after a round, when only the photo that was fetched ahead is here", () => {
    let queue = withNext(nextPhotos([]));
    const seen = [queue[0]];
    for (let i = 1; i < SESSION_PHOTOS * 3; i++) {
      const ahead = queue[1], c = choosePhoto(queue, (n) => n === ahead);
      expect(c.wait).toBe(false);
      queue = withNext(c.queue);
      expect(queue[0]).toBe(ahead); expect(ahead).not.toBe(seen[i - 1]);
      seen.push(queue[0]);
    }
    for (let r = 0; r < 3; r++) expect([...seen.slice(r * SESSION_PHOTOS, (r + 1) * SESSION_PHOTOS)].sort((a, b) => a - b)).toEqual(all);
  });
});
