import { For, Show, createMemo } from "solid-js";
import type { Ticket, TicketState } from "../../data/contract";
import { ago, money, pct } from "../../data/format";
import { actions, con } from "../../state/store";
import { Card, Empty, Tag } from "../kit";
import { sx } from "../sx";

const COLUMNS: Array<{ key: string; label: string; states: TicketState[] }> = [
  { key: "queued", label: "Queued", states: ["draft", "ready"] },
  { key: "flight", label: "In flight", states: ["in_progress"] },
  { key: "review", label: "In review", states: ["in_review"] },
  {
    key: "blocked",
    label: "Needs attention",
    states: ["blocked", "awaiting_approval", "rework", "escalated"],
  },
  { key: "done", label: "Done", states: ["done"] },
];

const PRIORITY = ["P0", "P1", "P2", "P3"];

export function WorkPanel() {
  const snap = () => con.snap;
  const seatName = createMemo(() => new Map(snap().seats.map((s) => [s.id, s.codename])));
  const deptShort = createMemo(
    () => new Map(snap().departments.map((d) => [d.dept.id, d.dept.short])),
  );
  const projectTitle = createMemo(() => new Map(snap().projects.map((p) => [p.id, p.title])));

  const activeGoals = () =>
    snap()
      .goals.filter((g) => g.state !== "done")
      .slice(0, 6);
  const risk = () =>
    snap()
      .tickets.filter((t) => t.state === "escalated" || t.state === "blocked")
      .slice(0, 12);

  const openTicket = (t: Ticket) => {
    if (t.assignee && seatName().has(t.assignee)) {
      actions.selectSeat(t.assignee);
      actions.setMode("floor");
    }
  };

  return (
    <div class="mode-panel">
      <div class="grid-3" style={{ flex: "none" }}>
        <For each={activeGoals()}>
          {(g) => (
            <Card
              title={deptShort().get(g.leadDeptId) ?? g.leadDeptId}
              actions={
                <Tag
                  tone={
                    g.state === "at_risk"
                      ? "alert"
                      : g.state === "awaiting_signoff"
                        ? "amber"
                        : "lime"
                  }
                >
                  {g.state.replace("_", " ")}
                </Tag>
              }
              bodyStyle={{ display: "flex", flexDirection: "column", gap: 6 }}
            >
              <div style={sx({ fontSize: 12, fontWeight: 700, lineHeight: 1.35, minHeight: 32 })}>
                {g.title}
              </div>
              <div class="bar">
                <i
                  style={{
                    width: `${Math.min(100, g.progress * 100)}%`,
                    background: `hsl(${g.priority === 0 ? 4 : 88} 70% 55%)`,
                  }}
                />
              </div>
              <div class="row" style={{ padding: "0" }}>
                <span class="k tabnum">{pct(g.progress)} shipped</span>
                <span class="v tabnum" style={sx({ fontSize: 10.5 })}>
                  {money(g.spentUsd)} / {money(g.budgetUsd)}
                </span>
              </div>
            </Card>
          )}
        </For>
      </div>

      <div class="grid-2">
        <Card
          title="Ticket board"
          actions={
            <span class="micro">
              {snap().tickets.filter((t) => t.state !== "done").length} open
            </span>
          }
          bodyStyle={{ display: "flex", gap: 10, padding: 10 }}
        >
          <div class="board">
            <For each={COLUMNS}>
              {(col) => {
                const tickets = () =>
                  snap()
                    .tickets.filter((t) => col.states.includes(t.state))
                    .slice(0, 40);
                return (
                  <div class="col" style={sx({ minHeight: 0 })}>
                    <div class="col-head">
                      {col.label}
                      <span class="n">{tickets().length}</span>
                    </div>
                    <div style={sx({ overflow: "auto", minHeight: 0, paddingRight: 2 })}>
                      <Show when={tickets().length === 0}>
                        <div class="empty" style={sx({ padding: 12 })}>
                          —
                        </div>
                      </Show>
                      <For each={tickets()}>
                        {(t) => (
                          <div
                            class={`ticket ${t.state}`}
                            onClick={() => openTicket(t)}
                            style={{ cursor: t.assignee ? "pointer" : "default" }}
                          >
                            <div class="title">{t.title}</div>
                            <div class="meta">
                              <span>{PRIORITY[t.priority]}</span>
                              <span>·</span>
                              <span class="truncate">{deptShort().get(t.deptId)}</span>
                              <span style={{ "margin-left": "auto" }}>
                                {t.assignee ? (seatName().get(t.assignee) ?? "—") : "unassigned"}
                              </span>
                            </div>
                            <div class="meta">
                              <span class="truncate" style={sx({ maxWidth: 120 })}>
                                {projectTitle().get(t.projectId) ?? "—"}
                              </span>
                              <span style={{ "margin-left": "auto" }} class="tabnum">
                                {money(t.costUsd, 2)}
                              </span>
                            </div>
                            <Show when={t.attempt > 0}>
                              <div class="meta">
                                <span
                                  style={{
                                    color: t.attempt > 1 ? "var(--alert)" : "var(--faint)",
                                  }}
                                >
                                  attempt {t.attempt}
                                </span>
                                <span style={{ "margin-left": "auto" }}>
                                  {ago(t.updatedAt, snap().clock)}
                                </span>
                              </div>
                            </Show>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Card>

        <div class="col">
          <Card title="Projects" bodyStyle={{ padding: 10 }}>
            <Show when={snap().projects.length > 0} fallback={<Empty>No projects yet.</Empty>}>
              <div style={sx({ display: "flex", flexDirection: "column", gap: 9 })}>
                <For each={snap().projects.slice(0, 10)}>
                  {(p) => (
                    <div>
                      <div class="row" style={{ padding: "0 0 4px" }}>
                        <span
                          class="v truncate"
                          style={sx({ fontSize: 11.5, maxWidth: 180 })}
                          title={p.title}
                        >
                          {p.title}
                        </span>
                        <span class="k tabnum">
                          {deptShort().get(p.deptId)} · {pct(p.progress)}
                        </span>
                      </div>
                      <div class="bar">
                        <i
                          style={{
                            width: `${Math.min(100, p.progress * 100)}%`,
                            background: `hsl(${p.hue} 68% 56%)`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Card>

          <Card title="Needs attention" style={{ flex: 1 }} bodyStyle={{ padding: 10 }}>
            <Show
              when={risk().length > 0}
              fallback={<Empty icon="✓">Nothing blocked or escalated.</Empty>}
            >
              <div style={sx({ display: "flex", flexDirection: "column", gap: 6 })}>
                <For each={risk()}>
                  {(t) => (
                    <div class="row" style={{ padding: "5px 0" }}>
                      <span
                        class="v truncate"
                        style={sx({ fontSize: 11.5, maxWidth: 190 })}
                        title={t.title}
                      >
                        {t.title}
                      </span>
                      <Tag tone={t.state === "escalated" ? "alert" : "amber"}>
                        {t.state.replace("_", " ")}
                      </Tag>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Card>
        </div>
      </div>
    </div>
  );
}
