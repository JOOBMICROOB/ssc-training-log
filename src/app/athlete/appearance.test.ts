import { describe, expect, it } from "vitest";
import { ACCENTS, readLook } from "./appearance";

describe("how the app looks", () => {
  it("follows the phone when nothing was ever chosen", () => {
    expect(readLook(null, null)).toEqual({ mode: "auto", light: "blue", dark: "blue" });
  });
  it("keeps what an athlete chose among the old themes", () => {
    expect(readLook(null, "strength")).toEqual({ mode: "light", light: "blue", dark: "blue" });
    expect(readLook(null, "flower")).toMatchObject({ mode: "light", light: "pink" });
    expect(readLook(null, "neon")).toMatchObject({ mode: "dark", dark: "violet" });
    expect(readLook(null, "toString").mode).toBe("auto");
  });
  it("reads the new choice before the old one, with its own accent for light and dark", () => {
    expect(readLook('{"mode":"auto","light":"pink","dark":"teal"}', "neon")).toEqual({ mode: "auto", light: "pink", dark: "teal" });
  });
  it("survives something unreadable", () => {
    expect(readLook("{oops", null).mode).toBe("auto");
    expect(readLook('{"mode":"purple","light":"beige"}', null)).toEqual({ mode: "auto", light: "blue", dark: "blue" });
  });
  it("has colours for every accent in both modes", async () => {
    const fs = (await import("node:fs" as string)) as { readFileSync: (u: URL, e: string) => string };
    const css = fs.readFileSync(new URL("./accents.css", import.meta.url), "utf8");
    for (const a of ACCENTS) for (const m of ["light", "dark"]) expect(css).toContain(`[data-mode="${m}"][data-accent="${a}"]`);
  });
});
