type Align = "left" | "center" | "right";

interface Entry {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

/**
 * Text is the most expensive thing a 2D scene can draw. Every label is rendered
 * once into a tiny canvas and then blitted, so the frame loop never touches the
 * text layout engine.
 */
export class TextCache {
  private entries = new Map<string, Entry>();
  private max = 520;

  get(
    _ctx: CanvasRenderingContext2D,
    text: string,
    font: string,
    color: string,
    align: Align = "left",
    spacing = 0,
  ): Entry {
    const key = `${text}\u0000${font}\u0000${color}\u0000${align}\u0000${spacing}`;
    const hit = this.entries.get(key);
    if (hit) return hit;

    const measure = document.createElement("canvas").getContext("2d");
    const canvas = document.createElement("canvas");
    const padX = 4;
    const padY = 3;
    if (!measure) return { canvas, w: 0, h: 0 };
    measure.font = font;
    const raw = measure.measureText(text);
    const width = Math.ceil(raw.width + spacing * Math.max(0, text.length - 1) + padX * 2);
    const height = Math.ceil(
      (raw.actualBoundingBoxAscent || 10) + (raw.actualBoundingBoxDescent || 3) + padY * 2,
    );
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.ceil(width * dpr));
    canvas.height = Math.max(1, Math.ceil(height * dpr));
    const c = canvas.getContext("2d");
    if (c) {
      c.scale(dpr, dpr);
      c.font = font;
      c.fillStyle = color;
      c.textBaseline = "middle";
      c.textAlign = align;
      const x = align === "center" ? width / 2 : align === "right" ? width - padX : padX;
      if (spacing === 0) {
        c.fillText(text, x, height / 2);
      } else {
        // manual letter-spacing for the condensed all-caps labels
        const chars = [...text];
        const total =
          chars.reduce((acc, ch) => acc + c.measureText(ch).width, 0) +
          spacing * (chars.length - 1);
        let cx =
          align === "center"
            ? (width - total) / 2
            : align === "right"
              ? width - padX - total
              : padX;
        for (const ch of chars) {
          c.fillText(ch, cx, height / 2);
          cx += c.measureText(ch).width + spacing;
        }
      }
    }
    const entry = { canvas, w: width, h: height };
    if (this.entries.size > this.max) this.entries.clear();
    this.entries.set(key, entry);
    return entry;
  }

  /** Draw anchored by the text's top-left corner. */
  draw(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    font: string,
    color: string,
    align: Align = "left",
    spacing = 0,
  ): number {
    const e = this.get(ctx, text, font, color, align, spacing);
    const dx = align === "center" ? x - e.w / 2 : align === "right" ? x - e.w : x;
    ctx.drawImage(e.canvas, dx, y, e.w, e.h);
    return e.w;
  }

  clear(): void {
    this.entries.clear();
  }
}

export const textCache = new TextCache();
