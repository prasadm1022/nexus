/**
 * The config file and the paths around it. The file holds no secret: paths, a name, and the
 * handle (never the value) of the model key. `doctor` checks that nothing in it looks like a secret.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { SecretHandle } from "@nexus/schemas";
import { z } from "zod";
import { CliError, ExitCode } from "./exit";

export const CONFIG_VERSION = 1;

export const NexusConfig = z.strictObject({
  version: z.literal(CONFIG_VERSION),
  createdAt: z.iso.datetime({ offset: true }),
  /** Absolute path of the vault directory. */
  vaultDir: z.string().min(1),
  /** The name decisions are recorded under. Never `org`: org cannot decide for the user. */
  approver: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/)
    .refine((n) => n !== "org", "the approver cannot be org"),
  /** The folder the file tools may touch: the user's own grant, given to vaultd at start. */
  workspace: z.string().min(1).optional(),
  model: z
    .strictObject({
      provider: z.literal("anthropic"),
      model: z.string().min(1),
      /** A handle, resolved by vaultd at the last network hop. */
      secretHandle: SecretHandle,
    })
    .default({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      secretHandle: "hv-secret://llm/anthropic",
    }),
  /**
   * The learning plane. Off until a person turns it on (`nexus learn on`): recording a run needs the
   * vault passphrase, because the trace is sealed with the vault's field key, which only exists
   * while the vault is unlocked. The file holds the switch, never a key.
   */
  learning: z.strictObject({ record: z.boolean() }).default({ record: false }),
});
export type NexusConfig = z.infer<typeof NexusConfig>;

export interface Paths {
  home: string;
  config: string;
  runDir: string;
  orgDb: string;
  skillsDir: string;
  /** Where `nexus vault start` records the daemon it started. */
  daemonState: string;
  /** The site-terms register: a reviewed list of hosts a scraping skill may read. Written by people. */
  siteTerms: string;
  /** A finance ledger snapshot, if the company keeps books; `audit check` verifies it. */
  ledger: string;
  /** When each schedule last ran (`nexus schedule run-due`). */
  scheduleState: string;
  /** The learning store: run metadata in the clear, trace bodies sealed with the vault's field key. */
  learningDb: string;
  /**
   * The dashboard's timeline (`nexus trace`). Separate from the audit chain: losing the last few
   * animation frames is acceptable, losing an audit entry is not.
   */
  traceDb: string;
}

export interface HomeChoice {
  home: string;
  /** Set when the home was found through a name from before the rename to Nexus (v3.0). */
  legacy?: "HADES_HOME" | "~/.hades";
  /**
   * How it was found. `flag` and `env` are fixed by the person; `pointer` and `default` follow a
   * data move, so a linked agent need not carry a path that a move would break.
   */
  source?: "flag" | "env" | "pointer" | "default";
}

/** The file that says where the data went after a move: `~/.nexus-location`, one absolute path. */
export const pointerFile = (env: Record<string, string | undefined>): string =>
  join(env.HOME ?? homedir(), ".nexus-location");

/** The pointer's target, or undefined when there is none or it is not an absolute path. */
export function readPointer(
  file: string,
  read: (p: string) => string | undefined = (p) =>
    existsSync(p) ? readFileSync(p, "utf8") : undefined,
): string | undefined {
  const text = read(file)?.trim();
  if (!text || text.includes("\n") || !isAbsolute(text)) return undefined;
  return resolve(text);
}

/** Atomic: a temp file beside it, then a rename. */
export function writePointer(file: string, target: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${resolve(target)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

/**
 * Where the data lives: `--home`, then `$NEXUS_HOME`, then `$HADES_HOME` (v3.0, deprecated), then
 * the pointer a data move wrote (`~/.nexus-location`), then `~/.nexus`. A v3.0 user whose data is
 * still in `~/.hades` keeps using it until they move it: `~/.hades` is chosen only when it exists
 * and `~/.nexus` does not. The v3.0 names go in Nexus 2.0.
 */
export function chooseHome(
  env: Record<string, string | undefined>,
  flag?: string,
  exists: (p: string) => boolean = existsSync,
  read?: (p: string) => string | undefined,
): HomeChoice {
  if (flag !== undefined) return { home: resolve(flag), source: "flag" };
  if (env.NEXUS_HOME) return { home: resolve(env.NEXUS_HOME), source: "env" };
  if (env.HADES_HOME) {
    return { home: resolve(env.HADES_HOME), legacy: "HADES_HOME", source: "env" };
  }
  const pointed = readPointer(pointerFile(env), read);
  if (pointed && exists(pointed)) return { home: pointed, source: "pointer" };
  const base = env.HOME ?? homedir();
  const current = resolve(join(base, ".nexus"));
  const old = resolve(join(base, ".hades"));
  if (!exists(current) && exists(old)) return { home: old, legacy: "~/.hades", source: "default" };
  return { home: current, source: "default" };
}

export function resolveHome(env: Record<string, string | undefined>, flag?: string): string {
  return chooseHome(env, flag).home;
}

/** One line on stderr for a home found by a v3.0 name. Never stdout: `--json` output stays clean. */
export function legacyHomeNotice(choice: HomeChoice): string | undefined {
  if (choice.legacy === "HADES_HOME") {
    return "nexus: HADES_HOME is deprecated and goes in Nexus 2.0; set NEXUS_HOME instead.\n";
  }
  if (choice.legacy === "~/.hades") {
    return `nexus: using your hades-vault v3.0 data in ${choice.home}. It keeps working; to use the new place, move it to ~/.nexus.\n`;
  }
  return undefined;
}

export const pathsFor = (home: string): Paths => ({
  home,
  config: join(home, "config.json"),
  runDir: join(home, "run"),
  orgDb: join(home, "org.sqlite"),
  skillsDir: join(home, "skills"),
  daemonState: join(home, "run", "vaultd.json"),
  siteTerms: join(home, "site-terms.json"),
  ledger: join(home, "ledger.json"),
  scheduleState: join(home, "schedule-state.json"),
  learningDb: join(home, "learning.sqlite"),
  traceDb: join(home, "trace.sqlite"),
});

export function readConfig(paths: Paths): NexusConfig {
  if (!existsSync(paths.config)) {
    throw new CliError(
      ExitCode.notInitialised,
      "nexus is not set up here yet",
      "Run `nexus init` first.",
    );
  }
  try {
    return NexusConfig.parse(JSON.parse(readFileSync(paths.config, "utf8")));
  } catch {
    throw new CliError(
      ExitCode.notInitialised,
      `the config file ${paths.config} is not valid`,
      "Fix or remove it, then run `nexus init`.",
    );
  }
}

/** Atomic and private: a temp file in the same directory, mode 0600, then a rename. */
export function writeConfig(paths: Paths, cfg: NexusConfig): void {
  mkdirSync(paths.home, { recursive: true, mode: 0o700 });
  const tmp = `${paths.config}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(NexusConfig.parse(cfg), null, 2)}\n`, {
    mode: 0o600,
    flag: "wx",
  });
  renameSync(tmp, paths.config);
  chmodSync(paths.config, 0o600);
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}
