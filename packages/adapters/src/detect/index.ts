/**
 * What coding agents and LLMs this machine has. Read-only: it looks for programs on PATH and config
 * folders, and asks two well-known loopback ports whether a local model server is there. It never
 * runs a program it finds, never reads a config file's content, and for cloud keys it notes only the
 * *name* of an environment variable that is set: the value is never read into a result, logged or
 * sent anywhere.
 */
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix, win32 } from "node:path";

export type DetectedKind = "agent" | "local-llm" | "cloud-key";

export interface Detected {
  id: string;
  name: string;
  kind: DetectedKind;
  found: boolean;
  /** Where it was seen: a program path, a config folder, a loopback URL or a variable name. */
  evidence: string[];
  /** For a local model server: the models it lists. */
  models?: string[];
  /** Whether `nexus` can write its MCP entry into this agent's user-level config. */
  connectable: boolean;
  note?: string;
}

export interface DetectOptions {
  env?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
  home?: string;
  exists?: (p: string) => boolean;
  /** GET a loopback URL; undefined when nothing answers. Default: fetch with a short timeout. */
  probe?: (url: string) => Promise<unknown>;
}

interface AgentSpec {
  id: string;
  name: string;
  bins: string[];
  dirs: (o: Paths) => string[];
  connectable: boolean;
  note?: string;
}

interface Paths {
  home: string;
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  appData: string;
}

/** The user-level settings folder of a VS Code-family editor. */
export const editorUserDir = (o: Paths, product: string): string =>
  o.platform === "win32"
    ? join(o.appData, product, "User")
    : o.platform === "darwin"
      ? join(o.home, "Library", "Application Support", product, "User")
      : join(o.env.XDG_CONFIG_HOME ?? join(o.home, ".config"), product, "User");

const AGENTS: AgentSpec[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    bins: ["claude"],
    dirs: (o) => [join(o.home, ".claude")],
    connectable: true,
  },
  {
    id: "codex",
    name: "Codex CLI",
    bins: ["codex"],
    dirs: (o) => [o.env.CODEX_HOME ?? join(o.home, ".codex")],
    connectable: true,
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    bins: ["gemini"],
    dirs: (o) => [join(o.home, ".gemini")],
    connectable: true,
  },
  {
    id: "cursor",
    name: "Cursor",
    bins: ["cursor"],
    dirs: (o) => [join(o.home, ".cursor")],
    connectable: true,
  },
  {
    id: "vscode",
    name: "VS Code (Copilot agent mode)",
    bins: ["code"],
    dirs: (o) => [editorUserDir(o, "Code")],
    connectable: true,
  },
  {
    id: "windsurf",
    name: "Windsurf",
    bins: ["windsurf"],
    dirs: (o) => [join(o.home, ".codeium", "windsurf")],
    connectable: true,
  },
  {
    id: "qoder",
    name: "Qoder",
    bins: ["qoder"],
    dirs: (o) => [join(o.home, ".qoder")],
    connectable: false,
    note: "link a project with `nexus connect qoder`",
  },
  {
    id: "opencode",
    name: "opencode",
    bins: ["opencode"],
    dirs: (o) => [join(o.env.XDG_CONFIG_HOME ?? join(o.home, ".config"), "opencode")],
    connectable: false,
    note: "add the entry from `nexus connect json` to its config by hand",
  },
  {
    id: "continue",
    name: "Continue",
    bins: [],
    dirs: (o) => [join(o.home, ".continue")],
    connectable: false,
    note: "add the entry from `nexus connect json` to its config by hand",
  },
];

/** Cloud model keys, by variable name only. */
export const CLOUD_KEYS: readonly { id: string; name: string; vars: string[] }[] = [
  { id: "anthropic", name: "Anthropic API key", vars: ["ANTHROPIC_API_KEY"] },
  { id: "openai", name: "OpenAI API key", vars: ["OPENAI_API_KEY"] },
  { id: "google", name: "Google Gemini API key", vars: ["GEMINI_API_KEY", "GOOGLE_API_KEY"] },
  { id: "mistral", name: "Mistral API key", vars: ["MISTRAL_API_KEY"] },
  { id: "groq", name: "Groq API key", vars: ["GROQ_API_KEY"] },
  { id: "openrouter", name: "OpenRouter API key", vars: ["OPENROUTER_API_KEY"] },
  { id: "deepseek", name: "DeepSeek API key", vars: ["DEEPSEEK_API_KEY"] },
];

const LOCAL_LLMS = [
  {
    id: "ollama",
    name: "Ollama",
    bins: ["ollama"],
    url: "http://127.0.0.1:11434/api/tags",
    models: (body: unknown): string[] =>
      list(body, "models")
        .map((m) => str(m, "name") ?? str(m, "model"))
        .filter(isString),
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    bins: ["lms"],
    url: "http://127.0.0.1:1234/v1/models",
    models: (body: unknown): string[] =>
      list(body, "data")
        .map((m) => str(m, "id"))
        .filter(isString),
  },
];

const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const list = (body: unknown, key: string): unknown[] => {
  const v = body && typeof body === "object" ? (body as Record<string, unknown>)[key] : undefined;
  return Array.isArray(v) ? v.slice(0, 200) : [];
};
const str = (v: unknown, key: string): string | undefined => {
  const s = v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined;
  return typeof s === "string" ? s.slice(0, 200) : undefined;
};

/**
 * A program on PATH, for *detection only*. Unlike `locateCli` (which finds a program to run and so
 * refuses shell shims), a Windows `.cmd` shim counts here: npm installs agents that way, and this
 * function never runs what it finds.
 */
export function findOnPath(
  names: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  exists: (p: string) => boolean,
): string | undefined {
  // Use the path rules of the platform asked about, not the host's, so a win32 PATH splits on ";".
  const path = platform === "win32" ? win32 : posix;
  const dirs = (env.PATH ?? env.Path ?? "")
    .split(path.delimiter)
    .filter((d) => d && path.isAbsolute(d));
  const exts = platform === "win32" ? [".exe", ".cmd", ".bat", ".ps1"] : [""];
  for (const name of names) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(name)) continue;
    for (const dir of dirs) {
      for (const ext of exts) {
        const p = path.join(dir, name + ext);
        if (exists(p)) return p;
      }
    }
  }
  return undefined;
}

const fileExists = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

async function defaultProbe(url: string): Promise<unknown> {
  // Loopback only, short timeout, no credentials: this is "is something listening", nothing more.
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return undefined;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(800), redirect: "error" });
    if (!r.ok) return undefined;
    const text = await r.text();
    return text.length > 1_000_000 ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

export async function detectAll(o: DetectOptions = {}): Promise<Detected[]> {
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const home = o.home ?? env.HOME ?? env.USERPROFILE ?? homedir();
  const paths: Paths = {
    home,
    env,
    platform,
    appData: env.APPDATA ?? join(home, "AppData", "Roaming"),
  };
  const fileThere = o.exists ?? fileExists;
  const dirThere = o.exists ?? existsSync;
  const probe = o.probe ?? defaultProbe;
  const out: Detected[] = [];

  for (const a of AGENTS) {
    const bin = findOnPath(a.bins, env, platform, fileThere);
    const dirs = a.dirs(paths).filter((d) => dirThere(d));
    out.push({
      id: a.id,
      name: a.name,
      kind: "agent",
      found: Boolean(bin) || dirs.length > 0,
      evidence: [...(bin ? [bin] : []), ...dirs],
      connectable: a.connectable,
      ...(a.note ? { note: a.note } : {}),
    });
  }

  const probes = await Promise.all(LOCAL_LLMS.map((l) => probe(l.url)));
  LOCAL_LLMS.forEach((l, i) => {
    const body = probes[i];
    const bin = findOnPath(l.bins, env, platform, fileThere);
    const models = body === undefined ? [] : l.models(body);
    out.push({
      id: l.id,
      name: l.name,
      kind: "local-llm",
      found: body !== undefined || Boolean(bin),
      evidence: [...(bin ? [bin] : []), ...(body !== undefined ? [l.url] : [])],
      ...(body !== undefined ? { models } : {}),
      connectable: false,
      ...(body === undefined && bin ? { note: "installed but not running" } : {}),
    });
  });

  for (const k of CLOUD_KEYS) {
    const set = k.vars.filter((v) => (env[v] ?? "") !== "");
    out.push({
      id: `key-${k.id}`,
      name: k.name,
      kind: "cloud-key",
      found: set.length > 0,
      evidence: set,
      connectable: false,
    });
  }
  return out;
}
