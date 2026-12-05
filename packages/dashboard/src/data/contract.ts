/**
 * The wire contract between a data source and the console.
 *
 * Two producers implement this today:
 *   - `sim`   — a deterministic, seeded company simulation (default for now)
 *   - `vault` — the real Nexus runtime (`org_*` / `work_*` tables over SSE)
 *
 * Both emit the same append-only event stream, and every panel is derived from
 * that stream alone, so switching sources never touches the UI.
 */

export type Id = string;

/* ------------------------------------------------------------------ *
 * Org
 * ------------------------------------------------------------------ */

export type DeptStatus = "live" | "staffing" | "gated" | "planned";

export interface Department {
  id: Id;
  name: string;
  short: string;
  wave: 1 | 2 | 3;
  status: DeptStatus;
  charter: string;
  /** world-space room plate on the office floor */
  x: number;
  y: number;
  w: number;
  h: number;
  hue: number;
  headSeatId?: Id;
}

export type SeatStatus =
  "offline" | "idle" | "working" | "reviewing" | "awaiting_approval" | "blocked";

export type Tier = "G0" | "G1" | "G2" | "G3";
export type BrainKind = "teacher" | "specialist" | "own";

/** Where a seat is when it is not at its desk. */
export type Away = "quiet_room" | "coffee" | "walk" | "leave";

/**
 * Long-lived emotional state. These are not cosmetics: the console derives
 * behaviour from them (burnout rotation, escalation thresholds, support
 * routing), and the runtime must keep them for the seat, not per turn.
 */
export interface Affect {
  /** -1 miserable … +1 elated */
  mood: number;
  /** 0 composed … 1 panicking */
  stress: number;
  /** 0 spent … 1 fresh */
  energy: number;
  /** 0 scattered … 1 locked in */
  focus: number;
  /** 0 patient … 1 furious */
  anger: number;
  /** 0 disengaged … 1 committed */
  morale: number;
}

/**
 * The five channels an agent perceives its own working conditions through.
 * Loads, not feelings: 0 quiet … 1 saturated.
 */
export interface SenseLoad {
  /** screen/diff/context volume in front of them */
  sight: number;
  /** open-plan noise, alerts, pings */
  hearing: number;
  /** input intensity — typing, tool churn */
  touch: number;
  /** body sense: fatigue, tension, hunger */
  interoception: number;
  /** belonging and fairness toward the team */
  social: number;
}

/**
 * How the company looks after its people. These are operating *policy*, not
 * constants: the runtime moves them from what the floor has actually lived
 * through, and every move is emitted as a `policy` event so a human can audit
 * the reasoning later. A vault that has been running for a year should not have
 * the same care rules it booted with.
 */
export type PolicyKey = "supportAt" | "breakEvery" | "leaveAt" | "recoveryShare";

export interface PolicyState {
  /** distress at which a teammate steps in unasked */
  supportAt: number;
  /** clock-ms of work between breaks before one is offered */
  breakEvery: number;
  /** distress at which a seat is allowed to ask for time off */
  leaveAt: number;
  /** share of a crew that steps out to wind down after a delivery */
  recoveryShare: number;
  updatedAt: number;
  /** how many times the policy has been revised */
  changes: number;
  /** 0..1 how much evidence backed the latest revision */
  confidence: number;
}

/**
 * What a company that has never run a day believes about looking after people.
 * These are not numbers a human tuned: they are deliberately the naive beliefs
 * a new org would start from — an hourly break, care only offered once someone
 * is visibly struggling, leave that is hard to ask for. The point of the policy
 * loop is that the floor teaches the org better than this within its first day.
 */
export const DEFAULT_POLICY: PolicyState = {
  supportAt: 0.34,
  breakEvery: 60 * 60_000,
  leaveAt: 0.42,
  recoveryShare: 0.1,
  updatedAt: 0,
  changes: 0,
  confidence: 0,
};

/**
 * The band each knob is allowed to move inside. A company may learn to be more
 * attentive than its charter; it may not learn to be less attentive, and it may
 * not drive a knob to a value that stops care from happening at all. Keeping
 * these here (not inside the sim) means the console can show a human the whole
 * range the org has been exploring.
 */
export const POLICY_BOUNDS: Record<PolicyKey, { min: number; max: number }> = {
  supportAt: { min: 0.26, max: 0.34 },
  breakEvery: { min: 12 * 60_000, max: 60 * 60_000 },
  leaveAt: { min: 0.36, max: 0.55 },
  recoveryShare: { min: 0.08, max: 0.5 },
};

export interface Seat {
  id: Id;
  codename: string;
  roleId: string;
  roleLabel: string;
  deptId: Id;
  /** deterministic art seed: skin, hair, outfit, accessory */
  avatarSeed: number;
  tier: Tier;
  brain: BrainKind;
  status: SeatStatus;
  currentTicketId?: Id;
  activity?: string;
  since: number;
  runs: number;
  passRate: number;
  costPerRun: number;
  violations: number;
  skills: string[];
  standing: boolean;
  /** how the seat feels right now */
  affect: Affect;
  /** what the seat is perceiving right now */
  sense: SenseLoad;
  /** set while the seat is away from its desk recovering */
  away?: Away;
}

/* ------------------------------------------------------------------ *
 * Work
 * ------------------------------------------------------------------ */

export type GoalState = "draft" | "active" | "at_risk" | "awaiting_signoff" | "done";

export interface Goal {
  id: Id;
  title: string;
  charter: string;
  priority: 0 | 1 | 2 | 3;
  state: GoalState;
  progress: number;
  budgetUsd: number;
  spentUsd: number;
  deadline: number;
  leadDeptId: Id;
}

export type TicketState =
  | "draft"
  | "ready"
  | "in_progress"
  | "in_review"
  | "blocked"
  | "awaiting_approval"
  | "done"
  | "rework"
  | "escalated"
  | "cancelled";

export type TicketKind =
  "epic" | "task" | "review" | "contract" | "staffing" | "escalation" | "retro";

export interface Ticket {
  id: Id;
  projectId: Id;
  deptId: Id;
  kind: TicketKind;
  title: string;
  state: TicketState;
  assignee?: Id;
  reviewer?: Id;
  priority: 0 | 1 | 2 | 3;
  attempt: number;
  evidence: boolean;
  costUsd: number;
  createdAt: number;
  updatedAt: number;
}

export interface Project {
  id: Id;
  goalId: Id;
  deptId: Id;
  title: string;
  state: GoalState;
  progress: number;
  hue: number;
  ticketIds: Id[];
}

/* ------------------------------------------------------------------ *
 * Money
 * ------------------------------------------------------------------ */

export type MoneyDim = "llm_usd" | "compute_usd" | "external_usd" | "seat_hours";

export interface Envelope {
  id: Id;
  scope: "company" | "department" | "goal" | "team";
  name: string;
  deptId?: Id;
  llmUsd: number;
  computeUsd: number;
  externalUsd: number;
  seatHours: number;
  capLlmUsd: number;
  capComputeUsd: number;
  capExternalUsd: number;
  capSeatHours: number;
}

export type ReservedClass = "money" | "deploy" | "credential" | "publish" | "trade" | "destructive";

export type ApprovalKind = ReservedClass | "policy";

export interface Approval {
  id: Id;
  kind: ApprovalKind;
  subject: string;
  detail: string;
  usd?: number;
  risk: "low" | "medium" | "high";
  createdAt: number;
  expiresAt: number;
  state: "pending" | "approved" | "denied" | "expired";
  seatId: Id;
  deptId: Id;
  /**
   * True when this card is above the delegation line and therefore waits for
   * the CEO. Everything else is signed by the department head that owns the
   * envelope — see `classify()` in `approvals.ts` for the line itself.
   */
  critical?: boolean;
  /** who settled it: a head's codename, `ceo`, or `nexus-core` on expiry */
  decidedBy?: string;
  /** the authority the decision was taken under, in one line */
  decision?: string;
  /** always restated from vault data, never free model text */
  restatedFrom: string;
}

/* ------------------------------------------------------------------ *
 * Traces
 * ------------------------------------------------------------------ */

export interface Run {
  id: Id;
  seatId: Id;
  deptId: Id;
  ticketId: Id;
  ts: number;
  model: string;
  teacher: boolean;
  tier: Tier;
  usd: number;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  outcome: "ok" | "fail" | "rework";
  summary: string;
  tool: string;
}

export interface AuditEvent {
  seq: number;
  ts: number;
  actor: string;
  action: string;
  hashPrev: string;
  hash: string;
}

export interface TaskType {
  id: Id;
  label: string;
  deptId: Id;
  level: 0 | 1 | 2 | 3;
  shadowRuns: number;
  heldOutPass: number;
  assistedRuns: number;
  costPerRun: number;
  teacherShare: number;
  trend: number[];
}

export interface DailyPoint {
  day: string;
  usd: number;
  runs: number;
  teacherRuns: number;
  ticketsDone: number;
}

/* ------------------------------------------------------------------ *
 * Events
 * ------------------------------------------------------------------ */

export type EventSource = "sim" | "vault" | "claude-code" | "qoder";

interface Base {
  id: Id;
  ts: number;
  source: EventSource;
}

export interface CompanyBoot extends Base {
  t: "company.boot";
  departments: Department[];
  seats: Seat[];
  goals: Goal[];
  projects: Project[];
  tickets: Ticket[];
  envelopes: Envelope[];
  taskTypes: TaskType[];
  daily: DailyPoint[];
  /** what the org already believes about looking after people, if it has run before */
  policy?: PolicyState;
}

export interface SeatStatusEvent extends Base {
  t: "seat.status";
  seatId: Id;
  status: SeatStatus;
  activity?: string;
}

export interface TicketCreated extends Base {
  t: "ticket.created";
  ticket: Ticket;
}

export interface TicketStateEvent extends Base {
  t: "ticket.state";
  ticketId: Id;
  state: TicketState;
  attempt?: number;
  evidence?: boolean;
  note?: string;
}

export interface TicketAssign extends Base {
  t: "ticket.assign";
  ticketId: Id;
  seatId: Id;
  reviewerId?: Id;
}

export interface TurnStart extends Base {
  t: "turn.start";
  seatId: Id;
  ticketId: Id;
  activity: string;
}

export interface TurnStep extends Base {
  t: "turn.step";
  seatId: Id;
  ticketId: Id;
  text: string;
  icon: string;
}

export interface ToolUse extends Base {
  t: "tool.use";
  seatId: Id;
  ticketId: Id;
  tool: string;
  target: string;
  reserved?: ReservedClass;
}

export interface RunCompleted extends Base {
  t: "run.completed";
  run: Run;
}

export interface Handoff extends Base {
  t: "handoff";
  fromSeatId: Id;
  toSeatId: Id;
  ticketId: Id;
  kind: "review" | "contract";
}

export interface EnvelopeSpend extends Base {
  t: "envelope.spend";
  deptId: Id;
  dim: MoneyDim;
  amount: number;
}

export interface ApprovalCreated extends Base {
  t: "approval.created";
  approval: Approval;
}

export interface ApprovalResolved extends Base {
  t: "approval.resolved";
  approvalId: Id;
  state: "approved" | "denied" | "expired";
  by: string;
  /** which delegated authority, or which of the CEO's rules, this was decided under */
  note?: string;
}

export interface GoalProgress extends Base {
  t: "goal.progress";
  goalId: Id;
  progress: number;
  state: GoalState;
  spentUsd: number;
  /** who signed the goal off — a head signs their own department's work */
  by?: string;
  note?: string;
}

export interface FxEvent extends Base {
  t: "fx";
  kind: "packet" | "spark" | "celebrate" | "alert";
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  hue?: number;
}

/**
 * A deliberate change in how a seat feels. Sources report the *resulting*
 * values (or deltas) rather than the console guessing them, because the real
 * runtime owns the appraisal logic — the console only renders and clamps.
 */
export interface SeatAffectEvent extends Base {
  t: "seat.affect";
  seatId: Id;
  delta?: Partial<Affect>;
  set?: Partial<Affect>;
  sense?: Partial<SenseLoad>;
  away?: Away | null;
  /** short human-readable cause, e.g. "second rework on T-1042" */
  reason?: string;
  kind?: "spike" | "relief" | "support" | "burnout" | "celebrate";
}

/** One teammate deliberately helping another — the social half of the model. */
export interface SupportGiven extends Base {
  t: "support";
  fromSeatId: Id;
  toSeatId: Id;
  kind: "cover" | "review" | "coach" | "break";
  note?: string;
}

/**
 * The floor acknowledging work in public. A delivery is not just a green
 * ticket count: the people who did it get thanked, together, in front of
 * everyone. The runtime owns *why* the ritual happened; the console shows it.
 */
export interface RitualEvent extends Base {
  t: "ritual";
  kind: "delivery" | "milestone" | "welcome" | "retro";
  deptId: Id;
  seatIds: Id[];
  title: string;
  detail: string;
  /** the room should visibly celebrate this one */
  party: boolean;
  /** what the gratitude cost the company, in usd */
  costUsd: number;
}

/**
 * Time off. Requested by the seat, granted by a head of department — a
 * respectful manager signs it, and only refuses when the floor would be left
 * unable to work.
 */
export interface LeaveEvent extends Base {
  t: "leave";
  seatId: Id;
  state: "requested" | "granted" | "declined" | "started" | "ended";
  /** company hours away */
  hours: number;
  reason: string;
  /** who signed it — a person, not the seat asking for itself */
  by?: string;
}

/** The company revising its own care policy from what it has lived through. */
export interface PolicyEvent extends Base {
  t: "policy";
  key: PolicyKey;
  from: number;
  to: number;
  reason: string;
  /** 0..1 how much evidence backed the revision */
  confidence: number;
}

/**
 * Host machine telemetry. In the sim these come from a dev-only probe of the
 * real machine; in production the vault control plane reports the boxes it
 * schedules onto, so the panel is identical in both modes.
 */
export interface HostMetricsEvent extends Base {
  t: "host.metrics";
  /** false when the probe could not read the machine on this tick */
  reachable: boolean;
  /**
   * When the box was actually read, on the wall clock. `ts` places the event on
   * the company timeline like everything else; this is the only field here that
   * is about real time, because "this reading is 2 seconds old" is a statement
   * about the machine, not about the company.
   */
  observedAt?: number;
  cpu?: number;
  cores?: number[];
  memUsed?: number;
  memTotal?: number;
  gpu?: { name: string; util: number; memUsed: number; memTotal: number } | null;
  disk?: { used: number; total: number } | null;
  netRx?: number;
  netTx?: number;
  loadAvg?: [number, number, number];
  uptime?: number;
  /** bytes resident for the console's own node process, if reported */
  selfRss?: number;
  hostname?: string;
  platform?: string;
}

export type TraceEvent =
  | CompanyBoot
  | SeatStatusEvent
  | TicketCreated
  | TicketStateEvent
  | TicketAssign
  | TurnStart
  | TurnStep
  | ToolUse
  | RunCompleted
  | Handoff
  | EnvelopeSpend
  | ApprovalCreated
  | ApprovalResolved
  | GoalProgress
  | SeatAffectEvent
  | SupportGiven
  | RitualEvent
  | LeaveEvent
  | PolicyEvent
  | HostMetricsEvent
  | FxEvent;

/** Every source — simulated or real — implements this. */
export interface TraceSource {
  readonly kind: EventSource;
  readonly label: string;
  /**
   * True when the stream already carries the box's own `host.metrics`. A
   * replayed recording does: probing the *current* machine would splice live
   * numbers into last week's company, so the local probe stays off.
   */
  readonly selfContained?: boolean;
  /**
   * True when this stream is reality arriving at its own pace. A live company
   * cannot be run at 4x, so the console hides playback controls for it; a
   * simulated or replayed one owns its clock and can.
   */
  readonly live?: boolean;
  start(): void;
  stop(): void;
  subscribe(fn: (e: TraceEvent) => void): () => void;
}

/** Sources that accept operator input (the sim does; vault does via its API). */
export interface ControllableSource extends TraceSource {
  setSpeed(multiplier: number): void;
  getSpeed(): number;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  nudge(seatId: Id): void;
  /** operator asks the source to route a teammate over to help this seat */
  comfort(seatId: Id): void;
  resign(approvalId: Id, state: "approved" | "denied"): void;
  killSwitch(): void;
}
