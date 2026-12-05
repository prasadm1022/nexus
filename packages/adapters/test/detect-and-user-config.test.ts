/**
 * Detection reads only, and never reports a key's value. The user-level writer touches only the
 * `nexus` entry, refuses what is not plain JSON or not ours, and removing gives back the file.
 */
import { join, posix, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LinkError,
  addUserEntry,
  detectAll,
  entryState,
  findOnPath,
  lineDiff,
  nexusMcpEntry,
  removeUserEntry,
  userConfigTarget,
  type UserConfigTarget,
} from "../src/index";

const HOME = join("/", "home", "a");
const BIN = "/usr/bin"; // PATH lookups follow the platform passed in ("linux"), not the host
const entry = nexusMcpEntry({ command: "node", args: ["/opt/nexus/nexus.mjs"] });

describe("detectAll", () => {
  const there = new Set([
    posix.join(BIN, "claude"),
    join(HOME, ".codex"),
    posix.join(BIN, "ollama"),
  ]);
  const run = (env: Record<string, string>, probe = async (_: string) => undefined as unknown) =>
    detectAll({
      env: { PATH: BIN, ...env },
      platform: "linux",
      home: HOME,
      exists: (p) => there.has(p),
      probe,
    });

  it("finds agents by program or config folder, and says which", async () => {
    const found = await run({});
    const by = (id: string) => found.find((d) => d.id === id);
    expect(by("claude-code")).toMatchObject({
      found: true,
      evidence: [posix.join(BIN, "claude")],
      connectable: true,
    });
    expect(by("codex")).toMatchObject({ found: true, evidence: [join(HOME, ".codex")] });
    expect(by("cursor")?.found).toBe(false);
    expect(by("qoder")?.connectable).toBe(false);
  });

  it("lists a local model server's models, and notes one that is installed but not running", async () => {
    const found = await run({}, async (url) =>
      url.includes("11434")
        ? { models: [{ name: "llama3.2:3b" }, { name: "qwen3:8b" }] }
        : undefined,
    );
    expect(found.find((d) => d.id === "ollama")).toMatchObject({
      found: true,
      models: ["llama3.2:3b", "qwen3:8b"],
    });
    const quiet = await run({});
    expect(quiet.find((d) => d.id === "ollama")).toMatchObject({
      found: true,
      note: "installed but not running",
    });
    expect(quiet.find((d) => d.id === "lmstudio")?.found).toBe(false);
  });

  it("reports a cloud key by variable name only, never its value", async () => {
    const value = ["sk", "ant", "test", "0123456789"].join("-");
    const found = await run({ ANTHROPIC_API_KEY: value, OPENAI_API_KEY: "" });
    expect(found.find((d) => d.id === "key-anthropic")).toMatchObject({
      found: true,
      evidence: ["ANTHROPIC_API_KEY"],
    });
    expect(found.find((d) => d.id === "key-openai")?.found).toBe(false);
    expect(JSON.stringify(found)).not.toContain(value);
  });

  it("only probes loopback, through the probe it is given", async () => {
    const asked: string[] = [];
    await run({}, async (url) => {
      asked.push(url);
      return undefined;
    });
    expect(asked.every((u) => u.startsWith("http://127.0.0.1:"))).toBe(true);
  });
});

describe("findOnPath", () => {
  it("counts a Windows .cmd shim for detection, and ignores relative PATH entries", () => {
    // Windows path rules on any host, so this passes in Linux CI too.
    const dir = "C:\\npm";
    const env = { PATH: [dir, "relative", ""].join(";") };
    const exists = (p: string) =>
      p === win32.join(dir, "claude.cmd") || p === win32.join("relative", "codex.exe");
    expect(findOnPath(["claude"], env, "win32", exists)).toBe(win32.join(dir, "claude.cmd"));
    expect(findOnPath(["codex"], env, "win32", exists)).toBeUndefined();
    expect(findOnPath(["../x"], env, "win32", () => true)).toBeUndefined();
  });

  it("uses Unix path rules for a Unix platform on any host", () => {
    const env = { PATH: "/usr/local/bin:relative:" };
    const exists = (p: string) => p === "/usr/local/bin/claude" || p === "relative/codex";
    expect(findOnPath(["claude"], env, "linux", exists)).toBe("/usr/local/bin/claude");
    expect(findOnPath(["codex"], env, "linux", exists)).toBeUndefined();
  });
});

const paths = { home: HOME, env: {}, platform: "linux" as const };
const target = (agent: string): UserConfigTarget => {
  const t = userConfigTarget(agent, paths);
  if (!t) throw new Error(agent);
  return t;
};

describe("the user-level entry", () => {
  it("knows where each connectable agent keeps it", () => {
    expect(target("claude-code").file).toBe(join(HOME, ".claude.json"));
    expect(target("codex").file).toBe(join(HOME, ".codex", "config.toml"));
    expect(target("vscode").file).toBe(join(HOME, ".config", "Code", "User", "mcp.json"));
    expect(userConfigTarget("qoder", paths)).toBeUndefined();
  });

  it("adds the entry and keeps everything else, then removes it and gives the file back", () => {
    const t = target("claude-code");
    const before = `${JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }, null, 2)}\n`;
    expect(entryState(t, before, entry)).toBe("absent");
    const added = addUserEntry(t, before, entry);
    const doc = JSON.parse(added.text);
    expect(doc.theme).toBe("dark");
    expect(doc.mcpServers.other).toEqual({ command: "x" });
    expect(doc.mcpServers.nexus).toEqual(entry);
    expect(entryState(t, added.text, entry)).toBe("connected");
    expect(addUserEntry(t, added.text, entry).changed).toBe(false);
    expect(removeUserEntry(t, added.text).text).toBe(before);
  });

  it("writes VS Code's shape, with the transport spelled out", () => {
    const added = addUserEntry(target("vscode"), undefined, entry);
    expect(JSON.parse(added.text).servers.nexus).toEqual({ type: "stdio", ...entry });
  });

  it("refuses a file with comments, and a nexus server that is not ours", () => {
    const t = target("cursor");
    expect(() => addUserEntry(t, '{ // mine\n "mcpServers": {} }', entry)).toThrow(LinkError);
    expect(entryState(t, "{ // mine\n }", entry)).toBe("unreadable");
    const theirs = JSON.stringify({ mcpServers: { nexus: { command: "their-own", args: [] } } });
    expect(() => addUserEntry(t, theirs, entry)).toThrow(/not Nexus/);
    expect(() => removeUserEntry(t, theirs)).toThrow(/not Nexus/);
    expect(entryState(t, theirs, entry)).toBe("different");
  });

  it("keeps Windows line endings", () => {
    const t = target("gemini");
    const before = '{\r\n  "a": 1\r\n}\r\n';
    const added = addUserEntry(t, before, entry);
    expect(added.text).toContain("\r\n");
    expect(added.text.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("manages one block in Codex's TOML and leaves the rest alone", () => {
    const t = target("codex");
    const before = 'model = "o4"\n\n[mcp_servers.other]\ncommand = "x"\n';
    const added = addUserEntry(t, before, entry);
    expect(added.text.startsWith(before)).toBe(true);
    expect(added.text).toContain("[mcp_servers.nexus]");
    expect(entryState(t, added.text, entry)).toBe("connected");
    expect(removeUserEntry(t, added.text).text).toBe(before);
    expect(() =>
      addUserEntry(t, `${before}\n[mcp_servers.nexus]\ncommand = "mine"\n`, entry),
    ).toThrow(/by hand/);
  });
});

describe("lineDiff", () => {
  it("shows only what changed, with a little context", () => {
    const a = ["{", '  "a": 1,', '  "b": 2', "}"].join("\n");
    const b = ["{", '  "a": 1,', '  "b": 2,', '  "c": 3', "}"].join("\n");
    expect(lineDiff(a, b)).toBe(
      ["  {", '    "a": 1,', '-   "b": 2', '+   "b": 2,', '+   "c": 3', "  }"].join("\n"),
    );
  });
});
