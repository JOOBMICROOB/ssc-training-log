import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MANUAL, MANUAL_PDF, partsOfText } from "../src/app/coach/nutrition/manual.ts";

describe("the manual", () => {
  it("has every picture and the PDF (npm run manual)", () => { for (const f of [MANUAL_PDF, ...MANUAL.flatMap((c) => c.blocks.flatMap((b) => (b.img ? [`/manual/${b.img}.webp`] : [])))]) expect(existsSync(`public${f}`), f).toBe(true); });
  it("says what every picture shows, and closes what is bold", () => { for (const b of MANUAL.flatMap((c) => c.blocks)) { if (b.img) expect(b.alt).toBeTruthy(); for (const s of [b.text ?? "", b.tip ?? "", ...(b.steps ?? []), ...(b.list ?? [])]) expect(s.split("**").length % 2, s).toBe(1); } expect(new Set(MANUAL.map((c) => c.id)).size).toBe(MANUAL.length); });
  it("splits the bold parts", () => { expect(partsOfText("Klik op **Save**.")).toEqual([{ t: "Klik op ", b: false }, { t: "Save", b: true }, { t: ".", b: false }]); });
});
