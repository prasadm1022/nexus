import { For, Show, createMemo } from "solid-js";
import { clockSeconds, clockTime, moneyExact } from "../../data/format";
import { CEO_ACTOR, DELEGATION_RULES, classify, isCritical } from "../../data/approvals";
import type { Approval } from "../../data/contract";
import { actions, con } from "../../state/store";
import { Card, Empty, Tag } from "../kit";
import { sx } from "../sx";

const TONE: Record<Approval["risk"], "alert" | "amber" | "lime"> = {
  high: "alert",
  medium: "amber",
  low: "lime",
};

const AUTHORITY: Array<[string, string, string]> = [
  ["CEO", "You", "Only what cannot be undone: deletions, live exposure, $1,000+, live keys."],
  ["A3", "Dept head", "Signs every other reserved action inside its own envelope, on the record."],
  ["A2", "Team lead", "Ticket scope, tool allowlist, review sign-off."],
  ["A1", "Specialist", "Own ticket steps against an issued contract."],
  ["A0", "Shadow", "Read-only drafts. Cannot spend or call tools."],
];

export function GovernPanel() {
  const snap = () => con.snap;
  const killSwitch = () => con.snap.killSwitch;

  // Only critical cards belong here. Everything else was signed by the head of
  // the department that owns the envelope, and lives in the resolved list below.
  const pending = () => snap().approvals.filter((a) => a.state === "pending" && isCritical(a));
  const shown = () => pending().slice(0, 5);
  const hidden = () => pending().length - shown().length;
  const settled = () =>
    snap()
      .approvals.filter((a) => a.state !== "pending")
      .slice(0, 6);
  const signoffs = () => snap().goals.filter((g) => g.state === "awaiting_signoff");
  const seatName = createMemo(() => new Map(snap().seats.map((s) => [s.id, s.codename])));

  return (
    <div class="mode-panel">
      <div class="grid-2">
        <Card
          title="Decision queue"
          actions={
            <span class="micro">
              {pending().length ? `${pending().length} critical` : "nothing critical"}
            </span>
          }
          bodyStyle={{ padding: 10 }}
        >
          <Show
            when={pending().length > 0}
            fallback={
              <Empty icon="◇">
                Nothing critical is waiting. {snap().approvalsAuto} decision
                {snap().approvalsAuto === 1 ? "" : "s"} were signed by department heads instead.
              </Empty>
            }
          >
            <div class="approvals">
              <For each={shown()}>
                {(a) => (
                  <div class={`approval ${a.risk}`}>
                    <div class="head">
                      <Tag tone={TONE[a.risk]}>{a.kind}</Tag>
                      <span class="subject truncate">{a.subject}</span>
                      <span class="expiry">waiting since {clockTime(a.createdAt)}</span>
                    </div>
                    <div class="detail">{a.detail}</div>
                    <div class="micro" style={{ color: "var(--alert)", margin: "4px 0 2px" }}>
                      yours because {classify(a).why}
                    </div>
                    <div class="micro">
                      requested by {seatName().get(a.seatId) ?? "agent"} · restated from{" "}
                      {a.restatedFrom}
                    </div>
                    <div class="actions">
                      <button
                        class="btn primary sm"
                        onClick={() => actions.resolveApproval(a.id, "approved")}
                      >
                        Approve
                      </button>
                      <button
                        class="btn danger sm"
                        onClick={() => actions.resolveApproval(a.id, "denied")}
                      >
                        Deny
                      </button>
                      <Show when={a.usd !== undefined}>
                        <span
                          class="micro"
                          style={{ "margin-left": "auto", "font-family": "var(--mono)" }}
                        >
                          {moneyExact(a.usd ?? 0)}
                        </span>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
              <Show when={hidden() > 0}>
                <div class="micro" style={{ padding: "6px 2px 0" }}>
                  {hidden()} more critical card{hidden() === 1 ? "" : "s"} behind these
                </div>
              </Show>
            </div>
          </Show>

          <Show when={signoffs().length > 0}>
            <div class="micro" style={{ margin: "14px 0 6px" }}>
              Goals being signed off
            </div>
            <div style={sx({ display: "flex", flexDirection: "column", gap: 6 })}>
              <For each={signoffs()}>
                {(g) => (
                  <div class="row" style={{ padding: "5px 0" }}>
                    <span class="v truncate" style={sx({ fontSize: 11.5 })}>
                      {g.title}
                    </span>
                    <Tag tone="amber">head signing it</Tag>
                  </div>
                )}
              </For>
            </div>
          </Show>

          <Show when={settled().length > 0}>
            <div class="micro" style={{ margin: "16px 0 6px" }}>
              Recently resolved
            </div>
            <div style={sx({ display: "flex", flexDirection: "column", gap: 6 })}>
              <For each={settled()}>
                {(a) => (
                  <div style={sx({ minWidth: 0, padding: "3px 0" })}>
                    <div class="row" style={{ padding: "0" }}>
                      <span class="v truncate" style={sx({ fontSize: 11.5, maxWidth: 260 })}>
                        {a.subject}
                      </span>
                      <Tag
                        tone={
                          a.state === "approved" ? "lime" : a.state === "denied" ? "alert" : "cyan"
                        }
                      >
                        {a.state}
                      </Tag>
                    </div>
                    <div class="micro truncate" title={a.decision ?? undefined}>
                      {a.decidedBy === CEO_ACTOR ? "by you" : `by ${a.decidedBy ?? "the org"}`}
                      {a.decision ? ` · ${a.decision}` : ""}
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </Card>

        <div class="col">
          <Card
            title="Delegated to the org"
            actions={<Tag tone="lime">{snap().approvalsAuto} decided</Tag>}
            bodyStyle={{ display: "flex", flexDirection: "column", gap: 7, padding: 10 }}
          >
            <div style={sx({ fontSize: 11.5, color: "var(--dim)", lineHeight: 1.45 })}>
              A head signs anything reserved that stays inside its own envelope, and the audit chain
              records their name. Only four things come to you:
            </div>
            <For each={DELEGATION_RULES}>
              {([label, detail]) => (
                <div class="row" style={sx({ padding: "1px 0", alignItems: "flex-start" })}>
                  <span class="k" style={sx({ textTransform: "uppercase", letterSpacing: 0.4 })}>
                    {label}
                  </span>
                  <span
                    class="v"
                    style={sx({
                      fontSize: 10.5,
                      fontWeight: 500,
                      color: "var(--dim)",
                      maxWidth: 200,
                      textAlign: "right",
                      whiteSpace: "normal",
                      lineHeight: 1.35,
                    })}
                  >
                    {detail}
                  </span>
                </div>
              )}
            </For>
          </Card>

          <Card
            title="Kill switch"
            actions={
              <Tag tone={killSwitch() ? "alert" : "cyan"}>{killSwitch() ? "tripped" : "armed"}</Tag>
            }
            bodyStyle={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            <div style={sx({ fontSize: 11.5, color: "var(--dim)", lineHeight: 1.45 })}>
              Halting stops every seat, revokes in-flight tool calls and freezes all envelopes.
              Critical cards keep their place in the queue until you clear it.
            </div>
            <Show
              when={killSwitch()}
              fallback={
                <button class="btn danger" onClick={() => actions.tripKillSwitch()}>
                  Trip kill switch
                </button>
              }
            >
              <button class="btn primary" onClick={() => actions.resetKillSwitch()}>
                Clear halt and resume
              </button>
            </Show>
          </Card>

          <Card title="Authority ladder" bodyStyle={{ padding: 8 }}>
            <table class="tbl">
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Holder</th>
                  <th>Scope</th>
                </tr>
              </thead>
              <tbody>
                <For each={AUTHORITY}>
                  {([lvl, who, scope]) => (
                    <tr>
                      <td>
                        <b>{lvl}</b>
                      </td>
                      <td>{who}</td>
                      <td style={sx({ fontSize: 10.5 })}>{scope}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Card>

          <Card
            title="Audit chain"
            style={{ flex: 1 }}
            actions={<span class="micro">{snap().audit.length} entries</span>}
            bodyStyle={{ padding: "6px 10px" }}
          >
            <Show when={snap().audit.length > 0} fallback={<Empty>Chain starts at boot.</Empty>}>
              <For each={snap().audit.slice(0, 40)}>
                {(a) => (
                  <div class="audit-row">
                    <span>{a.seq}</span>
                    <span>{clockSeconds(a.ts)}</span>
                    <span class="truncate">
                      {a.actor} · {a.action}
                    </span>
                    <span class="hash">{a.hash.slice(0, 8)}</span>
                  </div>
                )}
              </For>
            </Show>
          </Card>
        </div>
      </div>
    </div>
  );
}
