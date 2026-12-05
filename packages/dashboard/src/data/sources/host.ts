import type { EventSource, TraceEvent } from "../contract";

/**
 * Polls the dev-server host probe (`/api/host`, see vite-plugin-host-metrics.ts)
 * and turns each reading into a `host.metrics` trace event, so the hardware
 * panel is fed by exactly the same pipeline as everything else on screen.
 *
 * In a production build there is no dev server, so the probe 404s. It backs off
 * to a slow retry and reports `reachable: false` once — the HOST panel then
 * says it is waiting for the vault's own telemetry instead of faking numbers.
 */

export interface HostProbeOptions {
  endpoint?: string;
  intervalMs?: number;
  source?: EventSource;
  /**
   * The clock this reading belongs to. Every event on screen shares one
   * timeline — the company's — otherwise a recording mixes epoch-stamped
   * telemetry with company-stamped work and cannot be replayed at a fixed rate.
   */
  clock?: () => number;
}

interface RawHost {
  cpu: number;
  cores: number[];
  memUsed: number;
  memTotal: number;
  gpu: { name: string; util: number; memUsed: number; memTotal: number } | null;
  disk: { used: number; total: number } | null;
  loadAvg: [number, number, number];
  uptime: number;
  selfRss: number;
  hostname: string;
  platform: string;
}

let seq = 0;

export function startHostProbe(
  onEvent: (e: TraceEvent) => void,
  options: HostProbeOptions = {},
): () => void {
  const endpoint = options.endpoint ?? "/api/host";
  const intervalMs = options.intervalMs ?? 2000;
  const source: EventSource = options.source ?? "sim";

  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;

  const emit = (body: Partial<RawHost>, reachable: boolean) => {
    seq += 1;
    onEvent({
      id: `host_${seq}`,
      ts: options.clock ? options.clock() : Date.now(),
      observedAt: Date.now(),
      source,
      t: "host.metrics",
      reachable,
      ...body,
    });
  };

  const tick = async () => {
    if (!alive) return;
    let next = intervalMs;
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) throw new Error(`probe ${res.status}`);
      const body = (await res.json()) as RawHost;
      if (!alive) return;
      failures = 0;
      emit(body, true);
    } catch {
      failures += 1;
      // report the outage once, then stay quiet until it recovers
      if (failures === 1) emit({}, false);
      next = Math.min(30_000, intervalMs * 2 ** Math.min(failures, 4));
    }
    if (!alive) return;
    timer = setTimeout(() => void tick(), next);
  };

  void tick();

  return () => {
    alive = false;
    if (timer) clearTimeout(timer);
  };
}
