# Jardin

Garden planning & maintenance app: 3D sun/shade analysis, square-foot bed planner, growth/water/pest/disease models, and Home Assistant irrigation.
**Visibility:** Public (`groblox/jardin`) — **never commit personal paths, LAN IPs, Tailscale hostnames, emails, tokens, `.env`, or `data/` secrets.**

## Stack & Key Layout
- Node.js `>= 22.18` (native TS stripping; sole runtime dep `laz-perf`), React 19, TypeScript 7, Vite 8, Vitest 5.
- `src/core/` — pure shared domain logic (no DOM/Node): `solar`, `shade`, `placement`, `autofill`, `advice`, `plants`, `succession`, `bed`, `tasks`, `soil`, `health`, `today`, `journal`, `water`, `growth`, `schedule`, `simulate`, `weather`.
- `src/ui/` — React SPA (canvas map, SVG charts, `sun.worker.ts`).
- `server/` — `node:http` API (`index.ts`), JSON store (`data/garden.json`), HA client, irrigation, notifications, optional Claude CLI auto-fill.
- `tests/` — Vitest unit & `server-*.test.ts` tests; `scripts/` — `fake-ha.ts`, `fake-weather.ts`.
- `jardin/` — HA add-on (`DOCS.md`, Dockerfile, config). Docs: `README.md`, `handoff.md`.

## Commands
- `npm run dev:server` — API with `--watch` (`http://127.0.0.1:8787`; env `PORT`, `DATA_DIR`).
- `npm run dev` — Vite UI (`http://localhost:5173`, proxies `/api`).
- `npm run build` / `npm start` — build `dist/` / run `node server/index.ts`.
- `npm run typecheck` — `tsc --noEmit`.
- CI tests (`.github/workflows/ci.yml`, Node `22.18`):
  - `npm test -- --exclude "tests/server-*.test.ts"`
  - `npm test -- tests/server- --no-file-parallelism`

## Important Rules & Gotchas
- **Erasable TS only:** Use explicit `.ts` extensions; no `enum`, parameter properties, or `namespace`.
- **Isolate data:** Use a temp `DATA_DIR` for test servers (one server per `data/server.lock`); never mutate `data/garden.json`.
- **Loopback default:** Binds `127.0.0.1`; set `JARDIN_TOKEN` if using `HOST=0.0.0.0`. Keep `HA_TOKEN` / `data/secrets.json` out of git.
- **Units & dates:** Feet for layout (`x` right, `y` down), metric physics, imperial UI; local `YYYY-MM-DD` dates (`parseIso` uses local noon).
- **Ingress-safe paths:** Keep Vite `base: './'` and relative `api/...` URLs. No Python venvs.
