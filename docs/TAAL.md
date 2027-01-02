# Nederlands en Engels (atletenapp)

Gevraagd door Noa op 2 januari 2027: de app zelf in twee talen, oefeningen en voeding niet vertalen. Live sinds v162.

- De atleet kiest de taal bij de instellingen onderaan Home, of in Voeding bij de drie puntjes naast de dag. Per toestel (`ssc.lang`). Zonder keuze: Engels, exact zoals voordien.
- In de code staat alles in het Engels. Wat de atleet ziet gaat door `T("Save")` of T`${n} of ${m} sets` (`src/lib/i18n.ts`); de vertaling staat in `src/lib/nl.ts`. Nieuwe tekst = `T(…)` plus één regel in `nl.ts`. `i18n.test.ts` faalt als er een ontbreekt of over is.
- Wat bewaard wordt (redenen, namen van maaltijden, maten) blijft Engels en wordt pas bij het tonen vertaald, met `T(…)` of `known(…)` voor iets dat ook zelf getypt kan zijn. Anders raken gegevens en vergelijkingen stuk.
- Datums: `LOCALE`; aan het begin van een regel `upper(…)`, want het Nederlands schrijft dagen en maanden klein.
- Woorden van de gym blijven (set, rep, RPE, squat, bench, deadlift, block). Aanspreking is "je".
- Nog Engels: de coach-console (ook bestanden die beide gebruiken: `T` geeft op `/coach` altijd Engels), de pushberichten, en wat coaches zelf typen. Eenmalige popups blijven Nederlands in beide talen.
- Nederlandse woorden zijn langer: de laatste regels van `look.css` (`html[lang="nl"]`). Nagekeken op 390 en 320 breed.
- Sinds v163 vraagt een eenmalige popup wie nog niets koos of de app in het Nederlands mag (`language-2027-01-02` in `NOTICES`, tot 31 maart 2027).
