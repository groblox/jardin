# Architecture

Jardin's structure follows from its [specification](../specs/README.md). The scenarios ask for three kinds
of thing, and each gets its own layer:

- **Rules that must be right**: where the shadow falls, when to sow, when to water. They need no
  screen and no network, so they live in a pure core that is quick to test.
- **Effects that must be safe**: saving the one file that matters, opening a valve that must close again.
  They live in the server, behind small adapters that can be replaced in a test.
- **A picture of both** that a gardener can use at a desk or with one thumb. That is the page.

```mermaid
flowchart LR
  subgraph page [src/ui — the page]
    views[views] --> state[state]
    views --> scene3d[scene3d]
    state --> worker[sun worker]
    state --> api[api client]
  end
  subgraph core [src/core — pure rules]
    rules[site · weather · crops · sun · water · planning · scene · care · today · gardenfile]
  end
  subgraph server [server — effects]
    routes[routes] --> storage[storage]
    routes --> irrigation[irrigation]
    routes --> agenda[agenda]
    irrigation --> adapters[integrations]
    agenda --> adapters
  end
  page --> core
  server --> core
  api -- "relative /api URLs" --> routes
  adapters --> HA[(Home Assistant)]
  adapters --> meteo[(Open-Meteo)]
  adapters --> maps[(OSM · canopy map · USGS)]
  storage --> disk[(data/)]
```

Arrows are imports, or calls where they leave a box. The core imports nothing outside itself. The server and
the page never import each other; they share the core's types and the HTTP API. `tests/architecture.test.ts`
fails the build if any of this stops being true.

## Core: `src/core`

Plain functions over plain data. No DOM, no Node, no clock hidden inside a rule: a function that depends on
the date takes it as an argument (some default to now, for the convenience of the page). The one thing drawn
by chance is the id of something new.

Each folder may import from itself and from those above it.

| Folder | Holds |
|---|---|
| `shared` | Dates, units, polygons, the server's feature list |
| `model` | The garden's types, page links, the planting note |
| `site` | Map geometry, the lot, turned beds, edits, imports from public maps, the laser-scan format |
| `weather` | Open-Meteo parsing, frost-date estimates |
| `crops` | The crop catalogue and guides, growth stages, thermal growth, soil |
| `sun` | Solar position, shade, sun maps, bed placement, sky photos |
| `water` | The water balance, sensor freshness, soil probes, the automatic-watering decision |
| `planning` | Calendar, putting crops into squares, succession, bed checks, tasks, seeds, auto-fill, advice, simulation, journal |
| `scene` | The garden as solids to draw in 3D, and where to stand to see them |
| `care` | Pests, diseases, the season's health outlook |
| `today` | Today's list, its marks, the season strip |
| `gardenfile` | Validation, migration, the sample yard, backups: everything about the file itself |

### The garden file

`data/garden.json` is `version: 1` and stays so: files written by any earlier release open unchanged.
This is how everything that comes from outside is dealt with:

1. `gardenProblem(value)` says why something cannot be a garden, or returns `null`.
2. `migrateGarden(garden)` fills in what older versions did not have. It repairs, and it keeps fields it
   does not know.
3. `repairGarden(value)` opens the server's own file even when it is damaged. It sets aside what is beyond use,
   says so in words, and the server keeps a copy of the file as it was.
4. One rule ties them together: **whatever `migrateGarden` returns passes `gardenProblem`**. So a garden that
   opens can always be saved. A randomised test holds it to that.

`node scripts/check-garden.ts <file>` tells what a file holds and whether all of it opens. It only reads.

A crop this version does not know keeps its planting, is shown as unknown, and takes no part in the sums.

### One model of the shade, two pictures

The 2D map and the 3D view show the same numbers. `sun/transmission.ts` answers one question: how much of
the sun reaches this point? Sun maps, live shadows, the horizon chart and the ground in 3D are all drawn
from it. The 3D engine lights the scene for looks, but takes no shadow from the graphics card.

`scene/scene.ts` turns a garden into a list of solids (`buildScene`), and `scene/camera.ts` works out where to
stand to see them. Both are plain data, so the 3D scenarios are mostly tested without a browser.

## Server: `server`

`node:http`, no framework. `index.ts` reads the configuration, takes the lock, starts the app and handles
signals. `app.ts` puts the parts together; tests build the same app with a stand-in for the outside world.

| Folder | Holds |
|---|---|
| `http` | Router, request bodies, errors, access control, static files |
| `routes` | One file per subject; each turns a request into one call |
| `storage` | Atomic JSON files, the garden and its versions, backups, photos, the lock |
| `integrations` | Home Assistant, Open-Meteo, Pushover, Claude, public maps, laser scans |
| `irrigation` | Runs, shut-off, automatic watering |
| `agenda` | Today's list on the server, notifications, sensors published to Home Assistant |

Parts are made by functions (`createIrrigation({ … })`) that are given what they need. There are no
module-level singletons, so a test can run several servers in one process.

### HTTP API

The API is unchanged from earlier releases, so old tabs, the add-on and the launcher keep working.

- `GET /api/health` always answers, without a token: `{"ok":true,"version":…,"startedAt":…,"features":[…],"authRequired":…}`.
- Errors are `{"error":"a sentence fit to show"}` with an honest status: 400 bad input, 401 no token,
  404 not there, 409 changed elsewhere, 413 too big, 428 no base version, 502 a service behind Jardin
  failed, 503 not set up.
- Everything before `/api/` in a path is ignored, which is what makes Home Assistant ingress work.

### Saving

A save names the version it started from (`X-Jardin-Base`). If another device saved since, the answer is 409
and nothing is written. Files are written next to the old one and renamed over it, one write at a time per
file. The server refuses to start on a `garden.json` it cannot read. It snapshots the file daily, before a
large deletion and before an overwrite.

### Valves

Water is the one thing here that can do damage, so the rule "a valve that opens will close" is kept in depth:

1. The page offers only `switch`, `valve` and `input_boolean` entities.
2. The server refuses to save a bed pointed at anything new that is not one of them.
3. `irrigation.start` checks the entity, the minutes (at most 120) and that nobody else has the valve open.
4. The Home Assistant client itself will not switch anything outside the list.
5. A run is written to disk with its end time. A timer closes it; a loop every 15 seconds catches what the
   timer misses; the next start closes what a crash left behind; a shutdown closes everything first.
6. If opening fails, the valve is closed anyway, and retried until Home Assistant answers.

There is no route that passes an arbitrary service call through to Home Assistant.

## Page: `src/ui`

React without a state library.

| Folder | Holds |
|---|---|
| `state` | The garden and its undo history, saving and conflicts, weather, sensors, sun workers, navigation. One hook each, joined by `useGarden()` |
| `scene3d` | The Three.js engine and its React shell |
| `views` | One folder or file per page. A page with much to edit has one hook that holds what is being edited (`useSiteEditor`, `useBedEditor`); its panels are given that hook's result |
| `components` | Buttons, dialogs, popovers, fields, charts |
| `styles` | CSS by subject, in the order it is applied |

### 3D engine

`scene3d/engine.ts` is a class with a small surface: `setScene`, `setGround`, `setSun`, `setCamera`,
`pick`, `dispose`. React tells it what changed; it knows nothing of React.

- **Loaded on demand.** Three.js is only fetched when the 3D view is opened.
- **Draws on demand.** A frame is drawn when something changed. An idle yard costs nothing.
- **Gives everything back.** Every geometry, material and texture is registered when made and disposed with
  its owner, and the WebGL context is released on close.
- **Fails politely.** Without WebGL, or when the context is lost, the page says so and offers the map.

### Accessibility

Dialogs hold the focus and return it. Popovers open from the keyboard and close with Escape. Whatever can be
done by dragging, in 2D or 3D, can also be done from the list of things on the site and its number fields.

## Tests

| Where | What |
|---|---|
| `tests/specs/domain/` | Steps of the `@domain` scenarios: the core, called directly |
| `tests/specs/api/` | Steps of the `@api` scenarios: the whole server on a free port, over HTTP |
| `tests/specs/browser/` | Steps of the `@browser` scenarios: the built page in Chrome, against such a server |
| `tests/*.test.ts` | Unit tests, for what is too fine for a scenario |
| `tests/support/` | Gardens, a clock, and the made-up outside world: Home Assistant, weather, maps |

`tests/specs/gherkin.ts` reads the feature files and `steps.ts` ties sentences to code. A sentence that means
nothing, or two things, is an error, and so is a step no scenario uses.

## Coding preferences

The owner's preferences, as found in `AGENTS.md`, the code and its history, and how each is kept.

- [x] **Strict TypeScript that Node can run as it is**: erasable syntax only, `.ts` in imports, no build step
  for the server. `tsc` checks `strict` and `erasableSyntaxOnly`.
- [x] **Few dependencies**: at run time the server needs `laz-perf` and nothing else. The page uses React, and
  Three.js for the 3D view. Tests add Vitest and `playwright-core`. The Gherkin runner is 100 lines, not a
  framework.
- [x] **Small files, one subject each**: no source file over 500 lines, tables of data aside. Checked.
- [x] **No dead code**: `noUnusedLocals`, plus a test that every export is imported somewhere.
- [x] **Local first**: binds to loopback, one JSON file, works offline with the last forecast, no account.
- [x] **Feet for the layout, metric for the physics, plain English on the page.**
- [x] **Comments say why**, not what.
- [x] **Tests that would fail**: domain rules are tested directly, the server through real HTTP, the page in a
  real browser.
- [x] **Public repository**: no personal paths, addresses, names of devices or keys. Checked by a test.

## Traceability

<!-- `tests/specs/coverage.test.ts` checks that every feature is listed here, and that every path exists. -->

| Feature | Modules | Tests |
|---|---|---|
| [garden-setup](../specs/garden-setup.feature) | `src/core/gardenfile/setup.ts` `src/core/gardenfile/sample.ts` `src/core/gardenfile/location.ts` `src/core/site/lot.ts` `src/core/weather/weather.ts` `src/ui/views/site` | `tests/specs/domain/garden.ts` `tests/specs/browser/site.ts` `tests/setup.test.ts` `tests/location.test.ts` `tests/lot.test.ts` `tests/garden.test.ts` |
| [site-planner](../specs/site-planner.feature) | `src/core/site/edit.ts` `src/core/site/pick.ts` `src/core/site/bedgeo.ts` `src/core/scene` `src/ui/scene3d` `src/ui/views/site/map` | `tests/specs/domain/site.ts` `tests/specs/browser/site.ts` `tests/editing.test.ts` `tests/bedgeo.test.ts` `tests/lot.test.ts` |
| [sun-and-shade](../specs/sun-and-shade.feature) | `src/core/sun` `src/ui/state/useSun.ts` `src/ui/sun.worker.ts` `src/ui/views/site/SunClock.tsx` | `tests/specs/domain/sun.ts` `tests/specs/browser/site.ts` `tests/solar.test.ts` `tests/shade.test.ts` `tests/skyphoto.test.ts` `tests/bedsun.test.ts` |
| [survey-my-yard](../specs/survey-my-yard.feature) | `src/core/site/survey.ts` `src/core/site/lidar.ts` `src/core/site/photogrammetry.ts` `server/integrations/openstreetmap.ts` `server/integrations/canopy.ts` `server/integrations/lidar` `server/routes/survey.ts` | `tests/specs/domain/site.ts` `tests/specs/api/server.ts` `tests/survey.test.ts` `tests/lidar.test.ts` `tests/photogrammetry.test.ts` |
| [beds-and-planting](../specs/beds-and-planting.feature) | `src/core/planning` `src/core/crops/plants.ts` `src/ui/views/beds` | `tests/specs/domain/beds.ts` `tests/specs/browser/gardening.ts` `tests/succession.test.ts` `tests/autofill.test.ts` `tests/autofill-followon.test.ts` `tests/plantingnote.test.ts` `tests/plantguide.test.ts` `tests/polish.test.ts` |
| [planning-help](../specs/planning-help.feature) | `src/core/planning/advice.ts` `src/core/planning/simulate.ts` `server/integrations/claude.ts` `server/routes/assistant.ts` `src/ui/views/Autofill.tsx` `src/ui/views/SimulateView.tsx` | `tests/specs/domain/beds.ts` `tests/specs/api/server.ts` `tests/advice.test.ts` `tests/server-claude.test.ts` |
| [seeds](../specs/seeds.feature) | `src/core/planning/seeds.ts` `src/core/planning/seedstart.ts` `src/ui/views/SeedsPanel.tsx` `src/ui/views/SeedStart.tsx` | `tests/specs/domain/beds.ts` `tests/germination.test.ts` `tests/seedstart.test.ts` `tests/sowing-guide.test.ts` |
| [tasks-and-calendar](../specs/tasks-and-calendar.feature) | `src/core/planning/tasks.ts` `src/core/planning/ics.ts` `src/core/today` `src/ui/views/today` `src/ui/views/PlanView.tsx` | `tests/specs/domain/days.ts` `tests/specs/browser/gardening.ts` `tests/today.test.ts` `tests/phase2.test.ts` `tests/wave4.test.ts` |
| [journal-and-harvests](../specs/journal-and-harvests.feature) | `src/core/planning/journal.ts` `src/ui/views/JournalView.tsx` | `tests/specs/domain/beds.ts` `tests/specs/browser/gardening.ts` `tests/polish.test.ts` `tests/phase2.test.ts` |
| [weather-and-frost](../specs/weather-and-frost.feature) | `src/core/weather/weather.ts` `src/core/care` `server/integrations/weather.ts` `src/ui/views/ForecastView.tsx` `src/ui/views/HealthView.tsx` | `tests/specs/domain/days.ts` `tests/specs/api/server.ts` `tests/specs/browser/gardening.ts` `tests/health.test.ts` `tests/review-fixes.test.ts` |
| [watering](../specs/watering.feature) | `src/core/water` `server/irrigation/irrigation.ts` `server/integrations/home-assistant/client.ts` `src/ui/views/WaterView.tsx` | `tests/specs/domain/days.ts` `tests/specs/api/watering.ts` `tests/specs/browser/gardening.ts` `tests/irrigation.test.ts` `tests/stale-soil.test.ts` `tests/round3.test.ts` |
| [home-assistant](../specs/home-assistant.feature) | `server/integrations/home-assistant` `server/routes/homeassistant.ts` `src/core/water/soilprobes.ts` `src/core/water/sensors.ts` `src/ui/views/settings/HaSection.tsx` | `tests/specs/domain/days.ts` `tests/specs/api/homeassistant.ts` `tests/specs/browser/gardening.ts` `tests/sensors.test.ts` `tests/soilprobes.test.ts` `tests/demo-probes.test.ts` `tests/server-input.test.ts` |
| [notifications](../specs/notifications.feature) | `server/agenda` `server/integrations/pushover.ts` `src/core/model/links.ts` | `tests/specs/domain/days.ts` `tests/specs/api/homeassistant.ts` `tests/phase2.test.ts` |
| [data-and-backups](../specs/data-and-backups.feature) | `src/core/gardenfile` `server/storage` `server/routes/garden.ts` `src/ui/state/saver.ts` `src/ui/views/settings/DataSection.tsx` | `tests/specs/domain/garden.ts` `tests/specs/api/data.ts` `tests/specs/browser/gardening.ts` `tests/saver.test.ts` `tests/server-sync.test.ts` `tests/full-backup.test.ts` `tests/check-garden.test.ts` `tests/server-lock.test.ts` |
| [every-screen](../specs/every-screen.feature) | `src/ui/App.tsx` `src/ui/state/useNavigation.ts` `src/core/model/links.ts` `src/ui/styles` | `tests/specs/domain/garden.ts` `tests/specs/browser/screen.ts` |

What the specification asks beyond features is in [non-functional](../specs/non-functional.feature):

| Rule | Kept by | Tests |
|---|---|---|
| [non-functional](../specs/non-functional.feature) | `src/core` `server/storage/files.ts` `server/http/access.ts` `server/index.ts` `src/ui/scene3d/engine.ts` | `tests/specs/domain/quality.ts` `tests/specs/api/server.ts` `tests/specs/api/data.ts` `tests/specs/browser/screen.ts` `tests/architecture.test.ts` `tests/server-access.test.ts` |
| Performance | Shade as sums over compiled obstacles; the sun map in a worker; Three.js loaded when opened | `tests/specs/domain/quality.ts` `tests/specs/browser/screen.ts` |
| Data integrity | Write beside and rename, one at a time; versions; backups | `tests/specs/api/data.ts` `tests/server-sync.test.ts` |
| Security & privacy | Loopback by default, token, host check, allow-list of valves, scan of the repository | `tests/specs/api/server.ts` `tests/specs/api/watering.ts` `tests/specs/domain/quality.ts` |
| Accessibility | Names, focus rings, contrast, sizes, less motion | `tests/specs/browser/screen.ts` |
| Reliability | Everything outside may fail: last forecast kept, valves closed again, lock on the data | `tests/specs/api/watering.ts` `tests/specs/api/homeassistant.ts` |
