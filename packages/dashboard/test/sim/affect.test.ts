import { describe, expect, it } from "vitest";
import { buildSnapshot } from "../../src/data/selectors";
import { applyEvent } from "../../src/sim/reduce";
import { SimSource } from "../../src/sim/sim";
import { createWorld } from "../../src/sim/world";

/**
 * The floor only feels real if it settles into a human band instead of a rail.
 * These drive the actual SimSource -> reducer -> selectors path with a synthetic
 * clock, which is exactly what the panels read, and check that the building
 * holds a spread of feeling rather than pinning every seat to calm.
 */
function runFloor(ticks: number, stepMs = 110) {
  const original = performance.now;
  let clockMs = 0;
  performance.now = () => clockMs;

  try {
    const world = createWorld();
    const sim = new SimSource(world);
    sim.subscribe((e) => applyEvent(world, e));
    sim.start();
    sim.stop();

    for (let i = 0; i < ticks; i += 1) {
      clockMs += stepMs;
      (sim as unknown as { tick: () => void }).tick();
    }

    return buildSnapshot(world, { sourceLabel: "test", paused: false, speed: 1, live: false });
  } finally {
    performance.now = original;
  }
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe("emotional engine", () => {
  // ~264 s of real time, which is about four and a half hours of company time
  const snap = runFloor(2400);
  const affect = snap.people.map((p) => p.seat.affect);
  const sense = snap.people.map((p) => p.seat.sense);

  it("holds a human band of stress rather than a rail", () => {
    expect(snap.morale.stress).toBeGreaterThan(0.12);
    expect(snap.morale.stress).toBeLessThan(0.62);
    expect(spread(affect.map((a) => a.stress))).toBeGreaterThan(0.08);
  });

  it("keeps morale from pinning at either extreme", () => {
    expect(snap.morale.avg).toBeGreaterThan(0.45);
    expect(snap.morale.avg).toBeLessThan(0.92);
  });

  it("leaves room for anger and for energy to be genuinely spent", () => {
    expect(avg(affect.map((a) => a.anger))).toBeGreaterThan(0.03);
    expect(avg(affect.map((a) => a.energy))).toBeLessThan(0.9);
  });

  it("keeps every sense channel alive and none of them saturated", () => {
    for (const channel of ["sight", "hearing", "touch", "interoception", "social"] as const) {
      expect(avg(sense.map((s) => s[channel]))).toBeGreaterThan(0.12);
      expect(avg(sense.map((s) => s[channel]))).toBeLessThan(0.95);
    }
    expect(avg(sense.map((s) => s.sight))).toBeGreaterThan(0.3);
  });

  it("keeps affect values inside their domains", () => {
    for (const a of affect) {
      expect(a.mood).toBeGreaterThanOrEqual(-1);
      expect(a.mood).toBeLessThanOrEqual(1);
      for (const key of ["stress", "energy", "focus", "anger", "morale"] as const) {
        expect(a[key]).toBeGreaterThanOrEqual(0);
        expect(a[key]).toBeLessThanOrEqual(1);
      }
    }
  });

  it("lets teammates carry each other", () => {
    expect(snap.supports.length).toBeGreaterThan(0);
    for (const support of snap.supports) {
      expect(support.fromSeatId).not.toBe(support.toSeatId);
    }
  });
});
