import { For, Show } from "solid-js";
import type { Kpi } from "../../data/selectors";
import { con } from "../../state/store";
import { Sparkline } from "../kit";
import { RunFeed } from "./RunFeed";

const TONE: Record<Kpi["tone"], string> = {
  neutral: "",
  good: "good",
  warn: "warn",
  bad: "bad",
  accent: "accent",
};

export function KpiRail() {
  return (
    <div class="rail left">
      <div class="kpi-grid">
        <For each={con.snap.kpis}>
          {(k) => (
            <div class={`kpi ${TONE[k.tone]}`}>
              <span class="label">{k.label}</span>
              <span class="value">
                {k.value}
                <Show when={k.unit}>
                  <small>{k.unit}</small>
                </Show>
              </span>
              <span class="sub truncate" title={k.sub}>
                {k.sub}
              </span>
              <Show when={k.spark && k.spark.length > 1}>
                <Sparkline data={k.spark ?? []} width={52} height={17} color="var(--lime)" />
              </Show>
              <Show when={k.fill !== undefined}>
                <span class="fillbar">
                  <i style={{ width: `${Math.max(0, Math.min(1, k.fill ?? 0)) * 100}%` }} />
                </span>
              </Show>
            </div>
          )}
        </For>
      </div>
      <RunFeed />
    </div>
  );
}
