# Jardin

Garden planning & maintenance app: 3D sun/shade analysis, square-foot bed planner, growth/water/pest/disease models, and Home Assistant irrigation.
**Visibility:** Public (`groblox/jardin`) — **never commit personal paths, LAN IPs, Tailscale hostnames, emails, tokens, `.env`, or `data/` secrets.**

## Stack & Key Layout
- Node.js `>= 22.18` (native TS stripping; sole runtime dep `laz-perf`), React 19, TypeScript 7, Vite 8, Vitest 5.
- `specs/` — what the app does, in Gherkin; every scenario runs as a test. **Change the spec first, then the code.** `docs/architecture.md` — how it is built, with the spec → code → tests table.
- `src/core/` — pure shared domain logic (no DOM/Node). Folders import only from themselves and those before: `shared`, `model`, `site`, `weather`, `crops`, `sun`, `water`, `planning`, `scene`, `care`, `today`, `gardenfile`.
- `src/ui/` — React SPA: `state/` (one hook per concern, joined by `useGarden()`), `views/`, `scene3d/` (the only place that knows Three.js; loaded on demand), `components/`, `styles/`.
- `server/` — `node:http` API: `app.ts` wires `http/`, `routes/`, `storage/` (`data/garden.json`), `integrations/` (HA, weather, maps, Claude CLI), `irrigation/`, `agenda/`. No module-level state.
- `tests/` — `specs/{domain,api,browser}` (Gherkin steps), `*.test.ts` units, `support/`; `scripts/` — `fake-ha.ts`, `fake-weather.ts`, `check-garden.ts` (does a garden file open whole?).
- `jardin/` — HA add-on (`DOCS.md`, Dockerfile, config). Docs: `README.md`; `handoff.md` is history.

## Commands
- `npm run dev:server` — API with `--watch` (`http://127.0.0.1:8787`; env `PORT`, `DATA_DIR`).
- `npm run dev` — Vite UI (`http://localhost:5173`, proxies `/api`).
- `npm run build` / `npm start` — build `dist/` / run `node server/index.ts`.
- `npm run typecheck` — `tsc --noEmit`.
- CI tests (`.github/workflows/ci.yml`, Node `22.18`):
  - `npm test -- --exclude "tests/server-*.test.ts"`
  - `npm test -- tests/server- --no-file-parallelism`
  - `npm run test:browser` — after `npm run build`; needs Chrome (or `BROWSER_PATH`).

## Important Rules & Gotchas
- **Valves:** only `switch`, `valve` and `input_boolean` entities may ever be switched, and whatever opens must close. See "Valves" in `docs/architecture.md` before touching `server/irrigation/`.
- **Erasable TS only:** Use explicit `.ts` extensions; no `enum`, parameter properties, or `namespace`.
- **Isolate data:** Use a temp `DATA_DIR` for test servers (one server per `data/server.lock`); never mutate `data/garden.json`.
- **Loopback default:** Binds `127.0.0.1`; set `JARDIN_TOKEN` if using `HOST=0.0.0.0`. Keep `HA_TOKEN` / `data/secrets.json` out of git.
- **Units & dates:** Feet for layout (`x` right, `y` down), metric physics, imperial UI; local `YYYY-MM-DD` dates (`parseIso` uses local noon).
- **Ingress-safe paths:** Keep Vite `base: './'` and relative `api/...` URLs. No Python venvs.
