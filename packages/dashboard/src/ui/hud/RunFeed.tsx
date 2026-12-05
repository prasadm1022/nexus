import { For, Show, createMemo } from "solid-js";
import { moneyExact, ago } from "../../data/format";
import { con } from "../../state/store";
import { Card, Empty } from "../kit";
import { sx } from "../sx";

const GLYPH: Record<string, { g: string; color: string }> = {
  ok: { g: "✓", color: "var(--lime)" },
  rework: { g: "↻", color: "var(--amber)" },
  fail: { g: "✕", color: "var(--alert)" },
};

export function RunFeed() {
  const runs = () => con.snap.runs.slice(0, 40);
  const seatName = createMemo(() => new Map(con.snap.seats.map((s) => [s.id, s.codename])));
  const projName = createMemo(() => new Map(con.snap.projects.map((p) => [p.id, p.title])));
  const ticketProj = createMemo(() => new Map(con.snap.tickets.map((t) => [t.id, t.projectId])));

  return (
    <Card
      title="Live runs"
      actions={<span class="micro">{con.snap.spend.runs} total</span>}
      style={{ minHeight: 150 }}
    >
      <Show
        when={runs().length > 0}
        fallback={<Empty icon="◎">Waiting for the first heartbeat…</Empty>}
      >
        <div class="feed">
          <For each={runs()}>
            {(r) => {
              const gl = () => GLYPH[r.outcome] ?? GLYPH.ok!;
              const projId = () => ticketProj().get(r.ticketId);
              return (
                <div class="run">
                  <span class="glyph" style={{ color: gl().color }}>
                    {gl().g}
                  </span>
                  <div style={sx({ minWidth: 0 })}>
                    <div class="who">
                      <span class="truncate">{seatName().get(r.seatId) ?? "agent"}</span>
                      <span class="proj truncate">
                        {projId() ? projName().get(projId()!) : "—"}
                      </span>
                      <span class="cost">{moneyExact(r.usd)}</span>
                    </div>
                    <div class="what">
                      <span class="tool">{r.tool}</span>
                      <span class="sum">{r.summary}</span>
                      <span class="cost" style={{ color: "var(--faint)" }}>
                        {ago(r.ts, con.snap.clock)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </Card>
  );
}
