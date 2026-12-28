import { describe, expect, it } from "vitest";
import { SESSION_PHOTOS, sessionPhoto } from "./sessionPhoto";

describe("photo of today's session", () => {
  it("shows every photo once before repeating, across new year", () => {
    const seen = Array.from({ length: SESSION_PHOTOS }, (_, i) => sessionPhoto(new Date(2026, 11, 28 + i)));
    expect(new Set(seen).size).toBe(SESSION_PHOTOS);
    expect(sessionPhoto(new Date(2026, 11, 28 + SESSION_PHOTOS))).toBe(seen[0]);
  });
  it("stays the same all day", () => {
    expect(sessionPhoto(new Date(2026, 11, 28, 0, 1))).toBe(sessionPhoto(new Date(2026, 11, 28, 23, 59)));
  });
  it("only names files that exist", () => {
    const files = Object.keys(import.meta.glob("/public/assets/session/*.jpg")).map((f) => f.replace("/public", ""));
    const shown = Array.from({ length: SESSION_PHOTOS }, (_, i) => sessionPhoto(new Date(2026, 11, 28 + i)));
    expect(shown.sort()).toEqual(files.sort());
  });
});
