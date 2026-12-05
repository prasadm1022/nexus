/**
 * How much the console is allowed to spend drawing itself.
 *
 * One place decides it, because everything that costs money per second reads
 * from here: the canvas resolution, the frame rate, which effects survive, how
 * often the panels are republished, and which backdrop filters the CSS keeps.
 *
 * Two decisions worth spelling out:
 *
 * 1. `detectTier` is a *first guess* from the hardware, and `adapt` refines it
 *    from the one number that cannot lie — how long a real frame took to paint.
 *    A machine that looks weak but paints in 5 ms deserves the good version.
 * 2. The tiers only ever make things cheaper. Nothing in this file changes what
 *    is on screen, only how much of it is redrawn, re-blurred or re-measured.
 */

export type Tier = "lean" | "balanced" | "high";

const ORDER: Tier[] = ["lean", "balanced", "high"];

export interface Capability {
  /** `navigator.hardwareConcurrency`, 0 when the browser will not say */
  cores: number;
  /** `navigator.deviceMemory` in GB, 0 when the browser will not say */
  memory: number;
  dpr: number;
  reducedMotion: boolean;
}

/**
 * What this machine can probably afford before it has drawn a single frame.
 * Errs low on purpose: a wrong guess costs one second of softness, not a
 * stuttering console.
 */
export function detectTier(c: Capability): Tier {
  if (c.reducedMotion) return "lean";
  // a browser that will not tell us gets the middle road rather than the floor
  if (c.cores <= 0 && c.memory <= 0) return "balanced";
  if (c.cores > 0 && c.cores <= 4) return "lean";
  if (c.memory > 0 && c.memory <= 4) return "lean";
  if (c.cores > 0 && c.cores <= 8) return "balanced";
  if (c.memory > 0 && c.memory <= 8) return "balanced";
  return "high";
}

/** Pixels per CSS pixel the scene may rasterise. */
export function pixelRatio(tier: Tier, dpr: number): number {
  const cap = tier === "lean" ? 1 : tier === "balanced" ? 1.5 : 2;
  return Math.max(1, Math.min(cap, dpr));
}

/** Minimum ms between paints. 0 means "every display frame". */
export function frameBudget(tier: Tier): number {
  return tier === "lean" ? 33 : tier === "balanced" ? 22 : 0;
}

/** How often the React side is allowed to rebuild its snapshot. */
export function publishInterval(tier: Tier): number {
  return tier === "lean" ? 320 : tier === "balanced" ? 240 : 170;
}

/**
 * Downgrade only, and only from evidence: a paint that takes longer than 14 ms
 * cannot hold 60 fps on any machine, and one over 8.5 ms will not hold it with
 * the panels repainting too.
 */
export function adapt(tier: Tier, paintMs: number, ceiling: Tier): Tier {
  const affordable: Tier = paintMs > 14 ? "lean" : paintMs > 8.5 ? "balanced" : "high";
  return ORDER[Math.min(ORDER.indexOf(tier), ORDER.indexOf(affordable), ORDER.indexOf(ceiling))];
}

/**
 * The way back up. Deliberately slow to trigger and far below the downgrade
 * threshold, so a recovered machine climbs one step instead of flapping.
 */
export function relax(tier: Tier, paintMs: number, ceiling: Tier): Tier {
  if (paintMs > 4.5) return tier;
  return ORDER[Math.min(ORDER.indexOf(tier) + 1, ORDER.indexOf(ceiling))];
}

export interface QualityReading {
  tier: Tier;
  ceiling: Tier;
  /** rolling paint cost of one frame, ms */
  paintMs: number;
  /** true when a URL parameter pinned the tier and measurement is advisory */
  pinned: boolean;
}

/**
 * The live reading. `sample()` is called once per painted frame; a change is
 * broadcast so the canvas can drop its resolution and the CSS can drop its
 * blurs in the same tick.
 */
class QualityMonitor {
  private tier: Tier = "high";
  private ceiling: Tier = "high";
  private paint = 0;
  private quietSince = 0;
  private pinned = false;
  private started = false;
  private readonly listeners = new Set<(r: QualityReading) => void>();

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;

    const forced = new URLSearchParams(window.location.search).get("quality");
    if (forced === "lean" || forced === "balanced" || forced === "high") {
      this.pinned = true;
      this.tier = forced;
      this.ceiling = forced;
    } else {
      this.ceiling = detectTier({
        cores: navigator.hardwareConcurrency ?? 0,
        memory: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 0,
        dpr: window.devicePixelRatio || 1,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
      this.tier = this.ceiling;
    }
    this.apply();
  }

  reading(): QualityReading {
    return { tier: this.tier, ceiling: this.ceiling, paintMs: this.paint, pinned: this.pinned };
  }

  onChange(fn: (r: QualityReading) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Feed it the measured cost of the frame that was just painted. */
  sample(paintMs: number, now: number): void {
    this.paint = this.paint ? this.paint * 0.9 + paintMs * 0.1 : paintMs;
    if (!this.started || this.pinned) return;

    const next = adapt(this.tier, this.paint, this.ceiling);
    if (next !== this.tier) {
      this.set(next);
      return;
    }
    // comfortably fast for a long time: earn one step back
    if (this.paint < 4.5) {
      if (!this.quietSince) this.quietSince = now;
      else if (now - this.quietSince > 15_000) {
        this.quietSince = 0;
        const up = relax(this.tier, this.paint, this.ceiling);
        if (up !== this.tier) this.set(up);
      }
    } else {
      this.quietSince = 0;
    }
  }

  private set(tier: Tier): void {
    this.tier = tier;
    this.quietSince = 0;
    this.apply();
  }

  private apply(): void {
    if (typeof document === "undefined") return;
    // every cost knob outside this module hangs off this attribute
    document.documentElement.dataset.quality = this.tier;
    const reading = this.reading();
    for (const fn of this.listeners) fn(reading);
  }
}

export const quality = new QualityMonitor();
