/** `nexus home show|move`: where the data lives, and moving it somewhere else. */
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { Vault, isVaultError } from "@nexus/vault";
import { argc, type CommandSpec, type Outcome } from "../command";
import { chooseHome, pointerFile, readPointer, writePointer, type Paths } from "../config";
import type { CliContext } from "../context";
import { CliError, ExitCode } from "../exit";
import { MoveError, folderSize, moveHome, type MoveDeps, type MoveResult } from "../home-move";
import { daemonStatus, startDaemon, stopDaemon } from "../vaultctl";
import { passphraseFor } from "./init";

/** The real side of a move: vaultd, the vault's own passphrase check, and `~/.nexus-location`. */
export function realMoveDeps(ctx: CliContext): MoveDeps {
  const pointer = pointerFile(ctx.env);
  return {
    stopVault: async (paths: Paths) => {
      const st = await daemonStatus(paths);
      if (!st.running || !st.state) return { wasRunning: false, tcp: false };
      const tcp = st.state.runtime.kind === "tcp";
      await stopDaemon(paths);
      return { wasRunning: true, tcp };
    },
    checkPassphrase: async (cfg, passphrase) => {
      try {
        const vault = await Vault.open({ dir: cfg.vaultDir, unlock: { passphrase } });
        vault.audit.appendSync({ actor: cfg.approver, action: "home.move", data: {} });
        vault.close();
      } catch (e) {
        if (isVaultError(e)) throw new Error("the vault passphrase is not right", { cause: e });
        throw e;
      }
    },
    startVault: async (paths, cfg, passphrase, tcp) => {
      await startDaemon(ctx, paths, cfg, passphrase, { tcp, workspace: cfg.workspace });
    },
    readPointer: () => readPointer(pointer),
    writePointer: (target) => {
      if (target === undefined) rmSync(pointer, { force: true });
      else writePointer(pointer, target);
    },
    now: ctx.now,
  };
}

/** A move the person's environment would undo: `--home` or `NEXUS_HOME` would still win. */
export function fixedHomeReason(
  env: Record<string, string | undefined>,
  homeFlag: boolean,
): string | undefined {
  if (homeFlag)
    return "this data folder was chosen with --home; move it by hand and pass the new --home";
  if (env.NEXUS_HOME || env.HADES_HOME) {
    return "NEXUS_HOME is set, and it wins over a move; move the folder by hand and change NEXUS_HOME";
  }
  return undefined;
}

export const describeMove = (r: MoveResult): string =>
  [
    `Moved ${r.files} file(s), ${(r.bytes / 1024 / 1024).toFixed(1)} MB, from ${r.from} to ${r.to}.`,
    r.retiredTo ? `The old folder is now ${r.retiredTo}; delete it when you are sure.` : "",
    r.warning ?? "",
  ]
    .filter(Boolean)
    .join("\n");

export const homeCommand: CommandSpec = {
  name: "home",
  summary: "show where your data lives, or move it to another folder",
  usage: ["home show", "home move <folder> [--passphrase-stdin]"],
  subcommands: ["show", "move"],
  defaultSub: "show",
  options: {
    "passphrase-stdin": {
      type: "boolean",
      description: "(move) read the vault passphrase from stdin",
    },
  },
  async run(inv): Promise<Outcome> {
    const { ctx, paths } = inv;
    const choice = chooseHome(
      ctx.env,
      typeof inv.values.home === "string" ? inv.values.home : undefined,
    );
    if (inv.sub === "show") {
      argc(inv, 0, 0, "no arguments");
      const size = folderSize(paths.home);
      return {
        data: { home: paths.home, source: choice.source ?? "default", ...size },
        text: `${paths.home} (${choice.source ?? "default"}): ${size.files} file(s), ${(size.bytes / 1024 / 1024).toFixed(1)} MB`,
      };
    }
    const [target] = argc(inv, 1, 1, "the folder to move to");
    const fixed = fixedHomeReason(ctx.env, choice.source === "flag");
    if (fixed) throw new CliError(ExitCode.usage, fixed);
    const passphrase = await passphraseFor(inv, { confirm: false, prompt: "Vault passphrase: " });
    try {
      const r = await moveHome(paths, resolve(ctx.cwd, target ?? ""), passphrase, {
        ...realMoveDeps(ctx),
        onStep: (s) => {
          if (!inv.json) ctx.io.err(`  ${s}\n`);
        },
      });
      return { data: r, text: describeMove(r) };
    } catch (e) {
      if (e instanceof MoveError) {
        throw new CliError(
          ExitCode.failure,
          `the move stopped at "${e.step}": ${e.message}`,
          e.rolledBack ? "Nothing changed: your data is still where it was." : undefined,
        );
      }
      throw e;
    }
  },
};
