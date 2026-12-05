import { For, Index, Show, createMemo } from "solid-js";
import { clockTime, moneyExact, pct } from "../../data/format";
import { con } from "../../state/store";
import { Card, Empty, Ring, Sparkline } from "../kit";
import { sx } from "../sx";

const LEVELS = [0, 1, 2, 3] as const;

/**
 * The four things the org is allowed to change about how it looks after people.
 * They are not settings a human picked at boot — every row here has been moved
 * by the company from its own lived outcomes, and can be moved again.
 */
const POLICY_ROWS = [
  {
    key: "supportAt",
    label: "Teammates step in at",
    fmt: (v: number) => `${Math.round(v * 100)}% distress`,
    note: "the threshold that was never written down",
  },
  {
    key: "leaveAt",
    label: "Leave can be asked for at",
    fmt: (v: number) => `${Math.round(v * 100)}% distress`,
    note: "signed by a head of department, not by the seat",
  },
  {
    key: "breakEvery",
    label: "Recovery cadence",
    fmt: (v: number) => `${Math.round(v / 60_000)} min`,
    note: "how long before a break is offered",
  },
  {
    key: "recoveryShare",
    label: "Wind-down after delivery",
    fmt: (v: number) => `${Math.round(v * 100)}% of the crew`,
    note: "what shipping a batch earns",
  },
] as const;

const CHECKPOINTS = [
  "G0 · shadow runs logged against a teacher",
  "G1 · held-out pass rate clears the bar",
  "G2 · assisted runs mostly without a teacher",
  "G3 · own brain, teacher only for escalations",
];

export function LearnPanel() {
  const snap = () => con.snap;

  const tasks = createMemo(() =>
    snap()
      .taskTypes.slice()
      .sort((a, b) => a.level - b.level || b.assistedRuns - a.assistedRuns),
  );
  const deptShort = createMemo(
    () => new Map(snap().departments.map((d) => [d.dept.id, d.dept.short])),
  );

  const count = (l: number) => tasks().filter((t) => t.level === l).length;
  const teacherShare = () => (snap().spend.runs ? snap().spend.teacherRuns / snap().spend.runs : 0);
  const ownShare = () => (snap().spend.runs ? snap().spend.ownRuns / snap().spend.runs : 0);

  const perDept = () =>
    snap()
      .departments.map((d) => {
        const mine = tasks().filter((t) => t.deptId === d.dept.id);
        const avg = mine.length ? mine.reduce((a, t) => a + t.level, 0) / mine.length : 0;
        return {
          id: d.dept.id,
          short: d.dept.short,
          n: mine.length,
          avg,
          mix: LEVELS.map((l) => mine.filter((t) => t.level === l).length),
        };
      })
      .filter((x) => x.n > 0)
      .sort((a, b) => b.avg - a.avg);

  return (
    <div class="mode-panel">
      <div class="grid-2">
        <Card
          title="Capability ladder"
          actions={<span class="micro">{tasks().length} task types</span>}
          bodyStyle={{ padding: 12 }}
        >
          <Show when={tasks().length > 0} fallback={<Empty>No task types registered yet.</Empty>}>
            <div class="matrix">
              <span class="micro">Task type</span>
              <For each={LEVELS}>
                {(l) => (
                  <span class="micro" style={{ "text-align": "center" }}>
                    G{l}
                  </span>
                )}
              </For>
              <For each={tasks()}>
                {(t) => (
                  <>
                    <span
                      class="truncate"
                      style={sx({ fontSize: 11 })}
                      title={`${t.label} · ${deptShort().get(t.deptId) ?? ""}`}
                    >
                      {t.label}
                      <span style={sx({ color: "var(--faint)", fontSize: 9.5 })}>
                        {" "}
                        · {deptShort().get(t.deptId)}
                      </span>
                    </span>
                    <For each={LEVELS}>
                      {(l) => (
                        <span
                          class={`cell ${t.level >= l ? `on-${l}` : ""}`}
                          title={CHECKPOINTS[l]}
                        >
                          {t.level >= l ? "✓" : "·"}
                        </span>
                      )}
                    </For>
                  </>
                )}
              </For>
            </div>
          </Show>

          <div class="legend" style={sx({ marginTop: 14 })}>
            <For each={CHECKPOINTS}>
              {(c, i) => (
                <span title={c}>
                  <i
                    class={`matrix-legend on-${i()}`}
                    style={{ background: `hsla(88,65%,${34 + i() * 12}%,0.85)` }}
                  />{" "}
                  G{i()}
                </span>
              )}
            </For>
          </div>
        </Card>

        <div class="col">
          <Card
            title="Graduation mix"
            bodyStyle={{ display: "flex", gap: 14, alignItems: "center", padding: 12 }}
          >
            <Ring value={ownShare()} size={62} label={pct(ownShare())} />
            <div style={sx({ flex: 1, minWidth: 0 })}>
              <div class="micro" style={sx({ marginBottom: 6 })}>
                runs on own brains
              </div>
              <For each={LEVELS}>
                {(l) => {
                  const share = () => (tasks().length ? count(l) / tasks().length : 0);
                  return (
                    <div style={sx({ marginBottom: 6 })}>
                      <div class="row" style={{ padding: "0 0 3px" }}>
                        <span class="k">G{l}</span>
                        <span class="v tabnum">{count(l)} tasks</span>
                      </div>
                      <div class="bar">
                        <i
                          style={{
                            width: `${Math.max(2, share() * 100)}%`,
                            background: `hsla(88,65%,${34 + l * 12}%,0.9)`,
                          }}
                        />
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </Card>

          <Card
            title="Teacher dependence"
            actions={<span class="micro">{snap().spend.teacherRuns} teacher runs</span>}
            bodyStyle={{ display: "flex", flexDirection: "column", gap: 8, padding: 12 }}
          >
            <div class="row" style={{ padding: "0" }}>
              <span class="k">Overall</span>
              <span class="v tabnum">{pct(teacherShare())}</span>
            </div>
            <div class={`bar ${teacherShare() > 0.7 ? "warn" : ""}`}>
              <i style={{ width: `${teacherShare() * 100}%`, background: "var(--brass)" }} />
            </div>
            <div class="micro" style={sx({ lineHeight: 1.5 })}>
              {pct(teacherShare())} of this period&apos;s runs still lean on a teacher model.
              Graduation is only claimed when a task type clears its held-out set — not when the
              seat simply stops asking.
            </div>
          </Card>

          <Card
            title="How the org looks after people"
            actions={
              <span class="micro">
                {snap().policy.changes} revisions · {pct(snap().policy.confidence)} confidence
              </span>
            }
            bodyStyle={{ padding: 10, display: "flex", flexDirection: "column", gap: 9 }}
          >
            <For each={POLICY_ROWS}>
              {(row) => (
                <div>
                  <div class="row" style={{ padding: "0 0 2px" }}>
                    <span class="k">{row.label}</span>
                    <span class="v tabnum">{row.fmt(snap().policy[row.key])}</span>
                  </div>
                  <div class="micro">{row.note}</div>
                </div>
              )}
            </For>
            <Show
              when={snap().policyChanges.length > 0}
              fallback={
                <div class="micro" style={sx({ lineHeight: 1.5 })}>
                  The org is still running on everything it believed on day one. It revises one rule
                  every ten minutes of company time, from what the floor actually lived through.
                </div>
              }
            >
              <div
                style={sx({
                  display: "flex",
                  flexDirection: "column",
                  gap: 7,
                  borderTop: "1px solid rgba(255,255,255,0.07)",
                  paddingTop: 8,
                })}
              >
                <span class="micro">last revisions, and why</span>
                <For each={snap().policyChanges.slice(0, 3)}>
                  {(c) => {
                    const row = () => POLICY_ROWS.find((r) => r.key === c.key);
                    return (
                      <div style={sx({ minWidth: 0 })}>
                        <div class="row" style={{ padding: "0 0 1px" }}>
                          <span class="k">{row()?.label ?? c.key}</span>
                          <span class="v tabnum">
                            {row()
                              ? `${row()!.fmt(c.from)} → ${row()!.fmt(c.to)}`
                              : `${c.from} → ${c.to}`}
                          </span>
                        </div>
                        <div
                          class="sum"
                          style={sx({ whiteSpace: "normal", lineHeight: 1.45 })}
                          title={`${clockTime(c.ts)} · ${c.reason}`}
                        >
                          {c.reason}
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>
          </Card>

          <Card title="Depth by department" style={{ flex: 1 }} bodyStyle={{ padding: 10 }}>
            <Show when={perDept().length > 0} fallback={<Empty>Nothing training yet.</Empty>}>
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Dept</th>
                    <th class="num">Tasks</th>
                    <th class="num">Avg level</th>
                    <th style={sx({ width: 70 })}>Mix</th>
                  </tr>
                </thead>
                <tbody>
                  <Index each={perDept()}>
                    {(d) => (
                      <tr>
                        <td>
                          <b>{d().short}</b>
                        </td>
                        <td class="num">{d().n}</td>
                        <td class="num">{d().avg.toFixed(1)}</td>
                        <td>
                          <Sparkline data={d().mix} width={60} height={16} color="var(--lime)" />
                        </td>
                      </tr>
                    )}
                  </Index>
                </tbody>
              </table>
            </Show>
          </Card>
        </div>
      </div>

      <Card
        title="Task economics"
        style={{ flex: "none", maxHeight: 190 }}
        bodyStyle={{ padding: 8 }}
      >
        <table class="tbl">
          <thead>
            <tr>
              <th>Task type</th>
              <th>Dept</th>
              <th class="num">Shadow</th>
              <th class="num">Held-out</th>
              <th class="num">Assisted</th>
              <th class="num">Cost / run</th>
              <th class="num">Teacher</th>
              <th>30d</th>
            </tr>
          </thead>
          <tbody>
            <For each={tasks().slice(0, 14)}>
              {(t) => (
                <tr>
                  <td>
                    <b>{t.label}</b>
                  </td>
                  <td>{deptShort().get(t.deptId)}</td>
                  <td class="num">{t.shadowRuns}</td>
                  <td class="num">{pct(t.heldOutPass)}</td>
                  <td class="num">{t.assistedRuns}</td>
                  <td class="num">{moneyExact(t.costPerRun)}</td>
                  <td class="num">{pct(t.teacherShare)}</td>
                  <td>
                    <Sparkline data={t.trend} width={64} height={16} color="var(--cyan)" />
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Card>
    </div>
  );
}
