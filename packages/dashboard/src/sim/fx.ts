export type FxKind = "packet" | "spark" | "celebrate" | "alert";

/**
 * Transient scene marker. Lives in the world for one blend-in duration and is
 * dropped by the renderer once consumed, so it never accumulates.
 */
export interface FxMarker {
  id: string;
  kind: FxKind;
  /** world-space origin */
  x: number;
  y: number;
  /** optional world-space destination (packets travel) */
  tx?: number;
  ty?: number;
  hue: number;
  born: number;
  life: number;
  label?: string;
}
