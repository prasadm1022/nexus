import {
  DEPARTMENTS,
  DEPT_SPECS,
  CODENAMES,
  GOAL_SEEDS,
  TICKET_TEMPLATES,
  TASK_TYPE_SEEDS,
  SKILL_POOL,
} from "../data/casting";
import type {
  CompanyBoot,
  DailyPoint,
  Envelope,
  Goal,
  Project,
  Seat,
  TaskType,
  Ticket,
  TicketState,
  Tier,
} from "../data/contract";
import { createRng, type Rng } from "./rng";
import { normalise, normaliseSense } from "../data/affect";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function startOfDay(offset: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(9, 12, 0, 0);
  return d;
}

function dayLabel(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}`;
}

function pickTier(rng: Rng, index: number): { tier: Tier; brain: Seat["brain"] } {
  if (index === 0) return { tier: "G2", brain: "specialist" };
  if (index === 1) return { tier: "G2", brain: "teacher" };
  if (rng.chance(0.42)) return { tier: "G0", brain: "teacher" };
  return { tier: "G1", brain: "teacher" };
}

const DEPT_ENVELOPE_SEED: Record<
  string,
  { used: number; cap: number; computeUsed: number; computeCap: number }
> = {
  exec: { used: 820, cap: 1200, computeUsed: 210, computeCap: 800 },
  dev: { used: 3900, cap: 5200, computeUsed: 1420, computeCap: 4000 },
  rnd: { used: 2900, cap: 4200, computeUsed: 1180, computeCap: 5000 },
  hr: { used: 1750, cap: 2600, computeUsed: 320, computeCap: 1200 },
  ops: { used: 2100, cap: 3000, computeUsed: 980, computeCap: 2400 },
  security: { used: 2600, cap: 3200, computeUsed: 760, computeCap: 2200 },
  finance: { used: 1400, cap: 2000, computeUsed: 240, computeCap: 900 },
  qa: { used: 1100, cap: 1600, computeUsed: 410, computeCap: 1100 },
  data: { used: 900, cap: 1400, computeUsed: 280, computeCap: 900 },
};

const TICKET_STATE_WEIGHTS: TicketState[] = [
  "done",
  "done",
  "in_review",
  "in_progress",
  "ready",
  "draft",
  "blocked",
];

export function buildBootstrap(seed = 20261201): CompanyBoot {
  const rng = createRng(seed);
  const start = startOfDay(0);
  const clock = start.getTime();
  const names = [...CODENAMES];
  const takeName = () => names.splice(rng.int(0, names.length - 1), 1)[0] ?? "Anonymous";

  const departments = DEPARTMENTS.map((d) => ({ ...d }));
  const activeDepts = DEPT_SPECS.filter((d) => d.status === "live" || d.status === "staffing");

  /* ---- seats ------------------------------------------------------- */
  const seats: Seat[] = [];
  for (const spec of activeDepts) {
    for (let i = 0; i < spec.headcount; i += 1) {
      const { tier, brain } = pickTier(rng, i);
      const codename = takeName();
      // nobody starts neutral: leads carry load, G0 seats run on borrowed brains
      const load = (i === 0 ? 0.16 : 0) + (tier === "G0" ? 0.1 : 0);
      const seat: Seat = {
        id: `seat_${spec.id}_${i}`,
        codename,
        roleId: `${spec.id}-${i}`,
        roleLabel: spec.roles[i % spec.roles.length],
        deptId: spec.id,
        avatarSeed: rng.int(1, 99999),
        tier,
        brain,
        status: "idle",
        since: clock - rng.int(1, 90) * 60_000,
        runs: rng.int(40, 620),
        passRate: rng.range(0.74, 0.985),
        costPerRun: rng.range(0.04, 1.1),
        violations: rng.chance(0.12) ? 1 : 0,
        skills: [rng.pick(SKILL_POOL), rng.pick(SKILL_POOL), rng.pick(SKILL_POOL)].filter(
          (v, i, a) => a.indexOf(v) === i,
        ),
        standing: true,
        affect: normalise({
          mood: rng.range(0.02, 0.5) - load * 0.4,
          stress: rng.range(0.12, 0.5) + load,
          energy: rng.range(0.42, 0.95) - load * 0.3,
          focus: rng.range(0.35, 0.85),
          anger: rng.chance(0.16) ? rng.range(0.12, 0.46) : rng.range(0, 0.08),
          morale: rng.range(0.4, 0.95) - load * 0.5,
        }),
        sense: normaliseSense({
          sight: rng.range(0.2, 0.62),
          hearing: rng.range(0.14, 0.52),
          touch: rng.range(0.18, 0.58),
          interoception: rng.range(0.1, 0.4),
          social: rng.range(0.08, 0.36),
        }),
      };
      seats.push(seat);
    }
    const head = seats.find((s) => s.deptId === spec.id);
    const dept = departments.find((d) => d.id === spec.id);
    if (head && dept) dept.headSeatId = head.id;
  }

  const seatsByDept = (deptId: string) => seats.filter((s) => s.deptId === deptId);

  /* ---- goals, projects, tickets ------------------------------------ */
  const goals: Goal[] = [];
  const projects: Project[] = [];
  const tickets: Ticket[] = [];
  let ticketSeq = 0;

  const touch = () => {
    const d = new Date(clock - rng.int(20, 900) * 60_000);
    return d.getTime();
  };

  GOAL_SEEDS.forEach((g, gi) => {
    const goalId = `goal_${gi}`;
    const projectId = `proj_${gi}`;
    const goal: Goal = {
      id: goalId,
      title: g.title,
      charter: g.charter,
      priority: g.priority,
      state: "active",
      progress: g.progress,
      budgetUsd: g.budget,
      spentUsd: Math.round(g.budget * g.progress * 0.82),
      deadline: clock + rng.int(4, 26) * 86_400_000,
      leadDeptId: g.lead,
    };
    goals.push(goal);

    const leadSpec = DEPT_SPECS.find((d) => d.id === g.lead);
    const project: Project = {
      id: projectId,
      goalId,
      deptId: g.lead,
      title: g.title,
      state: "active",
      progress: 0,
      hue: leadSpec?.hue ?? 88,
      ticketIds: [],
    };
    projects.push(project);

    const templates = TICKET_TEMPLATES[g.lead] ?? TICKET_TEMPLATES.dev;
    const deptSeats = seatsByDept(g.lead);
    const count = rng.int(4, 6);
    for (let i = 0; i < count; i += 1) {
      const tpl = templates[i % templates.length];
      ticketSeq += 1;
      const state = TICKET_STATE_WEIGHTS[
        Math.min(TICKET_STATE_WEIGHTS.length - 1, i)
      ] as TicketState;
      const assignee = deptSeats.length ? deptSeats[i % deptSeats.length] : undefined;
      const reviewer = deptSeats.length > 1 ? deptSeats[(i + 1) % deptSeats.length] : undefined;
      const ticket: Ticket = {
        id: `T-${1000 + ticketSeq}`,
        projectId,
        deptId: g.lead,
        kind: tpl.kind,
        title: tpl.title,
        state,
        assignee: assignee?.id,
        reviewer: reviewer?.id,
        priority: (rng.chance(0.18) ? 0 : rng.int(1, 3)) as 0 | 1 | 2 | 3,
        attempt: rng.chance(0.15) ? 1 : 0,
        evidence: state === "done",
        costUsd: state === "done" ? tpl.usd : tpl.usd * rng.range(0.2, 0.8),
        createdAt: touch(),
        updatedAt: touch(),
      };
      tickets.push(ticket);
      project.ticketIds.push(ticket.id);
    }
    const done = tickets.filter((t) => t.projectId === projectId && t.state === "done").length;
    project.progress = done / project.ticketIds.length;
  });

  // a couple of cross-department support projects so the floor is not one-note
  const extras: Array<{ dept: string; goal: number; title: string }> = [
    { dept: "security", goal: 2, title: "Gateway injection suite" },
    { dept: "rnd", goal: 0, title: "Context budget research" },
    { dept: "qa", goal: 2, title: "Audit chain attestation" },
    { dept: "data", goal: 1, title: "Graduation telemetry mart" },
    { dept: "ops", goal: 0, title: "Console release train" },
    { dept: "finance", goal: 3, title: "Spend variance analysis" },
  ];
  extras.forEach((x, i) => {
    const projectId = `proj_x${i}`;
    const project: Project = {
      id: projectId,
      goalId: `goal_${x.goal}`,
      deptId: x.dept,
      title: x.title,
      state: "active",
      progress: rng.range(0.1, 0.8),
      hue: DEPT_SPECS.find((d) => d.id === x.dept)?.hue ?? 88,
      ticketIds: [],
    };
    projects.push(project);
    const templates = TICKET_TEMPLATES[x.dept] ?? TICKET_TEMPLATES.dev;
    const deptSeats = seatsByDept(x.dept);
    const count = rng.int(3, 4);
    for (let k = 0; k < count; k += 1) {
      const tpl = templates[k % templates.length];
      ticketSeq += 1;
      const state = TICKET_STATE_WEIGHTS[
        Math.min(TICKET_STATE_WEIGHTS.length - 1, k)
      ] as TicketState;
      const ticket: Ticket = {
        id: `T-${1000 + ticketSeq}`,
        projectId,
        deptId: x.dept,
        kind: tpl.kind,
        title: tpl.title,
        state,
        assignee: deptSeats.length ? deptSeats[k % deptSeats.length].id : undefined,
        priority: rng.int(1, 3) as 1 | 2 | 3,
        attempt: 0,
        evidence: state === "done",
        costUsd: tpl.usd,
        createdAt: touch(),
        updatedAt: touch(),
      };
      tickets.push(ticket);
      project.ticketIds.push(ticket.id);
    }
    const done = tickets.filter((t) => t.projectId === projectId && t.state === "done").length;
    project.progress = done / project.ticketIds.length;
  });

  // roll project progress up into goals
  for (const goal of goals) {
    const ps = projects.filter((p) => p.goalId === goal.id);
    goal.progress = ps.length ? ps.reduce((a, p) => a + p.progress, 0) / ps.length : 0;
    goal.state = goal.progress > 0.99 ? "awaiting_signoff" : "active";
  }

  /* ---- envelopes --------------------------------------------------- */
  const envelopes: Envelope[] = [];
  const deptUsedTotal = Object.values(DEPT_ENVELOPE_SEED).reduce((a, v) => a + v.used, 0);
  envelopes.push({
    id: "env_company",
    scope: "company",
    name: "Company envelope · December",
    llmUsd: deptUsedTotal,
    computeUsd: 5820,
    externalUsd: 2140,
    seatHours: 4210,
    capLlmUsd: 26000,
    capComputeUsd: 16000,
    capExternalUsd: 6000,
    capSeatHours: 12000,
  });
  for (const [deptId, v] of Object.entries(DEPT_ENVELOPE_SEED)) {
    envelopes.push({
      id: `env_${deptId}`,
      scope: "department",
      name: DEPT_SPECS.find((d) => d.id === deptId)?.name ?? deptId,
      deptId,
      llmUsd: v.used,
      computeUsd: v.computeUsed,
      externalUsd: deptId === "ops" ? 940 : 0,
      seatHours: Math.round(v.used / 3.2),
      capLlmUsd: v.cap,
      capComputeUsd: v.computeCap,
      capExternalUsd: deptId === "ops" ? 2000 : 600,
      capSeatHours: 4000,
    });
  }

  /* ---- learning ---------------------------------------------------- */
  const taskTypes: TaskType[] = TASK_TYPE_SEEDS.map((t) => {
    const teacherShare = Math.max(0.08, 0.92 - t.level * 0.28);
    const trend: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const drift = 1 - i * (0.004 + t.level * 0.002);
      trend.push(Math.max(0.05, teacherShare * drift + rng.range(-0.03, 0.03)));
    }
    return {
      id: t.id,
      label: t.label,
      deptId: t.deptId,
      level: t.level,
      shadowRuns: t.shadow,
      heldOutPass: t.pass,
      assistedRuns: t.assisted,
      costPerRun: rng.range(0.02, 0.42) * (1 - t.level * 0.2),
      teacherShare,
      trend,
    };
  });

  /* ---- 30 days of history ------------------------------------------ */
  const daily: DailyPoint[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = startOfDay(-i);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const base = weekend ? rng.range(210, 380) : rng.range(520, 760);
    const trend = 1 + (29 - i) * 0.012;
    const runs = Math.round(base * 1.6 * trend);
    daily.push({
      day: dayLabel(d),
      usd: Math.round(base * trend),
      runs,
      teacherRuns: Math.round(runs * rng.range(0.52, 0.72)),
      ticketsDone: Math.round(runs * rng.range(0.12, 0.22)),
    });
  }

  return {
    id: `boot_${seed}`,
    t: "company.boot",
    ts: clock,
    source: "sim",
    departments,
    seats,
    goals,
    projects,
    tickets,
    envelopes,
    taskTypes,
    daily,
  };
}
