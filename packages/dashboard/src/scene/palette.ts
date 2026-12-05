export const C = {
  ink: "#0b0d08",
  floor: "#15170f",
  floorAlt: "#191c12",
  floorSeam: "rgba(255,255,255,0.045)",
  wall: "#2b3126",
  wallHi: "#3a4232",
  wallLo: "#1e2319",
  panel: "#22271c",
  panelHi: "#2c3325",
  stroke: "rgba(255,255,255,0.07)",
  lime: "#c7f04a",
  limeDim: "rgba(199,240,74,0.18)",
  brass: "#d8a441",
  mist: "#e9ebe4",
  dim: "#8d9384",
  faint: "#5f665a",
  alert: "#e2574c",
  amber: "#e2a04c",
  sky1: "#7a7f93",
  sky2: "#c6c9d5",
  glass: "rgba(233,235,228,0.06)",
};

export function hsla(h: number, s: number, l: number, a = 1): string {
  return `hsla(${h}, ${s}%, ${l}%, ${a})`;
}

export const STATUS_COLOR: Record<string, string> = {
  idle: "rgba(199,240,74,0.32)",
  working: C.lime,
  reviewing: "#7fd7c4",
  awaiting_approval: C.amber,
  blocked: C.alert,
  offline: "rgba(141,147,132,0.35)",
};

export const STATUS_TINT: Record<string, string> = {
  idle: "rgba(199,240,74,0.10)",
  working: "rgba(199,240,74,0.16)",
  reviewing: "rgba(127,215,196,0.16)",
  awaiting_approval: "rgba(226,160,76,0.20)",
  blocked: "rgba(226,87,76,0.20)",
  offline: "rgba(20,22,16,0.55)",
};
