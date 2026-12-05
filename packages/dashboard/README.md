# @nexus/dashboard

The company dashboard: an animated office floor plus panels for work, money, approvals, people, the
host machine and learning. It is a SolidJS app that reads one thing, an append-only `TraceEvent`
stream, from one of three sources.

Status: merged from the separate dashboard project in v3.1 and ported from React to SolidJS. No
external security review. Do not describe it as production-ready.

## Sources

Chosen at build time with `VITE_NEXUS_SOURCE` (see `.env.example`):

| Source  | What it shows                                                                     |
| ------- | --------------------------------------------------------------------------------- |
| `sim`   | A deterministic simulated company (default, seed `VITE_SIM_SEED`). Not real work. |
| `vault` | The live timeline served by the CLI's trace server (`/v1/trace/*`).               |
| `log`   | A recorded NDJSON log replayed at the pace it was written (`VITE_LOG_URL`).       |

## Commands

```
npm run dashboard:dev        # Vite dev server on http://127.0.0.1:5178 (hot reload)
npm run build                # also builds the dashboard into dist/dashboard
npx vitest run packages/dashboard
```

## How it stays light

- The world is plain mutable state outside the UI. The UI sees a snapshot rebuilt at about 6 Hz,
  never per event, and nothing is published into a hidden tab.
- The snapshot is merged into a Solid store with `reconcile`, keyed by `id`, so only DOM text whose
  value changed is written. There is no virtual DOM.
- The office floor is a single canvas with its own paint budget (`src/perf/quality.ts`), which drops
  resolution and frame rate on slow machines and when nobody is touching it.
- Production bundle: about 201 KB of JavaScript (64 KB gzipped), against 394 KB for the React build
  it replaced.

## What is simulated

Everything in `sim` mode, including people, moods, money and approvals. The host panel reads the real
machine through the dev server's probe (`vite-plugin-host-metrics.ts`); in production that probe moves
into the CLI's server.

## Known gaps

- The dev-only Vite plugins (host metrics, log recorder) are not yet served by the CLI.
- `noUncheckedIndexedAccess` is off for this package; the rest of the repo has it on.
- Approve and deny in `sim` mode change the simulation only. Real approvals still happen in the
  approval console with a presence check.
- No UI tests yet: the tests cover the simulator, reducer, log codec, scene and quality budget.
