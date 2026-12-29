# Coach-dashboard op de telefoon

Zelfde `/coach`, zelfde accounts en gegevens. Een telefoon (smaller dan 860 px, of liggend en laag) krijgt een
eigen indeling; een desktop krijgt exact wat hij had. Er is geen tweede app.

## Hoe het in elkaar zit
| Wat | Waar |
|---|---|
| De grens telefoon/desktop (op twee plaatsen gelijk houden) | `src/app/coach/phone.ts` (`PHONE`) en `coach-phone.css` |
| Onderbalk, Meer-menu, vensters van onderen, installatie-uitleg, "No connection" | `src/app/coach/PhoneNav.tsx` |
| Alle telefoonstijlen | `src/app/coach/coach-phone.css` |
| Eigen pagina, naam en icoon op het beginscherm | `coach.html`, `src/coach.tsx`, `public/coach.webmanifest`, `public/icon-coach-*.png` |
| Offline en updates | `public/sw.js`, `src/registerSw.ts` |
| Notities, to-do's en gearchiveerde atleten op elk toestel van de coach | `src/app/coach/coachPrivate.ts`, `supabase/migrations/0026_coach_private.sql` |

## Regels
- De training eerst: op Program staan bovenaan enkel de weken en de dagen. Al de rest (blok, weergave, Progress, weekmenu,
  Athlete, Calendar, oefeningen) zit achter één knop (`.cc-tools`, `tight` in `ProgramPage.tsx`). Zet daar niets extra boven.
- Een oefening is op een telefoon een leesregel; aantikken opent de velden.
- Volgorde van een sessie: de knop in de kop van de dag (`OrderList.tsx`), slepen of pijltjes, ook op desktop.
- Slepen bestaat niet op een telefoon: alles wat sleept, heeft er ook een knop voor (verplaatsen, kopiëren, toevoegen).
- Velden die bewaren als je ze verlaat: `useLeaveFields` zorgt dat een iPhone ze ook echt verlaat.
- Een update herlaadt nooit terwijl er een venster openstaat of iemand typt.
- De service worker bewaart enkel de app zelf (HTML, JS, CSS, iconen, lettertype), nooit antwoorden van de database.
  Een toestel dat de coachkant nooit opent, downloadt er niets van.
- Atletengegevens blijven enkel in het geheugen. Zonder internet opent de app dus wel, maar zonder atleten.
- Een privénotitie hoort in `coach_private`, nooit in `app_state`: dat kunnen andere coaches lezen (0017).

## Migratie 0026
Voegt één tabel toe en raakt niets bestaands aan. Zonder die tabel werkt alles, maar blijven notities, to-do's en
gearchiveerde atleten per toestel, zoals vroeger. Volgorde maakt niet uit. Met de tabel gaat wat al in een browser
stond vanzelf mee zodra die coach daar de console opent.

## Terug naar vroeger
Herstelpunt: tag `backup-v144-voor-coach-mobiel`.

## Lokaal testen
- `npm run sandbox:phone`: testversie met fictieve atleten, ook vanaf een telefoon op dezelfde wifi.
- `npm run sandbox:pwa`: de gebouwde app op http://localhost:5175/coach, voor offline, updates en installeren.
  Niet samen met de andere draaien: ze gebruiken dezelfde testdatabase.
