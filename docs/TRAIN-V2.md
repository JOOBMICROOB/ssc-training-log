# De verfijnde trainingspagina en het ritme van alle pagina's (sinds v162)

Gevraagd door Noa op 2 januari 2027: geen redesign, wel verzorgder. Eerst een testversie, live sinds v162. De vorige versie is v161 (commit `2b99a87`).

- Alles wat bewaart blijft in `wireTraining.ts`. Opmaak: `trainPage.ts` (stukjes van de pagina) en `train.css`. Menu: `navFollow.ts`.
- Spacing: 4 (hoort bij hetzelfde), 8 (velden en knoppen naast elkaar), 12 (van set tot set), 16 (binnen een oefening), 24 en 32 (nieuw deel). Zijmarge blijft 22, zoals op alle pagina's.
- Geen balk per oefening: Noa wil die niet. De sessiebalk blijft; overgeslagen sets krijgen er een eigen grijs stuk in en tellen niet als gedaan.
- Lege notitieregels staan uit tot het potlood boven de sets aangetikt wordt (onthouden per toestel). Een set met een notitie toont ze altijd.
- Boven de eerste set: dag onder de titel, "Last week" naast de sessiebalk, en "3 sets" weg bij een open oefening (er staat al "1 of 3"). De eerste set begint op 311 in plaats van 382 px.
- Sinds 2 januari ook alle andere pagina's (`rhythm.css`), Training en Nutrition met dezelfde regels: 16 tussen blokken, 24 bij een nieuwe groep, 32 bij een deel met een eigen titel, 12 van die titel naar wat eronder staat, 8 of 4 binnenin. Wat je ziet telt, niet wat ingesteld staat: van de letters van een titel naar wat eronder staat altijd 16 (gemeten 16 of 17), naar wat erboven staat 34 tot 36. Rijen, links en grote cijfers hebben zelf al lucht en krijgen dus minder marge. Titels overal 24/28 op dezelfde hoogte, kaarten 16 binnenin met hoek 22 (grote kaart 28), iconen in kaarten 44, de weekstrook in Training en het dagboek is dezelfde. Onder 350 breed iets minder in de kaarten.
- Het menu volgt de scrollsnelheid vloeiend en heeft geen wazige achtergrond meer. Dat geldt ook in Nutrition.
- Twaalf nieuwe foto's voor "Today's session" (13 tot 24), willekeurig door elkaar met de twaalf eerste: gelijkmatig geblurd in het bestand zelf (14% van de breedte van het gezicht), zonder metadata. Op een witte achtergrond (alle behalve 23) ligt een zachte vignet in css (`.ph.paper`).
