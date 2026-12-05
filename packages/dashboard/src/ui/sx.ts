import type { JSX } from "solid-js";

/**
 * Inline styles written the familiar way (`{ minHeight: 150, flex: 1 }`) turned into what Solid
 * sets on the element: kebab-case names, and `px` on bare numbers for properties that take a length.
 * Panels pass small literal objects, so this costs a few string operations per changed style.
 */
const UNITLESS = new Set([
  "opacity",
  "flex",
  "flex-grow",
  "flex-shrink",
  "z-index",
  "font-weight",
  "line-height",
  "order",
  "grid-row",
  "grid-column",
  "zoom",
]);

export type Sx = Record<string, string | number | undefined | null>;

export function sx(style: Sx | undefined | null): JSX.CSSProperties | undefined {
  if (!style) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined || value === null) continue;
    const name = key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    out[name] = typeof value === "number" && !UNITLESS.has(name) ? `${value}px` : String(value);
  }
  return out;
}
