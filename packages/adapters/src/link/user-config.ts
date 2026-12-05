/**
 * The MCP entry in an agent's *user-level* config, so the agent reaches Nexus from every project.
 *
 * v3.0 never wrote under the user's home; this does, so it is narrow: each function takes the file's
 * text and returns new text, touching only the one `nexus` entry (or, for Codex's TOML, one block
 * between markers). Anything else in the file comes back as it was. A file that does not parse is
 * refused, never rewritten. The caller shows the diff, asks, backs the file up and writes atomically.
 */
import { join } from "node:path";
import { z } from "zod";
import { LinkError, SERVER_NAME, type McpServerEntry, type MergeResult } from "./agents";

export type UserConfigFormat = "mcp-json" | "vscode-json" | "codex-toml";

export interface UserConfigTarget {
  agent: string;
  file: string;
  format: UserConfigFormat;
}

export interface UserConfigPaths {
  home: string;
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
}

const vscodeUserDir = (p: UserConfigPaths): string =>
  p.platform === "win32"
    ? join(p.env.APPDATA ?? join(p.home, "AppData", "Roaming"), "Code", "User")
    : p.platform === "darwin"
      ? join(p.home, "Library", "Application Support", "Code", "User")
      : join(p.env.XDG_CONFIG_HOME ?? join(p.home, ".config"), "Code", "User");

/** Where each connectable agent keeps its user-level MCP servers. */
export function userConfigTarget(agent: string, p: UserConfigPaths): UserConfigTarget | undefined {
  switch (agent) {
    case "claude-code":
      return { agent, file: join(p.home, ".claude.json"), format: "mcp-json" };
    case "codex":
      return {
        agent,
        file: join(p.env.CODEX_HOME ?? join(p.home, ".codex"), "config.toml"),
        format: "codex-toml",
      };
    case "gemini":
      return { agent, file: join(p.home, ".gemini", "settings.json"), format: "mcp-json" };
    case "cursor":
      return { agent, file: join(p.home, ".cursor", "mcp.json"), format: "mcp-json" };
    case "vscode":
      return { agent, file: join(vscodeUserDir(p), "mcp.json"), format: "vscode-json" };
    case "windsurf":
      return {
        agent,
        file: join(p.home, ".codeium", "windsurf", "mcp_config.json"),
        format: "mcp-json",
      };
    default:
      return undefined;
  }
}

export type EntryState = "absent" | "connected" | "different" | "unreadable";

const Obj = z.record(z.string(), z.unknown());
type Obj = z.infer<typeof Obj>;
const asObj = (v: unknown): Obj | undefined => {
  const r = Obj.safeParse(v);
  return r.success ? r.data : undefined;
};

const serversKey = (f: UserConfigFormat): "mcpServers" | "servers" =>
  f === "vscode-json" ? "servers" : "mcpServers";

/** What goes under the server name: VS Code also wants the transport spelled out. */
const shaped = (f: UserConfigFormat, e: McpServerEntry): Obj =>
  f === "vscode-json" ? { type: "stdio", ...e } : { ...e };

/** Ours: it launches `intake serve`. A `nexus` server that does something else is the person's. */
const isOurs = (v: unknown): boolean => {
  const args = asObj(v)?.args;
  return Array.isArray(args) && args.includes("intake") && args.includes("serve");
};

function parseJson(text: string | undefined, file: string): Obj {
  if (text === undefined || text.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LinkError(
      `${file} is not plain JSON (it may have comments)`,
      "Nothing was changed. Add the entry by hand from `nexus connect json`.",
    );
  }
  const o = asObj(parsed);
  if (!o) throw new LinkError(`${file} is not a JSON object`, "Nothing was changed.");
  return o;
}

const json = (o: Obj, before: string | undefined): string => {
  // Keep the file's own indentation when it has one; Claude Code, Cursor and VS Code all use 2.
  const indent = /^\{\r?\n(\t| +)"/.exec(before ?? "")?.[1] ?? 2;
  const eol = before?.includes("\r\n") ? "\r\n" : "\n";
  return `${JSON.stringify(o, null, indent).replace(/\n/g, eol)}${eol}`;
};

const TOML_BEGIN = "# nexus:begin (managed by nexus; edits inside are replaced)";
const TOML_END = "# nexus:end";

function tomlBlock(e: McpServerEntry): string {
  const q = (s: string) => JSON.stringify(s);
  const env = Object.entries(e.env).map(([k, v]) => `${k} = ${q(v)}`);
  return [
    TOML_BEGIN,
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${q(e.command)}`,
    `args = [${e.args.map(q).join(", ")}]`,
    ...(env.length ? [`env = { ${env.join(", ")} }`] : []),
    TOML_END,
  ].join("\n");
}

function tomlSplit(text: string): { before: string; block: string | undefined; after: string } {
  const b = text.indexOf(TOML_BEGIN);
  const e = text.indexOf(TOML_END);
  if (b < 0 && e < 0) return { before: text, block: undefined, after: "" };
  if (b < 0 || e < b) {
    throw new LinkError(
      "the nexus block in config.toml is damaged",
      "Fix it by hand; nothing was changed.",
    );
  }
  return {
    before: text.slice(0, b),
    block: text.slice(b, e + TOML_END.length),
    after: text.slice(e + TOML_END.length),
  };
}

const handWrittenToml = (outside: string): boolean =>
  new RegExp(`^\\s*\\[mcp_servers\\.${SERVER_NAME}\\]`, "m").test(outside);

export function entryState(
  t: UserConfigTarget,
  text: string | undefined,
  entry: McpServerEntry,
): EntryState {
  try {
    if (t.format === "codex-toml") {
      const { block, before, after } = tomlSplit(text ?? "");
      if (block === undefined) return handWrittenToml(before + after) ? "different" : "absent";
      return block === tomlBlock(entry) ? "connected" : "different";
    }
    const servers = asObj(parseJson(text, t.file)[serversKey(t.format)]);
    const cur = servers?.[SERVER_NAME];
    if (cur === undefined) return "absent";
    return JSON.stringify(cur) === JSON.stringify(shaped(t.format, entry))
      ? "connected"
      : "different";
  } catch {
    return "unreadable";
  }
}

/** Adds or replaces the entry. Replacing is allowed only for an entry that is already ours. */
export function addUserEntry(
  t: UserConfigTarget,
  text: string | undefined,
  entry: McpServerEntry,
): MergeResult {
  if (t.format === "codex-toml") {
    const cur = text ?? "";
    const { before, block, after } = tomlSplit(cur);
    if (block === undefined && handWrittenToml(before)) {
      throw new LinkError(
        "config.toml already has a [mcp_servers.nexus] table written by hand",
        "Remove it, or leave it as it is; nothing was changed.",
      );
    }
    const next =
      block === undefined
        ? `${cur}${cur === "" || cur.endsWith("\n\n") ? "" : cur.endsWith("\n") ? "\n" : "\n\n"}${tomlBlock(entry)}\n`
        : `${before}${tomlBlock(entry)}${after}`;
    return { text: next, changed: next !== cur };
  }
  const doc = parseJson(text, t.file);
  const key = serversKey(t.format);
  const raw = doc[key];
  const servers = raw === undefined ? {} : asObj(raw);
  if (!servers)
    throw new LinkError(`"${key}" in ${t.file} is not an object`, "Nothing was changed.");
  const existing = servers[SERVER_NAME];
  if (existing !== undefined && !isOurs(existing)) {
    throw new LinkError(
      `${t.file} already has a "${SERVER_NAME}" server that is not Nexus's intake server`,
      "Rename or remove it first; nothing was changed.",
    );
  }
  const next = json(
    { ...doc, [key]: { ...servers, [SERVER_NAME]: shaped(t.format, entry) } },
    text,
  );
  return { text: next, changed: next !== text };
}

/** Removes the entry, only if it is ours. Everything else in the file stays as it is. */
export function removeUserEntry(t: UserConfigTarget, text: string | undefined): MergeResult {
  const cur = text ?? "";
  if (t.format === "codex-toml") {
    const { before, block, after } = tomlSplit(cur);
    if (block === undefined) return { text: cur, changed: false };
    // Take back exactly what `addUserEntry` added, including the blank line before the block.
    const head = before.endsWith("\n\n") ? before.slice(0, -1) : before;
    const tail = after.startsWith("\n") ? after.slice(1) : after;
    const next = head === "\n" && tail === "" ? "" : `${head}${tail}`;
    return { text: next, changed: next !== cur };
  }
  const doc = parseJson(text, t.file);
  const key = serversKey(t.format);
  const servers = asObj(doc[key]);
  if (!servers || servers[SERVER_NAME] === undefined) return { text: cur, changed: false };
  if (!isOurs(servers[SERVER_NAME])) {
    throw new LinkError(
      `the "${SERVER_NAME}" server in ${t.file} is not Nexus's`,
      "Nothing was changed.",
    );
  }
  const rest = { ...servers };
  delete rest[SERVER_NAME];
  const next = json({ ...doc, [key]: rest }, text);
  return { text: next, changed: next !== cur };
}

/**
 * A short line diff for the person to read before they agree: common lines at both ends are
 * trimmed, then the middle is diffed. Config files change in one place, so this stays small even
 * for a large `~/.claude.json`.
 */
export function lineDiff(before: string, after: string, context = 2): string {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > 250_000) {
    return [...midA.map((l) => `- ${l}`), ...midB.map((l) => `+ ${l}`)].join("\n");
  }
  // LCS over the changed middle only
  const n = midA.length;
  const m = midB.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] =
        midA[i] === midB[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const body: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && midA[i] === midB[j]) {
      body.push(`  ${midA[i]}`);
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i]![j + 1]! > dp[i + 1]![j]!)) {
      body.push(`+ ${midB[j]}`);
      j++;
    } else {
      body.push(`- ${midA[i]}`);
      i++;
    }
  }
  const pre = a.slice(Math.max(0, start - context), start).map((l) => `  ${l}`);
  const post = a.slice(endA, endA + context).map((l) => `  ${l}`);
  return [
    ...(start > context ? ["  …"] : []),
    ...pre,
    ...body,
    ...post,
    ...(endA + context < a.length ? ["  …"] : []),
  ].join("\n");
}
