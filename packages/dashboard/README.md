# @nexus/dashboard

The company dashboard: an animated office floor plus panels for work, money, approvals, people, the
host machine, learning and setup. It is a SolidJS app that reads one thing, an append-only
`TraceEvent` stream, from one of three sources. `nexus dashboard` serves it on loopback.

Status: merged from the separate dashboard project in Nexus 1.0 and ported from React to SolidJS. No
external security review. Do not describe it as production-ready.

## Sources

Chosen at build time with `VITE_NEXUS_SOURCE` (see `.env.example`):

| Source  | What it shows                                                                     |
| ------- | --------------------------------------------------------------------------------- |
| `sim`   | A deterministic simulated company (default, seed `VITE_SIM_SEED`). Not real work. |
| `vault` | The live timeline served by the CLI's trace server (`/v1/trace/*`).               |
| `log`   | A recorded NDJSON log replayed at the pace it was written (`VITE_LOG_URL`).       |

`npm run build` builds the copy that `nexus dashboard` serves with `VITE_NEXUS_SOURCE=vault` and
`VITE_VAULT_URL=same-origin`, so it talks only to the server that served it and sends the
`x-nexus-csrf` header on every change (`src/data/api.ts`).

## The Setup tab

Served only by `nexus dashboard` (the dev server has no API behind it):

- **Storage:** where the data lives and how big it is, a folder picker, a target check, and Move
  (needs the vault passphrase). See `home move` in `@nexus/cli`.
- **Agents:** coding agents and local models found on this machine, with Connect and Disconnect.
  Each shows the exact change to the agent's config file before Apply. Cloud keys are listed by
  variable name only.
- **Approvals:** opens the approval console in its own tab. Approving never happens in the dashboard.

## Commands

```
nexus dashboard              # the built dashboard, live, on http://127.0.0.1:8787
npm run dashboard:dev        # Vite dev server on http://127.0.0.1:5178 (hot reload, sim by default)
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
- Production bundle: about 177 KB of JavaScript (55 KB gzipped) with the Setup tab, against 394 KB for the React
  build it replaced.

## What is simulated

Everything in `sim` mode, including people, moods, money and approvals. In `vault` mode the work,
cards and money come from the live timeline; the office floor's moods and walking are drawn from
those events, not measured. The host panel reads the real machine (from `nexus dashboard`, or from
the dev server's probe, `vite-plugin-host-metrics.ts`).

## Known gaps

- The dev-only log recorder plugin is not served by the CLI.
- No first-run screen: a home with no vault shows the empty company; `nexus init` makes one.
- `noUncheckedIndexedAccess` is off for this package; the rest of the repo has it on.
- Approve and deny in `sim` mode change the simulation only. Real approvals still happen in the
  approval console with a presence check.
- No UI tests yet: the tests cover the simulator, reducer, log codec, scene and quality budget. The
  Setup tab was checked by hand in a browser against a throwaway vault, and the server it talks to is
  tested in `@nexus/cli`.
