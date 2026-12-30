/**
 * A small TEST food list, only so there is something to search and scan. Typical, rounded
 * values, not copied from any database or label. The barcodes start with 2: a range that
 * shops use internally and that is never on a real product. Remove or replace freely.
 */
const check = (b) => { let s = 0; for (let i = 0; i < b.length; i++) s += +b[b.length - 1 - i] * (i % 2 ? 1 : 3); return b + ((10 - (s % 10)) % 10); };
const T = "Test brand", M = "Sample Foods";
// name, brand, category, unit, serving, label, pack, pack label, kcal, protein, carbs, fat, sat, sugars, fibre, salt
const ROWS = [
  ["Rolled oats", T, "Bread & cereals", "g", 50, "bowl", 500, "bag", 372, 13.5, 58.7, 7, 1.3, 1, 10, 0.01],
  ["Wholegrain bread", T, "Bread & cereals", "g", 35, "slice", 800, "loaf", 247, 11, 41, 3.4, 0.6, 2.8, 6.8, 1.1],
  ["White sandwich bread", T, "Bread & cereals", "g", 30, "slice", 600, "loaf", 262, 8.6, 49, 3, 0.6, 3.6, 2.6, 1.1],
  ["Granola with nuts", M, "Bread & cereals", "g", 45, "bowl", 450, "bag", 452, 10, 58, 18, 3, 18, 7, 0.2],
  ["Rice cakes", M, "Bread & cereals", "g", 8, "cake", 120, "pack", 383, 8, 80, 2.8, 0.6, 0.7, 4, 0.3],
  ["Skyr plain", T, "Dairy & eggs", "g", 150, "bowl", 450, "tub", 63, 11, 4, 0.2, 0.1, 4, 0, 0.1],
  ["Greek yoghurt 10%", T, "Dairy & eggs", "g", 150, "bowl", 500, "tub", 124, 5.7, 3.9, 10, 6.6, 3.9, 0, 0.1],
  ["Low-fat quark", M, "Dairy & eggs", "g", 200, "bowl", 500, "tub", 58, 9.8, 3.8, 0.2, 0.1, 3.8, 0, 0.1],
  ["Semi-skimmed milk", T, "Dairy & eggs", "ml", 250, "glass", 1000, "carton", 46, 3.4, 4.8, 1.5, 1, 4.8, 0, 0.1],
  ["Egg", M, "Dairy & eggs", "g", 58, "egg", 348, "6 eggs", 142, 12.6, 0.7, 9.9, 2.8, 0.3, 0, 0.35],
  ["Young cheese slices", M, "Dairy & eggs", "g", 25, "slice", 200, "pack", 362, 24, 0.1, 29.5, 19.5, 0.1, 0, 1.8],
  ["Cottage cheese", T, "Dairy & eggs", "g", 100, "portion", 200, "tub", 92, 12, 2.6, 3.7, 2.4, 2.6, 0, 0.6],
  ["Chicken breast, raw", M, "Meat & poultry", "g", 150, "fillet", 600, "tray", 107, 23.5, 0, 1.4, 0.4, 0, 0, 0.15],
  ["Lean minced beef, raw", M, "Meat & poultry", "g", 125, "portion", 500, "tray", 136, 21, 0, 5.8, 2.5, 0, 0, 0.17],
  ["Turkey slices", T, "Meat & poultry", "g", 20, "slice", 150, "pack", 104, 21, 1.5, 1.5, 0.5, 1, 0, 1.9],
  ["Salmon fillet, raw", M, "Fish", "g", 125, "fillet", 250, "pack", 206, 20.3, 0, 13.9, 2.5, 0, 0, 0.1],
  ["Tuna in water", T, "Fish", "g", 104, "tin", 104, "tin", 108, 25, 0, 0.9, 0.3, 0, 0, 0.9],
  ["White rice, dry", T, "Pasta, rice & potatoes", "g", 75, "portion", 1000, "bag", 350, 7.4, 77.8, 0.8, 0.2, 0.2, 1.4, 0.01],
  ["Pasta, dry", M, "Pasta, rice & potatoes", "g", 100, "portion", 500, "pack", 356, 12.5, 71, 1.7, 0.4, 3, 3.2, 0.01],
  ["Potatoes, boiled", "", "Pasta, rice & potatoes", "g", 200, "portion", null, "", 80, 2, 16.8, 0.1, 0, 0.8, 1.9, 0.01],
  ["Wrap, wholegrain", M, "Bread & cereals", "g", 62, "wrap", 372, "6 wraps", 297, 9, 47, 7, 2.5, 2, 5.5, 1.1],
  ["Banana", "", "Fruit", "g", 120, "banana", null, "", 91, 1.1, 20.4, 0.3, 0.1, 15, 2, 0],
  ["Apple", "", "Fruit", "g", 150, "apple", null, "", 54, 0.3, 12, 0.2, 0, 10.4, 2.3, 0],
  ["Blueberries, frozen", M, "Fruit", "g", 80, "handful", 500, "bag", 45, 0.7, 9, 0.4, 0, 7.5, 2.7, 0],
  ["Broccoli", "", "Vegetables", "g", 150, "portion", null, "", 32, 3, 2.7, 0.5, 0.1, 1.7, 3, 0.05],
  ["Mixed stir-fry vegetables", T, "Vegetables", "g", 200, "portion", 400, "bag", 33, 1.9, 4.6, 0.3, 0.1, 3.6, 2.6, 0.06],
  ["Tomato", "", "Vegetables", "g", 80, "tomato", null, "", 20, 0.8, 3, 0.2, 0, 2.6, 1.3, 0.01],
  ["Kidney beans, tin", M, "Legumes & nuts", "g", 125, "half tin", 250, "tin", 109, 7.8, 14.3, 0.7, 0.1, 0.8, 7.2, 0.5],
  ["Mixed nuts, unsalted", T, "Legumes & nuts", "g", 25, "handful", 200, "bag", 622, 19, 12, 53.5, 7, 5, 7.6, 0.01],
  ["Peanut butter", T, "Sauces & spreads", "g", 15, "tablespoon", 350, "jar", 633, 26, 12, 51.5, 7.5, 5, 7, 0.4],
  ["Strawberry jam", M, "Sauces & spreads", "g", 15, "tablespoon", 450, "jar", 243, 0.4, 59, 0.2, 0, 57, 1, 0.03],
  ["Tomato sauce", M, "Sauces & spreads", "g", 125, "portion", 500, "jar", 48, 1.5, 7, 1.3, 0.2, 5.5, 1.6, 0.9],
  ["Olive oil", T, "Fats & oils", "ml", 10, "tablespoon", 750, "bottle", 819, 0, 0, 91, 13, 0, 0, 0],
  ["Butter", M, "Fats & oils", "g", 10, "knob", 250, "pack", 743, 0.6, 0.6, 82, 54, 0.6, 0, 0.02],
  ["Whey protein vanilla", M, "Supplements", "g", 30, "scoop", 900, "tub", 393, 78, 7, 6, 3.5, 5, 0.5, 0.5],
  ["Orange juice", T, "Drinks", "ml", 200, "glass", 1000, "carton", 43, 0.7, 9.4, 0.1, 0, 8.5, 0.4, 0],
  ["Sports drink", M, "Drinks", "ml", 500, "bottle", 500, "bottle", 25, 0, 6, 0, 0, 6, 0, 0.12],
  ["Cola zero", M, "Drinks", "ml", 330, "can", 330, "can", 0.3, 0, 0, 0, 0, 0, 0, 0.02],
  ["Dark chocolate 70%", T, "Snacks & sweets", "g", 20, "2 squares", 100, "bar", 583, 8.5, 34, 43, 26, 28, 11, 0.02],
  ["Oat bar", M, "Snacks & sweets", "g", 40, "bar", 240, "6 bars", 432, 7.5, 61, 16, 4, 22, 7, 0.4],
  ["Frozen pizza margherita", M, "Ready meals", "g", 340, "pizza", 340, "pizza", 232, 9.8, 28.5, 8.2, 4, 3.3, 2.1, 1.2],
];
// Real products, copied from the pack, to scan in real life. Not test data.
const REAL = [
  { id: "00000000-0000-4000-9000-000000000001", name: "Pittige chili mayo", brand: "Yildriz", category: "Sauces & spreads", unit: "ml", serving_size: 15, serving_label: "tablespoon", package_size: 265, package_label: "bottle",
    kcal: 429, protein: 0.6, carbs: 6, fat: 44, sat_fat: 3.2, sugars: 4.1, fiber: null, salt: 1.7, barcode: "8710448564546", source: "Label, checked against the label", is_test: false },
];
export const FOODS = [...ROWS.map(([name, brand, category, unit, serving_size, serving_label, package_size, package_label, kcal, protein, carbs, fat, sat_fat, sugars, fiber, salt], i) => ({
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, name, brand, category, unit, serving_size, serving_label, package_size, package_label,
  kcal, protein, carbs, fat, sat_fat, sugars, fiber, salt,
  barcode: !package_size ? null : i % 9 === 4 ? check(`20${String(i).padStart(5, "0")}`) : check(`2000000${String(i + 1).padStart(5, "0")}`),
  source: "Test data", is_test: true,
})), ...REAL];
