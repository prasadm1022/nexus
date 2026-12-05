/**
 * Moving the data folder: a full move, a failure after every step (the old home must come back
 * exactly as it was), refused targets, and the pointer that makes the new home the live one.
 * Fake vaultd; real files and a real SQLite database.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chooseHome, pathsFor, readConfig, writeConfig, type NexusConfig } from "../src/config";
import { MOVE_STEPS, MoveError, moveHome, targetProblem, type MoveDeps } from "../src/home-move";

let root: string;
let from: string;
let to: string;

const snapshot = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out[relative(dir, full)] = createHash("sha256").update(readFileSync(full)).digest("hex");
    }
  };
  walk(dir);
  return out;
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nexus-move-"));
  from = join(root, "old");
  to = join(root, "new");
  mkdirSync(join(from, "vault"), { recursive: true });
  mkdirSync(join(from, "run"), { recursive: true });
  const cfg: NexusConfig = {
    version: 1,
    createdAt: "2026-12-05T00:00:00.000Z",
    vaultDir: join(from, "vault"),
    approver: "ceo",
    workspace: join(root, "work"),
    model: { provider: "anthropic", model: "m", secretHandle: "hv-secret://llm/anthropic" },
    learning: { record: false },
  };
  writeConfig(pathsFor(from), cfg);
  writeFileSync(join(from, "vault", "blob.bin"), Buffer.from([1, 2, 3, 4]));
  writeFileSync(join(from, "run", "vaultd.json"), "{}");
  const db = new DatabaseSync(join(from, "org.sqlite"));
  db.exec("CREATE TABLE t (x INTEGER); INSERT INTO t VALUES (1), (2);");
  db.close();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function fakeDeps(over: Partial<MoveDeps> = {}) {
  const log: string[] = [];
  let pointer: string | undefined = "/somewhere/before";
  const deps: MoveDeps = {
    stopVault: async (p) => {
      log.push(`stop ${relative(root, p.home)}`);
      return { wasRunning: true, tcp: true };
    },
    checkPassphrase: async (_cfg, pass) => {
      if (pass !== "right") throw new Error("the vault passphrase is not right");
    },
    startVault: async (p, cfg, _pass, tcp) => {
      log.push(`start ${relative(root, p.home)} vault=${relative(root, cfg.vaultDir)} tcp=${tcp}`);
    },
    readPointer: () => pointer,
    writePointer: (t) => {
      pointer = t;
    },
    now: () => new Date("2026-12-05T10:20:30.000Z"),
    ...over,
  };
  return { deps, log, pointer: () => pointer };
}

describe("moveHome", () => {
  it("copies, verifies, repoints and restarts vaultd in the new home", async () => {
    const before = snapshot(from);
    const f = fakeDeps();
    const r = await moveHome(pathsFor(from), to, "right", f.deps);

    expect(r.to).toBe(to);
    expect(r.retiredTo).toBe(`${from}.moved-20261205T102030`);
    expect(existsSync(from)).toBe(false);
    // Everything but run/ came across, byte for byte; the config is the one rewritten file.
    const after = snapshot(to);
    for (const [rel, hash] of Object.entries(before)) {
      if (rel.startsWith("run")) expect(after[rel]).toBeUndefined();
      else if (rel !== "config.json") expect(after[rel], rel).toBe(hash);
    }
    const cfg = readConfig(pathsFor(to));
    expect(cfg.vaultDir).toBe(join(to, "vault"));
    expect(cfg.workspace).toBe(join(root, "work")); // outside the home: it stays where it is
    expect(f.pointer()).toBe(to);
    expect(f.log).toEqual(["stop old", `start new vault=${join("new", "vault")} tcp=true`]);
    const db = new DatabaseSync(join(to, "org.sqlite"), { readOnly: true });
    expect(db.prepare("SELECT count(*) AS n FROM t").get()).toEqual({ n: 2 });
    db.close();
  });

  it("refuses a wrong passphrase and changes nothing", async () => {
    const before = snapshot(from);
    const f = fakeDeps();
    await expect(moveHome(pathsFor(from), to, "wrong", f.deps)).rejects.toMatchObject({
      step: "passphrase",
      rolledBack: true,
    });
    expect(snapshot(from)).toEqual(before);
    expect(existsSync(to)).toBe(false);
    expect(f.pointer()).toBe("/somewhere/before");
    expect(f.log.at(-1)).toMatch(/^start old/); // vaultd is back where it was
  });

  it.each(MOVE_STEPS.filter((s) => s !== "retire" && s !== "validate"))(
    "rolls back a failure right after %s",
    async (step) => {
      const before = snapshot(from);
      const f = fakeDeps({ failAfter: step });
      const err = await moveHome(pathsFor(from), to, "right", f.deps).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(MoveError);
      expect((err as MoveError).rolledBack).toBe(true);
      expect(snapshot(from)).toEqual(before);
      expect(existsSync(to)).toBe(false);
      expect(f.pointer()).toBe("/somewhere/before");
      expect(f.log.at(-1)).toMatch(/^start old/);
    },
  );

  it("leaves an existing empty target folder in place after a rollback", async () => {
    mkdirSync(to);
    const f = fakeDeps({ failAfter: "verify" });
    await expect(moveHome(pathsFor(from), to, "right", f.deps)).rejects.toBeInstanceOf(MoveError);
    expect(readdirSync(to)).toEqual([]);
  });
});

describe("targetProblem", () => {
  it("refuses a non-empty folder, a file, a nested path and a relative path", () => {
    mkdirSync(to);
    writeFileSync(join(to, "x"), "x");
    expect(targetProblem(from, to)).toMatch(/not empty/);
    expect(targetProblem(from, join(to, "x"))).toMatch(/file/);
    expect(targetProblem(from, join(from, "inner"))).toMatch(/inside the current/);
    expect(targetProblem(join(root, "a", "b"), join(root, "a"))).toMatch(
      /current data folder is inside/,
    );
    expect(targetProblem(from, "relative/path")).toMatch(/full path/);
    expect(targetProblem(from, join(root, "fresh"))).toBeUndefined();
  });

  it("refuses a path too long for Unix sockets, but not on Windows", () => {
    const long = join(root, "x".repeat(120));
    expect(targetProblem(from, long, "linux")).toMatch(/too long/);
    expect(targetProblem(from, long, "win32")).toBeUndefined();
  });
});

describe("the pointer in the home lookup", () => {
  it("comes after --home and NEXUS_HOME, and before ~/.nexus", () => {
    const HOME = root;
    const read = (p: string) => (p === join(HOME, ".nexus-location") ? `${to}\n` : undefined);
    const exists = (p: string) => p === to;
    expect(chooseHome({ HOME }, undefined, exists, read)).toEqual({ home: to, source: "pointer" });
    expect(chooseHome({ HOME, NEXUS_HOME: from }, undefined, exists, read).source).toBe("env");
    expect(chooseHome({ HOME }, from, exists, read).source).toBe("flag");
  });

  it("is ignored when it points at nothing, or is not an absolute path", () => {
    const HOME = root;
    expect(
      chooseHome(
        { HOME },
        undefined,
        () => false,
        () => `${to}\n`,
      ).home,
    ).toBe(join(HOME, ".nexus"));
    expect(
      chooseHome(
        { HOME },
        undefined,
        () => true,
        () => "relative\n",
      ).home,
    ).toBe(join(HOME, ".nexus"));
  });
});
