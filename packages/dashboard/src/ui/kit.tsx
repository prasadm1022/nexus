import { For, Show, mergeProps, type JSX } from "solid-js";
import { sx, type Sx } from "./sx";

// Props are read as `props.x` inside JSX, never destructured: Solid tracks the read, so a
// sparkline redraws when its data changes without the component running again.

export function Sparkline(p: {
  data: number[];
  width?: number;
  height?: number;
  color?: string;
  fill?: boolean;
}) {
  const props = mergeProps({ width: 64, height: 22, color: "var(--lime)", fill: true }, p);
  const pts = () => {
    const data = props.data;
    const max = Math.max(...data, 0.0001);
    const min = Math.min(...data, 0);
    const span = max - min || 1;
    const step = data.length > 1 ? props.width / (data.length - 1) : props.width;
    return data
      .map(
        (v, i) =>
          `${(i * step).toFixed(1)},${(props.height - ((v - min) / span) * (props.height - 3) - 1.5).toFixed(1)}`,
      )
      .join(" ");
  };
  return (
    <Show when={props.data.length} fallback={<svg width={props.width} height={props.height} />}>
      <svg width={props.width} height={props.height} class="spark" aria-hidden="true">
        <Show when={props.fill}>
          <polygon
            points={`0,${props.height} ${pts()} ${props.width},${props.height}`}
            fill={props.color}
            opacity={0.13}
          />
        </Show>
        <polyline
          points={pts()}
          fill="none"
          stroke={props.color}
          stroke-width={1.4}
          stroke-linejoin="round"
          stroke-linecap="round"
        />
      </svg>
    </Show>
  );
}

export function Bars(p: { data: number[]; height?: number; hue?: number; labels?: string[] }) {
  const props = mergeProps({ height: 46, hue: 88 }, p);
  const max = () => Math.max(...props.data, 0.0001);
  return (
    <div style={sx({ display: "flex", alignItems: "flex-end", gap: 3, height: props.height })}>
      <For each={props.data}>
        {(v, i) => (
          <div
            title={props.labels?.[i()] ? `${props.labels[i()]}: ${v}` : `${v}`}
            style={sx({
              flex: 1,
              minWidth: 2,
              height: `${Math.max(3, (v / max()) * 100)}%`,
              borderRadius: 2,
              background: `hsla(${props.hue}, 65%, ${38 + (v / max()) * 28}%, 0.9)`,
              transition: "height 400ms ease",
            })}
          />
        )}
      </For>
    </div>
  );
}

export function StackedArea(p: { series: number[][]; height?: number; colors?: string[] }) {
  const props = mergeProps(
    { height: 88, colors: ["var(--lime)", "var(--brass)", "var(--violet)"] },
    p,
  );
  const paths = () => {
    const series = props.series;
    const len = Math.max(...series.map((s) => s.length), 2);
    const totals = Array.from({ length: len }, (_, i) =>
      series.reduce((a, s) => a + (s[i] ?? 0), 0),
    );
    const max = Math.max(...totals, 0.0001);
    const step = 100 / (len - 1);
    const out: string[] = [];
    let acc = new Array<number>(len).fill(0);
    for (const s of series) {
      const upper = acc.map((a, i) => a + (s[i] ?? 0));
      const top = upper.map(
        (v, i) => `${(i * step).toFixed(2)},${(100 - (v / max) * 100).toFixed(2)}`,
      );
      const bottom = acc
        .map((v, i) => `${(i * step).toFixed(2)},${(100 - (v / max) * 100).toFixed(2)}`)
        .reverse();
      out.push(`M${top.join(" L")} L${bottom.join(" L")} Z`);
      acc = upper;
    }
    return out;
  };
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={sx({ width: "100%", height: props.height })}
      aria-hidden="true"
    >
      <For each={paths()}>
        {(d, i) => <path d={d} fill={props.colors[i() % props.colors.length]} opacity={0.85} />}
      </For>
      <line x1="0" y1="100" x2="100" y2="100" stroke="rgba(255,255,255,0.08)" stroke-width="0.5" />
    </svg>
  );
}

export function Ring(p: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  label?: JSX.Element;
  track?: string;
}) {
  const props = mergeProps(
    { size: 54, stroke: 5, color: "var(--lime)", track: "rgba(255,255,255,0.08)" },
    p,
  );
  const r = () => (props.size - props.stroke) / 2;
  const c = () => 2 * Math.PI * r();
  const v = () => Math.max(0, Math.min(1, props.value));
  return (
    <div style={sx({ position: "relative", width: props.size, height: props.size, flex: "none" })}>
      <svg width={props.size} height={props.size} style={sx({ transform: "rotate(-90deg)" })}>
        <circle
          cx={props.size / 2}
          cy={props.size / 2}
          r={r()}
          fill="none"
          stroke={props.track}
          stroke-width={props.stroke}
        />
        <circle
          cx={props.size / 2}
          cy={props.size / 2}
          r={r()}
          fill="none"
          stroke={props.color}
          stroke-width={props.stroke}
          stroke-dasharray={String(c())}
          stroke-dashoffset={c() * (1 - v())}
          stroke-linecap="round"
          style={sx({ transition: "stroke-dashoffset 600ms ease" })}
        />
      </svg>
      <div
        style={sx({
          position: "absolute",
          inset: 0,
          display: "grid",
          placeItems: "center",
          fontSize: props.size > 46 ? 12 : 10,
          fontWeight: 800,
        })}
      >
        {props.label ?? `${Math.round(v() * 100)}%`}
      </div>
    </div>
  );
}

export function Card(props: {
  title?: JSX.Element;
  actions?: JSX.Element;
  children: JSX.Element;
  style?: Sx;
  bodyStyle?: Sx;
  class?: string;
}) {
  return (
    <section class={`card ${props.class ?? ""}`} style={sx(props.style)}>
      <Show when={props.title !== undefined}>
        <header class="card-head">
          <h3>{props.title}</h3>
          <span class="spacer" />
          {props.actions}
        </header>
      </Show>
      <div class="card-body" style={sx(props.bodyStyle)}>
        {props.children}
      </div>
    </section>
  );
}

export function Tag(props: {
  tone?: "lime" | "amber" | "alert" | "cyan" | "brass";
  children: JSX.Element;
}) {
  return <span class={`tag ${props.tone ?? ""}`}>{props.children}</span>;
}

export function Empty(props: { children: JSX.Element; icon?: string }) {
  return (
    <div class="empty">
      <div style={sx({ fontSize: 20, opacity: 0.4 })}>{props.icon ?? "◇"}</div>
      <div>{props.children}</div>
    </div>
  );
}

export function Modal(props: {
  title: string;
  children: JSX.Element;
  actions: JSX.Element;
  onClose: () => void;
}) {
  return (
    <div class="overlay" onClick={() => props.onClose()}>
      <div class="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{props.title}</h2>
        {props.children}
        <div class="modal-actions">{props.actions}</div>
      </div>
    </div>
  );
}

export function KeyVal(props: { k: string; v: JSX.Element }) {
  return (
    <div class="row">
      <span class="k">{props.k}</span>
      <span class="v">{props.v}</span>
    </div>
  );
}
