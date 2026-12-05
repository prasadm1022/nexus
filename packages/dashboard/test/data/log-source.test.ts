import { afterEach, describe, expect, it, vi } from "vitest";
import type { TraceEvent } from "../../src/data/contract";
import { encodeLog } from "../../src/data/log";
import { LogSource } from "../../src/data/sources/log";

/**
 * The log door is the plug-and-play promise: anything that can write this NDJSON
 * becomes a live company, whether that is the Nexus runtime or a coding
 * agent with a different codebase. So the *adapter* is tested, not just the
 * codec — pacing, a writer that is still appending mid-line, and the fact that a
 * recording cannot be edited from the console.
 */
const realNow = performance.now;
let now = 0;

const recording: TraceEvent[] = [
  {
    id: "ev_1",
    ts: 1_000_000,
    source: "sim",
    t: "seat.status",
    seatId: "s_1",
    status: "working",
    activity: "reading the diff",
  },
  {
    id: "ev_2",
    ts: 1_003_000,
    source: "sim",
    t: "seat.affect",
    seatId: "s_1",
    delta: { mood: 0.12, stress: -0.07 },
    reason: "a teammate covered for them",
  },
  {
    id: "ev_3",
    ts: 1_009_000,
    source: "sim",
    t: "ritual",
    kind: "delivery",
    deptId: "dev",
    seatIds: ["s_1"],
    title: "dev delivered the console",
    detail: "twenty minutes off the board",
    party: true,
    costUsd: 60,
  },
  {
    id: "ev_4",
    ts: 1_020_000,
    source: "sim",
    t: "leave",
    seatId: "s_1",
    state: "started",
    hours: 6,
    reason: "signed by the head of department",
    by: "Styx",
  },
];

function collect(source: LogSource): TraceEvent[] {
  const out: TraceEvent[] = [];
  source.subscribe((e) => out.push(e));
  return out;
}

const step = (source: LogSource) => (source as unknown as { step: () => void }).step();
const ingest = (source: LogSource, chunk: string) =>
  (source as unknown as { ingest: (chunk: string) => void }).ingest(chunk);
const buffered = (source: LogSource) =>
  (source as unknown as { events: TraceEvent[] }).events.length;
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

afterEach(() => {
  performance.now = realNow;
  now = 0;
  vi.unstubAllGlobals();
});

describe("LogSource — replay anything that writes the log", () => {
  it("replays a static recording at the pace it was written", async () => {
    const text = encodeLog(recording, "sim", 60);
    vi.stubGlobal(
      "fetch",
      async () => new Response(text, { headers: { "content-type": "text/plain" } }),
    );
    performance.now = () => now;

    const src = new LogSource({ url: "/vault/day.ndjson", speed: 1 });
    const got = collect(src);
    try {
      src.start();
      await settle();
      // the whole file is in memory, but time has not passed yet: nothing is
      // sprayed onto the floor at once
      expect(got.length).toBe(0);

      // the first step only starts the clock, so the replay really is paced
      step(src);
      expect(got.length).toBe(0);

      // 40 real ms is 2400 company ms, so it lands event by event
      now += 40;
      step(src);
      expect(got.map((e) => e.t)).toEqual(["seat.status"]);

      for (let i = 0; i < 12; i += 1) {
        now += 40;
        step(src);
      }
      expect(got.map((e) => e.t)).toEqual(recording.map((e) => e.t));

      // ids are transport handles: regenerated on read, unique per source
      expect(got.every((e) => e.id.startsWith("log_"))).toBe(true);
      // and the payload survives the round trip at the precision panels use
      const affect = got.find((e) => e.t === "seat.affect");
      expect(affect && "delta" in affect ? affect.delta?.mood : 0).toBeCloseTo(0.12, 4);
      const party = got.find((e) => e.t === "ritual");
      expect(party && "party" in party ? party.party : false).toBe(true);
      const leave = got.find((e) => e.t === "leave");
      expect(leave && "by" in leave ? leave.by : "").toBe("Styx");
    } finally {
      src.stop();
    }
  });

  it("stitches a recording that is still being written, mid-line included", async () => {
    const text = encodeLog(recording, "sim", 60);
    // five characters into a line, not at a line boundary: a writer that is
    // appending has to be readable at any byte offset
    const at = text.indexOf("\n", Math.floor(text.length * 0.4)) + 5;
    expect(at).toBeGreaterThan(0);
    vi.stubGlobal(
      "fetch",
      async () => new Response("", { headers: { "content-type": "text/plain" } }),
    );
    performance.now = () => now;

    const src = new LogSource({ url: "/vault/growing.ndjson" });
    const got = collect(src);
    try {
      ingest(src, text.slice(0, at));
      // the complete lines decode; the half-written one waits for its tail
      // instead of being thrown away or misparsed
      expect(buffered(src)).toBeGreaterThan(0);
      expect(buffered(src)).toBeLessThan(recording.length);

      ingest(src, text.slice(at));
      expect(buffered(src)).toBe(recording.length);

      for (let i = 0; i < 12; i += 1) {
        now += 40;
        step(src);
      }
      expect(got.map((e) => e.t)).toEqual(recording.map((e) => e.t));
      expect(got.map((e) => e.ts)).toEqual(recording.map((e) => e.ts));
    } finally {
      src.stop();
    }
  });

  it("is history: the operator buttons change nothing", async () => {
    const text = encodeLog(recording, "sim", 60);
    vi.stubGlobal(
      "fetch",
      async () => new Response(text, { headers: { "content-type": "text/plain" } }),
    );
    performance.now = () => now;

    const src = new LogSource({ url: "/vault/day.ndjson", speed: 1 });
    const got = collect(src);
    try {
      src.start();
      await settle();

      // "comfort someone who already went home" is not an operation
      src.nudge();
      src.comfort();
      src.resign();
      expect(got.length).toBe(0);

      src.setSpeed(4);
      expect(src.getSpeed()).toBe(4);
      src.setSpeed(1);

      now += 100;
      step(src);
      now += 100;
      step(src);
      const played = got.length;
      expect(played).toBeGreaterThan(0);

      src.killSwitch();
      expect(src.isPaused()).toBe(true);

      // a paused recording does not advance, however much real time passes
      for (let i = 0; i < 20; i += 1) {
        now += 100;
        step(src);
      }
      expect(got.length).toBe(played);
    } finally {
      src.stop();
    }
  });
});
