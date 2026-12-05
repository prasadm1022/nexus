import { For, Show } from "solid-js";
import { ago, money, moneyExact, pct } from "../../data/format";
import { AFFECT_BARS, SENSES, WELFARE_LABEL, moodWord, welfare } from "../../data/affect";
import { isCritical } from "../../data/approvals";
import type { Seat, SeatStatus } from "../../data/contract";
import { actions, con } from "../../state/store";
import { KeyVal, Ring, Tag } from "../kit";
import { sx } from "../sx";

const STATUS_TONE: Record<SeatStatus, "lime" | "amber" | "alert" | "cyan"> = {
  offline: "cyan",
  idle: "cyan",
  working: "lime",
  reviewing: "lime",
  awaiting_approval: "amber",
  blocked: "alert",
};

export function Inspector() {
  const seat = () =>
    con.selectedSeatId ? con.snap.seats.find((s) => s.id === con.selectedSeatId) : undefined;
  return <Show when={seat()}>{(s) => <SeatInspector seat={s()} />}</Show>;
}

function SeatInspector(props: { seat: Seat }) {
  const seat = () => props.seat;
  const snap = () => con.snap;
  const dept = () => snap().departments.find((d) => d.dept.id === seat().deptId);
  const ticket = () => {
    const id = seat().currentTicketId;
    return id ? snap().tickets.find((t) => t.id === id) : undefined;
  };
  const project = () => {
    const t = ticket();
    return t ? snap().projects.find((p) => p.id === t.projectId) : undefined;
  };
  const goal = () => {
    const p = project();
    return p ? snap().goals.find((g) => g.id === p.goalId) : undefined;
  };
  const runs = () =>
    snap()
      .runs.filter((r) => r.seatId === seat().id)
      .slice(0, 6);
  const pendingApproval = () =>
    snap().approvals.find((a) => a.seatId === seat().id && a.state === "pending");
  const mood = () => welfare(seat().affect);

  return (
    <aside class="inspector">
      <div class="inspector-head">
        <div style={sx({ minWidth: 0 })}>
          <div style={sx({ display: "flex", alignItems: "center", gap: 7 })}>
            <span style={sx({ fontSize: 15, fontWeight: 800, letterSpacing: "0.02em" })}>
              {seat().codename}
            </span>
            <Tag tone="brass">{seat().tier}</Tag>
            <Tag tone={STATUS_TONE[seat().status]}>{seat().status.replace("_", " ")}</Tag>
          </div>
          <div class="micro" style={sx({ marginTop: 4 })}>
            {seat().roleLabel} · {dept()?.dept.short ?? seat().deptId} · {seat().brain} brain
          </div>
        </div>
        <button class="inspector-close" onClick={() => actions.selectSeat(null)} title="Close">
          ✕
        </button>
      </div>

      <div style={sx({ overflow: "auto", minHeight: 0 })}>
        <div class="section">
          <div class="micro" style={sx({ marginBottom: 6 })}>
            Now
          </div>
          <Show
            when={seat().activity}
            fallback={
              <div style={sx({ fontSize: 12, color: "var(--faint)" })}>
                Idle — no turn in flight.
              </div>
            }
          >
            <div style={sx({ fontSize: 12, lineHeight: 1.45, color: "var(--mist)" })}>
              {seat().activity}
            </div>
          </Show>
          <Show when={ticket()}>
            {(t) => (
              <div style={sx({ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 })}>
                <div class="row">
                  <span class="k">Ticket</span>
                  <span class="v truncate" style={sx({ maxWidth: 190 })} title={t().title}>
                    {t().title}
                  </span>
                </div>
                <div class="row">
                  <span class="k">State</span>
                  <span class="v">
                    <Tag
                      tone={t().state === "blocked" || t().state === "escalated" ? "alert" : "lime"}
                    >
                      {t().state.replace("_", " ")}
                    </Tag>
                  </span>
                </div>
                <div class="row">
                  <span class="k">Attempt</span>
                  <span class="v tabnum">
                    {t().attempt} · evidence {t().evidence ? "yes" : "no"}
                  </span>
                </div>
                <div class="row">
                  <span class="k">Project</span>
                  <span class="v truncate" style={sx({ maxWidth: 190 })}>
                    {project()?.title ?? "—"}
                  </span>
                </div>
                <Show when={goal()}>
                  {(g) => (
                    <div class="row">
                      <span class="k">Goal</span>
                      <span class="v truncate" style={sx({ maxWidth: 190 })} title={g().title}>
                        {g().title}
                      </span>
                    </div>
                  )}
                </Show>
              </div>
            )}
          </Show>
        </div>

        <div class="section">
          <div class="row" style={{ padding: "0 0 6px" }}>
            <span class="micro">Inner state</span>
            <span
              class="v"
              style={sx({ fontSize: 10.5, display: "flex", gap: 5, alignItems: "center" })}
            >
              <Tag tone={mood() === "steady" ? "lime" : mood() === "strained" ? "amber" : "alert"}>
                {WELFARE_LABEL[mood()]}
              </Tag>
              <span style={{ color: "var(--dim)" }}>{moodWord(seat().affect)}</span>
            </span>
          </div>
          <div style={sx({ display: "flex", flexDirection: "column", gap: 5 })}>
            <For each={AFFECT_BARS}>
              {(b) => {
                const v = () => {
                  const raw = seat().affect[b.key];
                  return b.key === "mood" ? (raw + 1) / 2 : raw;
                };
                return (
                  <div style={sx({ display: "flex", alignItems: "center", gap: 7 })}>
                    <span class="micro" style={sx({ width: 40, textAlign: "right" })}>
                      {b.label}
                    </span>
                    <div style={sx({ flex: 1 })}>
                      <div class="bar" style={sx({ minWidth: 0 })}>
                        <i
                          style={{
                            width: `${Math.min(100, Math.max(2, v() * 100))}%`,
                            background: b.tone,
                          }}
                        />
                      </div>
                    </div>
                    <span class="tabnum micro" style={sx({ width: 26, textAlign: "right" })}>
                      {Math.round(v() * 100)}
                    </span>
                  </div>
                );
              }}
            </For>
          </div>
          <div style={sx({ display: "flex", gap: 4, marginTop: 9 })}>
            <For each={SENSES}>
              {(s) => {
                const v = () => seat().sense[s.key];
                return (
                  <div
                    style={sx({ flex: 1, minWidth: 0 })}
                    title={`${s.label} · ${Math.round(v() * 100)}%`}
                  >
                    <div
                      style={sx({
                        height: 22,
                        display: "flex",
                        alignItems: "flex-end",
                        background: "rgba(255,255,255,0.05)",
                        borderRadius: 3,
                        overflow: "hidden",
                      })}
                    >
                      <div
                        style={{
                          width: "100%",
                          height: `${Math.max(8, v() * 100)}%`,
                          background:
                            v() > 0.72
                              ? "var(--alert)"
                              : v() > 0.52
                                ? "var(--amber)"
                                : "var(--cyan, #7fd7c4)",
                          transition: "height 400ms ease",
                        }}
                      />
                    </div>
                    <div
                      class="micro"
                      style={sx({ fontSize: 8, textAlign: "center", marginTop: 2 })}
                    >
                      {s.short}
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
          <Show when={seat().away}>
            <div class="micro" style={sx({ marginTop: 7, color: "#9db6ff" })}>
              Stepped away · {seat().away?.replace("_", " ")}
            </div>
          </Show>
        </div>

        <div class="section">
          <div class="micro" style={sx({ marginBottom: 8 })}>
            Scorecard
          </div>
          <div style={sx({ display: "flex", gap: 12, alignItems: "center" })}>
            <Ring value={seat().passRate} label={pct(seat().passRate)} color="var(--lime)" />
            <div style={sx({ flex: 1, minWidth: 0 })}>
              <KeyVal k="Runs" v={<span class="tabnum">{seat().runs}</span>} />
              <KeyVal
                k="Cost / run"
                v={<span class="tabnum">{moneyExact(seat().costPerRun)}</span>}
              />
              <KeyVal
                k="Violations"
                v={
                  <span
                    class="tabnum"
                    style={seat().violations ? { color: "var(--alert)" } : undefined}
                  >
                    {seat().violations}
                  </span>
                }
              />
              <KeyVal
                k="Since"
                v={<span class="tabnum">{ago(seat().since, snap().clock)} ago</span>}
              />
            </div>
          </div>
        </div>

        <Show when={pendingApproval()}>
          {(pa) => (
            <div class="section" style={{ background: "rgba(226,160,76,0.06)" }}>
              <div
                class="micro"
                style={sx({
                  color: isCritical(pa()) ? "var(--amber)" : "var(--dim)",
                  marginBottom: 6,
                })}
              >
                {isCritical(pa()) ? "Blocked on you" : "Waiting on the head"}
              </div>
              <div style={sx({ fontSize: 12, fontWeight: 700, marginBottom: 3 })}>
                {pa().subject}
              </div>
              <div style={sx({ fontSize: 11, color: "var(--dim)", lineHeight: 1.4 })}>
                {pa().detail}
              </div>
            </div>
          )}
        </Show>

        <div class="section">
          <div class="micro" style={sx({ marginBottom: 6 })}>
            Skills
          </div>
          <div style={sx({ display: "flex", flexWrap: "wrap", gap: 5 })}>
            <For each={seat().skills}>{(s) => <Tag>{s}</Tag>}</For>
          </div>
        </div>

        <div class="section">
          <div class="micro" style={sx({ marginBottom: 6 })}>
            Recent runs
          </div>
          <Show
            when={runs().length > 0}
            fallback={
              <div style={sx({ fontSize: 11, color: "var(--faint)" })}>No runs recorded yet.</div>
            }
          >
            <div class="feed">
              <For each={runs()}>
                {(r) => (
                  <div class="run" style={{ "grid-template-columns": "1fr" }}>
                    <div class="what">
                      <span class="tool">{r.tool}</span>
                      <span class="sum">{r.summary}</span>
                      <span class="cost">{money(r.usd, 2)}</span>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
      </div>

      <div
        class="section"
        style={sx({ borderTop: "1px solid var(--line)", display: "flex", gap: 6 })}
      >
        <button class="btn primary sm" onClick={() => actions.nudge(seat().id)}>
          Nudge
        </button>
        <button
          class="btn sm"
          onClick={() => actions.comfort(seat().id)}
          title="Route a calm teammate over, or send them for a break"
        >
          Support
        </button>
        <button
          class="btn sm"
          onClick={() => {
            actions.focusDept(seat().deptId);
            actions.selectSeat(null);
          }}
        >
          Focus dept
        </button>
        <span class="spacer" style={sx({ flex: 1 })} />
        <span class="micro">{seat().id}</span>
      </div>
    </aside>
  );
}
