/**
 * `nexus agents list|connect|disconnect`: the terminal side of the dashboard's Agents & LLMs page,
 * for people who prefer a shell and for `connect-agent` scripts. Same code, same guard rails: the
 * diff is printed, and nothing is written without `--yes`.
 */
import { existsSync } from "node:fs";
import { nexusMcpEntry, type McpServerEntry } from "@nexus/adapters";
import { z } from "zod";
import { AgentError, agentsLog, apply, listAgents, plan, type AgentEnv } from "../agents";
import { argc, flag, type CommandSpec, type Invocation, type Outcome } from "../command";
import { readConfig } from "../config";
import { CliError, ExitCode } from "../exit";
import type { ApiRoute } from "../dashboard/app";
import { selfCommand } from "./connect";

/** The entry an agent gets: pinned to this home only when the person pinned it (see `connect`). */
export const entryFor = (inv: Invocation): McpServerEntry =>
  nexusMcpEntry(selfCommand(inv.ctx), inv.homeFixed === false ? undefined : inv.paths.home);

export function agentEnv(inv: Invocation, audit?: AgentEnv["audit"]): AgentEnv {
  const cfg = existsSync(inv.paths.config) ? readConfig(inv.paths) : undefined;
  return {
    env: inv.ctx.env,
    platform: process.platform,
    now: inv.ctx.now,
    logFile: agentsLog(inv.paths.home),
    audit,
    actor: cfg?.approver ?? "local-user",
  };
}

const failure = (e: unknown): never => {
  if (e instanceof AgentError) {
    throw new CliError(e.status === 400 ? ExitCode.usage : ExitCode.failure, e.message);
  }
  throw e;
};

export const agentsCommand: CommandSpec = {
  name: "agents",
  summary: "find coding agents and LLMs on this machine, and connect an agent to Nexus",
  usage: ["agents list", "agents connect <agent> [--yes]", "agents disconnect <agent> [--yes]"],
  subcommands: ["list", "connect", "disconnect"],
  defaultSub: "list",
  options: {
    yes: { type: "boolean", description: "(connect, disconnect) write the change shown" },
  },
  async run(inv): Promise<Outcome> {
    const a = agentEnv(inv);
    const entry = entryFor(inv);
    if (inv.sub === "list") {
      argc(inv, 0, 0, "no arguments");
      const rows = await listAgents(a, entry);
      const lines = rows
        .filter((r) => r.found)
        .map((r) => {
          const state = r.config
            ? ` [${r.config.state}]`
            : r.connectable
              ? ""
              : r.note
                ? ` (${r.note})`
                : "";
          const models = r.models?.length ? `, models: ${r.models.slice(0, 5).join(", ")}` : "";
          return `  ${r.id.padEnd(14)} ${r.name}${state}${models}\n      ${r.evidence.join(", ")}`;
        });
      return {
        data: rows,
        text: lines.length
          ? `Found on this machine:\n${lines.join("\n")}\nConnect one with: nexus agents connect <agent>`
          : "No coding agents or LLMs found.",
      };
    }
    const [agent] = argc(inv, 1, 1, "the agent's id, as `nexus agents list` shows it");
    const action = inv.sub === "disconnect" ? "disconnect" : "connect";
    try {
      const p = plan(a, agent ?? "", action, entry);
      if (!p.changed) {
        return {
          data: p,
          text: `${p.file}: nothing to change (${action === "connect" ? "already connected" : "not connected"}).`,
        };
      }
      if (!flag(inv, "yes")) {
        return {
          data: p,
          text: `${p.file} would change:\n${p.diff}\nRun again with --yes to write it (a backup is kept beside the file).`,
        };
      }
      const r = await apply(a, agent ?? "", action, entry, p.base);
      return {
        data: r,
        text: `${action === "connect" ? "Connected" : "Disconnected"}: ${r.file}${r.backup ? `\n  backup: ${r.backup}` : ""}\n  Restart the agent to pick it up.`,
      };
    } catch (e) {
      return failure(e);
    }
  },
};

const Plan = z.strictObject({
  agent: z.string().regex(/^[a-z0-9-]{1,32}$/),
  action: z.enum(["connect", "disconnect"]),
});
const Apply = Plan.extend({ base: z.string().regex(/^(absent|[0-9a-f]{64})$/) });

/** The dashboard's routes for the same thing. The browser never names a file: only an agent id. */
export function agentRoutes(
  inv: Invocation,
  audit: () => AgentEnv["audit"],
): Record<string, ApiRoute> {
  const handle = async <T>(f: () => Promise<T> | T) => {
    try {
      return { status: 200, body: await f() };
    } catch (e) {
      if (e instanceof AgentError) return { status: e.status, body: { error: e.message } };
      throw e;
    }
  };
  return {
    "GET /v1/agents": () => handle(() => listAgents(agentEnv(inv), entryFor(inv))),
    "POST /v1/agents/plan": ({ body }) => {
      const b = Plan.safeParse(body);
      if (!b.success) return { status: 400, body: { error: "give an agent and an action" } };
      return handle(() => plan(agentEnv(inv), b.data.agent, b.data.action, entryFor(inv)));
    },
    "POST /v1/agents/apply": ({ body }) => {
      const b = Apply.safeParse(body);
      if (!b.success)
        return { status: 400, body: { error: "give an agent, an action and the plan's base" } };
      return handle(() =>
        apply(agentEnv(inv, audit()), b.data.agent, b.data.action, entryFor(inv), b.data.base),
      );
    },
  };
}
