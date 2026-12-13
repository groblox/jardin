# 🌱 Jardin

Garden planning and maintenance for people who want more than a pretty grid. Jardin:

- models sunlight in 3D across your whole property and finds the best spot for a bed,
- plans square-foot beds,
- simulates crop growth and soil water from real weather,
- drives your irrigation through Home Assistant.

## Features

**Today** (home screen): one ranked list of what the garden needs from you today, and the same list goes to your phone each morning through Home Assistant. Items appear only when relevant:
- **Frost tonight/tomorrow** for tender crops actually in the ground, with how to protect them; heat waves for crops that bolt.
- **Watering** per bed from the water model and live soil sensors, with a one-tap *Water N min* button. "Rain is coming" replaces watering when the forecast will do the job.
- **Ready to harvest**, judged from weather-driven growth rather than seed-packet days, with quick harvest logging.
- **Due tasks**: start seeds, harden off, prep squares between successions, sow/transplant, side-dress heavy feeders. One tap marks them done.
- **Pest & disease alerts** for the crops you're growing (see Health).
- **Soil jobs** before the season: lime/sulfur amounts, soil-test reminders. Crops still in their planting window but not yet in your plan.

Every item has **Done / Snooze / Not this year**. They are kept with the garden on the server, so your phone, your desktop and the morning digest agree, and the toast has Undo. *Done* hides a recurring item for today (a one-off job for good); *Snooze* hides it until tomorrow, in 3 days or next week; *Not this year* hides it until January 1 (a one-off job for good).

Out of season, Today still has something to show: a strip with days to the typical last and first frost and how much of the coming season is planned ("2027: 18 plantings in 1 of 6 beds, plan the other five"), and a **Next in the plan** card with the next three jobs and a countdown ("Start indoors: Tomato · Jan 26 · in 11 weeks") when nothing is due for two weeks. The **Sensors** card says when a sensor has no reading ("No reading since 2:10 PM"), isn't in Home Assistant, or hasn't reported for 6 hours (and then doesn't count towards a "soil is dry" alert).

**Beds**: square-foot planning across time.
- Every planting occupies its squares for a date range, so a square can hold spring lettuce → summer beans → fall spinach. Scrub through the season to see the bed on any date.
- Click a square with a plant selected and Jardin schedules it into the first free slot in that crop's planting window. It won't let a tender crop go in too late to mature before frost. With a mouse, drag across squares to fill (or erase) several at once; filter the plant list to what can go in now, what suits the bed's sun, or cool/warm-season crops; **+ Succession** plans the next sowing of a crop a couple of weeks later in a nearby square.
- **Auto-fill**: pick vegetables from the list and Jardin works out how many of each to plant for your household (Claude's judgement once it's linked, rough built-in amounts until then), puts them in the empty squares where they'll do best, then fills what's left with other crops that suit the beds. You see the plan first (per-crop reasons, editable plant counts, tick crops off, a picture of each bed) and add it as one undoable step. Placement is rule-based, using the same checks as the Beds page: sun in each square, tall crops on the shady side, good neighbours and no poor companions, crop rotation, planting dates. Only squares with nothing planned for the season are used; gaps between successions are not.
- **What can follow**: for any square, the crops that fit the remaining season, ranked for rotation (different family, legumes after heavy feeders).
- **Crop rotation** across years: warns when nightshades, brassicas, alliums or cucurbits return to the same squares within their 2–3-year rotation interval.
- Companion conflicts only between crops growing at the same time. Squares too shady for the crop (from the sun model). Tall crops shading shorter sun-lovers.
- **Soil**: record soil tests (pH, organic matter, N-P-K). Get pH fit for the planned crops, exact lime/sulfur pounds for the bed by soil type (split into safe doses), nutrient advice, compost quantities, and the Mel's-mix volumes to fill a new raised bed.
- **How to plant each square**: the square-foot layout ("9 per square in a 3 × 3 grid, 4" apart") and each crop's sowing depth, on the planting and on its sow / plant-out task.
- **A note on any planting** (up to 500 characters): "Mom's seeds", "slugs love this corner". It sits behind *+ Add a note* in the planting's panel; a small dot on the square shows that it has one.
- Planted/pulled dates, harvest logging and expected yield per bed.

**Plan**
- Season timeline per planting (seedlings indoors → in the bed → harvest, with each crop's planting windows).
- Generated task list, including bed prep between successions and side-dressing.
- Weather-adjusted "growing now" progress, "plant now" suggestions, and expected harvest vs. logged harvest per crop.
- **Seeds & plants**: how many seeds to sow or start (allowing for germination and seed age), what to buy as plants, sets or crowns, and by when — checked against your **seed box** (variety, year, how much is left). Log a **germination test** on a packet (date, seeds tried, seeds sprouted): for 12 months its result replaces the age estimate (never counted below 10%), a good one clears the old-seed warning, and one under 50% puts the packet on the shopping list to replace. Copy it as a shopping list, or print the whole plan.

**Health**
- **Pests timed by degree-days** since January 1, from local observed and forecast weather. Examples: cabbage/onion/seedcorn maggot flights, Colorado potato beetle, European corn borer, squash vine borer, Japanese beetle. Each gives the projected date of the next stage and what to do (row covers *before* the flight, etc.).
- **Disease pressure from hourly humidity & temperature**:
  - late blight (Hutton criteria),
  - early blight/Septoria (TOMCAST disease-severity values; logging a treatment resets the count),
  - powdery and downy mildew,
  - blossom-drop temperatures.
- Leaf-wetness chart, and a log of sightings and treatments.

**Journal**: harvests, observations, pests, treatments, feeding and amendments. Harvest totals and lb/sq ft vs. the plan's expected yield. CSV export.

**Site & sun**
- Draw your property: buildings (prisms), trees (ellipsoid crowns, deciduous or evergreen), fences and hedges, each with a real height. You can **trace over an aerial photo**: the measure tool sets its scale from any known length.
- NOAA sun positions. Every square foot is ray-cast against every obstacle, giving heatmaps of **direct-sun hours** or **clear-sky DLI** for the growing season, solstices, equinox, year or any date. Deciduous trees are leafless outside the frost-free season.
- **Shadows at time** (scrub date and time). **Inspect sun** at any spot: sun-path diagram with the obstruction skyline, a sun/shade strip through the day, and monthly sun vs. daylight.
- **Find the sunniest spot** for a new bed of any size.

**Water**
- FAO-56 daily root-zone water balance per bed:
  - crop coefficients by growth stage,
  - canopy spread of tall/trellised crops,
  - ET₀ and rain from Open-Meteo,
  - soil type and depth, mulch,
  - reduced evaporation in shade.
- The most drought-sensitive crop growing sets the refill point (FAO depletion fractions: spinach 20%, lettuce 30%, tomato 40%, squash 50%).
- **Home Assistant soil-moisture sensors**, calibrated dry/wet, override the modelled state. A bed sensor that hasn't reported for 6 hours is ignored (automatic watering, the digest, published sensors and the page all fall back to the model), and the Water page says so.
- Recommendations in inches, gallons and valve minutes.
- Water now / stop / log hand-watering. **Automatic** mode waters inside a time window, skips for forecast rain, caps the runtime, and always closes valves (also after restarts).

**Forecast**
- 16-day table with frost and crop alerts.
- **Per-bed sunlight forecast**: each bed's own shading scaled by forecast cloudiness.

**Simulate**: replays any of the last 15 years of real weather against a bed's plan, including successions. Shows harvest dates vs. catalogue, frost/heat days per crop, and a weekly water budget with total irrigation.

**Home Assistant**
- Valves (`switch.*`, `valve.*`, `input_boolean.*`) and moisture sensors.
- Morning digest and afternoon frost alerts through any `notify.*` service (or a persistent notification). Items you marked done, snoozed or skipped on Today stay out of them.
- **Links in notifications:** enter the address where your phone reaches Jardin (Settings → Notifications; "Use this address" fills it in when you open Settings from the phone, or set `JARDIN_URL`). Tapping a notification then opens the right page: a digest about one watering job opens Water on that bed, a longer one opens Today. Home Assistant's companion app and Pushover get a real tap-through link; other notify services get the address in the text. The page address always names where you are (`#/water?bed=…`, `#/beds?bed=…&season=2027`), so it can be bookmarked or shared the same way.
- Publishes `sensor.jardin_<bed>_soil_water` (with recommendation, minutes and next-watering attributes) and `sensor.jardin_todo_today` for your dashboards and automations.
- Runs standalone, in Docker, or as an add-on in the sidebar.

**Settings**
- Location from GPS and map north.
- Frost dates **estimated from 10 years of local weather history**.
- Notifications. JSON import/export. Undo/redo everywhere (Ctrl+Z / Ctrl+Shift+Z).

## Running it

Requires Node.js ≥ 22.18. The server runs TypeScript directly and has no runtime dependencies.

```bash
npm install
npm run build
npm start            # http://localhost:8787
```

Development (two terminals):

```bash
npm run dev:server   # API on :8787, restarts on change
npm run dev          # Vite UI on :5173, proxies /api
npm test             # core model tests (vitest)
npm run typecheck
```

**Checks.** A change has to pass CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) on every pull request and push to `main`: `npm ci`, `npm run typecheck`, the tests and `npm run build`, on Node 22.18. It needs no secrets, Home Assistant or Claude sign-in. The tests run in two steps, the ones that start real servers (`tests/server-*.test.ts`) one file at a time:

```bash
npm test -- --exclude "tests/server-*.test.ts"
npm test -- tests/server- --no-file-parallelism
```

Without Home Assistant configured, the server runs in **demo mode**. It simulates eight numbered soil sensors (#1–#8; #1–#4 are `sensor.demo_bed_N_soil_moisture`, next to `switch.demo_bed_N_valve` valves), so you can try everything, including putting a sensor in a planting.

**Your data** lives in `data/garden.json`. The server keeps automatic copies in `data/backups/` (before the first change each day and before big deletions, newest 20), which you can restore from Settings. Sky photos are separate files in `data/photos/`: **Settings → Backups & data → Download a full backup** puts the garden and every photo it uses into one file, which **Restore from a backup…** takes back (it also takes a garden-only JSON file). Neither download includes your Home Assistant or notification settings. A deleted photo is moved to `data/photos/trash/` and kept for at least 30 days, and longer while a server backup still uses it, so undo or restoring an older backup brings it back. If two devices edit at once, the second one to save is asked whether to load the other version or keep its own; nothing is overwritten silently. Run only **one** server per data folder.

No internet weather (offline demo)? `node scripts/fake-weather.ts data` writes a synthetic forecast the server falls back to.

The UI also works as a purely static site (`dist/`) with no server. Data then lives in the browser and weather comes straight from Open-Meteo, but Home Assistant control needs the server.

### Linking Claude (Auto-fill)

Auto-fill asks Claude two things: how many plants of each crop you picked are worth growing for your household, and which other crops would suit the squares left over. It works without Claude too (rough built-in amounts), so this is optional.

- Jardin runs the **Claude Code** program on the computer that runs the server, signed in with *your own Claude account*: install Claude Code, run `claude` once and sign in. **Settings → Claude** shows whether it's linked. Jardin keeps no key or login of its own.
- Each plan is one request (about 10–20 seconds) and counts toward your Claude plan's usage. Claude runs with no tools and none of your own Claude Code settings; its answer is checked (only crops in Jardin's catalogue, sane amounts) before use.
- Only garden facts are sent: bed sizes, empty squares, average sun hours, frost dates, household size and crop names. Never your address, coordinates or bed names.
- An `ANTHROPIC_API_KEY` in the server's environment is ignored, so a plan can't silently bill the API instead of your plan; set `JARDIN_CLAUDE_USE_API_KEY=1` to allow it. `JARDIN_CLAUDE_MODEL` picks the model (default `sonnet`); `JARDIN_CLAUDE_BIN` points at the program if it isn't on the PATH.
- Not available in the Docker image or the Home Assistant add-on yet (they don't include Claude Code), nor in the static, server-less build; Auto-fill falls back to the built-in amounts there.

### Who can reach the server

- **By default the server listens on this computer only** (`127.0.0.1`) and answers only requests addressed to `localhost`, so other devices on your network, and web pages that try DNS tricks, can't reach it.
- **To use it from a phone or another PC**, set both `HOST=0.0.0.0` and `JARDIN_TOKEN=<a long random string>` before starting it. Every API call then needs the token: the page asks for it once (Sign in) and remembers it in a cookie; scripts can send `Authorization: Bearer <token>`. The token travels in clear text over plain http, which is fine on a home network but not across the internet (put it behind HTTPS for that). Starting with `HOST` set and no token prints a warning.
- **One server per data folder.** The server takes `data/server.lock` (pid and port); a second server on the same folder refuses to start and names the first. A leftover lock from a crash never blocks a start. (Servers older than this check don't take the lock, so stop an old one before starting a new one on the same folder.)
- The Docker image and the Home Assistant add-on set `HOST=0.0.0.0` themselves (they need it for port mapping and ingress). For a Docker container reachable from your network, also pass `-e JARDIN_TOKEN=…`. The add-on is protected by Home Assistant's own sign-in.

### Connecting Home Assistant

- **Standalone server:** in Settings → Home Assistant, enter your HA URL and a long-lived access token. You can also set the `HA_URL` and `HA_TOKEN` environment variables. The token is stored only on the server, in `data/secrets.json`.
- **As an add-on:** add this repository in *Settings → Add-ons → Add-on store → ⋮ → Repositories*, then install **Jardin**. It appears in the sidebar via ingress and uses the Supervisor API automatically. See [`jardin/DOCS.md`](jardin/DOCS.md). The add-on image clones this repo at build time, so the repo must be reachable from your HA host.
- **Docker:** `docker build -t jardin . && docker run -p 8787:8787 -v jardin-data:/data -e HA_URL=… -e HA_TOKEN=… -e JARDIN_TOKEN=… jardin`

Valves may be `switch.*`, `valve.*` or `input_boolean.*`.

## Layout

```
src/core/      pure, tested domain logic shared by UI and server
  solar.ts       sun position, sunrise/sunset, clear-sky irradiance
  shade.ts       3D shadow casting, sun-hour/DLI maps, skyline, point analysis
  placement.ts   best-bed-position search (summed-area tables)
  autofill.ts    automatic placement: where each crop goes (sun, shade side, companions, rotation, windows)
  advice.ts      what to grow and how many: the Claude request/prompt/answer checks and the built-in estimate
  plants.ts      crop library (spacing, sun, timing, Kc, pH, feeder class, yield, companions)
  succession.ts  planting intervals, date-aware occupancy, slot scheduling, rotation, follow-ons
  bed.ts         companion/sun/height/rotation checks
  tasks.ts       season task list (seed starting → prep → sow → side-dress → harvest)
  soil.ts        pH fit, lime/sulfur calculator, nutrient & compost advice
  health.ts      degree-day pest models; Hutton, TOMCAST, mildew, blossom-drop risk
  today.ts       ranked daily agenda (UI + notification digest)
  journal.ts     harvest totals vs. expected yields
  water.ts       FAO-56 water balance, canopy cover, crop-specific refill points, sensors
  growth.ts      thermal-time development & weather risk alerts
  schedule.ts    frost-date seasons, planting timelines, "plant now"
  simulate.ts    whole-season replay against historical weather
  weather.ts     Open-Meteo forecast (daily + hourly), archive, year-to-date, frost dates
src/ui/        React UI (canvas map, SVG charts); sun maps computed in a Web Worker
server/        node:http API, JSON storage, Home Assistant client, irrigation controller,
               daily digest/frost notifications, HA sensor publishing, Claude (the `claude` CLI)
jardin/        Home Assistant add-on
```

## Model notes and limits

- Shading treats tree crowns as ellipsoids with fixed light transmission: about 20% in leaf, 65% leafless, 10% evergreen. It ignores terrain slope and reflected light.
- DLI uses a simple clear-sky model, so treat it as relative. The forecast view scales it by Open-Meteo's forecast radiation.
- The water balance treats each bed as one irrigation zone. Crops contribute by canopy area, empty squares count as bare or mulched soil, and root depth is capped by bed soil depth. Calibrated sensors are the best correction.
- Days-to-maturity are seed-catalogue figures. Development speeds up or slows down with temperature and light relative to typical conditions.
- Pest degree-day thresholds are approximate figures from US land-grant extension services and use a January 1 start, so treat them as "start scouting" prompts. Disease models estimate leaf wetness from hourly humidity ≥ 90% or rain rather than a leaf-wetness sensor.
- Yields are typical home-garden figures for SFG spacing, useful for planning quantities, not promises.
