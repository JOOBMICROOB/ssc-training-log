import { expect, it } from "vitest";
import { sameBuild } from "./registerSw";

it("reloads only for another build", () => {
  const html = '<script type="module" src="/assets/coach-A1.js"></script><link rel="stylesheet" href="/assets/theme-B2.css">';
  expect(sameBuild(["/assets/coach-A1.js", "/assets/theme-B2.css"], html)).toBe(true); // the same one, installed again
  expect(sameBuild(["/assets/coach-A1.js", "/assets/theme-OLD.css"], html)).toBe(false);
  expect(sameBuild([], html)).toBe(false); // unknown: then rather reload
});
