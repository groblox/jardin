# What Jardin does

This folder is the specification: every journey a gardener takes through Jardin, and the promises the
app keeps along the way, written as [Gherkin](https://cucumber.io/docs/gherkin/reference/) scenarios.
It is also the test suite. `npm test` runs each scenario against the real code, and fails if a step has no
meaning or a feature has no test.

| Feature | What it covers |
|---|---|
| [garden-setup](garden-setup.feature) | The sample yard, the lot outline, location, frost dates, the five site steps |
| [site-planner](site-planner.feature) | Placing, moving, turning and resizing beds, trees, buildings and fences; the 3D view and its cameras |
| [sun-and-shade](sun-and-shade.feature) | Where the sun is, what it shades at any hour, hours of sun, the best place for a bed |
| [survey-my-yard](survey-my-yard.feature) | Trees, houses and height scans from public maps |
| [beds-and-planting](beds-and-planting.feature) | Square-foot planting, neighbours, rotation, succession, auto-fill, unknown crops |
| [planning-help](planning-help.feature) | Amounts for the household, optional advice from Claude, season simulation |
| [seeds](seeds.feature) | The seed box, germination tests, the shopping list |
| [tasks-and-calendar](tasks-and-calendar.feature) | Jobs, today's list, done / snooze / not this year, calendar export |
| [journal-and-harvests](journal-and-harvests.feature) | Notes, harvests in any unit, totals per season |
| [weather-and-frost](weather-and-frost.feature) | Forecast, frost and heat warnings, pests and diseases, offline weather |
| [watering](watering.feature) | Valves, runs that always end, the allow-list, automatic watering, the water model |
| [home-assistant](home-assistant.feature) | Connecting, wrong tokens, offline behaviour, soil probes |
| [notifications](notifications.feature) | The daily message, frost alerts, Pushover, links into the app |
| [data-and-backups](data-and-backups.feature) | Saving, conflicts, old files, damaged files, backups, moving to another computer |
| [every-screen](every-screen.feature) | Every page at 1440×900 and 390×844, phone navigation, links |
| [non-functional](non-functional.feature) | Performance, data integrity, security and privacy, accessibility, reliability |

## How a scenario runs

Each scenario carries one tag, which says how much of Jardin takes part:

- `@domain` runs the pure rules in `src/core` directly. Milliseconds each.
- `@api` starts the real server on a free port, with a temporary data folder and a stand-in Home
  Assistant and weather service. No real valve, account or network is ever touched.
- `@browser` drives the built app in Chromium against such a server.

```sh
npm test                 # @domain and @api, with the unit tests
npm run test:browser     # @browser (needs `npm run build` first, and Chrome or Chromium)
```

The step definitions are in `tests/specs/`. The table that ties every feature to its modules and tests is in
[docs/architecture.md](../docs/architecture.md#traceability).

## Words used here

- **Lot**: the property, measured in feet from its top-left corner on the map.
- **Square**: one square foot of a bed. Beds are planted by the square.
- **Season**: the year of the spring last frost. South of the equator it runs over New Year.
- **Planned / in the ground / pulled**: the three states of a planting.
- **Valve**: a Home Assistant `switch`, `valve` or `input_boolean` that lets water into a bed. Nothing else.
