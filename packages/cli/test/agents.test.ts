/**
 * Connecting an agent at user level, against a fake home: the plan, the refusal when the file
 * changed after the plan, the backup, the record, and a disconnect that gives the file back.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nexusMcpEntry } from "@nexus/adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentError, apply, listAgents, plan, type AgentEnv } from "../src/agents";

let home: string;
let a: AgentEnv;
const audited: unknown[] = [];
const entry = nexusMcpEntry({ command: "node", args: ["/opt/nexus/nexus.mjs"] });

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "nexus-agents-"));
  audited.length = 0;
  a = {
    env: { HOME: home, USERPROFILE: home, PATH: "" },
    platform: "linux",
    now: () => new Date("2026-12-05T12:00:00.000Z"),
    logFile: join(home, ".nexus", "logs", "agents.log"),
    audit: {
      append: async (e) => {
        audited.push(e);
        return {} as never;
      },
    },
    actor: "ceo",
  };
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe("connecting Cursor at user level", () => {
  const file = () => join(home, ".cursor", "mcp.json");
  const before = `${JSON.stringify({ mcpServers: { mine: { command: "x" } } }, null, 2)}\n`;

  beforeEach(() => {
    mkdirSync(join(home, ".cursor"), { recursive: true });
    writeFileSync(file(), before);
  });

  it("is seen, planned, applied with a backup and a record, then disconnected back to the original", async () => {
    const rows = await listAgents(a, entry, async () => undefined);
    expect(rows.find((r) => r.id === "cursor")).toMatchObject({
      found: true,
      config: { file: file(), state: "absent" },
    });

    const p = plan(a, "cursor", "connect", entry);
    expect(p.changed).toBe(true);
    expect(p.diff).toContain('+     "nexus": {');
    expect(readFileSync(file(), "utf8")).toBe(before); // a plan writes nothing

    const r = await apply(a, "cursor", "connect", entry, p.base);
    expect(r.backup).toBe(`${file()}.nexus-backup-20261205T120000`);
    expect(readFileSync(r.backup ?? "", "utf8")).toBe(before);
    expect(JSON.parse(readFileSync(file(), "utf8")).mcpServers.nexus).toEqual(entry);
    expect(audited).toEqual([
      {
        actor: "ceo",
        action: "agent.connect",
        subject: file(),
        data: { agent: "cursor", backup: r.backup },
      },
    ]);
    expect(readFileSync(a.logFile, "utf8")).toContain('"action":"agent.connect"');
    expect(
      (await listAgents(a, entry, async () => undefined)).find((x) => x.id === "cursor")?.config
        ?.state,
    ).toBe("connected");

    const d = plan(a, "cursor", "disconnect", entry);
    await apply(a, "cursor", "disconnect", entry, d.base);
    expect(readFileSync(file(), "utf8")).toBe(before);
  });

  it("refuses to apply when the file changed after the plan", async () => {
    const p = plan(a, "cursor", "connect", entry);
    writeFileSync(file(), `${before} `);
    await expect(apply(a, "cursor", "connect", entry, p.base)).rejects.toBeInstanceOf(AgentError);
    expect(readFileSync(file(), "utf8")).toBe(`${before} `);
    expect(readdirSync(join(home, ".cursor"))).toEqual(["mcp.json"]);
  });

  it("refuses an agent it cannot connect, and leaves a file with comments alone", async () => {
    expect(() => plan(a, "qoder", "connect", entry)).toThrow(/cannot be connected/);
    writeFileSync(file(), "{ // mine\n}");
    expect(() => plan(a, "cursor", "connect", entry)).toThrow(/comments/);
  });

  it("creates a missing config, with no backup", async () => {
    const p = plan(a, "gemini", "connect", entry);
    const r = await apply(a, "gemini", "connect", entry, p.base);
    expect(r.backup).toBeUndefined();
    expect(existsSync(join(home, ".gemini", "settings.json"))).toBe(true);
  });
});
