import { Match, Show, Switch, onCleanup, onMount } from "solid-js";
import type { Mode } from "../data/selectors";
import { SceneCanvas } from "../scene/SceneCanvas";
import { actions, con } from "../state/store";
import { DeptStrip } from "../ui/hud/DeptStrip";
import { Inspector } from "../ui/hud/Inspector";
import { KpiRail } from "../ui/hud/KpiRail";
import { ModeTabs } from "../ui/hud/ModeTabs";
import { RightRail } from "../ui/hud/RightRail";
import { TopBar } from "../ui/hud/TopBar";
import { GovernPanel } from "../ui/govern/GovernPanel";
import { HostPanel } from "../ui/host/HostPanel";
import { LearnPanel } from "../ui/learn/LearnPanel";
import { MoneyPanel } from "../ui/money/MoneyPanel";
import { PeoplePanel } from "../ui/people/PeoplePanel";
import { SetupPanel } from "../ui/setup/SetupPanel";
import { WorkPanel } from "../ui/work/WorkPanel";
import { sx } from "../ui/sx";

const MODE_ORDER: Mode[] = ["floor", "work", "money", "govern", "people", "host", "learn", "setup"];

export function App() {
  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      const n = Number(e.key);
      if (n >= 1 && n <= MODE_ORDER.length) {
        actions.setMode(MODE_ORDER[n - 1]!);
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        actions.togglePause();
        return;
      }
      if (e.key === "f" || e.key === "F") {
        actions.setChromeHidden(!con.chromeHidden);
        return;
      }
      if (e.key === "Escape") {
        if (con.selectedSeatId) actions.selectSeat(null);
        else if (con.focusDeptId) actions.focusDept(null);
        else actions.setChromeHidden(false);
      }
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });

  return (
    <div class="app">
      <SceneCanvas />
      {/* a static CSS vignette instead of a full-screen gradient repainted every frame */}
      <div class="scene-vignette" aria-hidden="true" />

      <Show when={con.mode !== "floor" && !con.chromeHidden}>
        <div class="scrim" />
      </Show>

      <Show when={!con.chromeHidden}>
        <div class="chrome">
          <TopBar />
          <ModeTabs />
          <Show when={con.mode === "floor"}>
            <div class="floor-grid">
              <KpiRail />
              <div class="rail-mid" />
              <RightRail />
            </div>
            <DeptStrip />
          </Show>
        </div>

        <Switch>
          <Match when={con.mode === "work"}>
            <WorkPanel />
          </Match>
          <Match when={con.mode === "money"}>
            <MoneyPanel />
          </Match>
          <Match when={con.mode === "govern"}>
            <GovernPanel />
          </Match>
          <Match when={con.mode === "people"}>
            <PeoplePanel />
          </Match>
          <Match when={con.mode === "host"}>
            <HostPanel />
          </Match>
          <Match when={con.mode === "learn"}>
            <LearnPanel />
          </Match>
          <Match when={con.mode === "setup"}>
            <SetupPanel />
          </Match>
        </Switch>
      </Show>

      <Inspector />

      <Show when={con.snap.killSwitch}>
        <div class="kill-banner">
          <h1>HALTED</h1>
          <p>Every seat is frozen. No tool calls, no spend, no approvals.</p>
          <button class="btn primary" onClick={() => actions.resetKillSwitch()}>
            Clear halt and resume
          </button>
        </div>
      </Show>

      <Show when={con.chromeHidden}>
        <button
          class="btn"
          style={sx({ position: "absolute", left: 16, bottom: 16, zIndex: 9 })}
          onClick={() => actions.setChromeHidden(false)}
        >
          Show UI · F
        </button>
      </Show>
    </div>
  );
}
