import type { Department, Seat } from "../data/contract";
import { C, STATUS_COLOR, hsla } from "./palette";
import { textCache } from "./text";
import { DESK_H } from "./layout";
import type { DeskSlot, WingLayout } from "./layout";
import { drawAvatar, type AvatarSpec } from "./avatar";

export const F = {
  tiny: '600 6.5px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
  micro: '700 7.5px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
  label: '700 9px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
  name: '800 10px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
  body: '500 9.5px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
  logo: '800 30px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
  sub: '700 8px "Segoe UI", ui-sans-serif, system-ui, sans-serif',
};

export function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/* ------------------------------------------------------------------ *
 * Floor
 * ------------------------------------------------------------------ */

export function drawFloor(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, "#181b11");
  g.addColorStop(0.45, C.floor);
  g.addColorStop(1, "#101208");
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  // large floor panels
  ctx.strokeStyle = "rgba(255,255,255,0.028)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= 1600; x += 200) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, y1);
    ctx.stroke();
  }
  for (let y = 0; y <= 1100; y += 200) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1600, y);
    ctx.stroke();
  }

  // pool of light under the dais
  const glow = ctx.createRadialGradient(800, 240, 40, 800, 240, 520);
  glow.addColorStop(0, "rgba(199,240,74,0.055)");
  glow.addColorStop(1, "rgba(199,240,74,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(200, 0, 1200, 900);

  // lobby disc in front of the dais
  ctx.fillStyle = "rgba(255,255,255,0.022)";
  ctx.beginPath();
  ctx.ellipse(800, 222, 240, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.stroke();
}

/* ------------------------------------------------------------------ *
 * Wall band
 * ------------------------------------------------------------------ */

function drawWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  dusk: number,
) {
  ctx.save();
  rr(ctx, x, y, w, h, 5);
  const sky = ctx.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, dusk > 0.5 ? "#4a4358" : "#8d92a6");
  sky.addColorStop(1, dusk > 0.5 ? "#c08a6a" : C.sky2);
  ctx.fillStyle = sky;
  ctx.fill();
  ctx.clip();

  // skyline
  ctx.fillStyle = dusk > 0.5 ? "rgba(38,32,44,0.92)" : "rgba(72,74,92,0.85)";
  let cursor = x + 4;
  let i = 0;
  while (cursor < x + w) {
    const bw = 8 + ((i * 13) % 17);
    const bh = 16 + ((i * 29) % 46);
    ctx.fillRect(cursor, y + h - bh, bw, bh);
    cursor += bw + 3;
    i += 1;
  }
  // window bars
  ctx.strokeStyle = "rgba(24,28,20,0.75)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y);
  ctx.lineTo(x + w / 2, y + h);
  ctx.moveTo(x, y + h * 0.55);
  ctx.lineTo(x + w, y + h * 0.55);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = "rgba(15,18,12,0.9)";
  ctx.lineWidth = 3;
  rr(ctx, x, y, w, h, 5);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  rr(ctx, x + 2, y + 2, w - 4, h - 4, 4);
  ctx.stroke();
}

export function drawWall(
  ctx: CanvasRenderingContext2D,
  width: number,
  top: number,
  bottom: number,
  opts: { chainOk: boolean; clock: number },
): void {
  const h = bottom - top;
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  g.addColorStop(0, C.wallLo);
  g.addColorStop(0.55, C.wall);
  g.addColorStop(1, C.wallHi);
  ctx.fillStyle = g;
  ctx.fillRect(-60, top, width + 120, h);

  // panel seams
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 1.5;
  for (let x = -60; x < width + 60; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 1;
  for (let x = -60; x < width + 60; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x + 1.5, top);
    ctx.lineTo(x + 1.5, bottom);
    ctx.stroke();
  }

  const dusk = duskAmount(opts.clock);
  drawWindow(ctx, 96, top + 34, 286, 116, dusk);
  drawWindow(ctx, 1218, top + 34, 286, 116, dusk);

  // logo plate
  ctx.save();
  ctx.shadowColor = "rgba(199,240,74,0.22)";
  ctx.shadowBlur = 18;
  textCache.draw(ctx, "NEXUS", 800, top + 40, F.logo, C.mist, "center", 8);
  ctx.restore();
  textCache.draw(
    ctx,
    "COMPANY CONSOLE",
    800,
    top + 76,
    F.sub,
    "rgba(199,240,74,0.75)",
    "center",
    5.4,
  );
  ctx.strokeStyle = "rgba(199,240,74,0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(628, top + 104);
  ctx.lineTo(972, top + 104);
  ctx.stroke();

  drawVaultDoor(ctx, 1084, top + 96, opts.chainOk);
  drawCorkboard(ctx, 352, top + 40);

  // baseboard + trim
  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.fillRect(-60, bottom - 12, width + 120, 12);
  ctx.strokeStyle = "rgba(199,240,74,0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-60, bottom - 12);
  ctx.lineTo(width + 60, bottom - 12);
  ctx.stroke();
}

/** How far into the evening the room is, 0 (day) .. 1 (night). */
export function duskAmount(clock: number): number {
  const d = new Date(clock);
  const hour = d.getHours() + d.getMinutes() / 60;
  if (hour < 6) return 1;
  if (hour < 8) return 1 - (hour - 6) / 2;
  if (hour < 17) return 0;
  if (hour < 20) return (hour - 17) / 3;
  return 1;
}

function drawVaultDoor(ctx: CanvasRenderingContext2D, cx: number, cy: number, ok: boolean) {
  ctx.save();
  const r = 44;
  ctx.fillStyle = "rgba(18,21,15,0.9)";
  rr(ctx, cx - r - 8, cy - r - 8, (r + 8) * 2, (r + 8) * 2, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.stroke();

  const ring = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  ring.addColorStop(0, "#6b6a4a");
  ring.addColorStop(0.5, "#9a9566");
  ring.addColorStop(1, "#4a4a34");
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#242a1e";
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = ring;
  ctx.stroke();

  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12);
    ctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fillStyle = "#1b2016";
  ctx.fill();
  ctx.strokeStyle = ok ? "rgba(199,240,74,0.55)" : "rgba(226,87,76,0.6)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 4.4, 0, Math.PI * 2);
  ctx.fillStyle = ok ? C.lime : C.alert;
  ctx.fill();
  if (ok) {
    ctx.shadowColor = "rgba(199,240,74,0.6)";
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  textCache.draw(ctx, "VAULTD", cx, cy + r + 10, F.tiny, "rgba(199,240,74,0.5)", "center", 2.4);
  ctx.restore();
}

function drawCorkboard(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.fillStyle = "rgba(24,29,20,0.85)";
  rr(ctx, x, y, 210, 108, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(216,164,65,0.28)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  textCache.draw(ctx, "ACTIVE CHARTER", x + 12, y + 10, F.tiny, "rgba(216,164,65,0.85)", "left", 2);
  ctx.fillStyle = "rgba(233,235,228,0.05)";
  rr(ctx, x + 12, y + 26, 186, 30, 3);
  ctx.fill();
  ctx.fillStyle = "rgba(233,235,228,0.035)";
  rr(ctx, x + 12, y + 62, 186, 30, 3);
  ctx.fill();
  ctx.fillStyle = "rgba(199,240,74,0.55)";
  ctx.fillRect(x + 18, y + 36, 46, 2);
  ctx.fillRect(x + 18, y + 42, 88, 2);
  ctx.fillStyle = "rgba(233,235,228,0.2)";
  ctx.fillRect(x + 18, y + 70, 62, 2);
  ctx.fillRect(x + 18, y + 76, 104, 2);
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * Wings
 * ------------------------------------------------------------------ */

export interface WingView {
  dept: Department;
  working: number;
  active: number;
  open: number;
  blocked: number;
  load: number;
  hovered: boolean;
  focused: boolean;
  selected: boolean;
}

export function drawWing(ctx: CanvasRenderingContext2D, wing: WingLayout, v: WingView): void {
  const gated = v.dept.status === "gated" || v.dept.status === "planned";
  const staffing = v.dept.status === "staffing";

  ctx.save();
  rr(ctx, wing.x, wing.y, wing.w, wing.h, 12);
  const fill = ctx.createLinearGradient(0, wing.y, 0, wing.y + wing.h);
  fill.addColorStop(0, hsla(wing.hue, 16, gated ? 6 : 12, 0.92));
  fill.addColorStop(1, hsla(wing.hue, 16, gated ? 5 : 9, 0.92));
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.strokeStyle = v.focused
    ? hsla(wing.hue, 70, 62, 0.75)
    : v.hovered
      ? hsla(wing.hue, 55, 55, 0.5)
      : hsla(wing.hue, 30, 40, 0.28);
  ctx.lineWidth = v.focused ? 2 : 1.2;
  ctx.stroke();

  // top-lit inner edge
  ctx.strokeStyle = hsla(wing.hue, 40, 70, 0.14);
  ctx.lineWidth = 1;
  rr(ctx, wing.x + 2, wing.y + 2, wing.w - 4, wing.h - 4, 10);
  ctx.stroke();

  if (gated) {
    ctx.save();
    rr(ctx, wing.x + 1, wing.y + 1, wing.w - 2, wing.h - 2, 11);
    ctx.clip();
    ctx.strokeStyle = "rgba(255,255,255,0.035)";
    ctx.lineWidth = 8;
    for (let i = -wing.h; i < wing.w + wing.h; i += 26) {
      ctx.beginPath();
      ctx.moveTo(wing.x + i, wing.y);
      ctx.lineTo(wing.x + i + wing.h, wing.y + wing.h);
      ctx.stroke();
    }
    ctx.restore();
  }

  // nameplate
  const plateW = Math.min(wing.w - 24, 22 + v.dept.short.length * 6.4);
  ctx.fillStyle = "rgba(9,11,7,0.72)";
  rr(ctx, wing.x + 10, wing.y + 9, plateW, 15, 3);
  ctx.fill();
  ctx.fillStyle = hsla(wing.hue, 65, 58, 0.9);
  ctx.fillRect(wing.x + 10, wing.y + 9, 2.4, 15);
  textCache.draw(
    ctx,
    v.dept.short,
    wing.x + 17,
    wing.y + 13.5,
    F.micro,
    gated ? "rgba(233,235,228,0.45)" : "rgba(233,235,228,0.92)",
    "left",
    1.5,
  );

  // status chip
  const status = v.dept.status;
  const chipLabel =
    status === "live" ? "LIVE" : staffing ? "STAFFING" : status === "gated" ? "GATED" : "PLANNED";
  const chipColor = status === "live" ? C.lime : staffing ? C.amber : "rgba(141,147,132,0.9)";
  const cw = 9 + chipLabel.length * 5.2;
  ctx.fillStyle =
    status === "live"
      ? "rgba(199,240,74,0.12)"
      : staffing
        ? "rgba(226,160,76,0.12)"
        : "rgba(255,255,255,0.05)";
  rr(ctx, wing.x + wing.w - cw - 10, wing.y + 9, cw, 14, 3);
  ctx.fill();
  ctx.strokeStyle = chipColor;
  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.globalAlpha = 1;
  textCache.draw(
    ctx,
    chipLabel,
    wing.x + wing.w - 10 - cw / 2,
    wing.y + 12.5,
    F.tiny,
    chipColor,
    "center",
    1.4,
  );

  // gate lock
  if (gated) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = "rgba(233,235,228,0.4)";
    ctx.lineWidth = 1.4;
    const lx = wing.x + wing.w / 2;
    const ly = wing.y + wing.h / 2 + 4;
    rr(ctx, lx - 6, ly - 2, 12, 9, 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx, ly - 2, 3.6, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * The part of a wing that moves: the envelope bar and the live counters. Split
 * from the shell so a still floor can be blitted from a cached layer and only
 * this part is repainted every frame.
 */
export function drawWingStats(ctx: CanvasRenderingContext2D, wing: WingLayout, v: WingView): void {
  const gated = v.dept.status === "gated" || v.dept.status === "planned";
  const barX = wing.x + 12;
  const barY = wing.y + wing.h - 22;
  const barW = wing.w - 24;
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  rr(ctx, barX, barY, barW, 3, 1.5);
  ctx.fill();
  const load = Math.min(1, v.load);
  const loadColor = load > 0.92 ? C.alert : load > 0.75 ? C.amber : hsla(wing.hue, 65, 58, 1);
  ctx.fillStyle = loadColor;
  rr(ctx, barX, barY, Math.max(2, barW * load), 3, 1.5);
  ctx.fill();

  const foot = gated
    ? "NOT STAFFED"
    : `${v.working}/${v.active} working · ${v.open} open${v.blocked ? ` · ${v.blocked} held` : ""}`;
  textCache.draw(
    ctx,
    foot,
    barX,
    barY + 5,
    F.tiny,
    gated ? "rgba(141,147,132,0.7)" : "rgba(233,235,228,0.52)",
    "left",
    0.8,
  );
  textCache.draw(
    ctx,
    `${Math.round(load * 100)}%`,
    barX + barW,
    barY + 5,
    F.tiny,
    loadColor,
    "right",
    0.8,
  );
}

/* ------------------------------------------------------------------ *
 * Desks
 * ------------------------------------------------------------------ */

export interface DeskView {
  seat?: Seat;
  spec?: AvatarSpec;
  hovered: boolean;
  selected: boolean;
  now: number;
  hue: number;
}

/**
 * A single glyph on the desk that says how the person is doing without a
 * tooltip: anger, overload, exhaustion, or a genuine good day.
 */
function emoteFor(seat: Seat): { glyph: string; bg: string; fg: string } | null {
  const a = seat.affect;
  if (a.anger > 0.62) return { glyph: "!", bg: "rgba(226,87,76,0.30)", fg: "#ff9b8f" };
  if (a.stress > 0.74) return { glyph: "~", bg: "rgba(226,160,76,0.26)", fg: "#ffc98a" };
  if (a.energy < 0.22) return { glyph: "z", bg: "rgba(157,182,255,0.20)", fg: "#b8c8ff" };
  if (a.mood > 0.5 && a.morale > 0.62 && a.stress < 0.4) {
    return { glyph: "+", bg: "rgba(199,240,74,0.22)", fg: "#d6ff7a" };
  }
  return null;
}

function heatColor(stress: number, anger: number): string {
  const hot = anger > 0.6;
  const t = Math.max(0, Math.min(1, stress));
  if (hot) return `rgba(226,87,76,${0.2 + t * 0.5})`;
  return `rgba(226,160,76,${0.12 + t * 0.45})`;
}

export function drawDesk(ctx: CanvasRenderingContext2D, d: DeskSlot, v: DeskView): void {
  const seat = v.seat;
  const offline = !seat || seat.status === "offline";
  const away = !!seat?.away;
  const w = d.w;
  const h = d.h;
  const left = d.x - w / 2;
  const top = d.y;
  const status = seat?.status ?? "offline";
  const p = 0.5 + 0.5 * Math.sin(v.now / 420 + d.index);

  ctx.save();
  if (offline) ctx.globalAlpha = 0.42;

  // floor shadow + status ring
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  ctx.ellipse(d.x, top + h * 0.92, w * 0.52, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  if (seat && !offline) {
    ctx.strokeStyle = STATUS_COLOR[status] ?? C.lime;
    ctx.globalAlpha =
      status === "working" || status === "awaiting_approval" ? 0.35 + p * 0.45 : 0.28;
    ctx.lineWidth = status === "awaiting_approval" || status === "blocked" ? 2 : 1.3;
    ctx.beginPath();
    ctx.ellipse(
      d.x,
      top + h * 0.9,
      w * 0.5 + (status === "working" ? p * 2 : 0),
      8,
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.globalAlpha = 1;

    // the aura you can read from across the room: how much pressure they carry
    if (seat.affect.stress > 0.5 || seat.affect.anger > 0.55) {
      const heat = Math.max(seat.affect.stress, seat.affect.anger);
      ctx.strokeStyle = heatColor(heat, seat.affect.anger);
      ctx.lineWidth = 1 + heat * 1.6;
      ctx.globalAlpha = 0.25 + heat * 0.55;
      ctx.beginPath();
      ctx.ellipse(d.x, top + h * 0.9, w * 0.6 + heat * 5, 11 + heat * 3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // monitor (behind avatar, left third)
  const mx = left + w * 0.2;
  const my = top - 6;
  ctx.fillStyle = "rgba(12,15,10,0.95)";
  rr(ctx, mx - 15, my - 21, 30, 21, 2.5);
  ctx.fill();
  const screenTint =
    status === "working"
      ? "rgba(199,240,74,0.5)"
      : status === "reviewing"
        ? "rgba(127,215,196,0.42)"
        : status === "blocked"
          ? "rgba(226,87,76,0.5)"
          : status === "awaiting_approval"
            ? "rgba(226,160,76,0.45)"
            : "rgba(120,140,110,0.14)";
  ctx.fillStyle = screenTint;
  rr(ctx, mx - 12.6, my - 18.4, 25.2, 15.6, 1.5);
  ctx.fill();
  if (status === "working" || status === "reviewing") {
    ctx.fillStyle = "rgba(9,11,7,0.55)";
    for (let i = 0; i < 3; i += 1) {
      const lineW = 8 + ((d.index * 7 + i * 11) % 11);
      ctx.fillRect(mx - 10.6, my - 16 + i * 4.2, lineW, 1.4);
    }
  }
  ctx.fillStyle = "rgba(30,34,26,0.95)";
  ctx.fillRect(mx - 2, my, 4, 3);
  ctx.fillRect(mx - 6, my + 3, 12, 1.6);

  // avatar (behind desk) — absent when they have stepped away
  if (seat && !offline && v.spec && !away) {
    const pose =
      seat.affect.energy < 0.2
        ? "doze"
        : seat.status === "working"
          ? "typing"
          : seat.status === "reviewing"
            ? "review"
            : seat.status === "blocked"
              ? "doze"
              : "idle";
    const bob =
      pose === "typing"
        ? Math.sin(v.now / 220 + d.index) * 0.7
        : Math.sin(v.now / 900 + d.index) * 0.9;
    drawAvatar(ctx, v.spec, pose, v.hue, d.x + w * 0.1, top + h * 0.52 + bob, 1, 0.92);
  }

  // chair
  if (seat && !offline) {
    ctx.fillStyle = "rgba(20,24,17,0.9)";
    rr(ctx, d.x + w * 0.1 - 13, top + h * 0.46, 26, 20, 6);
    ctx.fill();
  }

  // desk body
  const bodyTop = top + h * 0.5;
  const bodyH = h * 0.5;
  const bodyGrad = ctx.createLinearGradient(0, bodyTop, 0, bodyTop + bodyH);
  bodyGrad.addColorStop(0, hsla(v.hue, 10, 20, 1));
  bodyGrad.addColorStop(1, hsla(v.hue, 10, 12, 1));
  ctx.fillStyle = bodyGrad;
  rr(ctx, left, bodyTop, w, bodyH, 5);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  rr(ctx, left + 0.5, bodyTop + 0.5, w - 1, bodyH - 1, 5);
  ctx.stroke();

  // desk surface slab
  const slabH = 6;
  ctx.fillStyle = hsla(v.hue, 12, 27, 1);
  rr(ctx, left - 3, bodyTop - slabH, w + 6, slabH + 3, 3);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  rr(ctx, left - 3, bodyTop - slabH, w + 6, 1.6, 1);
  ctx.fill();

  // keyboard + paper
  ctx.fillStyle = "rgba(228,232,220,0.22)";
  rr(ctx, left + w * 0.24, bodyTop - 3.4, w * 0.3, 3, 1);
  ctx.fill();
  ctx.fillStyle = "rgba(233,235,228,0.16)";
  ctx.fillRect(left + w * 0.66, bodyTop - 3, 10, 2.4);

  // an empty chair and a coffee: the clearest "this person stepped out" there is
  if (seat && away) {
    ctx.fillStyle = "rgba(233,235,228,0.5)";
    rr(ctx, left + w * 0.62, bodyTop - 8, 7, 7, 1.5);
    ctx.fill();
    ctx.strokeStyle = "rgba(233,235,228,0.5)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(left + w * 0.62 + 8, bodyTop - 4.6, 2.2, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(216,164,65,0.35)";
    ctx.fillRect(left + w * 0.62 + 1, bodyTop - 7, 5, 0.8);
  }

  // how they feel, in one glyph
  const emote = seat && !offline ? emoteFor(seat) : null;
  if (emote) {
    const ex = d.x + w * 0.34;
    const ey = top + h * 0.5 - 12;
    ctx.fillStyle = emote.bg;
    rr(ctx, ex - 6, ey - 2.4, 12, 10, 3);
    ctx.fill();
    textCache.draw(ctx, emote.glyph, ex, ey - 0.8, F.tiny, emote.fg, "center", 0);
  }

  // selection / hover
  if (v.selected || v.hovered) {
    ctx.strokeStyle = v.selected ? C.lime : "rgba(199,240,74,0.5)";
    ctx.lineWidth = v.selected ? 1.8 : 1.1;
    rr(ctx, left - 4, top - 8, w + 8, h * 0.62 + 10, 8);
    ctx.stroke();
  }

  // labels
  if (seat) {
    textCache.draw(
      ctx,
      away ? "AWAY" : seat.roleLabel.toUpperCase(),
      d.x,
      bodyTop + bodyH - 12,
      F.micro,
      away ? "rgba(157,182,255,0.9)" : "rgba(216,164,65,0.92)",
      "center",
      1.4,
    );
    textCache.draw(
      ctx,
      seat.codename.toUpperCase(),
      d.x,
      bodyTop + bodyH + 1,
      F.name,
      away ? "rgba(233,235,228,0.5)" : C.mist,
      "center",
      1.1,
    );
    // tier chip
    const chip = seat.tier;
    ctx.fillStyle = seat.brain === "teacher" ? "rgba(233,235,228,0.1)" : "rgba(199,240,74,0.14)";
    rr(ctx, d.x - 9, top + h * 0.5 - 11, 18, 9, 2);
    ctx.fill();
    textCache.draw(
      ctx,
      chip,
      d.x,
      top + h * 0.5 - 9.4,
      F.tiny,
      seat.brain === "teacher" ? "rgba(233,235,228,0.6)" : C.lime,
      "center",
      0.4,
    );
  } else {
    textCache.draw(
      ctx,
      "VACANT",
      d.x,
      bodyTop + bodyH - 8,
      F.tiny,
      "rgba(141,147,132,0.5)",
      "center",
      2,
    );
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * Bubbles
 * ------------------------------------------------------------------ */

export interface BubbleBox {
  /** the point the tail hangs from */
  ax: number;
  x: number;
  y: number;
  w: number;
  h: number;
  short: string;
  tone: string;
}

/**
 * Measuring text is the expensive half of a speech bubble, and the string only
 * changes when somebody's activity does. Lay the box out once, paint it every
 * frame.
 */
export function measureBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  tone: string,
  align: "left" | "center" | "right" = "center",
  maxW = 132,
): BubbleBox {
  const clean = text.replace(/\s+/g, " ").trim();
  const short = clean.length > 24 ? `${clean.slice(0, 23)}…` : clean;
  ctx.save();
  ctx.font = F.body;
  const tw = Math.min(maxW, ctx.measureText(short).width + 18);
  ctx.restore();
  const h = 18;
  const bx = align === "center" ? x - tw / 2 : align === "left" ? x : x - tw;
  return { ax: x, x: bx, y, w: tw, h, short, tone };
}

export function drawBubble(ctx: CanvasRenderingContext2D, b: BubbleBox): void {
  const { ax: x, x: bx, y, w: tw, h, short, tone } = b;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = "rgba(240,240,232,0.96)";
  rr(ctx, bx, y, tw, h, 6);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // tail
  ctx.beginPath();
  ctx.moveTo(Math.min(bx + tw - 12, Math.max(bx + 10, x - 4)), y + h - 1);
  ctx.lineTo(x, y + h + 6);
  ctx.lineTo(Math.min(bx + tw - 6, Math.max(bx + 16, x + 4)), y + h - 1);
  ctx.closePath();
  ctx.fill();

  // status tick
  ctx.fillStyle = tone;
  rr(ctx, bx + 4, y + 4.5, 3, h - 9, 1.5);
  ctx.fill();

  textCache.draw(ctx, short, bx + 11, y + 4.6, F.body, "#20241c", "left", 0);
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * Props
 * ------------------------------------------------------------------ */

export function drawPlant(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 11, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5a4632";
  rr(ctx, -7, -9, 14, 11, 2);
  ctx.fill();
  ctx.fillStyle = "#3f7a44";
  for (let i = 0; i < 5; i += 1) {
    const a = -Math.PI / 2 + (i - 2) * 0.5;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -16, 3.4, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#4f9152";
  ctx.beginPath();
  ctx.ellipse(0, -20, 3, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawCooler(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 8, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#cfd6cc";
  rr(ctx, -5, -16, 10, 11, 2);
  ctx.fill();
  ctx.fillStyle = "rgba(140,200,220,0.5)";
  rr(ctx, -6, -28, 12, 13, 4);
  ctx.fill();
  ctx.restore();
}

export function drawCabinet(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath();
  ctx.ellipse(0, 1, 11, 2.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2a3024";
  rr(ctx, -12, -20, 24, 21, 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(-11, -16 + i * 6);
    ctx.lineTo(11, -16 + i * 6);
    ctx.stroke();
  }
  ctx.restore();
}

export const DESK_HEIGHT = DESK_H;
