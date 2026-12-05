import { For, Show, createMemo } from "solid-js";
import { money, moneyExact, pct } from "../../data/format";
import { con } from "../../state/store";
import { Bars, Card, Empty, StackedArea } from "../kit";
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

type DimKey = "llm" | "compute" | "external" | "seats";
const DIMS: Array<{ key: DimKey; label: string }> = [
  { key: "llm", label: "LLM" },
  { key: "compute", label: "Compute" },
  { key: "external", label: "External" },
  { key: "seats", label: "Seat hours" },
];

export function MoneyPanel() {
  const snap = () => con.snap;
  const sp = () => con.snap.spend;

  const company = () => snap().envelopes.find((e) => e.scope === "company");
  const deptEnvs = () => snap().envelopes.filter((e) => e.scope === "department");
  const deptShort = createMemo(
    () => new Map(snap().departments.map((d) => [d.dept.id, d.dept.short])),
  );

  const cap = () => company()?.capLlmUsd ?? 26000;
  const used = () => company()?.llmUsd ?? sp().period;
  const daily = () => snap().daily.slice(-14);

  const teacher = () => daily().map((d) => (d.runs ? d.usd * (d.teacherRuns / d.runs) : 0));
  const own = () => {
    const t = teacher();
    return daily().map((d, i) => Math.max(0, d.usd - (t[i] ?? 0)));
  };

  const burn = () => {
    const tail = daily().slice(-5);
    if (!tail.length) return 0;
    return tail.reduce((a, d) => a + d.usd, 0) / tail.length;
  };
  const runwayDays = () => (burn() > 0 ? Math.max(0, (cap() - used()) / burn()) : Infinity);

  // names, not [name, usd] pairs: a string keeps its row across publishes
  const modelNames = () =>
    Object.keys(sp().byModel).sort((a, b) => (sp().byModel[b] ?? 0) - (sp().byModel[a] ?? 0));
  const modelMax = () => Math.max(...Object.values(sp().byModel), 1);

  const dim = (key: DimKey): { used: number; cap: number } => {
    const envs = deptEnvs();
    const sum = (f: (e: (typeof envs)[number]) => number) => envs.reduce((a, e) => a + f(e), 0);
    switch (key) {
      case "llm":
        return { used: used(), cap: cap() };
      case "compute":
        return { used: sum((e) => e.computeUsd), cap: sum((e) => e.capComputeUsd) };
      case "external":
        return { used: sum((e) => e.externalUsd), cap: sum((e) => e.capExternalUsd) };
      case "seats":
        return { used: sum((e) => e.seatHours), cap: sum((e) => e.capSeatHours) };
    }
  };

  const loadClass = (load: number) => (load > 0.9 ? "bad" : load > 0.75 ? "warn" : "");

  return (
    <div class="mode-panel">
      <div
        style={sx({
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0,1fr))",
          gap: 10,
          flex: "none",
        })}
      >
        <Stat
          label="Period spend"
          value={money(used())}
          sub={`${pct(used() / cap())} of ${money(cap())} cap`}
          tone={used() / cap() > 0.9 ? "bad" : used() / cap() > 0.75 ? "warn" : "good"}
        />
        <Stat
          label="Today"
          value={money(sp().today)}
          sub={`${sp().runs} runs booked`}
          tone="accent"
        />
        <Stat
          label="Burn / day"
          value={money(burn())}
          sub={`runway ${Number.isFinite(runwayDays()) ? `${runwayDays().toFixed(0)}d` : "∞"}`}
        />
        <Stat
          label="Avg cost / run"
          value={sp().runs ? moneyExact(sp().period / sp().runs) : "—"}
          sub={`${pct(sp().runs ? sp().teacherRuns / sp().runs : 0)} teacher-assisted`}
        />
      </div>

      <div class="grid-2">
        <div class="col">
          <Card
            title="Daily burn"
            actions={<span class="micro">last {daily().length} days</span>}
            bodyStyle={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            <Show when={daily().length >= 2} fallback={<Empty>Not enough history yet.</Empty>}>
              <StackedArea
                series={[own(), teacher()]}
                height={104}
                colors={["var(--lime)", "var(--brass)"]}
              />
              <div class="legend">
                <span>
                  <i style={{ background: "var(--lime)" }} /> own brains {money(sp().ownUsd)}
                </span>
                <span>
                  <i style={{ background: "var(--brass)" }} /> teacher {money(sp().teacherUsd)}
                </span>
              </div>
              <Bars
                data={daily().map((d) => d.ticketsDone)}
                hue={88}
                height={34}
                labels={daily().map((d) => d.day)}
              />
              <div class="micro">tickets completed per day</div>
            </Show>
          </Card>

          <Card title="Spend by department" style={{ flex: 1 }} bodyStyle={{ padding: 8 }}>
            <table class="tbl">
              <thead>
                <tr>
                  <th>Dept</th>
                  <th class="num">Spent</th>
                  <th class="num">Cap</th>
                  <th style={sx({ width: 90 })}>Load</th>
                </tr>
              </thead>
              <tbody>
                <For each={deptEnvs()}>
                  {(e) => {
                    const load = () => (e.capLlmUsd ? e.llmUsd / e.capLlmUsd : 0);
                    return (
                      <tr>
                        <td>
                          <b>{deptShort().get(e.deptId ?? "") ?? e.name}</b>
                        </td>
                        <td class="num">{money(e.llmUsd)}</td>
                        <td class="num">{money(e.capLlmUsd)}</td>
                        <td>
                          <div class={`bar ${loadClass(load())}`}>
                            <i style={{ width: `${Math.min(100, load() * 100)}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  }}
                </For>
              </tbody>
            </table>
          </Card>
        </div>

        <div class="col">
          <Card title="Cost by model" bodyStyle={{ padding: 10 }}>
            <Show when={modelNames().length > 0} fallback={<Empty>No model calls yet.</Empty>}>
              <div style={sx({ display: "flex", flexDirection: "column", gap: 8 })}>
                <For each={modelNames()}>
                  {(name) => {
                    const usd = () => sp().byModel[name] ?? 0;
                    return (
                      <div>
                        <div class="row" style={{ padding: "0 0 3px" }}>
                          <span class="v mono truncate" style={sx({ maxWidth: 190 })}>
                            {name}
                          </span>
                          <span class="k tabnum">{moneyExact(usd())}</span>
                        </div>
                        <div class="bar">
                          <i style={{ width: `${(usd() / modelMax()) * 100}%` }} />
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>
          </Card>

          <Card title="Envelopes" style={{ flex: 1 }} bodyStyle={{ padding: 10 }}>
            <div style={sx({ display: "flex", flexDirection: "column", gap: 12 })}>
              <For each={DIMS}>
                {(d) => {
                  const v = () => dim(d.key);
                  const load = () => (v().cap ? v().used / v().cap : 0);
                  return (
                    <div>
                      <div class="row" style={{ padding: "0 0 4px" }}>
                        <span class="k">{d.label}</span>
                        <span class="v tabnum" style={sx({ fontSize: 10.5 })}>
                          {d.key === "seats"
                            ? `${v().used.toFixed(0)} / ${v().cap.toFixed(0)} h`
                            : `${money(v().used)} / ${money(v().cap)}`}
                        </span>
                      </div>
                      <div class={`bar ${loadClass(load())}`}>
                        <i style={{ width: `${Math.min(100, Math.max(2, load() * 100))}%` }} />
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
            <div class="micro" style={sx({ marginTop: 14, lineHeight: 1.5 })}>
              Envelopes cascade company → department → goal → team → ticket. A run that would breach
              any level is refused before the gateway call.
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
