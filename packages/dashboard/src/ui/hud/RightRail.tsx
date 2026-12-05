import { For, Show } from "solid-js";
import { pct } from "../../data/format";
import { classify, isCritical } from "../../data/approvals";
import { actions, con } from "../../state/store";
import { Bars, Card, Empty, StackedArea, Tag } from "../kit";
import { sx } from "../sx";

export function RightRail() {
  // The rail is the CEO's window on what only they can sign. Routine reserved
  // actions are not shown here because they are not theirs to sign.
  const pending = () =>
    con.snap.approvals.filter((a) => a.state === "pending" && isCritical(a)).slice(0, 3);
  const topGoals = () =>
    con.snap.goals
      .filter((g) => g.state === "active" || g.state === "at_risk")
      .sort((a, b) => a.priority - b.priority || b.progress - a.progress)
      .slice(0, 3);

  const teacher = () =>
    con.snap.daily.slice(-14).map((d) => (d.runs ? d.usd * (d.teacherRuns / d.runs) : 0));
  const own = () => {
    const t = teacher();
    return con.snap.daily.slice(-14).map((d, i) => Math.max(0, d.usd - (t[i] ?? 0)));
  };

  return (
    <div class="rail right">
      <Card
        title="Decisions"
        actions={
          <button class="btn sm ghost" onClick={() => actions.setMode("govern")}>
            All
          </button>
        }
        bodyStyle={{ padding: 10 }}
      >
        <Show
          when={pending().length > 0}
          fallback={<Empty icon="◇">Nothing critical — the org decides the rest</Empty>}
        >
          <div class="approvals">
            <For each={pending()}>
              {(a) => (
                <div class={`approval ${a.risk}`} style={{ padding: "9px 10px" }}>
                  <div class="head">
                    <Tag
                      tone={a.risk === "high" ? "alert" : a.risk === "medium" ? "amber" : "lime"}
                    >
                      {a.kind}
                    </Tag>
                    <span class="expiry">waiting</span>
                  </div>
                  <div style={sx({ fontSize: 11.5, fontWeight: 700, lineHeight: 1.3 })}>
                    {a.subject}
                  </div>
                  <div
                    class="micro truncate"
                    title={`yours because ${classify(a).why}`}
                    style={{ color: "var(--alert)" }}
                  >
                    yours because {classify(a).why}
                  </div>
                  <div class="actions">
                    <button
                      class="btn primary sm"
                      onClick={() => actions.resolveApproval(a.id, "approved")}
                    >
                      Approve
                    </button>
                    <button class="btn sm" onClick={() => actions.resolveApproval(a.id, "denied")}>
                      Deny
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </Card>

      <Card
        title="Charter"
        actions={
          <span class="micro" onClick={() => actions.setMode("work")} style={{ cursor: "pointer" }}>
            open
          </span>
        }
        bodyStyle={{ padding: 10, display: "flex", flexDirection: "column", gap: 9 }}
      >
        <Show when={topGoals().length > 0} fallback={<Empty>No active goals.</Empty>}>
          <For each={topGoals()}>
            {(g) => (
              <div onClick={() => actions.focusDept(g.leadDeptId)} style={{ cursor: "pointer" }}>
                <div
                  style={sx({ fontSize: 11.5, fontWeight: 600, lineHeight: 1.3, marginBottom: 4 })}
                >
                  {g.title}
                </div>
                <div class="bar">
                  <i
                    style={{
                      width: `${Math.min(100, g.progress * 100)}%`,
                      background: g.state === "at_risk" ? "var(--alert)" : "var(--lime)",
                    }}
                  />
                </div>
                <div class="row" style={{ padding: "3px 0 0" }}>
                  <span class="k tabnum">{pct(g.progress)}</span>
                  <Show when={g.state === "at_risk"}>
                    <Tag tone="alert">at risk</Tag>
                  </Show>
                </div>
              </div>
            )}
          </For>
        </Show>
      </Card>

      <Card
        title="Throughput"
        style={{ minHeight: 120 }}
        bodyStyle={{ padding: 10, display: "flex", flexDirection: "column", gap: 8 }}
      >
        <Bars data={con.snap.throughput} hue={88} height={40} />
        <div class="row" style={{ padding: "0" }}>
          <span class="k">runs / sim-minute</span>
          <span class="v tabnum">{con.snap.throughput.slice(-6).reduce((a, b) => a + b, 0)}</span>
        </div>
        <StackedArea
          series={[own(), teacher()]}
          height={54}
          colors={["var(--lime)", "var(--brass)"]}
        />
        <div class="legend">
          <span>
            <i style={{ background: "var(--lime)" }} /> own
          </span>
          <span>
            <i style={{ background: "var(--brass)" }} /> teacher
          </span>
        </div>
      </Card>
    </div>
  );
}
