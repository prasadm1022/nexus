# Changelog

All notable changes to Nexus are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/) from v1.0.0.

v1.0.0 is the first official release of Nexus: see [RELEASE_NOTES.md](RELEASE_NOTES.md). The project was named hades-vault before it. The hades-vault 3.0.0 entry below is kept for its history; the hades-vault tags and a v3.1.0 preview were withdrawn when the numbering started again. [`tickets/INDEX.md`](tickets/INDEX.md) says what is done, partial or planned.

## [Unreleased]

## [1.0.0] - 2026-12-06

The changes since hades-vault 3.0.0. They first appeared in a v3.1.0 preview on 2026-12-05, which was withdrawn.

### Added

- `begin-setup` (`.cmd`/`.ps1` on Windows, `.sh` elsewhere): checks Node and git and offers to install them, installs and builds, puts `nexus` on your PATH, makes the vault, starts vaultd and opens the dashboard. Finished steps are skipped on a second run; `--uninstall` removes the command and keeps your data.
- `nexus dashboard`: the dashboard and its API on one loopback port, with a single-use launch link, a session cookie, Host and Origin checks, a CSRF header and a strict CSP. A Setup tab for storage, agents and the approval console.
- `nexus home show` and `nexus home move <folder>` (also in Setup): move the whole data folder with copy, checksum and SQLite integrity checks, a `~/.nexus-location` pointer, a vaultd restart and a full rollback on failure.
- `nexus agents list|connect|disconnect` (also in Setup, and `connect-agent.ps1`/`.sh`): finds Claude Code, Codex, Gemini CLI, Cursor, VS Code, Windsurf, Qoder, OpenCode and Continue, plus Ollama and LM Studio on loopback and set cloud-key variables (names only), and adds the `nexus` MCP server to an agent's user config after showing the diff, with a backup and a log line.

### Changed

- **Hades is now Nexus.** The command is `nexus` (`dist/nexus.mjs`), the packages are `@nexus/*`, the data folder is `~/.nexus` and the variables are `NEXUS_HOME`, `NEXUS_DEBUG` and `NEXUS_AUDIT_PRIVATE`. The MCP server a coding agent sees is `nexus`, and the managed block in `CLAUDE.md` or `AGENTS.md` uses `nexus:begin`/`nexus:end` markers. The trust kernel is still called the vault, and `vaultd` keeps its name.
- Node 26 LTS is the target; Node 24.11 or newer works (`engines`, `.nvmrc`, CI and `nexus doctor`).
- The dashboard is part of this repository (`packages/dashboard`), ported from React to SolidJS: about 177 KB of JavaScript against 394 KB.
- CI and the release workflow use `actions/checkout` 7.0.1, `actions/setup-node` 7.1.0 and `actions/attest-build-provenance` 4.2.2, pinned by commit.

### Fixed

- The approval console refused every approval made in a browser: it sent `Referrer-Policy: no-referrer`, under which browsers send `Origin: null` on a form post, and its own origin check then said "Cross-origin request refused". It now sends `same-origin`, which still sends nothing to another site.
- **Windows.** vaultd listens on loopback TCP by default, so `nexus vault start` works without `--tcp`. The git tool reads `C:\repo` as a local push target, not as the ssh host `c`, and counts every hook in a local target as live, because Git for Windows runs hooks without an execute bit. The file tools' path guard compares case exactly unless the folder is known to ignore case, and refuses `file.txt\inner`. A skill floor folder replaced by a file is refused as tampering, as on Unix. `nexus doctor` finds `git.exe`. Agent and program lookup on PATH follow Windows rules.
- **macOS.** `openChecked` now checks that the file it opened is inside the allowed folders on every platform, not only where `/proc` exists.
- The whole test suite runs on Linux, macOS and Windows in CI. Tests that need symbolic links skip, with the reason, on a Windows machine without Developer Mode.

### Kept working from hades-vault 3.0 (removed in Nexus 2.0)

- `node hades.mjs ...` runs `nexus.mjs` and says so on stderr.
- `HADES_HOME`, `HADES_DEBUG` and `HADES_AUDIT_PRIVATE` are still read when the `NEXUS_` name is not set; `HADES_HOME` prints a deprecation line.
- A v3.0 home in `~/.hades` is still used when `~/.nexus` does not exist, with a line on stderr saying so.
- `nexus connect` replaces a v3.0 `hades` intake server entry and a `hades-vault` managed block in place, and leaves a server named `hades` that is not the intake server alone.
- Ticket IDs `HV-…` stay valid; new tickets may use `NX-…`.

### Not renamed, on purpose

- Stored formats and crypto domain labels (`hades-vault/v1/…`, `hades-skill-signature/1`, `hades.ledger.snapshot`, the keystore service name and others), the `x-hades-issuer` header between the CLI and vaultd, and the `hv-secret://` handle scheme. Changing them would make existing vaults, signed skills and stored handles unreadable.

## hades-vault [3.0.0] - 2026-12-04

First public release, built in one autonomous pass. No external security review.

### Added

- TypeScript monorepo on Node 22 with 17 packages, strict types, zod at every boundary, vitest and fast-check, and one command (`npm run check`) for format, lint, typecheck, tests, license, secret-literal, notices, audit and ticket checks.
- Trust kernel: a keystore with passphrase and printed recovery key, field-encrypted SQLite storage, an encrypted blob store, a secret store that returns handles, a secret scrubber and a hash-chained audit log (`@hades/vault`); and the `vaultd` process with capability tokens, approval cards, single-use receipts, step-up checks, a kill switch, an egress broker, a tool gateway and taint tracking (`@hades/vaultd`).
- Agent runtime: provider interface with Anthropic Messages and OpenAI-compatible providers, scripted and replay providers for tests, the agent loop, cost accounting, a model router, reversible context compaction, an MCP client pool, built-in tools and an execution sandbox policy (`@hades/runtime`).
- Skills: SKILL.md codec and validator, a static scanner, ed25519 signing and revocation, a registry with quarantine, a loader and an evaluation harness (`@hades/skills`).
- Company: thirteen departments as data, goal intake and charters, routing, ticket decomposition, HR, the SOP engine, budgets, conflict handling, vetoes and sign-off (`@hades/org`).
- Learning plane: provider-terms gate, trace recorder, reviewer and lessons, distiller, quarantine evaluation, eval board, promotion ladder, graduation levels G0 to G3, strategy notes, a low-risk backlog generator and a teacher-dependence report (`@hades/learning`), and working, episodic and graph memory (`@hades/memory`).
- Domain engines: a double-entry ledger with reports (`@hades/finance`) and a paper trading engine with scorecard, replay and paper clock (`@hades/trading`). Nothing routes a live order.
- Connector SDK with a conformance kit, and mock-backed email and calendar connectors (`@hades/connectors`).
- Department packs for fourteen departments — software development, maintenance, research and development, executive, HR, ops, security, QA and audit, data, finance, treasury and trading, legal and compliance, sales and support, and marketing — with 21 role templates, 49 SOPs and 64 skills, plus a consent and send gate (`@hades/packs`).
- The `hades` command with an offline scripted demo, a local approval console, coding-agent adapters and the goal-intake MCP server (`@hades/cli`, `@hades/console`, `@hades/adapters`). The demo is scripted and offline, and the console is server-rendered on loopback.
- `hades connect claude-code|codex|qoder|json`: registers the goal-intake MCP server in a coding agent's own config (`.mcp.json`, or the Codex TOML table, printed) and writes a managed instruction block in `CLAUDE.md`/`AGENTS.md` that sends work through Hades as a draft. Idempotent; a file it cannot read is reported, not rewritten (HV-125).
- `hades trace`: a loopback snapshot endpoint, an SSE event stream and an operator endpoint (halt, nudge, comfort, approval) for animated dashboards, with an optional bearer token and a replayable recording (`@hades/trace`).
- Gate suites and an offline demo on scripted providers (`@hades/evals`): they test the machinery, not model quality.
- User documentation under `docs/`: quick start, concepts, a reference for every `hades` command, linking a coding agent, how to write a pack and a connector, and what is simulated versus real; plus a README with the department, role and skill inventory.
- Release tooling: `npm run audit` scans the tracked files and git history for secrets, private terms, local paths and stray email addresses; `npm run build` writes `dist/hades.mjs` with the department packs in `dist/packs` beside it; a release workflow packages both (never run on a hosted runner).
- Project documents: architecture, ADRs, license and reuse policy, provider terms, threat model, security invariants, survey, plan and runbooks under `knowledge/`; `SECURITY.md`; `CONTRIBUTING.md`; `THIRD_PARTY_NOTICES.md` and its generator; Claude Code skills for contributors under `.claude/`.

### Fixed

- Closing the vault's SQLite handle now actually closes it. `DatabaseSync.isOpen` is `undefined` on Node 22, so the guard in `Db.close()` skipped the close and leaked the file handle: on Windows a deleted vault left `vault.sqlite` behind with `EBUSY`, and `hades demo` failed at cleanup. The wrapper tracks its own closed state, and a regression test asserts the file can be removed after `close()`.
- `hades demo` now uses loopback TCP on Windows, where there are no Unix sockets and a directory never reports `0700`. Elsewhere it keeps the private Unix sockets. The demo test asserts loopback-only connections on both platforms.
- Memory now works on SQLite builds without FTS5. Node 22's bundled SQLite has no FTS module at all, so creating the index made every memory store fail to open and `npm run check` could not pass on that runtime. The index and its triggers are created only when the module is present; without it the triggers are removed (they would fail every write) and text search scans the same three columns with a rough suffix strip, weighted title 5, tags 2, text 1. A later build with FTS5 recreates the triggers and rebuilds the index. `MemoryDb#fts5` says which path is in use, and the vault's FTS5 test skips rather than fails on a build without the module.

### Security

- Four internal adversarial passes (F1 to F24). Every high finding is fixed with a regression test: token layers chosen by the caller, taint cleared by re-minting a run id, a card redeemed by another run, a shared passphrase standing in for a second approver, bare-repository and multi-URL pushes, and a repository planted under `.git` by `git mv`. Accepted residual risks (F9, F13, F19, F23) are in `knowledge/security/review-internal.md`.

### Note on the v3.0.0 tag

`v3.0.0` was first pushed on 2026-12-03 to `2e97c10` and published as a pre-release with no downloadable assets. On 2026-12-04 that release object was deleted and the tag was re-pointed to the release commit, so the first official release ships the code and documentation it describes. Nothing anyone had downloaded changed, because nothing had been attached. From here on, a tag that has carried a download is never moved; a bad release is fixed forward with a new version.

### Known limits

- No external security review. Internal adversarial passes found more each time, so more is likely; an internal review is not a substitute (HV-108).
- Model calls in tests, gates and the demo are scripted or replayed. The gate suites test the machinery, not model quality.
- Several tickets are partial or blocked on outside parties (counsel, an external review, real sandbox accounts, a licensed data feed, hardware keys). See `tickets/INDEX.md`.
- Windows and macOS are unverified by CI. The end-to-end suite has been run on Windows 11 with `hades vault start --tcp`; a full Windows test run still hits file-permission and socket-privacy failures, and macOS has not been run (HV-069).
