import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ACCENTS } from "../app/athlete/appearance";
import { fill, known, T, translate } from "./i18n";
import { NL } from "./nl";

// Every text the athlete sees goes through T(): this reads the code and checks that the Dutch list has all of them.
const files = { ...import.meta.glob("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) } as Record<string, string>;
const code = Object.keys(files).filter((f) => !/\.test\./.test(f) && !/lib\/(nl|i18n)\.ts$/.test(f));
const keys = new Map<string, string>(), plain: string[] = [];
for (const f of code) {
  const text = files[f]; plain.push(text);
  if (f.includes("/coach/") || !text.includes("i18n")) continue;
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && n.expression.getText() === "T" && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) keys.set(n.arguments[0].text, f);
    if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === "T") {
      const t = n.template;
      keys.set(ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.head.text + t.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(""), f);
    }
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
}
const frames = Object.values(import.meta.glob("/src/app/athlete/frames/*.html", { query: "?raw", import: "default", eager: true }) as Record<string, string>).join("\n");

describe("the two languages of the athlete app", () => {
  it("finds the texts in the code", () => expect(keys.size).toBeGreaterThan(900));
  it("has every text in Dutch", () => expect([...keys].filter(([k]) => !Object.hasOwn(NL, k)).map(([k, f]) => `${f}: ${k}`)).toEqual([]));
  it("has every text of the fixed pages in Dutch", () => {
    const shown = [...frames.replace(/<!--[\s\S]*?-->|<(style|script)[\s\S]*?<\/\1>/g, "").matchAll(/>([^<>]*[A-Za-z]{2}[^<>]*)<| (?:placeholder|aria-label|title)="([^"]+)"/g)].map((m) => (m[1] ?? m[2]).trim());
    expect(shown.filter((k) => !Object.hasOwn(NL, k) && k !== "kg")).toEqual([]);
  });
  it("has nothing left over", () => {
    const all = [...plain, frames].join("\n");
    expect(Object.keys(NL).filter((k) => !keys.has(k) && !ACCENTS.includes(k.toLowerCase() as never) && !all.includes(k.replace(/\n/g, "\\n")))).toEqual([]);
  });
  it("fills in the same things", () => {
    const slots = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
    expect(Object.entries(NL).filter(([k, v]) => typeof v === "string" && slots(k) !== slots(v)).map(([k]) => k)).toEqual([]);
    for (const [k, v] of Object.entries(NL)) if (typeof v === "function") expect(v("2", "3", "4", "5", "6"), k).not.toMatch(/undefined|NaN/);
  });
  it("leaves English exactly as it is written", () => {
    expect(T("Save")).toBe("Save"); expect(T`${3} of ${4} sets`).toBe("3 of 4 sets"); expect(known("Breakfast")).toBe("Breakfast");
  });
  it("knows one from more, also when it gets a number", () => {
    expect(translate("{0} item{1}, size {2}", [1, "", "S"])).toBe("1 stuk, maat S"); expect(translate("{0} item{1}, size {2}", [2, "s", "S"])).toBe("2 stuks, maat S");
  });
  it("keeps what has no translation", () => {
    expect(translate("Not in the list {0}", ["x"])).toBe("Not in the list x"); expect(fill("{1} {0}", ["a", "b"])).toBe("b a"); expect(translate("{0} of {1} sets", [3, 4])).toBe("3 van 4 sets");
  });
});
