import type {
  CompanyBoot,
  ControllableSource,
  EventSource as EventSourceKind,
  TraceEvent,
} from "../contract";
import { csrfHeader } from "../api";

/**
 * VaultSource — the real Nexus runtime adapter.
 *
 * The console never talks to tables, ORM models or webhooks directly. It only
 * consumes an append-only `TraceEvent` stream, exactly like the simulator does.
 * That is the whole integration surface: if the vault can emit these events,
 * this dashboard is live; nothing in `scene/`, `ui/` or `state/` changes.
 *
 * ------------------------------------------------------------------
 * Wire protocol (what the Nexus side must expose)
 * ------------------------------------------------------------------
 *
 *   GET  {baseUrl}{snapshotPath}          → CompanyBoot
 *        Returns either a full `company.boot` event
 *        (`{"t":"company.boot","id":..,"ts":..,"source":"vault", ...}`)
 *        or the bare payload (departments/seats/goals/projects/tickets/
 *        envelopes/taskTypes/daily). Bare payloads are wrapped for you.
 *
 *   GET  {baseUrl}{streamPath}            → text/event-stream
 *        `data:` is one JSON `TraceEvent` per line.
 *        `id:` should be the monotonic cursor; EventSource replays it via the
 *        `Last-Event-ID` request header after a reconnect, so do not re-emit
 *        history the client already acknowledged.
 *
 *   GET  {baseUrl}{eventsPath}?after={cursor}  → { events: TraceEvent[], cursor }
 *        Polling fallback for runtimes that cannot hold open a response
 *        (a CLI writing to disk, a serverless function, CI). Same events, same
 *        order, batched. Used automatically if EventSource fails.
 *
 * ------------------------------------------------------------------
 * Operator channel (optional but wired here)
 * ------------------------------------------------------------------
 *   POST {baseUrl}{operatorPath}/pause     { paused }
 *   POST {baseUrl}{operatorPath}/speed     { speed }
 *   POST {baseUrl}{operatorPath}/nudge     { seatId }
 *   POST {baseUrl}{operatorPath}/comfort   { seatId }
 *   POST {baseUrl}{operatorPath}/approval  { approvalId, state }
 *   POST {baseUrl}{operatorPath}/halt      {}
 *        Every one of these must end up as a normal event on the stream —
 *        the console treats its own actions as data, never as local state.
 *
 * ------------------------------------------------------------------
 * Mapping hints for the vault runtime
 * ------------------------------------------------------------------
 *   org_* rows                → `company.boot` once, then `seat.status` deltas
 *   work_ticket transitions   → `ticket.created` / `ticket.state` / `ticket.assign`
 *   turn log                  → `turn.start`, `turn.step`, `tool.use`
 *   gateway usage record      → `run.completed` + `envelope.spend`
 *   approval table            → `approval.created` / `approval.resolved`
 *   goal projection           → `goal.progress`
 *   agent affect ledger       → `seat.affect` (mood/stress/energy/focus/anger/morale)
 *   peer help + rotations     → `support` (cover / review / coach / break)
 *   box telemetry             → `host.metrics` (cpu, mem, gpu, disk, net)
 *
 * Timestamps are epoch milliseconds on the vault's clock. `world.clock` is set
 * from the boot event and only ever advanced by incoming events, so a replay of
 * last week's trace animates exactly like the live one.
 */

export interface VaultConfig {
  baseUrl: string;
  token?: string;
  streamPath?: string;
  snapshotPath?: string;
  eventsPath?: string;
  operatorPath?: string;
  /** polling cadence when the stream is unavailable */
  pollMs?: number;
  /** how often to retry a dead stream before falling back to polling */
  retryMs?: number;
  source?: EventSourceKind;
}

const KNOWN = new Set<string>([
  "company.boot",
  "seat.status",
  "ticket.created",
  "ticket.state",
  "ticket.assign",
  "turn.start",
  "turn.step",
  "tool.use",
  "run.completed",
  "handoff",
  "envelope.spend",
  "approval.created",
  "approval.resolved",
  "goal.progress",
  "seat.affect",
  "support",
  "ritual",
  "leave",
  "policy",
  "host.metrics",
  "fx",
]);

function isEvent(raw: unknown): raw is TraceEvent {
  if (!raw || typeof raw !== "object") return false;
  const t = (raw as { t?: unknown }).t;
  return typeof t === "string" && KNOWN.has(t);
}

function bootFrom(payload: unknown, source: EventSourceKind): TraceEvent | null {
  if (!payload || typeof payload !== "object") return null;
  if (isEvent(payload)) return payload.t === "company.boot" ? payload : null;
  const body = payload as Partial<Omit<CompanyBoot, "id" | "ts" | "source" | "t">>;
  if (!Array.isArray(body.seats) || !Array.isArray(body.departments)) return null;
  // A runtime that has not done any work yet is still a booted company: empty
  // collections are normal, and a missing one must not crash the reducer.
  return {
    departments: body.departments,
    seats: body.seats,
    goals: body.goals ?? [],
    projects: body.projects ?? [],
    tickets: body.tickets ?? [],
    envelopes: body.envelopes ?? [],
    taskTypes: body.taskTypes ?? [],
    daily: body.daily ?? [],
    ...(body.policy ? { policy: body.policy } : {}),
    t: "company.boot",
    id: `boot_${body.seats.length}`,
    ts: Number((payload as { ts?: number }).ts) || Date.now(),
    source,
  };
}

export class VaultSource implements ControllableSource {
  readonly kind: EventSourceKind;
  readonly label: string;
  /** reality at its own pace: there is no playback rate to offer */
  readonly live = true;

  private cfg: Required<Omit<VaultConfig, "token" | "source">> & { token?: string };
  private listeners = new Set<(e: TraceEvent) => void>();

  private es: EventSource | null = null;
  private poller: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;

  private cursor = 0;
  private failures = 0;

  constructor(config: VaultConfig) {
    this.kind = config.source ?? "vault";
    const base = config.baseUrl.replace(/\/$/, "");
    this.cfg = {
      baseUrl: base,
      token: config.token,
      streamPath: config.streamPath ?? "/v1/trace/stream",
      snapshotPath: config.snapshotPath ?? "/v1/trace/snapshot",
      eventsPath: config.eventsPath ?? "/v1/trace/events",
      operatorPath: config.operatorPath ?? "/v1/operator",
      pollMs: config.pollMs ?? 1200,
      retryMs: config.retryMs ?? 4000,
    };
    this.label = `vault · ${base ? base.replace(/^https?:\/\//, "") : "this machine"}`;
  }

  /* ------------------------------------------------------------------ *
   * TraceSource
   * ------------------------------------------------------------------ */

  subscribe(fn: (e: TraceEvent) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.bootstrap();
  }

  stop(): void {
    this.stopped = true;
    this.es?.close();
    this.es = null;
    if (this.poller) clearInterval(this.poller);
    if (this.retry) clearTimeout(this.retry);
    this.poller = null;
    this.retry = null;
  }

  /* ------------------------------------------------------------------ *
   * Operator channel
   * ------------------------------------------------------------------ */

  /**
   * A live company runs at the speed it runs at and cannot be paused from a
   * dashboard. Neither control is drawn, and a stray call must never reach the
   * runtime, so both are deliberately inert. HALT is the one operator action
   * that stops real work, and it stays.
   */
  setSpeed(): void {
    /* not applicable to a live stream */
  }

  getSpeed(): number {
    return 1;
  }

  setPaused(): void {
    /* not applicable to a live stream */
  }

  isPaused(): boolean {
    return false;
  }

  nudge(seatId: string): void {
    void this.command("nudge", { seatId });
  }

  comfort(seatId: string): void {
    void this.command("comfort", { seatId });
  }

  resign(approvalId: string, state: "approved" | "denied"): void {
    void this.command("approval", { approvalId, state });
  }

  killSwitch(): void {
    // the one hard stop: the runtime is told to halt, nothing else
    void this.command("halt", {});
  }

  /* ------------------------------------------------------------------ *
   * Internals
   * ------------------------------------------------------------------ */

  private emit(e: TraceEvent): void {
    for (const fn of this.listeners) fn(e);
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { Accept: "application/json" };
    if (this.cfg.token) h.Authorization = `Bearer ${this.cfg.token}`;
    return h;
  }

  private async command(action: string, body: unknown): Promise<void> {
    try {
      await fetch(`${this.cfg.baseUrl}${this.cfg.operatorPath}/${action}`, {
        method: "POST",
        headers: {
          ...this.headers(),
          // Same origin means `nexus dashboard`, which wants its CSRF token on every change.
          ...(this.cfg.baseUrl === "" ? await csrfHeader() : {}),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch {
      // The operator channel is best-effort: a dropped command must never
      // corrupt local state, because local state is only ever derived from
      // events. The UI will simply not see the change.
    }
  }

  private async bootstrap(): Promise<void> {
    try {
      const res = await fetch(`${this.cfg.baseUrl}${this.cfg.snapshotPath}`, {
        headers: this.headers(),
      });
      if (!res.ok) throw new Error(`snapshot ${res.status}`);
      const boot = bootFrom(await res.json(), this.kind);
      if (!boot) throw new Error("snapshot was not a company.boot payload");
      this.emit(boot);
      this.cursor = Math.max(this.cursor, boot.ts);
    } catch (err) {
      // No snapshot means no world to animate. Report and retry rather than
      // showing a fake company.
      this.failures += 1;
      console.warn("[nexus] vault snapshot unavailable:", err);
      this.scheduleRetry();
      return;
    }
    this.failures = 0;
    this.openStream();
  }

  private openStream(): void {
    if (this.stopped) return;
    if (typeof EventSource === "undefined") {
      this.startPolling();
      return;
    }
    const url = `${this.cfg.baseUrl}${this.cfg.streamPath}?after=${this.cursor}`;
    const es = new EventSource(url);
    this.es = es;

    es.onmessage = (msg) => {
      const raw = safeParse(msg.data);
      if (isEvent(raw)) {
        this.emit(raw);
        if (typeof raw.ts === "number") this.cursor = Math.max(this.cursor, raw.ts);
      }
      if (msg.lastEventId) {
        const n = Number(msg.lastEventId);
        if (Number.isFinite(n)) this.cursor = Math.max(this.cursor, n);
      }
      this.failures = 0;
    };

    es.onerror = () => {
      es.close();
      this.es = null;
      this.failures += 1;
      // Two strikes: the runtime probably cannot stream. Poll instead.
      if (this.failures >= 2) this.startPolling();
      else this.scheduleRetry();
    };
  }

  private startPolling(): void {
    if (this.stopped || this.poller) return;
    const tick = async () => {
      try {
        const res = await fetch(`${this.cfg.baseUrl}${this.cfg.eventsPath}?after=${this.cursor}`, {
          headers: this.headers(),
        });
        if (!res.ok) return;
        const body = (await res.json()) as { events?: unknown[]; cursor?: number };
        for (const raw of body.events ?? []) {
          if (isEvent(raw)) {
            this.emit(raw);
            if (typeof raw.ts === "number") this.cursor = Math.max(this.cursor, raw.ts);
          }
        }
        if (typeof body.cursor === "number") this.cursor = Math.max(this.cursor, body.cursor);
      } catch {
        // transient; the next tick will try again
      }
    };
    void tick();
    this.poller = setInterval(tick, this.cfg.pollMs);
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.bootstrap();
    }, this.cfg.retryMs);
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
