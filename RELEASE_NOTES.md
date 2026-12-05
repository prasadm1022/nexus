# Nexus v3.1.0 "Nexus"

**Nothing here has had an external security review. Treat every control as a design claim, and do not use it to protect anything you cannot afford to lose. Trading is paper only.**

hades-vault is now **Nexus by Hades Vault**: an AI company you direct as CEO, with a vault that holds every key. The command is `nexus`, the website is [nexus.hadesvault.com](https://nexus.hadesvault.com), and v3.0 setups keep working.

## What is new

- **One-step setup.** `begin-setup.cmd` (Windows) or `./begin-setup.sh` (macOS, Linux) checks Node and git and offers to install them, installs and builds, puts `nexus` on your PATH, makes your vault, starts `vaultd` and opens the dashboard. Run it again and finished steps are skipped; `--uninstall` removes the command and keeps your data.
- **`nexus dashboard`.** The company dashboard, merged into this repository and ported to SolidJS (about 177 KB of JavaScript against 394 KB before), served with its API on one loopback port. Sign-in is a one-time launch link and a strict session cookie; every change is checked for host, origin and a CSRF header, under a strict CSP.
- **Move your data from the dashboard.** Setup → Storage, or `nexus home move <folder>`: vaultd stops, everything is copied, every file is checked by SHA-256 and every database by SQLite's integrity check, Nexus switches to the new folder and restarts vaultd. Any failure puts everything back. The old folder is renamed, not deleted.
- **Connect your coding agent with no command.** Setup → Agents, or `nexus agents connect <agent>`, or `connect-agent.ps1` / `.sh`. Nexus finds Claude Code, Codex, Gemini CLI, Cursor, VS Code, Windsurf, Qoder, OpenCode and Continue, plus Ollama and LM Studio on loopback and which cloud-key variables are set (by name only). Connecting shows the exact change to the agent's config, keeps a backup and logs it.
- **Node 26 LTS** is the target; Node 24.11 or newer works.

## Fixed

- The approval console refused every approval made in a browser ("Cross-origin request refused"): `Referrer-Policy: no-referrer` makes browsers send `Origin: null` on form posts. It now sends `same-origin`.
- Windows: `nexus vault start` works without `--tcp`; the git tool no longer reads `C:\repo` as an ssh host, and treats every hook in a local push target as live; the path guard compares case exactly unless the folder ignores case, and refuses `file.txt\inner`; `nexus doctor` finds `git.exe`.
- macOS: the file tools check that an opened file is inside the allowed folders, as they already did on Linux.
- The full test suite now runs on Linux, macOS and Windows in CI.

## Upgrading from v3.0

Nothing to do. `~/.hades`, `HADES_HOME`, `HADES_DEBUG`, `HADES_AUDIT_PRIVATE` and `node hades.mjs` still work and print a notice; `nexus connect` upgrades a v3.0 `hades` entry and its managed block in place. Stored formats, key labels and the `hv-secret://` handle scheme are unchanged, so existing vaults open as before. The v3.0 names go in v4. To move your data to `~/.nexus`, use Setup → Storage.

## What is not done

- A local model or a cloud key is detected but not yet used as the company's own model (HV-126); the agent you connect brings its own.
- The dashboard cannot create a vault (run `nexus init`, or `begin-setup`), and it runs in the foreground only.
- The agent config writers for Gemini CLI, Cursor, VS Code and Windsurf follow those tools' documentation; Codex and Cursor were written and read back on Windows, and no client was restarted against them in testing.
- A real model has never been called; the tests and the demo use scripted models, so they show the machinery, not model quality. On Windows, vaultd's stop is abrupt (Windows has no SIGTERM), and tests that need symbolic links skip on a machine without Developer Mode.

## Verify what you download

The release attaches `nexus-v3.1.0.tar.gz` (the bundled command, the department packs, the dashboard, the `hades.mjs` shim, `LICENSE` and `THIRD_PARTY_NOTICES.md`), `nexus.mjs` on its own, a SHA-256 file for each, a CycloneDX SBOM, build provenance attestations, and `nexus-media-v3.1.0.tar.gz` (the website's screenshots and loops). Check the hash before you run anything:

```
sha256sum -c nexus-v3.1.0.tar.gz.sha256
```

## License

MIT. Third-party code keeps its own license; see `THIRD_PARTY_NOTICES.md`.
