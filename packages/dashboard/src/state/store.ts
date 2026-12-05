import { createStore, reconcile } from "solid-js/store";
import type { TraceEvent } from "../data/contract";
import { buildSnapshot, type Mode, type UiSnapshot } from "../data/selectors";
import { createSource } from "../data/sources";
import { startHostProbe } from "../data/sources/host";
import { publishInterval, quality } from "../perf/quality";
import { shouldRecord, startRecorder } from "../data/record";
import { applyEvent } from "../sim/reduce";
import { createWorld, type World } from "../sim/world";

/**
 * The world is mutable and lives outside Solid. The UI only ever sees a snapshot
 * rebuilt at ~6 Hz, so a 60 fps office never touches a panel.
 *
 * The snapshot goes into a Solid store through `reconcile`, keyed by `id`: a row
 * whose data did not change keeps its object, so only the text nodes whose value
 * moved are written. That is what keeps the panels cheap, not a virtual DOM diff.
 *
 * The only thing that changes between the simulated company and the real
 * runtime is which `ControllableSource` this line returns.
 */
export const world: World = createWorld();
export const source = createSource(world);

const eventListeners = new Set<(e: TraceEvent) => void>();
let started = false;
let dirty = true;
let publisher: ReturnType<typeof setTimeout> | null = null;
let stopProbe: (() => void) | null = null;

export function getWorld(): World {
  return world;
}

/** Subscribe to the raw trace stream (the scene uses this for one-shot effects). */
export function onTrace(fn: (e: TraceEvent) => void): () => void {
  eventListeners.add(fn);
  return () => {
    eventListeners.delete(fn);
  };
}

export interface ConsoleData {
  snap: UiSnapshot;
  mode: Mode;
  selectedSeatId: string | null;
  focusDeptId: string | null;
  chromeHidden: boolean;
}

function meta() {
  return {
    sourceLabel: source.label,
    paused: source.isPaused(),
    speed: source.getSpeed(),
    live: source.live === true,
  };
}

const [state, setState] = createStore<ConsoleData>({
  snap: structuredClone(
    buildSnapshot(world, {
      sourceLabel: source.label,
      paused: false,
      speed: 1,
      live: source.live === true,
    }),
  ),
  mode: "floor",
  selectedSeatId: null,
  focusDeptId: null,
  chromeHidden: false,
});

/** Read-only, reactive view of the console. Read fields inside JSX or an effect. */
export const con: Readonly<ConsoleData> = state;

function publish(): void {
  // The snapshot still points into the world, which the reducer mutates in place (host readings,
  // histories, seats). A store that held those same objects would see "no change" and never
  // update, and it would wrap the world's objects in its proxies. A copy keeps the two apart.
  const next = structuredClone(buildSnapshot(world, meta()));
  setState("snap", reconcile(next, { key: "id", merge: true }));
}

/** Everything a panel may do. Plain functions: calling one never subscribes to anything. */
export const actions = {
  setMode: (mode: Mode) => setState("mode", mode),
  selectSeat: (id: string | null) => setState("selectedSeatId", id),
  focusDept: (id: string | null) => setState("focusDeptId", id),
  setChromeHidden: (hidden: boolean) => setState("chromeHidden", hidden),

  togglePause: () => {
    // a live company is not a recording; the spacebar must not try to stop it
    if (source.live === true) return;
    source.setPaused(!source.isPaused());
    dirty = true;
    publish();
  },
  setSpeed: (mult: number) => {
    source.setSpeed(mult);
    dirty = true;
    publish();
  },
  nudge: (seatId: string) => {
    source.nudge(seatId);
    actions.selectSeat(seatId);
  },
  comfort: (seatId: string) => {
    source.comfort(seatId);
    dirty = true;
  },
  resolveApproval: (id: string, approval: "approved" | "denied") => {
    source.resign(id, approval);
    dirty = true;
  },
  tripKillSwitch: () => {
    world.killSwitch = true;
    source.killSwitch();
    dirty = true;
    publish();
  },
  resetKillSwitch: () => {
    world.killSwitch = false;
    source.setPaused(false);
    for (const id of world.seatOrder) {
      applyEvent(world, {
        id: `revive_${id}`,
        ts: world.clock,
        source: "sim",
        t: "seat.status",
        seatId: id,
        status: "idle",
      });
    }
    dirty = true;
    publish();
  },
};

export function bootConsole(): void {
  if (started) return;
  started = true;

  // one ingest path: reduce, mark dirty, record, notify. The hardware probe
  // feeds the same function, so a recording is the whole company, not just the
  // part the simulator happened to emit.
  const recorder = shouldRecord(source.kind)
    ? startRecorder({
        endpoint: import.meta.env.VITE_LOG_URL ?? "/api/log",
        source: source.kind,
      })
    : null;

  const ingest = (e: TraceEvent): void => {
    applyEvent(world, e);
    dirty = true;
    recorder?.(e);
    for (const fn of eventListeners) fn(e);
  };

  source.subscribe(ingest);
  source.start();
  // a replay already contains its own telemetry; probing this box would mix
  // today's CPU into last week's company
  if (!source.selfContained) {
    stopProbe = startHostProbe(ingest, { source: source.kind, clock: () => world.clock });
  }
  // Publish on the tier's cadence and never into a hidden tab: nobody is
  // looking, and the next flush catches up. A panel only needs a number it can
  // read, not every event that moved it.
  const tick = () => {
    if (dirty && !document.hidden) {
      dirty = false;
      publish();
    }
    publisher = setTimeout(tick, publishInterval(quality.reading().tier));
  };
  publisher = setTimeout(tick, publishInterval(quality.reading().tier));

  const onVisible = () => {
    if (!document.hidden && dirty) {
      dirty = false;
      publish();
    }
  };
  document.addEventListener("visibilitychange", onVisible);

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", () => {
      if (publisher) clearTimeout(publisher);
      document.removeEventListener("visibilitychange", onVisible);
      stopProbe?.();
      recorder?.stop();
      source.stop();
    });
  }
}
