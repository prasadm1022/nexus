/** `nexus dashboard`: the company, its settings and its agents in the browser, on loopback. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ListeningConsole } from "@nexus/console";
import { VERSION } from "../cli";
import { argc, flag, str, type CommandSpec, type Invocation, type Outcome } from "../command";
import { readConfig, type Paths } from "../config";
import {
  createDashboardApp,
  findStaticRoot,
  listenDashboard,
  type ApiRoute,
} from "../dashboard/app";
import { hostSampler } from "../dashboard/host";
import { storageRoutes } from "../dashboard/storage-routes";
import { CliError, ExitCode } from "../exit";
import { connect, daemonStatus, type Connected } from "../vaultctl";
import { openTimeline, type Timeline } from "./trace";
import { agentRoutes } from "./agents";
import { fixedHomeReason, realMoveDeps } from "./home";
import { serveConsole } from "./vault";

const portOf = (raw: string | undefined): number => {
  const port = raw === undefined ? 8787 : Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new CliError(ExitCode.usage, "--port must be a number from 0 to 65535");
  }
  return port;
};

/** The built dashboard: beside the bundle (`dist/dashboard`), else this checkout's `dist`. */
function staticCandidates(): string[] {
  const out: string[] = [];
  if (process.argv[1]) out.push(resolve(dirname(process.argv[1]), "dashboard"));
  try {
    out.push(resolve(dirname(fileURLToPath(import.meta.url)), "../../../../dist/dashboard"));
  } catch {
    // not a file URL: nothing more to try
  }
  return out;
}

/** The person's own browser. A failure is not an error: the link is printed either way. */
function openInBrowser(url: string): void {
  const [cmd, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    // printed below anyway
  }
}

/**
 * What the dashboard holds open in the home: vaultd's client and the timeline. A data move closes
 * them, and opens them again wherever the home is afterwards.
 */
class LiveCompany {
  vault: Connected | undefined;
  timeline: Timeline | undefined;
  consoleServer: ListeningConsole | undefined;

  constructor(
    private readonly ctx: Invocation["ctx"],
    public paths: Paths,
  ) {}

  get initialised(): boolean {
    return existsSync(this.paths.config);
  }

  async open(paths: Paths): Promise<void> {
    this.paths = paths;
    if (!this.initialised) return;
    const cfg = readConfig(paths);
    // vaultd is optional: without it the dashboard watches the company and manages settings and
    // agents, but cannot halt it or open the approval console.
    const status = await daemonStatus(paths);
    this.vault = status.running ? await connect(paths, { console: true }) : undefined;
    this.timeline = openTimeline(this.ctx, paths, cfg.approver, this.vault);
  }

  async close(): Promise<void> {
    await this.consoleServer?.close();
    this.consoleServer = undefined;
    this.timeline?.close();
    this.timeline = undefined;
    this.vault?.close();
    this.vault = undefined;
  }

  /** Approvals stay in the approval console, behind its presence check (invariant 6). */
  async consoleLink(): Promise<string | undefined> {
    const backend = this.vault?.console;
    if (!backend || !this.timeline) return undefined;
    this.consoleServer ??= await serveConsole(
      this.ctx,
      readConfig(this.paths).approver,
      backend,
      this.timeline.company,
    );
    return this.consoleServer.launchUrl();
  }
}

export const dashboardCommand: CommandSpec = {
  name: "dashboard",
  summary: "open the company dashboard in your browser (loopback only)",
  usage: ["dashboard [--port <n>] [--no-open]"],
  options: {
    port: { type: "string", description: "loopback port (8787, or a free one if it is busy)" },
    "no-open": { type: "boolean", description: "print the link but do not open a browser" },
  },
  async run(inv): Promise<Outcome> {
    argc(inv, 0, 0, "no arguments");
    const { ctx } = inv;
    const port = portOf(str(inv, "port"));
    const live = new LiveCompany(ctx, inv.paths);
    await live.open(inv.paths);
    const initialised = live.initialised;

    const routes: Record<string, ApiRoute> = {
      "POST /v1/console/link": async () => {
        const url = await live.consoleLink();
        return url
          ? { status: 200, body: { url } }
          : { status: 409, body: { error: "vaultd is not running: run nexus vault start" } };
      },
      ...storageRoutes(
        {
          paths: () => live.paths,
          fixedReason: () =>
            fixedHomeReason(
              ctx.env,
              inv.homeFixed === true && !ctx.env.NEXUS_HOME && !ctx.env.HADES_HOME,
            ),
          suspend: () => live.close(),
          resume: (p) => live.open(p),
        },
        () => realMoveDeps(ctx),
      ),
      ...agentRoutes(inv, () => live.vault?.runtime.ports.audit),
    };

    const app = createDashboardApp({
      now: () => ctx.now().getTime(),
      random: (n) => randomBytes(n),
      staticRoot: findStaticRoot(staticCandidates()),
      // A move swaps the timeline; the server keeps one handler that always asks for the live one.
      trace: {
        handler: (req, res) => {
          if (live.timeline) live.timeline.app.handler(req, res);
          else
            res
              .writeHead(503, { "content-type": "application/json" })
              .end('{"error":"no company here yet"}');
        },
      },
      routes,
      hostMetrics: hostSampler(inv.paths.home),
      about: () => ({
        version: VERSION,
        home: live.paths.home,
        initialised: live.initialised,
        vaultd: Boolean(live.vault),
      }),
    });
    const listening = await listenDashboard(app, { port });
    const link = listening.launchUrl();
    if (!flag(inv, "no-open") && !inv.json) openInBrowser(link);

    ctx.io.out(
      inv.json
        ? `${JSON.stringify({ event: "listening", origin: listening.origin, launch: link })}\n`
        : [
            `Nexus dashboard: ${listening.origin}`,
            `  Open this link once to sign in (it works one time): ${link}`,
            initialised
              ? ""
              : "  Nexus is not set up here yet: run `nexus init` for the company view.",
            initialised && !live.vault
              ? "  vaultd is not running: the company view is watch-only."
              : "",
            "Press Ctrl-C to stop.",
          ]
            .filter(Boolean)
            .join("\n") + "\n",
    );

    await ctx.stop();
    await listening.close();
    await live.close();
    return { data: { stopped: true }, text: "dashboard stopped" };
  },
};
