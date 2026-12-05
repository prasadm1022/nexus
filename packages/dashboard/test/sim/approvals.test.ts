import { describe, expect, it } from "vitest";
import { AUTO_LIMIT_USD, CEO_ACTOR, classify, isCritical } from "../../src/data/approvals";
import type { Approval, TraceEvent } from "../../src/data/contract";
import { buildBootstrap } from "../../src/sim/bootstrap";
import { applyEvent } from "../../src/sim/reduce";
import { SimSource } from "../../src/sim/sim";
import { createWorld } from "../../src/sim/world";

/**
 * The delegation line, end to end.
 *
 * The console claims that only what cannot be undone waits for the CEO and that
 * everything else is decided by the organisation. These drive the real
 * `SimSource -> reducer` path and check exactly that: what reaches the inbox,
 * who signs the rest, and that a signed-off goal stays signed.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const SEED = 7;

interface Run {
  events: TraceEvent[];
  world: ReturnType<typeof createWorld>;
  sim: SimSource;
  created: Approval[];
  resolved: Extract<TraceEvent, { t: "approval.resolved" }>[];
}

function drive(hours: number, seed = SEED): Run {
  const original = performance.now;
  let clockMs = 0;
  performance.now = () => clockMs;

  const world = createWorld();
  const sim = new SimSource(world, seed);
  const events: TraceEvent[] = [];
  sim.subscribe((e) => {
    applyEvent(world, e);
    events.push(e);
  });

  try {
    sim.start();
    sim.stop();
    // 110 ms real -> 6600 company ms at 1x
    const ticks = Math.round((hours * HOUR) / 6600);
    for (let i = 0; i < ticks; i += 1) {
      clockMs += 110;
      (sim as unknown as { tick: () => void }).tick();
    }
  } finally {
    performance.now = original;
  }

  return {
    events,
    world,
    sim,
    created: events.filter((e) => e.t === "approval.created").map((e) => e.approval),
    resolved: events.filter((e) => e.t === "approval.resolved"),
  };
}

const pending = (world: Run["world"]): Approval[] =>
  world.approvalOrder.map((id) => world.approvals[id]).filter((a) => a?.state === "pending");

describe("only critical decisions wait for the CEO", () => {
  const run = drive(3);
  const orgDecided = run.resolved.filter((r) => r.by !== CEO_ACTOR);

  it("leaves the CEO nothing but cards above the delegation line", () => {
    const waiting = pending(run.world);
    // the boot inbox always has one, or nothing is being demonstrated
    expect(waiting.some((a) => a.critical)).toBe(true);
    for (const card of waiting) {
      if (!card.critical) {
        // A routine card may still be in a head's queue when the run stops —
        // that queue is minutes long, and it is not the CEO's.
        expect(run.world.clock - card.createdAt, `${card.kind} ${card.subject}`).toBeLessThan(
          5 * MIN,
        );
        continue;
      }
      expect(card.critical, `${card.kind} ${card.subject}`).toBe(true);
      expect(isCritical(card)).toBe(true);
      expect(classify(card).critical).toBe(true);
    }
  }, 120_000);

  it("never decides a critical card on its own", () => {
    expect(orgDecided.length).toBeGreaterThan(0);
    for (const decision of orgDecided) {
      const card = run.created.find((c) => c.id === decision.approvalId);
      expect(card, decision.approvalId).toBeTruthy();
      expect(card?.critical, `${card?.subject} was decided by ${decision.by}`).toBe(false);
    }
  }, 120_000);

  it("signs every routine reserved action, with a name and an authority", () => {
    const routine = run.created.filter((c) => !isCritical(c));
    expect(routine.length).toBeGreaterThan(0);

    const settled = new Set(run.resolved.map((r) => r.approvalId));
    const leftBehind = routine.filter((c) => !settled.has(c.id) && c.state === "pending");
    // a card raised in the last few minutes of the run may still be in a head's
    // queue; nothing older than its due window can be
    for (const card of leftBehind) {
      expect(run.world.clock - card.createdAt).toBeLessThan(10 * MIN);
    }

    for (const decision of orgDecided) {
      expect(decision.by.length).toBeGreaterThan(0);
      expect(decision.by).not.toBe(CEO_ACTOR);
      expect(decision.note ?? "").toMatch(/delegated authority|outside today’s envelope/);
    }

    // the name on the card is a department head, it is never the seat that asked,
    // and the decision is written back onto the card itself
    const headOf = new Map(
      run.world.seatOrder
        .map((id) => run.world.seats[id])
        .filter((s) => run.world.departments[s.deptId]?.headSeatId === s.id)
        .map((s) => [s.codename, s.deptId]),
    );
    let named = 0;
    for (const decision of orgDecided) {
      const card = run.created.find((c) => c.id === decision.approvalId);
      expect(card, decision.approvalId).toBeTruthy();
      expect(run.world.approvals[decision.approvalId]?.decidedBy).toBe(decision.by);
      // a head signed it, and never the person who asked
      expect(headOf.has(decision.by), `${card?.subject} signed by ${decision.by}`).toBe(true);
      expect(decision.by).not.toBe(run.world.seats[card!.seatId]?.codename);
      if (headOf.get(decision.by) === card!.deptId) named += 1;
    }
    expect(named).toBeGreaterThan(0);
  }, 120_000);

  it("counts what the org decided instead of the CEO", () => {
    expect(run.world.approvalsAuto).toBe(orgDecided.length);
    expect(run.world.approvalsResolved).toBe(run.resolved.length);
    // nobody touched the console in this run, so every decision in it was the org's
    expect(run.resolved.filter((r) => r.by === CEO_ACTOR)).toHaveLength(0);
  }, 120_000);

  it("holds a critical card until a person answers it", () => {
    const critical = run.created.find((c) => isCritical(c));
    expect(critical).toBeTruthy();
    const still = run.world.approvals[critical!.id];
    expect(still.state).toBe("pending");
    expect(still.decidedBy).toBeUndefined();

    // and the CEO's own signature is what settles it, with their name on it
    run.sim.resign(critical!.id, "approved");
    const after = run.world.approvals[critical!.id];
    expect(after.state).toBe("approved");
    expect(after.decidedBy).toBe(CEO_ACTOR);
    expect(after.decision).toBe("cleared by the CEO");
    expect(run.world.approvalsAuto).toBe(orgDecided.length);
  }, 120_000);
});

describe("the delegation line itself", () => {
  it("puts irreversible, material and live-exposure work above it", () => {
    expect(classify({ kind: "destructive", risk: "low", usd: 0 }).critical).toBe(true);
    expect(classify({ kind: "trade", risk: "low", usd: 0 }).critical).toBe(true);
    expect(classify({ kind: "money", risk: "medium", usd: AUTO_LIMIT_USD }).critical).toBe(true);
    expect(classify({ kind: "credential", risk: "high", usd: 0 }).critical).toBe(true);
  });

  it("leaves ordinary in-envelope work below it", () => {
    // the GPU burst and the ad spend the sim actually raises
    expect(classify({ kind: "money", risk: "high", usd: 412.8 }).critical).toBe(false);
    expect(classify({ kind: "deploy", risk: "high", usd: 0 }).critical).toBe(false);
    expect(classify({ kind: "credential", risk: "medium", usd: 0 }).critical).toBe(false);
    expect(classify({ kind: "publish", risk: "medium", usd: 0 }).critical).toBe(false);
    // and the reason a delegated card gives is a real sentence
    expect(classify({ kind: "deploy", risk: "high", usd: 0 }).why).toContain("delegated authority");
  });
});

describe("a finished goal is signed off, not queued", () => {
  it("keeps the signature when progress is recomputed later", () => {
    const world = createWorld();
    applyEvent(world, buildBootstrap(20261201));

    const goal = world.goalOrder.map((id) => world.goals[id])[0];
    const project = world.projectOrder
      .map((id) => world.projects[id])
      .find((p) => p.goalId === goal.id);
    expect(project).toBeTruthy();
    const ticket = world.ticketOrder
      .map((id) => world.tickets[id])
      .find((t) => t.projectId === project!.id);
    expect(ticket).toBeTruthy();

    applyEvent(world, {
      id: "goal_edge",
      ts: world.clock,
      source: "sim",
      t: "goal.progress",
      goalId: goal.id,
      progress: 1,
      state: "awaiting_signoff",
      spentUsd: 0,
    });
    expect(world.goals[goal.id].state).toBe("awaiting_signoff");

    applyEvent(world, {
      id: "goal_signed",
      ts: world.clock,
      source: "sim",
      t: "goal.progress",
      goalId: goal.id,
      progress: 1,
      state: "done",
      spentUsd: 0,
      by: "dept-head",
      note: "signed off by the department that led it",
    });
    expect(world.goals[goal.id].state).toBe("done");
    expect(world.goalsSignedOff).toBe(1);

    // the next ticket moving through that project recomputes goal progress; the
    // signature must survive it instead of returning to the inbox
    applyEvent(world, {
      id: "ticket_move",
      ts: world.clock,
      source: "sim",
      t: "ticket.state",
      ticketId: ticket!.id,
      state: "done",
      evidence: true,
    });
    expect(world.goals[goal.id].state).toBe("done");
    expect(world.audit.some((a) => a.action.startsWith("goal.signed_off"))).toBe(true);
  });
});
