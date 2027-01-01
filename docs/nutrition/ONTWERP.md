# Nutrition: hoe het in elkaar zit

## Database (`supabase/migrations/0021_nutrition.sql`)

Alleen toevoegingen: niets wordt verwijderd en geen bestaande rij met trainingsdata verandert.
Zolang dit bestand niet is uitgevoerd, toont de app niets van Nutrition.

| Tabel | Wat |
|---|---|
| `nutri_foods` | Producten: gedeeld (`owner` leeg) of van een atleet |
| `nutri_entries` | Dagboekregels, met een kopie van de voedingswaarden op dat moment |
| `nutri_days` | Per dag: water, dagtype, check-in |
| `nutri_plans` | Plannen met fase, doelen per dagtype en startdatum |
| `nutri_recipes` | Recepten en bewaarde maaltijden |
| `nutri_settings` | Favorieten, gekozen meal plan, en `checkin_on`: de schakelaar van de coach |
| `nutri_notes` | Berichten, notities die alleen coaches zien, en "Notes to coach" per week (`week`) |
| `nutri_sessions` (0023) | Endurance-sessies en sweat tests, een rij per stuk |
| `nutri_meal_plans` (0023) | Versies van het meal plan per atleet, met de maaltijden in `meals` |
| `nutri_settings.coach` (0024) | Richtlijnen van de coach per atleet: RPE, hydratatie, voeding, supplementen, welke check-invragen |
| `nutri_library` (0024) | Receptenbibliotheek van de coaches, voor elke atleet met Nutrition |

Nieuwe kolommen op `app_profiles`: `training`, `nutrition_coach`, `admin`. De bestaande kolom
`nutrition` betekent nu: de atleet heeft de module.

Functies: `app_set_access` (rechten wijzigen), `nutri_day_totals` (dagtotalen voor de coach in
een aanvraag), `nutri_delete_my_data` (atleet wist alles van zichzelf).

Een coach ziet voeding alleen als de coach het Nutrition-recht heeft, de atleet de module heeft
en de atleet van die coach is of gedeeld werd. De database dwingt dat af, niet het scherm.

## Code

- `src/lib/nutrition/`: rekenen, gewicht, inzichten, opslag en synchronisatie. Zonder schermen,
  dus testbaar.
- `src/app/athlete/nutrition/`: de atletenschermen. Eigen download: wie alleen Training heeft,
  haalt ze nooit op.
- `src/app/coach/nutrition/`: de coachschermen, ook een eigen download.
- `sandbox/`: de lokale testdatabase. Komt nooit in de gebouwde app.

Opslag: elke wijziging staat eerst op het toestel en gaat dan naar de database. Elke regel is een
eigen rij met een tijdstip; verwijderen is een markering. Zo kan een oud toestel niets overschrijven.

## Keuzes

- **Check-in aan of uit** (0023) beslist alleen de coach, via `nutri_set_checkin`. De database
  weigert antwoorden, endurance en sweat tests zolang het uit staat; water en eten gaan door.
- **Avondgewicht** hoort bij de check-in en telt niet mee in `bwEntries`: de trend blijft op
  ochtendwegingen steunen.
- **Meal plan en doelen** zijn twee dingen: `nutri_plans` zijn de doelen per dagtype,
  `nutri_meal_plans` de maaltijden. Een versie kiezen verandert het doel van de dag niet.
- **Richtlijnen** (0024) staan op de rij instellingen van de atleet, die de telefoon toch al leest: geen
  extra verzoek. Alleen de coach kan ze wijzigen (`nutri_set_coach`, een deel per keer); de database
  zet elke poging van een telefoon terug. In de app staat geen enkel advies ingebakken: leeg = niet te
  zien. Het bereik van 15% wordt berekend uit de doelen (`guide.ts`), niet bewaard.
- **Opties in het sjabloon**: `meals[].options`; de maaltijd zelf is optie 1, dus oude plannen blijven
  gelden. De keuze van de atleet staat in de eigen instellingen (`data.options`).
- **Snacks** hebben drie vaste momenten (`snack_am`, `snack_pm`, `snack_late`). Regels van voordien
  onder `snacks` blijven staan en tonen als Snacks.
- **Berichten van de coach** toont de atleet-app niet meer (vraag van de nutrition coach). Ze blijven in
  de database en aan de coachkant; er vertrekt geen melding meer voor.
- **Rechtop**: `upright.ts` draait de pagina terug als een telefoon gekanteld wordt. Wat zelf een plek op
  het scherm meet, gebruikt `appPoint` / `appRect`, nooit rechtstreeks `clientY` of `getBoundingClientRect`.
- **Meal plan loggen** maakt gewone dagboekregels met `plan_meal` als verwijzing. Er komen dus geen
  maaltijden bij in de lijst van de atleet, en wat gelogd is blijft staan als de coach iets wijzigt.
- **Sweat test**: verlies = voor - na + gedronken. Altijd als schatting getoond, nooit als advies.
- **Gewicht** blijft in het bestaande veld `bwEntries`. Training en Nutrition tonen dus altijd
  hetzelfde getal.
- **Calorieen** komen van het etiket, nooit uit 4/4/9 berekend. 4/4/9 dient alleen om in een plan
  de koolhydraten als rest in te vullen.
- **Dagboek bewaart een kopie** van de waarden. Een product aanpassen verandert geen oude dagen.
- **Gemiddelden** tellen alleen dagen met minstens de helft van het doel gelogd, en nooit vandaag.
- **Dagtype** (training, rust, zwaar, wedstrijd) volgt het programma; de atleet kan het wijzigen.
- **Verbruik schatten** gebeurt pas met 21 gelogde dagen en 12 wegingen in 4 weken.
- **Geen advies over water- of zoutmanipulatie** voor de weging. Meer dan 1% per week afvallen
  krijgt een aandachtspunt.
- **Producten** staan op het toestel, zodat zoeken geen databaseverkeer kost.

## Waar het op steunt

Onderzoek:

- Trager afvallen (0,7% tegenover 1,4% per week) behield meer spiermassa bij atleten (Garthe 2011).
- Eiwit: ongeveer 1,6 g/kg, tot 2,2 g/kg als bovengrens; in een tekort eerder hoger
  ([GSSI](https://www.gssiweb.org/en/sports-science-exchange/article/sse-159-protein-and-exercise-in-weight-loss-considerations-for-athletes)).
- Verbruik afleiden uit gewicht en inname vraagt meer dan 28 dagen voor een goede schatting
  ([PMC4515869](https://pmc.ncbi.nlm.nih.gov/articles/PMC4515869/)).
- Koolhydraten en krachttraining: het effect is klein bij gelijke calorieen
  ([PMC8878406](https://pmc.ncbi.nlm.nih.gov/articles/PMC8878406/)).
- Calorieen tellen kan eetproblemen verergeren bij wie er gevoelig voor is
  ([PMC11587730](https://pmc.ncbi.nlm.nih.gov/articles/PMC11587730/)).

Praktijk van coaches: weekgemiddelden in plaats van losse dagen, en eerst kijken of er gelogd wordt.

Eigen ontwerpkeuzes: de grens van 50% voor een gelogde dag, de volgorde van aandachtspunten,
2 g eiwit en minstens 0,8 g vet per kg in een planvoorstel, en 21 + 12 metingen voor het verbruik.

## Later mogelijk

- **Trackingversie voor iedereen** (wens van Noa, 29 december 2026): later krijgen ook atleten zonder
  Nutrition een versie om zelf te tracken. Tot dan ziet alleen wie Nutrition heeft de wisselknop.
Apple Health en Health Connect vragen een echte app-schil; een webapp kan er niet bij. Een wearable,
foto-herkenning of een AI-samenvatting kan een extra bron van `nutri_entries` of `nutri_days` worden
zonder dat de tabellen veranderen. Export bestaat nu als CSV (producten) en als download van de
eigen gegevens (atleet).

## Online zetten (nog niet gedaan)

1. Voer eerst `0021_nutrition.sql` en daarna `0022_food_barcodes.sql` (meerdere barcodes per product) `0023_checkin_mealplans.sql`, `0024_guidelines_recipes.sql` en `0025_tracking.sql` (de schakelaar per atleet) uit in de Supabase SQL editor en lees de lijst onderaan na: daar staat
   wie wat mag. De coach met de naam die met "noa" begint wordt beheerder.
2. Voeg de branch `worktree-nutrition` samen met `main`, verhoog `CACHE` in `public/sw.js`, push.
3. Let op: atleten bij wie Nutrition nu al aangevinkt staat, krijgen de module meteen.
4. Herstelpunt van voor dit werk: tag `backup-v135-voor-nutrition`.

## Kleur en beweging (29 december 2026)

Op vraag van Noa: meer kleur en leven, zoals Duolingo, met behoud van het Specific Strength-karakter.

- Alle kleur staat in één bestand, `src/app/athlete/color.css`, boven op `look.css`. De import in
  `AthleteApp.tsx` weghalen geeft de meeste rustige kleuren terug.
- Eén kleur, één betekenis: groen = calorieën en gelogd, blauw = eiwit, goud = koolhydraten,
  paars = vet, cyaan = water, koraal = hoe je je voelt. Blauw, goud en paars zijn nagerekend op
  kleurenblindheid. De naam en het getal staan er altijd bij.
- Donkerblauw, het embleem en het lettertype blijven de basis. Geen mascotte. Alles is plat: Noa wil geen 3D-knoppen.
- De coachkant van Nutrition gebruikt dezelfde kleuren met dezelfde betekenis; de Training-console is ongewijzigd.
- Beloning (vonkjes) alleen bij eiwit gehaald en waterdoel gehaald. Nooit voor calorieën, en over
  je calorieën gaan kleurt niet rood: minder of meer eten is geen spelletje.
- "2 days logged" telt per week en begint elke week opnieuw, dus geen reeks die je kunt verliezen.
- Wie op zijn telefoon "minder beweging" aanzet, krijgt geen animaties.

## De grote productlijst (0033, december 2026)
- Tabel `nutri_catalog`: ongeveer 100.000 producten uit de sheet, één rij per product met al zijn barcodes. Gemeten: 42 MB in de database, zoeken 1 tot 22 ms, een zoekvraag 10 tot 18 kB vóór compressie.
- De telefoon krijgt nooit de hele lijst. Ze vraagt één barcode of de 25 beste resultaten, en bewaart alleen wat gekozen is (de laatste 300).
- Onze eigen producten (`nutri_foods`) gaan altijd voor.
- Samenvoegen (`catalogMerge.ts`): zelfde merk, zelfde naam en bijna dezelfde waarden. Bij twijfel blijven producten apart en staan ze op de lijst "Same name, other values".
- Bijwerken: Food database, Big product list, Update from the Sheet. Alleen wat veranderde gaat naar de database. Wat uit de sheet verdwijnt, wordt verborgen en niet gewist.
- De sheet zelf komt nooit in de repo (die is publiek).
- Een gescande barcode die nergens in staat, wordt opgezocht bij Open Food Facts en vanzelf in de lijst bewaard (migratie 0034). Atleten kunnen alleen een onbekende barcode toevoegen, hoogstens 60 per dag, nooit iets wijzigen. Een nieuwe sheet laat die producten staan. Ze staan apart onder "Scanned, to check" en komen pas in de zoekresultaten als een coach ze nakeek.
- Hoeveelheid kiezen op de liniaal van Training, per portie, per 100 g of per keukenmaat (gemiddelden in `measures.ts`, Jess moet ze nog nakijken). Foute waarden melden met een voorstel, een coach beslist (migratie 0035, tabel `nutri_reports`).

## Recap voor de coach (januari 2027)
- Gevraagd door Noa: de weeksheet en het plan uit de sheets, in de vorm van de Program-pagina van Training. Geen migratie nodig: alles komt uit wat er al is.
- De kleur volgt het bereik van 15% dat de atleet ook ziet. In de oude sheet was dat 10%; wie dat wil, past `RANGE` in `guide.ts` aan, en dan verandert het overal.
- "Plantrouw" uit de sheet vult niemand meer in: het is hoeveel van de vier (calorieën, eiwit, koolhydraten, vet) die dag binnen het bereik lagen.
- "Nog uitdagingen volgende week?" is de notitie voor de week, samen met de wekelijkse check-in, boven de dagen.
