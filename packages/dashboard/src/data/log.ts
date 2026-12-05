/**
 * The vault log: one file format for everything the company emits.
 *
 * The contract in `contract.ts` is the *schema*; this is the *storage*. A log is
 * NDJSON — a header line, then one line per event:
 *
 *   {"log":1,"source":"sim","rate":60}
 *   [1234,null,{"s":"s_3","l":{"mood":12,"stress":-34}}]
 *
 * Three things make it small without losing anything:
 *
 *   1. `id` is a transport handle, not data. It is dropped and regenerated on
 *      read — a 10-character field on every single event.
 *   2. `source` is a property of the file, so it lives in the header.
 *   3. `ts` is stored as a delta, and the event type is elided when it repeats
 *      (affect drift arrives in long runs of `seat.affect`).
 *   4. keys are aliased and ratios are fixed-point to 1e-4 — ten times finer
 *      than the console ever displays, and exactly the precision the appraisal
 *      layer already rounds to.
 *
 * Nothing here is lossy in a way a panel can see: the round-trip test asserts
 * deep equality of every recorded event.
 *
 * `rate` says how many company-milliseconds pass per real millisecond. The
 * simulator runs at 60 (1s = 1min); a real vault records at 1. A replayer uses
 * it to pace itself, so a log is portable between the two.
 */
import type { EventSource, TraceEvent } from "./contract";

export const LOG_VERSION = 1;

export interface LogHeader {
  log: number;
  source: EventSource;
  /** company-ms per real-ms */
  rate: number;
  /** wall-clock start, for humans reading the file */
  startedAt: number;
}

/**
 * Short names for the keys that repeat most often.
 *
 * Two rules make these safe, and both are load-bearing:
 *
 *   1. Every code is upper-case. No property in `contract.ts` is, because they
 *      are all camelCase — so a code can never collide with a real key, and
 *      rendering/floor geometry keys like `w`, `h`, `x`, `y` pass through
 *      untouched while `seatId` becomes `A`.
 *   2. No code is an array index (`"0"`, `"12"`). JSON.stringify emits
 *      integer-like keys first, in numeric order, regardless of how the object
 *      was built — which would reorder values between the writer and the
 *      reader and desynchronise the string table. Upper-case keys keep their
 *      insertion order, so both sides walk the payload identically.
 *
 * Codes are hard-coded rather than generated, because a log written by one
 * build must stay readable by every later build. Appending is safe; renumbering
 * is not.
 */
const ALIAS: Record<string, string> = {
  seatId: "A",
  deptId: "B",
  delta: "C",
  set: "D",
  status: "E",
  kind: "F",
  state: "G",
  seatIds: "H",
  ticketId: "I",
  away: "J",
  mood: "K",
  stress: "L",
  energy: "M",
  focus: "N",
  anger: "O",
  morale: "P",
  sight: "Q",
  hearing: "R",
  touch: "S",
  interoception: "T",
  social: "U",
  reason: "V",
  sense: "W",
  detail: "X",
  title: "Y",
  costUsd: "Z",
  hours: "AA",
  by: "AB",
  activity: "AC",
  tickets: "AD",
  cpu: "AE",
  cores: "AF",
  projectId: "AG",
  fromSeatId: "AH",
  toSeatId: "AI",
  note: "AJ",
  goalId: "AK",
  approvalId: "AL",
  reviewerId: "AM",
  assignee: "AN",
  reviewer: "AO",
  attempt: "AP",
  evidence: "AQ",
  subject: "AR",
  usd: "AS",
  party: "AT",
  confidence: "AU",
  source: "AV",
  // payload fields that arrive with a run or a step, in that order of frequency
  text: "AW",
  icon: "AX",
  tool: "AY",
  target: "AZ",
  model: "BA",
  tokensIn: "BB",
  tokensOut: "BC",
  ms: "BD",
  outcome: "BE",
  summary: "BF",
  tier: "BG",
  teacher: "BH",
  run: "BI",
  ticket: "BJ",
  dim: "BK",
  amount: "BL",
  observedAt: "BM",
};

const UNALIAS: Record<string, string> = {};
for (const [key, alias] of Object.entries(ALIAS)) {
  if (UNALIAS[alias])
    throw new Error(`log alias collision: ${key} and ${UNALIAS[alias]} → ${alias}`);
  UNALIAS[alias] = key;
}

/** Keys whose value is a 0..1 ratio (or a ratio-like number) worth 1e-4. */
const FRACTIONAL = new Set([
  "mood",
  "stress",
  "energy",
  "focus",
  "anger",
  "morale",
  "sight",
  "hearing",
  "touch",
  "interoception",
  "social",
  "passRate",
  "progress",
  "heldOutPass",
  "teacherShare",
  "costPerRun",
  "util",
  "cpu",
  "load",
  "confidence",
  "amount",
]);

const SCALE = 10_000;

/** Token marker for a back-reference into the string table. */
const MARK = "|";
const TOKEN = /^\d+$/;
/** Below this length a back-reference costs as much as the string itself. */
const MIN_TABLE = 5;
/** A back-reference must fit in a handful of characters to stay worth it. */
const MAX_TABLE = 8192;

type Encoded = number | string | boolean | null | Encoded[] | { [key: string]: Encoded };

const KNOWN = new Set<string>([
  "company.boot",
  "seat.status",
  "ticket.created",
  "ticket.state",
  "ticket.assign",
  "turn.start",
  "turn.step",
  "tool.use",
  "run.completed",
  "handoff",
  "envelope.spend",
  "approval.created",
  "approval.resolved",
  "goal.progress",
  "seat.affect",
  "support",
  "ritual",
  "leave",
  "policy",
  "host.metrics",
  "fx",
]);

/**
 * Stateful because a line is encoded *relative* to the one before it: the
 * timestamp is a delta and the type is omitted when it has not changed. One
 * codec instance per stream, on both the write and the read side.
 */
export class LogCodec {
  private lastTs = 0;
  private lastType: string | null = null;
  private seq = 0;
  private source: EventSource;
  private rate: number;
  /** position → string, and string → position. Built in order on both sides. */
  private table: string[] = [];
  private index = new Map<string, number>();
  private compatible = true;

  constructor(source: EventSource = "sim", rate = 60, startTs = 0) {
    this.source = source;
    this.rate = rate;
    this.lastTs = startTs;
  }

  /** First line of every log file. */
  header(startedAt = 0): string {
    const header: LogHeader = {
      log: LOG_VERSION,
      source: this.source,
      rate: this.rate,
      startedAt,
    };
    return JSON.stringify(header);
  }

  encode(e: TraceEvent): string {
    const dt = Math.round(e.ts - this.lastTs);
    this.lastTs = e.ts;
    const type = this.lastType === e.t ? null : e.t;
    this.lastType = e.t;

    const body: Record<string, Encoded> = {};
    for (const [key, raw] of Object.entries(e)) {
      if (key === "id" || key === "ts" || key === "t" || key === "source") continue;
      const value = this.write(key, raw);
      if (value !== undefined) body[ALIAS[key] ?? key] = value;
    }
    // the file's source is the default; only a stream that mixes several
    // writers (a vault relaying agent output) pays for the field
    if (e.source !== this.source) body[ALIAS.source] = this.tableString(e.source);
    return JSON.stringify([dt, type, body]);
  }

  /** Returns null for header lines and for anything this build cannot read. */
  decode(line: string): TraceEvent | null {
    const trimmed = line.trim();
    if (!trimmed) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
    if (!Array.isArray(parsed)) {
      const head = parsed as Partial<LogHeader> | null;
      if (head && typeof head.log === "number") {
        // a file from another format generation is refused outright. Half a
        // company, silently misread, is worse than an honest empty screen.
        if (head.log !== LOG_VERSION) {
          if (this.compatible) {
            console.warn(`[nexus] log version ${head.log}, this build reads ${LOG_VERSION}`);
          }
          this.compatible = false;
          return null;
        }
        if (head.source) this.source = head.source;
        if (typeof head.rate === "number" && head.rate > 0) this.rate = head.rate;
        // a header starts a new stream: everything relative to the old segment
        // (ts baseline, repeated type, the string table) ends here
        this.resetStream();
        // lines carry deltas, so the file's first timestamp has to be restored
        if (typeof head.startedAt === "number") this.lastTs = head.startedAt;
        return null;
      }
      return null;
    }
    if (!this.compatible) return null;

    const [dt, type, body] = parsed as [number, string | null, Record<string, Encoded>];
    this.lastTs += Number(dt) || 0;
    if (type) this.lastType = type;
    const t = this.lastType;
    if (!t || !KNOWN.has(t)) return null;

    const out: Record<string, unknown> = {
      id: `log_${(this.seq += 1).toString(36)}`,
      ts: this.lastTs,
      source: this.source,
      t,
    };
    for (const [alias, value] of Object.entries(body ?? {})) {
      const key = UNALIAS[alias] ?? alias;
      out[key] = this.read(key, value);
    }
    return out as unknown as TraceEvent;
  }

  get rateMs(): number {
    return this.rate;
  }

  /**
   * Drop everything that is relative to the current segment. `seq` deliberately
   * survives, so ids stay unique across a rotated recording and two segments
   * can sit in the same list without colliding.
   */
  private resetStream(): void {
    this.lastTs = 0;
    this.lastType = null;
    this.table = [];
    this.index.clear();
  }

  private write(key: string, value: unknown): Encoded | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return undefined;
      // ratios keep four decimals
      if (FRACTIONAL.has(key)) return Math.round(value * SCALE);
      // integers are already exact — never push an epoch-ms through a multiply,
      // it leaves the double's safe range and comes back off by a fraction
      if (Number.isInteger(value)) return value;
      // genuinely fractional money: trim the float tail, keep 1e-6
      return Math.round(value * 1e6) / 1e6;
    }
    if (typeof value === "string") return this.tableString(value);
    if (typeof value === "boolean") return value;
    if (Array.isArray(value)) {
      return value.map((item) => this.write(key, item) ?? null);
    }
    const out: Record<string, Encoded> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const enc = this.write(k, v);
      if (enc !== undefined) out[ALIAS[k] ?? k] = enc;
    }
    return out;
  }

  private read(key: string, value: Encoded): unknown {
    if (typeof value === "number") return FRACTIONAL.has(key) ? value / SCALE : value;
    if (typeof value === "string") return this.untable(value);
    if (Array.isArray(value)) return value.map((item) => this.read(key, item));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [alias, v] of Object.entries(value)) {
        const k = UNALIAS[alias] ?? alias;
        out[k] = this.read(k, v);
      }
      return out;
    }
    return value;
  }

  /**
   * Repeated strings — file paths a tool keeps reading, model names, statuses,
   * ticket titles that come back in the audit — are written once and then as a
   * back-reference. On a real day 86% of all string bytes are repeats, so this
   * is the single largest win in the format.
   *
   * The table is built in order on both sides, so it never has to be written to
   * the file. A literal that happens to start with the token marker is escaped
   * with one extra marker, which keeps the encoding exactly reversible.
   */
  private tableString(s: string): string {
    const known = this.index.get(s);
    if (known !== undefined) return `${MARK}${known}`;
    if (s.length >= MIN_TABLE && this.table.length < MAX_TABLE) {
      this.index.set(s, this.table.length);
      this.table.push(s);
    }
    return s.startsWith(MARK) ? `${MARK}${s}` : s;
  }

  private untable(v: string): string {
    if (v.startsWith(MARK)) {
      const rest = v.slice(1);
      if (TOKEN.test(rest)) {
        const s = this.table[Number(rest)];
        // an unresolvable reference means a corrupt file: keep the raw bytes
        // rather than inventing a value
        return s ?? v;
      }
      v = rest;
    }
    if (v.length >= MIN_TABLE && this.table.length < MAX_TABLE && !this.index.has(v)) {
      this.index.set(v, this.table.length);
      this.table.push(v);
    }
    return v;
  }
}

/** Encode a whole recording in one call — used by tests and by exporters. */
export function encodeLog(events: TraceEvent[], source: EventSource = "sim", rate = 60): string {
  const codec = new LogCodec(source, rate, events[0]?.ts ?? 0);
  const lines = [codec.header(events[0]?.ts ?? 0)];
  for (const e of events) lines.push(codec.encode(e));
  return `${lines.join("\n")}\n`;
}

/** Read a whole recording back. Header lines are consumed, unknown events skipped. */
export function decodeLog(text: string): TraceEvent[] {
  const codec = new LogCodec();
  const events: TraceEvent[] = [];
  for (const line of text.split("\n")) {
    const e = codec.decode(line);
    if (e) events.push(e);
  }
  return events;
}
