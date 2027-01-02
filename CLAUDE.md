# SSC Training Log — notes for Claude

Powerlifting coaching PWA: an athlete phone app (`/`) and a coach console (`/coach`),
plus a console for the nutritionist (sets nutrition, reads training). React + Vite + TypeScript, Supabase backend,
hosted on Netlify. The owner (Noa, the head coach) talks Dutch — answer in Dutch,
short and concrete. Athlete-facing UI text is English; one-time notices/popups to
athletes are Dutch.

## Ship workflow (every change)
1. `npx tsc --noEmit -p .` · `npx vitest run` · `npm run build` — all green.
2. Bump `CACHE` in `public/sw.js` (`ssc-shell-vN` → `vN+1`). This is what makes
   installed phones pick up the new build. Put `(vN+1)` at the end of the commit title.
3. Commit on `main` and push — Netlify auto-deploys every push to the same URL.
   Noa wants finished changes live; no PRs.
4. Tell Noa in Dutch what changed, what you verified and what you could NOT test
   (you can't log in to the live app).

## Local setup
- `npm install`, then create `.env.local` with `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY` — the same public values as in `netlify.toml`.
- `npm run dev` → athlete app on `http://localhost:5173/`, coach on `/coach`.
- Visual checks without logging in: a throwaway page in `public/__preview/` that
  imports the real module (temporarily `export` the function, or a temp
  `src/__preview_*.tsx` for React + the `/@react-refresh` preamble). Delete both
  afterwards, never commit them.

## Data model (Supabase)
- `app_profiles` (role athlete/coach/nutritionist, `coach_user_id`, `nutrition`),
  `app_state` (one `data` jsonb per user), `app_shared` (shared catalogues),
  `app_shared_athletes` (multi-coach sharing). RLS-protected.
- An athlete's whole dashboard is one jsonb in their `app_state` row; the coach's
  programs/drafts live in the coach's own row (`coachPrograms`, plus
  `coachProgramsBackups` / `coachProgramsConflicts`).
- SQL migrations live in `supabase/migrations/`; Noa runs them by hand in the
  Supabase SQL editor. **Never write destructive migrations** (daily
  backups only, no PITR). Edge Functions (`supabase/functions/`) need the Supabase CLI to deploy.
- Pro plan since Dec 2026 (measured then: 31 MB database, 12.7 GB traffic a month for 49 athletes; 8 / 250 GB
  included). Still keep DB traffic low (the project once went down from load): every save reads and writes the
  athlete's WHOLE row (~300 kB, growing). No
  polling; the coach console throttles resyncs.

## Code map / rules learned the hard way
- `src/lib/data/athleteData.ts` is the athlete data store. Every write goes
  through `save()` → `pushToServer()` = read-merge-write via `mergeDashboard`.
  **Any field more than one device writes needs a real merge** (per-key timestamps
  + tombstones), otherwise a stale device silently overwrites it. A blank /
  un-hydrated dashboard must never be pushed over a real one.
- Bad connection (`badConnection.test.ts`, `unsent.ts`): a device sends only what IT changed. At the first unsent change `save()` keeps what the cloud had (`ssc.base.<id>`, stored on a phone, so closing the app loses nothing);
  `onTop` puts the difference on the cloud's row, and the write only lands when nobody wrote in between (`updated_at`). So never push a whole dashboard yourself and never write `app_state` of an athlete around `save()`. One push at a time,
  what is logged meanwhile goes along together. Every request has a time limit (`supabase.ts`). The athlete sees one line when something waits (`syncNote.ts`, `syncState`); "Log in again" when the login ran out: then nothing is dropped.
- `public/sw.js` opens the app from the phone when a new version isn't completely here within 3 seconds; a new version never reloads the training page while it is open (`main.tsx`).
- Coach/nutritionist devices keep athlete dashboards and builder programs **in
  memory** (cloud is the truth); localStorage only buffers unsent edits. Don't
  reintroduce bulk localStorage caching on the coach side (~5 MB quota).
- Opening the console asks the cloud for the moments (`updated_at`) first; rows that didn't change come from IndexedDB on that computer (`rowCache.ts`:
  one account, wiped at sign-out, exact same moment or it isn't used). Measured: 6 s became 0.5 s. To LOOK at the coach's row `lookAtCoachRow`; before a write always the cloud.
- Logs are keyed by exercise POSITION (`"0_1"`); the day a date was logged against
  is frozen in `loggedDays`. Session options: A (planned, no prefix), B (the day's
  Option B, `"B0_1"`), P (the week's pain alternative, `"P0_1"`), per date in
  `sessionChoice`. Use the set's own `key`, never rebuild it.
- `setReps()` (reps done, else the prescription) feeds every RM / PR / e1RM /
  volume number.
- One-time athlete popups: `NOTICES` in `src/app/athlete/wireDashboard.ts`; the
  matching one-time push per coach account: `BROADCASTS` in
  `src/lib/auth/coachAuth.ts`. Always show Noa the text first.
- Scheduled pushes: texts and rules in `supabase/functions/daily-notifications/pushes.ts` (playful, English, never
  guilt; quiet after three missed sessions), tested by `src/lib/push/pushes.test.ts`. It repeats the streak rules of
  `lib/calc/streak.ts`: change both. The repo is public: never write a secret in it, also not in a README.
- The 1 on the app's icon: never a count, only for what can't wait (`cantWait`, `lib/push/badge.ts`); while the app is closed
  `public/sw.js` sets it, by the tag and text of the push.
- Gyms: machine / cable / dumbbell work is tracked per gym (`lib/program/gyms.ts`);
  barbell work never. Placeholders stay generic ("Gym name", "City").
- Builder RPE helper: `lib/calc/rpeChart.ts` (Noa's chart, ±4%, rounded to 2.5).
- Everything that makes training heavier (Progress button, "+ Week", copy, deload, RPE per
  week) goes through `src/app/coach/progression.ts` (pure, tested): RPE stops at 10, loads
  round to 2.5, ranges stay ranges, an AMRAP's `value` is a LOAD, logged days are skipped.
- Exercise names go through `lib/program/exerciseNames.ts`: stored in CAPS, compared with
  `nameKey` / `sameExercise` (never `===`), shown with `exName`; what a coach types is resolved
  with `resolveName`, so one exercise never ends up under two spellings.
- The coach's `app_state` row holds every program: write it only through `writeCoachRow`
  (`coachProgramSync.ts`), which queues the writes so two never undo each other.
- Bodyweight: the page (`src/app/athlete/weight/`) shows and corrects every weigh-in; write only with
  `logBodyweight` / `saveWeighIn` / `removeWeighIn` (a removed day leaves a tombstone in `bwRemoved`). The graph has the rhythm of the training: this week /
  this block / from start (`periodDays`, `firstPeriod` in `lib/nutrition/weight.ts`), the same for athlete, Home and coach.
- A day with a weigh-in is closed ("Completed"): it only opens again with Edit Weigh-In. Closed = there is an entry in `bwEntries`, no field of its own. Today's weigh-in is one
  component everywhere, `WeighCard` (+ `WeighSheet`) in `WeightView.tsx`; on Home it is mounted in `#bwToday` (`mountWeighIn`).
- Finishing a session with open RPEs: `rateAsPlanned` fills in the coach's RPE (a range = its middle), only
  where the athlete rated nothing.
- Day streak: the rules are in `lib/calc/streak.ts` (pure, tested), worked out from the logs and never stored. Half a
  session counts, a started one never breaks it, two days to log late, one missed session per two weeks forgiven.
- Look of the athlete app: `src/app/athlete/appearance.ts` (light / dark / automatic + one accent colour each,
  `data-mode` / `data-accent` on `<html>`), colours in `look.css`, `color.css`, `accents.css`. Blue is the
  default and is marked as such.
- Bottom menu: one component for Training and Nutrition (`NavBar.tsx`; small only while the page really runs, by speed: `navFollow.ts`; the coach's phone bar: `shrinkOnScroll`); Training has Home, Training, Progress, Weight (block notes open from the block's name
  at the top and from the tile on Home); a pill that floats over the page (`--nav-h` high, `--nav-b` above the edge): `.n-stage .n-view` keeps room for it at the end. So does `.n-dock` (fixed buttons at the end of a page: Finish session, the shop order). In v152 and v153 that was forgotten and nobody could finish a session: after a change to the menu, tap every fixed button.
- Height of the athlete app: always `--app-h`, never `100vh`. An installed Android app counts the phone's own bar with buttons in `100vh`, so the menu was behind it: there `seenHeight.ts` gives the height that is seen (`html.droid`). An iPhone keeps `100vh`.
- Motion lives in `motion.ts`: call `pageOut` right before another page is shown and `screenIn` after it; rows of choices
  (`.n-seg`, `.n-days`) glide by themselves. Behind every popup the page is slightly blurred (`::before` of `.n-shade` / `.cc-modal-scrim`). Only transform / opacity, nothing with reduced motion.
- The coach console has the same motion: one observer in `src/app/coach/coachMotion.ts` + `coach-motion.css` (pages, weeks, chosen buttons, windows).
  A new page (`.cc-page`), row (`ROWS`) or window (`.cc-modal-scrim`) gets it by its class; don't animate them one by one. What is chosen in a row lies on `::before`.
- Numbers in the training log (RPE, reps, session RPE, pain) are chosen on one ruler: `slider.ts`; the range for reps follows from the
  prescription (`repsSpan`). A single set marked "Not done" = 0 reps without a load: always ask `setLogged` / `setNotDone`
  (`program.ts`, repeated in `pushes.ts`), so it is settled but never counts for the week, streak or volume.
- Photos of "Today's session" (`sessionPhoto.ts`): another one at every visit. A photo is only shown once it is here
  completely (the next one is fetched ahead; until then `.n-hero.wait`), never as a CSS background from the network. The repo is public: only pictures in which every face
  is already unrecognisable in the file itself, by one light even blur (Noa wants no blurred patches), without metadata. One exception: `public/assets/greeting/2027.webp`, the team in the new year popup, sharp because all four agreed.
- Meet names are the official ones: never translate or shorten them (`lib/data/meets.ts`).
- Training page: what it looks like in `trainPage.ts` + `train.css`, everything that saves in `wireTraining.ts`. Spacing of every athlete page (4, 8, 12, 16, 24, 32) in `rhythm.css`, only under `html.athlete` (docs/TRAIN-V2.md): a new page follows it, never a bar per exercise (Noa).
- Socials (docs/SOCIALS.md, 0036): a logged set with a video, for athletes of the strength coaches, one emoji per person, and for those coaches in the console (`SocialView.tsx`: post a message, a set or a video, take down anything); an athlete posts only a set with a video, a short message may go along. The number in the menu: `social_news`. Posts go after 20 days (`tidy`). Only through the `social_*` functions; a video is always made smaller on the phone first (`lib/social/video.ts`), never the original, and never plays or loads by itself.
- Two languages in the athlete app (docs/TAAL.md): every text an athlete sees goes through `T()` with one line in `lib/nl.ts`; what is stored stays English and is translated where it is shown. `i18n.test.ts` guards it. The console stays English.
- Roles: only the SQL editor can make a coach / nutritionist (migration 0020).
- The coach console is a lazy chunk (`App.tsx`); `public/sw.js` stores the page together
  with its JS/CSS, so an update lands whole or not at all.
- The coach's program is ONE page (viewer + builder): `src/app/coach/ProgramPage.tsx` (opens on
  the running week, one week at a time; saving, undo, publishing), `ProgramWeek.tsx` (week/day/exercise, edited in place),
  `ProgramModals.tsx`. What an edit does lives in `programOps.ts` as pure, tested
  functions; what is shown (sync status, logged numbers) in `programView.ts`. Always
  publish through `toApp`, so the week's pain alternative goes along. `readOnly` = the
  nutritionist.


- The coach console on a phone (docs/coach-mobiel.md): same console, other layout under 860 px (`usePhone`,
  `coach-phone.css`; change the line in both). `/coach` has its own page (`coach.html`), icon and manifest. No
  dragging on a phone except `OrderList.tsx` (the order of a session): whatever drags needs a button too. On Program only the weeks
  and days sit above the training, the rest is behind one button. Private notes / to-dos / archived athletes go through
  `coachPrivate.ts` (table `coach_private`, 0026), never through `app_state`: other coaches can read that.
- "Externals" (what plays outside training) took the place of the slider check-in: `lib/program/externals.ts` (one report per week,
  no topics = all normal), athlete `externalsSheet.ts` ("Weekly check-in", on Home under today's session, above it with "Due …" in the last three days of the athlete's training week: `checkinDue`), coach `ExternalsView.tsx`. Sending also sets `checkin.weekStart/submitted`
  (adherence, reminder push). It never changes a program. Coaches without Nutrition get averages of sleep, stress and recovery only
  through `nutri_recovery` (0027); what the daily check-in asks is not asked twice (`setCovered`).
- The console opens on Today (`TodayView.tsx`, first tab; phone: first in the bar, Competing moved to More): what asks something of the coach, to check off.
  The rules are in `today.ts` (pure, tested): week 4, two sessions missed, pain from 5. Keep it short: an empty part is not shown, no part for things that need nothing. Messages, check-ins, pain,
  missed sessions and weeks are of the coach's own + shared athletes; shop orders of everyone go to the head coach only. What is only "seen" by the coach is a tick in `coach_private` (`ticked`; a minus, from v150, = taken back).
  "Clear all" on All takes everything, the heavy week beside it too. Every item can be filtered (topic, athlete), put in order of time (`byDay`) and cleared; clearing is really done after 8 seconds or on leaving the page (`useClear`), so all of it can be undone: a new kind of item needs a `clears`.
- What Today shows is made in `todayItems.tsx` (`KINDS`, `todayItems`); records of squat, bench and deadlift by `newRecords` in `today.ts`, with the rules of
  `deriveRecords`. What an athlete does while a coach works at a computer also comes as a small card (`LiveNotes.tsx`, rules in `news.ts`, tested): never on a
  phone, never what was already there, off in the account menu (`ssc.coach.notes`, per computer).
- Reading other coaches' athletes needs 0017 in the database. Without it `teamRead` says so (`TeamWarn`, on Today and Shop): never show it as "no orders".
- Who is on a coach's list: `src/app/coach/roster.tsx`. Archive (`disabled` in `coach_private`) = off that coach's list, nothing of the athlete changes, and the
  console no longer reads them unless they did something since (`archivedSince`); only found under Clients, Archive. So an owned athlete can be NOT loaded: check `isLoaded` before
  writing or backing up. Move = `app_move_athlete_to` (0030): the program goes along on the server; when both coaches have one, the coach chooses (`app_move_look`), never by the latest change: `repairProgramsFromPublished` changes copies by itself. `coachId` in `coach_private` is a leftover from before (`onlyHere`): such an athlete is off this coach's pages (`isMine`), and a line under Clients offers the real move.
- Team is part of Today (`TeamBoard.tsx`, for every coach, the nutritionist as a group of who she follows). Exercises has no tab: "Exercise list" in the account menu.
- Photos of coaches: `lib/data/staffPhotos.ts` (`app_shared` `staffPhotos`, also on the athlete's "Your coach"). Lists several coaches change go through `changeShared`.
- Shop orders: `shopOrders` in the athlete's row (`ordersOf`), handled = its moment in `app_shared` `ordersDone` (`setOrderDone`): the head coach can't write in another coach's athletes. No names in there, athletes can read it.
- Other coaches' athletes are read by `hydrateAthletesReadonly`: first the moments, then only the changed rows, four at a time. Without a row (`isLoaded`) someone is unknown, never 0%.
- A browser can reinstall the same `sw.js` at every visit (seen in a Chrome that ran for weeks): `registerSw.ts` reloads only when the stored page is another build (`sameBuild`), and
  `addRoutes` in `sw.js` lets pages come from the network without waiting for the worker. Loading steps of the console are all time-capped; nobody waits for other coaches' athletes.
- The console holds ~50 dashboards of ~300 kB: to LOOK at one use `viewDashboard` / `viewProgram` / `plannedWeeks` (unpacked once, the same object until
  something changes, frozen in dev and tests), to CHANGE one `getDashboard` / `loadProgram` (a copy of its own). Never `getDashboard` in a render of the coach.
- A session is `finished` only when nothing is left to log (`openWork`); one that locked by itself with open sets is `confirmed`, not finished, and
  shows "12 of 16 sets" (`partLogged`). The streak keeps its own rule (half counts).
- The coach console is light / dark / automatic too: same `appearance.ts` (`keepLook(true)`, own key `ssc.look.coach`, first paint in `coach.html`). In `coach.css`
  never `#fff` or `--navy` as a background: `--card`, `--strong` + `--on-strong`, `--head`, `--on-good`.
- supabase-js does not throw: a failed read or save comes back as `error`. Always check it.

## Nutrition module (docs/nutrition/)
- A module next to Training, for athletes (`src/app/athlete/nutrition/`) and coaches
  (`src/app/coach/nutrition/`), both lazy chunks; logic in `src/lib/nutrition/` (no UI, tested).
  Rights: `app_profiles.training` / `tracking` / `nutrition_coach` / `admin`, enforced by RLS
  (migrations 0021–0025, 0029, 0031–0034). Without them in the database the app shows nothing of it.
- `tracking` = the athlete has the module; only the head coach switches it (Access page). `nutrition` is
  something else: the athlete is with the nutritionist (0018). Never use the one for the other.
- Who changes an athlete's nutrition (0029, `nutri_can_change`): a strength coach with the Nutrition right, until the athlete is given to the nutritionist
  (`nutrition`); then only the nutritionist, also not the head coach. Everyone else reads along and can leave a coach note (`asks`). In the console `v.by` says whose
  it is: every new button that changes something hides with it. Given and taken back in `Lead` (athlete's page) or on Access.
- The nutritionist has one console: the Nutrition module with the training to read beside it (`NutritionConsole.tsx`, `cn-views`). A strength coach gets the short form of `PlanEditor`.
- First testers since v143. For everyone else the app must look as if Nutrition doesn't exist.
- Weigh-ins stay in `bwEntries`: never store weight in a `nutri_*` table.
- One product, many barcodes (can, bottle, Christmas edition): `barcode` + `other_barcodes` (0022);
  use `codesOf` / `withCodes`, never compare `barcode` alone. Different flavours or recipes stay apart.
- The big product list (0033, `nutri_catalog`, about 100,000 products from the nutritionist's sheet) never goes to a phone: `Catalog` (`catalog.ts`) asks the database for one barcode or the 25 best hits, and keeps
  only what was picked (`foods.get` finds it, `foods.list` doesn't have it). Our own `nutri_foods` always win. The sheet goes in under Food database, Big product list (`CatalogImport.tsx`, `xlsx.ts`): never through Import, that list is on every
  phone. Which barcodes are one product is decided in `catalogMerge.ts` (tested: cola, zero, Nutella): same brand, same name AND near values; in doubt they stay apart. Never put the sheet in the repo.
- A scanned barcode that is in no list is asked at Open Food Facts (`lookup.ts`, one barcode at a time, nothing about the athlete), shown as such, and saved in the big list for everyone by `nutri_catalog_learn`
  (0034: an athlete can only add an unknown barcode, never change one). Such a row has `hash` = `looked-up`, is never verified, and an update from the sheet leaves it alone (`catalogDiff`). Missing or impossible values only fill in the form.
  Kept apart until a coach checks it (Food database, "Scanned, to check"): only a scan gives it, never a search (`Catalog.find`). Save and Verify makes it a product of our own; `SharedFoods.get` then shows ours under the old id.
- Two kinds of plan: `nutri_plans` = daily targets, `nutri_meal_plans` = the versions with meals (0023).
  Logging a plan meal makes ordinary diary lines with `plan_meal`; never copy plans into recipes.
- Check-ins, endurance and sweat tests: only a coach switches them on (`checkin_on`, enforced by the
  database). Evening weight is a check-in answer, the one exception to the `bwEntries` rule.
- What the coach advises (RPE carbs, hydration, fiber, supplements, which check-in questions) is per
  athlete in `nutri_settings.coach` (0024), only written through `nutri_set_coach`; nothing built in,
  empty = not shown. Template options: `meals[].options`, the meal itself is option 1 (`optionsOf`).
- An athlete's own goal (`goal.ts`, `GoalSheet.tsx`) is in their own settings (`goals`, `waterGoal`) and becomes a plan with an `own-` id through `withOwnGoals`, so bars
  and averages follow by themselves. A coach's plan always wins; with one, or when the nutritionist follows the athlete (`followed`), it is locked (`goalLocked`).
- Food goes in with one button, Log Food (`AddFood.tsx`); the athlete always chooses the meal (`WhichMeal`). Breakfast, lunch and dinner are always in the diary, a snack (`isSnack`) only
  with something in it. Own foods and saved meals are changed there too (Favourites, Recipes), not on the Recipes page. The water options open by holding the dots.
- How much (`AmountSheet`): counted in this order: the serving on the pack, by weight (100 g), and only when asked for an average ("Estimate": spoon, glass 200, large glass 250), on the ruler of Training (`CountRuler.tsx`), which is not even: `count.ts` (1 to 5 has half of it). What is logged is always the weight; a measure goes along in the
  line's own `serving_size` / `serving_label` (`measureIn`). Averages per kind of food in `measures.ts`. What was eaten before is added again with the values of today: `n.now`, never the old copy.
- "Values not right?" (0035, `reports.ts`): an athlete's suggestion changes nothing until a coach saves it (Food database, Reported). Only through the three functions; a product of the big list becomes ours then.
- Verified product: `isVerified` / `withVerified` (`foods.ts`), written in `source` ("…, checked against the label"). Only a coach switches it, in the product; nothing sets it by itself.
- Library recipes (`nutri_library`) are the coaches'; an athlete's own stay in `nutri_recipes`.
- For athletes with `tracking` the app never turns with the phone (the others still get the rotate prompt): `src/app/athlete/upright.ts` turns the page back. Code that
  measures the screen uses `appPoint` / `appRect`; CSS uses `--app-h`, `--sat`, `--sab`, not `env()`/`dvh`.
- The nutritionist's two lists (live since v155, points and choices in `docs/nutrition/LIJSTEN-DEC.md`): search in Dutch through `foodWords.ts` (`matches`, `searchFoods`); a new product with a Dutch
  name = one line there. "Save and Verify" = `nutri_verify_food` (0031): the same row, no copy. Guidelines: every block has `hide`, minimum / maximum rows have `is` (`GUIDE`); old fields go through `folded`.
- Saved is not published: what a coach changes for an athlete (targets, templates, guidelines, check-ins) is a draft in `nutri_drafts` (0032, the athlete can't read it), one row per thing, until Publish
  (`drafts.ts`, pure and tested; `publish` in `coach.ts`; `PublishBar`). In the console `v.person` = with my drafts, `v.live` / `v.data` = what the athlete has: numbers and flags always use the live one. A new kind of change needs an `item` there.
  Messages, products and recipes are live at once. One push per Publish.
- Check-in: an answer that stands out asks what plays a part, in the boxes of the weekly check-in of Training (`needsWhy`, `whyText` / `whyParts`, stored as one line in `why_…`; stress, hunger and cravings on the
  high side). "Nutrition check-in" (once a week): `weekly.ts`, the day in `coach.checkin.day`, what was sent in the athlete's `settings.weeks`. It is NOT the weekly check-in of Training (Externals) and never touches it.
- Recap (coach, `RecapPage.tsx`; the rules in `recap.ts`, pure and tested): the week of an athlete in the look of the program page (same classes, `cc-prog cn-recap`), only reads. One colour = how far from the target:
  15% (`RANGE`, what the athlete sees), 30%, more; today and half logged days never get one. Plan = `PlanWindow.tsx`, what the athlete has now (`v.live`), never a draft. File names that only differ in a capital don't work on a Mac.
- Menu: Diary, Check-in, plus (= Log Food, `act` in `NavBar`), Mealplan, Trends; Recipes is a page behind the diary, opened under the meals. Deleting all data is no button (Noa); who asks for it gets it by hand.
- Spacing in the athlete app: sides 22, cards 16 apart, a new group 24 (Nutrition) or 24 / 36 (Training), everything you tap at least 44 high (only the seven days of the strip are narrower).
- Weight across a gap: `trendSeries` marks those days `est`, always drawn dotted; never a weigh-in, never outside the first and last one.
- Sheets and the phone's keyboard: `keyboard.ts` (`html.kb`); every sheet with a field gets it through `Sheet`.
- The Dutch manual for coaches is `src/app/coach/nutrition/manual.ts` (page + PDF in `public/manual/`). A change in Nutrition that a coach or athlete sees: change the text there and run `npm run manual`.
- Scanner: the camera's picture already follows the phone, so `html.turned .nu-cam video` turns it back; `decode.ts`
  reads a square in every direction (a can's code stands up).
- Diary lines keep a copy of the food's values; calories come from the label, never from 4/4/9.
- Local test version with its own database and fictional accounts: `npm run sandbox` (5174),
  `sandbox:reset` (fresh data), `sandbox:pwa` (built app, 5175). Never real names in `sandbox/`.

## Testing
`npx vitest run` (node env). Tests that `save()` need a stub `window`
(`setTimeout`, `addEventListener`) and an in-memory `localStorage`; see
`src/lib/data/gyms.test.ts`.
