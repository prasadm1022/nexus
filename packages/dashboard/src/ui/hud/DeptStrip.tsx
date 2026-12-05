import { For, Show } from "solid-js";
import { money } from "../../data/format";
import { actions, con } from "../../state/store";
import { sx } from "../sx";

export function DeptStrip() {
  return (
    <div class="strip" aria-label="Departments">
      <For each={con.snap.departments}>
        {(d) => {
          const gated = () => d.dept.status === "gated" || d.dept.status === "planned";
          return (
            <button
              class={`dept-chip ${con.focusDeptId === d.dept.id ? "active" : ""}`}
              onClick={() => {
                actions.selectSeat(null);
                actions.focusDept(con.focusDeptId === d.dept.id ? null : d.dept.id);
              }}
              title={`${d.dept.name} — wave ${d.dept.wave}: ${d.dept.charter}`}
            >
              <span class="name">
                <span
                  class={`led ${d.dept.status}`}
                  style={sx({ marginRight: 6, display: "inline-block" })}
                />
                {d.dept.short}
              </span>
              <span class="meta">
                <Show
                  when={!gated()}
                  fallback={
                    <span style={{ color: "var(--faint)" }}>wave {d.dept.wave} · gated</span>
                  }
                >
                  <span class="tabnum">
                    {d.working}/{d.seats.length} working
                  </span>
                  <span style={{ color: "var(--faint)" }}>·</span>
                  <span class="tabnum">{d.openTickets} open</span>
                </Show>
              </span>
              <Show when={!gated()}>
                <span
                  class={`bar ${d.load > 0.9 ? "bad" : d.load > 0.75 ? "warn" : ""}`}
                  style={sx({ height: 3 })}
                >
                  <i
                    style={{
                      width: `${Math.min(100, d.load * 100)}%`,
                      background: `hsl(${d.dept.hue} 70% 58%)`,
                    }}
                  />
                </span>
              </Show>
              <span class="meta" style={{ "font-family": "var(--mono)" }}>
                {money(d.spend)} / {money(d.cap)}
              </span>
            </button>
          );
        }}
      </For>
    </div>
  );
}
