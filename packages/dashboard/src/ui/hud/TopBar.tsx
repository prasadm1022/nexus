import { For, Show } from "solid-js";
import { clockSeconds } from "../../data/format";
import { actions, con } from "../../state/store";
import { sx } from "../sx";

const SPEEDS = [1, 2, 4, 8];

export function TopBar() {
  const snap = () => con.snap;
  const liveDepts = () => snap().departments.filter((d) => d.dept.status === "live").length;
  const pending = () => snap().approvals.filter((a) => a.state === "pending").length;
  const memPct = () => (snap().host.memTotal ? snap().host.memUsed / snap().host.memTotal : 0);
  const pctOf = (v: number) => Math.round(v * 100);

  return (
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark">NX</div>
        <div>
          <div class="brand-name">NEXUS</div>
          <div class="brand-sub">COMPANY CONSOLE</div>
        </div>
      </div>

      <div class="topbar-sep" />

      <span class="chip">
        <i class={`dot ${snap().paused ? "paused" : "dot-live"}`} />
        {snap().sourceLabel}
      </span>
      <span class="chip tabnum">{clockSeconds(snap().clock)}</span>
      <span class="chip">
        <b>{snap().onlineSeats}</b>/<b>{snap().totalSeats}</b> on shift
      </span>
      <span
        class="chip"
        title={`Team morale ${pctOf(snap().morale.avg)}% · avg stress ${pctOf(snap().morale.stress)}% · ${snap().morale.frayed} frayed · ${snap().morale.away} on break`}
        style={snap().morale.frayed ? { color: "var(--amber)" } : undefined}
      >
        <b>{pctOf(snap().morale.avg)}%</b> morale
      </span>
      <span
        class="chip tabnum"
        title={`host CPU ${pctOf(snap().host.cpu)}% · RAM ${pctOf(memPct())}%`}
      >
        <i
          class={`dot ${snap().host.reachable ? "dot-live" : "paused"}`}
          style={{ opacity: 0.8 }}
        />
        cpu <b>{snap().host.reachable ? `${pctOf(snap().host.cpu)}%` : "—"}</b> · ram{" "}
        <b>{snap().host.reachable ? `${pctOf(memPct())}%` : "—"}</b>
      </span>
      <span class="chip">
        <b>{liveDepts()}</b> live depts
      </span>
      <Show when={pending() > 0}>
        <span class="chip" style={{ color: "var(--amber)" }}>
          <b style={{ color: "var(--amber)" }}>{pending()}</b> awaiting you
        </span>
      </Show>

      <div class="topbar-spacer" />

      {/* A live company is watched, not driven: it has no playhead, so speed and
          pause belong only to a simulated or replayed stream. */}
      <Show when={!snap().live}>
        <div style={sx({ display: "flex", gap: 4 })}>
          <For each={SPEEDS}>
            {(s) => (
              <button
                class={`btn sm ${snap().speed === s ? "primary" : "ghost"}`}
                onClick={() => actions.setSpeed(s)}
                title={`Simulate at ${s}x`}
              >
                {s}x
              </button>
            )}
          </For>
        </div>
        <button class="btn" onClick={() => actions.togglePause()}>
          {snap().paused ? "▶ Resume" : "❙❙ Pause"}
        </button>
      </Show>

      <button
        class="btn danger"
        onClick={() => actions.tripKillSwitch()}
        disabled={snap().killSwitch}
        title="Kill switch: halt every agent"
      >
        HALT
      </button>
      <button class="btn ghost" onClick={() => actions.setChromeHidden(true)} title="Hide UI (F)">
        ⤢
      </button>
    </header>
  );
}
