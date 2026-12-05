import type {
  Approval,
  AuditEvent,
  DailyPoint,
  Department,
  Envelope,
  Goal,
  PolicyState,
  Project,
  Run,
  Seat,
  TaskType,
  Ticket,
} from "./contract";
import type {
  World,
  HostState,
  LeaveMoment,
  MoodMoment,
  PolicyMoment,
  RitualMoment,
  SupportMoment,
} from "../sim/world";
import { distress, moodWord, welfare, type Welfare } from "./affect";
import { isCritical } from "./approvals";

export type Mode = "floor" | "work" | "money" | "govern" | "people" | "host" | "learn" | "setup";

export type Tone = "neutral" | "good" | "warn" | "bad" | "accent";

export interface Kpi {
  id: string;
  label: string;
  value: string;
  unit?: string;
  sub: string;
  tone: Tone;
  spark?: number[];
  fill?: number;
}

export interface DeptView {
  dept: Department;
  seats: Seat[];
  head?: Seat;
  active: number;
  working: number;
  wip: number;
  blocked: number;
  spend: number;
  cap: number;
  load: number;
  openTickets: number;
}

export interface UiSnapshot {
  rev: number;
  clock: number;
  booted: boolean;
  sourceLabel: string;
  paused: boolean;
  speed: number;
  /** the stream is reality: it cannot be fast-forwarded, so no playback controls */
  live: boolean;

  kpis: Kpi[];
  departments: DeptView[];
  seats: Seat[];
  people: PersonView[];
  morale: { avg: number; stress: number; frayed: number; away: number; supports: number };
  moods: MoodMoment[];
  supports: SupportMoment[];
  rituals: RitualMoment[];
  leaves: LeaveMoment[];
  policy: PolicyState;
  policyChanges: PolicyMoment[];
  delivered: number;
  host: HostState;
  runs: Run[];
  tickets: Ticket[];
  goals: Goal[];
  projects: Project[];
  envelopes: Envelope[];
  approvals: Approval[];
  /** decisions the organisation took on its own authority */
  approvalsAuto: number;
  /** finished goals a head signed off */
  goalsSignedOff: number;
  taskTypes: TaskType[];
  audit: AuditEvent[];
  daily: DailyPoint[];
  throughput: number[];
  spend: World["spend"];
  totalSeats: number;
  onlineSeats: number;
  killSwitch: boolean;
}

export interface PersonView {
  seat: Seat;
  dept?: Department;
  state: Welfare;
  /** 0..1 how badly they need help */
  need: number;
  word: string;
}

const OPEN_STATES = new Set(["in_progress", "in_review", "awaiting_approval", "ready", "rework"]);

export function openTicketCount(w: World): number {
  return w.ticketOrder.reduce((acc, id) => {
    const t = w.tickets[id];
    return t && OPEN_STATES.has(t.state) ? acc + 1 : acc;
  }, 0);
}

function throughputSeries(w: World): number[] {
  const tail = w.throughput.slice(-40).map((b) => b.count);
  while (tail.length < 40) tail.unshift(0);
  return tail;
}

export function buildSnapshot(
  w: World,
  meta: {
    sourceLabel: string;
    paused: boolean;
    speed: number;
    live: boolean;
  },
): UiSnapshot {
  const seats = w.seatOrder.map((id) => w.seats[id]);
  const runs = w.runs.slice(0, 120);
  const tickets = w.ticketOrder.map((id) => w.tickets[id]);
  const goals = w.goalOrder.map((id) => w.goals[id]);
  const projects = w.projectOrder.map((id) => w.projects[id]);
  const envelopes = w.envelopeOrder.map((id) => w.envelopes[id]);
  const approvals = (() => {
    const cards = w.approvalOrder
      .map((id) => w.approvals[id])
      .filter(
        (a) => a && (a.state === "pending" || a.state === "approved" || a.state === "denied"),
      );
    // Every card still waiting on the CEO has to be in the snapshot, whatever
    // the history behind it. Routine cards are settled within minutes, so the
    // list only has to be ordered, not larger.
    return [
      ...cards.filter((a) => a.state === "pending"),
      ...cards.filter((a) => a.state !== "pending"),
    ].slice(0, 24);
  })();
  const online = seats.filter((s) => s.status !== "offline");

  const people: PersonView[] = online
    .map((s) => ({
      seat: s,
      dept: w.departments[s.deptId],
      state: welfare(s.affect),
      need: distress(s.affect),
      word: moodWord(s.affect),
    }))
    .sort((a, b) => b.need - a.need);

  const morale = {
    avg: people.length ? people.reduce((a, p) => a + p.seat.affect.morale, 0) / people.length : 0,
    stress: people.length
      ? people.reduce((a, p) => a + p.seat.affect.stress, 0) / people.length
      : 0,
    frayed: people.filter((p) => p.state === "burning" || p.state === "spent").length,
    away: seats.filter((s) => s.away).length,
    supports: w.supports.length,
  };

  const departments: DeptView[] = w.deptOrder.map((id) => {
    const dept = w.departments[id];
    const dSeats = seats.filter((s) => s.deptId === id);
    const env = envelopes.find((e) => e.deptId === id);
    const active = dSeats.filter((s) => s.status !== "offline").length;
    const working = dSeats.filter((s) => s.status === "working" || s.status === "reviewing").length;
    const blocked = dSeats.filter(
      (s) => s.status === "blocked" || s.status === "awaiting_approval",
    ).length;
    const openTickets = tickets.filter((t) => t.deptId === id && OPEN_STATES.has(t.state)).length;
    return {
      dept,
      seats: dSeats,
      head: dept.headSeatId ? w.seats[dept.headSeatId] : undefined,
      active,
      working,
      wip: working,
      blocked,
      spend: env?.llmUsd ?? 0,
      cap: env?.capLlmUsd ?? 1,
      load: env ? env.llmUsd / env.capLlmUsd : 0,
      openTickets,
    };
  });

  const teacherShare = w.spend.runs ? w.spend.teacherRuns / w.spend.runs : 0;
  const awaiting = goals.filter((g) => g.state === "awaiting_signoff").length;
  // Only critical cards should ever be pending. Counting the critical ones (rather
  // than everything pending) means a source that has not learnt the delegation
  // line yet cannot silently park routine work in the CEO's inbox.
  const pendingApprovals = approvals.filter((a) => a.state === "pending" && isCritical(a)).length;
  const tput = throughputSeries(w);
  const todaySeries = w.daily.slice(-14).map((d) => d.usd);

  const kpis: Kpi[] = [
    {
      id: "goals",
      label: "Active goals",
      value: `${goals.filter((g) => g.state === "active" || g.state === "at_risk").length}`,
      unit: `/ ${goals.length}`,
      sub: awaiting
        ? `${awaiting} being signed off by its head`
        : `${Math.max(w.goalsSignedOff, goals.filter((g) => g.state === "done").length)} signed off by the org`,
      tone: awaiting ? "warn" : "neutral",
    },
    {
      id: "tickets",
      label: "Tickets in flight",
      value: `${openTicketCount(w)}`,
      sub: `${tickets.filter((t) => t.state === "blocked").length} blocked · ${tickets.filter((t) => t.state === "escalated").length} escalated`,
      tone: tickets.some((t) => t.state === "escalated") ? "bad" : "neutral",
      spark: tput,
    },
    {
      id: "spend",
      label: "Spend today",
      value: `$${Math.round(w.spend.today).toLocaleString()}`,
      sub: `$${Math.round(w.spend.period).toLocaleString()} of $26,000 period`,
      tone: w.spend.period / 26000 > 0.9 ? "bad" : w.spend.period / 26000 > 0.75 ? "warn" : "good",
      fill: Math.min(1, w.spend.period / 26000),
      spark: todaySeries,
    },
    {
      id: "teacher",
      label: "Teacher dependence",
      value: `${Math.round(teacherShare * 100)}%`,
      sub: `${w.spend.ownRuns} runs on own brains`,
      tone: teacherShare > 0.7 ? "warn" : "good",
    },
    {
      id: "approvals",
      label: "Awaiting you",
      value: `${pendingApprovals}`,
      sub: pendingApprovals
        ? "critical · cannot be undone"
        : `${w.approvalsAuto} decided by the org`,
      tone: pendingApprovals > 1 ? "bad" : pendingApprovals ? "warn" : "good",
    },
    {
      id: "people",
      label: "Team health",
      value: `${Math.round(morale.avg * 100)}%`,
      unit: "morale",
      sub: `${w.delivered} delivered · ${morale.frayed} frayed · ${morale.away} away`,
      tone:
        morale.avg < 0.4 || morale.frayed > 3
          ? "bad"
          : morale.avg < 0.62 || morale.frayed
            ? "warn"
            : "good",
      fill: morale.avg,
    },
  ];

  return {
    rev: w.rev,
    clock: w.clock,
    booted: w.booted,
    sourceLabel: meta.sourceLabel,
    paused: meta.paused,
    speed: meta.speed,
    live: meta.live,
    kpis,
    departments,
    seats,
    people,
    morale,
    moods: w.moods,
    supports: w.supports,
    rituals: w.rituals,
    leaves: w.leaves,
    policy: w.policy,
    policyChanges: w.policyChanges,
    delivered: w.delivered,
    host: w.host,
    runs,
    tickets,
    goals,
    projects,
    envelopes,
    approvals,
    approvalsAuto: w.approvalsAuto,
    goalsSignedOff: w.goalsSignedOff,
    taskTypes: w.taskTypes,
    audit: w.audit,
    daily: w.daily,
    throughput: tput,
    spend: w.spend,
    totalSeats: seats.length,
    onlineSeats: online.length,
    killSwitch: w.killSwitch,
  };
}
