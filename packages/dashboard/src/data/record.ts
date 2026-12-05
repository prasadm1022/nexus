import type { EventSource, TraceEvent } from "./contract";
import { LogCodec } from "./log";

/**
 * The recorder closes the loop: the running company writes itself out in the
 * format it can be read back in.
 *
 *   sim  ──events──▶ console ──encode──▶ NDJSON ──POST──▶ /api/log
 *   log  ◀──decode── NDJSON ◀──GET── /api/log
 *
 * That symmetry is the point. The simulator is not privileged: it records
 * itself through the exact same door a real Nexus runtime or a coding
 * agent would use, so the format is exercised continuously instead of being
 * documented and hopefully right.
 *
 * Batching: lines are buffered for ~1.2s so the file is written in append-sized
 * chunks. A failed POST (production build, no dev server, a remote machine that
 * is not listening) drops the batch rather than growing an unbounded buffer —
 * recording is a convenience, never a reason for the console to slow down.
 */

export interface RecorderOptions {
  endpoint?: string;
  flushMs?: number;
  source?: EventSource;
  /** company-ms per real-ms, written into the file header */
  rate?: number;
  /**
   * Seal the current file after roughly this many characters and start a new
   * one. This is not a size nicety: a log line is relative to the lines before
   * it (ts deltas, the repeated-type elision, the string table), so a segment
   * boundary is the only place a file can be cut and stay independently
   * readable. 4 MB of compact log is roughly a full day of a busy floor.
   */
  segmentChars?: number;
}

export interface Recorder {
  /** hand it every event the console applies */
  (e: TraceEvent): void;
  stop(): void;
}

export function startRecorder(options: RecorderOptions = {}): Recorder {
  const endpoint = options.endpoint ?? "/api/log";
  const flushMs = options.flushMs ?? 1200;
  const codecSource: EventSource = options.source ?? "sim";
  const rate = options.rate ?? 60;
  const segmentChars = options.segmentChars ?? 4 * 1024 * 1024;

  // the codec is relative: it needs the first timestamp before it can write a
  // single line, because every line stores its ts as a delta
  let codec: LogCodec | null = null;
  let pending: string[] = [];
  let chars = 0;
  let seal = false;
  let fresh = true;
  let open = true;
  let inFlight = false;

  const flush = async (): Promise<void> => {
    if (!open || inFlight) return;
    if (pending.length === 0 && !seal) return;
    const lines = pending;
    // the first batch of a session always starts a new file: two recordings
    // appended to one file would each begin at their own zero, and the second
    // header would rewind the timeline mid-stream
    const rotate = seal || fresh;
    fresh = false;
    pending = [];
    seal = false;
    chars = 0;
    inFlight = true;
    try {
      await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lines, rotate }),
        keepalive: true,
      });
    } catch {
      /* no endpoint: the recording simply does not exist */
    } finally {
      inFlight = false;
    }
  };

  const timer = setInterval(() => void flush(), flushMs);

  const record = ((e: TraceEvent): void => {
    if (!open) return;
    if (!codec) {
      codec = new LogCodec(codecSource, rate, e.ts);
      // the header must precede the first line, because lines carry ts deltas
      pending.push(codec.header(e.ts));
    }
    const line = codec.encode(e);
    pending.push(line);
    chars += line.length;
    if (chars >= segmentChars) {
      // seal the segment we just wrote, then start the next file from a clean
      // codec — the header of the new file must not be appended to the old one
      seal = true;
      codec = null;
      void flush();
    }
  }) as Recorder;

  record.stop = (): void => {
    open = false;
    clearInterval(timer);
    void flush();
  };

  return record;
}

/**
 * Recording is on in development against the simulator, and off everywhere
 * else: a production build has no endpoint, and a live vault is already the
 * system of record. `VITE_RECORD_LOG=off` silences it.
 */
export function shouldRecord(kind: EventSource): boolean {
  if (!import.meta.env.DEV) return false;
  if (String(import.meta.env.VITE_RECORD_LOG ?? "").toLowerCase() === "off") return false;
  return kind === "sim";
}
