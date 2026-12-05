import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { TraceEvent } from "../../src/data/contract";
import { decodeLog, encodeLog, LogCodec } from "../../src/data/log";
import { applyEvent } from "../../src/sim/reduce";
import { SimSource } from "../../src/sim/sim";
import { createWorld } from "../../src/sim/world";

/**
 * Storage is a promise to the user: "less disk, same picture". These tests hold
 * that promise to a number.
 *
 * The recording is the simulator's real output — every affect drift, every
 * delivery, every signature — captured through the same `subscribe` the console
 * uses, so the ratio below is the ratio a real vault would see rather than a
 * hand-written fixture that happens to compress well.
 */
function record(ticks: number, stepMs = 110): TraceEvent[] {
  const original = performance.now;
  let clockMs = 0;
  performance.now = () => clockMs;

  const events: TraceEvent[] = [];
  try {
    const world = createWorld();
    const sim = new SimSource(world);
    sim.subscribe((e) => {
      applyEvent(world, e);
      events.push(e);
    });
    sim.start();
    sim.stop();
    for (let i = 0; i < ticks; i += 1) {
      clockMs += stepMs;
      (sim as unknown as { tick: () => void }).tick();
    }
  } finally {
    performance.now = original;
  }
  return events;
}

/** Panels never show more than two decimals; the codec keeps four. */
function sameAfterStorage(a: unknown, b: unknown, path = ""): void {
  if (typeof a === "number" && typeof b === "number") {
    expect(Math.abs(a - b), `${path}: ${a} vs ${b}`).toBeLessThanOrEqual(5e-5);
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    expect(Array.isArray(a) && Array.isArray(b), path).toBe(true);
    const left = a as unknown[];
    const right = b as unknown[];
    expect(right.length, path).toBe(left.length);
    left.forEach((item, i) => sameAfterStorage(item, right[i], `${path}[${i}]`));
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    expect(Object.keys(right).sort(), path).toEqual(Object.keys(left).sort());
    for (const key of Object.keys(left)) sameAfterStorage(left[key], right[key], `${path}.${key}`);
    return;
  }
  expect(b, path).toEqual(a);
}

const events = record(1800);
const compact = encodeLog(events, "sim", 60);
const plain = JSON.stringify(events);
const bytes = (s: string) => Buffer.byteLength(s, "utf8");

describe("vault log", () => {
  it("captures a whole working day of the company", () => {
    expect(events.length).toBeGreaterThan(200);
    expect(events[0].t).toBe("company.boot");
    // the interesting shapes are all in there, not just heartbeats. A policy
    // revision is not in this list because it is evidence-dependent — the org
    // only moves a knob when the floor gives it a reason to — so the codec's
    // handling of it is pinned by the round-trip test below instead.
    for (const t of [
      "seat.affect",
      "ticket.state",
      "envelope.spend",
      "ritual",
      "approval.created",
      "approval.resolved",
    ]) {
      expect(
        events.some((e) => e.t === t),
        t,
      ).toBe(true);
    }
  });

  it("carries a care revision with the reason it was made", () => {
    const revision: TraceEvent = {
      id: "rev_1",
      ts: 1_000,
      source: "sim",
      t: "policy",
      key: "breakEvery",
      from: 60,
      to: 45,
      reason: "2 came apart (0.4/h) — recovery gets scheduled, not offered",
      confidence: 0.62,
    };
    const back = new LogCodec("sim", 60, 0).decode(new LogCodec("sim", 60, 0).encode(revision));
    expect(back).toBeTruthy();
    const { id: _id, ...rest } = back as unknown as Record<string, unknown>;
    const { id: _original, ...expected } = revision as unknown as Record<string, unknown>;
    expect(rest).toEqual(expected);
  });

  it("reads back everything it wrote, minus the transport id", () => {
    const back = decodeLog(compact);
    expect(back.length).toBe(events.length);
    for (let i = 0; i < events.length; i += 1) {
      // compare what a JSON dump would carry: an `undefined` field is not data,
      // it is the absence of it, and the contract has plenty of optional ones
      const before = JSON.parse(JSON.stringify(events[i])) as Record<string, unknown>;
      const after = { ...back[i] } as Record<string, unknown>;
      delete before.id;
      delete after.id;
      sameAfterStorage(before, after, `${i}:${events[i].t}`);
    }
  });

  it("uses a fraction of the space of a naive JSON dump", () => {
    const ratio = bytes(compact) / bytes(plain);
    const gz = gzipSync(compact).length / bytes(plain);
    // measured on a ~65k-event recording: 0.469 raw, 0.057 gzipped. The bound
    // is set just above the measurement so a regression fails the build while
    // ordinary drift in the simulator's output does not.
    expect(ratio).toBeLessThan(0.5);
    expect(gz).toBeLessThan(0.07);
  });

  it("back-references repeated strings and still reads them back exactly", () => {
    const awkward = ["|12", "||double", "a".repeat(40), "a".repeat(40), "|"];
    const write = new LogCodec("sim", 60, 0);
    const lines = awkward.map((s) =>
      write.encode({
        id: "x",
        ts: 1,
        source: "sim",
        t: "turn.step",
        seatId: "s_1",
        ticketId: s,
        text: s,
        icon: s,
      } as TraceEvent),
    );
    // the second copy of the long string is a marker, not the string again
    expect(lines[3]).not.toContain("a".repeat(40));

    const read = new LogCodec("sim", 60, 0);
    expect(lines.map((l) => (read.decode(l) as { ticketId: string }).ticketId)).toEqual(awkward);
  });

  it("stops repeating what has not changed", () => {
    const codec = new LogCodec("sim", 60, 1000);
    const first = JSON.parse(
      codec.encode({
        id: "a",
        ts: 1000,
        source: "sim",
        t: "seat.affect",
        seatId: "s_1",
        delta: { stress: 0.1 },
      } as TraceEvent),
    ) as [number, string | null, Record<string, unknown>];
    const second = JSON.parse(
      codec.encode({
        id: "b",
        ts: 1015,
        source: "sim",
        t: "seat.affect",
        seatId: "s_2",
        delta: { stress: 0.2 },
      } as TraceEvent),
    ) as [number, string | null, Record<string, unknown>];
    expect(first[1]).toBe("seat.affect");
    expect(second[1]).toBeNull();
    expect(second[0]).toBe(15);
    // aliased, fixed-point, no id, no ts delta payload
    expect(first[2]).toEqual({ A: "s_1", C: { L: 1000 } });
  });

  it("carries the rate so a recording replays at its own pace", () => {
    const head = JSON.parse(compact.split("\n")[0]) as {
      log: number;
      rate: number;
      source: string;
    };
    expect(head.log).toBe(1);
    expect(head.rate).toBe(60);
    expect(head.source).toBe("sim");
    expect(new LogCodec().rateMs).toBe(60);
  });

  it("reads a rotated recording as two segments, one after the other", () => {
    // a segment boundary is the only safe cut: the second file starts with its
    // own header, its own ts baseline and an empty string table, and a reader
    // that has already consumed the first file must pick it up unchanged
    const cut = 400;
    const a = encodeLog(events.slice(0, cut), "sim", 60);
    const b = encodeLog(events.slice(cut, cut * 2), "sim", 60);

    const codec = new LogCodec();
    const back: TraceEvent[] = [];
    for (const line of `${a}${b}`.split("\n")) {
      const e = codec.decode(line);
      if (e) back.push(e);
    }
    expect(back.length).toBe(cut * 2);
    for (let i = 0; i < cut * 2; i += 1) {
      expect(back[i].t).toBe(events[i].t);
      expect(back[i].ts).toBe(events[i].ts);
    }
  });

  it("skips events a newer build knows about instead of throwing", () => {
    const codec = new LogCodec("sim", 60, 5000);
    const line = JSON.stringify([10, "quantum.flux", { s: "s_1" }]);
    expect(codec.decode(line)).toBeNull();
    // and the stream is still readable afterwards
    const next = codec.decode(JSON.stringify([10, "seat.status", { A: "s_1", E: "working" }]));
    expect(next?.ts).toBe(5020);
  });
});
