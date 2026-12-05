import type { Affect, SenseLoad } from "./contract";

/**
 * Shared vocabulary for the seat's inner state.
 *
 * The numbers are the raw state; everything in this file is the language used
 * to talk about them (defaults, clamps, thresholds, words). Both the
 * simulation and the console import from here so a "stressed" seat in the sim
 * means exactly the same thing as a "stressed" seat reported by the real
 * runtime.
 */

export type AffectKey = keyof Affect;
export type SenseKey = keyof SenseLoad;

export const AFFECT_KEYS: AffectKey[] = ["mood", "stress", "energy", "focus", "anger", "morale"];
export const SENSE_KEYS: SenseKey[] = ["sight", "hearing", "touch", "interoception", "social"];

/** A calm, healthy baseline. Nobody starts at zero — that would be a corpse. */
export const CALM: Affect = {
  mood: 0.22,
  stress: 0.26,
  energy: 0.78,
  focus: 0.62,
  anger: 0.04,
  morale: 0.72,
};

export const SENSES: Array<{ key: SenseKey; label: string; short: string }> = [
  { key: "sight", label: "Sight · screen load", short: "SIGHT" },
  { key: "hearing", label: "Hearing · open-plan noise", short: "HEAR" },
  { key: "touch", label: "Touch · input churn", short: "TOUCH" },
  { key: "interoception", label: "Interoception · body", short: "BODY" },
  { key: "social", label: "Social · belonging", short: "SOCIAL" },
];

export const AFFECT_BARS: Array<{ key: AffectKey; label: string; tone: string }> = [
  { key: "stress", label: "Stress", tone: "#e2574c" },
  { key: "anger", label: "Anger", tone: "#d9822b" },
  { key: "energy", label: "Energy", tone: "#c7f04a" },
  { key: "focus", label: "Focus", tone: "#7fd7c4" },
  { key: "morale", label: "Morale", tone: "#9db6ff" },
  { key: "mood", label: "Mood", tone: "#d8a441" },
];

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clampUnit(v: number): number {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

export function clampAffect(a: Affect): Affect {
  return {
    mood: clampUnit(a.mood),
    stress: clamp01(a.stress),
    energy: clamp01(a.energy),
    focus: clamp01(a.focus),
    anger: clamp01(a.anger),
    morale: clamp01(a.morale),
  };
}

export function normalise(a: Partial<Affect> | undefined): Affect {
  return clampAffect({ ...CALM, ...(a ?? {}) });
}

export function normaliseSense(s: Partial<SenseLoad> | undefined): SenseLoad {
  const base: SenseLoad = {
    sight: 0.35,
    hearing: 0.28,
    touch: 0.32,
    interoception: 0.2,
    social: 0.22,
  };
  const merged = { ...base, ...(s ?? {}) };
  return {
    sight: clamp01(merged.sight),
    hearing: clamp01(merged.hearing),
    touch: clamp01(merged.touch),
    interoception: clamp01(merged.interoception),
    social: clamp01(merged.social),
  };
}

export function applyDelta(base: Affect, delta?: Partial<Affect>): Affect {
  if (!delta) return base;
  const next = { ...base };
  for (const key of Object.keys(delta) as AffectKey[]) {
    const d = delta[key];
    if (typeof d === "number" && Number.isFinite(d)) next[key] += d;
  }
  return clampAffect(next);
}

export function applySet(base: Affect, set?: Partial<Affect>): Affect {
  if (!set) return base;
  return clampAffect({ ...base, ...set });
}

/** Sense loads are reported as deltas, like affect is. */
export function applySenseDelta(base: SenseLoad, delta?: Partial<SenseLoad>): SenseLoad {
  if (!delta) return base;
  const next = { ...base };
  for (const key of SENSE_KEYS) {
    const d = delta[key];
    if (typeof d === "number" && Number.isFinite(d)) next[key] += d;
  }
  return normaliseSense(next);
}

/**
 * 0..1 scalar of how badly this seat needs help right now.
 *
 * Energy is part of it on purpose. Being worn down *is* distress even when the
 * appraisal says the work is ordinary — that is the whole reason a person who
 * has had three breaks and still cannot get their head up asks for a day off.
 * Leaving it out made care blind to the one thing a break is for.
 */
export function distress(a: Affect): number {
  return clamp01(
    a.stress * 0.45 +
      a.anger * 0.25 +
      (1 - a.morale) * 0.15 +
      Math.max(0, -a.mood) * 0.1 +
      (1 - a.energy) * 0.15,
  );
}

export type Welfare = "steady" | "strained" | "burning" | "spent";

export function welfare(a: Affect): Welfare {
  if (a.energy < 0.18 || a.morale < 0.2) return "spent";
  const d = distress(a);
  if (d > 0.72) return "burning";
  if (d > 0.46) return "strained";
  return "steady";
}

export const WELFARE_LABEL: Record<Welfare, string> = {
  steady: "Steady",
  strained: "Strained",
  burning: "Burning out",
  spent: "Spent",
};

/** Human words for the mood dial, so the panel never shows a naked number. */
export function moodWord(a: Affect): string {
  if (a.stress > 0.82 && a.anger > 0.5) return "furious";
  if (a.anger > 0.62) return "angry";
  if (a.stress > 0.78) return "panicking";
  if (a.energy < 0.16) return "running on fumes";
  if (a.mood > 0.55 && a.morale > 0.7) return "in flow";
  if (a.mood > 0.3) return "settled";
  if (a.morale < 0.28) return "checked out";
  if (a.mood < -0.3) return "low";
  if (a.stress > 0.55) return "under pressure";
  return "okay";
}

export function shiftReasonText(reason: string | undefined, m: ReturnType<typeof welfare>): string {
  if (!reason) return WELFARE_LABEL[m];
  return reason;
}
