import type {
  Approval,
  Envelope,
  Goal,
  Project,
  Run,
  Seat,
  Ticket,
  TraceEvent,
} from "../data/contract";
import { DEFAULT_POLICY } from "../data/contract";
import { CEO_ACTOR } from "../data/approvals";
import {
  MAX_AUDIT,
  MAX_HOST_HISTORY,
  MAX_LEAVES,
  MAX_MOODS,
  MAX_POLICY_CHANGES,
  MAX_RITUALS,
  MAX_RUNS,
  MAX_SUPPORTS,
  chainHash,
  companyEnvelope,
  deptEnvelope,
  type World,
} from "./world";
import {
  applyDelta,
  applySenseDelta,
  applySet,
  clamp01,
  distress,
  normalise,
  normaliseSense,
} from "../data/affect";

const SEAT_IDLE: Seat["status"] = "idle";

function rememberMood(
  w: World,
  seatId: string,
  kind: "spike" | "relief" | "support" | "burnout" | "celebrate",
  label: string,
): void {
  const seat = w.seats[seatId];
  const pain = seat ? distress(seat.affect) : 0;
  w.moods.unshift({ seq: w.rev, ts: w.clock, seatId, kind, label, pain });
  if (w.moods.length > MAX_MOODS) w.moods.length = MAX_MOODS;
}

function audit(w: World, actor: string, action: string) {
  const seq = (w.audit[0]?.seq ?? 0) + 1;
  const prev = w.audit[0]?.hash ?? "00000000";
  const hash = chainHash(prev, seq, action);
  w.audit.unshift({ seq, ts: w.clock, actor, action, hashPrev: prev, hash });
  if (w.audit.length > MAX_AUDIT) w.audit.length = MAX_AUDIT;
  w.lastAuditHash = hash;
}

function projectOf(w: World, ticket: Ticket): Project | undefined {
  return w.projects[ticket.projectId];
}

function recompute(w: World, project: Project) {
  const tickets = project.ticketIds.map((id) => w.tickets[id]).filter(Boolean);
  const done = tickets.filter((t) => t.state === "done").length;
  project.progress = tickets.length ? done / tickets.length : 0;
  const goal = w.goals[project.goalId];
  if (!goal) return;
  const projects = w.projectOrder.map((id) => w.projects[id]).filter((p) => p.goalId === goal.id);
  const progress = projects.length
    ? projects.reduce((acc, p) => acc + p.progress, 0) / projects.length
    : 0;
  goal.progress = progress;
  const atRisk = tickets.some((t) => t.state === "blocked" || t.state === "escalated");
  // A goal that a head has already signed off stays signed: recomputing progress
  // must not put finished work back in the inbox.
  goal.state =
    goal.state === "done"
      ? "done"
      : progress >= 0.999
        ? "awaiting_signoff"
        : atRisk
          ? "at_risk"
          : "active";
}

function applyEnvelope(w: World, deptId: string, usd: number, hours: number) {
  const dept = deptEnvelope(w, deptId);
  if (dept) {
    dept.llmUsd += usd;
    dept.seatHours += hours;
    const over = dept.llmUsd / dept.capLlmUsd;
    if (over > 1 && over - usd / dept.capLlmUsd <= 1) {
      audit(w, "nexus-core", `envelope.overrun ${dept.name} → escalated to CEO`);
    }
  }
  const company = companyEnvelope(w);
  if (company) {
    company.llmUsd += usd;
    company.seatHours += hours;
  }
}

function applyRun(w: World, run: Run) {
  const seat = w.seats[run.seatId];
  const ticket = w.tickets[run.ticketId];

  w.runs.unshift(run);
  if (w.runs.length > MAX_RUNS) w.runs.length = MAX_RUNS;

  w.spend.runs += 1;
  w.spend.period += run.usd;
  w.spend.today += run.usd;
  w.spend.byDept[run.deptId] = (w.spend.byDept[run.deptId] ?? 0) + run.usd;
  w.spend.byModel[run.model] = (w.spend.byModel[run.model] ?? 0) + run.usd;
  if (run.teacher) {
    w.spend.teacherUsd += run.usd;
    w.spend.teacherRuns += 1;
  } else {
    w.spend.ownUsd += run.usd;
    w.spend.ownRuns += 1;
  }

  applyEnvelope(w, run.deptId, run.usd, run.ms / 3_600_000);

  if (seat) {
    seat.runs += 1;
    const ok = run.outcome === "ok" ? 1 : 0;
    seat.passRate = seat.passRate * 0.92 + ok * 0.08;
    seat.costPerRun = seat.costPerRun * 0.85 + run.usd * 0.15;
  }
  if (ticket) ticket.costUsd += run.usd;

  const last = w.daily[w.daily.length - 1];
  if (last) {
    last.usd += run.usd;
    last.runs += 1;
    if (run.teacher) last.teacherRuns += 1;
  }

  const minute = Math.floor(w.clock / 60_000);
  const tail = w.throughput[w.throughput.length - 1];
  if (tail && tail.minute === minute) tail.count += 1;
  else {
    w.throughput.push({ minute, count: 1 });
    if (w.throughput.length > 180) w.throughput.shift();
  }

  audit(
    w,
    seat?.codename ?? run.seatId,
    `run.ok ${run.model} $${run.usd.toFixed(3)} · ${run.tool}`,
  );
}

export function applyEvent(w: World, e: TraceEvent): void {
  switch (e.t) {
    case "company.boot": {
      for (const d of e.departments) {
        w.departments[d.id] = d;
        w.deptOrder.push(d.id);
      }
      for (const s of e.seats) {
        // older/vendor payloads may omit the inner state; give them a calm start
        const seat: Seat = { ...s, affect: normalise(s.affect), sense: normaliseSense(s.sense) };
        w.seats[seat.id] = seat;
        w.seatOrder.push(seat.id);
      }
      for (const g of e.goals) {
        w.goals[g.id] = g;
        w.goalOrder.push(g.id);
      }
      for (const p of e.projects) {
        w.projects[p.id] = p;
        w.projectOrder.push(p.id);
      }
      for (const t of e.tickets) {
        w.tickets[t.id] = t;
        w.ticketOrder.push(t.id);
      }
      for (const env of e.envelopes) {
        w.envelopes[env.id] = env;
        w.envelopeOrder.push(env.id);
      }
      w.taskTypes = e.taskTypes;
      w.daily = e.daily.map((d) => ({ ...d }));
      // spend history is derived from the envelopes + daily rollups the source sent
      let period = 0;
      for (const env of e.envelopes) {
        if (env.scope === "department" && env.deptId) {
          period += env.llmUsd;
          w.spend.byDept[env.deptId] = env.llmUsd;
        }
      }
      const runs = e.daily.reduce((a, d) => a + d.runs, 0);
      const teacherRuns = e.daily.reduce((a, d) => a + d.teacherRuns, 0);
      w.spend.period = period;
      w.spend.runs = runs;
      w.spend.teacherRuns = teacherRuns;
      w.spend.ownRuns = Math.max(0, runs - teacherRuns);
      w.spend.teacherUsd = runs ? period * (teacherRuns / runs) : 0;
      w.spend.ownUsd = period - w.spend.teacherUsd;
      w.spend.today = e.daily[e.daily.length - 1]?.usd ?? 0;
      // a vault that has run before hands back what it learned about care
      if (e.policy) w.policy = { ...DEFAULT_POLICY, ...e.policy };
      w.booted = true;
      w.clock = e.ts;
      audit(w, "nexus-core", `boot ${e.seats.length} seats · ${e.departments.length} departments`);
      break;
    }
    case "seat.status": {
      const seat = w.seats[e.seatId];
      if (!seat) break;
      if (seat.status !== e.status) seat.since = e.ts;
      seat.status = e.status;
      if (e.activity !== undefined) seat.activity = e.activity;
      if (e.status === "idle") seat.currentTicketId = undefined;
      break;
    }
    case "ticket.created": {
      w.tickets[e.ticket.id] = e.ticket;
      w.ticketOrder.unshift(e.ticket.id);
      if (w.ticketOrder.length > 400) {
        const dropped = w.ticketOrder.pop();
        if (dropped) delete w.tickets[dropped];
      }
      const project = w.projects[e.ticket.projectId];
      if (project && !project.ticketIds.includes(e.ticket.id)) project.ticketIds.push(e.ticket.id);
      break;
    }
    case "ticket.state": {
      const ticket = w.tickets[e.ticketId];
      if (!ticket) break;
      ticket.state = e.state;
      ticket.updatedAt = e.ts;
      if (e.attempt !== undefined) ticket.attempt = e.attempt;
      if (e.evidence !== undefined) ticket.evidence = e.evidence;
      audit(w, "nexus-core", `ticket.${e.state} ${ticket.title}${e.note ? ` · ${e.note}` : ""}`);
      const project = projectOf(w, ticket);
      if (project) recompute(w, project);
      if (e.state === "awaiting_approval" || e.state === "blocked") {
        const seat = ticket.assignee ? w.seats[ticket.assignee] : undefined;
        if (seat) seat.status = e.state === "blocked" ? "blocked" : "awaiting_approval";
      }
      break;
    }
    case "ticket.assign": {
      const ticket = w.tickets[e.ticketId];
      if (!ticket) break;
      ticket.assignee = e.seatId;
      if (e.reviewerId) ticket.reviewer = e.reviewerId;
      break;
    }
    case "turn.start": {
      const seat = w.seats[e.seatId];
      if (!seat) break;
      seat.status = "working";
      seat.currentTicketId = e.ticketId;
      seat.activity = e.activity;
      seat.since = e.ts;
      break;
    }
    case "turn.step": {
      const seat = w.seats[e.seatId];
      if (!seat) break;
      seat.activity = e.text;
      break;
    }
    case "tool.use": {
      const seat = w.seats[e.seatId];
      if (!seat) break;
      seat.activity = `${e.tool} ${e.target}`;
      if (e.reserved) seat.status = "awaiting_approval";
      break;
    }
    case "run.completed": {
      applyRun(w, e.run);
      break;
    }
    case "handoff": {
      const from = w.seats[e.fromSeatId];
      const to = w.seats[e.toSeatId];
      if (from && from.status === "working") {
        from.status = SEAT_IDLE;
        from.currentTicketId = undefined;
      }
      if (to) {
        to.status = e.kind === "review" ? "reviewing" : "working";
        to.currentTicketId = e.ticketId;
        to.activity = e.kind === "review" ? "reviewing handoff" : "picking up contract";
        to.since = e.ts;
      }
      audit(w, from?.codename ?? "nexus-core", `${e.kind} → ${to?.codename ?? e.toSeatId}`);
      break;
    }
    case "envelope.spend": {
      applyEnvelope(
        w,
        e.deptId,
        e.dim === "llm_usd" ? e.amount : 0,
        e.dim === "seat_hours" ? e.amount : 0,
      );
      break;
    }
    case "approval.created": {
      w.approvals[e.approval.id] = e.approval;
      w.approvalOrder.unshift(e.approval.id);
      if (w.approvalOrder.length > 40) {
        const dropped = w.approvalOrder.pop();
        if (dropped) delete w.approvals[dropped];
      }
      const seat = w.seats[e.approval.seatId];
      if (seat) seat.status = "awaiting_approval";
      // the audit says which queue it went to, because that is the decision the
      // delegation policy actually made at this moment
      audit(
        w,
        seat?.codename ?? "nexus-core",
        `approval.${e.approval.critical === false ? "delegated" : "escalated"} ${e.approval.kind} · ${e.approval.subject}`,
      );
      break;
    }
    case "approval.resolved": {
      const card = w.approvals[e.approvalId];
      if (!card) break;
      card.state = e.state;
      card.decidedBy = e.by;
      if (e.note) card.decision = e.note;
      w.approvalsResolved += 1;
      if (e.by !== CEO_ACTOR) w.approvalsAuto += 1;
      const seat = w.seats[card.seatId];
      if (seat) seat.status = e.state === "approved" ? "working" : "blocked";
      audit(w, e.by, `approval.${e.state} ${card.subject}${e.note ? ` · ${e.note}` : ""}`);
      break;
    }
    case "goal.progress": {
      const goal = w.goals[e.goalId];
      if (!goal) break;
      goal.progress = e.progress;
      goal.state = e.state;
      goal.spentUsd = e.spentUsd;
      if (e.state === "done") {
        w.goalsSignedOff += 1;
        audit(
          w,
          e.by ?? "nexus-core",
          `goal.signed_off ${goal.title}${e.note ? ` · ${e.note}` : ""}`,
        );
      }
      break;
    }
    case "seat.affect": {
      const seat = w.seats[e.seatId];
      if (!seat) break;
      let next = applySet(seat.affect, e.set);
      next = applyDelta(next, e.delta);
      seat.affect = next;
      // sense loads arrive as deltas — the source owns the appraisal
      if (e.sense) seat.sense = applySenseDelta(seat.sense, e.sense);
      if (e.away !== undefined) {
        if (e.away) seat.away = e.away;
        else delete seat.away;
      }
      if (e.reason && e.kind) rememberMood(w, seat.id, e.kind, e.reason);
      break;
    }
    case "support": {
      const from = w.seats[e.fromSeatId];
      const to = w.seats[e.toSeatId];
      if (!from || !to) break;
      // helping costs the helper a little; being helped costs the helped nothing
      from.affect = applyDelta(from.affect, { energy: -0.03, stress: 0.012, morale: 0.05 });
      to.affect = applyDelta(to.affect, {
        stress: -0.16,
        anger: -0.1,
        mood: 0.12,
        morale: 0.08,
        energy: 0.03,
      });
      to.sense = normaliseSense({ ...to.sense, social: clamp01(to.sense.social - 0.12) });
      w.supports.unshift({
        seq: w.rev,
        ts: e.ts,
        fromSeatId: e.fromSeatId,
        toSeatId: e.toSeatId,
        kind: e.kind,
        note: e.note ?? `${e.kind} · ${from.codename} → ${to.codename}`,
      });
      if (w.supports.length > MAX_SUPPORTS) w.supports.length = MAX_SUPPORTS;
      rememberMood(
        w,
        to.id,
        "support",
        `${from.codename} ${e.kind === "cover" ? "took the ticket" : e.kind === "coach" ? "talked it through" : e.kind === "break" ? "sent them out" : "reviewed with them"}`,
      );
      audit(w, from.codename, `support.${e.kind} → ${to.codename}`);
      break;
    }
    case "ritual": {
      // The floor stops to say thank you. The mood lift itself arrives as
      // seat.affect events from the same source, so there is exactly one writer
      // for a seat's feelings — this case only records what the company did.
      w.rituals.unshift({
        seq: w.rev,
        ts: e.ts,
        kind: e.kind,
        deptId: e.deptId,
        title: e.title,
        detail: e.detail,
        seatIds: e.seatIds.slice(),
        costUsd: e.costUsd,
      });
      if (w.rituals.length > MAX_RITUALS) w.rituals.length = MAX_RITUALS;
      if (e.kind === "delivery") w.delivered += 1;
      audit(w, w.departments[e.deptId]?.short ?? "nexus-core", `ritual.${e.kind} ${e.title}`);
      break;
    }
    case "leave": {
      const seat = w.seats[e.seatId];
      w.leaves.unshift({
        seq: w.rev,
        ts: e.ts,
        seatId: e.seatId,
        state: e.state,
        hours: e.hours,
        reason: e.reason,
        ...(e.by ? { by: e.by } : {}),
      });
      if (w.leaves.length > MAX_LEAVES) w.leaves.length = MAX_LEAVES;
      // leave is where the body actually rests, so a seat on leave is not at its
      // desk even if the producer forgot to say so
      if (seat) {
        if (e.state === "started" && !seat.away) seat.away = "leave";
        if (e.state === "ended" && seat.away === "leave") delete seat.away;
      }
      audit(
        w,
        e.by ?? seat?.codename ?? "nexus-core",
        `leave.${e.state} ${seat?.codename ?? e.seatId}`,
      );
      break;
    }
    case "policy": {
      const next = { ...w.policy };
      next[e.key] = e.to;
      next.updatedAt = e.ts;
      next.changes = w.policy.changes + 1;
      next.confidence = e.confidence;
      w.policy = next;
      w.policyChanges.unshift({
        seq: w.rev,
        ts: e.ts,
        key: e.key,
        from: e.from,
        to: e.to,
        reason: e.reason,
        confidence: e.confidence,
      });
      if (w.policyChanges.length > MAX_POLICY_CHANGES) w.policyChanges.length = MAX_POLICY_CHANGES;
      audit(w, "nexus-core", `policy.${e.key} ${e.from} → ${e.to}`);
      break;
    }
    case "host.metrics": {
      const h = w.host;
      h.reachable = e.reachable;
      if (!e.reachable) break;
      if (e.cpu !== undefined) h.cpu = clamp01(e.cpu);
      if (e.cores) h.cores = e.cores.slice(0, 64);
      if (e.memUsed !== undefined) h.memUsed = e.memUsed;
      if (e.memTotal !== undefined) h.memTotal = e.memTotal;
      if (e.gpu !== undefined) h.gpu = e.gpu;
      if (e.disk !== undefined) h.disk = e.disk;
      if (e.netRx !== undefined) h.netRx = e.netRx;
      if (e.netTx !== undefined) h.netTx = e.netTx;
      if (e.loadAvg) h.loadAvg = e.loadAvg;
      if (e.uptime !== undefined) h.uptime = e.uptime;
      if (e.selfRss !== undefined) h.selfRss = e.selfRss;
      if (e.hostname) h.hostname = e.hostname;
      if (e.platform) h.platform = e.platform;
      h.updatedAt = e.observedAt ?? e.ts;
      h.peakCpu = Math.max(h.peakCpu, h.cpu);
      const memPct = h.memTotal ? h.memUsed / h.memTotal : 0;
      h.peakMem = Math.max(h.peakMem, memPct);
      h.cpuHistory.push(h.cpu);
      h.memHistory.push(memPct);
      h.netHistory.push(clamp01((h.netRx + h.netTx) / 25_000_000));
      if (h.cpuHistory.length > MAX_HOST_HISTORY) {
        h.cpuHistory.shift();
        h.memHistory.shift();
        h.netHistory.shift();
      }
      break;
    }
    case "fx":
      break;
  }
  // the company clock only ever moves forward, and only because an event said
  // so — that is what makes a replayed log animate exactly like the live run
  if (Number.isFinite(e.ts) && e.ts > w.clock) w.clock = e.ts;
  w.rev += 1;
}

/* ------------------------------------------------------------------ *
 * Helpers used by the simulation and by panels
 * ------------------------------------------------------------------ */

export function makeApprovalResolver(
  w: World,
  id: string,
  state: "approved" | "denied" | "expired",
  by: string,
): void {
  const card: Approval | undefined = w.approvals[id];
  if (!card || card.state !== "pending") return;
  card.state = state;
  card.decidedBy = by;
  w.approvalsResolved += 1;
  if (by !== CEO_ACTOR) w.approvalsAuto += 1;
  const seat = w.seats[card.seatId];
  if (seat) seat.status = state === "approved" ? "working" : "blocked";
  audit(w, by, `approval.${state} ${card.subject}`);
  w.rev += 1;
}

export function goalOf(w: World, id: string): Goal | undefined {
  return w.goals[id];
}

export function envelopeOf(w: World, id: string): Envelope | undefined {
  return w.envelopes[id];
}
