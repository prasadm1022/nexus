import { For, Index, Show, createMemo } from "solid-js";
import { clockTime } from "../../data/format";
import { SENSES, WELFARE_LABEL, AFFECT_BARS } from "../../data/affect";
import type { PersonView } from "../../data/selectors";
import { actions, con } from "../../state/store";
import { Card, Empty, Ring, Tag } from "../kit";
import { sx } from "../sx";

function Stat(props: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div class={`kpi ${props.tone ?? ""}`}>
      <span class="label">{props.label}</span>
      <span class="value">{props.value}</span>
      <span class="sub truncate" title={props.sub}>
        {props.sub}
      </span>
    </div>
  );
}

const KIND_TONE: Record<string, "lime" | "amber" | "alert" | "cyan" | "brass"> = {
  spike: "alert",
  burnout: "alert",
  relief: "lime",
  support: "cyan",
  celebrate: "brass",
};

function MiniBar(props: { value: number; tone?: string }) {
  const cls = () => props.tone ?? (props.value > 0.75 ? "bad" : props.value > 0.5 ? "warn" : "");
  return (
    <div class={`bar ${cls()}`} style={sx({ minWidth: 46 })}>
      <i style={{ width: `${Math.min(100, Math.max(2, props.value * 100))}%` }} />
    </div>
  );
}

type Tone = "lime" | "amber" | "alert" | "cyan" | "brass";

export function PeoplePanel() {
  const snap = () => con.snap;
  const nameOf = createMemo(() => new Map(snap().seats.map((s) => [s.id, s.codename])));
  const deptShort = createMemo(
    () => new Map(snap().departments.map((d) => [d.dept.id, d.dept.short])),
  );

  const people = () => snap().people;
  const worst = () => people()[0];
  const senseAvg = () => {
    const live = snap().seats.filter((x) => x.status !== "offline");
    return SENSES.map((s) => ({
      ...s,
      value: live.length ? live.reduce((a, x) => a + x.sense[s.key], 0) / live.length : 0,
    }));
  };

  const awaySeats = () => snap().seats.filter((s) => s.away);
  const onLeave = () => awaySeats().filter((s) => s.away === "leave");

  // one feed, because gratitude and time off are the same department answering
  // the same question: how is this person, and what do they need
  const care = () =>
    [
      ...snap().rituals.map((r) => ({
        ts: r.ts,
        tone: "brass" as Tone,
        who: deptShort().get(r.deptId) ?? r.deptId,
        tag: r.kind,
        text: r.title,
        detail: r.detail,
      })),
      ...snap().leaves.map((l) => ({
        ts: l.ts,
        tone: (l.state === "declined"
          ? "alert"
          : l.state === "requested"
            ? "amber"
            : l.state === "ended"
              ? "lime"
              : "cyan") as Tone,
        who: nameOf().get(l.seatId) ?? l.seatId,
        tag: `leave ${l.state}`,
        text: l.reason,
        detail: `${l.hours}h · signed by ${l.by ?? "the department"}`,
      })),
    ]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 14);

  const morale = () => snap().morale;

  return (
    <div class="mode-panel">
      <div
        style={sx({
          display: "grid",
          gridTemplateColumns: "repeat(5, minmax(0,1fr))",
          gap: 10,
          flex: "none",
        })}
      >
        <Stat
          label="Team morale"
          value={`${Math.round(morale().avg * 100)}%`}
          sub={`${morale().away} away · ${morale().supports} hand-offs logged`}
          tone={morale().avg < 0.4 ? "bad" : morale().avg < 0.62 ? "warn" : "good"}
        />
        <Stat
          label="Average stress"
          value={`${Math.round(morale().stress * 100)}%`}
          sub={
            worst()
              ? `highest: ${worst()!.seat.codename} · ${Math.round(worst()!.need * 100)}%`
              : "no one on shift"
          }
          tone={morale().stress > 0.62 ? "bad" : morale().stress > 0.45 ? "warn" : "good"}
        />
        <Stat
          label="Frayed"
          value={`${morale().frayed}`}
          sub="burning out or spent — need a rotation"
          tone={morale().frayed ? "bad" : "good"}
        />
        <Stat
          label="Away from desk"
          value={`${awaySeats().length}`}
          sub={
            awaySeats().length
              ? `${awaySeats().length - onLeave().length} on a break · ${onLeave().length} on leave`
              : "everyone at their desk"
          }
          tone={onLeave().length ? "warn" : awaySeats().length ? "neutral" : "good"}
        />
        <Stat
          label="Delivered"
          value={`${snap().delivered}`}
          sub={`batches shipped · ${snap().rituals.length} rituals logged`}
          tone={snap().delivered ? "good" : "neutral"}
        />
      </div>

      <div class="grid-2">
        <div class="col">
          <Card
            title="Who needs you"
            actions={<span class="micro">most strained first</span>}
            style={{ flex: 1, minHeight: 0 }}
            bodyStyle={{ padding: 6, overflow: "auto" }}
          >
            <Show when={people().length > 0} fallback={<Empty>Nobody is on shift.</Empty>}>
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>State</th>
                    <th style={sx({ width: 56 })}>Stress</th>
                    <th style={sx({ width: 56 })}>Energy</th>
                    <th style={sx({ width: 56 })}>Morale</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  <For each={people().slice(0, 16)}>
                    {(p) => (
                      <tr
                        onClick={() => {
                          actions.selectSeat(p.seat.id);
                          actions.setMode("floor");
                        }}
                        style={{ cursor: "pointer" }}
                      >
                        <td>
                          <b>{p.seat.codename}</b>
                          <div class="micro">
                            {deptShort().get(p.seat.deptId) ?? p.seat.deptId} · {p.seat.roleLabel}
                          </div>
                        </td>
                        <td>
                          <Tag
                            tone={
                              p.state === "burning" || p.state === "spent"
                                ? "alert"
                                : p.state === "strained"
                                  ? "amber"
                                  : "lime"
                            }
                          >
                            {WELFARE_LABEL[p.state]}
                          </Tag>
                          <div class="micro">{p.word}</div>
                        </td>
                        <td>
                          <MiniBar value={p.seat.affect.stress} />
                        </td>
                        <td>
                          <MiniBar value={p.seat.affect.energy} />
                        </td>
                        <td>
                          <MiniBar value={p.seat.affect.morale} />
                        </td>
                        <td style={{ "text-align": "right" }}>
                          <button
                            class="btn sm ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              actions.comfort(p.seat.id);
                            }}
                            title="Route a calm teammate over, or send them for a break"
                          >
                            Support
                          </button>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>
          </Card>

          <Card
            title="Senses in the room"
            bodyStyle={{ padding: 10, display: "flex", flexDirection: "column", gap: 9 }}
          >
            <Index each={senseAvg()}>
              {(s) => (
                <div>
                  <div class="row" style={{ padding: "0 0 3px" }}>
                    <span class="k">{s().label}</span>
                    <span class="v tabnum" style={sx({ fontSize: 10.5 })}>
                      {Math.round(s().value * 100)}%
                    </span>
                  </div>
                  <div class={`bar ${s().value > 0.72 ? "bad" : s().value > 0.52 ? "warn" : ""}`}>
                    <i style={{ width: `${Math.min(100, Math.max(2, s().value * 100))}%` }} />
                  </div>
                </div>
              )}
            </Index>
            <div class="micro" style={sx({ lineHeight: 1.5 })}>
              Every seat carries five channels: what it reads, what it hears, how hard it is typing,
              how its body feels, and whether it belongs. Saturated channels leak into stress and
              morale on the next appraisal tick.
            </div>
          </Card>
        </div>

        <div class="col">
          <Card
            title="Mood log"
            actions={<span class="micro">appraisal events</span>}
            bodyStyle={{ padding: 0, overflow: "auto" }}
            style={{ minHeight: 0 }}
          >
            <Show
              when={snap().moods.length > 0}
              fallback={<Empty>No emotional beats recorded yet.</Empty>}
            >
              <div class="feed">
                <For each={snap().moods.slice(0, 22)}>
                  {(m) => (
                    <div class="run" style={{ "grid-template-columns": "42px 1fr" }}>
                      <span class="cost tabnum">{clockTime(m.ts)}</span>
                      <div style={sx({ minWidth: 0 })}>
                        <div class="row" style={sx({ padding: 0, gap: 6 })}>
                          <span class="who">{nameOf().get(m.seatId) ?? m.seatId}</span>
                          <Tag tone={KIND_TONE[m.kind] ?? "brass"}>{m.kind}</Tag>
                        </div>
                        <div class="sum truncate" title={m.label}>
                          {m.label}
                        </div>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Card>

          <Card
            title="Team support"
            style={{ flex: 1, minHeight: 0 }}
            bodyStyle={{ padding: 0, overflow: "auto" }}
          >
            <Show
              when={snap().supports.length > 0}
              fallback={<Empty icon="◇">No one has stepped in for a teammate yet.</Empty>}
            >
              <div class="feed">
                <For each={snap().supports.slice(0, 18)}>
                  {(s) => (
                    <div class="run" style={{ "grid-template-columns": "42px 1fr" }}>
                      <span class="cost tabnum">{clockTime(s.ts)}</span>
                      <div style={sx({ minWidth: 0 })}>
                        <div class="row" style={sx({ padding: 0, gap: 6 })}>
                          <span class="who">
                            {nameOf().get(s.fromSeatId) ?? s.fromSeatId} →{" "}
                            {nameOf().get(s.toSeatId) ?? s.toSeatId}
                          </span>
                          <Tag tone="cyan">{s.kind}</Tag>
                        </div>
                        <div class="sum truncate" title={s.note}>
                          {s.note}
                        </div>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Card>

          <Card
            title="Care & rituals"
            actions={<span class="micro">gratitude and time off</span>}
            style={{ flex: 1, minHeight: 0 }}
            bodyStyle={{ padding: 0, overflow: "auto" }}
          >
            <Show
              when={care().length > 0}
              fallback={<Empty icon="◇">Nothing to celebrate or sign yet.</Empty>}
            >
              <div class="feed">
                {/* derived rows are new objects each publish; Index keeps the DOM by position */}
                <Index each={care()}>
                  {(c) => (
                    <div class="run" style={{ "grid-template-columns": "42px 1fr" }}>
                      <span class="cost tabnum">{clockTime(c().ts)}</span>
                      <div style={sx({ minWidth: 0 })}>
                        <div class="row" style={sx({ padding: 0, gap: 6 })}>
                          <span class="who">{c().who}</span>
                          <Tag tone={c().tone}>{c().tag}</Tag>
                        </div>
                        <div class="sum truncate" title={c().detail}>
                          {c().text}
                        </div>
                      </div>
                    </div>
                  )}
                </Index>
              </div>
            </Show>
            <div class="micro" style={{ padding: "8px 10px", "line-height": "1.5" }}>
              A department that ships a batch stops for ten minutes and gets thanked out loud.
              Someone carrying too much asks for leave, and the head of department signs it.
            </div>
          </Card>
        </div>
      </div>

      <Card
        title="Inner state of the worst-off seat"
        actions={<Show when={worst()}>{(w) => <Tag tone="alert">{w().seat.codename}</Tag>}</Show>}
        style={{ flex: "none" }}
        bodyStyle={{ display: "flex", gap: 18, alignItems: "center" }}
      >
        <Show when={worst()} fallback={<Empty>No one to look after.</Empty>}>
          {(w) => <WorstSeat person={w()} />}
        </Show>
      </Card>
    </div>
  );
}

function WorstSeat(props: { person: PersonView }) {
  const w = () => props.person;
  return (
    <>
      <Ring
        value={1 - w().need}
        size={62}
        stroke={6}
        color={w().need > 0.6 ? "var(--alert)" : w().need > 0.4 ? "var(--amber)" : "var(--lime)"}
        label={`${Math.round((1 - w().need) * 100)}%`}
      />
      <div
        style={sx({
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0,1fr))",
          gap: "8px 20px",
          flex: 1,
        })}
      >
        <For each={AFFECT_BARS}>
          {(b) => {
            const v = () => {
              const raw = w().seat.affect[b.key];
              return b.key === "mood" ? (raw + 1) / 2 : raw;
            };
            return (
              <div>
                <div class="row" style={{ padding: "0 0 2px" }}>
                  <span class="k">{b.label}</span>
                  <span class="v tabnum" style={sx({ fontSize: 10.5 })}>
                    {Math.round(v() * 100)}%
                  </span>
                </div>
                <div class="bar">
                  <i
                    style={{
                      width: `${Math.min(100, Math.max(2, v() * 100))}%`,
                      background: b.tone,
                    }}
                  />
                </div>
              </div>
            );
          }}
        </For>
      </div>
      <div style={sx({ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" })}>
        <span class="micro">
          {w().seat.codename} · {w().word}
        </span>
        <button class="btn primary" onClick={() => actions.comfort(w().seat.id)}>
          Route support
        </button>
      </div>
    </>
  );
}
