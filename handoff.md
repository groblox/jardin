# Jardin — Engineering Handoff

> **Rebuilt in December 2026.** What the app does is now in [specs/](specs/README.md), and how it is built in
> [docs/architecture.md](docs/architecture.md). Start there. The notes below were written before the rebuild and are
> kept for the reasons behind the models, the outside services and the bugs. File names in them are the old ones:
> `src/core/x.ts` is now in a folder (`src/core/sun/`, `planning/`, …), `store.tsx` is `src/ui/state/`,
> `SiteView.tsx` is `src/ui/views/site/`, and `server/index.ts`, `store.ts` and `ha.ts` are `server/app.ts` with
> `routes/`, `storage/` and `integrations/home-assistant/`. `git grep` for a function finds it.

_Last updated: 2026-11-07 · Branch `claude/jardin-garden-app` (not yet merged to `main`)_

Jardin is a garden planning **and** maintenance app: 3D sun/shade analysis of a property, square-foot-gardening (SFG) bed planning with succession and rotation, weather-driven growth/water/pest/disease models, a daily agenda, and Home Assistant (HA) irrigation control and notifications.

This document is everything the next person (or session) needs to pick the work up without re-deriving it.

---

## 0. State at a glance

| | |
|---|---|
| Repo | `groblox/jardin` · work is on **`claude/jardin-garden-app`**; `main` only has the initial commit |
| Commits | `98b9b11` v1 planner · `26dc8ea` v2 maintenance features · (this handoff commit) |
| Size | ~10k lines TypeScript (core ≈ 3.8k, UI ≈ 4.7k, server ≈ 0.9k), 125 tests in 18 files (line figures are from 2026-11-05; the code has grown since) |
| Health | `npm run typecheck` clean · `npm test` 255/255 pass in 27 files (2026-11-10, after Auto-fill fall crops) · `npm run build` OK (Windows, Node 26) · fresh clone → `npm ci && npm run build && npm start` verified earlier |
| Cloud "Round 3" | A stray cloud session pushed `a196ff5` to `claude/jardin-garden-app` on 2026-11-07, branched from `ce35108` (before all the local work). Its worthwhile parts were **ported by hand** into this local copy the same day (§7 "Ported from the cloud branch"); the branch itself is now behind this copy and should not be merged as-is |
| Photo measurement verified | End to end in the browser with a synthetic oblique render of the test lot: camera recovered exactly (160 ft up, 40° down), tree measured 40 ft (true 40, model 36), Apply saved `source: photo` |
| Verified in browser | Every tab via Playwright (light, dark, 390 px phone), no console errors; underlay/measure/calibrate; undo/redo; manual watering |
| Verified against fake HA | valve on/off, auto-watering decision, notify digest, sensor publishing (see §3.4) |
| **Not** verified | A real Home Assistant; the Docker image; the HA add-on build/install; photo measurement on a real Google Earth screenshot (math verified on synthetic cameras only) |
| Survey my yard | **Steps 1 + 2 built 2026-11-05** (§9.1): georeference pin, tree import from the 1 m canopy map, building import from OSM, review/align UI; photo height measurement from oblique views. Verified live in a leafy city neighbourhood (15 trees + 16 houses imported; sun map recompute ≈ 4 s with 33 obstacles) |

---

## 1. Brief and user context

Original request (verbatim): _"Garden planning / maintenance app — simulations, HA integration w/ moisture and watering controls, comprehensive sunlight measurements for finding ideal place for bed on property and forecasts — similar to some square foot gardening apps."_

Follow-up direction: _"Really hammer hard until something worthwhile is produced. We want a tool to truly help plan and maintain a healthy garden."_

Latest direction: improve **sun & site capture** — upload a top-down satellite photo plus oblique views (~65° and ~35° tilt) and have the app pick out tree heights / crown sizes (§9.1).

User preferences / environment notes:
- Do **not** create Python virtualenvs or install Python into the project.
- The user runs Home Assistant and wants real moisture-sensor + valve control.
- The user tests by cloning the branch and running locally (instructions in §3).
- US-centric defaults (feet, °F, inches, US extension-service pest data). Sample site is Philadelphia (39.95, −75.16).

---

## 2. Feature inventory (what exists today)

Tabs (in order): **Today · Site & sun · Beds · Plan · Water · Health · Forecast · Simulate · Journal · Settings**.

- **Today** — ranked agenda (urgent / today / this week / when you can): frost & heat, watering (one-tap valve run), weather-adjusted harvest readiness, due tasks (one-tap complete), pest & disease alerts, soil jobs, "in season to plant now". Bed cards with soil-water meters. Quick journal note.
- **Site & sun** — canvas map editor (buildings = prisms, trees = ellipsoid crowns, fences/hedges = thin walls with transmittance, beds). Overlays: sun-hours heatmap, clear-sky DLI heatmap, live shadows at a date/time, plain. Periods: frost-free season, solstices, equinox, whole year, a date. **Inspect sun** at any point (sun-path polar plot with obstruction skyline, day sun/shade strip, monthly sun vs. daylight). **Find best spots** for a bed of W×L. **Aerial photo underlay** + **Measure** tool that rescales the photo from a known length.
- **Beds** — time-aware SFG grid: season selector + date scrubber; plantings occupy squares for intervals; clicking a square with a plant brush auto-schedules into the next free slot in that crop's planting window; square history; "plant after this" suggestions; per-bed season strip (mini Gantt); checks (companions active together, sun vs. need, tall-crop shading, rotation); planting panel (planned/planted/pulled dates, count, harvest logging); bed panel (dims, soil, mulch, summary, expected yield, soil tests with pH/lime/sulfur/compost advice).
- **Plan** — season Gantt (indoors → in bed → harvest, plus planting-window underlines), task list (start indoors, harden off, prep squares, sow/transplant, side-dress, harvest) with Done actions, "growing now" table, "plant now", expected vs. logged harvest.
- **Water** — per-bed FAO-56 water balance (30 days back + 16 forecast), sensor history, recommendation (inches / gallons / minutes), Water now / Stop / Log hand watering, mode off/suggest/auto, HA entity pickers, sensor dry/wet calibration, flow/efficiency/window/max-run/rain-skip.
- **Health** — degree-day pest timing with projected dates; disease pressure (late blight, TOMCAST early blight/Septoria, powdery & downy mildew, blossom drop); leaf-wetness chart; log sightings/treatments (a tomato treatment resets TOMCAST).
- **Forecast** — 16-day table + temperature & water charts, frost/crop alerts, **per-bed sunlight forecast** (bed's modelled shading × forecast cloudiness).
- **Simulate** — replay any of the last 15 years of archived weather against a bed's plan (incl. successions): harvest dates, frost/heat days, weekly water budget, total irrigation.
- **Journal** — harvest/note/pest/disease/treatment/fertilize/amend/sow entries, filters, harvest totals vs. expected (lb), CSV export.
- **Settings** — location (GPS), property size, map north, frost dates (+ estimate from 10 years of history), HA connection, notifications/sensor publishing, JSON import/export/reset.
- Global: undo/redo (buttons + Ctrl/Cmd+Z, Ctrl+Shift+Z/Ctrl+Y), autosave, light/dark themes, phone layout.

---

## 3. Running, testing, verifying

### 3.1 Requirements
Node **≥ 22.18** (the server runs `.ts` directly via Node's built-in type stripping). One runtime npm dependency on the server: **laz-perf** (LAZ decoding for the LiDAR scan), so Docker images copy `node_modules`.

### 3.2 Commands
```bash
git clone --branch claude/jardin-garden-app https://github.com/groblox/jardin.git && cd jardin
npm install
npm run build && npm start        # http://localhost:8787  (data in ./data)
npm run dev:server                # API on :8787 with --watch
npm run dev                       # Vite UI on :5173, proxies /api → :8787
npm test                          # vitest, 125 tests (server-sync spawns a server on a free port)
npm run typecheck                 # tsc --noEmit (TypeScript 7)
```
Env vars: `PORT` (8787), `DATA_DIR` (./data), `HA_URL`, `HA_TOKEN`, `SUPERVISOR_TOKEN` (set automatically inside an HA add-on).

### 3.3 Modes
- **Server mode** (normal): UI detects `/api/health`, stores data on the server.
- **Static mode**: `dist/` served anywhere without the server → data in `localStorage` (`jardin.garden.v1`), weather straight from Open-Meteo, HA/valves unavailable.
- **HA demo mode**: server with no HA configured → simulated `sensor.demo_bed_N_soil_moisture` + `switch.demo_bed_N_valve` (N = 1..4), notifications logged to stdout.

### 3.4 Testing the HA integration without HA
```bash
node scripts/fake-ha.ts                                   # fake HA REST on :8123, token "testtoken"
node scripts/fake-weather.ts /tmp/jt 39.95 -75.16         # synthetic forecast in DATA_DIR (no Open-Meteo needed)
HA_URL=http://localhost:8123 HA_TOKEN=testtoken PORT=8788 DATA_DIR=/tmp/jt node server/index.ts
curl localhost:8788/api/ha/status                         # → mode "manual", ok
curl -XPOST localhost:8788/api/irrigation/<bedId>/run -d '{"minutes":0.5}'
curl -XPOST localhost:8788/api/notify/test
curl localhost:8123/__log                                 # every request Jardin made to "HA"
```
Point a bed at `sensor.bed_moisture` / `switch.bed_valve` (Water tab or edit `garden.json`). Auto mode is evaluated 10 s after start and every 5 min; the watering window is local time and **end-exclusive** — use a window that contains "now".

### 3.5 Visual verification recipe (what was used)
Playwright is pre-installed in the cloud sandbox; ESM scripts must load it via `createRequire(import.meta.url)('playwright')`. Pattern: start server with a fresh `DATA_DIR`, open `http://localhost:8787/`, wait ~5 s (weather + sun worker), click tabs by role (`getByRole('tab', { name, exact: true })`), screenshot full page, collect `pageerror`/console errors. Phone check: viewport 390×844, assert `document.documentElement.scrollWidth === 390`.
**Testing with made-up beds without touching real data (2026-11-07):** with Vite on :5173 proxying to the live :8787, `page.route('**/api/garden', …)` — on GET, `route.fetch()` the real garden, replace `beds` with test beds and `route.fulfill` it; answer every non-GET with `{"ok":true}` so autosave never reaches `data/garden.json`. Move the Beds date scrubber by setting the range input's value through the native `HTMLInputElement` value setter and dispatching `input` (React ignores a plain `.value =`).

### 3.6 Unit tests (tests/)
| File | Covers |
|---|---|
| `solar.test.ts` | NOAA sun position vs. reference, equinox sunrise azimuth, day length, southern hemisphere, clear-sky bounds |
| `shade.test.ts` | open ground sun hours/DLI, wall shadow, map rotation, deciduous leaf-on/off + skyline, placement avoids house shadow |
| `garden.test.ts` | water balance (drying, refill, drainage, sensor override, runtime↔depth), growth rates & frost warnings, tasks, plant-now, planning year, bed warnings, frost-date estimation, crop-specific refill points, canopy spread |
| `succession.test.ts` | slot scheduling after a crop, frost-bound refusal, fall window, date occupancy, removed crops stop using water, rotation, follow-ons, migration, soil advice/lime/sulfur/target pH |
| `health.test.ts` | degree-day cutoffs, squash-vine-borer stages & ETA, host filtering, TOMCAST table, Hutton periods, treatment reset |
| `today.test.ts` | agenda ordering (frost first), watering item, merged harvest items, digest, wet sensor suppresses watering |
| `survey.test.ts` | feet↔lat/lon round trip with rotation, anchor, canopy tile/quadkey for a known spot, crown separation/valley split/noise rejection, canopy→map placement + OSM leaf type, OSM length/height parsing, building import + duplicate flag + margin filter |
| `photogrammetry.test.ts` | exact homography, camera recovery (focal, position) and 42 ft height at 35°/55°/65° with roll, look-down angle, ≤ 5% median error with 1.5 px click noise, rejects nadir + collinear picks |
| `setup.test.ts` | onboarding checklist: sample detection/clearing keeps settings + own items, survey→check progression, drawing by hand skips the check, skips of optional steps, finished state |
| `lot.test.ts` | traced lot polygon: rectangle default, area, frame re-base keeps lat/lon, L-shape inside test, back to rectangle, suggested beds stay inside, imports on/off lot |
| `location.test.ts` | lat/lon snapped to the photo-placed lot when > 1 km off, small nudges ignored, frost-date staleness |
| `germination.test.ts` | tested rate vs age estimate, 12-month window judged at sowing time, 0 % and low-rate replacement, old-seed override, impossible values, shopping list |
| `sensors.test.ts` | HA entity grouping into devices (suffixes, helpers excluded), dry-soil agenda items |
| `lidar.test.ts` | payload encode/decode round trip, height field on the map frame, roof vs foliage blocking, sun under a raised crown, measured density |
| `skyphoto.test.ts` | EXIF/XMP parsing, local→UTC, sky segmentation incl. white walls, sun detection → heading, az/el ↔ pixel, photo sun hours |
| `review-fixes.test.ts` | 2026-11-06 code-review regressions: bad minutes rejected before a valve opens, one start per bed, racing closes log once, a failed stop reports 502 and keeps retrying, unreadable critical files refuse to load, no backwards archive range in early January, waterings filed on the site's local date, sky photos move with the map frame (mocks `server/ha.ts`) |
| `seedstart.test.ts` | seedling age & indoor sow date, own-seed vs bought vs sown, seed rows merged across beds with status by date, seed tasks done when sown, Today's week-ahead "sown" item, frost hold / cold-night note before planting out, tender window clamp + packet-date scheduling, plans move with frost dates, grouped bed checks incl. overlaps |

---

## 4. Architecture

```
src/core/   Pure TypeScript domain logic — no DOM, no Node APIs. Imported by BOTH the UI and the server.
src/ui/     React 19 SPA (Vite 8). Canvas map, hand-rolled SVG charts, Web Worker for sun maps.
server/     node:http API (no framework, zero deps), JSON file storage, HA client, schedulers.
scripts/    Dev/research tools (fake HA, canopy-height probe).
jardin/     Home Assistant add-on (config.yaml, Dockerfile, DOCS.md).
tests/      Vitest unit tests for src/core.
```

Data flow:
```
UI (store.tsx) ──GET/PUT /api/garden──▶ server ─▶ data/garden.json
   │  weather/season-weather/archive ──▶ server caches ─▶ Open-Meteo
   │  ha/value, ha/history, irrigation/* ──▶ server ─▶ HA REST (or demo sim)
   └─ computes agenda, water sims, growth, health locally (same core code the server uses)
server timers: valve shut-off (15 s) · auto-watering (5 min) · agenda/digest/frost/publish (5 min)
```

Conventions:
- Imports use explicit `.ts` extensions; **erasable syntax only** (`erasableSyntaxOnly`: no enums, no parameter properties, no namespaces) so Node can strip types.
- Layout units are **feet** (map origin top-left, x right, y down). Physics is **metric** internally (mm, °C, MJ, mol); display is imperial (°F, inches, gallons).
- Dates are local `YYYY-MM-DD` strings; `parseIso` returns local noon to dodge DST edges. Weather "today" comes from Open-Meteo in the site's time zone.
- Vite `base: './'` and the client builds API URLs relative to `document.baseURI` (`api/...`) so HA ingress path prefixes work; the server strips everything before `/api/`.

---

## 5. Data model (`src/core/types.ts`)

```
Garden { version: 1, site, beds[], journal[], notify, updatedAt }
Site   { name, lat, lon, widthFt, depthFt, northDeg, lastFrost "MM-DD", firstFrost "MM-DD",
         obstacles[], underlay? { dataUrl, x, y, widthFt, opacity } }
Obstacle = building { points[[x,y]], heightFt }
         | tree     { x, y, canopyRadiusFt, heightFt, trunkHeightFt, deciduous }
         | fence    { x1,y1,x2,y2, heightFt, transmittance }
Bed    { id, name, x, y, widthFt, lengthFt, heightFt, soilDepthIn, soil, mulched,
         plantings[], irrigation, soilTests?[], analysis? { sunHours, maxSunHours, dli, computedAt } }
BedPlanting { id, plantId, col, row, season, plannedOn?, plantedOn?, removedOn?, method, count? }
BedIrrigation { valveEntity?, moistureEntity?, sensorDry, sensorWet, flowGpm, efficiency,
                mode off|suggest|auto, windowStartHour, windowEndHour (end-exclusive, may wrap), maxMinutes, rainSkipIn }
SoilTest { date, ph, organicMatterPct?, n?/p?/k? low|medium|high|very-high }
JournalEntry { id, date, kind, bedId?, plantingId?, plantId?, qty?, unit?, text? }
NotifySettings { service?, dailyDigest, digestHour, frostAlerts, publishSensors }
IrrigationEvent { id, bedId, start ISO, minutes, depthMm, source manual|auto, note? }   (server-owned)
WeatherBundle { lat, lon, timezone, utcOffsetSeconds, today, daily[], hourly?, fetchedAt }
```

- `season` = the year of the spring last frost the planting belongs to (garlic planted in fall S is still season S in the scheduler; its interval runs into S+1).
- `Bed.analysis` is written by the UI after the growing-season sun map is computed (with `history: false` so it doesn't pollute undo). The server uses it to scale ET for shaded beds.
- `migrateGarden()` (`core/defaults.ts`) upgrades older saves: adds `journal`, `notify`, `soilTests`, and assigns `season` from `plantedOn` (via `seasonOfDate`) or the planning year. Run on load in both UI and server, and on every `PUT /api/garden`.
- `sampleGarden(today)` builds a demo: 80×100 ft lot, house/garage/oak/spruce/fences, Bed 1 planned for the planning season (incl. lettuce→beans succession, eggplant after last year's potatoes for a rotation warning, a soil test), and Bed 2 with fall crops planted **relative to today** so the Today/Health tabs have content in any month.

---

## 6. Core modules — algorithms, constants, sources

### 6.1 `solar.ts`
NOAA/Meeus low-precision solar position (azimuth clockwise from north, refraction-corrected elevation). `sunTimes` scans the solar day at 2-min steps (robust at high latitude). Clear sky: Kasten–Young air mass, Meinel DNI = 1361·0.7^(AM^0.678), DHI = 0.1·DNI·max(sin el, 0.1) + 15·sin el. PAR ≈ 2.05 µmol/m²/s per W/m² global.

### 6.2 `shade.ts`
- Sun direction on the map: map bearing = azimuth + `northDeg`; unit vector (sin, −cos) because y is down.
- Ray tests from (x, y, z0 = 1 ft): building prism → first edge intersection distance d, blocked if z0 + d·tan(el) < height (or point inside footprint); fence segment → same with transmittance; tree crown → 3D ray vs. ellipsoid (radius r, half-height (H−trunk)/2), any forward hit multiplies by τ.
- τ: evergreen 0.10, deciduous in leaf 0.20, leafless 0.65. Leaf-on = lastFrost − 14 d … firstFrost + 21 d.
- `computeSunMap`: grid sized to ≤ ~12 000 cells (`chooseCellFt`), 10-min steps (15 when > 4 dates), averages direct sun hours and DLI (beam × τ + diffuse × (0.55 + 0.45·open fraction)). Growing-season period = 8 evenly spaced dates across the frost-free season. Runs in `ui/sun.worker.ts`.
- `horizonProfile`: per 3° azimuth, highest blocked elevation (1° steps). `pointDay`, `pointYear` for the inspector. `instantShade` for live shadows.

### 6.3 `placement.ts`
Summed-area tables over sun hours, DLI, "meets target", and blocked/occupied cells (existing beds + 2 ft clearance). Score = mean sun + 2 × fraction meeting target; greedy non-overlapping top-K; both orientations.

### 6.4 `plants.ts`
40 crops: SFG spacing (`perSquare`, `span` 1/2), sun min/ideal hours, season, frost class, DTM, harvest days, indoor-start/transplant/direct-sow/fall-sow offsets (weeks vs. frost dates), succession interval, base/opt/max temps, bolting, FAO Kc (ini/mid/end), root depth, height, companions/avoid, notes; plus `EXTRA` table: feeder class, pH range, yield lb/sq ft, perennial flag. `ROTATION_YEARS` by family (Solanaceae/Brassicaceae/Amaryllidaceae 3, Cucurbitaceae/Fabaceae/Apiaceae/Amaranthaceae 2, Asteraceae/Poaceae 1). Values are typical home-garden figures — reasonable, not authoritative.

### 6.5 `schedule.ts`, `succession.ts`, `tasks.ts`
- `seasonFor(site, year)` (first frost moved to next year if it precedes last frost → southern hemisphere works). `planningYear`: once this season's first frost has passed, plan next year.
- `plantTimeline` derives start-indoors / transplant / direct-sow window / fall sow / harvest from frost dates.
- **Intervals**: start = plantedOn ?? plannedOn ?? ideal start; end = removedOn ?? start + DTM (×0.88 for transplants) + harvestDays + 7 (cleanup); perennials effectively infinite.
- **`scheduleSlot`**: windows = transplant [T−7, T+21] / direct-sow window / fall [F−7, F+14]; earliest candidate ≥ `earliest`; skips past clashing intervals in any shared square; refuses if maturity > latest (tender FF−7 d, half-hardy FF+21, hardy FF+60) except overwintering crops (hardy & DTM > 150, i.e. garlic).
- **Rotation**: same family in shared squares in a previous season within `ROTATION_YEARS` → warn; same family twice in one season → info.
- **Follow-ons**: every crop that schedules after the last crop in the square; score = 10 − gap/7, −8 same family, +3 legume/light after heavy feeder, +3 heavy after legume.
- **Tasks**: per planting (merged across squares with identical kind/bed/crop/date): start indoors, harden off (−7 d), prep squares (when a previous crop in the same squares ends within 45 days before), sow/transplant, side-dress heavy feeders at 40% and 75% of DTM, harvest window, perennial spring care.

### 6.6 `water.ts` (FAO-56 single-coefficient, root-zone depletion)
- Soils (FC/WP volumetric): sand .10/.04, sandy-loam .18/.08, loam .28/.12, clay-loam .34/.18, clay .40/.24, raised-mix .38/.12.
- Root zone = clamp(max planted root depth or 8 in, 6, bed soil depth). TAW = (FC−WP)·depth.
- Bed Kc = canopy-area-weighted crop Kc (stage fractions: initial < 0.2, development < 0.45 linear, mid < 0.85, late) + bare soil 0.35 / mulched 0.15. **Canopy spread**: squares × min(2.5, 1 + 0.25·max(0, height−1.5 ft)), growing in from 10%→50% progress; total capped at bed area.
- **Refill point** = most drought-sensitive active crop's FAO p (`MAD_BY_PLANT`, e.g. spinach 0.20, lettuce 0.30, tomato 0.40, squash 0.50; default 0.5).
- Effective rain: < 1 mm → 0, else 90%; forecast rain × probability. ET scaled by 0.5 + 0.5·(bed sun / open sun).
- Sensor: fraction of available water = (reading − dry)/(wet − dry), clamped 0–1.2, overrides depletion on today's row; recommendation uses the sensor state directly when present.
- Recommendation: water-now when projected depletion ≥ RAW unless probability-weighted rain over today + next 2 days ≥ 70% of the need (→ rain-expected); else first forecast day crossing RAW (water-soon).
- Runtime minutes = inches × sq ft × 0.623 gal / gpm / efficiency.

### 6.7 `growth.ts`
Thermal-time rate vs. catalogue conditions: ≤ base → 0.05; base→opt: min(1.3, (T−base)/(0.7·(opt−base))); opt→max: declines to 0.05; × (0.4 + 0.6·clamp(sun/ideal, 0.3, 1)). Transplants start at 12% progress. Frost thresholds: tender 1 °C, half-hardy −2 °C, hardy −7 °C. Warnings: frost, heat bolting (2nd day > max), cold nights for tender crops. Beyond the forecast, optional `normals` (same MM-DD last year) else catalogue rate.

### 6.8 `health.ts`
- Degree days °F, modified average with 86 °F upper cutoff, from biofix Jan 1 (Jul 1 south of the equator).
- Pests (`PESTS`): cabbage maggot (base 43: 200 first flies, 300 peak eggs), onion maggot (40: 250, 390), seedcorn maggot (39: 200, 600), Colorado potato beetle (50: 185, 400), European corn borer (50: 375, 550), squash vine borer (50: 900, 1000), Japanese beetle (50: 1000). **High** while within an event…last event + `activeDd`; **watch** if next event projected within 14 days (forecast, then last year's weather as normals). Only pests whose hosts are in the current season's plan are shown. Thresholds are approximate US extension figures.
- Diseases from **hourly** forecast data (`wetnessByDay`: wet hour = RH ≥ 90% or precip ≥ 0.1 mm):
  - Late blight — Hutton criteria (2 consecutive days, min ≥ 10 °C and ≥ 6 h RH ≥ 90%), past 7 + next 7 days.
  - TOMCAST — daily DSV 0–4 from wet hours × mean wet temperature (standard table), accumulated since max(last treatment, first tomato planting, 21 days ago); high ≥ 15, watch ≥ 10 or forecast total ≥ 15.
  - Powdery mildew (cucurbits) heuristic: days with mean 20–30 °C, mean RH ≥ 50%, rain < 2 mm (≥ 8 high, ≥ 4 watch of the 14-day window).
  - Downy mildew (basil/cucumber/melon) heuristic: ≥ 6 wet hours at 12–23 °C (≥ 5 high, ≥ 2 watch).
  - Blossom drop for flowering tomato/pepper/eggplant/bean: min < 13 °C, max > 32 °C or min > 24 °C.

### 6.9 `soil.ts`
Target pH = intersection of planned crops' ranges (median of midpoints if none). Lime lb/100 sq ft per pH unit: sand 3, sandy-loam 4.5, loam 6, clay-loam 7.5, clay 8.5, raised-mix 5 (max 5 per application). Elemental sulfur: 1 / 1.25 / 1.5 / 2 / 2.5 / 1.5 (max 2 per application). N/P/K and organic-matter advice (OM target ≥ 8% raised beds, ≥ 4% in-ground). Compost top-dress volume; Mel's-mix fill volume.

### 6.10 `today.ts` (agenda engine — shared by UI and server digest)
Priority 0 frost (next 48 h, ≤ crop threshold + 1 °C, planted non-perennials) · 1/2 heat (≥ 32 °C within 3 days) · watering per bed (`evaluateBed`) · harvest-ready (growth sim; perennials only "as needed" in season) · due tasks (≤ 3 days ahead, ≤ 21 days overdue; side-dress/prep hidden once journaled) · pests/diseases (high = 1, watch = 2) · soil jobs (10 weeks before last frost, or after first frost) · plant-now opportunities. `agendaDigest` → notification title/body.

### 6.11 `weather.ts`
Open-Meteo forecast: daily (Tmax/Tmin/precip/precip-prob/ET₀/radiation/sunshine/weather code) + hourly (temp, RH, precip), `past_days=30`, `forecast_days=16`, `timezone=auto`. Archive API for history. `fetchSeasonWeather`: archive from biofix to today−6 + forecast, plus last year as normals. `estimateFrostDates`: median last spring / first fall ≤ 0 °C over the years supplied (hemisphere-aware).

### 6.12 `simulate.ts`, `journal.ts`, `bed.ts`, `defaults.ts`, `util.ts`
Season replay with ideal auto-irrigation (refill whenever the crop-specific refill point is crossed), yields vs. expected, companion/sun/height/rotation warnings, migrations/sample data, small date/unit helpers.

---

## 7. UI notes (`src/ui/`)

- `store.tsx` — single context: garden, autosave (700 ms debounce), server probe, weather (1 h server cache), season weather, sensor readings (60 s), irrigation status (15 s), sun maps (two workers: selected period + always-on growing season), bed `analysis` caching, tab persistence (`localStorage jardin.tab`), **undo/redo** (80 snapshots, edits within 700 ms coalesced; bookkeeping outside React updaters because StrictMode double-invokes them).
- `components/Chart.tsx` — generic SVG line/bar/stacked chart sized to its container (pixel-true text), hover crosshair + tooltip, legend for ≥ 2 series, reference lines, forecast band. `SunPath.tsx` — polar sun-path + skyline.
- Colours follow the dataviz skill's validated reference palette (`--series-1..4` in fixed order), reserved status colours always paired with an icon + label (`components/Field.tsx` `Status`), and a single-hue amber ramp for sunlight magnitude with separate light/dark steps (`sunColors.ts`). Canvas reads CSS tokens at draw time; `useThemeVersion` redraws on theme change.
- Views are self-contained files in `views/`. `SiteView.tsx` is the largest (canvas editor, tools, overlays, inspector, placement, measure, underlay).
- **Site & sun page (rebuilt 2026-11-06 after the user found it unusable)**: full-height map on an **aerial photo** (Esri World Imagery tiles, z≤19, loaded straight from the browser — `core/tiles.ts` places Web-Mercator tiles on the rotated feet-based map via an affine per tile; `ui/imagery.ts` caches images) + a five-step side panel with Back/Next: **Your yard** (address search via `/api/geocode` → Nominatim, or paste lat,lon / GPS; lot size; drag the photo = move `site.geo`; rotate slider = `northDeg` re-anchored at the lot centre) → **Trees & buildings** (SurveyPanel import, no pin/nudge any more since the photo *is* the reference; or draw) → **Heights** (list with compass position, ? = unchecked estimate, photo-measure opens as a split pane) → **Sun** (shade darkens the photo by missing hours up to 8 h; 6 h solid / 4 h dashed yellow contour lines via marching squares; hover readout; click = PointInspector; shadows-at-a-time mode) → **Beds** (find spots / draw). Ticks: `core/setup.ts` (Next records `garden.setup.confirmed`). Outside the lot is dimmed; obstacles drawn white/green with dark halos so they read on photos; "Aerial photo" toggle falls back to the old flat ground. Wheel/±/fit zoom, drag-to-pan. Sun recompute ignores geo/underlay changes (store siteKey). Settings clears `geo` if lat/lon moves > ~500 m. Side-panel pieces live in `views/SitePanels.tsx`. **Polygons (2026-11-06):** the lot can be traced as a polygon (`site.boundary`; `core/lot.ts` — `setBoundary` re-bases the map frame by whole feet so the outline starts at (0,0) and widthFt/depthFt become its bounding box, moving obstacles/beds/geo/underlay with it; `inLot` is used by imports, placement (`PlacementOptions.boundary`), hover and off-lot styling; sun shading and contour lines are clipped to it). Buildings are drawn by clicking corners (a drag still makes a box). Selected buildings (Trees/Heights) and the traced lot (Your yard) show corner handles: drag to move, drag the + midpoint to add, double-click to remove; corners snap to nearby lot/building corners. Enter/Backspace/Esc finish/undo/cancel a trace. Searching a new address drops the outline. With an outline, the Your-yard drag pans instead of moving the photo; the rectangle + photo-drag + rotate path stays under "Or use a plain rectangle".
- Timezone: clock times show in the garden's time zone (`format.ts fmtTime(t, weather.timezone)`).
- **App-wide UX pass (2026-11-06)**: line-icon set (`components/Icon.tsx`; emoji stay for crops/weather). Top bar = 8 section tabs (Today, Site & sun, Beds, Plan, Water, Health, Weather [id `forecast`], Journal) + undo/redo, weather chip (→ Weather), save dot, gear → Settings. Under 900 px the tabs become a fixed **bottom bar** (main gets bottom padding). **Simulate is no longer a tab** — `SimulatePanel` sits at the bottom of Plan (stored `jardin.tab = 'simulate'` maps to Plan). Every page starts with `PageHeader` (title, one-line context, actions); `SeasonPicker` is shared by Beds/Plan/Journal; empty pages use `EmptyState` (what the page is for + the next action) — all in `components/Page.tsx`. `openSiteStep(step)` in the store opens Site & sun at a setup step.
  - **Today**: hero with 5-day strip; **setup card** (5 step dots from `core/setup.ts`, "Next: …", or "You're looking at a sample garden → Set up my yard"); **frost-date check** card when `frostDatesStale(site)`, one click estimates from 10 years of Open-Meteo archive (`ui/frost.ts useFrostEstimate`); harvest items for the same bed are grouped into one "Ready to pick in Bed N" row with per-crop Log.
  - **Beds**: opens each bed on the season in its ground now (current year if it has live plantings and today is in range) else the planning year; squares are soil-coloured and only show shade (`--shade`, relative to the bed's sunniest square, with hour labels where ≥ 1 h less) when sun varies ≥ 1 h across the bed; grid key + "top of the grid faces <compass>"; bed panel = plan summary first, size/soil/**Delete bed** in a collapsed "Bed details".
  - **Plan**: "Growing now" shows plain status (Just planted / Growing · n% / Nearly ready / Ready to harvest / Past its best / Established) instead of raw stage + % (which ran to 749 % for perennials). Empty season → EmptyState; tasks + simulation hidden.
  - **Water**: sensor/valve/calibration/system settings in a collapsible card (open by default when nothing is configured). `Chart` skips repeated x labels (hourly sensor data labelled by day).
  - **Settings**: max 860 px wide; location shown read-only with "Change on Site & sun" (hand-entered coordinates under a disclosure); editing frost dates by hand records `frostAt`; reset-to-sample is in a separate danger zone.
- **Location bug fixed (2026-11-06)**: the user's saved garden had `site.lat/lon` still at the sample's Philadelphia while the photo (`site.geo`) and traced lot were somewhere else — so weather, frost dates, sun and timezone were all for the wrong place (an older version moved only `geo`). `migrateGarden → syncLocation` now snaps lat/lon to the lot centre whenever they're > 1 km apart (and the store saves immediately); `site.frostAt` records where frost dates came from (sample sets it), and searching a new address on Site & sun auto-re-estimates them when > 40 km away.
- **Phones & touch (2026-11-06)**: `ui/touch.ts` (`isTouch`, `Click`/`click` for copy). Under 900 px inputs are 16 px (no iOS zoom), `(pointer: coarse)` raises tap targets to ~40 px. Site map: pointer map → **pinch zoom / two-finger pan**, finger-sized handles (`hitK`), corners/trees placed on release so a drag pans, double-tap = double-click; map key collapses to a button. Beds: plant palette = swipeable chips (≤700 px), square panel = bottom sheet (`.side-col.sheet`), squares shrink to fit (`--sq-min`). Tables: `.table.stack` → cards, others scroll with a sticky first column. **Not yet verified:** tap-to-trace corners via automated touch (taps didn't register in a Playwright CDP test — check on a real phone).
- **Linked HA sensors + Pushover (2026-11-06)**: `garden.sensors: LinkedSensor[]` (temperature / humidity / soil moisture per device, optional `dryBelow` %). `core/sensors.ts groupSensorEntities` groups `sensor.<device>_<kind>[_N]` entities into devices (forecast/statistics helpers excluded). Today shows a Sensors card (`ui/sensors.tsx`, polls `/api/ha/entities` every 5 min); `buildAgenda` adds "soil is dry" items from `sensorValues` (server reads them for the digest). Notifications: `notify.via = 'ha' | 'pushover'`; Pushover keys live only in `data/pushover.json` (or `PUSHOVER_TOKEN` / `PUSHOVER_USER`), set via `PUT /api/pushover`, never returned to the browser.
- **LiDAR shade source (2026-11-06)**: `server/lidar.ts` finds USGS 3DEP datasets covering a point (catalogue `hobuinc/usgs-lidar` resources.geojson, cached 30 days as `data/lidar-index.json`), walks the EPT octree **lazily** (only hierarchy files over the box — loading the whole hierarchy of a 190-billion-point dataset never finishes), decodes LAZ with **laz-perf** (first runtime dependency; Dockerfiles now copy `node_modules`), and builds a 0.6 m grid (processing **v3**, 2026-11-06):
  - **ground** = mean of class-2 returns, holes filled; **top** = highest return above ground.
  - **crown base** = the largest vertical gap ≥ 2.5 m below 70 % of the local top, pooled over 3×3 cells (so shrubs/trunks under a tree don't pull the crown to the ground); no gap → 10th percentile.
  - **solid** (roof) only when a cell is single-echo (< 12 % multi-return), thin (10–90 % spread < 1.5 m), ≤ 18 m tall, and ≥ 4 of its 8 neighbours are candidates too. v1 used single-echo alone, which turned ~1,000 bare March treetops on one lot into opaque "roofs" from ground to top.
  - **ext** = measured canopy extinction per metre of crown, Beer–Lambert from the 3×3 share of returns stopped above ground: `−ln(1 − min(0.97, interception)) / max(1.5 m, top − base)` (uint8 × 200 in the payload; optional, older caches lack it).
  - Cache files are `lidar-v3-<dataset>-<lat5>_<lon5>_<r>.json` — bump the prefix whenever processing changes. Radius clamped 30–200 m; concurrent requests deduped.
  Cached per dataset/lat/lon/radius in DATA_DIR; `GET /api/survey/lidar?lat&lon&radius[&dataset]`. `core/lidar.ts`: payload encode/decode (base64 int16 dm), `toHeightfield(site, grid)` → map-feet grid, `heightfieldTransmission` marches toward the sun (terrain & solid block; foliage `exp(−ext·leaf·path)` between crown base and top, with `leaf` = `CROWN_K_LEAF_ON` 1.3 / `CROWN_K_LEAF_OFF` 0.7 multipliers on the measured density; scans without `ext` fall back to 0.063/ft; anything under 2 ft is ignored). `shade.ts`: `setHeightfield` registry + `site.shadeSource === 'lidar'` → `compileObstacles` drops traced trees, marks traced buildings `noShade` (still block planting), keeps fences, and `transmission` folds in the height field — so sun map, placement, point inspector, Weather bed light all use it. Store fetches/decodes once, re-projects when geo/north change, and posts `hf` to the sun worker. UI: Trees step "Laser scan" panel (fetch, Use the scan / traced, yard comparison, height overlay on the map). Tried on one lot (leaf-out, 11.6 pts/m², ground + unclassified classes only). Yard average (Apr–Oct): traced shapes 7.2 h; scan v1 4.8 h → **v3 6.3 h**, 6 h+ area 57 %; the area south of the house averages ~7.7 h of shade, mostly from 50–100 ft canopies inside the lot itself. **Not validated against ground truth** — a real 360° photo there is the check.
- **360° sky photos (2026-11-06)**: Sun step → "Sky photos (360°)". `core/skyphoto.ts`: EXIF/XMP reader (DateTimeOriginal, OffsetTimeOriginal, GPS, GPano PoseHeading), `localToUtc` (garden time zone via Intl when the camera has no offset), `classifySky` (sky score = blue-weighted brightness, Otsu threshold; low bright patches not joined to the sky overhead → obstruction; on clear days low *neutral* bright pixels → walls), `findSun` (largest compact blown-out blob) + `headingFromSun`, `photoSun` (walks `daySamples` across the mask, ±0.25° window). Equirect convention: centre column = heading, azimuth increases to the right, row 0 = zenith. Images are downscaled to ≤ 4096×2048 in the browser and stored as `DATA_DIR/photos/<id>.jpg` (`PUT/DELETE /api/photos/:id`, `GET /api/photos/:id.jpg`); `site.skyPhotos` keeps metadata, heading (+ source camera/sun/manual), threshold and the result. Inspector (`ui/views/SkyPhotos.tsx`): photo with not-sky tint, Jun/equinox/Dec sun paths with hour marks, compass, the shade model's skyline (`horizonProfile`) for alignment, direction & sky sliders, monthly bars, model comparison. A photo inside a bed (±1.5 ft) **overrides** `bed.analysis` (`source: 'photo'`). Verified end to end with a panorama rendered from the LiDAR scan at Bed 2: heading recovered from the sun 200.1° (true 200°), GPS placed it in the bed, 7.0 h measured vs 7.3 h model. Not yet tried with a real camera file; pitch/roll from GPano are read but not applied (cameras auto-level).
- **Crop sprites (2026-11-06)**: pixel-art crop pictures replace the emoji wherever a crop is shown (Beds palette/squares/timeline/plan, Plan tables + timeline, Today agenda/harvest/bed cards, Health "Affects", Journal yields, Simulate, Weather). `components/PlantIcon.tsx`: `PlantIcon` (img sized 1.25em to the surrounding text, emoji fallback), `PlantSvgIcon` (`<image>` for the SVG timelines), `plantSprite(id)`; sprites are `ui/sprites/<plant-id>.png` (64 px, 96-colour palette, ~60 KB total) picked up by `import.meta.glob`. 61 of 65 plants have one — strawberry, marigold, nasturtium, sunflower still use emoji; `<option>` lists and the notification digest keep emoji too. `AgendaItem.plantId` carries the crop to the UI. Source sheets (from the user) are in `art/` — the checkerboard is painted into the JPEGs, so sprites were cut by flood-filling neutral grey/black from the edges plus removing enclosed checker pockets; 24 crops were added to the catalogue from the sheets (2026-11-06): jalapeño, cayenne, habanero, poblano, banana pepper, tomatillo, okra, sweet potato, peanut, Brussels sprouts, kohlrabi, bok choy, collards, arugula, celery, parsnip, bulb fennel, asparagus (perennial), pumpkin (span 3), watermelon (span 2), rosemary, oregano, lavender, bay laurel (last four perennial). Each has `EXTRA` (feeder/pH/yield) and `MAD_BY_PLANT` entries (FAO-56 Table 22 p where listed); pest/disease hosts extended (cabbage maggot → new brassicas, corn borer + blossom drop → chillies/tomatillo, squash vine borer + mildews → pumpkin/watermelon, Japanese beetle → okra). `fennel`, `celery`, `parsnip`, `oregano` were already named in older companion/avoid lists and now resolve. Unused sprites still on the sheets: yellow squash, shallot, edamame, yardlong bean, Malabar spinach, endive, mizuna, honeydew, a purple tomato and a Thai chilli. Cherry tomato is a composite of three tomato sprites.
- **15 more crops (2026-11-10)**, picked from a review of the rareseeds 2026 catalogue (zone 8 fit, decorative plants ignored): Southern pea (`cowpea`), `yardlong-bean`, `malabar-spinach` (new family Basellaceae, no rotation rule), `amaranth` greens, `fava` (spring-sown, no `fallSowWeeks` so it isn't treated as a fall follow-on), `edamame`, `butternut` (C. moschata — chosen for squash-vine-borer resistance), `yellow-squash` (crookneck/pattypan), `mizuna` (mustard greens), `daikon`, `napa-cabbage`, `ground-cherry`, `bitter-melon`, `sour-gherkin`, `garden-huckleberry`. Sprites are from `art/veg-sprites-4.jpg` (same cutting method, all 15 present). Each has `EXTRA`, `GERM`, `GERMINATION`, `SEED_LIFE_YEARS`, `MAD_BY_PLANT` entries and is in `UNUSUAL` (autofill nudge); pest/disease hosts extended (cabbage maggot, bean beetle/Japanese beetle, Colorado potato beetle, squash vine borer, powdery/downy mildew). Growing figures are typical extension/seed-company values, not tuned to this site. Library is now 80 plants.
- **Seed starting (2026-11-06, user request: "check that you're starting something from seed indoors … tell you the right time to start … and have it come out into the garden at the right time … so it avoids frost")**:
  - Model: `BedPlanting.bought?` (transplants bought as plants) and `sownIndoorsOn?`. A transplant of a crop with `startIndoorsWeeks` that isn't `bought` is raised from your own seed (`core/seedstart.ts startsIndoors`) — older gardens keep working (absent = own seed).
  - Timing: seedling age = `startIndoorsWeeks + transplantWeeks` (tomato 9 wk, pepper 12, broccoli 5); sow indoors = plant-out − age; pot up at +3 wk for ≥ 7-week starts; harden off the last week. `PlantType.germ` (soil °F range, days to sprout, tip) for 56 seed-grown crops; the catalogue throws if a crop can be started indoors without it.
  - Frost: tender transplants never go out before last frost + 7 days (`plantingWindows`), and `scheduleSlot` now picks each window's usual date (the packet's transplant date) instead of the window's first day — so new plantings are a week later than before. Today checks the 16-day forecast (`plantOutCheck`): frost (crop tolerance + 1 °C) within 7 days of plant-out turns the task into a "Wait to plant out … °F forecast" item (category frost, no action); for tender crops, nights below the crop's base temperature add a "wait or cover" note. Frost-tender direct sowing gets the same frost hold.
  - Frost dates move the plan: `withFrostDates` (defaults.ts) shifts every planned, unplanted planting of this season or later by the change in last frost (spring) or first frost (fall); used by the frost estimate (Today/Settings/Site) and hand-entered dates in Settings. Frost dates are still the **median** (50 %) — the forecast check covers late frosts.
  - UI: Beds palette "Start new plantings: the usual way / sow seed in the bed / start from seed indoors / buy plants"; planting panel "How it starts" + a Seed starting timeline (sow, pot up, harden off, plant out, with germination conditions) and "Sown today"/date. Plan has a **Seed starting** card (`views/SeedStart.tsx`: one row per crop × plant-out date, merged across beds, cells to sow with 25 % spares, status upcoming/due/late/sown/planted with "Sown today"/Undo, "How to start seeds" disclosure). Today: start-indoors items a week ahead with "Sown today" and the cell count; harden-off items log to the journal; a "Seedlings indoors" side card. Gantt indoor bars only for own-seed plantings, from the actual sowing date.
- **Decluttering (2026-11-06)**: Today — task titles lost the "Kind:" prefix, one soil-test reminder for all untested beds, empty beds share one card of chips. Plan — tasks are one row per day × kind × bed listing the crops (seed tasks live in the Seed starting card; the repeated feed/prep how-to is a footnote), "Plant now" is grouped chips, the past-year simulation is a closed disclosure. Beds — bed checks are one line per crop/pair with a square count (`warningLines`; sun ranges merged; overlapping plantings now flagged), first 4 shown; the palette key line is gone; Soil is a disclosure (open when an amendment is due). Water — the sensor/valve/system form is closed until "connect one" is clicked.
- **Sun heatmap (2026-11-06)**: the Sun step's average map defaults to a **heatmap** (`SiteView` `HEAT_STOPS`/`heatColor`/`paintHeat`): one amber hue, dark = shade → bright = sun, saturating at `HEAT_MAX_H` = 10 h, alpha 200 over the aerial photo, clipped to the lot; 6 h / 4 h contour lines turn white on it. The map key has a Heatmap / Shade toggle (persisted as `jardin.sunStyle`; Shade = the old darken-the-photo style), a gradient with 0–10+ h ticks and shade / part shade / part sun / full sun bands (CSS `.heat-legend`, `.heat-bands`, `.heat-toggle`).
- **Bed grid pictures + merged squares (2026-11-07, user: "images should be a bit larger … future planning dates should be larger, but still have color dimmed"; "when a crop takes up multiple squares, those squares merge")**:
  - Sizing: `.sq` is a size container (`container-type: inline-size`), so the grid's crop pictures are sized in `cqi` and scale with the square, phones included (the old fixed px sizes and the ≤900 px `.sq-icon` override are gone). In-ground/planned crop = 60 cqi; next crop due (`.sq-next`) = 46 cqi with only the picture dimmed (`opacity .5`, `saturate(.7)`) and its date in `--text-secondary` at full opacity; emoji fallbacks use `font-size` in cqi. Bug behind the request: `.sq-next span:first-child` never matched the sprite `<img>`, so next-due sprites were drawn ~12 px (1.25em of 10 px text).
  - Merging (`BedsView.tsx`, just before the grid): a planting with `span ≥ 2` draws as **one tile** over its squares (`tileSize` keyed by the top-left square, `covered` squares skipped) when, on the date shown, every square of it is either occupied by it (`occ`) or empty with it as the next crop (`nextGrid`). Otherwise — e.g. another crop overlaps one of its squares — it falls back to one square each (picture + faint `.cont` copies) so nothing is hidden. Tiles are clipped at the bed edge (3×3 pumpkin in the last two rows → 2×2). Every square now gets an explicit `gridColumn`/`gridRow`; merged tiles get `aspect-ratio: cols/rows` (sizes rows that hold only the tile, e.g. a 2-wide bed) plus `.sq.merged { align-self: stretch }` to cover the gap exactly. A click still targets one square — the clicked quarter of the tile (keyboard → top-left) — so you can schedule a 1-square crop after the squash in one corner; the tile shows as selected when any of its squares is. Shade = mean sun of its squares; the "n plantings" badge = max over its squares; `aria-colspan/rowspan` set.
  - Verified with Playwright on made-up beds (§3.5): squash/pumpkin/watermelon tiles, the overlap fallback, a 2-wide bed (tile 147×147 = 2×72 + 3 px gap), a quarter-click opening "Square B2", 390 px phone, light + dark.
- **Ported from the cloud branch (2026-11-07)** — commit `a196ff5` "Round 3" on `claude/jardin-garden-app` was written by a stray cloud session against the Nov 5 code (`ce35108`). Reviewed file by file against this copy; ported by hand, adapted to the local code:
  - **Saving across devices** (`store.tsx`, `api.ts`, `App.tsx`, `server/index.ts`): each save carries `X-Jardin-Base` (the `updatedAt` it was built on); the server 409s if someone else saved since. Conflict → amber banner (Load their version / Keep mine; "Keep mine" sends `X-Jardin-Overwrite` so the server snapshots theirs first). A 409 with only automatic changes pending (bed sun analysis, `history: false`) silently takes the server copy. Saves are one at a time (`saveChain`), retried with backoff (4 s → 60 s) when the server is unreachable ("Not saved — retrying"), flushed with `keepalive` on `pagehide`/hidden, and an idle tab picks up other devices' saves on becoming visible or every 60 s ("Updated with changes saved on another device"). `savedGarden` (the object last saved/loaded) replaces the old `dirty` flag, so undoing back to the saved state shows "Saved". The migration's location fix still saves straight away (the raw loaded copy counts as unsaved).
  - **Automatic backups** (`server/store.ts` `snapshotGarden/listBackups/readBackup`): a copy of `garden.json` before the first save of each day and before any save that deletes a bed, an obstacle or the lot outline, or > 10 plantings / > 5 journal entries ("big change", at most one per 5 min so one-by-one deletions don't push the daily copies out). Newest 20 kept. Settings → Your data → "Automatic backups on the server" lists and restores them (undoable). Would have caught the Nov 6 house/tree/beds loss.
  - **Bed resize no longer deletes plantings**: `NumberInput commitOnBlur` (commits on blur/Enter, clamped — typing "12" used to pass through "1" and delete every planting outside column A). Plantings that no longer fit are kept and flagged (`plantingsOutside`, a "bad" bed check, and a "Remove them" note that opens Bed details). `commitOnBlur` also on Site bed/lot sizes and Settings lat/lon/lot size (each keystroke used to trigger a sun recompute).
  - **Beds**: palette filter chips (All / Plant now / Fits sun / Cool / Warm); **drag to paint or erase** across squares with a mouse or pen (one toast per stroke; a click on a busy square still queues after its crop, a drag skips busy squares; placements are computed inside `update` so squares in one stroke see each other; merged tiles resolve to the quarter under the pointer). Touch keeps one tap = one square so a finger still scrolls the page. **+ Succession** in the planting panel (`nextSuccession`: same crop `successionDays` after the latest in its chain, nearest free square; keeps `bought`). `updateBed` is a no-op when nothing changes. Toasts float (fixed, above the phone tab bar).
  - **Seeds & plants** card on Plan (`core/seeds.ts`, `views/SeedsPanel.tsx`, `Garden.seeds: SeedPacket[]`): what the season still needs — own-seed starts use `startsIndoors`/`sowIndoorsDate`/`cellsFor` from seedstart.ts so the numbers match the Seed starting card (seeds = 2 per cell, or more for poor germination; plantings already sown indoors are skipped); direct sowing = plants ÷ germination × 1.25; bought transplants, seed potatoes/garlic (sets), sweet-potato slips, asparagus crowns, strawberry/mint plants as "Buy". Germination and seed-life planning figures cover the 24 crops added on Nov 6 too. Seed box (variety, packed-for year, full/half/low/empty; past-life packets flagged with a paper-towel test tip); "Copy shopping list". Sample garden has 4 packets.
  - **Germination tests** (2026-12-02): optional `SeedPacket.germination {date, tested, sprouted}` (no migration; impossible stored values are ignored). A test counts through `GERM_TEST_MONTHS` = 12 after its date, judged on the day the seed is sown (never earlier than today). While it counts, its rate replaces the age estimate (floor `GERM_FLOOR` = 10%) and ≥ `GERM_REPLACE_BELOW` = 50% clears "Old seed"; under 50% the status is "Replace seed" and the count is for fresh seed. A failed packet whose crop needs no seed this season (and has no other usable packet) is still listed to replace. An expired failed test leaves a "test again" note.
  - **Today**: "Coming up" side card (`upcomingTasks`: jobs after the agenda's horizon — 3 days, 7 for seed starting — up to 14 days, journaled feed/prep/care/harden-off hidden). Today **works without weather** (stand-in bundle: tasks, seed starting and harvest items still show; weather alerts paused with a Try again; bed cards fall back to the sensor or hide the meter).
  - **Plan**: "Print plan" (print CSS hides chrome, buttons and the seed box); "Growing now" is one row per sowing (×n squares). **Journal**: search across all seasons (all words must match text, crop, bed, type or date); "Add entry" disabled when there's nothing to save. **Settings**: importing a JSON file asks first and the file input resets.
  - **Server**: malformed JSON bodies → 400; auto-watering errors (HA unreachable) no longer use up the day — retried while the window is open; hand-watering notes trimmed to 200 chars; corrupt irrigation events (NaN depth/time) are skipped by the water model. `scripts/fake-weather.ts` seeds `weather-cache.json` for offline runs.
  - **Not ported** (local was already as good or safer): the cloud's valve-safety rewrite (local has the `starting` reservation and shared closes from the Nov 6 review); its `readJson` that moves a corrupt file aside and **starts from defaults** (local refuses to load a corrupt `garden.json`, which is safer); its local-date water fix (already here); its plain-words growth labels (local has `growthStatus`).
  - Tests: `tests/round3.test.ts` (12) and `tests/server-sync.test.ts` (5, spawns the real server). Verified in the browser on a copy of the user's garden (separate server on :8857, no HA/Pushover secrets): drag-paint 6 squares, succession chain, resize 8→3→8 ft keeps all 13 plantings, seed box add, two-tab conflict → Keep mine → "overwrite" backup → idle tab picks up the change, restore from backup, journal search, 390 px phone (tap paints one square; toast above the tab bar).
- **Beds date slider, placement fixes, move, photo rotation (2026-11-07 evening; user: "the Bed 1 slider needs more indication or explanation as to what it is / what it does", "debug the Beds tab and the placement and editing of the plants", "in 'Your own plan or photo' we need to be able to rotate photo")**:
  - **Placement bug**: the date shown silently acted as "plant no earlier than", and each placement then jumped the grid to the new crop's date — so the *next* crop was pushed late or refused ("Past Winter squash's planting windows"). The user's real Bed 4 shows it: lettuce, spinach, kale, chard, carrots and turnips all planned 2027-04-29. Now `scheduleNear` (`core/succession.ts`): first free slot in the crop's windows from the date shown (so sliding to September plans fall crops), else the first free slot from today (`earlierThanShown` → toast says "nothing fits after <date>"); a season that's already over has no "not before today" so past crops can be recorded. The grid **no longer jumps**; the toast has a "Show <date>" button instead.
  - **DateScrubber** (`BedsView.tsx`): "Showing Bed 1 on <date>" + one line of explanation; custom track (native range input over a decorated rail, thumb-radius inset so marks line up): month ticks/labels, frost-free band, last/first-frost markers **at their true positions** (the old labels were just spaced evenly), a today marker, and — while a crop is picked — its planting windows (merged when transplant/direct overlap) plus a legend. The global focus outline that drew a green box round the old slider is replaced by a thumb ring.
  - **Grid hint bar** above the grid (fixed height, so picking a crop no longer shifts the grid) says what a click does now: plan <crop> (with its window dates), erase, or move; Done/Cancel; Esc clears the brush or move.
  - **Move**: planting panel → Move → click the target square (top-left for 2×2/3×3); `canMoveTo` keeps the dates and refuses squares off the bed or busy during the planting's interval.
  - Eraser toasts what it removed (with the undo shortcut) or "Nothing planned there…". CSS fixes: palette rows were squashed to the global 32 px button min-height (second line overlapped the next crop) → `flex-shrink: 0`; the dashed "planned" outline hid the selected/hover outline on planned squares. Phone tab-bar buttons had no accessible name (label span hidden) → `aria-label`.
  - **Own plan/photo rotation** (`SitePanels.tsx UnderlayPanel`, `site.underlay.rotDeg`): ⟲90° / slider / 90°⟳ / degrees field / Straighten; drawn turned about its centre (`SiteView` canvas), so offsets, width and Measure → Scale photo (scales about the measured point, centre included) keep working.
  - `vite.config.ts` proxy target can be overridden with `JARDIN_API` (used to point a second dev UI at a test server on a copy of the data). Tests: 4 new in `succession.test.ts` (129 total). Verified on a copy of the user's garden (separate server), desktop dark, 390 px light.
- **Turned beds + press-and-hold menu on the Beds grid (2026-11-08; user: "Should be able to rotate beds— and click and hold plants in bed for more options")**:
  - **`Bed.rotDeg`** (optional, degrees clockwise about the bed's centre; `x, y` stays the top-left *before* turning, like the photo underlay). All map geometry goes through **`src/core/bedgeo.ts`**: `bedToMap` / `mapToBed` (bed feet u = across/columns, v = along/rows), `bedCorners`, `inBed`, `bedBounds`, `bedSquareCentres`, `dirOnBed`, `normAngle`, `edgeAngles`, `snapBedAngle`. Users switched over: map drawing + hit-test (`SiteView`), per-bed season sun cache (`store.tsx`, `bedsKey` includes the angle), `sampleBedSun` (`SitePanels`), per-square sun on the Beds grid (`BedsView sunAt`), `photoInBed` (`skyphoto.ts`), bed-corner snapping (`PhotoMeasure`), "Find spots" keep-clear (`placement.ts`: a turned bed blocks only cells near it, not its bounding box), and tall-crop shading in `bedWarnings` (shadow direction turned into grid coordinates). The Beds grid itself always draws unturned; its key says which compass way the top faces and that the bed is turned.
  - **Site & sun → Beds step**: a selected bed shows a round **turn handle** off the side that's the top of its grid (label shows name · angle). Dragging snaps within 3° to square, 45°, the lot's edges, nearby (≤ ~40 ft) building walls and fences, and other turned beds' angles; Shift/Alt turns freely in 0.5° steps. The bed card has `BedTurn` (`SitePanels.tsx`): ⟲90° / slider / 90°⟳ / degrees, "Square to the map (0°)", and "Line up with the lot (N°)" (longest lot side, picking the equivalent angle nearest the current one so the grid doesn't flip).
  - **Press and hold** (480 ms, `HOLD_MS`) a square with a crop — in the ground on the date shown, else the next one due — or **right-click**, or the menu key / Shift+F10, opens `PlantMenu` (`BedsView.tsx`): header (crop, squares, dates, planned/in/pulled), chips to switch between the square's crops this season, Planted today / Pulled today, Move…, Plant more <crop>… (picks it as the brush), Another sowing N days later (`successionOf`, shared with the planting panel), a ± plants-in-square stepper (keeps the menu open), the top 3 follow-on crops when nothing is planned after it yet, Dates, harvest & details… (opens the side panel), Remove. Moving > 8 px or lifting early cancels the hold (so a finger still scrolls the page); the click that ends a hold is swallowed (`heldClick`). With a brush picked, a held mouse button paints, so on desktop only right-click opens the menu then (touch hold still works). The menu goes below, above, or beside the square, scrolls inside on a phone rather than covering the square, and closes on Esc (focus back to the square), Tab, a press elsewhere, scroll or resize. Arrow keys / Home / End move between its items.
  - Toasts gained an **Undo** button (`toast.undo` → store `undo()`): placements, the eraser and menu actions. Note the store coalesces edits less than 700 ms apart into one undo step.
  - Tests: `tests/bedgeo.test.ts` (7; 136 total). Verified on a copy of the data (test server :8790 + Vite :5181): handle drag, snapping, Shift, lot line-up, +90°; the hold menu with mouse hold, right-click, keyboard, simulated touch hold vs. scroll, every action plus Undo; 1400 px and 390 px.
  - **Sync gotcha seen again**: several back-to-back edits to `BedsView.tsx` produced `BedsView (# Name clash …).tsx`, and the real file silently lost the first edits. Merged back by hand. After edit bursts, check `find . -name "*Name clash*" -not -path "./node_modules/*"`.

- **Auto-fill / automatic placement (2026-11-09; user: "i pick veg from list, claude assesses a reasonable quantity to plant, and fills the empty spots in beds in ideal placements; remaining spaces are filled with claude-suggested veg", "claude subscription will be linked to app")**. Beds → **Auto-fill** (`ui/views/Autofill.tsx`, a native `<dialog>`): pick beds (default: every bed with an empty square this season, or squares that free up in time for fall crops), household size (`Garden.household`, default 2), an **Also plan fall crops** checkbox (on; see "Fall follow-ons" below), crops (optional fixed plant count each; crops that can't be placed say why) → **Plan** → review (Claude's summary, per-crop reasons, editable counts re-plan locally and instantly, tick crops off, shortfall/trim notes, "Heads-up" = new Beds-page checks, a mini grid per bed) → **Add N plantings** via `removeWithUndo` (one undo step + toast).
  - **Division of labour (a deliberate choice):** Claude decides *what* and *how many*; **code decides where**. LLMs are poor at spatial packing and the Beds page already has precise rules, so `core/autofill.ts` places crops itself and a plan can't be one the page flags as broken. Claude never supplies coordinates or dates.
  - `core/autofill.ts`: `planFill(beds, { picks, suggestions, fillRest }, { site, season, notBefore, how })`. A square is *empty* when nothing is planned in it for the season; picks, suggestions and filler use only those (the gaps after a crop are used by the separate fall follow-on pass, below). Per crop it evaluates every free anchor: hard rejects = bed edge/occupied, sun below the crop's `minSunHours` (average over its squares), no `scheduleSlot` (window, frost). Score = sun fit + north-edge pull for crops ≥ 4 ft (low sun-lovers get the far side) + companions beside it + same crop adjacent + same crop already in this bed − **`CONFLICT` (20) per poor companion / shading (both directions, same 3-square rule as `bedWarnings`) / rotation repeat**. `CONFLICT` is larger than all bonuses together on purpose: with smaller values a bonus won and a pick shaded an existing basil (found in the browser, regression-tested). Picks may still take a conflicted square when nothing else is left (flagged); suggested/filler crops are `strict` (refuse conflicts). Order: picks by span ↓, height ↓, sun need ↓ → Claude's suggestions in order → built-in filler (annual, yield > 0, span ≤ 2, not corn/sunflower; scored for variety, familiarity (`FAMILIAR`/`UNUSUAL`), companions, yield, time in ground; ≤ ~1/6 of the free squares per crop per round, ≤ 2 rounds' worth per crop, up to 3 rounds). Results: `proposals` (ready `BedPlanting`s, `role`, `near`), `crops` (wanted/placed/squares/reason/shortfall), `emptyLeft`, `newWarnings`. Also `applyPlan`, `bedSunAt` (sun map, else `bed.analysis`), `fillCandidates`, `canPlaceAnywhere`. Cost: ~50 ms for 4×8, ~3 s for a 20×40 bed with 12 picks (synchronous, main thread).
  - **Fall follow-ons (2026-11-10; user: "auto-fill should also strategically fill in cool weather plants, that can be planted after other summer plants are harvested")**. `planFill(…, { followOn: true })` — default **false** in the engine; the dialog's checkbox (on by default) turns it on — runs `fillFollowOns` last, over squares **already planted this season** (`Ctx.occ` non-empty). Pool = `isFollowOn`: filler-eligible, `season === 'cool'`, `fallSowWeeks > 0`, DTM ≤ 150 (21 of the 22 fall-sowable crops; **garlic is excluded** — it would hold its square until next June). `evaluate(…, follow = true)` starts the scheduler's search at the later of `notBefore` and the moment the last crop in those squares is out (`Occ.end`), **clamped to the crop's fall window** `[fallSow−7, fallSow+14]`, so it is never a spring/summer slot (an early version put scallions after April lettuce; regression-tested), and it rejects any family already grown in those squares this season. Everything else is the normal evaluator (sun, shade, companions/avoid against crops that overlap in time, rotation against earlier seasons, strict). Selection mirrors the filler: each crop is scored once per round (best square + yield + `FAMILIAR`/`UNUSUAL` + 1.5 for a light feeder or legume after a heavy feeder, or the reverse − 0.7 per fall crop already taken from its family), ≤ `cap` = min(8, ⌈room/5⌉) squares per crop per round, 2 rounds, never a picked crop. Proposals carry `role: 'follow'` and `after` (ids of what they follow); the crop's `reason` reads "After Tomato, Pepper — a legume puts nitrogen back". `followRoom(bed, { site, season })` (squares whose last crop is out by `lastFallStart`) drives the dialog: a bed with **no empty squares but room for fall crops is selectable**, and with **no crops picked** the button reads *Plan fall crops* (no Claude request, `fillRest` off so no summer filler is added). Review: tag *fall crop*; a mini-grid square shows the summer crop with a corner picture of the fall crop after it; "left out" is keyed by `role:plantId` because one crop can appear twice (spring suggestion + fall crop). The Claude request/schema and the server are **unchanged** (no restart needed); Claude is not asked about fall crops.
  - **Speed work done for it** (the 20×40 case went 10.7 s → 2.6 s, and the main pass alone 2.4 s → 1.1 s): `Occ` times are plain ms numbers (Date compares were 35 % of the run), the shade test checks heights before dates, `scheduleSlot` is handed only the plantings touching the footprint (`Ctx.byCell`, `nearby()` — same answer without walking every planting), follow-on slots are cached per footprint (`cellVer`), and each crop's feasible squares are scanned once and pruned afterwards (placing only ever removes room, so a failing square never recovers).
  - **Verified 2026-11-10:** tests (below); in the browser against the **real server on 8806** (user's garden, everything planted for 2027 → "Plan fall crops": 97 plantings, 14 crops, Aug 31 – Oct 12 sowings, only info-level sun notes; 2027→2028 with 5 picks and the Claude request blocked → built-in amounts → 197 plantings); nothing was written (Add never pressed). Also looked at on a 390 px phone (no horizontal scroll) and in dark mode (tag and corner marks readable). Not checked: Add → Undo on the fall plantings in the Beds grid (`applyPlan` is unchanged, so only the new `role: 'follow'` data is new there), or a press of Add against the real garden.
  - **Gotchas:** (1) CSS class `follow` is already a **global list style** (`styles.css` ~435, the Beds page follow-on list): a tag/cell/swatch named `follow` stretched into a full-width flex row — the dialog uses `fall`. (2) The first tests passed with the fall-window clamp removed: their scenarios only had summer crops, whose end dates fall after every spring window. The lettuce-in-February case is the one that catches it (mutation-checked). (3) With every bed full the crop list greys out ("No room left"); a hint line explains it.
  - `core/advice.ts`: `buildAdviceRequest` (**garden facts only**: bed w/h/free/avg sun/soil, frost MM-DD, household, crop ids — never name, lat/lon or bed names), `sanitizeAdviceRequest` (server: whitelists everything, crops re-derived from the catalogue so no free text reaches the prompt), `buildPrompt` + `ADVICE_SCHEMA`, `parseAdvice` (unknown ids/perennials/duplicates dropped, counts clamped to what the beds hold, text trimmed, forgotten picks get the built-in estimate + a note, garbage → `AdviceError`), `baselinePlants`/`baselineAdvice` (pounds per person per crop ÷ yield per plant; herbs = one square), `quantitiesFor` (fits picks to the free squares; never cuts a number the gardener typed; suggestions only get what's left; `trimmed`/`dropped`).
  - **The Claude link (`server/claude.ts`)** — the subscription is used through the **`claude` CLI**, not an API key: `claude -p --output-format json --json-schema … --system-prompt … --model sonnet --tools "" --no-session-persistence --disable-slash-commands --strict-mcp-config --setting-sources ""`, prompt on stdin, cwd = `<tmp>/jardin-claude`, result in `structured_output`. No tools, none of the user's Claude Code settings/hooks/plugins/MCP. `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` are **deleted from the child's env** (an API key would bill the API, not the plan) unless `JARDIN_CLAUDE_USE_API_KEY=1`. Status = `claude auth status --json` (`authMethod: claude.ai` → subscription); only method/plan are passed on, never the email/org. One run at a time (429), 180 s timeout, 5 MB output cap. `JARDIN_CLAUDE_BIN` (a .js/.mjs/.ts path runs under Node — used by `tests/fixtures/fake-claude.mjs`), `JARDIN_CLAUDE_MODEL`, `JARDIN_CLAUDE_TIMEOUT_MS`. Feature flag `plan-advice` in `SERVER_FEATURES`. Settings → **Claude** card shows status and what's sent.
  - **Not available** where there's no `claude` program: the Docker image / HA add-on (they'd need Claude Code installed plus a token from `claude setup-token` in `CLAUDE_CODE_OAUTH_TOKEN` — not done, not tested) and the static server-less build. There Auto-fill uses the built-in amounts and says so ("Built-in plan"). An API-key backend (plain `fetch`) would slot in next to `askClaude` if ever wanted.
  - Verified: a real call through the whole chain (throwaway server on a copy of the **sample** garden, real `claude` signed in with the user's Pro plan): ~12–17 s, sensible per-crop reasons, valid catalogue ids only; apply → 22 → 58 plantings, Undo → 22, Redo → 58; unlinked path (mocked "not signed in", `/api/plan/advise` never called); 1400 px and 390 px. Claude's numbers **vary between runs** (e.g. 24 vs ~110 carrots), so counts are editable in the review. Not run against the user's real garden or the real server on 8806.
  - Tests: `tests/autofill.test.ts` (22), `tests/autofill-followon.test.ts` (13: opt-in and the main pass unchanged, fall window only, never the same family, accepted by `scheduleSlot`, full bed with nothing picked, too-late squares, no stacking, several beds, 20×40 speed), `tests/advice.test.ts` (21), `tests/server-claude.test.ts` (10, real server + fake `claude`: status without leaking the account, flags passed, API key never reaches it, garbage answers, usage-limit message, bad requests never spend a call).
  - **Gotchas hit while building it:** (1) three back-to-back Edits to `autofill.ts` produced a `Name clash` copy and the *real* file went stale — the clash copy was the newer one (see the sync gotcha in §10). (2) Vite's dev server kept serving a truncated cached transform after a temporary write; restart it with `--force`. (3) `context.unrouteAll` doesn't clear **page** routes in the Playwright MCP browser — use `page.unrouteAll()` (a mocked `/api/claude/status` survived into the next check).
  - Ideas not done: (the fall follow-on pass is now built, above); asking Claude to choose/size the fall crops, and to critique the finished layout; a cool crop *before* the summer ones (spring lettuce ahead of tomatoes); overwintering crops (garlic) as follow-ons; fall sun is lower than the season average the sun map gives, so fall sun checks are generous; remembering a household's disliked crops; a web worker for very large beds.
- **Phone header and bottom bar (2026-12-03)**: under 900 px the bottom bar is **Today · Beds · Water · More** (tabs marked `inMore` in `App.tsx` are hidden there); More lists Plan, Journal, Health, Site & sun, Weather, Settings and the version, and is highlighted while any of them is open. Under 640 px the top bar drops the version and tightens its spacing (last block of `styles.css`); the "Saved" word is hidden up to 480 px. When checking for overflow in a mobile emulator, compare against the device width, not `window.innerWidth`: an overflowing page widens the layout viewport.

---

## 8. Server (`server/`)

| Route | Purpose |
|---|---|
| `GET /api/health` | probe |
| `GET/PUT /api/garden` | load/save (validated, migrated). PUT honours `X-Jardin-Base: <updatedAt>` → **409** `{conflict, updatedAt}` if another device saved since; `X-Jardin-Overwrite: 1` ("Keep mine") snapshots the replaced version first. No header = old behaviour |
| `GET /api/garden/version` | `{ updatedAt }` — clients poll it (60 s, and on becoming visible) to pick up other devices' saves |
| `GET /api/backups`, `GET /api/backups/:name` | automatic `data/backups/garden-<UTC stamp>-<daily\|big-change\|overwrite>.json` snapshots (newest 20) |
| `GET /api/weather?lat&lon` | forecast bundle (1 h memory cache + disk fallback when Open-Meteo fails) |
| `GET /api/season-weather?lat&lon` | YTD + forecast + normals (cached per day) |
| `GET /api/archive?lat&lon&start&end` | historical daily weather (disk-cached per range) |
| `GET /api/agenda` | server-computed agenda (same engine as UI) |
| `GET /api/notify/status`, `POST /api/notify/test` | digest status / send now |
| `GET /api/ha/status`, `PUT /api/ha/config` | mode/version; save URL + token (`data/secrets.json`) |
| `GET /api/ha/entities`, `/api/ha/history?entity&hours`, `/api/ha/value?entity` | entity pickers, sensor history, live value |
| `GET /api/irrigation`, `GET /api/irrigation/:bed/evaluate` | events/active runs/decisions; recommendation |
| `POST /api/irrigation/:bed/run {minutes}`, `/stop`, `/log {minutes,note}` | valve control and manual log |
| `GET/PUT /api/pushover` | Pushover status (configured / hasToken / hasUser — never the keys) · save or clear keys |
| `GET /api/survey/canopy`, `/api/survey/osm` | 1 m canopy window, OSM buildings + trees (§9.1) |
| `GET /api/survey/lidar/datasets?lat&lon`, `GET /api/survey/lidar?lat&lon&radius[&dataset]` | USGS 3DEP datasets covering a point; processed LiDAR grid |
| `GET /api/photos/:id.jpg`, `PUT/DELETE /api/photos/:id` | 360° sky photo images |
| `GET /api/claude/status[?refresh=1]` | whether the `claude` program is installed and signed in (`{ available, reason?, method, plan, model, message }`; never the account's email/org; cached 60 s) |
| `POST /api/plan/advise { request }` | Auto-fill's judgement call: the page's `AdviceRequest` is re-validated (`sanitizeAdviceRequest`), turned into a prompt, answered by Claude and reduced by `parseAdvice` → `{ advice }`. 400 bad request · 503 `{ code: 'not-installed' or 'not-signed-in' }` · 429 busy · 502 Claude error/limit message · 504 timeout |

- **HA client** (`ha.ts`): modes `addon` (Supervisor at `http://supervisor/core`), `manual` (URL + long-lived token), `demo` (simulated). Valves: `switch`/`input_boolean` → `turn_on/off`, `valve` → `open_valve/close_valve`. `callService`, `setState` (POST `/api/states/<id>`).
- **Irrigation controller** (`irrigation.ts`): active runs persisted in `data/irrigation.json`; shut-off enforced every 15 s and at start-up (a failed close is retried — the run stays active); manual runs capped at 120 min, auto at `maxMinutes`; auto mode runs once per local day inside the window, skips when not needed or when rain ≥ `rainSkipIn` is expected in ~24 h; decisions recorded per bed.
- **Agenda/notifications** (`agenda.ts`): every 5 min — digest once per day at `digestHour` (local), frost alert once per day after 15:00 when a frost item exists, publish `sensor.jardin_<bed-slug>_soil_water` (state %, attributes: recommendation, message, water_in, gallons, minutes, next_watering) and `sensor.jardin_todo_today` (count + item titles). No `notify.service` → `persistent_notification.create`.
- **Files in `DATA_DIR`**: `garden.json`, `irrigation.json`, `notify.json`, `secrets.json` (HA token), `pushover.json` (Pushover keys), `weather-cache.json`, `archive-*.json`, `canopy-*.json`, `lidar-index.json` (~18 MB, 30 days), `lidar-v3-*.json`, `photos/<id>.jpg`. Writes are atomic (tmp + rename) and serialised per file.
- Body limit 25 MB (photo underlays are stored as data URLs inside `garden.json`, downscaled to ≤ 2400 px JPEG on upload).

**Security:** the standalone server has **no authentication**. Anyone who can reach the port can read the garden and run valves. Keep it on a trusted LAN, bind behind a reverse proxy with auth, or use the HA add-on (ingress is authenticated by HA).

---

## 9. Roadmap

### 9.1 "Survey my yard" — steps 1 + 2 BUILT (2026-11-05)

Goal: replace hand-drawing obstacles with (1) an automatic draft from open data and (2) photo-based height measurement — the user's idea of a top-down satellite photo plus ~65° and ~35° oblique views.

**As built** (the design notes below are kept for the reasoning):
- `src/core/geo.ts` — `site.geo { lat, lon, x, y }` pin (absent ⇒ site lat/lon at the map centre; kept separate from `site.lat/lon` so nudging never refetches weather), `latLonToMap` / `mapToLatLon` with `northDeg`, `surveyArea`, Web-Mercator + global canopy pixel grid (2^25 px world, tile = px >> 16, so tile seams are handled).
- `server/survey.ts` — `GET /api/survey/canopy?lat&lon&radius` parses the BigTIFF IFD (no hard-coded offsets), checks the tiepoint against the computed grid, reads the strip block in one range request, caches `canopy-*.json` in `DATA_DIR`. `GET /api/survey/osm?lat&lon&radius` queries buildings + `natural=tree` nodes; **Overpass needs a User-Agent (406 without)**, overpass-api.de takes 25–40 s and intermittently 502s, so it is tried twice (4 s apart, 70 s timeout) before mirrors (kumi/private.coffee were unreachable from the dev machine); cached 30 days. Env overrides: `CANOPY_BASE`, `OVERPASS_URLS`.
- `src/core/survey.ts` — `extractCrowns` (3×3 centre-weighted smooth → height-scaled local maxima → marker-controlled watershed with edge floor max(2 m, 0.45·top) and max radius 0.6·top), `canopyToTrees` (OSM tree nodes inside a crown supply species / leaf type), `osmToBuildings` (height tag → levels × 10 ft + roof → flagged default by building type), `buildDraft` (drops things beyond the margin, flags duplicates of existing obstacles and leaves them unticked). Draft ids are deterministic; accepted obstacles get fresh uids.
- Obstacles gained optional `source` and `review` (a note shown in the editor; any edit or "Looks right" clears it; reviewed-pending obstacles draw dashed).
- UI: `views/SurveyPanel.tsx` (pin → fetch → nudge/align → review list with height/leaf-type edits → add). The map grows a "surroundings" margin (≤ 120 ft) when obstacles lie outside the lot; off-lot obstacles are faded and labelled with height only.
- `src/core/photogrammetry.ts` + `views/PhotoMeasure.tsx` — oblique-photo heights exactly as designed below (normalised DLT, Jacobi eigen-solver, both focal estimates weighted, camera-above-ground check, collinearity guard, RMS fit + red ✕ reprojection marks). UI: match ≥ 4 ground points photo ↔ map (map clicks snap to building/bed corners), then pick an obstacle, optionally click its base (trees default to their map position since trunks are hidden), click the top (and crown bottom), **Apply**. The current model is drawn over the photo in yellow (building footprint + roof outline at its height; tree crown + stem), which doubles as a visual check without clicking. The photo and points live only in component state (not saved). Shadow-ratio helper exists in core (`heightFromShadow`) but has no UI yet.
- Not done: step 3 (phone clinometer / skyline sweep); saving photos + matches; second-view agreement; a real Google Earth screenshot test.

**Step 1 — Automatic draft**
1. **Georeference the map** (prerequisite gap): the site has a single lat/lon and `northDeg`, but map feet are not tied to geographic coordinates. Add `site.origin { lat, lon }` (map (0,0)) or define lat/lon as the map centre, and helpers `feetToLatLon` / `latLonToFeet` (local equirectangular is fine at yard scale; apply `northDeg` rotation). Let the user set it by clicking their property on the photo underlay or entering the address/GPS at a corner.
2. **Trees from the Meta/WRI global 1 m canopy height map** (verified reachable and decodable — `scripts/probe-canopy.ts`):
   - Tiles: `https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/<quadkey>.tif`, zoom-9 Web-Mercator quadkeys; index at `…/tiles.geojson`.
   - Format: BigTIFF, 65 536 × 65 536 px, **uint8 metres**, deflate + horizontal predictor, **RowsPerStrip = 1 (stripped)**; StripOffsets @ byte 524 660, StripByteCounts @ 372 (uint64 each); ModelPixelScale @ 1 049 016, ModelTiepoint @ 1 049 040 (EPSG:3857). ≈ 1.194 m/px in Mercator metres (≈ 0.91 m ground at 40° N). Reading N rows costs ≈ 13 KB per row; a yard plus ~30 m margin ≈ 150 rows ≈ 2 MB. Do this **server-side** (no CORS concerns, cache the window in `DATA_DIR`).
   - Crown extraction: 3×3 smooth → local maxima ≥ 3 m with height-scaled minimum separation → region-grow/watershed down to ~50% of the top or 2 m → crown radius = √(area/π), height = max, trunk/crown-base default 0.3 × height (editable), deciduous unknown → ask. Include trees **outside** the property boundary (neighbours' trees often cast the most shade); render them faded.
   - Caveats to surface: imagery ~2018–2020, typical error 2–3 m, tends to underestimate tall trees, buildings are not in the CHM.
3. **Buildings from OpenStreetMap** via Overpass: `[out:json];way["building"](around:R,lat,lon);out geom;` → footprints in local feet. Height from `height` or `building:levels` × ~10 ft + roof; otherwise default and mark "height unknown". Overpass was **not reachable from the cloud sandbox** (both overpass-api.de and kumi.systems returned nothing) — test from a normal network; consider a fallback endpoint list and caching.
4. Add `source: 'canopy-map' | 'osm' | 'photo' | 'manual'` and `confidence` to obstacles; show an "Imported — review heights" checklist.

**Step 2 — Heights from photos (single-view metrology)**
- **Shadow ratio** (one top-down photo, no date/time needed): user marks base → shadow tip for one object of known height and for each unknown object; h = h_ref × L_shadow / L_ref_shadow (same image, flat ground). Quick fallback.
- **Oblique views** (Google Earth 3D at any tilt; 35–65° works best):
  1. User clicks ≥ 4 ground-level correspondences between the top-down (already georeferenced to feet) and the oblique image (house corners at ground, driveway corners, bed corners). Solve the ground-plane homography H (normalised DLT; least squares + residuals when > 4).
  2. Recover the camera: assume principal point = image centre, square pixels, zero skew. With centred coordinates and columns a = h1, b = h2 of H: orthogonality gives f² = −(aₓbₓ + a_y b_y)/(a_z b_z); equal norms give f² = −(aₓ² + a_y² − bₓ² − b_y²)/(a_z² − b_z²) — use the better-conditioned one or average. Then K, r1 = K⁻¹h1/‖·‖, r2 = K⁻¹h2/‖·‖, r3 = r1 × r2 (sign so the camera is above ground), t = K⁻¹h3/λ, P = K[r1 r2 r3 t].
  3. Height: user clicks an object's base (→ ground X,Y via H⁻¹) and its top pixel u; solve Z from the two linear projection equations of P·[X, Y, Z, 1] ~ u (least squares). Crown base (lowest branches) the same way. Two oblique views → two estimates → show agreement.
  4. The tilt angle is not needed (it falls out of the solve). Warn when points are clustered or the tilt is near-vertical (tiny parallax). Google Earth UI overlays should be cropped.
- Fully automatic detection in obliques is not recommended (unreliable); top-down crown auto-detection by colour (excess-green 2G−R−B + texture) is a reasonable optional helper to seed tree positions.

**Step 3 — Ground truth (optional)**
- Phone clinometer: stand a measured distance from the trunk, aim along the phone edge at the top (DeviceOrientation); h = d·tan(θ) + eye height. iOS requires HTTPS + permission (works via HA ingress over HTTPS; not over plain LAN HTTP).
- Skyline sweep from a bed spot (compass + tilt) → measured horizon profile to compare with / correct the model (`horizonProfile`).

Open question for the user: can they provide 35°/65° oblique screenshots of their own yard (and its GPS) to validate photo measurement on real imagery?

### 9.2 Other worthwhile next steps (rough priority)
1. **Merge/PR to `main`** (the add-on Dockerfile clones `main` by default; repo must be public or reachable from the HA host). Then actually build the add-on and the Docker image; consider publishing an image to GHCR and using `image:` in `jardin/config.yaml`.
2. Run against the user's **real HA**; check `valve.*` domains, `input_boolean` helpers, `notify.mobile_app_*`, and published sensors on an HA dashboard.
3. **Server auth** for standalone mode (token or basic auth; at minimum bind-address option).
4. ~~Seed inventory & seed-starting quantities~~ — built 2026-11-07 (seed box + shopping list, `core/seeds.ts`). ~~Germination test logging~~ — built 2026-12-02 (see §7). Next: per-variety days to maturity.
5. **Validate sunlight with an HA illuminance sensor** (lux > ~20–30 klx ≈ direct sun) vs. the model at that spot.
6. Units toggle (metric), localisation of dates/numbers in notifications.
7. More pests/diseases and southern-hemisphere pest data; regional biofix options.
8. Per-square or per-crop watering zones (the model treats a bed as one zone).
9. Fruit trees/berries/perennial beds; cover crops between seasons.
10. Performance: sun-map worker recomputes on every site change — fine at ≤ 12k cells; consider incremental updates for large properties.

---

## 10. Known issues, limitations, gotchas

- **Models are planning aids, not truth**: catalogue DTMs, typical yields, extension pest thresholds, leaf wetness from RH ≥ 90%, clear-sky DLI. The README's "Model notes and limits" section says the same to users.
- **Water** is bed-averaged; calibrated sensors are the main correction. Sparse beds rarely need water — expected, not a bug (sample bed: 5 waterings/71 gal in 2025; fully planted tomato/pepper bed: 10 waterings/204 gal, ~23" crop use).
- **Sample data is date-relative** (Bed 2 planted N days ago, planning season = next season after first frost). Screens look different in different months — intentional.
- **Watering window end hour is exclusive** (0–24 allowed; windows may wrap past midnight).
- **Open-Meteo** rate-limits shared IPs (seen once in the sandbox). The server caches forecast 1 h and falls back to the last good copy; archive responses are cached on disk.
- **Sandbox network**: Overpass and USGS 3DEP (`elevation.nationalmap.gov`) were unreachable/502 from the cloud environment; S3 (canopy map) and Open-Meteo worked.
- **TypeScript 7** (native compiler) is used for type-checking; Vite/esbuild transpile for the UI; Node strips types for the server. Keep syntax erasable.
- Playwright in ESM scripts needs `createRequire` (see §3.5).
- **The project drive (G:) is synced**: rename-based edits (`sed -i`, `mv` over a file) make the sync client create `… (# Name clash … #).tsx` copies and restore a stale file under the real name. Edit in place (editor / `fs.writeFileSync`) and check `find . -name "*Name clash*"` after shell edits.
- **Deleting a selected building/tree on the Site map has no confirmation** (Delete/Backspace). On 2026-11-06 the user's house outline, a 45 ft tree and all 4 beds disappeared between 4:00 and 4:09 pm while the lot's north edge was re-traced; undo works only within the session. Consider a confirm or an undo toast.
- **Two clients editing the same garden**: since 2026-11-07 the client sends the version it edited and the server answers 409 instead of overwriting (conflict banner: Load their version / Keep mine). Still test on a copy of `garden.json` in a separate `DATA_DIR`. **Two servers on one `DATA_DIR` are NOT protected**: each keeps the garden in memory, so a stale one overwrites the other's file on its next save. Seen 2026-11-06 and **still the case on 2026-11-07 14:30**: :8787 (Vite's proxy target) held the 4:09 pm Nov 6 state with **0 beds**, :8806 held the current Bed 1–4 garden, both in HA "manual" mode writing the project `data/` (notify.json matched both); a third on :8811 was in demo mode. Run exactly one server per `DATA_DIR`.
- **Playwright MCP browser state outlives sessions**: on 2026-11-07 the shared Playwright browser still had a `page.route('**/api/garden')` mock from an earlier test (it served a made-up "Demo bed / Narrow bed" garden for exactly that URL). Call `page.context().unrouteAll()` before testing, and check what `fetch('api/garden?x=1')` returns.
- **Code review 2026-11-06 (xhigh, whole `src/` + `server/`)** — 15 correctness findings, all fixed:
  - Valves: `startRun` validates minutes and computes the end time before opening, reserves the bed while HA answers (no double start), closes the valve again if opening errored; `finishRun` shares one close per run (no double-logged events); a `stopRun` that can't close sets the run's end to now (15-s loop keeps retrying) and returns 502; `logManual` rejects non-numbers/negatives.
  - `readJson(name, fallback, { critical })`: only a missing file falls back; garden.json and irrigation.json are retried 5× and then refuse to load (the server won't start on the sample garden and overwrite yours). Caches still fall back.
  - Notifications: digest/frost/publish are isolated; a failed send is retried hourly (`retryAfter` in notify.json) and never blocks sensor publishing; the frost alert only uses real "frost tonight" items, not plant-out holds.
  - `num()` query params: missing → 400 (was silently 0). Early-January season weather no longer asks the archive for a backwards range. Irrigation events are bucketed on the site's local date (`utcOffsetSeconds` → `simulateWater`). Imported backups go through `migrateGarden`. `translateGarden` moves sky photos. "Today" for sun/shadow views is the local date. Client saves are queued (one PUT in flight, always the latest garden).
  - Not done (cleanups the review listed but skipped): sky-photo edits trigger two full sun recomputes; the Water tab re-polls sensors the store already reads; `server/lidar.ts` re-implements `toMercator`; `stressDays` in simulate.ts always equals `irrigationEvents`.
- **Review 2026-11-09** (whole-app walk-through on a copy of the user's data; the prioritised follow-up list is in `improvement-plan.md`). Fixed:
  - Server: a malformed request path (`//`, a broken `%` escape) threw outside any handler and killed the process. `server/index.ts` now wraps every request (`handle(req, res).catch(→ 500)`), answers 400 for a path it can't parse or decode (`decodeParam`), and logs unhandled rejections instead of dying. Test: `tests/server-sync.test.ts` "malformed requests".
  - Boot: `probeServer()` (`src/ui/api.ts`) returns `'server' | 'static' | 'down'` (one retry with a longer timeout; 5xx or no answer = down, 4xx or a non-Jardin 200 = static). The store exposes `bootError: 'unreachable' | 'load' | null` and `boot({ offline })`; `App.tsx` renders an error screen with *Try again* (and *Open without the server* for `unreachable`). `ready` stays false in either error state, so autosave and the sun analysis never run on the sample garden. Before this, a failed load left the sample garden as the working copy.
  - Seasons: `seasonToShow(site, today, plantings, gardenPlantings)` in `succession.ts` picks the season Beds and Plan open on — the planning year if it has plantings, else the nearest later season that does (bed first, then garden). In Beds a hand-picked season is sticky across beds (`seasonPicked` ref). `agendaSeasons` in `today.ts` makes the agenda and "Coming up" include next season's jobs that fall before this year's first frost.
  - Today: dismissals persist per day in localStorage `jardin.dismissed` (`{ day, ids }`); Quick log uses the site's date.
  - Smaller: `BedPanel` is keyed by bed (soil-test form no longer leaks between beds); the Plan timeline's harvest bar ends with the last picking, matching the task list (it used to include the week for clearing the square); "Dry below" is blank when unset; Health and Water show the weather error with *Try again* instead of "Loading weather…" forever.
  - Found, not changed: the user's running server on port 8806 predates `/api/garden/version` (no conflict detection or automatic backups until it is restarted), and `dist/` was not rebuilt.
- Fixed during development (regression-tested): shared array mutation when merging tasks; wet sensor still recommending water; StrictMode double-invoked undo; perennials shown as overdue harvests; missing accessible names on icon-only phone tabs.

---

## 11. File map

```
src/core/  types · util · solar · shade · placement · plants · bed · succession · schedule · tasks
           water · growth · health · soil · today · journal · simulate · weather · defaults
           geo (georeference, Mercator) · survey (crowns, OSM, draft) · photogrammetry (camera, heights)
           lot (polygon outline) · setup (onboarding steps) · sensors (HA device grouping)
           lidar (payload, height field, ray march) · skyphoto (EXIF, sky mask, sun hours)
           seedstart (own seed vs bought, sow/pot-up/harden/plant-out dates, germination, plant-out forecast check)
           autofill (automatic placement) · advice (Claude request/prompt/answer checks, built-in estimate)
art/       source sprite sheets (veg-sprites-1/2, herb-sprites-3)
src/ui/    main · App · store · api · hooks (useElementWidth returns a callback ref) · image · format
           sunColors · sun.worker · styles.css · touch (pointer/size helpers) · sensors (card + settings)
           components/ Chart · SunPath · Field · PlantIcon (crop sprites) · Icon · Page
           sprites/ <plant-id>.png
           views/ Today · Site (+ SitePanels, SurveyPanel, PhotoMeasure, LidarPanel, SkyPhotos) · Beds · Plan (+ SeedStart) · Water · Health · Forecast
                  Simulate · Journal · Settings · Autofill (Beds → Auto-fill dialog)
server/    index (routes/static) · store (JSON files) · ha (client/demo) · weather (caches)
           irrigation (valves/auto) · agenda (digest/frost/publish) · survey (canopy GeoTIFF, Overpass)
           lidar (3DEP catalogue, EPT/LAZ, grid) · pushover (keys + send) · claude (the `claude` CLI: status + one JSON question)
scripts/   fake-ha.ts (fake HA REST) · fake-weather.ts (synthetic forecast cache) · probe-canopy.ts (1 m canopy-height window reader)
jardin/    HA add-on: config.yaml · Dockerfile · DOCS.md
tests/     solar · shade · garden · succession · health · today · survey · photogrammetry · setup · lot
           location · sensors · lidar · skyphoto · seedstart · review-fixes · round3 (ported features)
           server-sync (spawns the real server on a temp DATA_DIR: 409s, backups, bad JSON)
           autofill · advice · server-claude (real server + tests/fixtures/fake-claude.mjs)
Dockerfile · repository.yaml · README.md · handoff.md
```
