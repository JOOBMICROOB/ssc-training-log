# De twee lijsten van de nutritionist (december 2026)

Gebouwd als lokaal concept op branch `externals`, na v154. Niet online. Herstelpunt: tag `local/voor-v155`.

## Voor het online gaan
1. `supabase/migrations/0031_verify_food.sql` uitvoeren in de Supabase SQL editor (één nieuwe functie, verandert geen gegevens).
   Zonder die functie zegt Save and Verify dat ze ontbreekt; al de rest werkt.
2. `CACHE` in `public/sw.js` ophogen.

## Anders gebouwd dan gevraagd, en waarom
- **Uitleg bij een lage score**: bij stress, honger en cravings is 1 "very low" en dus goed. Daar vraagt de app uitleg bij 4 en 5 (`HARD_WHEN_HIGH`).
- **Wekelijkse check-in**: heet "Weekly nutrition check-in" en staat alleen in Nutrition. De wekelijkse check-in van Training blijft van de strength coach.
- **Appearance** staat in het dagboek, en blijft ook in Training voor wie geen Nutrition heeft.
- **Gegevens wissen en downloaden** is beschermd met uitleg en bevestiging, niet geblokkeerd: een atleet heeft er recht op.
- **Meteen zichtbaar** = na bewaren, bij het openen of wisselen van pagina. Geen meekijken per toetsaanslag en geen polling, voor de belasting van de database.
- **Doelen die al liepen** wijzigen niet met terugwerkende kracht: een nieuw plan volgt ze op.
- **Water** is alleen weg uit "Change this plan"; de waarde blijft en een nieuw plan heeft het veld nog.
- **"Towards a Meet"** is alleen als filter weg.
- **Gewichtslijn** stopt na het laatste weegmoment: verder tekenen zou verzonnen zijn.
- Een oude bovengrens bij vezels of na de training wordt niet meer getoond; "wanneer" bij RPE en hydratatie staat voortaan bij de instructies.

## Wat hetzelfde blijft
Wie wat mag wijzigen (0029), Access en het aanzetten van Nutrition blijven van de head coach. Trainingsprogramma's, logs en Externals zijn niet aangeraakt.
