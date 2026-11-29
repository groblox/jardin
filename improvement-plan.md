# Jardin — review and improvement plan

*2026-11-09 · companion to `handoff.md` (which stays the reference for how things work)*

## How this was reviewed

- Read the client store, app shell, Today, Beds, Plan, Journal, Water and Health views, the core
  scheduling / agenda code, and the server entry point. **Not read line by line:** `SiteView.tsx`
  (1,747 lines), the site panels, sky photos, photo measurement, seed starting, and the server's
  weather / Pushover / survey / LiDAR modules — those were exercised in the browser and searched
  for specific patterns only.
- Walked every tab in a browser at desktop width (1400 px), phone width (390 px) and in dark mode,
  using a **copy** of your garden in a separate data folder with no Home Assistant or Pushover
  credentials (demo mode), so nothing here touched real valves, notifications or `data/garden.json`.
- Effort labels below: **S** = an hour or two · **M** = half a day to a day · **L** = several days.

---

## 1. Fixed during the review

All of these are in the source now; `npm run typecheck` is clean and `npm test` passes
(142 tests in 19 files). A production build compiles (checked into a temp folder — `dist/` itself
was **not** rebuilt, see §2).

| # | Problem | Fix | Where |
|---|---|---|---|
| 1 | A request with a malformed path (`//`, or a broken `%` escape) threw outside any handler and **took the whole server down**, valve shut-off timers included. | Requests are parsed inside a guard: 400 for bad input, 500 for anything unexpected, process keeps running. Regression test added. | `server/index.ts`, `tests/server-sync.test.ts` |
| 2 | If the garden failed to load at start-up (server error, bad response), the app carried on with the **sample garden as the working copy** — one edit away from autosaving it over the real one. | Start-up now stops on a "Couldn’t load your garden" screen with *Try again*. Nothing is saved until a garden has actually loaded. | `src/ui/store.tsx`, `src/ui/App.tsx` |
| 3 | A slow or unreachable server was treated the same as "no server": the app silently switched to browser-only mode. | The health probe is three-state (server / static / down), retries once with a longer timeout, and shows "Can’t reach the Jardin server" with an explicit *Open without the server* escape hatch. A real static host still opens in browser-only mode. | `src/ui/api.ts`, `src/ui/store.tsx`, `src/ui/App.tsx` |
| 4 | Beds and Plan opened on an **empty 2026 season** while the whole plan is in 2027 (your first frost is Nov 23, so the planning year is still 2026). Empty beds also snapped the picker back to 2026. | New `seasonToShow`: this year if it has plantings, otherwise the nearest later season that does — first for the bed, then for the garden. 4 tests. | `src/core/succession.ts`, `BedsView.tsx`, `PlanView.tsx` |
| 5 | A season picked by hand in Beds was thrown away when switching beds. | A hand-picked season sticks while moving between beds. | `BedsView.tsx` |
| 6 | Today / "Coming up" ignored next season’s jobs that fall before this year’s first frost (e.g. seed starting for a 2027 plan). | The agenda looks at every season that can have work now (`agendaSeasons`). Test added. | `src/core/today.ts`, `tests/round3.test.ts` |
| 7 | *Dismiss* on a Today item was forgotten on a tab switch or reload. | Dismissals are kept per day in the browser (`jardin.dismissed`). | `TodayView.tsx` |
| 8 | The soil-test form kept its half-typed values when switching to another bed. | The bed panel is re-created per bed. | `BedsView.tsx` |
| 9 | Quick log used the browser’s date, not the garden’s date. | Uses the site’s "today". | `TodayView.tsx` |
| 10 | The Plan timeline’s harvest bar ran a week longer than the harvest window in the task list and the "Ready" column (it included the week for clearing the square). | Bar ends with the last picking. | `PlanView.tsx` |
| 11 | Settings → sensors: "Dry below" showed `0` when no threshold was set. | Blank when unset; the field has a proper accessible name. | `src/ui/sensors.tsx` |
| 12 | Health and Water showed "Loading weather…" forever when the weather request failed. | Both show the error with *Try again* (as Weather and Today already did). | `HealthView.tsx`, `WaterView.tsx` |

---

## 2. Needs a decision from you (nothing was changed here)

*Update 2026-11-10: items 1 and 2 are resolved. The server on 8806 was restarted on current code (`/api/health` lists every feature in `SERVER_FEATURES`, sign-in is on, `data/backups/` is filling), and `dist/` has been rebuilt after each wave since. Item 3 was not re-checked; the dev UI can still be pointed at 8806 with `JARDIN_API`.*

1. **The server on port 8806 is running old code against your real data.** It answers
   `/api/health` but returns 404 for `/api/garden/version`, so it predates the save-conflict
   detection and the automatic backups described in the handoff (`data/backups/` does not exist),
   and it does not have fix #1. It needs a restart to pick up the current code. I left it alone
   because it is connected to Home Assistant.
2. **`dist/` is from Nov 8.** The UI fixes above only reach the served app after `npm run build`.
   Do the restart and the rebuild together so the page and the server match.
3. **`npm run dev` points at port 8787, where nothing is listening.** With fix #3 the dev page now
   says "Can’t reach the Jardin server" instead of quietly showing the sample garden. In PowerShell,
   start it as `$env:JARDIN_API='http://localhost:8806'; npm run dev`, or run a dev server on 8787
   with a copy of the data.

---

## 3. Plan

### Phase 1 — Safety net (do first)

These protect the garden data and the valves; each is small.

| # | Item | Why | Effort |
|---|---|---|---|
| 1.1 ✅ | **Error boundary around each view** (plus one at the top). A crashed view shows a card with *Reload this page* and the error text; navigation and autosave keep working. | There is none today — any render error blanks the whole app. | S |
| 1.2 ✅ | **Undo instead of confirm.** After deleting a building, tree, bed, planting, journal entry or seed packet, show a toast: "Deleted *house* · **Undo**". Keep `confirm()` only for whole-garden replacement. Show the undo button on phones. | Deleting a selected building or tree on the Site map (Delete / Backspace) has no confirmation — the handoff records the house outline, a tree and four beds vanishing this way on Nov 6. Undo/redo already exists, but the buttons are hidden below 420 px while dialogs still say "Undo with Ctrl+Z". | M |
| 1.3 ✅ | **Server ↔ page version check.** `/api/health` returns a build id and feature list; the page shows a banner when the server is older than the page ("Restart the Jardin server"). | Would have flagged §2.1 immediately. | S |
| 1.4 ✅ | **One server per data folder.** Lock file with pid and port; a second server refuses to start and says which one holds the lock. | Two servers on one `DATA_DIR` overwrite each other and can both drive valves (handoff §10). | S |
| 1.5 ✅ | **Saves must say what they are based on.** `PUT /api/garden` without `X-Jardin-Base` (or an explicit overwrite header) is currently accepted unconditionally; answer 428 instead. | Closes the last path around conflict detection (old tabs, scripts). | S |
| 1.6 ✅ | **Browser-only mode: don’t drop a garden that won’t parse.** Keep the unreadable text under a dated key and show the start-up error screen, rather than falling back to the sample garden. | Same class of bug as fix #2, for the static build. | S |
| 1.7 ✅ | **Access control for the standalone server.** Bind to `127.0.0.1` by default; a `JARDIN_TOKEN` for use on the LAN. | Anyone on the network can currently open valves and replace the garden (handoff §9.2). | M |

### Phase 2 — Today, all year round

Today is the page that gets opened most, and in November it is nearly empty ("All caught up").

| # | Item | Effort |
|---|---|---|
| 2.1 ✅ | **"Next in the plan" card** when nothing is due within 14 days: the next three jobs with a countdown ("Start tomato seeds · Jan 12 · in 9 weeks"), linking to Plan. | S |
| 2.2 ✅ | **Season strip**: days to first / last frost, and plan coverage ("2027: 18 plantings in 1 of 6 beds — plan the other five"). | S |
| 2.3 ✅ | **Sensors card**: an unavailable sensor reads "No reading since 2:10 pm" with a link to Settings instead of "— —"; flag readings older than a few hours as stale. | S |
| 2.4 ✅ | **Done / Snooze / Not this year** in place of plain Dismiss, stored with the garden on the server so phone, desktop and the daily digest agree (dismissals are per browser today, and the digest does not know about them). | M |
| 2.5 ✅ | **Quick log defaults by season**: default to "Note" outside harvest season, remember the last type used (Journal too — it defaults to "Harvest" in November). | S |
| 2.6 ✅ | **Notifications that open the right page.** Put the tab, bed and season in the URL so a Pushover / HA message can link to "Water · orig 1". No links are sent today. | M |

### Phase 3 — Planning (Beds and Plan)

| # | Item | Effort |
|---|---|---|
| 3.1 ✅ | **Start next season from this one**: copy a bed’s plan forward, flagging squares that would repeat a crop family (the rotation check already exists). There is no copy today, so every season is redrawn by hand. | M |
| 3.2 ✅ | **Quieter Beds page** — folded into 9.4. | — |
| 3.3 ✅ | **Empty-bed helper** — built as the fuller **Auto-fill** (2026-11-09, see the progress log): pick crops, Claude sizes them, the placer fills the empty squares, suggestions fill the rest. | M–L |
| 3.4 ✅ | **Timeline range fits the plan**: the chart spans last frost − 84 days to first frost + 45, while tasks span − 150 to + 120 days, so early seed starting and fall / winter crops clip at the edges. Also draw the "today" line from the garden’s date. | S |
| 3.5 ✅ | **Empty season on Plan**: if this season is empty but another has plantings, say so and link to it. | S |
| 3.6 ✅ | **Calendar export** of the task list (`.ics`), or a Home Assistant calendar. | M |
| 3.7 ✅ | **Bulk actions for multi-square plantings**: marking *Planted today*, *Pulled today*, changing dates, or removing a crop planted across N squares in a bed currently acts on only 1 square at a time. Offer "this square" vs. "all N squares of this sowing" in `PlantMenu` and `PlantingPanel`. | S–M |
| 3.8 ✅ | **Editable counts for suggested & fall crops in Auto-fill**: only user-picked crops have a `NumberInput` on the Review screen; allow tuning suggested and fall crop counts before adding to the plan. | S |
| 3.9 ✅ | **Early-spring cool crops before summer plantings in Auto-fill**: optionally slot fast spring crops (radish, spinach, baby greens) into squares that sit empty until warm-season crops go in after last frost. | M |
| 3.10 ✅ | **Succession badge & tooltip on the bed grid**: show the full season crop sequence in a multi-planting square’s tooltip and let clicking `.sq-multi` jump the date scrubber to the next crop in that square. | S |
| 3.11 ✅ | **Interactive Gantt rows & "Plant now" chips on Plan**: click a Gantt crop bar to open that bed/planting in Beds; click a "Plant now" chip to open Beds with that crop ready to paint. The chips belong to the `Plant now` card reworked in 9.5 — build them once. | S |
| 3.12 ✅ | **Edit existing Seed Box packets**: allow editing a seed packet’s variety name or year in place instead of deleting and re-adding it. | S |

### Phase 4 — Site & sun

| # | Item | Effort |
|---|---|---|
| 4.1 ✅ | **Map labels**: bed names overlap when beds sit close together ("orig 2" / "orig 3", at both desktop and phone width), and tree height labels near the edge of the map are clipped. Nudge labels apart, hide the less important ones at low zoom, keep them inside the viewport. | M |
| 4.2 ✅ | **Beds step**: list each bed with its sun hours, click to select (`BedsStep` in `SiteView.tsx`). | S |
| 4.3 | **Tap-to-trace on a real phone** has never been verified (handoff). Test on a device and fix what comes up. | M |
| 4.4 ✅ | Sky-photo edits trigger two full sun recomputes (`siteKey` in `store.tsx` includes `skyPhotos`). | S |

### Phase 5 — Water and Health

| # | Item | Effort |
|---|---|---|
| 5.1 ✅ | **Manual watering without weather**: when the forecast can’t be loaded the whole bed panel is replaced by the error, including *Water now* / *Stop now*. Keep the Control card usable. Build with 5.2 and 9.6: all three rework the same `Control` card. | S |
| 5.2 ✅ | **Confirm switching a bed to Automatic** with a one-line summary of what it will do (window, max run, rain skip), and guard when no valve is linked. It is a plain dropdown today and it opens a real valve. (With 5.1 and 9.6.) | S |
| 5.3 ✅ | **Number fields that enforce their limits**: the plain variant of `NumberInput` ignores `min` / `max`, so a flow of 0 can be entered (the water model guards against it, the page then shows blanks). Use the commit-on-blur / clamped variant everywhere. | S |
| 5.4 ✅ | **One sensor poll**: each bed tab and the bed panel poll their sensor every 30 s although the store already reads them (skipped cleanup). | S |
| 5.5 ✅ | **Health out of season**: show what to expect for the planned crops — degree-day thresholds and preventative steps for the crops planned in the upcoming season — instead of a mostly blank page. | M |
| 5.6 ✅ | **Unify "today" around the garden’s timezone**: `TodayView` uses `weather.today`, while `BedsView`, `PlanView`, `Autofill`, `JournalView` and `SeedStart` call `new Date()`. Expose `todayIso` / `todayDate` from the store so every tab agrees. | S |

### Phase 6 — Journal

| # | Item | Effort |
|---|---|---|
| 6.1 ✅ | **Edit an entry** (only add and delete exist). | S–M |
| 6.2 ✅ | Delete with an undo toast — built as part of 1.2. | — |
| 6.3 | Photos on entries (pest identification, harvests). Needs upload storage on the server. | L |

### Phase 7 — Navigation, phone, accessibility

| # | Item | Effort |
|---|---|---|
| 7.1 ✅ | **Bottom bar** — merged into 9.1 (one navigation spec for phone and desktop). | — |
| 7.2 ✅ | **Keep your place when switching tabs.** Views are unmounted on every switch, so the chosen date scrubber, square selection, filters, a half-written journal entry, simulation results and the scroll position are lost. | M |
| 7.3 ✅ | **Settings sections (absorbs 9.8).** One page, 3,756 px tall on a phone (2,651 px on a laptop). Group into Location & frost · Home Assistant · Sensors · Notifications · Claude · Backups & Data, with a jump list. Merge `Garden`, `Property` and `Frost dates` into one `Location & frost` card (810 px today; hand-entered coordinates and the north bearing in a `<details>`, with *Open on Site & sun* for map edits). Make each integration card a `<details>` whose summary is its status (*Home Assistant · connected*, *Linked sensors · N linked*, *Notifications · Pushover · 7:00*, *Claude · signed in*), open by default only when it needs attention or isn’t set up — `Linked sensors` (836 px), `Notifications` (815), `Claude` (340) and `Home Assistant` (332) are where the length is. | M |
| 7.4 ✅ | **Install to the home screen**: web manifest and icons (the server already serves `.webmanifest`); opens full screen from the phone. No offline mode yet. | S |
| 7.5 ✅ | **Accessibility pass**: skip link, arrow-key focus in the bed grid and map tools, check the remaining small touch targets (small text-link buttons are 32 px on touch; the rest are already raised to 36–40 px by the coarse-pointer rules). | S–M |
| 7.6 ✅ | **Theme selector (`System · Light · Dark`)**: `styles.css` and `useThemeVersion()` already support `data-theme="light" | "dark"`, but there is no UI toggle (useful outdoors in bright sun). | S |

### Phase 8 — Code health

| # | Item | Effort |
|---|---|---|
| 8.1 ✅ | **Split the bundle**: one 764 kB chunk (293 kB gzipped). Load Site & sun (LiDAR, sky photos, photo measurement) and `AutofillDialog` on demand (`React.lazy`). | S–M |
| 8.2 | **Break up the two giant views** (`SiteView.tsx` 1,747 lines, `BedsView.tsx` ≈ 1,300) into components and hooks; most of the season / selection bugs above came from state tangled inside them. | M |
| 8.3 | **UI smoke tests**: start-up states, default season, dismiss, error boundary. Everything in §1 was checked by hand in a browser; only the core and server parts have regression tests. | M |
| 8.4 ✅ | **Browser-test logs**: `.playwright-mcp/` in the project folder has grown past 1 MB and already has a sync "Edit conflict" copy. Send that output outside the synced drive. | S |
| 8.5 ✅ | Remaining cleanups from the Nov 6 review: duplicate `toMercator` in `server/lidar.ts`; `stressDays` always equals `irrigationEvents`. | S |

### Phase 9 — Streamlining, decluttering & inviting UI

The reasoning, the measurements and the per-view detail are in §4.

| # | Item | Why | Effort |
|---|---|---|---|
| 9.1 ✅ | **One navigation spec (absorbs 7.1).** Phone bottom bar: `Today · Beds · Plan · Water · Journal · More`, with `Health`, `Site & sun` and `Weather` in the `More` sheet; `Settings` stays on the top-bar gear. Desktop: `Today · Beds · Plan · Water · Journal · Health · Site & sun`. Remove the `Weather` *button* only: the `forecast` page stays, opened by the top-bar chip (shown even before the weather has loaded), Today’s forecast strip and notification links. A dot on `Health` / `More` when Today’s agenda holds a pest or disease item. `Site & sun` moves regardless of setup state. | Phone tabs go from 46 px to 65 px wide, and setup leaves the daily row without a tab that appears and disappears. The desktop row is not crowded, so nothing is hidden there. | M |
| 9.2 ✅ | **`Site & sun` as tabs, not a wizard, once every step is ticked:** plain tabs (no numbers or ✓), no `← Back / Next →` footer, opens on `Sun` or `Beds`. A merged "Sun & Beds explorer" panel waits for 8.2. | Stops treating a returning gardener as a first-time user, for a fraction of the work of a separate explorer mode. | S |
| 9.3 ✅ | **One shade source at a time in Step 2:** when a laser scan is in use, shrink its panel to a status line + toggle (details in a `<details>`) and fold *find from maps* and *draw* into one `<details>`. Leave `LidarPanel` first — it is a one-button USGS download, not a `.laz` upload — and leave `PhotoMeasure` alone. `SkyPhotosPanel` in a `<details>` is optional. | With a scan active the panel is 342 px and pushes the drawing tools below the fold, while traced trees and buildings no longer cast shade. | S |
| 9.4 ✅ | **`BedsView`: grid on the first screen (absorbs 3.2).** Remove `scrub-help`; keep the `grid-hint` slot at one fixed height (one muted line + `?` when idle); condense `.sfg-key` to one line with a compass badge; label the squares `A–H` / `1–4`; `⌫ Eraser` and `Start as` inline in the palette header, and on a phone drop the `Plants` heading. | Targets: the whole grid visible at 1400 × 900 (it ends 10 px below the fold today); the first two rows visible at 390 × 844 (the grid starts at 925 px today). Toasts already say "B3" with nothing on the grid to show where that is. | S–M |
| 9.5 ✅ | **Collapsible `PlanView`:** every section a collapsible card with a one-line summary, open state remembered; `Timeline` and `Tasks` open by default; `Tasks` opens the first month with open work and the next, the rest collapsed with counts; `Harvest {year}` stays on Plan, collapsed (link to the Journal only for seasons it can show); `Plant now` only for a season today’s sowings belong to, with chips that open `Beds` (shared with 3.11); everything opens for printing. | The page is 12,303 px on a phone and 6,848 px on a laptop; `Tasks`, `Seeds & plants` and `Seed starting` are four-fifths of it. | M |
| 9.6 ✅ | **`WaterView`, phone only: `Control` straight after the bed summary.** Charts, log and `Mode` stay as they are. Build with 5.1 and 5.2 (same card). | On a phone `Control` starts 1,179 px down a 1,613 px page; on a laptop it is already top-right. | S |
| 9.7 ✅ | **Calm `TodayView`:** delete the `all-done` card (the hero already says "All caught up"); fold `FrostCheck` and its result message into `SeasonStrip` (first-run only); make `Quick note` a single input line until focused. | Says each thing once and keeps `Today` on today’s tasks. | S |
| 9.8 ✅ | Merged into **7.3**. | — | — |
| 9.9 ✅ | **Warm botanical visual polish (`styles.css`), last:** a bundled serif display font for page titles and the Today hero (one `.woff2` in the build, no CDN), weather/season-tinted `.today-hero`, timber frame on `.sfg`, softer card elevation, task check-off transition. | Makes Jardin feel like a garden companion rather than a technical spreadsheet; judged best on the decluttered layout. | M |

Still open from the handoff roadmap (§9.2) and unchanged by this review: running against the real
Home Assistant end to end, building the Docker image and the add-on, a metric units toggle,
validating the sun model against an illuminance sensor, per-crop watering zones.

---

## 4. Streamlining, decluttering & making the UI more inviting

Jardin has grown a rich set of capabilities (3D shade ray-casting, LiDAR point-cloud ingestion, 360° sky photos, photo height trigonometry, FAO-56 water balance, degree-day pest models, Claude auto-fill), but **every capability currently competes for first-class screen space on every visit**. A careful pass separating **one-time setup**, **seasonal planning**, and **daily/weekly gardening** can make the app feel much calmer, lighter, and more inviting without losing any power.

*Revised 2026-11-10: every claim in this section was re-checked against the source and measured in the running app (port 8806, the 2027 plan) at 390 × 844 (phone) and 1400 × 900 (laptop). Pixel figures below come from that pass. The subsections are unnumbered on purpose — "4.1"–"4.4" are Phase 4 item ids. The backlog for this section is **Phase 9 in §3**.*

### Usage cadence — what belongs front-and-centre vs. tucked away

| Cadence | What the gardener is doing | Surfaces that belong here | What’s off today |
|---|---|---|---|
| **1. Initial setup** *(Day 1, then rarely)* | Locate the yard, trace the lot, import/draw trees & buildings, check heights, calibrate sensors/valves, connect Home Assistant / Pushover / Claude. | `SiteView` Steps 1–3 (`Your yard`, `Trees & buildings`, `Heights`), `LidarPanel`, `SurveyPanel`, `PhotoMeasure`, `SkyPhotosPanel`; `SettingsView`; `WaterView` (`Sensor, valve & system`); `BedsView` (`Bed details` dimensions). | **Too prominent.** `Site & sun` stays as Tab #2 forever and always opens with its 5-step stepper (`1 Your yard … 5 Beds`) and `← Back / Next →` footer — 113 px of wizard chrome even when every step is ticked. In Step 2 all three ways of adding trees & buildings (laser scan, map import, drawing) stay expanded after one has been chosen. `SettingsView` is 3,756 px tall on a phone, most of it integration cards that are set once. |
| **2. Seasonal planning** *(2–3× a year: winter/spring & late summer)* | Place new beds in sunny spots, paint the square-foot grid or run `Auto-fill`, check crop rotation, review the season timeline, order seeds, test against a past year. | `SiteView` Step 5 (`Beds` placement & sun map), `BedsView` (palette, grid, `Auto-fill`, `BedSeasonStrip`, `ChecksCard`, `Soil` test), `PlanView` (`Timeline`, `Seeds & plants`, `Seed starting`, `SimulatePanel`). | **Too long.** `PlanView` stacks **8 cards** (`Timeline`, `Growing now`, `Seed starting`, `Seeds & plants` + `Seed box`, every month of `Tasks`, `Test the plan against a past year`, plus `Plant now` and `Harvest {year}`): 12,303 px on a phone, 6,848 px on a laptop. `BedsView` keeps 4 blocks of instructional prose (`scrub-help`, `scrub-legend`, `grid-hint`, `sfg-key` + compass advice) permanently around the grid. |
| **3. Daily & weekly gardening** *(Several times a week, often on a phone in the yard)* | Check what needs doing today, water a dry bed or log hand watering, mark sowings/transplants done, log harvests and notes, check frost/rain or pest risk. | `TodayView` (hero, agenda, `BedCards`, `QuickLog`), `WaterView` (`Control`, soil moisture status), `HealthView` (active pest/disease alerts), `JournalView` (harvests & notes), `ForecastView` (16-day outlook). | **Buried on a phone.** In `WaterView` the `Control` card (*Water now*, *Stop now*, *Log hand watering*) starts 1,179 px down a 1,613 px page, below the charts and the watering log (on a laptop it is already top-right). In `BedsView` the grid starts at 925 px — off the first screen. Meanwhile `Weather` takes a primary tab even though the top bar (`72°/54°` chip) and Today’s 5-day strip already open it. |

---

### Navigation — one spec for phone and desktop

`App.tsx` renders **8 tabs** (`Today`, `Site & sun`, `Beds`, `Plan`, `Water`, `Health`, `Weather`, `Journal`) plus the `Settings` gear. On a phone each tab is 46 px wide with 10.5 px labels. On a laptop the row is *not* crowded (the tabs use 708 of 905 px at 1400 px wide); it only gets tight between about 900 and 1180 px. So the phone needs a `More` menu and the desktop does not. This replaces the earlier variants (7.1 put `Journal` in `More`; the first draft of this section left `Health` as an either/or).

1. **Phone (≤ 900 px) bottom bar: `Today · Beds · Plan · Water · Journal · More`** — six slots of 65 px. The `More` sheet holds `Health`, `Site & sun` and `Weather`. `Settings` stays on the top-bar gear, which is visible at 390 px.
2. **Desktop: `Today · Beds · Plan · Water · Journal · Health · Site & sun`.** Nothing is hidden in a menu; `Site & sun` just moves from second place to last.
3. **`Weather`: remove the nav button, keep the page.** The `forecast` route stays, so the top-bar chip, Today’s forecast strip and notification links (2.6) keep working. Render the chip even before the weather has loaded (as a plain `Weather` chip): today it only appears once there is a forecast, which would leave no way to reach the forecast page and its *Try again* when the request fails.
4. **`Health`: a dot, not a decision.** Today’s agenda already carries pest and disease items (`risk-*` from `buildAgenda`), so active problems surface on Today. Show a dot on `Health` (desktop) and on `More` (phone) when the agenda holds one. This needs the agenda’s risk items available outside `TodayView` (hoist them into the store).
5. **`Site & sun` moves by rule, not by setup state.** Its position does not depend on `setupSteps(garden)`: a step’s "done" flips back when the last bed is deleted or a map import adds heights to check, so a conditional tab would appear and disappear. While setup is unfinished, Today’s `SetupCard` already leads there. `Beds` gets a *View on sun map* link (`openSiteStep('beds')`).
6. **Not doing:** a `Jardin · My Yard ▾` menu on the brand button. That button is "go to Today", and the site name is hidden below 1180 px.

---

### View by view: what to combine, tuck away, or remove

#### A. `Site & sun` (`SiteView.tsx`) — tabs once setup is done, and one shade source at a time
- **Tabs, not a wizard, once every step is ticked:** render the stepper as five plain tabs (no numbers, no ✓) and drop the `← Back / Next →` footer; open on `Sun` or `Beds`. The five steps already behave as tabs, so this is a small change (S) that removes the 113 px of onboarding chrome. A merged "Sun & Beds explorer" panel would be nicer, but it adds a third state to a 1,750-line file and has to reconcile two heat maps (`sun.map` on Sun, `sun.season` on Beds) — leave it until after 8.2.
- **Show the shade source in use; collapse the others.** `LidarPanel` is **not** a `.laz` upload: it is one button, *Look for a laser scan*, that downloads the USGS 3DEP scan around the yard in about 10 seconds, and it is the most accurate source — keep it first. What needs tucking is the opposite case: once a scan is the shade source (`shadeSource === 'lidar'`), its panel is 342 px tall and pushes *Or draw them on the photo* below the fold, while traced trees and buildings no longer cast shade. Then:
  - shrink the scan panel to a status line and the *Use the scan / Use traced shapes* toggle, with the comparison table and notes in a `<details>`;
  - fold *find them from maps* and *draw them* into one `<details>` (*Add or edit traced shapes — fences still cast shade; trees and buildings are kept for reference*).
  - With no scan, leave Step 2 as it is: the scan offer is one paragraph and one button.
- **`PhotoMeasure`: leave it.** In Step 3 it is already a heading, two lines and an *Open photo measure* button at the bottom of the panel.
- **`SkyPhotosPanel` (optional):** it is already last in Step 4 (about 150 px). A `<details>` that opens when the garden has sky photos is harmless but low value.

#### B. `Beds` (`BedsView.tsx`) — get the grid on the first screen
- **Targets (instead of a pixel count):** at 1400 × 900 the whole grid is visible without scrolling (today it ends at 910 px, 10 px below the fold); at 390 × 844 the first two grid rows are visible (today the grid starts at 925 px, and the usable height above the bottom bar is 788 px).
- **What is in the way** — laptop / phone heights: `scrub-help` 35 / 52 px, idle `grid-hint` 46 / 78 px, `sfg-key` 39 / 78 px. On a phone the palette adds 333 px above the scrubber: `Plants` heading 22, search 36, `Start new plantings` 56, filters 23, `⌫ Eraser` 36, crop chip row 90.
- **Remove the `scrub-help` paragraph** inside `DateScrubber`; its text moves into a `?` popover.
- **Keep the `grid-hint` slot, at one fixed height.** Idle: one muted line and the `?` button. With a brush or `moving` active: the same slot, same height (longer detail goes in the popover). Do **not** hide it when idle — it sits directly above the grid, and making it appear when a plant is picked would move the squares just as you reach for one.
- **Condense `.sfg-key`** below the grid to one line of swatches + a compass badge (`↑ N · tall crops on N side`) + `?`.
- **Label the squares: `A–H` along the top, `1–4` down the side.** Toasts already name squares this way ("Removed Tomato from B3", via `sqName`), and nothing on the grid shows which square that is. (Moved here from the visual-polish list: it is function, not decoration.)
- **Tighten the `Plants` palette header:** `⌫ Eraser` inline with the filter chips; *"Start new plantings: [the usual way for each crop ▾]"* becomes a compact pill (`Start: Auto ▾`). On a phone also drop the `Plants` heading and make the eraser the first chip in the crop row.

#### C. `Plan` (`PlanView.tsx`) — every section collapsible

Measured heights with the 2027 plan:

| Card | Phone (px) | Laptop (px) |
|---|---|---|
| Whole page | 12,303 | 6,848 |
| `Seeds & plants` | 3,738 | 1,361 |
| `Tasks` | 3,565 | 2,931 |
| `Seed starting` | 2,557 | 1,382 |
| `Harvest {year}` | 1,146 | 1,165 (side column, adds no scroll) |
| `Timeline` | 809 | 904 |

- **Make every section a collapsible card with a one-line summary, and remember which are open** (per browser, like `jardin.siteStep`). Open by default: `Timeline` and `Tasks`. Summaries carry the headline number: *"Seed starting · 14 to start, first Jan 26"*, *"Seeds & plants · 12 crops, 3 to buy"*, *"Harvest 2027 · ~145 lb expected"*. A rule of "collapse the seed cards once everything is planted out / covered" does not help: it never applies while planning, which is when the page is longest.
- **`Tasks`: open the first month that has open tasks and the month after it; collapse the rest** into `<details>` with a count (*"June 2027 · 6 tasks"*). Not "this month and next": viewed from November 2026, the 2027 plan has nothing in either.
- **Keep `Harvest {year}` on Plan, collapsed.** It is the only place a *planned* season’s expected yields can be seen — the Journal’s season picker stops at the current planning year (2026 now) — and only Plan’s table has the `Sq ft` column. Add *View in Journal →* only when the season on screen is one the Journal can show.
- **`Plant now`: only for a season today’s sowings belong to** (`agendaSeasons`), hidden otherwise (e.g. looking at 2027 from November 2026, where it reads "Nothing is in its window today"). Its chips open `Beds` with that crop ready to paint — the same work as 3.11, build it once.
- **Printing:** *Print plan* must still print the timeline, seed list and every month of tasks, so open all sections for `@media print`.

#### D. `Water` (`WaterView.tsx`) — action first, on a phone
- **Phone only: put `Control` straight after the bed summary.** Order at ≤ 900 px: bed summary → `Control` → charts → watering log → `Sensor, valve & system`. The two column wrappers need `display: contents` at that width (or `Control` moves in the markup) so the cards can be ordered individually. On a laptop nothing changes: `Control` is already top-right and the page is one screen (977 px).
- **Leave the charts and the log as they are.** Once the actions come first there is nothing to scroll past; the sensor-history chart only appears for beds with a sensor.
- **`Mode` stays inside `Control`,** not promoted next to *Water now*: it is set once, and 5.2 adds a confirmation to it.
- **Build with 5.1 and 5.2** — all three rework the same card.

#### E. `Today` (`TodayView.tsx`) — say things once
- **Delete the `all-done` card.** When nothing is due, the hero already says *"All caught up"* and the card directly below repeats it (*"Nothing needs doing in the garden today"*).
- **Fold `FrostCheck` into `SeasonStrip` (first-run polish):** on a new garden, `SeasonStrip` (frost dates), `SetupCard` and `FrostCheck` stack. Put the *"Estimate from local weather"* button and its result message in `SeasonStrip`, next to the dates it is about, and remove the standalone card. Neither `SetupCard` nor `FrostCheck` renders on a garden that is set up, so this only helps newcomers.
- **Compact `QuickLog` when idle:**
  - Show `Quick note` as a single inviting input row (`+ Jot a garden note, sighting or amendment…`) that reveals the Type/Bed selectors and recent notes only when focused or clicked.

#### F. `Settings` (`SettingsView.tsx`) — see 7.3
Folded into **7.3**, which now carries the whole Settings change. What the measurements showed:
- `Garden`, `Property` and `Frost dates` are 810 of 3,756 px on a phone and are mostly *not* duplicates of `Site & sun`: location and lot outline already defer to it (with a hand-entry `<details>`), and the garden name and frost-date pickers exist only here. Only the north bearing is entered in both places. Merging the three into one `Location & frost` card is still worth doing, but it is the small part.
- The length is in the integration cards: `Linked sensors` 836 px, `Notifications` 815, `Claude` 340, `Home Assistant` 332. Collapsing each to a status line is the real saving.
- Nothing to do for browser-only mode: `Linked sensors` and `Notifications` already render nothing without the server, leaving one warning card and one info line.

---

### Making the UI more inviting, warm & tactile

Today the UI is clean and legible, but its visual language (`system-ui`, flat `#fcfcfb` boxes, uniform `1px` borders, no shadows, dense tables) leans toward a **technical dashboard** rather than a **garden companion**. Small, tasteful aesthetic touches in `styles.css` can make it much more inviting:

1. **Warm editorial typography for headings (`--font-display`):**
   - A warm serif for page titles (`h1`) and the Today hero greeting only — not bed names, which are 13 px tab labels. Fraunces and Newsreader are not installed on any device by default, so naming them in a font stack does nothing by itself: **bundle one variable `.woff2` in the build** (`@font-face`, no CDN — Jardin runs on the home network and the add-on may have no internet), with `Georgia, serif` as the fallback.
2. **Atmospheric Today hero & time-of-day warmth:**
   - Give `.today-hero` a subtle, weather- and season-aware background wash (warm morning sage/sunlight gradient on clear days, soft rain-slate tint on wet days, crisp frost-blue accent when frost is forecast) and a friendlier headline rhythm.
3. **Tactile "Timber & Soil" raised-bed grid (`BedsView`):**
   - Give `.sfg` a warm wooden-frame border with subtle corner grain/bevel and smoother square hover/selection states so painting crops feels like arranging a physical garden box. (The `A–H` / `1–4` square labels are in 9.4.)
4. **Card hierarchy & softer elevation:**
   - Differentiate **primary interactive cards** (warm subtle shadow `0 2px 8px rgba(27, 31, 26, 0.05)`, gentle hover lift on clickable cards like `.bed-card`) from **secondary/inset reference sections** (soft `--surface-2` fill without heavy borders), reducing visual "boxiness".
5. **Micro-interactions on completion:**
   - Add a brief, satisfying check-off transition when marking an agenda item *Done* / *Planted today* on `TodayView`. Any botanical illustration for the *"All caught up"* state goes in the hero (the separate card is removed, see E).

---

## 5. Suggested order (updated 2026-11-10)

Estimates use the legend at the top (S = an hour or two, M = half a day to a day). The streamlining work is split in three so each part can be checked in a browser on its own, with the visual polish last so it is judged on the decluttered layout. Together waves 2a–2c come to roughly 3–6 days, not the 1–1.5 first written here.

1. ✅ **Wave 1 — Quick wins & reliability (about a day; done 2026-11-10):** 5.1, 5.2 and 9.6 together (one pass over Water’s `Control` card: usable without weather, confirm *Automatic*, first on a phone), 5.3 (clamped `NumberInput` everywhere), 5.4 (single sensor poll), 5.6 (unified garden `today`), 4.4 (stop the sky-photo double sun recompute).
2. ✅ **Wave 2a — Structure: navigation, Plan, Beds (1.5–3 days):** 9.1 (one navigation spec, `More` on a phone, absorbs 7.1), 9.5 (collapsible `PlanView`), 9.4 (`BedsView` grid on the first screen, square labels; absorbs 3.2).
3. ✅ **Wave 2b — Settings, Site, Today (1–2 days; done 2026-11-16):** 7.3 (Settings sections and status-line cards, absorbs 9.8) with 7.6 (theme selector), 9.2 (`Site & sun` as tabs), 9.3 (one shade source at a time), 9.7 (`TodayView`: drop the duplicate card, frost check, compact quick note).
4. ✅ **Wave 2c — Visual polish (half a day to a day; done 2026-11-10):** 9.9 (bundled display font, hero wash, timber frame, card elevation, check-off transition).
5. ✅ **Wave 3 — Beds, Auto-fill & Journal power QoL (1 day; done 2026-11-16):** 3.7 (bulk actions for multi-square plantings), 3.8 (editable counts for suggested/fall crops in Auto-fill), 3.1 (copy a bed’s season plan forward), 3.10 (succession badge tooltip & click-to-jump), 6.1 & 3.12 (inline editing for Journal entries and Seed Box packets).
6. ✅ **Wave 4 — Plan timeline, calendar & map polish (1 day; done 2026-11-16):** 3.4, 3.5, 3.6, 3.11 (dynamic Gantt range, clickable Gantt bars, empty-season cross-link, `.ics` calendar export), 7.2 (keep view state across tab switches), 4.1 (Site map label collision avoidance).
7. ✅ **Wave 5 — Early-spring succession, out-of-season Health, PWA, accessibility & bundle split (done 2026-11-16):** 3.9 (early-spring cool crops before summer plantings in Auto-fill), 5.5 (Health out-of-season outlook), 7.4 (web manifest & home-screen icon), 7.5 (skip link, arrow-key grid/toolbar navigation, coarse-pointer touch targets), 8.1 (`React.lazy` split for `SiteView` and `AutofillDialog`), 8.4 (`.gitignore` `.playwright-mcp/`), 8.5 (`toMercator` dedup & rain-fed `stressDays`).

---

## 6. Progress log

**2026-11-09 — Phase 1, items 1.1–1.3 built** (typecheck clean, 147 tests; checked in a browser on a copy of the garden, port 8791 + Vite 5183, no HA/Pushover).

- **1.1** `ui/components/ErrorBoundary.tsx`: one boundary around the views in `App.tsx`, reset by the open tab (header, tabs and autosave stay up; card with *Reload this page* / *Try again* / error details), plus a full-screen one around everything in `main.tsx`. Checked by serving a garden with a bad soil type: Water showed the card, every other tab worked, switching away and back behaved. Not covered: errors thrown in event handlers or async code (React boundaries don't catch those).
- **1.2** `removeWithUndo(text, fn)` in the store applies a delete as its own undo step and shows "<text> · Undo ✕" (9 s). The toast closes itself when any other edit or undo happens, so Undo can never take back the wrong thing. Confirm dialogs removed for: bed (Site map, Beds panel), building/tree/fence (Site map, incl. Delete key), planting (panel, hold menu), "Clear season plan", "Remove plantings that don't fit", journal entry, seed packet. **Kept on purpose:** whole-garden replacement (import, restore backup, reset to sample), "Keep mine" on a save conflict, and sky-photo deletion (the photo file on the server is removed and Undo can't bring it back). The top-bar Undo/Redo buttons are no longer hidden on phones; the toast was widened to the full phone width.
- **1.3** `core/serverFeatures.ts` lists named server features; `/api/health` now returns `{ ok, startedAt, features }`. The page re-checks at start-up and whenever the tab becomes visible; if the server lacks any feature, an amber banner says "Restart the Jardin server… doesn't have: …" (dismissable until the next load). A server that predates this change answers `{ ok: true }` only, so it is flagged as missing everything — i.e. the old server on port 8806 will show the banner as soon as the new page is served. Adding a server capability = one line in `SERVER_FEATURES`.
- **Not exercised in the browser:** the Delete key on the Site map canvas (same `deleteSel` function as the button, which is covered by typecheck only), journal and seed-packet delete buttons. The port-8806 server and `dist/` were not touched, so none of this is in the served app until the restart + `npm run build` in §2.

**2026-11-09 (evening) — Phase 1 finished (1.4–1.7), plus two Beds palette changes.** Typecheck clean, 161 tests in 22 files; UI parts checked in a browser on copies of the garden (test servers on 8791/8792, no HA/Pushover); the real server on 8806 and `dist/` were not touched.

- **1.4** `server/lock.ts`: `data/server.lock` (pid, port, start time), created atomically. A second server exits with a message naming the first. A lock counts only if its pid is alive and it still answers `/api/health` (or started < 30 s ago), so a crash, a synced data folder, or a reused container pid never blocks a start. Released on exit and on SIGINT/SIGTERM/SIGHUP. Tests: `tests/server-lock.test.ts` (includes two real servers on one folder, and a restart after a hard kill).
- **1.5** `PUT /api/garden` without `X-Jardin-Base` now answers **428** unless it sends `X-Jardin-Overwrite` (the explicit "Keep mine" path, which still backs up the other version first). A garden file with no `updatedAt` gets a fixed stand-in so the page always has a version to name. `tests/server-sync.test.ts` updated.
- **1.6** Browser-only mode: a stored garden that can't be parsed or isn't a garden no longer falls back to the sample (which the next autosave would have saved over it). The page stops on "Can't read the garden saved in this browser" with *Try again*, *Download the unreadable copy* and *Start a new garden* (which moves the old text to `jardin.garden.v1.unreadable-<timestamp>` first; if that copy can't be written, nothing is replaced).
- **1.7** `server/access.ts`: binds **127.0.0.1** unless `HOST` is set; with no token and a loopback bind, requests whose Host isn't localhost get 403 (DNS rebinding). `JARDIN_TOKEN` turns on sign-in: `POST /api/login` sets an HttpOnly, SameSite=Strict cookie derived from the token (so `<img src="api/photos/…">` works); `Authorization: Bearer` also works; 10 wrong tries a minute then 429. `/api/health` stays open and reports `authRequired`. Page: a sign-in screen at start-up, and also mid-session (edits are kept and saved after sign-in). Both Dockerfiles set `HOST=0.0.0.0`; starting with a non-loopback HOST and no token (outside the add-on) prints a warning. Tests: `tests/server-access.test.ts`. README section "Who can reach the server".
- The version-check list (1.3) gained `required-base` and `single-instance`, so the old server on 8806 will be flagged for those too.
- **Behaviour change to know about:** a server started the old way is now reachable from this computer only. If you open Jardin from a phone or another PC, start it with `HOST=0.0.0.0` and `JARDIN_TOKEN=…`.
- **Beds palette:** with a crop picked, the mouse pointer over the grid is that crop's picture (32 px, pale halo, hot spot at its centre; emoji for the few crops without a sprite; touch devices have no pointer so nothing changes there). The picked crop (or Eraser) in the list now has a green fill, a thick outline, a left bar, bold name and a tick badge; row height doesn't change, in light/dark and in the phone's chip row. `usePlantCursor` in `components/PlantIcon.tsx`.

**2026-11-09 (night) — Phase 2 built (2.1–2.6).** Typecheck clean, 189 tests in 23 files (`tests/phase2.test.ts` is new; `today.test.ts`, `server-*` unchanged and passing). Checked in a browser on a copy of the garden and on the sample garden (test servers on 8791/8792, no HA/Pushover), desktop and 390 px; the real server on 8806 and `dist/` were not touched.

- **2.1** `nextInPlan` (`core/seasonstrip.ts`): the next three jobs beyond the two-week look-ahead, one row per day and kind ("Start indoors: Tomato, Pepper · Jan 26 · in 11 weeks"), shown on Today when nothing is due for 14 days and no scheduled job is on today's list; click opens Plan.
- **2.2** Season strip under the hero: days to the next typical last/first frost, and plan coverage for the season being planned ("2027: 10 plantings in 2 of 6 beds" + *Plan the other four*, which opens the first empty bed on that season).
- **2.3** Sensors card: each entity is judged — not in Home Assistant, unavailable ("no reading since 2:10 PM"), or older than `STALE_AFTER_HOURS` = 6 ("last reading 9 hours ago") — with a *Check in Settings* link; stale values are shown muted and **no longer feed the "soil is dry" alert**, in the page and in the server digest (`freshValues`). `/api/ha/entities` now returns `reportedAt` (HA `last_reported`, else `last_updated`) and `changedAt`.
- **2.4** `Garden.agendaMarks` (`core/agendamarks.ts`) replaces the per-browser dismissals. Item ids that end in a date (`task-…-2027-04-29`, `frost-…`) are one particular job: Done and Not this year hide them for good. Recurring ids (`water-<bed>`, `soiltest`, `plant-now`, harvest) come back: Done = rest of today, Snooze = until the chosen day, Not this year = until January 1. Marks go through the undo history (toast with Undo), are saved with the garden (so conflict detection and backups cover them), are pruned when they can no longer hide anything, and are applied by the server's `computeAgenda`, so the digest, frost alert and `sensor.jardin_todo_today` agree with Today. Items with their own finish action (*Mark planted*, *Sown today*, log *Done*) don't get a generic Done.
- **2.5** The quick note and the Journal remember the last entry type used (`jardin.lastLogKind`, per browser). First use: Journal starts as *Harvest* only while something is planted and yields, else *Observation*; the quick note never starts as a harvest.
- **2.6** `core/links.ts`: `#/<tab>?bed=<id>&season=<year>`. The page reads it at start-up and on `hashchange` (a link opened in a running tab), and rewrites it as you move (`history.replaceState`; Beds and Plan report their season through `urlSeason` in the store). Notifications: `notify.appUrl` (Settings, with *Use this address*) or `JARDIN_URL`; a digest listing exactly one item links to that item's page (watering → Water on that bed, a task → Beds on that bed and season), anything longer or a frost alert links to Today. Companion-app notify services get `data.url` + `clickAction`, Pushover gets `url`/`url_title`, persistent notifications get a Markdown link, other services get the address appended to the text. No address = no link (as before). Also fixed the digest title ("1 thing needs you today").
- **Not covered / to know:** the server-side notification payloads were checked only in demo mode (the recent-notifications list shows the link; no real HA companion app or Pushover was used). Marks hide items per garden date, so a phone and a desktop in different time zones could disagree for a few hours around midnight. A link can't carry the access token: a phone that hasn't signed in yet gets the sign-in screen first, then lands on the linked page (the hash survives).

**2026-11-09 (late evening) — Auto-fill (supersedes 3.3).** Typecheck clean, all tests passing (see the count in handoff §0); checked in a browser against a throwaway server on a copy of the *sample* garden (real `claude` signed in; the real server on 8806, `data/` and `dist/` untouched).

- **What it does:** Beds → *Auto-fill*. Pick beds, household size and crops (optionally a fixed plant count each) → Claude decides how many of each and what else to plant → rule-based placement into the empty squares (sun, shade side, companions, rotation, dates) → review (reasons, editable counts, untick crops, mini grids) → *Add to the plan* as one undo step. Without Claude it uses rough built-in amounts and labels the plan "Built-in plan".
- **Linking the subscription:** the server drives the already-installed `claude` CLI (`claude -p`, no tools, none of your Claude Code settings), so it uses your Claude sign-in — no key stored. Settings → *Claude* shows status. `ANTHROPIC_API_KEY` is deliberately ignored so a plan can't bill the API. Each plan is one ~10–20 s request against your plan's usage.
- **Decision for you:** the Docker image and HA add-on don't include Claude Code, so they use the built-in amounts. Making Claude work there means installing the CLI in the image and giving it a token from `claude setup-token` — or adding an API-key path. Not done; say if you want either.
- **Limits:** only squares with nothing planned for the season are used (no fall crops after spring ones yet); Claude's quantities vary between runs, hence the editable counts; planning a very large bed (20×40) takes a few seconds. A new server feature (`plan-advice`) means the old server on 8806 will show the "Restart the Jardin server" banner until it's restarted (as it already does for the Phase 1 items).
- **Found and fixed while verifying:** a pick tomato could be placed where it shaded an already-planned basil (bonuses outweighed the conflict penalty); the Claude status text covered the crop list on a phone; "0 squares" for a crop that couldn't be placed now says why.

**2026-11-10 — Auto-fill plans fall crops after the summer ones** (user: "auto-fill should also strategically fill in cool weather plants, that can be planted after other summer plants are harvested"). Typecheck clean, 255/255 tests pass; checked in the browser on the real server (8806), light/dark and a 390 px phone.

- **What it does:** a new *Also plan fall crops* checkbox (on). After the picks, suggestions and filler, a last pass puts cool-season crops into squares that are already planted, to go in once the crop there is out. It is a fall sowing only (inside the crop's own fall window), never the same plant family as anything grown in those squares this season, prefers light feeders and legumes after heavy feeders, and uses the usual sun / shade / companion / rotation checks, so it adds no new Beds-page warnings. A handful of crops per bed, none taking more than about a fifth of the room. The review tags them *fall crop* with a reason ("After Tomato, Pepper — a legume puts nitrogen back"), and the mini grids show a corner picture of the fall crop on the square it follows.
- **A full bed still works:** a bed with no empty squares but squares that free up in time is now selectable, and with no crops picked the button reads *Plan fall crops* (no Claude request is made).
- **Your garden today:** every bed was already full for 2027, so Auto-fill had nothing to offer before this. It now proposes 97 fall plantings (14 crops, sown Aug 31 – Oct 12). Nothing was added: the review changes nothing until you press Add.
- **Limits:** Claude isn't asked about fall crops (built-in rules choose them, and their counts aren't editable yet, only the crop can be ticked off); garlic is left out (it would hold its square until next June); sun checks use the season average, which is generous for fall; a cool crop *ahead of* the summer ones (spring lettuce before tomatoes) isn't planned. No server restart is needed (the Claude request and the server are unchanged).
- **Also:** the main pass is about twice as fast (a 20×40 bed: 2.4 s → 1.1 s) and the whole plan with fall crops takes about 2.6 s. Found and fixed on the way: a spring slot being chosen for a "fall" crop, and a CSS name clash (`.follow`) that stretched the new tag across the whole row.

**2026-11-10 — Phase 9, item 9.1 built (absorbs 7.1): one navigation spec for phone and desktop.** Typecheck clean, 256/256 tests passing (`tests/phase2.test.ts` updated); the port-8806 server, `data/` and `dist/` were not touched.

- **Desktop (`> 900 px`):** top bar tabs are now `Today · Beds · Plan · Water · Journal · Health · Site & sun` (`Site & sun` moved from second place to last; no `More` menu on desktop).
- **Phone (`≤ 900 px`):** bottom bar is now a 6-column grid (`Today · Beds · Plan · Water · Journal · More`). Pressing `More` opens a popover sheet (`Health`, `Site & sun`, `Weather`) that closes on tab change, outside click, `Escape`, or viewport resize above 900 px; when one of its pages is active, the `More` button highlights and takes that page's label. `Settings` stays on the top-bar gear.
- **Weather (`forecast`):** removed the standalone `Weather` tab button from the desktop top bar while keeping the `forecast` route reachable from the top-bar chip, Today's forecast strip, the phone `More` sheet, and `#/forecast` links. The top-bar `.wx-chip` now renders even before weather loads or when `weatherError` is set (as a plain `Weather` chip so the forecast page and its *Try again* button are always reachable) and highlights when `tab === 'forecast'`.
- **Health alert dot:** extracted `agendaRiskItems` in `core/today.ts` and exposed `agendaRisks` (`applyMarks(agendaRiskItems(…))`) on `useGarden()` in `ui/store.tsx`. When `agendaRisks.length > 0`, a terracotta dot (`.nav-dot`) renders on `Health` (desktop and inside the `More` sheet) and on `More` (phone).
- **`Beds` → sun map link:** added a *View on sun map* link (`openSiteStep('beds')`) to the `BedsView` page header subtitle.
- **Icons (`ui/components/Icon.tsx`):** updated `more` to a simple 3-line hamburger icon and `settings` to a line gear icon.

**2026-11-10 — Wave 2a completed: items 9.4 (absorbs 3.2) and 9.5 built.** Typecheck clean, 257/257 tests passing (`tests/phase2.test.ts` updated), `dist/` rebuilt (`npm run build`).

- **9.4 (`BedsView` grid on the first screen):**
  - Tightened the `Plants` palette header: search and a compact `Start: Auto ▾` pill share one row (`.palette-top`); `⌫ Eraser` sits inline with the filter chips on desktop and as the first chip in the crop row on phones (`.mobile-erase`), where the `Plants` heading is also dropped.
  - Removed the `scrub-help` paragraph inside `DateScrubber` and moved its text into a viewport-clamped `?` popover (`HelpTip` in `ui/components/Page.tsx`).
  - Fixed `.grid-hint` to a single 36 px bar (`.grid-hint-text` + `HelpTip` `?` popover + `Done`/`Cancel`) so picking or clearing a crop never shifts the grid.
  - Added `A–H` column headers and `1–4` row headers (`.sfg-axis`) on `.sfg` and prepended coordinate labels (`B3: …`) to square tooltips.
  - Condensed `.sfg-key` to a single line of swatches plus a `↑ N · tall crops on N side` compass badge and `?` popover.
- **9.5 (Collapsible `PlanView`):**
  - Built `PlanSection` (`ui/components/Page.tsx`, persisted in `jardin.planSections` via `ui/prefs.ts`) with one-line headline summaries across `Timeline` (open by default), `Growing now`, `Seed starting` (*"N to start, first Jan 26"*), `Seeds & plants` (*"N crops, M to buy"*), `Tasks` (open by default), `Test the plan against a past year`, `Plant now`, and `Harvest {year}` (*"~N lb expected"*, with *View in Journal →* only when `year <= planningYear`).
  - In `Tasks`, the first month with open work and the month after it open automatically; the rest collapse into `<details className="task-month">` rows with task counts.
  - Scoped `plantNow(site, today, year)` to the viewed season and hid `Plant now` when the season has no active windows today or isn't in `agendaSeasons`. Clicking a `Plant now` chip calls `openBedsWithPlant(plantId, year)` to open `BedsView` with that crop picked as the brush.
  - Added `openAllForPrint()` (`beforeprint`/`afterprint` + `Print plan` button) so printing expands every section and task month.

**2026-11-10 (evening) — Wave 1 built: 5.1, 5.2, 9.6, 5.3, 5.4, 5.6, 4.4.** Typecheck clean, 265/265 tests passing (`tests/wave1.test.ts` is new, 8 tests), `dist/` rebuilt. Checked in a browser with a Vite dev UI against the real server on 8806, at 390 × 844 and 1400 × 900. No server change, so no restart is needed.

- **5.1 + 5.2 + 9.6 (Water's `Control` card, `WaterView.tsx`):** the bed panel is now summary · charts · log (main column) and Control · setup (side column). Without a forecast only the summary changes, to the error with *Try again*, and the charts are left out. Control, the log and setup keep working, so *Water now*, *Stop now* and *Log hand watering* never depend on the weather (checked by failing the weather request in the browser). Choosing **Automatic** no longer saves straight away. A panel says what it will do and asks *Turn on Automatic* / *Cancel*. Example: "Once a day between 5:00 and 9:00, when the root zone has dried past the refill point, the Jardin server opens switch.… for the time the model works out — at most 30 min — and skips the day if 0.15" or more of rain is expected today and tomorrow. It runs with this page closed." The option is disabled, with the reason, when there is no valve or no server. A bed already on Automatic without a valve shows a warning that nothing will be watered. The wording comes from `autoSummary` / `autoWateringBlocker` in `core/water.ts`, which mirror `autoTick()` in `server/irrigation.ts`. **Phone (≤ 900 px):** the column wrappers get `display: contents` and the cards are ordered summary → Control → charts → log → setup. Control now starts at 544 px instead of 1,179. The desktop layout is unchanged (977 px page, Control top-right). The reorder is visual only; charts and the log hold nothing focusable, so keyboard order is unaffected.
- **5.3 (`NumberInput`):** one behaviour everywhere. Typing commits on blur or Enter, clamped to `min`/`max`, and text that isn't a number puts the old value back. Spinner clicks and arrow keys still apply at once, so turning the map or the photo still previews live. The `commitOnBlur` prop is gone (13 call sites). Water's flow got `max 50` and rain skip got `max 5`. Sensor dry/wet readings stay unlimited because raw sensor scales vary. Checked: minutes 0 → 1, 500 → 120, ArrowUp 7 → 8.
- **5.4:** Water reads soil moisture from the store's `readings` (now every 30 s) instead of polling each bed tab and the bed panel separately.
- **5.6:** the store exposes `todayIso` / `todayDate`, the garden's date from the forecast (the site's time zone), falling back to this computer's date until it loads. Beds (main view, hold menu, planting panel, bed panel, seed plan), Plan (incl. the Gantt "today" line), Auto-fill, Journal and Seed starting use it instead of `new Date()`. TodayView already used `weather.today`, so they now agree. Site & sun's shadow date, the Simulate year and Settings' sun times still use the computer's clock, which is harmless.
- **4.4:** `sunInputsKey(site, hfVersion)` in `core/shade.ts` decides when the sun map is recomputed, and it leaves out sky photos (as well as the underlay, lot outline and name). Bed sun hours still follow photo changes through `photosKey`. The sun worker also no longer receives the underlay data URL or the sky photos.
- **Not covered:** the confirmation was opened on "orig 1" with a made-up switch (`switch.jardin_test_nonexistent`), then cancelled and the field cleared. The saved garden is back to *suggest* with no valve. No bed has a real valve linked, so *Turn on Automatic* was not pressed against a real switch.

**2026-11-10 (night) — 7.2, 7.3 (absorbs 9.8), 7.6, 9.2, 9.3, 9.9 built.** Typecheck clean, 273/273 tests passing (`tests/wave2b.test.ts` is new, 8 tests), `dist/` rebuilt. Checked in a browser with a Vite dev UI against the real server on 8806, at 390 × 844 and 1400 × 900, light and dark. Nothing in the garden was changed. No server change, so no restart is needed.

- **7.2 (keep your place):** `App.tsx` mounts a view on its first visit and then keeps it, hidden with React's `<Activity>`, while you are elsewhere. A hidden view keeps its state but runs no effects (no timers, polls or key handlers — so Site & sun's Delete key can't act from another tab). Each tab gets its own scroll position back (`setTab` in the store); pressing the tab you're on goes to its top. Each view has its own error boundary, retried when you come back to it. Two follow-ons, because effects now run again on every return: Beds only resets the date scrubber when the season actually changes, and `openSiteStep` became a one-time request (`pendingSiteStep`) instead of a localStorage key read at mount. Checked: Beds search and scrubber date, a half-typed journal note and Plan's scroll (1,200 px) all survive tab switches; Settings → *Open on Site & sun* still lands on *Your yard*.
- **7.3 (Settings sections):** a jump list (*Location & frost · Appearance · Home Assistant · Sensors · Notifications · Claude · Backups & data*); `Garden`, `Property` and `Frost dates` are one *Location & frost* card, with coordinates, lot size and north in a *by hand* `<details>` and *Open on Site & sun*. Home Assistant, Linked sensors, Notifications and Claude are `StatusCard`s (`components/StatusCard.tsx`) that fold to their status (*Home Assistant ✓ connected · HA 2026.9.4*, *Linked sensors ✓ 7 linked*, *Notifications · off*, *Claude ✓ signed in*) and open by themselves only when something needs attention or isn't set up; the wording is in `ui/settingsStatus.ts`. Settings went from 3,756 to 1,644 px on a phone and from 2,651 to 1,202 px on a laptop. A Home Assistant status request that fails now says so instead of "checking…" for ever.
- **7.6 (theme):** *Appearance → System · Light · Dark*, kept per browser (`jardin.theme` in `prefs.ts`) and applied in `main.tsx` before the first paint. Checked: Dark survives a reload, System removes the setting.
- **9.2:** once every setup step is ticked, `Site & sun` shows plain tabs (no numbers or ✓), no *Back / Next* footer, and opens on *Sun* (or *Beds* if that's where you left it). If a step comes undone the wizard comes back.
- **9.3:** with the laser scan as the shade source, step 2 shows a compact scan panel (status line, *Use the scan / Use traced shapes*, the heights overlay; details, comparison and *Remove* in a `<details>`) and folds *find from maps* and *draw* into *Add or edit traced shapes — fences still cast shade; trees and buildings are kept for reference* (it opens by itself while a drawing tool is active). Scan panel 342 → 130 px; the drawing tools are one line below it. Without a scan, or with the scan switched off, step 2 is unchanged.
- **9.9 (visual polish):** Fraunces (variable `.woff2`, 36 KB, SIL Open Font License, `src/ui/fonts/`) for page titles and the Today greeting only, bundled into the build with Georgia as the fallback. The Today hero has a wash from `core/heromood.ts`: frost (a freezing night or snow), rain, a clear sky, otherwise the season (hemisphere-aware). The bed grid has a timber frame with grain and a bevel and cream axis labels (light and dark wood tokens); squares ease their hover. Cards have a soft shadow (none for inset cards or in print), and bed cards lift on hover. A finished Today item (*Done*, *Mark planted*, *Sown today*, *Snooze*, *Not this year*) gets a tick and a green wash, then slides out; reduced-motion skips the animation. The grid still ends inside the first screen at 1400 × 900 (865 px), so 9.4's target holds.
- **Not covered:** the check-off animation wasn't seen running: Today had nothing due, and no real item was marked to try it. 9.7 (calm `TodayView`) is the one Wave 2b item left.
- **Test runner:** with vitest's default worker count on this machine, workers sometimes abort (exit 134) and the tests that start real servers (`server-access`, `server-lock`) time out. `--maxWorkers=4` usually passes, and running the `server-*` files one at a time always does. Every failure was in files these changes don't touch.

**2026-11-16 — Wave 2b finished (9.7), Wave 3 (3.1, 3.7, 3.8, 3.10, 3.12, 6.1), Wave 4 (3.4, 3.5, 3.6, 3.11, 4.1) & Wave 5 (3.9, 5.5, 7.4, 7.5, 8.1, 8.4, 8.5) built.** Typecheck clean, 294/294 tests passing across 31 files (`tests/wave3.test.ts`, `tests/wave4.test.ts`, `tests/wave5.test.ts`), `dist/` rebuilt.

- **9.7 (Calm `TodayView`):** removed the duplicate `all-done` card below the hero; folded `FrostCheck` and its result message into `SeasonStrip` (`.strip-frostcheck`); collapsed `QuickLog` into a single input line (`.quicknote.idle`) until focused.
- **Wave 3 (`core/succession.ts`, `core/autofill.ts`, `BedsView.tsx`, `Autofill.tsx`, `JournalView.tsx`, `SeedsPanel.tsx`, `tests/wave3.test.ts`):**
  - **3.7:** `sowingOf(bed, site, pl)` groups all squares of a sowing (same crop, season, method, start date, and pulled state); `PlantMenu` (`.pm-scope`) and `PlantingPanel` (`.sowing-scope`) let you act on one square or all N squares at once.
  - **3.10:** `squareSequence(bed, site, col, row, season)` lists a square's season sequence in the square and `.sq-multi` tooltips; clicking `.sq-multi` jumps the date scrubber to the next crop in that square.
  - **3.1:** `copySeasonPlan(bed, site, from, to, nextId)` redraws a bed's annual plan into another season (skipping perennials and busy squares) and previews family rotation repeats before copying (`BedPanel`).
  - **3.8:** `FillRequest.amounts` (`suggested:<id>`, `follow:<id>`, `before:<id>`) lets the Auto-fill Review screen tune suggested, early-spring and fall crop counts with `NumberInput` while keeping row order stable.
  - **6.1 & 3.12:** inline editing for Journal entries (`EntryFields` + `editing` state in `JournalView.tsx`) and Seed Box packets (`Edit` button + `adding.id` in `SeedsPanel.tsx`).
- **Wave 4 (`core/timeline.ts`, `core/ics.ts`, `core/labels.ts`, `PlanView.tsx`, `SiteView.tsx`, `store.tsx`, `tests/wave4.test.ts`):**
  - **3.4:** `ganttRange(season, bars)` stretches the Gantt timeline by whole months to fit early indoor seed starting and late harvests (clamped to −200/+240 days; perennials ignored).
  - **3.5:** an empty season on `PlanView` detects plantings in other seasons and offers a primary button to jump to the nearest planned season.
  - **3.6:** `taskEvents` and `icsCalendar` (`core/ics.ts`) export open season tasks (including seed starting and harvest start dates) as an RFC 5545 `.ics` file with stable UIDs and 75-byte UTF-8 line folding.
  - **3.11:** clicking or pressing Enter/Space on a Gantt row calls `openBedsAtPlanting(bedId, plantingId, year)` to open `BedsView` on that bed, season, date and square; `useSeasonLink` keeps kept-mounted views' seasons in sync with the URL without loops.
  - **4.1:** `placeLabels` (`core/labels.ts`) places Site map labels by priority with candidate spots, viewport clamping, step-away fallback for required labels (beds, selection), and dropping of colliding optional labels.
- **Wave 5 (`core/autofill.ts`, `core/health.ts`, `core/simulate.ts`, `server/lidar.ts`, `Autofill.tsx`, `HealthView.tsx`, `App.tsx`, `BedsView.tsx`, `SiteView.tsx`, `public/manifest.webmanifest`, `tests/wave5.test.ts`):**
  - **3.9:** `isEarlySpring`, `firstSpringEnd`, `springRoom` and `fillBefore` (`beforeOn` in `FillRequest` and `AutofillDialog`) slot fast cool-season spring crops (radishes, spinach, tender greens) into squares ahead of warm-season plantings so they finish (harvest + cleanup) on or before the summer crop goes in.
  - **5.5:** `plannedHealth(garden, today, normals)` (`core/health.ts`) and `SeasonOutlook` (`HealthView.tsx`) show expected pests (degree-day thresholds, typical arrival dates from weather normals, and preventative steps) and diseases for the planned season when nothing is active in the current season.
  - **7.4:** added `public/manifest.webmanifest`, `public/icon.svg` and home-screen meta/icon links in `index.html`.
  - **7.5:** added a `.skip-link` to `#main-content`, arrow-key focus navigation across `.sfg` squares (`BedsView.tsx`) and `.map-tools` / `.steps` (`SiteView.tsx`), and raised `button.link.small` to 36 px on coarse pointers.
  - **8.1:** code-split `SiteView` (`117 kB`, `39 kB` gzip) and `AutofillDialog` (`40 kB`, `13.5 kB` gzip) via `React.lazy`.
  - **8.5:** `server/lidar.ts` now uses `toMercator` from `core/geo.ts`; `simulateSeason` tracks rain-only depletion alongside auto-irrigation so `stressDays` counts rain-fed water-stress days instead of duplicating `irrigationEvents`.

**2026-11-25 — Ideas from the Loam garden planner.** Typecheck clean, 313/313 tests passing (`tests/sowing-guide.test.ts` is new, 9 tests). Checked in a browser with a Vite dev UI against the real server on 8806. `dist/` was not rebuilt and the 8806 server was not restarted, so Today's sow details and the morning digest pick this up after a restart.

- **Compared, not ported:** Loam's frost-by-ZIP table, DSM/aerial underlay, bed rotation, undo and backups are all weaker than what Jardin already has. Jardin's tall-crop check already follows the bed's real orientation (`dirOnBed`), its aerial tiles are geo-registered (`core/tiles.ts`), and the Site map's Delete key now goes through `removeWithUndo`.
- **Sowing depth per crop:** `PlantType.sowDepthIn` (`SOW_DEPTH` in `core/plants.ts`; 0 = press onto the surface), required for every crop with germination data. `germText` now starts "Sow ¼" deep." (skipped when the tip already says surface / barely cover), and `SOW_INDOORS_HOW` no longer claims ¼" for every crop (squash and melons go 1", celery and oregano on the surface).
- **How to plant the square** (Loam's "hole guide"): `squareLayout` / `plantingGuide` in `core/seedstart.ts` ("Sow 9 per square in a 3 × 3 grid, 4" apart, ½" deep: 2–3 seeds a spot, then snip off all but the strongest"; 1–2 seeds for big seeds; transplants "Set …"; garlic cloves and seed potatoes their own depth). Shown in the planting panel until the square is planted, and as the `detail` of sow / plant-out tasks (so Today and the .ics export carry it; Today's frost-tender branch now includes `t.detail`).
- **Filling a new bed:** `bedFillMix` (`core/soil.ts`) existed but nothing used it. It now returns bag counts and the bed's Soil card shows "Filling it new (12" of Mel’s mix): … cu ft each of compost, peat or coir and coarse vermiculite" for raised beds / raised-bed mix.
- **Not done (needs a decision):** Loam treats a tall crop's summer shade on heat-bolting greens (lettuce, spinach) as a benefit; Jardin warns about it, and Auto-fill avoids it on purpose with the same rule. Changing one means changing both.
- **Slip during the browser check:** clicking a button named "Bed" was *add bed*: an empty "Bed 5" (4×4, no plantings) was created in the real garden and then deleted again with *Delete bed*. Beds and planting counts are back to what they were (orig 1: 36, orig 2: 42, orig 3: 87, front left: 45).

**2026-11-25 (later) — Test round and plainer screens.** Typecheck clean, 313/313 tests, `dist/` rebuilt (the 8806 server serves it from disk, so the UI changes are live; its own code — digest, notifications — needs a restart, which has to be done from its administrator window). Testing used a standalone headless Chromium (`chromium-1217`) against the real server with every non-GET request answered locally, so the garden was never written (version stamp checked before and after):

- **Sweep:** all nine pages at 1400 × 900 and 390 × 844, light and dark (36 screens): no page errors, no console errors other than the Home Assistant lookup, no sideways scrolling on the phone.
- **Flows (16 checks):** place a crop on an empty square → planting panel shows the in-square guide; season switcher; Plan → Seed starting shows per-crop depth; Journal *Show all*; Water without a valve; Auto-fill opens and closes with Escape; phone More sheet; phone square sheet without sideways scroll. All pass.
- **Changes (each from something confusing in the screenshots):**
  - Today, Sensors: when Home Assistant can’t be read and nothing has come in, one line ("7 linked sensors will show here once Home Assistant answers") instead of seven rows of "— —" (`ui/sensors.tsx`).
  - Today, season strip on a phone: the plan sentence stays beside its icon instead of dropping below it (`.strip-plan > span`).
  - Beds: the grid key explains the little number on squares ("2 crops this season", only when a square has a succession) and says "Next crop & its date" instead of "Next due"; the palette search placeholder is "Search…" (it was cut off as "Search plar").
  - Plan timeline: each row shows only the planting window its own sowing belongs to — fall rows no longer carry the crop’s spring window months away from the bar; caption says "underline: when this crop can go in".
  - Water, Control: without a valve there is no greyed-out *Water now*; the card starts with "No valve linked — connect one … Watered by hand? Log it" and the button beside the minutes is *Log hand watering*. With a valve it is unchanged. Top tile "Today’s use (ETc)" → "Plants use today".
  - Health: pests lead with dates ("~Feb 5: first flies emerging · ~Feb 10: peak egg laying"); degree-day thresholds and base temperature moved to the tooltip.
  - Journal: the harvest card lists 8 crops (harvested ones first) with *Show all N crops*, instead of 35 rows of "0.0 / … lb".
  - Weather table: "ET₀" → "Water loss", "GDD (50°F)" → "Warmth (GDD)", with the technical names in tooltips.
- **Found, not code:** Settings shows Home Assistant can’t be reached at `http://homeassistant.local:8123` (fetch failed) and the last Pushover send failed; the morning digest and frost alert are switched off.
- **Left alone on purpose:** Site & sun (dense but explained, designed in Phase 9), Plan’s length (sections already collapse), the Settings layout.

**2026-11-26 — iPhone pass (iPhone 18 Pro).** Tested in WebKit (Safari’s engine, `webkit-2370`) at 402 × 874, 3× pixels, touch, with the iPhone’s safe-area insets simulated (62 px status bar / 34 px home indicator; 62 px sides in landscape), light and dark, against the real server with every write answered locally (garden version stamp unchanged). Typecheck clean, 313/313 tests, desktop sweep unchanged.

- **Home Screen app:** `viewport-fit=cover`, so the safe-area padding the CSS already asked for actually applies (it was 0 before): the bottom bar clears the home indicator, the top bar clears the status bar, landscape clears the Dynamic Island, and Auto-fill’s full-screen header and footer do too. PNG `apple-touch-icon` (iOS ignores SVG touch icons, so the Home Screen showed a screenshot). Browser bar colour matches the top bar, light or dark, and follows the Settings choice (`prefs.ts`).
- **Beds bottom sheet:** its background used an undefined `--bg`, so the grid showed through between cards; now the page colour. Tapping a square scrolls it into the strip above the sheet instead of leaving it hidden underneath.
- **Beds grid:** narrow beds get squares up to 88 px on a phone (was 72 px with empty space beside the grid). Squares under 40 px (an 11-ft bed on a phone) drop the date and shrink the badge, which had been printed over the date ("2 2/30").
- **Beds header:** bed buttons are one swipeable row on a phone (was two rows), and the open bed’s button is scrolled into it, so the grid starts higher. The Start picker is 16 px so iOS no longer zooms the page when it is tapped.
- **Touch targets:** a collapsed card (Bed details, Soil, Settings sections, Plan sections) opens wherever it is tapped, not only on its 30 px title line; the ? help buttons take a 44 px tap while looking the same.
- **Smaller fixes:** crop checks keep "· 5 squares" with their sentence instead of a ragged second column; Home Assistant URL and token stack on a phone (the URL was cut off); sunrise–sunset stays on one line on Today; the Weather chart says "water loss" instead of "reference evapotranspiration (ET₀)", matching the table.
- **Landscape:** the top bar scrolls away and the plant palette is the swipe row, so the screen isn’t all chrome and list.
