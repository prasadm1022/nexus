export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** screen = world * scale + offset */
export class Camera {
  scale = 0.7;
  ox = 0;
  oy = 0;
  tScale = 0.7;
  tox = 0;
  toy = 0;
  minScale = 0.28;
  maxScale = 1.9;
  vw = 1;
  vh = 1;

  setViewport(w: number, h: number): void {
    this.vw = w;
    this.vh = h;
  }

  fit(b: Bounds, pad = 24, immediate = false): void {
    const bw = b.x1 - b.x0;
    const bh = b.y1 - b.y0;
    const s = Math.min((this.vw - pad * 2) / bw, (this.vh - pad * 2) / bh);
    this.tScale = clamp(s, this.minScale, this.maxScale);
    this.tox = this.vw / 2 - ((b.x0 + b.x1) / 2) * this.tScale;
    this.toy = this.vh / 2 - ((b.y0 + b.y1) / 2) * this.tScale;
    if (immediate) {
      this.scale = this.tScale;
      this.ox = this.tox;
      this.oy = this.toy;
    }
  }

  focus(x: number, y: number, scale?: number): void {
    if (scale !== undefined) this.tScale = clamp(scale, this.minScale, this.maxScale);
    this.tox = this.vw / 2 - x * this.tScale;
    this.toy = this.vh / 2 - y * this.tScale;
  }

  pan(dx: number, dy: number): void {
    this.tox += dx;
    this.toy += dy;
    this.ox += dx;
    this.oy += dy;
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const next = clamp(this.tScale * factor, this.minScale, this.maxScale);
    const worldX = (sx - this.tox) / this.tScale;
    const worldY = (sy - this.toy) / this.tScale;
    this.tScale = next;
    this.tox = sx - worldX * next;
    this.toy = sy - worldY * next;
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 9);
    this.scale += (this.tScale - this.scale) * k;
    this.ox += (this.tox - this.ox) * k;
    this.oy += (this.toy - this.oy) * k;
  }

  toScreen(x: number, y: number): [number, number] {
    return [x * this.scale + this.ox, y * this.scale + this.oy];
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.ox) / this.scale, (sy - this.oy) / this.scale];
  }

  apply(ctx: CanvasRenderingContext2D): void {
    ctx.translate(this.ox, this.oy);
    ctx.scale(this.scale, this.scale);
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
