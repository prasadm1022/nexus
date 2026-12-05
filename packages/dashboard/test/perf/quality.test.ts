import { describe, expect, it } from "vitest";
import {
  adapt,
  detectTier,
  frameBudget,
  pixelRatio,
  publishInterval,
  relax,
} from "../../src/perf/quality";

/**
 * The budget, checked as arithmetic.
 *
 * None of this needs a browser: the tier is a pure function of what the machine
 * says about itself plus one measured number. That is deliberate — a performance
 * policy that can only be tested by hand on slow hardware is a policy nobody
 * tests.
 */
const box = (cores: number, memory = 8, reducedMotion = false) => ({
  cores,
  memory,
  dpr: 2,
  reducedMotion,
});

describe("what a machine can afford", () => {
  it("gives a small machine the cheap console", () => {
    expect(detectTier(box(2))).toBe("lean");
    expect(detectTier(box(4, 16))).toBe("lean");
    expect(detectTier(box(8, 4))).toBe("lean");
    // a user who asked for less motion asked for fewer pixels too
    expect(detectTier(box(16, 32, true))).toBe("lean");
  });

  it("gives an ordinary laptop the middle road", () => {
    expect(detectTier(box(8, 16))).toBe("balanced");
    expect(detectTier(box(16, 8))).toBe("balanced");
    // a browser that answers nothing is not assumed to be either extreme
    expect(detectTier(box(0, 0))).toBe("balanced");
  });

  it("gives a workstation the full version", () => {
    expect(detectTier(box(16, 16))).toBe("high");
    expect(detectTier(box(32, 64))).toBe("high");
  });
});

describe("the knobs each tier turns", () => {
  it("never rasterises more pixels than the tier allows", () => {
    expect(pixelRatio("lean", 3)).toBe(1);
    expect(pixelRatio("balanced", 3)).toBe(1.5);
    expect(pixelRatio("high", 3)).toBe(2);
    // and never more than the display actually has
    expect(pixelRatio("high", 1)).toBe(1);
    expect(pixelRatio("balanced", 1.25)).toBe(1.25);
  });

  it("paces paints and panel rebuilds in the same order as the tiers", () => {
    expect(frameBudget("lean")).toBeGreaterThan(frameBudget("balanced"));
    expect(frameBudget("balanced")).toBeGreaterThan(frameBudget("high"));
    expect(publishInterval("lean")).toBeGreaterThan(publishInterval("high"));
    expect(publishInterval("high")).toBe(170);
  });
});

describe("adapting to a frame that is actually slow", () => {
  it("drops a tier when a paint cannot hold the frame", () => {
    expect(adapt("high", 16, "high")).toBe("lean");
    expect(adapt("high", 10, "high")).toBe("balanced");
    expect(adapt("balanced", 16, "high")).toBe("lean");
  });

  it("leaves a fast machine alone", () => {
    expect(adapt("high", 6, "high")).toBe("high");
    expect(adapt("balanced", 7, "high")).toBe("balanced");
  });

  it("never climbs on its own, and a slow frame outranks the ceiling", () => {
    expect(adapt("lean", 2, "high")).toBe("lean");
    expect(adapt("balanced", 2, "high")).toBe("balanced");
    // the ceiling caps how good things may get, it never blocks a downgrade
    expect(adapt("high", 16, "balanced")).toBe("lean");
  });
});

describe("earning quality back", () => {
  it("climbs one step at a time, only when a frame is cheap", () => {
    expect(relax("lean", 3, "high")).toBe("balanced");
    expect(relax("balanced", 3, "high")).toBe("high");
    expect(relax("high", 3, "high")).toBe("high");
    // still too expensive to go back up
    expect(relax("lean", 6, "high")).toBe("lean");
  });

  it("stops at the tier this machine was measured into", () => {
    expect(relax("lean", 2, "balanced")).toBe("balanced");
    expect(relax("lean", 2, "lean")).toBe("lean");
  });
});
