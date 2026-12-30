import { describe, expect, it } from "vitest";
import { matches } from "./foodWords";
import { searchFoods } from "./foods";
import type { Food } from "./types";

const names = ["Oats", "Rolled oats", "Oat milk", "Quark", "Low fat quark", "Chicken breast", "Chicken thigh", "Basmati rice", "Brown rice", "Rice cakes", "Whole milk", "Semi-skimmed milk", "Skimmed milk", "Chocolate milk", "Eggs", "Eggplant", "Egg white", "Whey protein", "Protein bar", "Potatoes", "Sweet potato", "Peanut butter", "Strawberries", "Bananas", "Smoked salmon", "Pineapple", "Apple", "Kipfilet naturel", "Cream", "Ice cream", "Greek yoghurt"];
const foods = names.map((name, i) => ({ id: String(i), name, brand: "", category: "", barcode: null, other_barcodes: [], archived: false }) as unknown as Food);
const find = (q: string) => searchFoods(foods, q).map((f) => f.name);
describe("searching in Dutch", () => {
  it("finds the English product first", () => {
    for (const [q, name] of [["havermout", "Oats"], ["kwark", "Quark"], ["kipfilet", "Chicken breast"], ["rijst", "Basmati rice"], ["volle melk", "Whole milk"], ["magere kwark", "Low fat quark"], ["halfvolle melk", "Semi-skimmed milk"], ["eieren", "Eggs"], ["zoete aardappel", "Sweet potato"], ["pindakaas", "Peanut butter"], ["aardbeien", "Strawberries"], ["bananen", "Bananas"], ["gerookte zalm", "Smoked salmon"], ["griekse yoghurt", "Greek yoghurt"], ["Volle Melk", "Whole milk"]]) expect(find(q), q).toContain(name);
    expect(find("kwark")[0]).toBe("Quark"); expect(find("volle melk")).toEqual(["Whole milk"]);
  });
  it("still finds what is really called that", () => { expect(find("kipfilet")).toContain("Kipfilet naturel"); expect(find("oat")).toContain("Oat milk"); expect(find("milk").length).toBe(5); });
  it("works while typing", () => { expect(find("haverm")).toContain("Oats"); expect(find("kipfil")).toContain("Chicken breast"); });
  it("doesn't take a part of another word for it", () => { expect(find("ei")).toEqual(expect.arrayContaining(["Eggs", "Egg white"])); expect(find("ei")).not.toContain("Eggplant"); expect(find("ei")).not.toContain("Whey protein"); expect(find("appel")).not.toContain("Pineapple"); });
  it("every word has to be there", () => { expect(find("melk xyz")).toEqual([]); expect(find("")).toEqual([]); });
  it("recipes too", () => { expect(matches("Oats with quark", "kwark")).toBe(true); expect(matches("Chicken wrap", "kip")).toBe(true); expect(matches("Chicken wrap", "vis")).toBe(false); });
});
