/**
 * Moving the data folder (`nexus home move <dir>` and Settings → Storage location in the dashboard).
 *
 * The rule is that the old home stays the live one until the new one is complete and checked:
 *
 *   validate → stop vaultd → check the passphrase → copy → verify → config → pointer → start → retire
 *
 * Nothing in the old home is changed before "retire", and the pointer (the only thing that makes
 * the new home live) is written after the copy is verified. A failure before the pointer removes
 * the partial copy and restarts vaultd where it was; a failure after it puts the pointer back.
 * "Retire" renames the old home to `<old>.moved-<time>`; deleting it is a separate, later choice.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  type Dirent,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathsFor, readConfig, writeConfig, type NexusConfig, type Paths } from "./config";

export const MOVE_STEPS = [
  "validate",
  "stop",
  "passphrase",
  "copy",
  "verify",
  "config",
  "pointer",
  "start",
  "retire",
] as const;
export type MoveStep = (typeof MOVE_STEPS)[number];

export class MoveError extends Error {
  constructor(
    readonly step: MoveStep,
    message: string,
    readonly rolledBack: boolean,
  ) {
    super(message);
    this.name = "MoveError";
  }
}

export interface MoveDeps {
  /** Stops vaultd for this home. Says whether it was running and on TCP, to start it the same way. */
  stopVault(paths: Paths): Promise<{ wasRunning: boolean; tcp: boolean }>;
  /** Throws on a wrong passphrase. Opening the vault also leaves an audit entry. */
  checkPassphrase(cfg: NexusConfig, passphrase: string): Promise<void>;
  startVault(paths: Paths, cfg: NexusConfig, passphrase: string, tcp: boolean): Promise<void>;
  /** The pointer's current content (to put back on a failure), and how to write or remove it. */
  readPointer(): string | undefined;
  writePointer(target: string | undefined): void;
  now(): Date;
  onStep?(step: MoveStep): void;
  /** Tests only: throw right after this step, to prove the rollback. */
  failAfter?: MoveStep | undefined;
}

export interface MoveResult {
  from: string;
  to: string;
  files: number;
  bytes: number;
  /** Where the old home went, or undefined when it could not be renamed (it is left as it was). */
  retiredTo: string | undefined;
  /** Set when "retire" could not rename the old home. The move itself succeeded. */
  warning?: string;
}

const MAX_SOCKET_PATH = 100;

const inside = (child: string, parent: string): boolean => {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** Why this target cannot take the data, or undefined when it can. */
export function targetProblem(
  from: string,
  to: string,
  platform = process.platform,
): string | undefined {
  if (!isAbsolute(to)) return "give a full path";
  const a = resolve(from);
  const b = resolve(to);
  if (inside(b, a)) return "the new place is inside the current data folder";
  if (inside(a, b)) return "the current data folder is inside the new place";
  if (existsSync(b)) {
    if (!statSync(b).isDirectory()) return "that path is a file";
    if (readdirSync(b).length > 0) return "that folder is not empty";
  }
  // vaultd's sockets live in <home>/run; Unix caps a socket path near 108 bytes.
  if (platform !== "win32" && join(b, "run", "vaultd-console.sock").length > MAX_SOCKET_PATH) {
    return `that path is too long for vaultd's sockets (keep it under about ${MAX_SOCKET_PATH - 25} characters)`;
  }
  return undefined;
}

interface Entry {
  rel: string;
  sha256: string;
  size: number;
}

const sha = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Every regular file under `root`, except `run/` (sockets and the daemon's state, rebuilt on start). */
function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      const rel = relative(root, full);
      if (rel === "run" || rel.startsWith(`run${sep}`)) continue;
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}

const isSqlite = (file: string): boolean => {
  try {
    return readFileSync(file).subarray(0, 16).toString("latin1") === "SQLite format 3\u0000";
  } catch {
    return false;
  }
};

/** `PRAGMA integrity_check` on a copied database. Read-only: nothing is written to the copy. */
function integrityOk(file: string): boolean {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare("PRAGMA integrity_check").get() as Record<string, unknown> | undefined;
    return row !== undefined && Object.values(row)[0] === "ok";
  } finally {
    db.close();
  }
}

/** A path stored in the config moves with the home only when it was inside the home. */
const rebase = (p: string | undefined, from: string, to: string): string | undefined =>
  p !== undefined && inside(resolve(p), from) ? join(to, relative(from, resolve(p))) : p;

const stamp = (d: Date): string => d.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");

export function folderSize(root: string): { files: number; bytes: number } {
  let bytes = 0;
  const files = listFiles(root);
  for (const f of files) bytes += statSync(f).size;
  return { files: files.length, bytes };
}

export async function moveHome(
  from: Paths,
  toRaw: string,
  passphrase: string,
  deps: MoveDeps,
): Promise<MoveResult> {
  const to = resolve(toRaw);
  const step = (s: MoveStep): void => {
    deps.onStep?.(s);
  };
  const tripwire = (s: MoveStep): void => {
    if (deps.failAfter === s) throw new Error(`test failure after ${s}`);
  };

  // validate: nothing has changed yet, so a refusal needs no rollback
  step("validate");
  const problem = targetProblem(from.home, to);
  if (problem) throw new MoveError("validate", problem, false);
  const cfg = readConfig(from);
  const createdTarget = !existsSync(to);
  tripwire("validate");

  let current: MoveStep = "stop";
  let vault = { wasRunning: false, tcp: false };
  let pointerBefore: string | undefined;
  let pointerWritten = false;
  let startedNew = false;
  const toPaths = pathsFor(to);

  try {
    step("stop");
    vault = await deps.stopVault(from);
    tripwire("stop");

    current = "passphrase";
    step("passphrase");
    await deps.checkPassphrase(cfg, passphrase);
    tripwire("passphrase");

    current = "copy";
    step("copy");
    mkdirSync(to, { recursive: true, mode: 0o700 });
    const manifest: Entry[] = [];
    for (const file of listFiles(from.home)) {
      const rel = relative(from.home, file);
      const dest = join(to, rel);
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
      copyFileSync(file, dest);
      manifest.push({ rel, sha256: sha(file), size: statSync(file).size });
    }
    tripwire("copy");

    current = "verify";
    step("verify");
    for (const e of manifest) {
      const dest = join(to, e.rel);
      if (sha(dest) !== e.sha256) throw new Error(`${e.rel} did not copy exactly`);
      if (isSqlite(dest) && !integrityOk(dest))
        throw new Error(`${e.rel} failed its integrity check`);
    }
    tripwire("verify");

    current = "config";
    step("config");
    const vaultDir = rebase(cfg.vaultDir, from.home, to) ?? cfg.vaultDir;
    const workspace = rebase(cfg.workspace, from.home, to);
    writeConfig(toPaths, { ...cfg, vaultDir, ...(workspace !== undefined ? { workspace } : {}) });
    tripwire("config");

    current = "pointer";
    step("pointer");
    pointerBefore = deps.readPointer();
    deps.writePointer(to);
    pointerWritten = true;
    tripwire("pointer");

    current = "start";
    step("start");
    if (vault.wasRunning) {
      await deps.startVault(toPaths, readConfig(toPaths), passphrase, vault.tcp);
      startedNew = true;
    }
    tripwire("start");

    const size = manifest.reduce((n, e) => n + e.size, 0);

    // retire: the move is done; a rename that fails (a file held open on Windows) is a warning
    step("retire");
    const retired = `${from.home}.moved-${stamp(deps.now())}`;
    try {
      renameSync(from.home, retired);
      return { from: from.home, to, files: manifest.length, bytes: size, retiredTo: retired };
    } catch {
      return {
        from: from.home,
        to,
        files: manifest.length,
        bytes: size,
        retiredTo: undefined,
        warning: `the old folder ${from.home} could not be renamed; it is no longer used and can be removed by hand`,
      };
    }
  } catch (e) {
    // Roll back in reverse: the old home becomes the live one again, exactly as it was.
    const reason = e instanceof Error ? e.message : String(e);
    if (startedNew) {
      try {
        await deps.stopVault(toPaths);
      } catch {
        // best effort; the start below reports if the old one cannot come up
      }
    }
    if (pointerWritten) deps.writePointer(pointerBefore);
    if (createdTarget) rmSync(to, { recursive: true, force: true });
    else
      for (const name of existsSync(to) ? readdirSync(to) : [])
        rmSync(join(to, name), { recursive: true, force: true });
    if (vault.wasRunning) {
      try {
        await deps.startVault(from, cfg, passphrase, vault.tcp);
      } catch {
        throw new MoveError(
          current,
          `${reason}. The move was undone, but vaultd did not restart: run nexus vault start`,
          true,
        );
      }
    }
    throw new MoveError(current, reason, true);
  }
}
