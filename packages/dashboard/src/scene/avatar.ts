import { mulberry32 } from "../sim/rng";

export interface AvatarSpec {
  skin: string;
  hair: string;
  outfit: string;
  accent: string;
  hairStyle: 0 | 1 | 2 | 3;
  accessory: 0 | 1 | 2 | 3;
  glasses: boolean;
}

export type Pose = "idle" | "typing" | "review" | "doze";

const SKIN = ["#f3cba9", "#e6b287", "#c98d5c", "#a06a41", "#7a4f30", "#f7dcc4"];
const HAIR = ["#241d16", "#3d2a1c", "#6b4324", "#c8b283", "#171b24", "#8a4a34", "#5b6068"];
const OUTFIT = ["#38455f", "#463c58", "#5d4438", "#2f4638", "#4b4650", "#2c3a46", "#5a4a2e"];
const ACCENT = ["#c7f04a", "#d8a441", "#7fd7c4", "#e2574c", "#b6b9d6"];
const ACCENT_RGBA = [
  "rgba(199,240,74,0.85)",
  "rgba(216,164,65,0.85)",
  "rgba(127,215,196,0.85)",
  "rgba(226,87,76,0.85)",
  "rgba(182,185,214,0.85)",
];

export function avatarSpec(seed: number): AvatarSpec {
  const r = mulberry32(seed * 2654435761);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(r() * arr.length) % arr.length];
  const accentIdx = Math.floor(r() * ACCENT.length);
  return {
    skin: pick(SKIN),
    hair: pick(HAIR),
    outfit: pick(OUTFIT),
    accent: ACCENT_RGBA[accentIdx],
    hairStyle: Math.floor(r() * 4) as 0 | 1 | 2 | 3,
    accessory: Math.floor(r() * 8) > 6 ? (Math.floor(r() * 4) as 0 | 1 | 2 | 3) : 0,
    glasses: r() > 0.72,
  };
}

export const SPRITE_W = 44;
export const SPRITE_H = 60;

const cache = new Map<string, HTMLCanvasElement>();

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Bake one (avatar, pose) pair into a sprite. ~27 seats × 4 poses = 108 tiles. */
export function avatarSprite(spec: AvatarSpec, pose: Pose, hue: number): HTMLCanvasElement {
  const key = `${spec.skin}${spec.hair}${spec.outfit}${spec.hairStyle}${spec.accessory}${spec.glasses}${pose}${hue}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_W * dpr;
  canvas.height = SPRITE_H * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(dpr, dpr);

  const cx = SPRITE_W / 2;
  const lean = pose === "review" ? -1.5 : pose === "typing" ? 0.5 : 0;
  const baseY = pose === "doze" ? 4 : 2;

  // chair back
  ctx.fillStyle = "rgba(16,19,12,0.9)";
  roundRect(ctx, cx - 15, baseY + 24, 30, 34, 7);
  ctx.fill();
  ctx.fillStyle = "rgba(70,78,60,0.55)";
  roundRect(ctx, cx - 13, baseY + 26, 26, 26, 6);
  ctx.fill();

  // rim light from the room
  const rim = `hsla(${hue}, 60%, 62%, 0.35)`;

  // torso
  const torsoX = cx - 13 + lean;
  ctx.fillStyle = spec.outfit;
  roundRect(ctx, torsoX, baseY + 27, 26, 30, 9);
  ctx.fill();
  // shoulders highlight
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  roundRect(ctx, torsoX + 2, baseY + 28, 22, 8, 6);
  ctx.fill();
  // collar
  ctx.fillStyle = spec.accent;
  ctx.beginPath();
  ctx.moveTo(cx - 4 + lean, baseY + 27);
  ctx.lineTo(cx + 4 + lean, baseY + 27);
  ctx.lineTo(cx + lean, baseY + 36);
  ctx.closePath();
  ctx.fill();

  // arms
  ctx.fillStyle = spec.outfit;
  if (pose === "typing") {
    roundRect(ctx, torsoX - 5, baseY + 40, 8, 12, 4);
    ctx.fill();
    roundRect(ctx, torsoX + 23, baseY + 40, 8, 12, 4);
    ctx.fill();
    ctx.fillStyle = spec.skin;
    roundRect(ctx, torsoX - 5, baseY + 49, 8, 5, 2.5);
    ctx.fill();
    roundRect(ctx, torsoX + 23, baseY + 49, 8, 5, 2.5);
    ctx.fill();
  } else {
    roundRect(ctx, torsoX - 4, baseY + 31, 7, 20, 3.5);
    ctx.fill();
    roundRect(ctx, torsoX + 23, baseY + 31, 7, 20, 3.5);
    ctx.fill();
    ctx.fillStyle = spec.skin;
    roundRect(ctx, torsoX - 4, baseY + 45, 7, 6, 3);
    ctx.fill();
    roundRect(ctx, torsoX + 23, baseY + 45, 7, 6, 3);
    ctx.fill();
  }

  // neck
  ctx.fillStyle = spec.skin;
  roundRect(ctx, cx - 3.5 + lean, baseY + 20, 7, 8, 2);
  ctx.fill();

  // head
  ctx.fillStyle = spec.skin;
  roundRect(ctx, cx - 9.5 + lean, baseY + 4, 19, 19, 6);
  ctx.fill();
  // cheek shade
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  roundRect(ctx, cx + 1 + lean, baseY + 11, 8.5, 11, 5);
  ctx.fill();

  // hair
  ctx.fillStyle = spec.hair;
  if (spec.hairStyle === 0) {
    roundRect(ctx, cx - 10 + lean, baseY + 1, 20, 9, 5);
    ctx.fill();
  } else if (spec.hairStyle === 1) {
    roundRect(ctx, cx - 10 + lean, baseY + 1, 20, 8, 4);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + lean, baseY - 1, 3.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.hairStyle === 2) {
    roundRect(ctx, cx - 10.5 + lean, baseY + 1, 21, 9, 5);
    ctx.fill();
    roundRect(ctx, cx - 12 + lean, baseY + 6, 4, 16, 2);
    ctx.fill();
    roundRect(ctx, cx + 8 + lean, baseY + 6, 4, 16, 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.10)";
    roundRect(ctx, cx - 9 + lean, baseY + 3, 18, 4, 2);
    ctx.fill();
  }

  // eyes / face
  ctx.fillStyle = "#1a1a14";
  if (pose === "doze") {
    ctx.fillRect(cx - 6 + lean, baseY + 12, 4, 1.2);
    ctx.fillRect(cx + 2 + lean, baseY + 12, 4, 1.2);
  } else {
    ctx.fillRect(cx - 5.6 + lean, baseY + 11, 2.4, 2.6);
    ctx.fillRect(cx + 3.2 + lean, baseY + 11, 2.4, 2.6);
  }
  if (spec.glasses) {
    ctx.strokeStyle = "rgba(20,22,18,0.75)";
    ctx.lineWidth = 0.9;
    roundRect(ctx, cx - 7.8 + lean, baseY + 9.4, 6.4, 5, 1.6);
    ctx.stroke();
    roundRect(ctx, cx + 1.4 + lean, baseY + 9.4, 6.4, 5, 1.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 1.4 + lean, baseY + 11.4);
    ctx.lineTo(cx + 1.4 + lean, baseY + 11.4);
    ctx.stroke();
  }

  // accessory
  if (spec.accessory === 1) {
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx + lean, baseY + 10, 11, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.fillStyle = spec.accent;
    roundRect(ctx, cx - 12 + lean, baseY + 9, 3.4, 6, 1.6);
    ctx.fill();
    roundRect(ctx, cx + 8.6 + lean, baseY + 9, 3.4, 6, 1.6);
    ctx.fill();
  } else if (spec.accessory === 2) {
    ctx.fillStyle = spec.accent;
    ctx.beginPath();
    ctx.moveTo(cx + lean, baseY + 5);
    ctx.lineTo(cx + lean + 3, baseY + 1.6);
    ctx.lineTo(cx + lean + 3, baseY + 5);
    ctx.closePath();
    ctx.fill();
  } else if (spec.accessory === 3) {
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + 9 + lean, baseY + 14);
    ctx.quadraticCurveTo(cx + 12 + lean, baseY + 16, cx + 8 + lean, baseY + 19);
    ctx.stroke();
  }

  // soft rim on the left edge
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.1;
  roundRect(ctx, torsoX + 0.5, baseY + 27.5, 25, 29, 9);
  ctx.stroke();

  cache.set(key, canvas);
  return canvas;
}

export function drawAvatar(
  ctx: CanvasRenderingContext2D,
  spec: AvatarSpec,
  pose: Pose,
  hue: number,
  x: number,
  y: number,
  alpha = 1,
  scale = 1,
): void {
  const sprite = avatarSprite(spec, pose, hue);
  ctx.globalAlpha = alpha;
  const w = SPRITE_W * scale;
  const h = SPRITE_H * scale;
  ctx.drawImage(sprite, x - w / 2, y - h, w, h);
  ctx.globalAlpha = 1;
}
