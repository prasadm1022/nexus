import type { ControllableSource } from "../contract";
import { SimSource } from "../../sim/sim";
import type { World } from "../../sim/world";
import { LogSource } from "./log";
import { VaultSource, type VaultConfig } from "./vault";

/**
 * Source selection is the only place the dashboard knows the difference between
 * the simulator and the real Nexus runtime.
 *
 *   VITE_NEXUS_SOURCE=sim     deterministic simulated company (default)
 *   VITE_NEXUS_SOURCE=vault   live events from the Nexus runtime
 *   VITE_NEXUS_SOURCE=log     replay a vault log (VITE_LOG_URL)
 *
 * Everything downstream — reducer, scene, panels — consumes `TraceEvent`, so
 * flipping the value is the whole migration. `log` is what makes that literal:
 * a recording is a data source like any other, and a coding agent can produce
 * one without touching this codebase at all.
 */
export function createSource(world: World): ControllableSource {
  const kind = String(import.meta.env.VITE_NEXUS_SOURCE ?? "sim").toLowerCase();

  if (kind === "log") {
    const speed = Number(import.meta.env.VITE_LOG_SPEED ?? 1);
    return new LogSource({
      url: import.meta.env.VITE_LOG_URL ?? "/api/log",
      speed: Number.isFinite(speed) && speed > 0 ? speed : 1,
    });
  }

  if (kind === "vault") {
    const config: VaultConfig = {
      // "same-origin": served by `nexus dashboard`, which also holds the session cookie.
      baseUrl:
        import.meta.env.VITE_VAULT_URL === "same-origin"
          ? ""
          : (import.meta.env.VITE_VAULT_URL ?? "http://127.0.0.1:8787"),
      token: import.meta.env.VITE_VAULT_TOKEN,
      streamPath: import.meta.env.VITE_VAULT_STREAM_PATH,
      snapshotPath: import.meta.env.VITE_VAULT_SNAPSHOT_PATH,
      eventsPath: import.meta.env.VITE_VAULT_EVENTS_PATH,
      operatorPath: import.meta.env.VITE_VAULT_OPERATOR_PATH,
    };
    return new VaultSource(config);
  }

  const seed = Number(import.meta.env.VITE_SIM_SEED ?? 7);
  return new SimSource(world, Number.isFinite(seed) ? seed : 7);
}
