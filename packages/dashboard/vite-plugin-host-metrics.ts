import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { promisify } from "node:util";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";

/**
 * Dev-only host telemetry endpoint at `/api/host`.
 *
 * The console is a browser app: it cannot read the CPU of the machine the
 * company runs on. So the dev server reports it. In production the vault
 * control plane publishes the same shape as `host.metrics` events on the trace
 * stream, and this endpoint simply does not exist — the panel degrades to
 * "waiting for vault" instead of inventing numbers.
 *
 * Everything here is real: os.cpus() deltas, os.freemem(), fs.statfsSync(),
 * nvidia-smi when a discrete GPU is present. No synthetic values.
 */

export interface HostSample {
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

const exec = promisify(execFile);

type CoreTimes = { idle: number; total: number };

function readCores(): CoreTimes[] {
  return os.cpus().map((c) => {
    const t = c.times;
    return { idle: t.idle, total: t.user + t.nice + t.sys + t.irq + t.idle };
  });
}

function pct(idleDelta: number, totalDelta: number): number {
  if (totalDelta <= 0) return 0;
  const v = 1 - idleDelta / totalDelta;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

let prevCores = readCores();
let prevAt = Date.now();
let last = 0;

function readCpu(): { cpu: number; cores: number[] } {
  const now = Date.now();
  const next = readCores();
  // too soon after the last sample: deltas are noise, repeat the last reading
  if (now - prevAt < 250) {
    return { cpu: last, cores: prevCores.map(() => last) };
  }
  const cores: number[] = [];
  let idleDelta = 0;
  let totalDelta = 0;
  for (let i = 0; i < next.length; i += 1) {
    const p = prevCores[i] ?? next[i];
    const di = Math.max(0, next[i].idle - p.idle);
    const dt = Math.max(0, next[i].total - p.total);
    idleDelta += di;
    totalDelta += dt;
    cores.push(Number(pct(di, dt).toFixed(3)));
  }
  prevCores = next;
  prevAt = now;
  last = Number(pct(idleDelta, totalDelta).toFixed(3));
  return { cpu: last, cores };
}

let gpu: HostSample["gpu"] = null;
let gpuAt = 0;

/** nvidia-smi is the only portable way to see GPU load; absent GPU is not an error. */
async function readGpu(): Promise<HostSample["gpu"]> {
  const now = Date.now();
  if (now - gpuAt < 4000) return gpu;
  gpuAt = now;
  try {
    const { stdout } = await exec(
      "nvidia-smi",
      [
        "--query-gpu=name,utilization.gpu,memory.used,memory.total",
        "--format=csv,noheader,nounits",
      ],
      { timeout: 1500, windowsHide: true, encoding: "utf8" },
    );
    const line = String(stdout)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)[0];
    if (!line) {
      gpu = null;
      return gpu;
    }
    const [name, util, used, total] = line.split(",").map((s) => s.trim());
    const memUsed = Number(used);
    const memTotal = Number(total);
    if (!Number.isFinite(memUsed) || !Number.isFinite(memTotal) || memTotal <= 0) {
      gpu = null;
      return gpu;
    }
    gpu = {
      name,
      util: Math.min(1, Math.max(0, Number(util) / 100)),
      memUsed: memUsed * 1024 * 1024,
      memTotal: memTotal * 1024 * 1024,
    };
  } catch {
    gpu = null;
  }
  return gpu;
}

function readDisk(): { used: number; total: number } | null {
  try {
    const root = process.platform === "win32" ? `${process.cwd().slice(0, 2)}\\` : "/";
    const s = fs.statfsSync(root);
    const total = s.blocks * s.bsize;
    const avail = s.bavail * s.bsize;
    if (!total) return null;
    return { used: Math.max(0, total - avail), total };
  } catch {
    return null;
  }
}

async function sample(): Promise<HostSample> {
  const cpu = readCpu();
  const total = os.totalmem();
  const free = os.freemem();
  const la = os.loadavg();
  return {
    cpu: cpu.cpu,
    cores: cpu.cores,
    memUsed: total - free,
    memTotal: total,
    gpu: await readGpu(),
    disk: readDisk(),
    loadAvg: [la[0], la[1], la[2]],
    uptime: os.uptime(),
    selfRss: process.memoryUsage().rss,
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} · ${os.arch()}`,
  };
}

function attach(server: ViteDevServer | PreviewServer): void {
  server.middlewares.use("/api/host", (req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/" && path !== "") {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    void sample()
      .then((body) => {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify(body));
      })
      .catch(() => {
        res.statusCode = 500;
        res.end("{}");
      });
  });
}

export function hostMetrics(): Plugin {
  return {
    name: "nexus-host-metrics",
    configureServer(server) {
      attach(server);
    },
    configurePreviewServer(server) {
      attach(server);
    },
  };
}
