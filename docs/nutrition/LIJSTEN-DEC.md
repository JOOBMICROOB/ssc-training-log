# De twee lijsten van de nutritionist (december 2026)

Gebouwd als lokaal concept op branch `externals`, na v154. Niet online. Herstelpunt: tag `local/voor-v155`.

## Voor het online gaan
1. `supabase/migrations/0031_verify_food.sql` uitvoeren in de Supabase SQL editor (één nieuwe functie, verandert geen gegevens).
2. `supabase/migrations/0032_nutrition_drafts.sql` daarna uitvoeren (één nieuwe tabel voor de concepten). Zonder die tabel kan een coach niets
   bewaren voor een atleet, dus eerst dit, dan pas online.
3. `CACHE` in `public/sw.js` ophogen.

## Anders gebouwd dan gevraagd, en waarom
- **Uitleg bij een lage score**: vakken om aan te tikken, zoals de wekelijkse check-in van Training; bijschrijven mag. Bij stress, honger en cravings is 1 "very low" en dus goed: daar vraagt de app het bij 4 en 5 (`HARD_WHEN_HIGH`).
- **Voeding check-in** (wekelijks): heet in de Engelse app "Nutrition check-in", met dezelfde vakken. De wekelijkse check-in van Training blijft van de strength coach.
- **Gegevens wissen** is geen knop (keuze van Noa): de plannen en notities van de coach zouden mee verdwijnen. Wie het vraagt, heeft er recht op en krijgt het via de head coach. Downloaden kan wel.
- **Publiceren** zoals bij Training (keuze van Noa, in plaats van "onmiddellijk"): bewaren maakt een concept, Publish zet alles in één keer bij de atleet, met één melding.
- **Appearance** staat in het dagboek, en blijft ook in Training voor wie geen Nutrition heeft.
- **Doelen die al liepen** wijzigen niet met terugwerkende kracht: een nieuw plan volgt ze op, vanaf de dag van publiceren.
- **Recepten** staan onder de maaltijden in het dagboek; in het menu staat een plus om te loggen (keuze van Noa).
- **Water** is alleen weg uit "Change this plan"; de waarde blijft en een nieuw plan heeft het veld nog.
- **"Towards a Meet"** is alleen als filter weg.
- **Gewichtslijn** stopt na het laatste weegmoment: verder tekenen zou verzonnen zijn.
- Een oude bovengrens bij vezels of na de training wordt niet meer getoond; "wanneer" bij RPE en hydratatie staat voortaan bij de instructies.

## Wat hetzelfde blijft
Wie wat mag wijzigen (0029), Access en het aanzetten van Nutrition blijven van de head coach. Trainingsprogramma's, logs en Externals zijn niet aangeraakt.
