import { describe, expect, it } from "vitest";
import { isVerified, withVerified } from "./foods";

const f = (source: string, over: { is_test?: boolean; owner?: string | null } = {}) => ({ source, is_test: false, ...over });
describe("a verified product", () => {
  it("only what was held next to the label", () => {
    expect(isVerified(f("Open Food Facts, checked against the label"))).toBe(true); expect(isVerified(f("checked against the label"))).toBe(true);
    for (const s of ["", "Label", "coach", "import", "Open Food Facts", "Open Food Facts, not checked against the label", "Typical value, not checked"]) expect(isVerified(f(s))).toBe(false);
  });
  it("never a test product or something an athlete typed in", () => { const s = "x, checked against the label"; expect(isVerified(f(s, { is_test: true }))).toBe(false); expect(isVerified(f(s, { owner: "u" }))).toBe(false); expect(isVerified(null)).toBe(false); });
  it("switching it on and off keeps where the values came from, and fits the database", () => {
    const on = withVerified("Open Food Facts, not checked against the label", true); expect(on).toBe("Open Food Facts, checked against the label"); expect(withVerified(on, true)).toBe(on); expect(withVerified(on, false)).toBe("Open Food Facts");
    expect(withVerified("", true)).toBe("checked against the label"); expect(withVerified("", false)).toBe(""); const long = withVerified("a".repeat(120), true); expect(long.length).toBeLessThanOrEqual(120); expect(isVerified(f(long))).toBe(true);
  });
});
