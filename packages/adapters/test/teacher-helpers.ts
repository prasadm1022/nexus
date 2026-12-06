/** Shared by the teacher tests: install the fake CLI under real names, check processes, build input. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach } from "vitest";
import type { RunInput } from "@nexus/schemas";

const FIXTURE = resolve(import.meta.dirname, "fixtures/fake-cli.mjs");

/** Windows keeps a just-stopped .exe locked for a moment, so removing its folder can fail with EPERM; retry. */
const WIN_RM = { maxRetries: 10, retryDelay: 100 };

/** Temp directories removed after each test. */
export function useTempDirs() {
  const made: string[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true, ...WIN_RM });
  });
  return (prefix = "hv-adapters-"): string => {
    const d = mkdtempSync(join(tmpdir(), prefix));
    made.push(d);
    return d;
  };
}

/**
 * Windows runs no script by its #! line, and the teacher deliberately refuses .cmd shims, so there
 * the fake CLI is built into a real .exe with Node's single-executable support. Built once per
 * fixture version and shared through hard links (each one is a full copy of node.exe).
 */
function fakeCliExe(): string {
  const src = readFileSync(FIXTURE);
  const tag = createHash("sha256").update(src).update(process.version).digest("hex").slice(0, 16);
  const dir = join(tmpdir(), `hv-fake-cli-${tag}`);
  const exe = join(dir, "fake-cli.exe");
  if (existsSync(exe)) return exe;
  const work = mkdtempSync(join(tmpdir(), "hv-fake-cli-build-"));
  try {
    writeFileSync(join(work, "main.mjs"), src);
    const out = join(work, "fake-cli.exe");
    writeFileSync(
      join(work, "sea.json"),
      JSON.stringify({
        main: join(work, "main.mjs"),
        mainFormat: "module",
        output: out,
        disableExperimentalSEAWarning: true,
      }),
    );
    execFileSync(process.execPath, ["--build-sea", join(work, "sea.json")], { stdio: "ignore" });
    mkdirSync(dir, { recursive: true });
    // Another test worker may have finished first; either copy is the same program.
    if (!existsSync(exe)) copyFileSync(out, exe);
    return exe;
  } finally {
    rmSync(work, { recursive: true, force: true, ...WIN_RM });
  }
}

/** A directory holding the fake CLI as `claude`, `codex` and `qodercli`, ready to be put on PATH. */
export function installFakeClis(dir: string, names = ["claude", "codex", "qodercli"]): string {
  const bin = join(dir, "bin");
  if (process.platform === "win32") {
    rmSync(bin, { recursive: true, force: true });
    mkdirSync(bin, { recursive: true });
    const exe = fakeCliExe();
    for (const n of names) {
      try {
        linkSync(exe, join(bin, `${n}.exe`));
      } catch {
        copyFileSync(exe, join(bin, `${n}.exe`));
      }
    }
    return bin;
  }
  // Extensionless scripts are ES modules only when the nearest package.json says so.
  rmSync(bin, { recursive: true, force: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  const src = readFileSync(FIXTURE, "utf8");
  for (const n of names) {
    const p = join(bin, n);
    writeFileSync(p, `#!${process.execPath}\n${src}`, { flag: "w" });
    chmodSync(p, 0o755);
  }
  return bin;
}

/** Is this process still running? A zombie awaiting its parent counts as dead. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return !/^\d+ \(.*\) [ZX]/.test(stat);
  } catch {
    return true;
  }
}

/**
 * Wait for a process to be gone. A signal is delivered a moment after `kill` returns, so checking
 * at once can race the kernel; this polls every few milliseconds for up to two seconds.
 */
export async function waitDead(pid: number, timeoutMs = 2000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (isAlive(pid)) {
    if (Date.now() > until) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

export const readJson = <T = Record<string, unknown>>(path: string): T =>
  JSON.parse(readFileSync(path, "utf8")) as T;

/** Wait until a file exists (the fake CLI writes its pids once it is up). No fixed sleeping. */
export async function fileAppears(path: string, timeoutMs = 10_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!existsSync(path)) {
    if (Date.now() > until) throw new Error(`${path} never appeared`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

export function runInput(over: Partial<RunInput> = {}): RunInput {
  return {
    runId: "run_1",
    employeeId: "emp_1",
    taskType: "software-development.lint-fix",
    system: "You are a careful engineer.",
    task: "Say pong.",
    tools: [],
    token: "tok_CAPABILITY_TOKEN_must_never_reach_the_cli",
    ...over,
  };
}
