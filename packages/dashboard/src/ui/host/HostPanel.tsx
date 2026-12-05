import { For, Show } from "solid-js";
import { con } from "../../state/store";
import { Card, Empty, Ring, Sparkline, Tag } from "../kit";
import { sx } from "../sx";

function Stat(props: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div class={`kpi ${props.tone ?? ""}`}>
      <span class="label">{props.label}</span>
      <span class="value">{props.value}</span>
      <span class="sub truncate" title={props.sub}>
        {props.sub}
      </span>
    </div>
  );
}

function bytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function uptime(sec: number): string {
  if (!sec) return "—";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

function toneFor(v: number): string {
  return v > 0.9 ? "bad" : v > 0.75 ? "warn" : "good";
}

const ringColor = (v: number, calm = "var(--lime)") =>
  v > 0.9 ? "var(--alert)" : v > 0.75 ? "var(--amber)" : calm;

function Load(props: { label: string; value: number; detail: string }) {
  return (
    <div>
      <div class="row" style={{ padding: "0 0 4px" }}>
        <span class="k">{props.label}</span>
        <span class="v tabnum" style={sx({ fontSize: 10.5 })}>
          {props.detail}
        </span>
      </div>
      <div class={`bar ${props.value > 0.9 ? "bad" : props.value > 0.75 ? "warn" : ""}`}>
        <i style={{ width: `${Math.min(100, Math.max(2, props.value * 100))}%` }} />
      </div>
    </div>
  );
}

export function HostPanel() {
  const h = () => con.snap.host;

  const memPct = () => (h().memTotal ? h().memUsed / h().memTotal : 0);
  const gpuPct = () => h().gpu?.util ?? 0;
  const vramPct = () => {
    const g = h().gpu;
    return g && g.memTotal ? g.memUsed / g.memTotal : 0;
  };
  const diskPct = () => {
    const d = h().disk;
    return d && d.total ? d.used / d.total : 0;
  };
  // the reading's own wall clock, because "2s ago" is a fact about the machine
  const age = () =>
    h().updatedAt ? Math.max(0, Math.round((Date.now() - h().updatedAt) / 1000)) : null;
  const netRate = () => h().netRx + h().netTx;

  return (
    <div class="mode-panel">
      <div
        style={sx({
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0,1fr))",
          gap: 10,
          flex: "none",
        })}
      >
        <Stat
          label="CPU"
          value={h().reachable ? `${Math.round(h().cpu * 100)}%` : "—"}
          sub={`${h().cores.length} cores · peak ${Math.round(h().peakCpu * 100)}%`}
          tone={h().reachable ? toneFor(h().cpu) : "neutral"}
        />
        <Stat
          label="Memory"
          value={h().reachable ? `${Math.round(memPct() * 100)}%` : "—"}
          sub={`${bytes(h().memUsed)} of ${bytes(h().memTotal)} · peak ${Math.round(h().peakMem * 100)}%`}
          tone={h().reachable ? toneFor(memPct()) : "neutral"}
        />
        <Stat
          label="GPU"
          value={h().gpu ? `${Math.round(gpuPct() * 100)}%` : "—"}
          sub={
            h().gpu
              ? `${h().gpu!.name} · ${bytes(h().gpu!.memUsed)} VRAM`
              : "no discrete GPU reported"
          }
          tone={h().gpu ? toneFor(gpuPct()) : "neutral"}
        />
        <Stat
          label="Disk"
          value={h().disk ? `${Math.round(diskPct() * 100)}%` : "—"}
          sub={
            h().disk
              ? `${bytes(h().disk!.used)} of ${bytes(h().disk!.total)} used`
              : "volume not reported"
          }
          tone={h().disk ? toneFor(diskPct()) : "neutral"}
        />
      </div>

      <div class="grid-2">
        <div class="col">
          <Card
            title="Processor"
            actions={
              <span class="micro">
                {h().reachable ? (age() === null ? "live" : `${age()}s ago`) : "probe offline"}
              </span>
            }
            bodyStyle={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <Show
              when={h().reachable}
              fallback={
                <Empty icon="◇">
                  Waiting for host telemetry. In development the console reads this machine; in
                  production the vault reports the boxes it schedules onto.
                </Empty>
              }
            >
              <div style={sx({ display: "flex", gap: 16, alignItems: "center" })}>
                <Ring value={h().cpu} size={68} stroke={7} color={ringColor(h().cpu)} />
                <div style={sx({ flex: 1, minWidth: 0 })}>
                  <Sparkline data={h().cpuHistory} width={280} height={44} color="var(--lime)" />
                  <div class="micro">
                    100% = every core saturated · last {h().cpuHistory.length} samples
                  </div>
                </div>
              </div>
              <div style={sx({ display: "flex", flexWrap: "wrap", gap: 3 })}>
                <For each={h().cores}>
                  {(c, i) => (
                    <div
                      title={`core ${i()} · ${Math.round(c * 100)}%`}
                      style={sx({
                        flex: "0 0 auto",
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        background:
                          c > 0.85
                            ? "var(--alert)"
                            : c > 0.6
                              ? "var(--amber)"
                              : `rgba(199,240,74,${0.16 + c * 0.7})`,
                        border: "1px solid rgba(255,255,255,0.06)",
                      })}
                    />
                  )}
                </For>
              </div>
            </Show>
          </Card>

          <Card
            title="Memory"
            style={{ flex: 1 }}
            bodyStyle={{ display: "flex", gap: 16, alignItems: "center" }}
          >
            <Ring value={memPct()} size={62} stroke={6} color={ringColor(memPct())} />
            <div
              style={sx({ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 })}
            >
              <Sparkline data={h().memHistory} width={300} height={40} color="var(--brass)" />
              <Load
                label="Physical"
                value={memPct()}
                detail={`${bytes(h().memUsed)} / ${bytes(h().memTotal)}`}
              />
              <Load
                label="Node process"
                value={h().memTotal ? h().selfRss / h().memTotal : 0}
                detail={`${bytes(h().selfRss)} resident`}
              />
            </div>
          </Card>
        </div>

        <div class="col">
          <Card
            title="GPU"
            actions={
              <Show when={h().gpu} fallback={<span class="micro">none detected</span>}>
                {(g) => <Tag tone="cyan">{g().name}</Tag>}
              </Show>
            }
          >
            <Show
              when={h().gpu}
              fallback={
                <Empty icon="◇">
                  No nvidia-smi on this box. Model work is running on CPU or remote gateways.
                </Empty>
              }
            >
              {(g) => (
                <div style={sx({ display: "flex", gap: 16, alignItems: "center" })}>
                  <Ring
                    value={gpuPct()}
                    size={58}
                    stroke={6}
                    color={ringColor(gpuPct(), "var(--cyan, #7fd7c4)")}
                  />
                  <div style={sx({ flex: 1 })}>
                    <Load
                      label="Utilisation"
                      value={gpuPct()}
                      detail={`${Math.round(gpuPct() * 100)}%`}
                    />
                    <div style={sx({ height: 6 })} />
                    <Load
                      label="VRAM"
                      value={vramPct()}
                      detail={`${bytes(g().memUsed)} / ${bytes(g().memTotal)}`}
                    />
                  </div>
                </div>
              )}
            </Show>
          </Card>

          <Card
            title="Disk + network"
            style={{ flex: 1 }}
            bodyStyle={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <Show when={h().disk}>
              {(d) => (
                <Load
                  label="Storage"
                  value={diskPct()}
                  detail={`${bytes(d().used)} / ${bytes(d().total)}`}
                />
              )}
            </Show>
            <Load
              label="Network"
              value={Math.min(1, netRate() / 25_000_000)}
              detail={netRate() ? `${bytes(netRate())}/s` : "not reported"}
            />
            <Show when={h().netHistory.length > 1}>
              <Sparkline
                data={h().netHistory}
                width={300}
                height={30}
                color="var(--cyan, #7fd7c4)"
              />
            </Show>
            <div class="micro" style={sx({ lineHeight: 1.5 })}>
              {h().hostname || "unknown host"} · {h().platform || "unknown platform"} · up{" "}
              {uptime(h().uptime)}
              {(h().loadAvg[0] ?? 0) > 0
                ? ` · load ${h()
                    .loadAvg.map((l) => l.toFixed(2))
                    .join(" ")}`
                : ""}
            </div>
          </Card>
        </div>
      </div>

      <Card
        title="How this is measured"
        style={{ flex: "none" }}
        bodyStyle={{ display: "flex", gap: 18, flexWrap: "wrap" }}
      >
        <div class="micro" style={sx({ maxWidth: 520, lineHeight: 1.55 })}>
          CPU comes from per-core tick deltas, memory from the OS free-page count, disk from the
          volume stats of the working drive, and GPU from <code>nvidia-smi</code> when present.
          Nothing here is simulated — if the probe cannot read the machine the panel says so rather
          than drawing a fake line. In production the vault control plane publishes the same shape
          as <code>host.metrics</code> events for every box it schedules onto.
        </div>
        <div class="micro" style={sx({ marginLeft: "auto", textAlign: "right", lineHeight: 1.55 })}>
          samples kept: {h().cpuHistory.length}
          <br />
          probe: {h().reachable ? "live" : "unreachable"}
          <br />
          source: {con.snap.sourceLabel}
        </div>
      </Card>
    </div>
  );
}
