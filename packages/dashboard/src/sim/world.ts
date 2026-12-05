import type {
  Approval,
  AuditEvent,
  DailyPoint,
  Department,
  Envelope,
  Goal,
  Id,
  PolicyKey,
  PolicyState,
  Project,
  Run,
  Seat,
  TaskType,
  Ticket,
} from "../data/contract";
import { DEFAULT_POLICY } from "../data/contract";
import type { FxMarker } from "./fx";

export type { DailyPoint };

/** A remembered emotional beat — what the company would call a "moment". */
export interface MoodMoment {
  seq: number;
  ts: number;
  seatId: Id;
  kind: "spike" | "relief" | "support" | "burnout" | "celebrate";
  label: string;
  /** how unpleasant it was, 0..1 — used to rank the log */
  pain: number;
}

export interface SupportMoment {
  seq: number;
  ts: number;
  fromSeatId: Id;
  toSeatId: Id;
  kind: "cover" | "review" | "coach" | "break";
  note: string;
}

/** A company ritual that happened — a delivery party, a retro, a welcome. */
export interface RitualMoment {
  seq: number;
  ts: number;
  kind: "delivery" | "milestone" | "welcome" | "retro";
  deptId: Id;
  title: string;
  detail: string;
  seatIds: Id[];
  costUsd: number;
}

export interface LeaveMoment {
  seq: number;
  ts: number;
  seatId: Id;
  state: "requested" | "granted" | "declined" | "started" | "ended";
  hours: number;
  reason: string;
  by?: string;
}

/** One revision the org made to how it looks after people, with its reasoning. */
export interface PolicyMoment {
  seq: number;
  ts: number;
  key: PolicyKey;
  from: number;
  to: number;
  reason: string;
  confidence: number;
}

/** Rolling view of the machine the company actually runs on. */
export interface HostState {
  reachable: boolean;
  cpu: number;
  cores: number[];
  memUsed: number;
  memTotal: number;
  gpu: { name: string; util: number; memUsed: number; memTotal: number } | null;
  disk: { used: number; total: number } | null;
  netRx: number;
  netTx: number;
  loadAvg: [number, number, number];
  uptime: number;
  selfRss: number;
  hostname: string;
  platform: string;
  updatedAt: number;
  cpuHistory: number[];
  memHistory: number[];
  netHistory: number[];
  peakCpu: number;
  peakMem: number;
}

export interface World {
  rev: number;
  clock: number;
  booted: boolean;

  departments: Record<Id, Department>;
  deptOrder: Id[];
  seats: Record<Id, Seat>;
  seatOrder: Id[];

  goals: Record<Id, Goal>;
  goalOrder: Id[];
  projects: Record<Id, Project>;
  projectOrder: Id[];
  tickets: Record<Id, Ticket>;
  ticketOrder: Id[];

  envelopes: Record<Id, Envelope>;
  envelopeOrder: Id[];

  approvals: Record<Id, Approval>;
  approvalOrder: Id[];
  approvalsResolved: number;
  /** decisions the organisation took without the CEO — the delegation, counted */
  approvalsAuto: number;
  /** goals a department head signed off on its own authority */
  goalsSignedOff: number;

  taskTypes: TaskType[];

  runs: Run[];
  audit: AuditEvent[];
  daily: DailyPoint[];

  spend: {
    today: number;
    period: number;
    byDept: Record<Id, number>;
    byModel: Record<string, number>;
    teacherUsd: number;
    ownUsd: number;
    teacherRuns: number;
    ownRuns: number;
    runs: number;
  };
  throughput: { minute: number; count: number }[];

  moods: MoodMoment[];
  supports: SupportMoment[];
  rituals: RitualMoment[];
  leaves: LeaveMoment[];
  policyChanges: PolicyMoment[];
  /** how the org currently looks after people — the sim and the vault both obey this */
  policy: PolicyState;
  /** final work handed over, counted for the whole history of the session */
  delivered: number;
  host: HostState;

  fx: FxMarker[];
  killSwitch: boolean;
  lastAuditHash: string;
}

export function createWorld(): World {
  return {
    rev: 0,
    clock: 0,
    booted: false,
    departments: {},
    deptOrder: [],
    seats: {},
    seatOrder: [],
    goals: {},
    goalOrder: [],
    projects: {},
    projectOrder: [],
    tickets: {},
    ticketOrder: [],
    envelopes: {},
    envelopeOrder: [],
    approvals: {},
    approvalOrder: [],
    approvalsResolved: 0,
    approvalsAuto: 0,
    goalsSignedOff: 0,
    taskTypes: [],
    runs: [],
    audit: [],
    daily: [],
    spend: {
      today: 0,
      period: 0,
      byDept: {},
      byModel: {},
      teacherUsd: 0,
      ownUsd: 0,
      teacherRuns: 0,
      ownRuns: 0,
      runs: 0,
    },
    throughput: [],
    moods: [],
    supports: [],
    rituals: [],
    leaves: [],
    policyChanges: [],
    policy: { ...DEFAULT_POLICY },
    delivered: 0,
    host: {
      reachable: false,
      cpu: 0,
      cores: [],
      memUsed: 0,
      memTotal: 0,
      gpu: null,
      disk: null,
      netRx: 0,
      netTx: 0,
      loadAvg: [0, 0, 0],
      uptime: 0,
      selfRss: 0,
      hostname: "",
      platform: "",
      updatedAt: 0,
      cpuHistory: [],
      memHistory: [],
      netHistory: [],
      peakCpu: 0,
      peakMem: 0,
    },
    fx: [],
    killSwitch: false,
    lastAuditHash: "00000000",
  };
}

export const MAX_RUNS = 260;
export const MAX_AUDIT = 120;
export const MAX_FX = 96;
export const MAX_MOODS = 60;
export const MAX_SUPPORTS = 40;
export const MAX_RITUALS = 20;
export const MAX_LEAVES = 40;
export const MAX_POLICY_CHANGES = 24;
export const MAX_HOST_HISTORY = 90;

export function seatsOf(w: World, deptId: Id): Seat[] {
  return w.seatOrder.map((id) => w.seats[id]).filter((s) => s.deptId === deptId);
}

export function deptEnvelope(w: World, deptId: Id): Envelope | undefined {
  return w.envelopeOrder.map((id) => w.envelopes[id]).find((e) => e.deptId === deptId);
}

export function companyEnvelope(w: World): Envelope | undefined {
  return w.envelopes["env_company"];
}

export function ticketList(w: World): Ticket[] {
  return w.ticketOrder.map((id) => w.tickets[id]);
}

/** Cheap stable hash for the demo audit chain. Real vaultd uses SHA-256 chaining. */
export function chainHash(prev: string, seq: number, action: string): string {
  let h = 2166136261 ^ seq;
  const s = `${prev}|${seq}|${action}`;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
