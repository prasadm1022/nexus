import { APPROVAL_TEMPLATES, TICKET_TEMPLATES, modelFor } from "../data/casting";
import { CEO_ACTOR, classify } from "../data/approvals";
import { POLICY_BOUNDS } from "../data/contract";
import type {
  Affect,
  Approval,
  Away,
  PolicyKey,
  ReservedClass,
  Seat,
  SenseLoad,
  Ticket,
  TraceEvent,
} from "../data/contract";
import {
  clamp01,
  clampUnit,
  distress,
  welfare,
  type AffectKey,
  type SenseKey,
} from "../data/affect";
import { buildBootstrap } from "./bootstrap";
import { createRng, type Rng } from "./rng";
import { seatsOf, type World } from "./world";

type Phase = "run" | "await" | "review";

type DriftAcc = Record<AffectKey | SenseKey, number>;

const AFFECT_KEYS: AffectKey[] = ["mood", "stress", "energy", "focus", "anger", "morale"];
const SENSE_KEYS: SenseKey[] = ["sight", "hearing", "touch", "interoception", "social"];

/**
 * One minute of company time is 60_000 clock-ms, which is one *real* second at 1x.
 * Every human timescale in this file is written in MIN for that reason: a break
 * lasts minutes of a person's life, not milliseconds of a tick.
 */
const MIN = 60_000;

function emptyDrift(): DriftAcc {
  return {
    mood: 0,
    stress: 0,
    energy: 0,
    focus: 0,
    anger: 0,
    morale: 0,
    sight: 0,
    hearing: 0,
    touch: 0,
    interoception: 0,
    social: 0,
  };
}

interface Act {
  phase: Phase;
  ticketId: string;
  stepIdx: number;
  steps: string[];
  tool: string;
  icon: string;
  nextAt: number;
  approvalId?: string;
  reviewed?: number;
}

const TOOL_TARGETS = [
  "work/lease.ts",
  "gateway/tokens.ts",
  "vault/env.ts",
  "console/board.tsx",
  "sops/dev.yaml",
  "skills/lease-renewal/SKILL.md",
  "ledger/close.tsv",
  "audit/chain.jsonl",
  "evals/heldout.jsonl",
  "docs/charter.md",
];

const RESERVED_BY_DEPT: Record<
  string,
  Array<{ tool: string; target: string; cls: ReservedClass }>
> = {
  dev: [
    { tool: "git push", target: "origin main", cls: "deploy" },
    { tool: "npm publish", target: "@nexus/console", cls: "publish" },
  ],
  ops: [{ tool: "aws ecs", target: "update-service prod", cls: "deploy" }],
  finance: [
    { tool: "stripe", target: "transfer 1,240.00", cls: "money" },
    { tool: "aws", target: "run-instances 8xL40S", cls: "money" },
  ],
  security: [{ tool: "vaultd", target: "rotate-key stripe-read", cls: "credential" }],
  trading: [{ tool: "broker", target: "place_order paper", cls: "trade" }],
  data: [{ tool: "psql", target: "DROP TABLE events_old", cls: "destructive" }],
  marketing: [{ tool: "smtp", target: "bulk send 12,400", cls: "publish" }],
  legal: [{ tool: "policy", target: "sign channel policy", cls: "publish" }],
  rnd: [{ tool: "aws", target: "provision gpu-runner", cls: "money" }],
  hr: [{ tool: "org", target: "retire seat Cerberus", cls: "credential" }],
  qa: [{ tool: "vaultd", target: "attest chain", cls: "credential" }],
  exec: [{ tool: "org", target: "raise envelope R&D +18%", cls: "money" }],
};

/**
 * Deterministic company simulation. Emits the exact same event stream the real
 * `vault` adapter will emit, so the console cannot tell them apart except by the
 * `source` field on each event.
 */
export class SimSource {
  readonly kind = "sim" as const;
  readonly label = "simulated feed · 1s = 1min";
  /** the sim owns the clock, so it may run it faster */
  readonly live = false;

  private world: World;
  private rng: Rng;
  private listeners = new Set<(e: TraceEvent) => void>();
  private acts = new Map<string, Act>();
  private cooldown = new Map<string, number>();
  /**
   * Routine reserved actions waiting on a department head, due at the given
   * company time. Critical cards are deliberately absent: nothing here decides
   * one of those, because the whole point of the line is that the CEO does.
   */
  private delegated = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastReal = 0;
  private speed = 1;
  private paused = false;
  private seq = 0;
  private approvalClock = 0;

  /** accumulated emotional drift, flushed as one event per seat every few ticks */
  private drift = new Map<string, DriftAcc>();
  private driftAt = 0;
  private welfareAt = 0;
  private awayUntil = new Map<string, number>();
  private lastBreak = new Map<string, number>();
  private lastSupport = new Map<string, number>();
  /** sign-off is a scarce human act — the floor cannot ask for one every few seconds */
  private lastApprovalAt = 0;

  /**
   * A department delivers in batches, the way a real team does. When the last
   * ticket of the batch clears review the company stops and says thank you —
   * that ritual is the point where gratitude becomes a mood spike and a cost
   * line rather than a nice sentence in a charter.
   */
  private batch = new Map<string, { target: number; remaining: number }>();
  /** a department that just delivered is left alone for a while */
  private windDown = new Map<string, number>();
  /** deliveries are a company event, not a per-ticket ticker */
  private lastDelivery = new Map<string, number>();
  private lastLeave = new Map<string, number>();
  /** how long each leave was signed for, so the return can restate it */
  private leaveHours = new Map<string, number>();
  /** what the floor lived through since the last policy review */
  private window = { start: 0, burnouts: 0, supports: 0, deliveries: 0, leaves: 0 };
  private nextPolicyAt = 0;
  /** when a seat last came apart — the counterweight to caution */
  private calmSince = 0;
  /**
   * The revision currently on trial. A policy is a hypothesis, and a hypothesis
   * needs company time before it can be judged: without this the org tightened
   * the wind-down on a stressful window and loosened it again ten minutes later
   * on a calm one, so the panel showed a knob vibrating instead of a company
   * learning. One knob, given an hour, then the verdict.
   */
  private trial: { key: PolicyKey; dir: 1 | -1; at: number } | null = null;
  /** when each goal first showed up finished, so the head can actually read it */
  private goalWaiting = new Map<string, number>();
  private goalCheckAt = 0;

  constructor(world: World, seed = 7) {
    this.world = world;
    this.rng = createRng(seed);
  }

  subscribe(fn: (e: TraceEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private nid(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq.toString(36)}`;
  }

  private emit(event: TraceEvent): void {
    // listeners (the store) apply the event to the world synchronously, so the
    // simulation can read fresh state immediately after emitting
    for (const fn of this.listeners) fn(event);
  }

  start(): void {
    if (this.timer) return;
    const boot = buildBootstrap(20261201);
    this.emit(boot);
    // the boot event has been reduced by now, so the departments exist
    this.window.start = this.world.clock;
    this.calmSince = this.world.clock;
    this.nextPolicyAt = this.world.clock + 10 * MIN;
    for (const deptId of this.world.deptOrder) this.plan(deptId);
    this.seedApprovals(3);
    this.lastReal = performance.now();
    this.timer = setInterval(() => this.tick(), 110);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  setSpeed(multiplier: number): void {
    this.speed = multiplier;
  }

  getSpeed(): number {
    return this.speed;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.lastReal = performance.now();
  }

  isPaused(): boolean {
    return this.paused;
  }

  killSwitch(): void {
    this.paused = true;
    for (const id of this.world.seatOrder) {
      if (this.world.seats[id].status !== "offline") {
        this.emit({
          id: this.nid("ev"),
          ts: this.world.clock,
          source: "sim",
          t: "seat.status",
          seatId: id,
          status: "offline",
        });
      }
    }
    this.acts.clear();
  }

  nudge(seatId: string): void {
    const seat = this.world.seats[seatId];
    if (!seat) return;
    this.cooldown.set(seatId, 0);
    // being watched adds pressure before it adds output
    this.spike(seat, { stress: 0.06, energy: 0.05, focus: 0.04 });
    if (!this.acts.has(seatId)) this.begin(seatId, seat);
  }

  /** Operator sends someone over to help, without waiting for the peer scan. */
  comfort(seatId: string): void {
    const seat = this.world.seats[seatId];
    if (!seat || seat.status === "offline") return;
    const helper = this.findHelper(seat);
    if (helper) this.giveSupport(helper, seat, this.supportKind(seat));
    else this.sendAway(seat, "coffee", "nobody free — sent for a coffee");
  }

  /** The CEO personally signs a card. Only critical ones ever reach this. */
  resign(approvalId: string, state: "approved" | "denied"): void {
    this.settle(
      approvalId,
      state,
      CEO_ACTOR,
      state === "approved" ? "cleared by the CEO" : "held by the CEO",
    );
  }

  /**
   * One card, one decision, one audit line. Both the CEO and a department head
   * come through here, so a card cannot be settled without saying who did it
   * and under which authority — the panel has nothing to invent afterwards.
   */
  private settle(approvalId: string, state: "approved" | "denied", by: string, note: string): void {
    this.delegated.delete(approvalId);
    const card = this.world.approvals[approvalId];
    if (!card || card.state !== "pending") return;
    this.emit({
      id: this.nid("ev"),
      ts: this.world.clock,
      source: "sim",
      t: "approval.resolved",
      approvalId,
      state,
      by,
      note,
    });
    const seat = this.world.seats[card.seatId];
    if (seat) {
      if (state === "approved") {
        this.spike(
          seat,
          { stress: -0.09, mood: 0.08, morale: 0.05, focus: 0.04 },
          `unblocked — ${card.subject} approved${by === CEO_ACTOR ? "" : ` by ${by}`}`,
          "relief",
        );
      } else {
        this.spike(
          seat,
          { stress: 0.14, anger: 0.16, morale: -0.1, mood: -0.14 },
          `denied — ${card.subject}`,
          "spike",
        );
      }
    }
    for (const [seatId, act] of this.acts) {
      if (act.approvalId !== approvalId) continue;
      if (state === "approved") {
        act.phase = "run";
        act.approvalId = undefined;
        act.nextAt = this.world.clock + 600;
      } else {
        this.acts.delete(seatId);
        this.cooldown.set(seatId, this.world.clock + 9000);
        const ticket = this.world.tickets[act.ticketId];
        if (ticket) {
          this.emit({
            id: this.nid("ev"),
            ts: this.world.clock,
            source: "sim",
            t: "ticket.state",
            ticketId: ticket.id,
            state: "blocked",
            note: `${card.subject} was not approved`,
          });
        }
      }
    }
  }

  /**
   * A reserved action inside the department's own envelope: the head signs it.
   * Most are approved — that is what an envelope is for — and the rest are
   * declined on the record, so delegation is a real decision, not a rubber stamp.
   */
  private delegateDecision(card: Approval): void {
    const w = this.world;
    const dept = w.departments[card.deptId];
    const head = dept?.headSeatId ? w.seats[dept.headSeatId] : undefined;
    const owner = dept?.short ?? card.deptId;
    // Nobody signs their own spend. If the seat asking is the head itself, a peer
    // head countersigns: the department still owns the decision, it just is not
    // self-dealt — which is the whole reason to have a line at all.
    const peers = w.deptOrder
      .filter((id) => id !== card.deptId)
      .map((id) => w.departments[id]?.headSeatId)
      .map((id) => (id ? w.seats[id] : undefined))
      .filter((s): s is Seat => Boolean(s));
    const selfDealt = Boolean(head && head.id === card.seatId);
    const signer = selfDealt && peers.length ? peers[this.rng.int(0, peers.length - 1)] : head;
    const by = signer?.codename ?? `${owner} head`;
    const countersign = selfDealt
      ? `the head asked, so ${w.departments[signer?.deptId ?? ""]?.short ?? "a peer"} signed · `
      : "";
    const approved = this.rng.chance(0.9);
    const note = approved
      ? `${countersign}inside ${owner} delegated authority${card.usd ? ` · $${Math.round(card.usd)}` : ""}`
      : `${countersign}declined inside ${owner} · outside today’s envelope`;
    this.settle(card.id, approved ? "approved" : "denied", by, note);
  }

  /* ---------------- affect ---------------- */

  /** A deliberate, reportable emotional change (the ones worth logging). */
  private spike(
    seat: Seat,
    delta: Partial<Affect>,
    reason?: string,
    kind?: "spike" | "relief" | "support" | "burnout" | "celebrate",
    sense?: Partial<SenseLoad>,
  ): void {
    this.emit({
      id: this.nid("ev"),
      ts: this.world.clock,
      source: "sim",
      t: "seat.affect",
      seatId: seat.id,
      delta,
      ...(sense ? { sense } : {}),
      ...(reason ? { reason } : {}),
      ...(kind ? { kind } : {}),
    });
  }

  /**
   * Continuous appraisal. Every seat drifts based on what it is doing, what it
   * is perceiving, and what its department feels like — then the drift is
   * reported to the console in batches so the stream stays small.
   */
  private affectTick(dt: number): void {
    const w = this.world;
    // Affect must advance on the same clock as the work. Capping this below the
    // console's top speed (8x) made a fast-forwarded company ship more per hour
    // and tire less per hour than the same company at 1x — a different firm, not
    // a sped-up one. The cap only exists to stop a programmatic 1000x from
    // integrating an entire shift in one tick.
    const k = (dt / 1000) * Math.min(12, Math.max(0.5, this.speed));

    // a department is an emotional field everyone is standing in
    const field = new Map<
      string,
      { stress: number; anger: number; morale: number; busy: number; n: number }
    >();
    for (const id of w.seatOrder) {
      const s = w.seats[id];
      const f = field.get(s.deptId) ?? { stress: 0, anger: 0, morale: 0, busy: 0, n: 0 };
      f.stress += s.affect.stress;
      f.anger += s.affect.anger;
      f.morale += s.affect.morale;
      if (s.status === "working" || s.status === "reviewing" || s.status === "blocked") f.busy += 1;
      f.n += 1;
      field.set(s.deptId, f);
    }

    for (const id of w.seatOrder) {
      const seat = w.seats[id];
      const a = seat.affect;
      const d = this.drift.get(id) ?? emptyDrift();
      const f = field.get(seat.deptId);

      const isAway = Boolean(seat.away);

      if (seat.status !== "offline" && !isAway) {
        // Energy is a reservoir, not a set point: it drains at the desk and refills
        // on a break. That is what makes burnout reachable and recovery real — a
        // seat working a half hour without its break has run its tank down far
        // enough that the *next* half hour would take it under.
        if (seat.status === "working") d.energy -= 0.018 * k;
        else if (seat.status === "reviewing") d.energy -= 0.009 * k;
        else if (seat.status === "idle") d.energy += 0.02 * k;

        // Stress, anger, focus, morale and mood are appraisals: each settles toward
        // whatever the moment is asking of them, so the building holds a real spread
        // of feeling instead of drifting to calm.
        const load =
          seat.status === "blocked"
            ? 0.82
            : seat.status === "awaiting_approval"
              ? 0.62
              : seat.status === "working"
                ? 0.44
                : seat.status === "reviewing"
                  ? 0.38
                  : 0.24;
        const ire =
          seat.status === "blocked"
            ? 0.52
            : seat.status === "awaiting_approval"
              ? 0.26
              : seat.status === "working"
                ? 0.12
                : 0.08;
        const gaze =
          seat.status === "blocked"
            ? 0.3
            : seat.status === "awaiting_approval"
              ? 0.36
              : seat.status === "reviewing"
                ? 0.84
                : seat.status === "working"
                  ? 0.78
                  : 0.44;
        const moraleTarget = clamp01(0.9 - load * 0.5 - ire * 0.3);
        const moodTarget = clampUnit((moraleTarget - 0.5) * 2.4 - ire * 0.3);
        // A tired body appraises the same work more harshly. Without this the
        // reservoir behind energy is invisible to everyone — the seat reads
        // 'steady' right up to the moment it is spent, so nobody (teammate or
        // department head) gets a chance to help before the collapse.
        const strain = load + (1 - a.energy) * 0.28;

        d.stress += (strain - a.stress) * 0.025 * k;
        d.anger += (ire - a.anger) * 0.02 * k;
        d.focus += (gaze - a.focus) * 0.03 * k;
        d.morale += (moraleTarget - a.morale) * 0.016 * k;
        d.mood += (moodTarget - a.mood) * 0.02 * k;

        // the senses feed the feelings
        if (seat.sense.hearing > 0.7) {
          d.stress += 0.004 * k;
          d.focus -= 0.005 * k;
        }
        if (seat.sense.interoception > 0.75) {
          d.energy -= 0.007 * k;
          d.stress += 0.004 * k;
        }
        if (seat.sense.sight > 0.8) {
          d.focus -= 0.006 * k;
          d.stress += 0.003 * k;
        }
        if (seat.sense.social > 0.7) {
          d.morale -= 0.007 * k;
          d.stress += 0.003 * k;
        }

        // emotional contagion inside the department
        if (f && f.n > 1) {
          d.stress += (f.stress / f.n - a.stress) * 0.06 * k;
          d.anger += (f.anger / f.n - a.anger) * 0.05 * k;
          d.morale += (f.morale / f.n - a.morale) * 0.04 * k;
        }
      }

      if (isAway) {
        // away is the only place the body actually unwinds
        d.energy += 0.045 * k;
        d.stress -= 0.055 * k;
        d.anger -= 0.05 * k;
        d.morale += 0.012 * k;
        d.mood += (0.15 - a.mood) * 0.03 * k;
      }

      // What the body can perceive right now. Each channel chases a target set by
      // what the work actually demands — a desk channels settle where the job puts
      // them instead of drifting to 0 or 1.
      const noise = f ? clamp01(0.06 + (f.busy / f.n) * 0.5 + (f.stress / f.n) * 0.35) : 0.2;
      const social = f ? clamp01(0.12 + (f.stress / f.n) * 0.55) : 0.2;

      const sightTarget = isAway
        ? 0.06
        : seat.status === "working"
          ? 0.72
          : seat.status === "reviewing"
            ? 0.5
            : seat.status === "awaiting_approval"
              ? 0.42
              : seat.status === "blocked"
                ? 0.28
                : 0.16;
      const touchTarget = isAway
        ? 0.05
        : seat.status === "working"
          ? 0.78
          : seat.status === "reviewing"
            ? 0.36
            : seat.status === "blocked"
              ? 0.32
              : seat.status === "awaiting_approval"
                ? 0.2
                : 0.12;
      // interoception rises as the body runs down — hunger, a stiff back, a full bladder
      const interoTarget = isAway
        ? clamp01(0.3 + (1 - a.energy) * 0.6)
        : clamp01(0.15 + (1 - a.energy) * 0.75);

      d.sight += (sightTarget - seat.sense.sight) * 0.07 * k;
      d.touch += (touchTarget - seat.sense.touch) * 0.07 * k;
      d.hearing += ((isAway ? noise * 0.35 : noise) - seat.sense.hearing) * 0.045 * k;
      d.social += ((isAway ? 0.08 : social) - seat.sense.social) * 0.04 * k;
      d.interoception += (interoTarget - seat.sense.interoception) * 0.04 * k;

      this.drift.set(id, d);
    }

    // These cadences are company-time, not wall-time. Accumulating real ms meant
    // that fast-forwarding the console quietly gave the company eight times
    // fewer welfare checks per hour — fewer breaks, fewer collapses, a healthier
    // firm at 8x than at 1x. The body is sampled on the clock the body lives on.
    const company = dt * 60 * this.speed;
    this.driftAt += company;
    // Flush window has to stay long enough that slow appraisal drift is not
    // rounded away — a seat settling toward its target moves well under 0.001/s.
    if (this.driftAt >= 90_000) {
      this.driftAt = 0;
      this.flushDrift();
    }
    this.welfareAt += company;
    if (this.welfareAt >= 132_000) {
      this.welfareAt = 0;
      this.welfareScan();
    }
  }

  private flushDrift(): void {
    const w = this.world;
    for (const [seatId, d] of this.drift) {
      const seat = w.seats[seatId];
      if (!seat || seat.status === "offline") continue;
      const delta: Partial<Affect> = {};
      let magnitude = 0;
      for (const key of AFFECT_KEYS) {
        const v = d[key];
        if (Math.abs(v) < 0.0004) continue;
        delta[key] = Math.round(v * 10000) / 10000;
        magnitude += Math.abs(v);
      }
      if (magnitude < 0.0006) continue;
      const sense: Partial<SenseLoad> = {};
      for (const key of SENSE_KEYS) {
        const v = d[key];
        if (Math.abs(v) < 0.002) continue;
        sense[key] = Math.round(v * 10000) / 10000;
      }
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "seat.affect",
        seatId,
        delta,
        ...(Object.keys(sense).length ? { sense } : {}),
      });
    }
    this.drift.clear();
  }

  /** Breaks, returns, and the informal care work teams do for each other. */
  private welfareScan(): void {
    const w = this.world;

    for (const [seatId, until] of [...this.awayUntil]) {
      if (w.clock < until) continue;
      this.awayUntil.delete(seatId);
      const seat = w.seats[seatId];
      if (!seat) continue;
      if (seat.away === "leave") {
        // leave is the one place a body actually comes back from, so the return
        // is a set, not a nudge — they have slept, and it shows
        const hours = this.leaveHours.get(seatId) ?? 0;
        this.leaveHours.delete(seatId);
        this.lastBreak.set(seatId, w.clock);
        this.emit({
          id: this.nid("ev"),
          ts: w.clock,
          source: "sim",
          t: "leave",
          seatId,
          state: "ended",
          hours,
          reason: `${seat.codename} is back at the desk`,
          by: "hr",
        });
        this.emit({
          id: this.nid("ev"),
          ts: w.clock,
          source: "sim",
          t: "seat.affect",
          seatId,
          set: { energy: 0.88, stress: 0.16, anger: 0.1 },
          delta: { mood: 0.26, morale: 0.14, focus: 0.06 },
          reason: `${seat.codename} is back from leave — rested, and glad to be back`,
          kind: "relief",
        });
        this.emit({
          id: this.nid("ev"),
          ts: w.clock,
          source: "sim",
          t: "seat.status",
          seatId,
          status: "idle",
          activity: "back from leave",
        });
        this.cooldown.set(seatId, 0);
        continue;
      }
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "seat.affect",
        seatId,
        away: null,
        delta: { focus: 0.05, mood: 0.04 },
        reason: `${seat.codename} is back at the desk`,
        kind: "relief",
      });
      if (seat.status === "idle") this.cooldown.set(seatId, 0);
    }

    // Asking for time off is a request, not a failure. The department head
    // signs it — and only holds it when the floor would be left unable to work.
    for (const id of w.seatOrder) {
      const seat = w.seats[id];
      if (seat.status === "offline" || seat.away) continue;
      if (w.clock - (this.lastLeave.get(id) ?? 0) < 6 * 60 * MIN) continue;
      if (distress(seat.affect) < w.policy.leaveAt) continue;
      this.requestLeave(seat);
    }

    // Care comes before crisis. A teammate gets the first chance to help, and only
    // the people nobody could reach are left to step out on their own.
    for (const id of w.seatOrder) {
      const seat = w.seats[id];
      if (seat.status === "offline" || seat.away) continue;
      const state = welfare(seat.affect);
      if (state !== "spent" && distress(seat.affect) < w.policy.supportAt) continue;
      if (w.clock - (this.lastSupport.get(`to:${id}`) ?? 0) < 45 * MIN) continue;
      const helper = this.findHelper(seat);
      if (!helper) continue;
      if (w.clock - (this.lastSupport.get(`${helper.id}>${id}`) ?? 0) < 60 * MIN) continue;
      const kind = this.supportKind(seat);
      this.giveSupport(helper, seat, kind);
      // someone covering is what makes a break possible at all
      if (kind === "break") this.sendAway(seat, "coffee", "a teammate covered for them", "relief");
    }

    // The policy owes everyone a break on its own cadence. Waiting for someone
    // to be 'burning' or 'spent' before offering one is not care, it is salvage —
    // it also made `breakEvery` inert, because the collapse had already happened
    // by the time the clock gate opened. So the cadence is the trigger, and how
    // frayed the seat is only decides how long it steps away for.
    for (const id of w.seatOrder) {
      const seat = w.seats[id];
      if (seat.status === "offline" || seat.away) continue;
      if (w.clock - (this.lastBreak.get(id) ?? 0) < w.policy.breakEvery) continue;
      const state = welfare(seat.affect);
      // an empty reservoir counts as needing the break even while the appraisal
      // says 'steady' — exhaustion is not something you notice from the inside
      const tired = seat.affect.energy <= 0.42;
      if (state === "steady" && !tired) continue;
      const why =
        state === "spent"
          ? seat.affect.energy < 0.18
            ? "running on fumes"
            : "checked out"
          : seat.affect.anger > 0.55
            ? "one rework too many"
            : state === "burning"
              ? "overloaded"
              : "shoulders down for a minute";
      // a walk is for someone whose tank is low; the quiet room is for someone
      // who has actually come apart, and a body that has run further down needs
      // a longer sit than one that just needs its shoulders down. Only the
      // 'spent' case is a collapse.
      const short = state !== "spent" && state !== "burning" && seat.affect.energy > 0.34;
      this.sendAway(
        seat,
        short ? "walk" : "quiet_room",
        why,
        state === "spent" ? "burnout" : "relief",
        short ? this.rng.int(4, 8) : this.rng.int(9, 16),
      );
    }

    // real flow states are rare and worth celebrating
    const flowing = w.seatOrder
      .map((id) => w.seats[id])
      .filter(
        (s) =>
          s.status === "working" &&
          s.affect.focus > 0.85 &&
          s.affect.mood > 0.45 &&
          s.affect.stress < 0.35,
      );
    if (flowing.length && this.rng.chance(0.14)) {
      const s = flowing[this.rng.int(0, flowing.length - 1)];
      this.spike(s, { mood: 0.05, morale: 0.04 }, `${s.codename} is in flow`, "celebrate");
    }
  }

  private findHelper(target: Seat): Seat | undefined {
    const peers = seatsOf(this.world, target.deptId).filter(
      (s) => s.id !== target.id && !s.away && s.status !== "offline",
    );
    const calm = peers.filter((s) => distress(s.affect) < 0.42 && s.affect.energy > 0.42);
    if (!calm.length) return undefined;
    calm.sort((a, b) => {
      const idle = Number(b.status === "idle") - Number(a.status === "idle");
      return idle || distress(a.affect) - distress(b.affect);
    });
    return calm[0];
  }

  private supportKind(target: Seat): "cover" | "review" | "coach" | "break" {
    // the tank matters more than the mood here: a drained seat needs covering,
    // because a conversation does not put energy back but an hour off does
    if (target.affect.energy < 0.45) return "break";
    if (target.affect.anger > 0.5) return "coach";
    if (target.status === "blocked" || target.status === "awaiting_approval") return "cover";
    return "review";
  }

  private giveSupport(from: Seat, to: Seat, kind: "cover" | "review" | "coach" | "break"): void {
    const now = this.world.clock;
    this.window.supports += 1;
    this.lastSupport.set(`${from.id}>${to.id}`, now);
    this.lastSupport.set(`to:${to.id}`, now);
    this.cooldown.set(from.id, Math.max(this.cooldown.get(from.id) ?? 0, now + 2 * MIN));
    const note =
      kind === "cover"
        ? `${from.codename} took the blocked ticket`
        : kind === "coach"
          ? `${from.codename} talked it through`
          : kind === "break"
            ? `${from.codename} covered so they could step out`
            : `${from.codename} reviewed it with them`;
    this.emit({
      id: this.nid("ev"),
      ts: now,
      source: "sim",
      t: "support",
      fromSeatId: from.id,
      toSeatId: to.id,
      kind,
      note,
    });
  }

  private sendAway(
    seat: Seat,
    where: Away,
    why: string,
    kind: "burnout" | "celebrate" | "relief" = "burnout",
    minutes?: number,
  ): void {
    // Guard against sending someone out twice, using the sim's own bookkeeping
    // rather than the world's `away` flag: a leave starts with a `leave` event,
    // which the reducer has already used to mark the seat away, so trusting that
    // flag here meant leave never got an end time and never ended.
    if (seat.away && this.awayUntil.has(seat.id)) return;
    const w = this.world;
    if (kind === "burnout") this.window.burnouts += 1;
    // a delivery wind-down is a treat, not a collapse: short, and it does not
    // reset the recovery clock the way a burnout-driven break has to
    const span = minutes ?? (kind === "celebrate" ? this.rng.int(5, 11) : this.rng.int(8, 20));
    if (where !== "leave") this.lastBreak.set(seat.id, w.clock);
    this.awayUntil.set(seat.id, w.clock + span * MIN);
    const act = this.acts.get(seat.id);
    if (act) {
      this.acts.delete(seat.id);
      const ticket = w.tickets[act.ticketId];
      if (ticket && ticket.state !== "done") {
        this.emit({
          id: this.nid("ev"),
          ts: w.clock,
          source: "sim",
          t: "ticket.state",
          ticketId: ticket.id,
          state: "ready",
          note: "released — seat stepped out",
        });
      }
      this.cooldown.set(seat.id, w.clock + 10 * MIN);
    }
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "seat.affect",
      seatId: seat.id,
      away: where,
      delta: kind === "celebrate" ? { stress: -0.03 } : { stress: -0.06, anger: -0.04 },
      reason: `${seat.codename} stepped out — ${why}`,
      kind,
    });
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "seat.status",
      seatId: seat.id,
      status: "idle",
      activity:
        where === "leave"
          ? "on leave · the department signed it"
          : where === "quiet_room"
            ? "quiet room · recovering"
            : "away from desk",
    });
  }

  /* ---------------- how the company looks after itself ---------------- */

  /** Plan the next batch of work for a department. */
  private plan(deptId: string): void {
    const size = Math.max(3, seatsOf(this.world, deptId).length);
    const target = Math.max(18, Math.round(size * 6));
    this.batch.set(deptId, { target, remaining: target });
  }

  /**
   * A ticket cleared review. The last one of a batch makes a delivery — but a
   * company does not deliver every twenty seconds, so the batch banks until the
   * department's delivery window comes round again.
   */
  private shipped(ticket: Ticket): void {
    const batch = this.batch.get(ticket.deptId);
    if (!batch) return;
    if (batch.remaining > 0) batch.remaining -= 1;
    if (batch.remaining > 0) return;
    const w = this.world;
    if (w.clock - (this.lastDelivery.get(ticket.deptId) ?? 0) < 180 * MIN) return;
    this.deliver(ticket.deptId, batch.target);
  }

  /**
   * The batch is in. A delivery is a company moment, not a dashboard number: the
   * floor stops, the head of department says thank you out loud, and the
   * gratitude costs real money and buys real morale.
   */
  private deliver(deptId: string, tickets: number): void {
    const w = this.world;
    const dept = w.departments[deptId];
    const crew = seatsOf(w, deptId).filter((s) => s.status !== "offline");
    const project = w.projectOrder.map((id) => w.projects[id]).find((p) => p.deptId === deptId);
    if (!crew.length) {
      this.plan(deptId);
      return;
    }
    const cost = Math.round(this.rng.range(40, 180));
    const short = dept?.short ?? deptId;
    this.lastDelivery.set(deptId, w.clock);
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "ritual",
      kind: "delivery",
      deptId,
      seatIds: crew.map((s) => s.id),
      title: `${short} delivered ${project?.title ?? "the batch"}`,
      detail: `${tickets} tickets shipped and signed off. Ten minutes off the board: snacks, a toast, and a thank-you said out loud.`,
      party: true,
      costUsd: cost,
    });
    // gratitude has a price, and pretending otherwise is how morale quietly rots
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "envelope.spend",
      deptId,
      dim: "external_usd",
      amount: cost,
    });
    // Everyone gets the lift. It is deliberately modest: gratitude that arrives
    // on a schedule is only believable if it does not saturate the floor, and the
    // appraisal still has to be the thing that carries mood day to day.
    for (const seat of crew) {
      this.spike(
        seat,
        { mood: 0.1, morale: 0.08, stress: -0.06, anger: -0.03, energy: 0.02 },
        undefined,
        "celebrate",
      );
    }
    // one entry in the moments log, said by the person the room looks to
    const head = dept?.headSeatId ? w.seats[dept.headSeatId] : crew[0];
    if (head) {
      this.spike(
        head,
        {},
        `${short} delivered ${tickets} tickets — the floor said thank you`,
        "celebrate",
      );
    }
    this.windDown.set(deptId, w.clock + this.rng.int(5 * MIN, 9 * MIN));
    this.window.deliveries += 1;

    // how many people get to wind down afterwards is something the org learned
    const out = Math.min(crew.length - 1, Math.round(crew.length * w.policy.recoveryShare));
    const pool = crew.slice();
    for (let i = 0; i < out; i += 1) {
      const [seat] = pool.splice(this.rng.int(0, pool.length - 1), 1);
      if (seat)
        this.sendAway(seat, "walk", "a delivery wind-down", "celebrate", this.rng.int(5, 11));
    }
    this.plan(deptId);
  }

  /**
   * A seat asks for time off and the head of department answers the same minute.
   * A respectful manager signs it — and only holds it when the floor would be
   * left too thin to work, in which case someone is sent over to carry the load.
   */
  private requestLeave(seat: Seat): void {
    const w = this.world;
    this.lastLeave.set(seat.id, w.clock);
    const hours = seat.affect.energy < 0.3 ? this.rng.int(6, 10) : this.rng.int(3, 8);
    const why =
      seat.affect.energy < 0.28
        ? "asked for time off — running on empty"
        : seat.affect.anger > 0.42
          ? "asked for time off — the rework queue has worn them down"
          : "asked for time off — carrying too much for too long";

    const dept = w.departments[seat.deptId];
    const crew = seatsOf(w, seat.deptId).filter((s) => s.status !== "offline" && s.id !== seat.id);
    const alreadyOut = crew.filter((s) => s.away === "leave").length;
    const head = dept?.headSeatId ? w.seats[dept.headSeatId] : undefined;
    const by = head && head.id !== seat.id ? head.codename : `${dept?.short ?? seat.deptId} lead`;

    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "leave",
      seatId: seat.id,
      state: "requested",
      hours,
      reason: `${seat.codename} ${why}`,
    });

    const thin = crew.length - alreadyOut < Math.max(2, Math.ceil(crew.length * 0.45));
    if (thin) {
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "leave",
        seatId: seat.id,
        state: "declined",
        hours,
        reason: `${by} asked ${seat.codename} to hold until the floor is staffed — cover is going over now`,
        by,
      });
      const helper = this.findHelper(seat);
      if (helper) this.giveSupport(helper, seat, "cover");
      return;
    }

    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "leave",
      seatId: seat.id,
      state: "granted",
      hours,
      reason: `${by} signed ${hours}h without a question`,
      by,
    });
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "leave",
      seatId: seat.id,
      state: "started",
      hours,
      reason: `${seat.codename} is away for ${hours}h — ${by} signed it`,
      by,
    });
    this.leaveHours.set(seat.id, hours);
    this.window.leaves += 1;
    this.sendAway(seat, "leave", `the department signed ${hours}h of leave`, "relief", hours * 60);
  }

  /**
   * The org learning how to look after itself.
   *
   * Every ten minutes of company time it reads the window it just lived through
   * — burnouts, deliveries, leave taken, how stressed the floor is — and moves
   * exactly one knob. The reasoning is emitted with the change, so a human can
   * disagree with the company later; the knobs are what the floor obeys on the
   * very next scan. Nothing here is decoration: change `supportAt` and teammates
   * step in earlier, change `breakEvery` and breaks come sooner.
   */
  private learn(): void {
    const w = this.world;
    if (w.clock < this.nextPolicyAt) return;
    this.nextPolicyAt = w.clock + 10 * MIN;

    const live = w.seatOrder
      .map((id) => w.seats[id])
      .filter((s) => s.status !== "offline" && !s.away);
    const stress = live.length ? live.reduce((a, s) => a + s.affect.stress, 0) / live.length : 0;
    const frayed = live.filter((s) => {
      const state = welfare(s.affect);
      return state === "burning" || state === "spent";
    }).length;

    const window = this.window;
    this.window = { start: w.clock, burnouts: 0, supports: 0, deliveries: 0, leaves: 0 };
    const minutes = Math.max(1, Math.round((w.clock - window.start) / MIN));
    const evidence = clamp01(minutes / 120);
    const pct = `${Math.round(stress * 100)}%`;
    const rate = Math.round((window.burnouts / (minutes / 60)) * 10) / 10;

    // Hysteresis. Giving care back the review after a single quiet window is how
    // a policy oscillates forever and never means anything: it loosens, someone
    // comes apart, it tightens, it loosens again. So loosening needs a stretch of
    // company time with nobody coming apart, not just one good review.
    if (window.burnouts > 0) this.calmSince = w.clock;
    const calmFor = Math.round((w.clock - this.calmSince) / MIN);

    let key: PolicyKey | null = null;
    let to = 0;
    let reason = "";

    const clampTo = (k: PolicyKey, next: number): number => {
      const band = POLICY_BOUNDS[k];
      const step = Math.round(next * 10000) / 10000;
      return Math.min(band.max, Math.max(band.min, step));
    };

    // One revision per review, most urgent first. Each rule has a counterweight
    // in the other direction, so the policy hunts for a band instead of drifting
    // until care either stops happening or never stops.
    //
    // A seat coming apart is first and foremost a fatigue problem, so the
    // schedule is the lever the org reaches for first — tightening the support
    // threshold instead just made teammates hover (every collapse pushed it to
    // the floor) while the collapse rate never moved.
    if (window.burnouts >= 1) {
      if (w.policy.breakEvery > POLICY_BOUNDS.breakEvery.min) {
        key = "breakEvery";
        to = clampTo(key, w.policy.breakEvery * 0.75);
        reason = `${window.burnouts} came apart (${rate}/h) — recovery gets scheduled, not offered`;
      } else if (w.policy.supportAt > POLICY_BOUNDS.supportAt.min) {
        key = "supportAt";
        to = clampTo(key, w.policy.supportAt - 0.02);
        reason = `${window.burnouts} came apart (${rate}/h) — ${pct} is too high a bar for help`;
      } else if (w.policy.leaveAt > POLICY_BOUNDS.leaveAt.min) {
        key = "leaveAt";
        to = clampTo(key, w.policy.leaveAt - 0.02);
        reason = `${window.burnouts} came apart (${rate}/h) — asking for leave gets easier`;
      }
    } else if (window.leaves >= 2) {
      key = "leaveAt";
      to = clampTo(key, w.policy.leaveAt + 0.02);
      reason = `${window.leaves} leaves at once thinned the floor — people hold a little longer before asking`;
    } else if (frayed >= 2 && w.policy.supportAt > POLICY_BOUNDS.supportAt.min) {
      key = "supportAt";
      to = clampTo(key, w.policy.supportAt - 0.02);
      reason = `${frayed} frayed at review time without anyone stepping in — help comes sooner`;
    } else if (
      window.deliveries > 0 &&
      stress > 0.32 &&
      w.policy.recoveryShare < POLICY_BOUNDS.recoveryShare.max
    ) {
      key = "recoveryShare";
      to = clampTo(key, w.policy.recoveryShare + 0.05);
      reason = `${window.deliveries} deliveries landed on a floor averaging ${pct} — more of the crew winds down after`;
    } else if (
      window.leaves === 0 &&
      stress > 0.34 &&
      w.policy.leaveAt > POLICY_BOUNDS.leaveAt.min
    ) {
      key = "leaveAt";
      to = clampTo(key, w.policy.leaveAt - 0.02);
      reason = `no leave taken while the floor averaged ${pct} — asking gets easier`;
    } else if (
      calmFor >= 90 &&
      frayed === 0 &&
      stress < 0.2 &&
      w.policy.supportAt < POLICY_BOUNDS.supportAt.max
    ) {
      key = "supportAt";
      to = clampTo(key, w.policy.supportAt + 0.01);
      reason = `${calmFor}m with nobody coming apart, ${pct} stress — the floor needs less hovering`;
    } else if (
      calmFor >= 90 &&
      window.deliveries > 0 &&
      stress < 0.18 &&
      w.policy.recoveryShare > POLICY_BOUNDS.recoveryShare.min
    ) {
      key = "recoveryShare";
      to = clampTo(key, w.policy.recoveryShare - 0.03);
      reason = `the crew came back from ${window.deliveries} deliveries fresh — a shorter wind-down will do`;
    }

    if (!key) return;
    const from = w.policy[key];
    if (Math.abs(to - from) < 1e-6) return;
    // One knob gets an hour of company time to prove itself before it can be
    // moved the other way. Reversing on the next review is not learning — it is
    // a company second-guessing itself, and it reads as noise to whoever is
    // watching. Different knobs may still be revised in between.
    const dir: 1 | -1 = to > from ? 1 : -1;
    if (
      this.trial &&
      this.trial.key === key &&
      this.trial.dir !== dir &&
      w.clock - this.trial.at < 60 * MIN
    ) {
      return;
    }
    this.trial = { key, dir, at: w.clock };
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "policy",
      key,
      from,
      to,
      reason,
      confidence: Math.round(evidence * (window.burnouts ? 1 : 0.6) * 100) / 100,
    });
  }

  /* ---------------- internals ---------------- */

  private seedApprovals(count: number): void {
    const busy = this.world.seatOrder
      .map((id) => this.world.seats[id])
      .filter((s) => s.deptId !== "exec");
    // The inbox the console opens on shows the line itself: one card the CEO
    // alone can sign, and routine ones the org has already dealt with.
    const criticalSeat = busy[this.rng.int(0, busy.length - 1)];
    if (criticalSeat) this.createApproval(criticalSeat, undefined, true, { critical: true });
    for (let i = 1; i < count; i += 1) {
      const seat = busy[this.rng.int(0, busy.length - 1)];
      if (seat) this.createApproval(seat, undefined, true);
    }
  }

  private createApproval(
    seat: Seat,
    ticketId?: string,
    backdated = false,
    opts?: { critical?: boolean },
  ): Approval | undefined {
    const pool = this.rng.chance(0.55)
      ? (RESERVED_BY_DEPT[seat.deptId] ?? RESERVED_BY_DEPT.dev)
      : [];
    const pick = pool[this.rng.int(0, Math.max(0, pool.length - 1))];
    let cls: ReservedClass = pick?.cls ?? "money";
    let tpl =
      APPROVAL_TEMPLATES.find((a) => a.reserved === cls && (!pick || a.kind === cls)) ??
      APPROVAL_TEMPLATES[0];
    // a seeded critical card is chosen from the critical templates, so the boot
    // inbox is not left hoping the dice produced one
    if (opts?.critical) {
      const critical = APPROVAL_TEMPLATES.filter((a) => classify(a).critical);
      if (critical.length) {
        tpl = critical[this.rng.int(0, critical.length - 1)];
        cls = tpl.reserved;
      }
    }
    const verdict = classify({ kind: cls, risk: tpl.risk, usd: tpl.usd });
    const now = this.world.clock;
    const card: Approval = {
      id: this.nid("ap"),
      kind: cls,
      subject: tpl.subject,
      detail: tpl.detail,
      usd: tpl.usd,
      risk: tpl.risk,
      createdAt: backdated ? now - this.rng.int(2, 12) * MIN : now,
      // a critical card is not on a five-minute clock: it waits for a person,
      // and if nobody comes the vault holds rather than assumes consent
      expiresAt: now + (verdict.critical ? 6 * 60 * MIN : this.rng.int(5 * MIN, 11 * MIN)),
      state: "pending",
      seatId: seat.id,
      deptId: seat.deptId,
      critical: verdict.critical,
      restatedFrom: `vaultd › envelopes › ${seat.deptId}`,
    };
    this.lastApprovalAt = now;
    this.emit({
      id: this.nid("ev"),
      ts: now,
      source: "sim",
      t: "approval.created",
      approval: card,
    });
    if (verdict.critical) {
      // being parked in front of a CEO decision is its own kind of stress
      this.spike(seat, { stress: 0.05, focus: -0.03, morale: -0.01 });
    } else {
      // the head will sign it within the same coffee; barely a wait at all
      this.spike(seat, { stress: 0.012, focus: -0.008 });
      if (backdated) this.delegateDecision(card);
      else this.delegated.set(card.id, now + this.rng.int(1 * MIN, 4 * MIN));
    }
    if (ticketId) {
      this.emit({
        id: this.nid("ev"),
        ts: now,
        source: "sim",
        t: "ticket.state",
        ticketId,
        state: "awaiting_approval",
        note: `reserved: ${cls}`,
      });
    }
    return card;
  }

  /**
   * A goal that has reached 100% is finished work, not a question. The head of
   * the department that led it reads it, signs it, and the company moves on.
   */
  private signOffGoals(): void {
    const w = this.world;
    for (const id of w.goalOrder) {
      const goal = w.goals[id];
      if (!goal) continue;
      if (goal.state !== "awaiting_signoff") {
        this.goalWaiting.delete(id);
        continue;
      }
      const since = this.goalWaiting.get(id);
      if (since === undefined) {
        this.goalWaiting.set(id, w.clock);
        continue;
      }
      // a few company minutes to actually look at the work
      if (w.clock - since < 6 * MIN) continue;
      this.goalWaiting.delete(id);
      const dept = w.departments[goal.leadDeptId];
      const head = dept?.headSeatId ? w.seats[dept.headSeatId] : undefined;
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "goal.progress",
        goalId: goal.id,
        progress: 1,
        state: "done",
        spentUsd: goal.spentUsd,
        by: head?.codename ?? "nexus-core",
        note: "signed off by the department that led it",
      });
    }
  }

  private pickTicket(
    seat: Seat,
  ): { ticketId: string; steps: string[]; tool: string; icon: string } | null {
    const w = this.world;
    const candidates = w.ticketOrder
      .map((id) => w.tickets[id])
      .filter(
        (t) =>
          t.deptId === seat.deptId &&
          (t.state === "ready" || t.state === "rework" || t.state === "draft") &&
          (!t.assignee || t.assignee === seat.id),
      );

    if (candidates.length) {
      const ticket = candidates[this.rng.int(0, candidates.length - 1)];
      const templates = TICKET_TEMPLATES[seat.deptId] ?? TICKET_TEMPLATES.dev;
      const tpl = templates.find((x) => x.title === ticket.title) ?? templates[0];
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "ticket.assign",
        ticketId: ticket.id,
        seatId: seat.id,
        reviewerId: this.findReviewer(seat)?.id,
      });
      return { ticketId: ticket.id, steps: tpl.steps, tool: tpl.tool, icon: tpl.icon };
    }

    // create fresh work
    const templates = TICKET_TEMPLATES[seat.deptId] ?? TICKET_TEMPLATES.dev;
    const tpl = templates[this.rng.int(0, templates.length - 1)];
    const project = w.projectOrder
      .map((id) => w.projects[id])
      .find((p) => p.deptId === seat.deptId);
    if (!project) return null;
    const ticketId = `T-${2000 + this.seq}`;
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "ticket.created",
      ticket: {
        id: ticketId,
        projectId: project.id,
        deptId: seat.deptId,
        kind: tpl.kind,
        title: tpl.title,
        state: "ready",
        assignee: seat.id,
        reviewer: this.findReviewer(seat)?.id,
        priority: this.rng.int(1, 3) as 1 | 2 | 3,
        attempt: 0,
        evidence: false,
        costUsd: 0,
        createdAt: w.clock,
        updatedAt: w.clock,
      },
    });
    return { ticketId, steps: tpl.steps, tool: tpl.tool, icon: tpl.icon };
  }

  private findReviewer(seat: Seat): Seat | undefined {
    const others = seatsOf(this.world, seat.deptId).filter((s) => s.id !== seat.id);
    const idle = others.filter((s) => s.status === "idle");
    const pool = idle.length ? idle : others;
    return pool.length ? pool[this.rng.int(0, pool.length - 1)] : undefined;
  }

  private begin(seatId: string, seat: Seat): void {
    const picked = this.pickTicket(seat);
    if (!picked) {
      this.cooldown.set(seatId, this.world.clock + 6000);
      return;
    }
    this.emit({
      id: this.nid("ev"),
      ts: this.world.clock,
      source: "sim",
      t: "turn.start",
      seatId,
      ticketId: picked.ticketId,
      activity: picked.steps[0],
    });
    this.emit({
      id: this.nid("ev"),
      ts: this.world.clock,
      source: "sim",
      t: "ticket.state",
      ticketId: picked.ticketId,
      state: "in_progress",
    });
    this.acts.set(seatId, {
      phase: "run",
      ticketId: picked.ticketId,
      stepIdx: 0,
      steps: picked.steps,
      tool: picked.tool,
      icon: picked.icon,
      nextAt: this.world.clock + this.rng.int(900, 2200),
    });
  }

  private target(): string {
    return this.rng.pick(TOOL_TARGETS);
  }

  private runStep(seatId: string, seat: Seat, act: Act): void {
    const w = this.world;
    const stepText = act.steps[Math.min(act.stepIdx, act.steps.length - 1)];
    const isLast = act.stepIdx >= act.steps.length - 1;
    const reservedPool = RESERVED_BY_DEPT[seat.deptId] ?? RESERVED_BY_DEPT.dev;
    // Reserved actions are rare by nature, but the wait for sign-off is one of the
    // real pressures of the job — often enough that a few desks are always parked.
    // A floor that has just delivered is left alone: no new reserved work while
    // the department is winding down.
    const windingDown = (this.windDown.get(seat.deptId) ?? 0) > w.clock;
    const wantsReserved =
      isLast && !windingDown && this.rng.chance(0.1) && w.clock - this.lastApprovalAt > 5 * MIN;

    if (wantsReserved) {
      const r = reservedPool[this.rng.int(0, reservedPool.length - 1)];
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "tool.use",
        seatId,
        ticketId: act.ticketId,
        tool: r.tool,
        target: r.target,
        reserved: r.cls,
      });
      const card = this.createApproval(seat, act.ticketId);
      act.phase = card ? "await" : "run";
      act.approvalId = card?.id;
      act.nextAt = w.clock + 800;
      return;
    }

    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "turn.step",
      seatId,
      ticketId: act.ticketId,
      text: isLast ? `${stepText} · done` : stepText,
      icon: act.icon,
    });
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "tool.use",
      seatId,
      ticketId: act.ticketId,
      tool: act.tool,
      target: this.target(),
    });

    if (isLast) this.completeRun(seatId, seat, act);
    else {
      act.stepIdx += 1;
      act.nextAt = w.clock + this.rng.int(1100, 2600);
    }
  }

  private completeRun(seatId: string, seat: Seat, act: Act): void {
    const w = this.world;
    const model = modelFor(seat.brain, seat.tier);
    const tokensOut = Math.round(this.rng.range(600, 4200));
    const tokensIn = Math.round(tokensOut * this.rng.range(6, 18));
    const usd = (tokensIn * model.inPerMTok + tokensOut * model.outPerMTok) / 1_000_000;
    // how they feel is part of how well they work — stress, anger and a
    // scattered focus cost real pass rate; energy and morale buy it back
    const a = seat.affect;
    const pressure =
      a.stress * 0.42 +
      a.anger * 0.3 +
      (0.5 - a.focus) * 0.35 +
      (0.5 - a.morale) * 0.2 -
      (a.energy - 0.5) * 0.15;
    const base = seat.brain === "teacher" ? 0.93 : 0.82;
    const ok = this.rng.chance(Math.min(0.985, Math.max(0.45, base - pressure * 0.24)));
    const tool = act.tool;
    const ticket = w.tickets[act.ticketId];

    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "run.completed",
      run: {
        id: this.nid("run"),
        seatId,
        deptId: seat.deptId,
        ticketId: act.ticketId,
        ts: w.clock,
        model: model.id,
        teacher: model.brain === "teacher",
        tier: seat.tier,
        usd,
        tokensIn,
        tokensOut,
        ms: this.rng.int(2400, 42000),
        outcome: ok ? "ok" : "fail",
        summary: act.steps[act.steps.length - 1],
        tool,
      },
    });

    this.acts.delete(seatId);

    if (!ticket) {
      this.cooldown.set(seatId, w.clock + 5000);
      return;
    }

    if (!ok) {
      const attempt = ticket.attempt + 1;
      // A single miss is ordinary. It is the repeat miss, the rework, that stings —
      // and at 1s = 1min a seat turns over several runs a second, so anything
      // bigger than this would drown the appraisal out entirely.
      if (attempt >= 2) {
        this.spike(
          seat,
          { stress: 0.02, anger: 0.03, mood: -0.04, morale: -0.02, focus: -0.02 },
          `rework #${attempt} on “${ticket.title}”`,
          "spike",
        );
      } else {
        this.spike(seat, { stress: 0.004, anger: 0.005, mood: -0.006 });
      }
      if (attempt >= 3) {
        // A miss that keeps missing is a work problem, not a welfare one: it is
        // the ticket that failed, and the care policy is not the lever for it.
        // Counting it as someone coming apart taught the org the wrong lesson.
        this.spike(
          seat,
          { stress: 0.1, anger: 0.12, morale: -0.1, mood: -0.14 },
          `escalated “${ticket.title}” past the rework cap`,
          "spike",
        );
        this.emit({
          id: this.nid("ev"),
          ts: w.clock,
          source: "sim",
          t: "ticket.state",
          ticketId: ticket.id,
          state: "escalated",
          attempt,
          note: "rework cap hit",
        });
        this.cooldown.set(seatId, w.clock + 12000);
      } else {
        this.emit({
          id: this.nid("ev"),
          ts: w.clock,
          source: "sim",
          t: "ticket.state",
          ticketId: ticket.id,
          state: "rework",
          attempt,
        });
        this.cooldown.set(seatId, w.clock + 4000);
      }
      return;
    }

    // Shipping another ticket is routine, and at this clock a seat ships several a
    // second. Routine outcomes are already carried by the appraisal targets; keeping
    // a spike here would just pin mood to the ceiling.

    const reviewer = ticket.reviewer ? w.seats[ticket.reviewer] : undefined;
    const freeReviewer =
      reviewer && reviewer.status === "idle" ? reviewer : this.findReviewer(seat);
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "ticket.state",
      ticketId: ticket.id,
      state: "in_review",
      evidence: false,
    });

    if (freeReviewer && freeReviewer.id !== seatId) {
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "handoff",
        fromSeatId: seatId,
        toSeatId: freeReviewer.id,
        ticketId: ticket.id,
        kind: "review",
      });
      this.acts.set(freeReviewer.id, {
        phase: "review",
        ticketId: ticket.id,
        stepIdx: 0,
        steps: [],
        tool: "REVIEW",
        icon: "◨",
        nextAt: w.clock + this.rng.int(1800, 4200),
        reviewed: 0,
      });
    } else {
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "ticket.state",
        ticketId: ticket.id,
        state: "done",
        evidence: true,
      });
      this.shipped(ticket);
    }
    this.cooldown.set(seatId, w.clock + this.rng.int(3000, 9000));
  }

  private reviewStep(seatId: string, act: Act): void {
    const w = this.world;
    act.reviewed = (act.reviewed ?? 0) + 1;
    if (act.reviewed < 2) {
      this.emit({
        id: this.nid("ev"),
        ts: w.clock,
        source: "sim",
        t: "turn.step",
        seatId,
        ticketId: act.ticketId,
        text: act.reviewed === 1 ? "checking evidence" : "diff review",
        icon: "◨",
      });
      act.nextAt = w.clock + this.rng.int(1200, 2600);
      return;
    }
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "ticket.state",
      ticketId: act.ticketId,
      state: "done",
      evidence: true,
    });
    const shipped = w.tickets[act.ticketId];
    if (shipped) this.shipped(shipped);
    // reviewing a colleague's work is quiet, unglamorous labour — the appraisal
    // already has them in a reviewing frame of mind, so no spike is warranted
    this.emit({
      id: this.nid("ev"),
      ts: w.clock,
      source: "sim",
      t: "seat.status",
      seatId,
      status: "idle",
      activity: undefined,
    });
    this.acts.delete(seatId);
    this.cooldown.set(seatId, w.clock + this.rng.int(2000, 7000));
  }

  private tick(): void {
    if (this.paused || !this.world.booted) {
      this.lastReal = performance.now();
      return;
    }
    const nowReal = performance.now();
    const dt = Math.min(500, nowReal - this.lastReal);
    this.lastReal = nowReal;
    this.world.clock += dt * 60 * this.speed;

    const w = this.world;
    const ids = w.seatOrder;

    // feelings drift every tick, reported in batches
    this.affectTick(dt);

    // and the org reviews how it is looking after people
    this.learn();

    // the org signs its own routine reserved actions, and signs off finished work
    for (const [id, at] of this.delegated) {
      if (w.clock < at) continue;
      this.delegated.delete(id);
      const card = w.approvals[id];
      if (!card || card.state !== "pending" || card.critical) continue;
      this.delegateDecision(card);
    }
    this.goalCheckAt += dt * 60 * this.speed;
    if (this.goalCheckAt >= 5 * MIN) {
      this.goalCheckAt = 0;
      this.signOffGoals();
    }

    // a critical card waits for a person. If none comes, the answer is no — an
    // unanswered card must never quietly become consent.
    const expired = w.approvalOrder
      .map((id) => w.approvals[id])
      .filter((a): a is Approval =>
        Boolean(a && a.state === "pending" && a.critical && w.clock >= a.expiresAt),
      );
    for (const card of expired) {
      this.settle(card.id, "denied", "nexus-core", "expired without a decision — the vault held");
    }

    for (const id of ids) {
      const seat = w.seats[id];
      if (!seat || seat.status === "offline" || seat.away) continue;
      const act = this.acts.get(id);

      if (!act) {
        const free = this.cooldown.get(id) ?? 0;
        if (w.clock >= free && seat.status === "idle") this.begin(id, seat);
        continue;
      }

      if (w.clock < act.nextAt) continue;
      if (act.phase === "await") continue;
      if (act.phase === "review") {
        this.reviewStep(id, act);
        continue;
      }
      this.runStep(id, seat, act);
    }

    // operator-independent approval trickle. The backlog it guards against is
    // the routine queue; critical cards waiting on the CEO must not stop the
    // company from raising the next one.
    const routine = w.approvalOrder
      .map((id) => w.approvals[id])
      .filter((a) => a?.state === "pending" && !a.critical).length;
    this.approvalClock += dt * 60 * this.speed;
    if (this.approvalClock > 1_200_000 && routine < 3) {
      this.approvalClock = 0;
      const active = ids.map((id) => w.seats[id]).filter((s) => s.status === "working");
      const target = active[this.rng.int(0, Math.max(0, active.length - 1))];
      if (target) this.createApproval(target);
    }

    // keep the world from growing unbounded
    if (w.fx.length) w.fx.length = 0;
  }
}
