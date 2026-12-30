/**
 * Dutch words for the products of our database, which has English names: "kipfilet" finds Chicken Breast. Only the search uses
 * this; names and values stay as they are. Add a line to teach it a word: Dutch (all spellings and plurals) = English, with
 * commas in between. Two or more words belong together: "volle melk = whole milk".
 */
const LIST = `
havermout, haver, havervlokken = oats, oatmeal, oat
kwark, platte kaas = quark
magere kwark, magere platte kaas = low fat quark, fat free quark, skimmed quark, quark
skyr = skyr
kip = chicken
kipfilet, kippenborst, kippefilet = chicken breast, chicken fillet, chicken filet
kippendij, kippendijen, kippendijfilet = chicken thigh
kipgehakt, kippengehakt = minced chicken, chicken mince, ground chicken
kalkoen = turkey
kalkoenfilet, kalkoenborst = turkey breast, turkey fillet, turkey slices
rund, rundvlees = beef
rundergehakt, rundsgehakt = minced beef, beef mince, ground beef
gehakt = minced, mince, ground
biefstuk, steak = steak
varken, varkensvlees = pork
varkenshaas, varkenshaasje = pork tenderloin
ham, hesp = ham
gekookte ham, gekookte hesp = cooked ham
spek = bacon
worst, worstje, worsten = sausage
hamburger, burger = burger
vis = fish
zalm, zalmfilet = salmon
gerookte zalm = smoked salmon
tonijn = tuna
kabeljauw, kabeljauwfilet = cod
garnaal, garnalen, scampi = shrimp, prawn
makreel = mackerel
haring = herring
mosselen, mossel = mussel
sardines, sardienen = sardine
ei, eieren = egg
eiwit, eiwitten, proteine = protein, egg white
kippeneiwit = egg white
eigeel, eidooier, dooier = egg yolk, yolk
melk = milk
volle melk = whole milk, full fat milk
halfvolle melk = semi skimmed milk, low fat milk
magere melk = skimmed milk, skim milk
karnemelk, botermelk = buttermilk
chocolademelk, chocomelk = chocolate milk
sojamelk, sojadrink = soy milk, soy drink, soya drink
amandelmelk, amandeldrink = almond milk, almond drink
havermelk, haverdrank, haverdrink = oat milk, oat drink
kokosmelk = coconut milk
yoghurt, yoghourt = yoghurt, yogurt
griekse yoghurt = greek yoghurt, greek yogurt, greek style yoghurt, greek style yogurt
volle yoghurt = whole yoghurt, whole yogurt, full fat yoghurt
magere yoghurt = low fat yoghurt, low fat yogurt, fat free yoghurt, fat free yogurt
kaas = cheese
jonge kaas = young cheese
oude kaas = old cheese, aged cheese
smeerkaas = cheese spread
roomkaas = cream cheese
geitenkaas = goat cheese, goats cheese
geraspte kaas = grated cheese
hüttenkäse, cottagecheese, korrelkaas = cottage cheese
room, slagroom = cream
boter, roomboter = butter
margarine = margarine
rijst = rice
witte rijst = white rice
bruine rijst, zilvervliesrijst, volkorenrijst = brown rice, wholegrain rice
rijstwafel, rijstwafels, rijstwafeltjes = rice cake
rijstpap, rijstepap = rice pudding
ricemeal, rijstmeel, rijstebloem = rice flour, cream of rice
deegwaren, noedels, spaghetti, macaroni = pasta, noodle, spaghetti, macaroni
volkoren, volkoor = wholegrain, whole grain, wholemeal, whole wheat, wholewheat
brood = bread
wit brood, witbrood = white bread, white sandwich bread
bruin brood = brown bread
volkorenbrood, volkoren brood = wholegrain bread, wholemeal bread, whole wheat bread
roggebrood = rye bread
zuurdesembrood, zuurdesem = sourdough
stokbrood = baguette
broodje, broodjes, pistolet = roll, bun
beschuit, beschuiten = rusk
knäckebröd, knackebrod = crispbread
crackers = cracker
ontbijtgranen = cereal
muesli = muesli
bloem, meel = flour
aardappel, aardappelen, aardappels, patat = potato
zoete aardappel, zoete aardappelen, bataat = sweet potato
frieten, friet, frietjes = fries
puree, aardappelpuree = mashed potato, puree
couscous = couscous
linzen = lentil
kikkererwten = chickpea
bonen, boon = bean
kidneybonen, rode bonen = kidney bean
witte bonen = white bean, baked bean
sperziebonen, boontjes, prinsessenbonen = green bean
erwten, erwtjes, doperwten = pea
groente, groenten = vegetable, veg
roerbakgroenten, wokgroenten = stir fry vegetables, stir fry
sla = lettuce, salad
spinazie = spinach
tomaat, tomaten = tomato
tomatensaus, tomatenpuree = tomato sauce, tomato puree, passata
komkommer = cucumber
wortel, wortelen, wortels, worteltjes = carrot
paprika = bell pepper, pepper, paprika
ui, uien, ajuin = onion
look, knoflook = garlic
champignon, champignons, paddenstoelen = mushroom
courgette = courgette, zucchini
aubergine = aubergine, eggplant
bloemkool = cauliflower
spruiten, spruitjes = brussels sprout
kool = cabbage
prei = leek
mais, maïs = corn, sweetcorn
broccoli = broccoli
fruit = fruit
banaan, bananen = banana
appel, appels, appelen = apple
appelmoes = apple sauce, applesauce
peer, peren = pear
sinaasappel, sinaasappels = orange
sinaasappelsap, appelsiensap, fruitsap = orange juice, juice
sap = juice
mandarijn, mandarijnen = mandarin, tangerine, clementine
citroen, citroenen = lemon
limoen = lime
druif, druiven = grape
aardbei, aardbeien = strawberry, strawberries
aardbeienconfituur, aardbeienjam = strawberry jam
blauwe bes, blauwe bessen, bosbessen, blauwe bosbessen = blueberry, blueberries
framboos, frambozen = raspberry, raspberries
braam, bramen = blackberry, blackberries
kers, kersen = cherry, cherries
ananas = pineapple
perzik, perziken = peach
meloen = melon
watermeloen = watermelon
rozijn, rozijnen = raisin
dadel, dadels = date
vijg, vijgen = fig
avocado = avocado
noten, noot = nut
gemengde noten = mixed nuts
amandel, amandelen = almond
walnoot, walnoten, okkernoten = walnut
cashewnoten, cashewnoot = cashew
hazelnoot, hazelnoten = hazelnut
pinda, pindas, apennootjes = peanut
pindakaas = peanut butter
amandelpasta, amandelboter = almond butter
chocopasta, chocoladepasta, hazelnootpasta = chocolate spread, hazelnut spread
zaden, pitten = seed
chiazaad = chia seed
lijnzaad = flaxseed, linseed
olie = oil
olijfolie = olive oil
zonnebloemolie = sunflower oil
kokosolie = coconut oil
mayonaise = mayonnaise, mayo
mosterd = mustard
saus, sauzen = sauce
confituur, jam = jam
honing = honey
siroop, stroop = syrup
suiker = sugar
zout = salt
chocolade = chocolate
pure chocolade, zwarte chocolade, donkere chocolade = dark chocolate
melkchocolade = milk chocolate
koek, koeken, koekje, koekjes = cookie, biscuit
speculaas, speculoos = speculoos, caramelised biscuit
taart, gebak, cake = cake
ijs, roomijs, ijsje = ice cream
snoep, snoepjes = candy, sweets
winegums, gummies, gombeertjes = gummy, gummies, wine gum
chips = crisps, chips
wafel, wafels = waffle
pannenkoek, pannenkoeken = pancake
pudding, vla = pudding, custard
reep, repen = bar
eiwitreep, proteinereep = protein bar
eiwitpoeder, proteinepoeder, eiwitshake = protein powder, whey, protein shake
water = water
bruiswater, spuitwater = sparkling water
koffie = coffee
thee = tea
bier = beer
wijn = wine
frisdrank = soda, soft drink, cola
energiedrank, energydrink = energy drink
sportdrank = sports drink
soep = soup
pizza = pizza
lasagne = lasagne, lasagna
tofu = tofu
tempeh, tempe = tempeh
vegetarisch = vegetarian, veggie
ongezouten = unsalted
gezouten = salted
gerookt, gerookte = smoked
gekookt, gekookte = boiled, cooked
gebakken = fried, baked
rauw, rauwe = raw
diepvries, bevroren = frozen
blik, uit blik = tin, canned, tinned
mager, magere = low fat, lean, skimmed, fat free
suikervrij, zonder suiker = sugar free, zero
`;

export const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9%]+/g, " ").trim();
const WORDS = new Map<string, string[][]>();
let LONGEST = 1;
for (const line of LIST.trim().split("\n")) {
  const [nl, en] = line.split("=").map((x) => x.split(",").map(plain).filter(Boolean));
  for (const k of nl) { LONGEST = Math.max(LONGEST, k.split(" ").length); WORDS.set(k, [...(WORDS.get(k) ?? []), ...en.map((e) => e.split(" "))]); }
}
const KEYS = [...WORDS.keys()];

/** A part of what was typed: the words themselves, or one of the English names for it. */
export type Part = { typed: string[]; english: string[][] };
/** "volle melk alpro" → [volle melk = whole milk] [alpro]. The last word may still be half typed ("kipfil"). */
export function partsOf(q: string): Part[] {
  const words = plain(q).split(" ").filter(Boolean), out: Part[] = [];
  for (let i = 0; i < words.length;) {
    let n = Math.min(LONGEST, words.length - i), english: string[][] | undefined;
    for (; n > 0; n--) {
      const k = words.slice(i, i + n).join(" "); english = WORDS.get(k);
      if (!english && i + n === words.length && k.length >= 4) { const near = KEYS.filter((x) => x.startsWith(k)); if (near.length) english = near.flatMap((x) => WORDS.get(x)!); }
      if (english) break;
    }
    out.push({ typed: words.slice(i, i + Math.max(1, n)), english: english ?? [] }); i += Math.max(1, n);
  }
  return out;
}
/** An English word at the start of a word, in one or more: "egg" fits Eggs, not Eggplant; "berry" is spelled out in the list. */
const hasWord = (text: string, w: string) => new RegExp(`(^| )${w}(s|es)?( |$)`).test(text);
/** Is it in `text` (already `plain`)? 2 = as typed, 1 = by its English name, 0 = no. */
export function fits(text: string, p: Part): 0 | 1 | 2 {
  // A Dutch word we know only counts at the start of a word: "ei" is an egg, not a part of "protein".
  if (p.typed.every((w) => (p.english.length && w.length < 4 ? ` ${text}`.includes(` ${w}`) : text.includes(w)))) return 2;
  return p.english.some((e) => e.every((w) => hasWord(text, w))) ? 1 : 0;
}
/** Every part of the search has to be there. */
export const matches = (text: string, q: string) => { const t = plain(text), parts = partsOf(q); return parts.length > 0 && parts.every((p) => fits(t, p) > 0); };
