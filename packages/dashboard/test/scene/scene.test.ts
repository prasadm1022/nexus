import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildBootstrap } from "../../src/sim/bootstrap";
import { applyEvent } from "../../src/sim/reduce";
import { createWorld } from "../../src/sim/world";
import { Camera } from "../../src/scene/camera";
import { WORLD } from "../../src/scene/layout";
import { OfficeScene, type SceneInput } from "../../src/scene/scene";

/**
 * The floor must not be redrawn unless something on it moved.
 *
 * A real browser is not needed to check that, and a real browser is exactly
 * where this is hardest to check: a throttled tab, a screenshot and a compositor
 * all hide how many times the scene actually painted. So this drives the real
 * `OfficeScene` against a recording canvas stub and counts paints and blits.
 */
type Recorder = Record<string, unknown> & { calls: Map<string, number> };

function makeCtx(): Recorder {
  const calls = new Map<string, number>();
  const gradient = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {
    calls,
    measureText: (text: string) => {
      calls.set("measureText", (calls.get("measureText") ?? 0) + 1);
      return { width: text.length * 5, actualBoundingBoxAscent: 6, actualBoundingBoxDescent: 2 };
    },
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
  };
  return new Proxy(target, {
    get(obj, key: string) {
      if (key in obj) return obj[key];
      // every drawing call is a no-op that records that it happened
      return (..._args: unknown[]) => {
        calls.set(key, (calls.get(key) ?? 0) + 1);
        return undefined;
      };
    },
    set(obj, key: string, value) {
      obj[key] = value;
      return true;
    },
  }) as Recorder;
}

const g = globalThis as { document?: unknown; window?: unknown };
const realDocument = g.document;
const realWindow = g.window;

beforeAll(() => {
  // avatar sprites and cached labels both allocate an offscreen canvas
  g.document = {
    createElement: () => {
      const canvas: Record<string, unknown> = { width: 1, height: 1 };
      canvas.getContext = () => makeCtx();
      return canvas;
    },
  };
  // the label cache rasterises at the display ratio
  g.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
});

afterAll(() => {
  g.document = realDocument;
  g.window = realWindow;
});

function boot() {
  const world = createWorld();
  applyEvent(world, buildBootstrap(20261201));
  // a booted company is already working; the floor only speaks once turns start
  for (const seatId of world.seatOrder.slice(0, 3)) {
    applyEvent(world, {
      id: `turn_${seatId}`,
      ts: world.clock,
      source: "sim",
      t: "turn.start",
      seatId,
      ticketId: "T-1",
      activity: "wiring the vault poller",
    });
  }
  const camera = new Camera();
  camera.setViewport(1200, 800);
  camera.fit({ x0: WORLD.x0, y0: WORLD.y0, x1: WORLD.x1, y1: WORLD.y1 }, 12, true);
  const scene = new OfficeScene();
  scene.sync(world);
  const input: SceneInput = {
    world,
    camera,
    now: 1000,
    selectedSeatId: null,
    focusDeptId: null,
    hoveredSeatId: null,
    showBubbles: true,
    reducedMotion: false,
    dpr: 1,
    quality: "balanced",
  };
  return { world, camera, scene, input };
}

describe("a still floor is blitted, not repainted", () => {
  it("paints the room once and reuses it while nothing changed", () => {
    const { scene, input } = boot();
    const ctx = makeCtx() as unknown as CanvasRenderingContext2D;

    scene.frame(ctx, 1200, 800, input);
    expect(scene.painted).toBe(1);
    expect(scene.blitted).toBe(1);

    for (let i = 0; i < 5; i += 1) scene.frame(ctx, 1200, 800, input);
    // five more frames, no repaint: this is the whole optimisation
    expect(scene.painted).toBe(1);
    expect(scene.blitted).toBe(6);
  }, 30_000);

  it("repaints the moment the camera moves", () => {
    const { scene, camera, input } = boot();
    const ctx = makeCtx() as unknown as CanvasRenderingContext2D;
    scene.frame(ctx, 1200, 800, input);
    expect(scene.painted).toBe(1);

    camera.pan(24, 0);
    scene.frame(ctx, 1200, 800, input);
    expect(scene.painted).toBe(2);
  }, 30_000);

  it("repaints when the room itself changes, not when a number does", () => {
    const { scene, world, input } = boot();
    const ctx = makeCtx() as unknown as CanvasRenderingContext2D;
    scene.frame(ctx, 1200, 800, input);

    // an event lands: live counters move, the room does not
    const seatId = world.seatOrder[0];
    applyEvent(world, {
      id: "status_1",
      ts: world.clock,
      source: "sim",
      t: "seat.status",
      seatId,
      status: "reviewing",
    });
    scene.sync(world);
    scene.frame(ctx, 1200, 800, input);
    expect(scene.painted).toBe(1);
    expect(scene.blitted).toBe(2);

    // dimming the other wings is a static change, so the cache must be dropped
    const focused: SceneInput = { ...input, focusDeptId: world.deptOrder[0] };
    scene.frame(ctx, 1200, 800, focused);
    expect(scene.painted).toBe(2);
  }, 30_000);

  it("measures speech a few times a second, not once per frame", () => {
    const { scene, input } = boot();
    const ctx = makeCtx();
    const start = ctx.calls.get("measureText") ?? 0;

    scene.frame(ctx as unknown as CanvasRenderingContext2D, 1200, 800, input);
    const first = (ctx.calls.get("measureText") ?? 0) - start;
    expect(first).toBeGreaterThan(0);

    // 1.2 s of frames at 60 fps: speech is laid out a few times, not 72 times
    for (let i = 1; i <= 72; i += 1) {
      scene.frame(ctx as unknown as CanvasRenderingContext2D, 1200, 800, {
        ...input,
        now: 1000 + i * 16.7,
      });
    }
    const total = (ctx.calls.get("measureText") ?? 0) - start;
    expect(total).toBeLessThan(first * 10);
  }, 30_000);
});
