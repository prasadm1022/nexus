/**
 * The host panel's reading, in the shape the dashboard's probe expects (`/api/host`). CPU is the
 * change since the last reading, not since boot, so the panel moves with the machine. No GPU: that
 * needs a vendor tool, and the panel shows nothing rather than a guess.
 */
import { statfsSync } from "node:fs";
import os from "node:os";

type Times = { idle: number; total: number };

const read = (): Times[] =>
  os.cpus().map((c) => ({
    idle: c.times.idle,
    total: c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle,
  }));

const ratio = (idle: number, total: number): number =>
  total > 0 ? Math.min(1, Math.max(0, 1 - idle / total)) : 0;

export function hostSampler(diskPath = os.homedir()): () => unknown {
  let prev = read();
  return () => {
    const next = read();
    let idle = 0;
    let total = 0;
    const cores = next.map((n, i) => {
      const p = prev[i] ?? n;
      const di = Math.max(0, n.idle - p.idle);
      const dt = Math.max(0, n.total - p.total);
      idle += di;
      total += dt;
      return Number(ratio(di, dt).toFixed(3));
    });
    prev = next;
    let disk: { used: number; total: number } | null = null;
    try {
      const s = statfsSync(diskPath);
      const size = Number(s.blocks) * Number(s.bsize);
      if (size > 0) disk = { used: size - Number(s.bavail) * Number(s.bsize), total: size };
    } catch {
      disk = null;
    }
    const la = os.loadavg();
    return {
      cpu: Number(ratio(idle, total).toFixed(3)),
      cores,
      memUsed: os.totalmem() - os.freemem(),
      memTotal: os.totalmem(),
      gpu: null,
      disk,
      loadAvg: [la[0] ?? 0, la[1] ?? 0, la[2] ?? 0],
      uptime: os.uptime(),
      selfRss: process.memoryUsage().rss,
      hostname: os.hostname(),
      platform: `${os.platform()} ${os.release()}`,
    };
  };
}
