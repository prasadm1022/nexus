# Nexus v1.0.0

**Nothing here has had an external security review. Treat every control as a design claim, and do not use it to protect anything you cannot afford to lose. Trading is paper only.**

The first official release of **Nexus by Hades Vault**: an open-source framework for an AI company you direct as CEO. You give a goal; the core routes it to departments, department heads staff agent teams, and each team works until you sign off. A separate process, `vaultd`, holds every key, and no agent can approve its own spending or an irreversible action. The website is [nexus.hadesvault.com](https://nexus.hadesvault.com).

## Get started

Download `nexus-v1.0.0.tar.gz` below, check it (see [Verify what you download](#verify-what-you-download)), then:

```
tar xzf nexus-v1.0.0.tar.gz && cd nexus-v1.0.0
node nexus.mjs demo
```

To build from source instead, clone the repository and run `begin-setup.cmd` (Windows) or `./begin-setup.sh` (macOS, Linux). Node 26 LTS is the target; Node 24.11 or newer works.

## What is in it

- **The company.** Fourteen department packs (software, research, finance, HR, security, legal, marketing and more) with role templates, SOPs and skills; goal intake and charters, routing, tickets, budgets, vetoes and sign-off.
- **The vault.** Field-encrypted SQLite and blobs, a secret store that hands out handles instead of values, a hash-chained audit log, capability tokens, approval cards, single-use receipts, taint tracking, an egress allowlist and a kill switch.
- **One-step setup.** `begin-setup` checks Node and git and offers to install them, builds, puts `nexus` on your PATH, makes your vault, starts `vaultd` and opens the dashboard. A second run skips finished steps; `--uninstall` removes the command and keeps your data.
- **`nexus dashboard`.** The company dashboard (SolidJS) and its API on one loopback port, behind a one-time launch link, a strict session cookie, host, origin and CSRF checks and a strict CSP.
- **Connect your coding agent.** Setup → Agents, `nexus agents connect <agent>` or `connect-agent.ps1` / `.sh` finds Claude Code, Codex, Gemini CLI, Cursor, VS Code, Windsurf, Qoder, OpenCode and Continue, plus Ollama and LM Studio on loopback. Connecting shows the exact change to the agent's config, keeps a backup and logs it. Goals that arrive from an agent are drafts until you approve them in the vault console.
- **Move your data.** Setup → Storage or `nexus home move <folder>` copies everything, checks every file by SHA-256 and every database by SQLite's integrity check, and puts everything back if any step fails.
- **Learning and memory.** Traces, lessons, a distiller with quarantine, graduation levels and working, episodic and graph memory. Learning never widens what an agent may do.
- **Finance and trading.** A double-entry ledger with reports and a paper trading engine. Nothing routes a live order.
- **Cross-platform.** The full test suite runs on Linux, macOS and Windows in CI.

## Coming from hades-vault

Nexus was called hades-vault. Its earlier tags, v2.0.0, v3.0.0 and a v3.1.0 preview, were withdrawn when the numbering started again at 1.0.0, so an older install reports a higher version number than this one. Nothing else needs doing: `~/.hades`, `HADES_HOME`, `HADES_DEBUG`, `HADES_AUDIT_PRIVATE` and `node hades.mjs` still work and print a notice, and `nexus connect` upgrades a `hades` entry and its managed block in place. Stored formats, key labels and the `hv-secret://` handle scheme are unchanged, so existing vaults open as before. The hades-vault names go in Nexus 2.0. To move your data to `~/.nexus`, use Setup → Storage.

## What is not done

- No external security review (HV-108). Internal adversarial passes found and fixed issues each time, which suggests more remain.
- A real model has never been called; the tests, the gate suites and the demo use scripted models, so they show the machinery, not model quality.
- A local model or a cloud key is detected but not yet used as the company's own model (HV-126); the agent you connect brings its own.
- Connectors to real services are mock-backed; pack skills are unsigned.
- The dashboard cannot create a vault (run `nexus init`, or `begin-setup`), and it runs in the foreground only.
- The agent config writers for Gemini CLI, Cursor, VS Code and Windsurf follow those tools' documentation; no client was restarted against them in testing.
- On Windows, vaultd's stop is abrupt (Windows has no SIGTERM), and tests that need symbolic links skip on a machine without Developer Mode.

## Verify what you download

The release attaches `nexus-v1.0.0.tar.gz` (the bundled command, the department packs, the dashboard, the `hades.mjs` shim, `LICENSE` and `THIRD_PARTY_NOTICES.md`), `nexus.mjs` on its own, a SHA-256 file for each, a CycloneDX SBOM, build provenance attestations, and `nexus-media-v1.0.0.tar.gz` (the website's screenshots and loops). Check before you run anything:

```
sha256sum -c nexus-v1.0.0.tar.gz.sha256
gh attestation verify nexus-v1.0.0.tar.gz --repo prasadm1022/nexus
```

The checksum proves the file matches what the release workflow built; the attestation proves the workflow built it from this tag. Neither says the code is secure.

## Report a vulnerability

Privately, through the repository's **Security** tab → **Report a vulnerability**. See [SECURITY.md](https://github.com/prasadm1022/nexus/blob/main/SECURITY.md).

## License

MIT. Third-party code keeps its own license; see `THIRD_PARTY_NOTICES.md`.
