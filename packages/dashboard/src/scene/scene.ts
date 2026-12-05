import type { TraceEvent } from "../data/contract";
import type { Tier } from "../perf/quality";
import type { World } from "../sim/world";
import { C } from "./palette";
import { buildLayout, wingProps, type DeskSlot, type Layout, WORLD } from "./layout";
import {
  drawBubble,
  drawCabinet,
  drawCooler,
  drawDesk,
  drawFloor,
  drawPlant,
  drawWall,
  drawWing,
  drawWingStats,
  duskAmount,
  measureBubble,
  type BubbleBox,
  type WingView,
} from "./art";
import { avatarSpec, type AvatarSpec } from "./avatar";
import type { Camera } from "./camera";
import { F, rr } from "./art";
import { textCache } from "./text";

interface Packet {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  born: number;
  life: number;
  hue: number;
  tone: "review" | "contract" | "alert";
}

interface Chip {
  x: number;
  y: number;
  text: string;
  tone: string;
  born: number;
  life: number;
}

/** A piece of paper thrown when a department delivers. */
interface Confetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hue: number;
  size: number;
  born: number;
  life: number;
}

const PARTY_HUES = [38, 88, 168, 200, 12];

/** How many pieces of paper the floor can throw and still look like a party. */
const CONFETTI = 44;
const CONFETTI_LEAN = 18;

export interface SceneInput {
  world: World;
  camera: Camera;
  now: number;
  selectedSeatId: string | null;
  focusDeptId: string | null;
  hoveredSeatId: string | null;
  showBubbles: boolean;
  reducedMotion: boolean;
  /** device pixels per CSS pixel this frame is being painted at */
  dpr: number;
  quality: Tier;
}

interface WingStats {
  working: number;
  active: number;
  blocked: number;
  open: number;
  load: number;
}

export class OfficeScene {
  layout: Layout | null = null;
  private specs = new Map<string, AvatarSpec>();
  private packets: Packet[] = [];
  private chips: Chip[] = [];
  private confetti: Confetti[] = [];
  /** desks back-to-front, sorted once — the order never changes, only the seats */
  private sorted: DeskSlot[] = [];
  /** wing counters, recomputed only when an event has actually landed */
  private stats = new Map<string, WingStats>();
  private statsRev = -1;
  /** laid-out speech, remeasured a few times a second instead of every frame */
  private bubbles: BubbleBox[] = [];
  private bubbleAt = 0;
  /**
   * The room itself — floor, wall, wings, props — never changes between events.
   * It is painted into this canvas once and blitted while the camera holds
   * still, which is what lets the console run on a machine with no GPU headroom.
   */
  private backdrop: HTMLCanvasElement | null = null;
  private backdropCtx: CanvasRenderingContext2D | null = null;
  private backdropKey = "";
  /** how many times the room was actually repainted, versus blitted from cache */
  painted = 0;
  blitted = 0;

  sync(world: World): void {
    if (!world.booted) return;
    if (!this.layout) {
      this.layout = buildLayout(
        world.seatOrder.map((id) => world.seats[id]),
        world.departments,
      );
      // the desks overlap, so they must be painted back to front; that order is
      // fixed at layout time and was previously re-sorted on every frame
      this.sorted = [...this.layout.desks].sort((a, b) => a.y - b.y);
      for (const id of world.seatOrder) {
        const seat = world.seats[id];
        if (!this.specs.has(seat.id)) this.specs.set(seat.id, avatarSpec(seat.avatarSeed));
      }
    }
    this.ensureStats(world);
  }

  /** Drop the cached room, e.g. after the canvas resolution changed. */
  invalidate(): void {
    this.backdropKey = "";
  }

  private ensureStats(world: World): void {
    if (this.statsRev === world.rev) return;
    this.statsRev = world.rev;

    const open = new Map<string, number>();
    for (const id of world.ticketOrder) {
      const t = world.tickets[id];
      if (t && t.state !== "done" && t.state !== "cancelled")
        open.set(t.deptId, (open.get(t.deptId) ?? 0) + 1);
    }
    const seats = new Map<string, { working: number; active: number; blocked: number }>();
    for (const id of world.seatOrder) {
      const s = world.seats[id];
      if (!s) continue;
      const acc = seats.get(s.deptId) ?? { working: 0, active: 0, blocked: 0 };
      if (s.status !== "offline") acc.active += 1;
      if (s.status === "working" || s.status === "reviewing") acc.working += 1;
      if (s.status === "blocked" || s.status === "awaiting_approval") acc.blocked += 1;
      seats.set(s.deptId, acc);
    }

    this.stats.clear();
    for (const wing of this.layout?.wings ?? []) {
      const acc = seats.get(wing.deptId) ?? { working: 0, active: 0, blocked: 0 };
      const env = world.envelopes[`env_${wing.deptId}`];
      this.stats.set(wing.deptId, {
        working: acc.working,
        active: acc.active,
        blocked: acc.blocked,
        open: open.get(wing.deptId) ?? 0,
        load: env ? env.llmUsd / env.capLlmUsd : 0,
      });
    }
  }

  private viewFor(wing: Layout["wings"][number], world: World, input: SceneInput): WingView {
    const stats = this.stats.get(wing.deptId);
    return {
      dept: world.departments[wing.deptId],
      working: stats?.working ?? 0,
      active: stats?.active ?? 0,
      open: stats?.open ?? 0,
      blocked: stats?.blocked ?? 0,
      load: stats?.load ?? 0,
      hovered: input.hoveredSeatId
        ? wing.desks.some((d) => d.seatId === input.hoveredSeatId)
        : false,
      focused: input.focusDeptId === wing.deptId,
      selected: false,
    };
  }

  onEvent(e: TraceEvent, world: World): void {
    const layout = this.layout;
    if (!layout) return;
    if (e.t === "handoff") {
      const from = layout.bySeat.get(e.fromSeatId);
      const to = layout.bySeat.get(e.toSeatId);
      if (from && to) {
        this.packets.push({
          fromX: from.x,
          fromY: from.y - 10,
          toX: to.x,
          toY: to.y - 10,
          born: performance.now(),
          life: 1150,
          hue: e.kind === "review" ? 168 : 74,
          tone: e.kind,
        });
      }
      return;
    }
    if (e.t === "run.completed") {
      const desk = layout.bySeat.get(e.run.seatId);
      if (desk) {
        this.chips.push({
          x: desk.x,
          y: desk.y - 18,
          text: `${e.run.outcome === "ok" ? "+" : "!"}$${e.run.usd.toFixed(2)}`,
          tone: e.run.outcome === "ok" ? C.lime : C.alert,
          born: performance.now(),
          life: 1500,
        });
      }
      return;
    }
    if (e.t === "approval.created") {
      const desk = layout.bySeat.get(e.approval.seatId);
      if (desk) {
        this.chips.push({
          x: desk.x,
          y: desk.y - 30,
          text: `approval · ${e.approval.kind}`,
          tone: C.amber,
          born: performance.now(),
          life: 2200,
        });
      }
      return;
    }
    if (e.t === "ritual") {
      const wing = layout.wings.find((w) => w.deptId === e.deptId);
      const now = performance.now();
      const cx = wing ? wing.x + wing.w / 2 : 0;
      const cy = wing ? wing.y + wing.h / 2 : 0;
      if (e.party && wing) {
        // paper in the air over the wing that shipped it — the visual half of
        // "the floor stopped and said thank you"
        for (let i = 0; i < CONFETTI; i += 1) {
          const angle = (Math.PI * 2 * i) / CONFETTI + (i % 5) * 0.21;
          const speed = 26 + (i % 7) * 11;
          this.confetti.push({
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 30,
            hue: PARTY_HUES[i % PARTY_HUES.length],
            size: 1.7 + (i % 3) * 0.9,
            born: now,
            life: 1900 + (i % 6) * 220,
          });
        }
      }
      if (wing) {
        this.chips.push({
          x: cx,
          y: cy - 34,
          text: e.title,
          tone: C.brass,
          born: now,
          life: 3000,
        });
      }
      return;
    }
    if (e.t === "ticket.state" && (e.state === "escalated" || e.state === "blocked")) {
      const ticket = world.tickets[e.ticketId];
      const desk = ticket?.assignee ? layout.bySeat.get(ticket.assignee) : undefined;
      if (desk) {
        this.chips.push({
          x: desk.x,
          y: desk.y - 24,
          text: e.state === "escalated" ? "escalated to CEO" : "blocked",
          tone: C.alert,
          born: performance.now(),
          life: 2000,
        });
      }
    }
  }

  hitTest(wx: number, wy: number): DeskSlot | null {
    if (!this.layout) return null;
    let best: DeskSlot | null = null;
    for (const d of this.layout.desks) {
      if (wx >= d.x - 46 && wx <= d.x + 46 && wy >= d.y - 26 && wy <= d.y + d.h + 18) {
        if (!best || d.y > best.y) best = d;
      }
    }
    return best;
  }

  wingAt(wx: number, wy: number): string | null {
    if (!this.layout) return null;
    for (const wing of this.layout.wings) {
      if (wx >= wing.x && wx <= wing.x + wing.w && wy >= wing.y && wy <= wing.y + wing.h) {
        return wing.deptId;
      }
    }
    return null;
  }

  frame(ctx: CanvasRenderingContext2D, vw: number, vh: number, input: SceneInput): void {
    const { world, now, dpr } = input;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.layout) {
      ctx.fillStyle = C.ink;
      ctx.fillRect(0, 0, vw, vh);
      return;
    }

    this.paintBackdrop(ctx, vw, vh, input);

    ctx.save();
    input.camera.apply(ctx);

    const focused = input.focusDeptId;

    // Only the counters move. The wing shells, props, floor and wall are in the
    // cached backdrop above, so a still floor costs one blit plus this.
    for (const wing of this.layout.wings) {
      if (!world.departments[wing.deptId]) continue;
      ctx.globalAlpha = focused && focused !== wing.deptId ? 0.38 : 1;
      drawWingStats(ctx, wing, this.viewFor(wing, world, input));
      ctx.globalAlpha = 1;
    }

    for (const desk of this.sorted) {
      if (!desk.seat) {
        ctx.globalAlpha = focused && focused !== desk.deptId ? 0.25 : 0.75;
        drawDesk(ctx, desk, {
          seat: undefined,
          hovered: false,
          selected: false,
          now,
          hue: desk.hue,
        });
        ctx.globalAlpha = 1;
        continue;
      }
      ctx.globalAlpha = focused && focused !== desk.deptId ? 0.45 : 1;
      drawDesk(ctx, desk, {
        seat: desk.seat,
        spec: this.specs.get(desk.seat.id),
        hovered: input.hoveredSeatId === desk.seat.id,
        selected: input.selectedSeatId === desk.seat.id,
        now,
        hue: desk.hue,
      });
      ctx.globalAlpha = 1;
    }

    this.drawPackets(ctx, now, input.quality !== "lean");
    this.drawChips(ctx, now);
    this.drawConfetti(ctx, now, input.quality === "lean" ? CONFETTI_LEAN : CONFETTI);

    if (input.showBubbles) {
      // Speech is editorial and changes at human speed, so it is laid out a few
      // times a second rather than re-measured on every frame.
      if (now - this.bubbleAt > 200) {
        this.bubbleAt = now;
        this.layoutBubbles(ctx, input);
      }
      for (const bubble of this.bubbles) drawBubble(ctx, bubble);
    }

    ctx.restore();

    // The vignette is a CSS layer now: it is screen-space, never changes, and
    // repainting a full-screen radial gradient every frame was pure waste.
  }

  /**
   * The room, painted once into its own canvas and blitted while nothing about
   * it has changed. The key covers everything that can move a static pixel:
   * viewport, resolution, camera, focus, hover, dusk and department status.
   */
  private paintBackdrop(
    ctx: CanvasRenderingContext2D,
    vw: number,
    vh: number,
    input: SceneInput,
  ): void {
    const { world, camera, dpr } = input;
    const key = this.backdropSignature(vw, vh, input);

    if (!this.backdrop) {
      this.backdrop = document.createElement("canvas");
      this.backdropCtx = this.backdrop.getContext("2d");
    }
    const backdrop = this.backdrop;
    const bctx = this.backdropCtx;
    if (!bctx) return;

    const w = Math.max(1, Math.round(vw * dpr));
    const h = Math.max(1, Math.round(vh * dpr));
    if (key !== this.backdropKey || backdrop.width !== w || backdrop.height !== h) {
      // resizing clears the canvas and its context state, so set both after
      if (backdrop.width !== w) backdrop.width = w;
      if (backdrop.height !== h) backdrop.height = h;
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.fillStyle = C.ink;
      bctx.fillRect(0, 0, vw, vh);

      bctx.save();
      camera.apply(bctx);

      drawFloor(bctx, -160, WORLD.wallTop - 40, WORLD.x1 + 160, WORLD.y1 + 80);
      drawWall(bctx, 1600, WORLD.wallTop, WORLD.wallBottom, {
        chainOk: world.audit.length > 0,
        clock: world.clock,
      });

      for (const wing of this.layout!.wings) {
        const dept = world.departments[wing.deptId];
        if (!dept) continue;
        const view = this.viewFor(wing, world, input);
        bctx.globalAlpha = input.focusDeptId && input.focusDeptId !== wing.deptId ? 0.38 : 1;
        drawWing(bctx, wing, view);
        for (const prop of wingProps(wing)) {
          if (prop.kind === "plant") drawPlant(bctx, prop.x, prop.y, prop.s);
          else if (prop.kind === "cooler") drawCooler(bctx, prop.x, prop.y, prop.s);
          else drawCabinet(bctx, prop.x, prop.y, prop.s);
        }
        bctx.globalAlpha = 1;
      }

      bctx.restore();
      this.backdropKey = key;
      this.painted += 1;
    }

    // one opaque blit instead of ~200 fill/stroke calls
    this.blitted += 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(backdrop, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private backdropSignature(vw: number, vh: number, input: SceneInput): string {
    const cam = input.camera;
    // hundredths of a pixel: below what anyone can see, above the easing noise
    const q = (n: number) => Math.round(n * 100);
    const hoverDept = input.hoveredSeatId
      ? (this.layout?.bySeat.get(input.hoveredSeatId)?.deptId ?? "-")
      : "-";
    const statuses = (this.layout?.wings ?? [])
      .map((w) => input.world.departments[w.deptId]?.status ?? "-")
      .join("");
    const dusk = Math.round(duskAmount(input.world.clock) * 16);
    const chain = input.world.audit.length > 0 ? 1 : 0;
    return `${vw}x${vh}@${input.dpr}|${q(cam.scale)}:${q(cam.ox)}:${q(cam.oy)}|${input.focusDeptId ?? "-"}|${hoverDept}|${chain}|${dusk}|${statuses}`;
  }

  /**
   * Choose the handful of bubbles worth drawing: at most two per wing and never
   * on top of each other, so a packed floor reads as a company, not as noise.
   */
  private layoutBubbles(ctx: CanvasRenderingContext2D, input: SceneInput): void {
    const focused = input.focusDeptId;
    const placed: BubbleBox[] = [];
    const perDept = new Map<string, number>();
    const limit = input.quality === "lean" ? 5 : 9;
    const order = this.sorted
      .filter(
        (d) => d.seat && d.seat.activity && d.seat.status !== "offline" && d.seat.status !== "idle",
      )
      .sort((a, b) => {
        const rank = (s: string) => (s === "working" ? 0 : s === "reviewing" ? 1 : 2);
        return rank(a.seat!.status) - rank(b.seat!.status) || a.y - b.y;
      })
      .slice(-24);
    for (const desk of order) {
      if (placed.length >= limit) break;
      const seat = desk.seat;
      if (!seat?.activity) continue;
      if (focused && focused !== desk.deptId) continue;
      if ((perDept.get(desk.deptId) ?? 0) >= 2) continue;
      const tone =
        seat.status === "blocked"
          ? C.alert
          : seat.status === "awaiting_approval"
            ? C.amber
            : seat.status === "reviewing"
              ? "#7fd7c4"
              : C.lime;
      const box = measureBubble(ctx, desk.x + desk.w * 0.1, desk.y - 54, seat.activity, tone);
      const pad = 4;
      const clash = placed.some(
        (p) =>
          box.x - pad < p.x + p.w &&
          box.x + box.w + pad > p.x &&
          box.y - pad < p.y + p.h &&
          box.y + box.h + pad > p.y,
      );
      if (clash) continue;
      placed.push(box);
      perDept.set(desk.deptId, (perDept.get(desk.deptId) ?? 0) + 1);
    }
    this.bubbles = placed;
  }

  private drawPackets(ctx: CanvasRenderingContext2D, now: number, glow: boolean): void {
    this.packets = this.packets.filter((p) => now - p.born < p.life);
    for (const p of this.packets) {
      const t = (now - p.born) / p.life;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const cx = (p.fromX + p.toX) / 2;
      const cy = Math.min(p.fromY, p.toY) - 90;
      const x = (1 - e) * (1 - e) * p.fromX + 2 * (1 - e) * e * cx + e * e * p.toX;
      const y = (1 - e) * (1 - e) * p.fromY + 2 * (1 - e) * e * cy + e * e * p.toY;
      ctx.save();
      ctx.globalAlpha = t > 0.85 ? (1 - t) / 0.15 : 1;
      ctx.strokeStyle = `hsla(${p.hue}, 75%, 62%, 0.35)`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(p.fromX, p.fromY);
      ctx.quadraticCurveTo(cx, cy, p.toX, p.toY);
      ctx.stroke();
      ctx.setLineDash([]);
      // a blurred halo per packet per frame is the single most expensive thing
      // in the effect layer; on a lean machine the dot alone still reads
      if (glow) {
        ctx.shadowColor = `hsla(${p.hue}, 90%, 65%, 0.9)`;
        ctx.shadowBlur = 10;
      }
      ctx.fillStyle = `hsla(${p.hue}, 90%, 68%, 1)`;
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawChips(ctx: CanvasRenderingContext2D, now: number): void {
    this.chips = this.chips.filter((c) => now - c.born < c.life);
    for (const c of this.chips) {
      const t = (now - c.born) / c.life;
      const y = c.y - t * 30;
      ctx.save();
      ctx.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      ctx.font = F.micro;
      const w = ctx.measureText(c.text).width + 12;
      ctx.fillStyle = "rgba(12,15,10,0.88)";
      rr(ctx, c.x - w / 2, y - 9, w, 15, 4);
      ctx.fill();
      ctx.strokeStyle = c.tone;
      ctx.globalAlpha *= 0.5;
      ctx.stroke();
      ctx.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      textCache.draw(ctx, c.text, c.x, y - 5.4, F.micro, c.tone, "center", 0.4);
      ctx.restore();
    }
  }

  private drawConfetti(ctx: CanvasRenderingContext2D, now: number, limit: number): void {
    this.confetti = this.confetti.filter((p) => now - p.born < p.life);
    const shown = Math.min(limit, this.confetti.length);
    for (let i = 0; i < shown; i += 1) {
      const p = this.confetti[i];
      const age = (now - p.born) / 1000;
      const t = (now - p.born) / p.life;
      const x = p.x + p.vx * age;
      const y = p.y + p.vy * age + 60 * age * age;
      ctx.save();
      ctx.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      ctx.fillStyle = `hsla(${p.hue}, 82%, 62%, 0.95)`;
      ctx.translate(x, y);
      ctx.rotate(age * 6 + p.hue);
      ctx.fillRect(-p.size / 2, -p.size, p.size, p.size * 1.7);
      ctx.restore();
    }
  }
}
