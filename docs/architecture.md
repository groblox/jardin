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
    rules[site · sun · crops · water · planning · care · today · gardenfile]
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

Plain functions over plain data. No DOM, no Node, no clock or random source hidden inside a rule: a function
that depends on the date takes it as an argument.

Each folder may import from itself and from those above it.

| Folder | Holds |
|---|---|
| `shared` | Dates, units, polygons, the server's feature list |
| `model` | The garden's types, page links, the planting note |
| `site` | Map geometry, the lot, turned beds, edits, imports from public maps, the laser-scan format |
| `weather` | Open-Meteo parsing, frost-date estimates |
| `crops` | The crop catalogue and guides, growth stages, thermal growth, soil |
| `sun` | Solar position, shade, sun maps, bed placement, sky photos, the 3D scene model and cameras |
| `water` | The water balance, sensor freshness, soil probes, the automatic-watering decision |
| `planning` | Calendar, succession, bed checks, tasks, seeds, auto-fill, advice, simulation, journal |
| `care` | Pests, diseases, the season's health outlook |
| `today` | Today's list, its marks, the season strip |
| `gardenfile` | Validation, migration, the sample yard, backups: everything about the file itself |

### The garden file

`data/garden.json` is `version: 1` and stays so: files written by any earlier release open unchanged.
Three functions deal with everything that comes from outside:

1. `gardenProblem(value)` says why something cannot be a garden, or returns `null`.
2. `migrateGarden(garden)` fills in what older versions did not have. It repairs, and it keeps fields it
   does not know.
3. One rule ties them together: **whatever `migrateGarden` returns passes `gardenProblem`**. So a garden that
   opens can always be saved. A randomised test holds it to that.

A crop this version does not know keeps its planting, is shown as unknown, and takes no part in the sums.

### One model of the shade, two pictures

The 2D map and the 3D view show the same numbers. `sun/transmission.ts` answers one question: how much of
the sun reaches this point? Sun maps, live shadows, the horizon chart and the ground in 3D are all drawn
from it. The 3D engine lights the scene for looks, but takes no shadow from the graphics card.

`sun/scene.ts` turns a garden into a list of solids (`buildScene`), and `sun/camera.ts` works out where to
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
3. `startRun` checks the entity, the minutes (at most 120) and that nobody else has the valve open.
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
| `views` | One folder or file per page |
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
TRACE
