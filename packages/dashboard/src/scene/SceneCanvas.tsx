import { createEffect, on, onCleanup, onMount } from "solid-js";
import { frameBudget, pixelRatio, quality } from "../perf/quality";
import { actions, con, onTrace, world } from "../state/store";
import { Camera } from "./camera";
import { OfficeScene } from "./scene";
import { WORLD } from "./layout";

export function SceneCanvas() {
  // A Solid component runs once, so these are plain variables, not refs.
  let canvas!: HTMLCanvasElement;
  const scene = new OfficeScene();
  const cam = new Camera();
  let hover: string | null = null;
  let dragging = false;
  let lastPointer = performance.now();

  onMount(() => {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let vw = 0;
    let vh = 0;
    let dpr = pixelRatio(quality.reading().tier, window.devicePixelRatio || 1);
    let fitted = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      vw = Math.max(1, Math.round(rect.width));
      vh = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cam.setViewport(vw, vh);
      if (!fitted) {
        cam.fit({ x0: WORLD.x0, y0: WORLD.y0, x1: WORLD.x1, y1: WORLD.y1 }, 12, true);
        fitted = true;
      }
      scene.invalidate();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // a tier change changes the pixels we can afford; take it immediately
    const offQuality = quality.onChange((r) => {
      const next = pixelRatio(r.tier, window.devicePixelRatio || 1);
      if (next !== dpr) {
        dpr = next;
        resize();
      }
    });

    /* --------------------------- input --------------------------- */
    let downX = 0;
    let downY = 0;
    let moved = 0;

    const onPointerDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      downX = e.clientX;
      downY = e.clientY;
      moved = 0;
      dragging = true;
      lastPointer = performance.now();
    };

    const onPointerMove = (e: PointerEvent) => {
      lastPointer = performance.now();
      const rect = canvas.getBoundingClientRect();
      if (dragging) {
        const dx = e.clientX - downX;
        const dy = e.clientY - downY;
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 3) {
          cam.pan(e.clientX - downX, e.clientY - downY);
          downX = e.clientX;
          downY = e.clientY;
          canvas.style.cursor = "grabbing";
        }
        return;
      }
      const [wx, wy] = cam.toWorld(e.clientX - rect.left, e.clientY - rect.top);
      const desk = scene.hitTest(wx, wy);
      const next = desk?.seatId ?? null;
      if (next !== hover) {
        hover = next;
        canvas.style.cursor = next ? "pointer" : "grab";
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasDragging = moved > 3;
      dragging = false;
      canvas.style.cursor = "grab";
      if (wasDragging) return;
      const rect = canvas.getBoundingClientRect();
      const [wx, wy] = cam.toWorld(e.clientX - rect.left, e.clientY - rect.top);
      const desk = scene.hitTest(wx, wy);
      if (desk?.seatId) {
        actions.selectSeat(desk.seatId);
        actions.setMode("floor");
      } else {
        const deptId = scene.wingAt(wx, wy);
        actions.selectSeat(null);
        if (deptId) actions.focusDept(deptId === con.focusDeptId ? null : deptId);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0014);
      cam.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
      lastPointer = performance.now();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.style.cursor = "grab";

    const offTrace = onTrace((e) => scene.onEvent(e, world));

    // coming back to a hidden tab must not integrate a minute of camera easing
    const onVisible = () => {
      if (document.hidden) return;
      last = performance.now();
      lastDraw = 0;
    };
    document.addEventListener("visibilitychange", onVisible);

    /* ---------------------------- loop ---------------------------- */
    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let frames = 0;
    let fpsAt = performance.now();

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.06, (t - last) / 1000);
      last = t;
      if (document.hidden) return;

      const store = con;
      const tier = quality.reading().tier;

      // Pace the paint, not the clock: 60 fps of a floor nobody is touching is
      // 60 frames of work for 30 frames of visible change. A panel covering the
      // scene makes the floor background, so it gets a third of the budget.
      const idle = t - lastPointer > 20_000;
      let wait = frameBudget(tier);
      if (store.mode !== "floor") wait = wait ? wait * 3 : 40;
      if (idle) wait = Math.max(wait, 260);
      if (t - lastDraw < wait) return;
      lastDraw = t;

      scene.sync(world);
      cam.update(dt);

      const at = performance.now();
      scene.frame(ctx, vw, vh, {
        world,
        camera: cam,
        now: t,
        selectedSeatId: store.selectedSeatId,
        focusDeptId: store.focusDeptId,
        hoveredSeatId: hover,
        showBubbles: true,
        reducedMotion: reduced,
        dpr,
        quality: tier,
      });
      quality.sample(performance.now() - at, t);

      frames += 1;
      if (t - fpsAt > 1000) {
        const reading = quality.reading();
        (window as unknown as { __nexusPerf?: unknown }).__nexusPerf = {
          tier: reading.tier,
          ceiling: reading.ceiling,
          fps: frames,
          paintMs: Math.round(reading.paintMs * 100) / 100,
          dpr,
          canvas: `${vw}x${vh}`,
          // the proof that a still floor is being blitted, not redrawn: this
          // pair moves at the same rate on a busy camera and not at all on a
          // still one
          frames: scene.blitted,
          painted: scene.painted,
        };
        frames = 0;
        fpsAt = t;
      }
    };
    raf = requestAnimationFrame(loop);

    onCleanup(() => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      offQuality();
      offTrace();
      document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
    });
  });

  // fly the camera when a department is focused from the strip or inspector
  createEffect(
    on(
      () => con.focusDeptId,
      (focusDeptId) => {
        if (!world.booted) return;
        if (focusDeptId) {
          const dept = world.departments[focusDeptId];
          if (dept) {
            cam.focus(dept.x + dept.w / 2, dept.y + dept.h / 2, 1.15);
            return;
          }
        }
        cam.fit({ x0: WORLD.x0, y0: WORLD.y0, x1: WORLD.x1, y1: WORLD.y1 }, 12);
      },
      { defer: true },
    ),
  );

  return (
    <canvas ref={(el) => (canvas = el)} class="scene-canvas" aria-label="Nexus office floor" />
  );
}
