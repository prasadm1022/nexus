import { DEPT_SPECS } from "../data/casting";
import type { Seat } from "../data/contract";

export const WORLD = {
  x0: -40,
  y0: -214,
  x1: 1640,
  y1: 1056,
  wallTop: -190,
  wallBottom: 0,
};

export const DESK_W = 104;
export const DESK_H = 62;

export interface DeskSlot {
  index: number;
  seatId?: string;
  seat?: Seat;
  /** centre of the desk top edge */
  x: number;
  y: number;
  w: number;
  h: number;
  deptId: string;
  hue: number;
}

export interface WingLayout {
  deptId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hue: number;
  desks: DeskSlot[];
}

export interface Layout {
  wings: WingLayout[];
  desks: DeskSlot[];
  bySeat: Map<string, DeskSlot>;
  byDept: Map<string, WingLayout>;
}

const GATE_STATUS = new Set(["gated", "planned"]);

export function buildLayout(
  seats: Seat[],
  departments: Record<string, { x: number; y: number; w: number; h: number; hue: number }>,
): Layout {
  const wings: WingLayout[] = [];
  const desks: DeskSlot[] = [];
  const bySeat = new Map<string, DeskSlot>();
  const byDept = new Map<string, WingLayout>();

  for (const spec of DEPT_SPECS) {
    const room = departments[spec.id];
    if (!room) continue;

    const deptSeats = seats.filter((s) => s.deptId === spec.id);
    const gated = GATE_STATUS.has(spec.status);
    const count = Math.max(gated ? 2 : deptSeats.length, 1);

    const cols = count <= 3 ? Math.min(count, 3) : 2;
    const rows = Math.ceil(count / cols);
    const innerX = room.x + 20;
    const innerW = room.w - 40;
    const innerY = room.y + 52;
    const innerH = room.h - 74;
    const cellW = innerW / cols;
    const cellH = innerH / rows;

    const wing: WingLayout = {
      deptId: spec.id,
      x: room.x,
      y: room.y,
      w: room.w,
      h: room.h,
      hue: room.hue,
      desks: [],
    };

    for (let i = 0; i < count; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, count - row * cols);
      const rowOffset = ((cols - inRow) * cellW) / 2;
      const x = innerX + rowOffset + cellW * (col + 0.5);
      const y = innerY + cellH * (row + 0.62);
      const seat = deptSeats[i];
      const slot: DeskSlot = {
        index: i,
        seatId: seat?.id,
        seat,
        x,
        y,
        w: Math.min(DESK_W, cellW - 10),
        h: Math.min(DESK_H, cellH - 28),
        deptId: spec.id,
        hue: room.hue,
      };
      wing.desks.push(slot);
      desks.push(slot);
      if (seat) bySeat.set(seat.id, slot);
    }

    wings.push(wing);
    byDept.set(spec.id, wing);
  }

  return { wings, desks, bySeat, byDept };
}

/** Props are placed once per wing so the floor does not feel stamped. */
export function wingProps(
  wing: WingLayout,
): Array<{ kind: "plant" | "cabinet" | "cooler"; x: number; y: number; s: number }> {
  const out: Array<{ kind: "plant" | "cabinet" | "cooler"; x: number; y: number; s: number }> = [];
  const seed = wing.deptId.length * 3 + wing.deptId.charCodeAt(0);
  out.push({
    kind: "plant",
    x: wing.x + wing.w - 16,
    y: wing.y + wing.h - 14,
    s: 0.9 + (seed % 5) / 20,
  });
  if (seed % 3 === 0)
    out.push({ kind: "cooler", x: wing.x + 14, y: wing.y + wing.h - 10, s: 0.85 });
  else out.push({ kind: "cabinet", x: wing.x + 16, y: wing.y + wing.h - 18, s: 0.8 });
  return out;
}
