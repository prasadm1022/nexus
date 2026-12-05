import type { ControllableSource, EventSource, TraceEvent } from "../contract";
import { LogCodec } from "../log";

/**
 * LogSource — replay a vault log.
 *
 * This is the "plug and play your own data" door. Anything that can write
 * NDJSON in the format described in `src/data/log.ts` becomes a live company:
 * point `VITE_LOG_URL` at a file, an HTTP endpoint or the dev recorder, and the
 * dashboard replays it with the same pacing it was recorded at. Nothing about
 * the scene, the panels or the reducer knows the difference.
 *
 * Two endpoints are understood, because one of them is a file and one is a
 * server:
 *
 *   text/plain            the whole NDJSON document
 *   application/json      { offset, data } — `data` is bytes after `offset`,
 *                         so we can poll `?from=` and only read the tail
 *
 *   GET {url}                    one-shot read of a static file
 *   GET {url}?from=<byte>        tail of a growing recording (recorder mode)
 *
 * Pacing: the header's `rate` is company-ms per real-ms. A simulator recording
 * (rate 60) replays at 1s = 1min; a real vault recording (rate 1) replays in
 * real time. `speed` multiplies that, exactly like the live console's control.
 *
 * Operator actions are deliberate no-ops. A recording is history: you cannot
 * comfort someone who already went home. The buttons stay enabled so the UI
 * does not have to special-case replay, and the console says so in the header.
 */

export interface LogConfig {
  url: string;
  speed?: number;
  /** poll cadence once the endpoint has proven it is appendable */
  pollMs?: number;
}

export class LogSource implements ControllableSource {
  readonly kind: EventSource = "vault";
  readonly label: string;
  readonly selfContained = true;
  /** a recording is played back, not watched: its own clock, its own pace */
  readonly live = false;

  private cfg: Required<LogConfig>;
  private codec = new LogCodec();
  private listeners = new Set<(e: TraceEvent) => void>();

  /** decoded, not yet played */
  private events: TraceEvent[] = [];
  private cursor = 0;
  private playhead = Number.NEGATIVE_INFINITY;

  /** byte offset into the recording, and the trailing partial line */
  private from = 0;
  private partial = "";
  private tailing = false;

  private poller: ReturnType<typeof setInterval> | null = null;
  private clock: ReturnType<typeof setInterval> | null = null;
  /** null until the first step: 0 is a legitimate clock reading */
  private lastReal: number | null = null;
  private stopped = true;

  private paused = false;
  private speed: number;

  constructor(config: LogConfig) {
    this.cfg = {
      url: config.url,
      speed: config.speed ?? 1,
      pollMs: config.pollMs ?? 1500,
    };
    this.speed = this.cfg.speed;
    const short = config.url.replace(/^https?:\/\//, "");
    this.label = `log · ${short.length > 44 ? `…${short.slice(-42)}` : short}`;
  }

  /* ------------------------------------------------------------------ *
   * TraceSource
   * ------------------------------------------------------------------ */

  subscribe(fn: (e: TraceEvent) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.pull();
    // the first pull seeds `tailing`; polling starts from inside pull()
    this.clock = setInterval(() => this.step(), 60);
  }

  stop(): void {
    this.stopped = true;
    if (this.clock) clearInterval(this.clock);
    if (this.poller) clearInterval(this.poller);
    this.clock = null;
    this.poller = null;
  }

  /* ------------------------------------------------------------------ *
   * Operator channel — history cannot be edited from the console
   * ------------------------------------------------------------------ */

  setSpeed(multiplier: number): void {
    this.speed = multiplier;
  }

  getSpeed(): number {
    return this.speed;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  isPaused(): boolean {
    return this.paused;
  }

  nudge(): void {
    /* recording */
  }

  comfort(): void {
    /* recording */
  }

  resign(): void {
    /* recording */
  }

  killSwitch(): void {
    this.paused = true;
  }

  /* ------------------------------------------------------------------ *
   * Reading
   * ------------------------------------------------------------------ */

  private async pull(): Promise<void> {
    if (this.stopped) return;
    const url = this.tailing ? appendFrom(this.cfg.url, this.from) : this.cfg.url;
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const type = res.headers.get("content-type") ?? "";
      if (type.includes("application/json")) {
        const body = (await res.json()) as { offset?: number; data?: string };
        if (typeof body.data === "string") this.ingest(body.data);
        if (typeof body.offset === "number") {
          this.from = body.offset;
          this.beginTailing();
        }
      } else {
        this.ingest(await res.text());
      }
    } catch {
      // a missing file is not an error worth a banner: the header already says
      // which source is on screen, and we simply keep trying
    }
  }

  private beginTailing(): void {
    if (this.tailing || this.stopped) return;
    this.tailing = true;
    this.poller = setInterval(() => {
      if (this.stopped) return;
      // only fetch when the playhead has caught up; otherwise the backlog is
      // already in memory and there is nothing new to show yet
      if (this.cursor < this.events.length) return;
      void this.pull();
    }, this.cfg.pollMs);
  }

  private ingest(chunk: string): void {
    if (!chunk) return;
    const text = this.partial + chunk;
    const lines = text.split("\n");
    this.partial = lines.pop() ?? "";
    for (const line of lines) {
      const e = this.codec.decode(line);
      if (!e) continue;
      this.events.push(e);
      if (this.playhead === Number.NEGATIVE_INFINITY) this.playhead = e.ts;
    }
  }

  /* ------------------------------------------------------------------ *
   * Playing
   * ------------------------------------------------------------------ */

  private step(): void {
    const now = performance.now();
    const real = this.lastReal === null ? 0 : now - this.lastReal;
    this.lastReal = now;
    if (real <= 0) return;

    if (!this.paused && this.playhead !== Number.NEGATIVE_INFINITY) {
      // real ms → company ms using the rate the recording was made at
      this.playhead += real * this.speed * this.codec.rateMs;
    }

    while (this.cursor < this.events.length) {
      const e = this.events[this.cursor];
      if (e.ts > this.playhead) break;
      this.cursor += 1;
      for (const fn of this.listeners) fn(e);
    }

    // never advance past what we have: a live tail waits for the writer
    const last = this.events[this.events.length - 1];
    if (last && this.playhead > last.ts) this.playhead = last.ts;

    // release played events so a long recording does not grow without bound
    if (this.cursor > 4096) {
      this.events = this.events.slice(this.cursor);
      this.cursor = 0;
    }
  }
}

function appendFrom(url: string, from: number): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}from=${from}`;
}
