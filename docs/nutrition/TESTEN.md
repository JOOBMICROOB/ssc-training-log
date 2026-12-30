# Nutrition lokaal testen

Alles draait op deze Mac, met een eigen testdatabase. De echte app, de echte database en de
echte atleten worden niet geraakt: er zijn geen echte sleutels nodig en niets gaat online.

## Starten

```bash
cd ~/REMOTION/.claude/worktrees/nutrition
```

```bash
npm run sandbox:reset
```

Dat maakt een verse testdatabase. Wil je de dag erna verder met wat je invoerde, start dan
met `npm run sandbox`. Stoppen: `Ctrl + C`. Zegt hij dat poort 5174 bezet is, dan draait hij al.

- Atleet: http://localhost:5174/
- Coach: http://localhost:5174/coach

### Op je telefoon

```bash
npm run sandbox:phone
```

Zet je telefoon op dezelfde wifi als de Mac en open het adres onder `On your phone` (begint met
`https`, eindigt op `:5443`), met `/coach` erachter voor de coach. De telefoon waarschuwt een keer
dat hij het certificaat niet kent: dat klopt, het is op deze Mac gemaakt (`.local-cert/`, niet in
git). Ga alleen verder als het adres exact dat van je Mac is. Zolang dit draait, kan iedereen op
die wifi de testversie openen. Installeren en offline werken zo nog niet.

## Testaccounts

Allemaal verzonnen mensen met hetzelfde wachtwoord. Dat staat in de terminal zodra de
testversie start, en als `PASSWORD` bovenaan `sandbox/seed.mjs`.

| Atleet-ID | Heeft | Om te bekijken |
|---|---|---|
| LENA | Training + Nutrition | Meet prep, net boven de klasse, logt goed |
| MILAN | alleen Nutrition | Valt af, geen programma |
| TESS | alleen Training | Ziet de app zoals die vandaag is |
| OSCAR | Training + Nutrition | Offseason, logt de helft, stuurde een bericht |
| NOOR | Training + Nutrition | Helemaal nieuw, nog geen plan, check-ins staan uit |
| YUNA | Training + Nutrition | Atleet van een andere coach |

| Coach | Heeft |
|---|---|
| head@sandbox.test | Training + Nutrition, en beheert de toegang |
| trainer@sandbox.test | alleen Training |
| food@sandbox.test | alleen Nutrition, met Lena en Milan gedeeld |
| nutritionist@sandbox.test | nutritionist: past de voeding van Milan en Yuna aan, leest hun training; de coaches kijken daar mee |

Wisselen: tik op het **logo** links bovenaan (atleet: op het dashboard en overal in Nutrition).
In Nutrition is het logo groen. Wie maar een module heeft, kan niet wisselen.

Producten uit Google Sheets: Food database, Import. Kopieer de rijen met de kolomnamen en plak
ze, of kies het CSV-bestand (Bestand, Downloaden, CSV). Voorbeeld: `producten-voorbeeld.csv`.
Zet de kolom met barcodes in Sheets op platte tekst. Extra barcodes van hetzelfde product komen in
de kolom `alternatieve_codes`. Dubbel in de lijst? Kies bij het product **Same as another product**.

Atleet en coach tegelijk open kan in een venster: ze hebben elk hun eigen login. Voor twee
atleten tegelijk gebruik je een prive-venster.

## Rondje van tien minuten

1. LENA: log een ontbijt, tik op de streepjescode, typ `2000000000121`.
2. Kopieer de dag (de drie puntjes naast Today) naar morgen.
3. Log een gewicht en ga naar Training: hetzelfde getal staat op het dashboard.
4. head@: open Nutrition, kijk wie bovenaan staat, open NOOR en maak een eerste plan.
5. NOOR: het plan staat er na verversen.
   Zet bij NOOR ook de check-ins aan (kaart Check-in): na verversen kan NOOR ze invullen.
6. head@: Food database, voeg een product toe, probeer een import.
7. TESS en trainer@: nergens iets van Nutrition te zien.

## Check-in, Mealplan en Recipes (29 december 2026)

1. LENA, **Diary**: de kaart Daily Check-Ins toont Completed, Incomplete, Not Completed of (als de
   coach ze uitzette) Unavailable. Tik op de titel van een maaltijd om die in te klappen.
2. LENA, waterknop onder de cijfers: tikken = 250 ml erbij, de drie puntjes = het getal aanpassen.
   Het water golft even na een tik of als de gsm hard beweegt; anders is het een lijn. Een iPhone
   geeft beweging alleen door na toestemming: drie puntjes, "Let the water move with your phone".
3. LENA, **Mealplan**: Template (kies een versie en per maaltijd een optie, de plus logt ze),
   Guidelines (doel en bereik van 15%, RPE 8 en 9, hydratatie, voeding) en Supplements.
4. LENA, **Recipes**: Library is van de coaches, Mine is van de atleet zelf.
5. LENA, **Check-in**: vul de dag in, een endurance-sessie, een sweat test en een notitie.
6. head@, Athlete, LENA: **Guidelines** en **Template** in de rechterkolom, **Choose questions** in de
   kaart Check-in. Pas iets aan: LENA ziet het na verversen, wat gelogd is blijft staan.
7. head@, **Recipes**: maak een recept. Elke atleet met Nutrition ziet het onder Library.
8. Draai je telefoon (draaislot uit): de app draait niet mee, ook Training niet.

## Update van Jess (30 december 2026)

1. LENA, **Diary**: **Log Food**, kies een product zonder maaltijd: de app vraagt eerst welke maaltijd. Kies Pre-Workout Snack:
   die verschijnt in de Diary en is weer weg als je hem leegmaakt.
2. In Log Food: **Add water**, vul ml in. De waterknop in de Diary telt mee. Houd de drie puntjes van het water ingedrukt voor de opties.
3. Zoek "chili": het vinkje betekent Verified Product. head@ zet het aan of uit in **Food database**, bij het product.
4. Log een gewicht: de dag is daarna gesloten (Completed), ook op Home van Training. **Edit Weigh-In** opent hem weer.
5. **Recipes** heeft nog Library en Mine. Bewaarde maaltijden en eigen producten staan in Log Food, onder Recipes en Favourites.

## Barcode scannen

- Op je telefoon: via het https-adres hierboven. Echt product om te proberen: Yildriz pittige
  chili mayo (8710448564546). Zelf toevoegen: `REAL` in `sandbox/foods.mjs`, daarna herstarten.
- Op de Mac mag de browser de camera op `localhost` gebruiken.
- Een foto kiezen en de cijfers typen werkt altijd.

## Zonder internet testen

```bash
npm run sandbox:pwa
```

Dat is de gebouwde app op http://localhost:5175/. Stop eerst de gewone testversie: ze delen
de testdatabase. Open de app, stop hem daarna met `Ctrl + C` en log iets: er verschijnt
"Offline, 1 to send". Start hem opnieuw en het wordt verstuurd.

## Automatische tests

```bash
npx vitest run
```
