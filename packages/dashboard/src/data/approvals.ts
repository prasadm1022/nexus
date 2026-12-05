import type { Approval } from "./contract";

/**
 * The delegation line.
 *
 * Every act that touches the world outside the building is reserved to someone:
 * spending money, deploying, rotating a key, publishing, trading, deleting. The
 * question this file answers is *who*. Only an act that cannot be taken back, or
 * that is material enough to change the company's position, needs the CEO. The
 * rest belongs to the department that owns the envelope, and its head signs it
 * on the record — that is what a delegated authority is for.
 *
 * Keeping this as one function (rather than scattered `if` statements in the sim
 * and in the panels) is the point: the simulator, a replayed vault, and any
 * adapter a coding agent writes all agree on what reaches the human.
 */
export const AUTO_LIMIT_USD = 1_000;

/** The actor the reducer records for a decision the CEO personally made. */
export const CEO_ACTOR = "ceo";

export interface ApprovalVerdict {
  critical: boolean;
  /** short, card-sized explanation of why this one is (or is not) yours */
  why: string;
}

type ApprovalShape = Pick<Approval, "kind" | "risk" | "usd">;

function money(usd: number): string {
  return `$${usd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

/**
 * Decide whether this card must wait for the CEO.
 *
 * Order matters only for which reason is shown; all four tests are independent.
 */
export function classify(a: ApprovalShape): ApprovalVerdict {
  if (a.kind === "destructive") {
    return { critical: true, why: "it destroys data — nothing can take it back" };
  }
  if (a.kind === "trade") {
    return { critical: true, why: "it moves live exposure" };
  }
  if ((a.usd ?? 0) >= AUTO_LIMIT_USD) {
    return {
      critical: true,
      why: `it commits ${money(a.usd ?? 0)} — above the ${money(AUTO_LIMIT_USD)} line`,
    };
  }
  if (a.kind === "credential" && a.risk === "high") {
    return { critical: true, why: "rotating it locks colleagues out" };
  }
  return { critical: false, why: "inside the department’s delegated authority" };
}

/** The line itself, stated the same way in the panel and in the docs. */
export const DELEGATION_RULES: Array<[string, string]> = [
  ["irreversible", "Deletions, drops, anything the vault cannot take back"],
  ["live exposure", "Trading, or raising a limit that reaches real money"],
  ["material spend", `Any single commitment of ${money(AUTO_LIMIT_USD)} or more`],
  ["live credentials", "High-risk rotations that lock colleagues out"],
];

/** True when the card, whatever its source, belongs in the CEO inbox. */
export function isCritical(a: Approval): boolean {
  return a.critical ?? classify(a).critical;
}
