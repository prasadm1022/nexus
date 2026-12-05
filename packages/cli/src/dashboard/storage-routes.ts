/**
 * Settings → Storage location. Reading where the data is and how big it is, listing folders to pick
 * a new place (directories only, never file contents), and the move, which needs the vault
 * passphrase as a presence check. The move is `moveHome`, the same code as `nexus home move`.
 */
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, resolve } from "node:path";
import { z } from "zod";
import { pathsFor, type Paths } from "../config";
import { MoveError, folderSize, moveHome, targetProblem, type MoveDeps } from "../home-move";
import type { ApiRoute } from "./app";

export interface LiveHome {
  paths(): Paths;
  /** Why this home cannot be moved from here (`--home` or `NEXUS_HOME` would undo it). */
  fixedReason(): string | undefined;
  /** Closes every handle this process holds in the home, so the files can be copied. */
  suspend(): Promise<void>;
  /** Opens the home again, at its new place after a move or the old one after a rollback. */
  resume(paths: Paths): Promise<void>;
}

const MoveBody = z.strictObject({
  to: z.string().min(1).max(1024),
  passphrase: z.string().min(1).max(1024),
});

const FOLDER_LIMIT = 500;

export function storageRoutes(live: LiveHome, deps: () => MoveDeps): Record<string, ApiRoute> {
  let moving = false;
  return {
    "GET /v1/settings/storage": () => {
      const p = live.paths();
      return {
        status: 200,
        body: { home: p.home, ...folderSize(p.home), fixed: live.fixedReason() ?? null, moving },
      };
    },

    "GET /v1/settings/storage/check": ({ query }) => {
      const to = query.get("to") ?? "";
      return { status: 200, body: { problem: targetProblem(live.paths().home, to) ?? null } };
    },

    /** Subfolders of one folder, for the picker. Names only; hidden folders are left out. */
    "GET /v1/settings/folders": ({ query }) => {
      const raw = query.get("path");
      const at = raw && isAbsolute(raw) ? resolve(raw) : homedir();
      let names: string[];
      try {
        names = readdirSync(at, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith("."))
          .map((e) => e.name)
          .sort((a, b) => a.localeCompare(b))
          .slice(0, FOLDER_LIMIT);
      } catch {
        return { status: 404, body: { error: "that folder cannot be read" } };
      }
      const parent = dirname(at);
      return {
        status: 200,
        body: {
          path: at,
          parent: parent === at || parse(at).root === at ? null : parent,
          folders: names.map((n) => ({ name: n, path: join(at, n) })),
          home: homedir(),
        },
      };
    },

    "POST /v1/settings/storage/move": async ({ body }) => {
      const parsed = MoveBody.safeParse(body);
      if (!parsed.success)
        return { status: 400, body: { error: "give a folder and the passphrase" } };
      const fixed = live.fixedReason();
      if (fixed) return { status: 409, body: { error: fixed } };
      if (moving) return { status: 409, body: { error: "a move is already running" } };
      const from = live.paths();
      const problem = targetProblem(from.home, parsed.data.to);
      if (problem) return { status: 400, body: { error: problem, step: "validate" } };

      moving = true;
      const steps: string[] = [];
      await live.suspend();
      try {
        const r = await moveHome(from, parsed.data.to, parsed.data.passphrase, {
          ...deps(),
          onStep: (s) => steps.push(s),
        });
        await live.resume(pathsFor(r.to));
        return { status: 200, body: { ...r, steps } };
      } catch (e) {
        await live.resume(from);
        if (e instanceof MoveError) {
          return {
            status: e.step === "passphrase" ? 403 : 500,
            body: { error: e.message, step: e.step, rolledBack: e.rolledBack, steps },
          };
        }
        throw e;
      } finally {
        moving = false;
      }
    },
  };
}
