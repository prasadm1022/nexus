import { For, Show } from "solid-js";
import { isCritical } from "../../data/approvals";
import type { Mode } from "../../data/selectors";
import { actions, con } from "../../state/store";

const TABS: Array<{ id: Mode; label: string }> = [
  { id: "floor", label: "Floor" },
  { id: "work", label: "Work" },
  { id: "money", label: "Money" },
  { id: "govern", label: "Govern" },
  { id: "people", label: "People" },
  { id: "host", label: "Host" },
  { id: "learn", label: "Learn" },
  { id: "setup", label: "Setup" },
];

export function ModeTabs() {
  // the badge is a claim that something needs the CEO — so it counts only what does
  const badge = (id: Mode): number => {
    const snap = con.snap;
    if (id === "govern")
      return snap.approvals.filter((a) => a.state === "pending" && isCritical(a)).length;
    if (id === "work") return snap.tickets.filter((t) => t.state === "escalated").length;
    if (id === "people") return snap.morale.frayed;
    return 0;
  };

  return (
    <nav class="modes" aria-label="Console sections">
      <For each={TABS}>
        {(t) => (
          <button
            class={`mode ${con.mode === t.id ? "active" : ""}`}
            onClick={() => actions.setMode(t.id)}
          >
            {t.label}
            <Show when={badge(t.id) > 0}>
              <span class="badge">{badge(t.id)}</span>
            </Show>
          </button>
        )}
      </For>
    </nav>
  );
}
