import { describe, expect, it } from "vitest";
import {
  DEFAULT_POLICY,
  POLICY_BOUNDS,
  type PolicyState,
  type TraceEvent,
} from "../../src/data/contract";
import { applyEvent } from "../../src/sim/reduce";
import { SimSource } from "../../src/sim/sim";
import { createWorld } from "../../src/sim/world";

/**
 * The org is supposed to look after itself: a delivered batch earns a party, a
 * seat who cannot go on asks for leave and a head signs it, and the care policy
 * moves because of what the floor lived through — not because a human set it.
 *
 * These drive the real `SimSource -> reducer` path on a synthetic clock and
 * assert the behaviour the console claims. They are deliberately wide bands: the
 * point is that the loop exists and points the right way, not that a particular
 * seed produces a particular Tuesday.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const SEED = 7;

interface Run {
  events: TraceEvent[];
  world: ReturnType<typeof createWorld>;
  rituals: Extract<TraceEvent, { t: "ritual" }>[];
  leaves: Extract<TraceEvent, { t: "leave" }>[];
  policies: Extract<TraceEvent, { t: "policy" }>[];
  supports: Extract<TraceEvent, { t: "support" }>[];
  affects: Extract<TraceEvent, { t: "seat.affect" }>[];
}

/**
 * @param policy pins the care rules and switches learning off, which is how a
 *   causal claim ("more care means fewer collapses") can be tested at all.
 * @param speed fast-forwards the company clock without changing the company.
 */
function drive(hours: number, policy?: PolicyState, seed = SEED, speed = 1): Run {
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
  if (policy) (sim as unknown as { learn: () => void }).learn = () => {};

  try {
    sim.start();
    sim.stop();
    sim.setSpeed(speed);
    if (policy) world.policy = { ...policy };

    const perTick = 6600 * speed; // 110 ms real -> 6600 company ms at 1x
    const ticks = Math.round((hours * HOUR) / perTick);
    for (let i = 0; i < ticks; i += 1) {
      clockMs += 110;
      (sim as unknown as { tick: () => void }).tick();
    }
  } finally {
    performance.now = original;
  }

  const pick = <T extends TraceEvent["t"]>(t: T) =>
    events.filter((e) => e.t === t) as Extract<TraceEvent, { t: T }>[];
  const affects = pick("seat.affect");
  return {
    events,
    world,
    rituals: pick("ritual"),
    leaves: pick("leave"),
    policies: pick("policy"),
    supports: pick("support"),
    affects,
  };
}

const exhaustions = (run: Run) => run.affects.filter((e) => e.kind === "burnout");

describe("the company looks after its people", () => {
  // one long day, on the beliefs the company booted with
  const day = drive(18, { ...DEFAULT_POLICY });

  it("throws a party when a team delivers, and books the cost", () => {
    expect(day.rituals.length).toBeGreaterThan(2);
    for (const ritual of day.rituals) {
      expect(ritual.kind).toBe("delivery");
      expect(ritual.party).toBe(true);
      expect(ritual.seatIds.length).toBeGreaterThan(0);
      expect(ritual.costUsd).toBeGreaterThan(0);
      expect(ritual.detail).toContain("thank-you");
    }
    // the gratitude is not a sentence in a log: the crew actually feels it
    const lifts = day.affects.filter(
      (e) => e.kind === "celebrate" && (e.delta?.mood ?? 0) > 0 && (e.delta?.morale ?? 0) > 0,
    );
    expect(lifts.length).toBeGreaterThanOrEqual(day.rituals.length);
  }, 120_000);

  it("signs leave for a seat who cannot go on, and takes it back when they return", () => {
    const requested = day.leaves.filter((l) => l.state === "requested");
    const granted = day.leaves.filter((l) => l.state === "granted");
    const started = day.leaves.filter((l) => l.state === "started");
    const ended = day.leaves.filter((l) => l.state === "ended");

    expect(requested.length).toBeGreaterThan(0);
    expect(granted.length + day.leaves.filter((l) => l.state === "declined").length).toBe(
      requested.length,
    );
    expect(started.length).toBeGreaterThan(0);
    // a manager's name on it, not the seat's own — that is what makes it a company
    for (const leave of started) {
      expect(leave.by, `leave ${leave.seatId}`).toBeTruthy();
      expect(leave.hours ?? 0).toBeGreaterThanOrEqual(3);
      expect(leave.hours ?? 0).toBeLessThanOrEqual(10);
    }
    expect(ended.length).toBeGreaterThan(0);
    // and the people who took it came back better than they left
    for (const back of ended) {
      const rest = day.affects.find((e) => e.seatId === back.seatId && e.ts >= back.ts && e.set);
      expect(rest?.set?.energy ?? 0).toBeGreaterThan(0.8);
    }
  }, 120_000);

  it("backs a teammate before it sends anyone out alone", () => {
    expect(day.supports.length).toBeGreaterThan(0);
    for (const support of day.supports) {
      expect(support.fromSeatId).not.toBe(support.toSeatId);
      expect(["cover", "review", "coach", "break"]).toContain(support.kind);
    }
  }, 120_000);

  it("lets people come apart under the beliefs it booted with", () => {
    // if a naive policy never hurt anyone there would be nothing to learn from
    expect(exhaustions(day).length).toBeGreaterThan(0);
  }, 120_000);

  it("keeps working while it looks after people", () => {
    const delivered = day.world.delivered;
    expect(delivered).toBeGreaterThan(2);
    const signedOff = day.events.filter((e) => e.t === "ticket.state" && e.state === "done").length;
    expect(signedOff).toBeGreaterThan(50);
  }, 120_000);
});

describe("the care policy learns from outcomes", () => {
  const month = drive(24, undefined, SEED);

  it("revises itself inside the declared bands, one rule at a time", () => {
    expect(month.policies.length).toBeGreaterThan(0);
    // a review every ten minutes means at most six chances per hour
    expect(month.policies.length).toBeLessThanOrEqual(6 * 24);
    for (const change of month.policies) {
      const band = POLICY_BOUNDS[change.key];
      expect(change.from).toBeGreaterThanOrEqual(band.min - 1e-6);
      expect(change.from).toBeLessThanOrEqual(band.max + 1e-6);
      expect(change.to).toBeGreaterThanOrEqual(band.min - 1e-6);
      expect(change.to).toBeLessThanOrEqual(band.max + 1e-6);
      expect(change.to).not.toBe(change.from);
      expect(change.reason.length).toBeGreaterThan(10);
      expect(change.confidence).toBeGreaterThanOrEqual(0);
      expect(change.confidence).toBeLessThanOrEqual(1);
    }
    // exactly one knob per review: two moves in the same ten minutes would mean
    // the org lurched instead of testing one belief at a time
    const windows = new Map<number, number>();
    for (const change of month.policies) {
      const key = Math.floor(change.ts / (10 * MIN));
      windows.set(key, (windows.get(key) ?? 0) + 1);
    }
    expect(Math.max(...windows.values())).toBe(1);
    // and a revision is not undone on the next review: the knob it moved gets an
    // hour of company time before it can be pushed back the other way
    for (let i = 1; i < month.policies.length; i += 1) {
      const prev = month.policies[i - 1];
      const cur = month.policies[i];
      if (prev.key !== cur.key) continue;
      const reversed = Math.sign(prev.to - prev.from) !== Math.sign(cur.to - cur.from);
      if (reversed) expect(cur.ts - prev.ts).toBeGreaterThanOrEqual(60 * MIN);
    }
  }, 120_000);

  it("learns towards more care, without running away to a rail", () => {
    const final = month.world.policy;
    expect(final.changes).toBe(month.policies.length);
    expect(final.breakEvery).toBeLessThanOrEqual(DEFAULT_POLICY.breakEvery);
    expect(final.breakEvery).toBeGreaterThanOrEqual(POLICY_BOUNDS.breakEvery.min);
    expect(final.supportAt).toBeGreaterThanOrEqual(POLICY_BOUNDS.supportAt.min);
    expect(final.leaveAt).toBeGreaterThan(final.supportAt);
    // and the floor it produced is one a person would work on
    const crew = month.world.seatOrder.map((id) => month.world.seats[id]);
    const avgMorale = crew.reduce((a, s) => a + s.affect.morale, 0) / crew.length;
    const avgStress = crew.reduce((a, s) => a + s.affect.stress, 0) / crew.length;
    expect(avgMorale).toBeGreaterThan(0.6);
    expect(avgStress).toBeLessThan(0.5);
  }, 120_000);

  it("is the same company at every playback speed", () => {
    // fast-forwarding must not be a holiday: the welfare cadence and the affect
    // cap used to be wall-time, so 8x shipped more per company hour and tired
    // less per company hour than 1x — a different firm, not a faster one
    const normal = drive(6, { ...DEFAULT_POLICY });
    const fast = drive(6, { ...DEFAULT_POLICY }, SEED, 4);
    expect(Math.abs(fast.rituals.length - normal.rituals.length)).toBeLessThanOrEqual(1);
    const energy = (run: Run) => {
      const crew = run.world.seatOrder.map((id) => run.world.seats[id]);
      return crew.reduce((a, s) => a + s.affect.energy, 0) / crew.length;
    };
    expect(Math.abs(energy(fast) - energy(normal))).toBeLessThan(0.08);
  }, 120_000);

  it("comes apart far less once the schedule is learnt", () => {
    const naive = drive(10, { ...DEFAULT_POLICY });
    const cared = drive(10, {
      ...DEFAULT_POLICY,
      supportAt: POLICY_BOUNDS.supportAt.min,
      breakEvery: POLICY_BOUNDS.breakEvery.min,
      leaveAt: POLICY_BOUNDS.leaveAt.min,
      recoveryShare: POLICY_BOUNDS.recoveryShare.max,
    });
    // Delegation took the CEO out of routine sign-offs, so the floor is a little
    // calmer than it used to be: the naive baseline sits at three collapses in a
    // ten-hour day rather than four. It is still the same lesson — care is free.
    expect(exhaustions(naive).length).toBeGreaterThanOrEqual(3);
    expect(exhaustions(cared).length).toBeLessThan(2);
    expect(exhaustions(cared).length).toBeLessThan(exhaustions(naive).length);
    // the point of the schedule is that nobody had to be told to take it
    expect(cared.supports.length + cared.leaves.length).toBeGreaterThan(0);
  }, 120_000);
});
