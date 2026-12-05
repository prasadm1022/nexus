/**
 * Connecting a coding agent at user level: the file side of `nexus agents` and the dashboard's
 * Agents & LLMs page. The text changes are `@nexus/adapters` (one entry, nothing else); this module
 * adds the guard rails around writing under the person's home:
 *
 * - a plan first: the file, the exact diff, and a hash of the file as it was read;
 * - apply refuses if the file changed since that plan (the agent may have rewritten it);
 * - a backup beside the file before the first byte changes;
 * - an atomic write (temp file, then rename);
 * - a record: the vault's audit chain when vaultd is up, and `<home>/logs/agents.log` always.
 *
 * Connecting gives an agent no power: it can only submit drafts (invariant 6).
 */
import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  addUserEntry,
  detectAll,
  entryState,
  lineDiff,
  removeUserEntry,
  userConfigTarget,
  type Detected,
  type EntryState,
  type McpServerEntry,
  type UserConfigTarget,
} from "@nexus/adapters";
import type { AuditPort } from "@nexus/schemas";

export interface AgentEnv {
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  now: () => Date;
  /** `<home>/logs/agents.log` */
  logFile: string;
  audit?: AuditPort | undefined;
  actor: string;
}

export interface AgentRow extends Detected {
  /** For a connectable agent: its user-level file and whether Nexus is in it. */
  config?: { file: string; state: EntryState };
}

export interface Plan {
  agent: string;
  action: "connect" | "disconnect";
  file: string;
  diff: string;
  changed: boolean;
  /** SHA-256 of the file as read, or "absent". Apply refuses if it is no longer this. */
  base: string;
}

const userPaths = (a: AgentEnv) => ({
  home: a.env.HOME ?? a.env.USERPROFILE ?? homedir(),
  env: a.env,
  platform: a.platform,
});

const readText = (file: string): string | undefined =>
  existsSync(file) ? readFileSync(file, "utf8") : undefined;

const hashOf = (text: string | undefined): string =>
  text === undefined ? "absent" : createHash("sha256").update(text).digest("hex");

export class AgentError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "AgentError";
  }
}

function targetFor(a: AgentEnv, agent: string): UserConfigTarget {
  const t = userConfigTarget(agent, userPaths(a));
  if (!t) throw new AgentError(400, `${agent} cannot be connected from here`);
  return t;
}

export async function listAgents(
  a: AgentEnv,
  entry: McpServerEntry,
  probe?: (url: string) => Promise<unknown>,
): Promise<AgentRow[]> {
  const found = await detectAll({
    env: a.env,
    platform: a.platform,
    home: userPaths(a).home,
    ...(probe ? { probe } : {}),
  });
  return found.map((d) => {
    if (!d.connectable) return d;
    const t = targetFor(a, d.id);
    return { ...d, config: { file: t.file, state: entryState(t, readText(t.file), entry) } };
  });
}

export function plan(
  a: AgentEnv,
  agent: string,
  action: "connect" | "disconnect",
  entry: McpServerEntry,
): Plan {
  const t = targetFor(a, agent);
  const before = readText(t.file);
  let result;
  try {
    result = action === "connect" ? addUserEntry(t, before, entry) : removeUserEntry(t, before);
  } catch (e) {
    throw new AgentError(409, e instanceof Error ? e.message : String(e));
  }
  return {
    agent,
    action,
    file: t.file,
    diff: result.changed ? lineDiff(before ?? "", result.text) : "",
    changed: result.changed,
    base: hashOf(before),
  };
}

const stamp = (d: Date): string => d.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");

export async function apply(
  a: AgentEnv,
  agent: string,
  action: "connect" | "disconnect",
  entry: McpServerEntry,
  base: string,
): Promise<{ file: string; backup: string | undefined; changed: boolean }> {
  const t = targetFor(a, agent);
  const before = readText(t.file);
  if (hashOf(before) !== base) {
    throw new AgentError(
      409,
      `${t.file} changed since you looked at it; look again before applying`,
    );
  }
  let result;
  try {
    result = action === "connect" ? addUserEntry(t, before, entry) : removeUserEntry(t, before);
  } catch (e) {
    throw new AgentError(409, e instanceof Error ? e.message : String(e));
  }
  if (!result.changed) return { file: t.file, backup: undefined, changed: false };

  mkdirSync(dirname(t.file), { recursive: true });
  let backup: string | undefined;
  if (before !== undefined) {
    backup = `${t.file}.nexus-backup-${stamp(a.now())}`;
    copyFileSync(t.file, backup);
  }
  const mode = before !== undefined ? statSync(t.file).mode & 0o777 : 0o600;
  const tmp = `${t.file}.nexus-${process.pid}.tmp`;
  writeFileSync(tmp, result.text, { mode });
  renameSync(tmp, t.file);

  const record = {
    actor: a.actor,
    action: `agent.${action}`,
    subject: t.file,
    data: { agent, ...(backup ? { backup } : {}) },
  };
  mkdirSync(dirname(a.logFile), { recursive: true, mode: 0o700 });
  appendFileSync(a.logFile, `${JSON.stringify({ at: a.now().toISOString(), ...record })}\n`, {
    mode: 0o600,
  });
  await a.audit?.append(record).catch(() => undefined);
  return { file: t.file, backup, changed: true };
}

export const agentsLog = (home: string): string => join(home, "logs", "agents.log");
