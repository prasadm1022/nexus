#!/usr/bin/env node
// Captures the real product for the website and the release: stills (WebP), short loops (WebM)
// with posters, and a terminal recording of `nexus demo` (asciicast v2).
//
//   npm run build && node scripts/capture-media.mjs [--out dist/media] [--dir <scratch>] [--only a,b]
//
// What it drives:
//   - the dashboard with the deterministic simulator (seed 7) for the company views;
//   - `nexus dashboard` and the approval console against a throwaway vault, for Setup (connect an
//     agent, move the data folder) and a real approval with the presence check.
//
// Nothing here uses a real secret, name or account. The throwaway vault's passphrase is public and
// the vault, the fake user folder and every process are removed at the end. The scratch folder sits
// at the drive root by default so that no path in a picture contains the account name, and every text
// output is refused if it contains the account name.
//
// Needs Chrome or Edge installed (CHROME_PATH to choose one); uses playwright-core, no download.
// Video is encoded by the browser (MediaRecorder, VP9), so no ffmpeg is needed.
/* global fetch, atob, btoa, Blob, Buffer, setTimeout, document, createImageBitmap, MediaRecorder, addEventListener -- Node and in-page code */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({
  options: {
    out: { type: "string", default: join(root, "dist", "media") },
    dir: { type: "string", default: join(parse(root).root, "nexus-demo") },
    only: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});
const OUT = resolve(values.out);
const DEMO = resolve(values.dir);
const ONLY = values.only ? new Set(values.only.split(",")) : undefined;
const want = (name) => !ONLY || ONLY.has(name);
const PASSPHRASE = "nexus-demo-passphrase"; // public on purpose: a throwaway vault
const VIEW = { width: 1440, height: 900 };
const FPS = 12;
const ACCOUNT = userInfo().username;

const manifest = { capturedAt: new Date().toISOString(), version: "", items: [] };
const children = [];
let stopVault = () => {};

function log(msg) {
  process.stdout.write(`capture  ${msg}\n`);
}

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const c = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  const found = c.find((p) => existsSync(p));
  if (!found) throw new Error("no Chrome or Edge found; set CHROME_PATH");
  return found;
}

/** Refuse any text output that names this account (a path from this machine leaking out). */
function clean(text, what) {
  if (ACCOUNT.length >= 3 && text.toLowerCase().includes(ACCOUNT.toLowerCase())) {
    throw new Error(`${what} contains the account name; refusing to write it`);
  }
  return text;
}

async function waitFor(url, ms = 30_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${url}`);
}

function start(cmd, args, opts) {
  const child = spawn(cmd, args, { ...opts, stdio: ["pipe", "pipe", "pipe"] });
  children.push(child);
  return child;
}

// ---------- encoding, done by the browser ----------

let encoder;
async function encoderPage(browser) {
  if (!encoder) {
    encoder = await (await browser.newContext()).newPage();
    await encoder.setContent("<canvas id=c></canvas>");
  }
  return encoder;
}

async function toWebp(browser, png, quality = 0.86) {
  const page = await encoderPage(browser);
  const b64 = await page.evaluate(
    async ({ data, q }) => {
      const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const c = document.getElementById("c");
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, "image/webp", q));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000)
        s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { data: png.toString("base64"), q: quality },
  );
  return Buffer.from(b64, "base64");
}

/** Plays captured JPEG frames into a canvas at a fixed rate and records it as WebM (VP9). */
async function toWebm(browser, all, seconds) {
  // Keep one frame per output slot: the page gets a few MB, not every screencast frame.
  const frames = [];
  const t0 = all[0].t;
  for (const f of all) {
    const slot = Math.floor((f.t - t0) * FPS);
    if (frames.length && frames.at(-1).slot === slot) frames[frames.length - 1] = { ...f, slot };
    else frames.push({ ...f, slot });
  }
  // A fresh page per loop, so decoded frames from the last one are freed.
  await encoder?.context().close();
  encoder = undefined;
  const page = await encoderPage(browser);
  const b64 = await page.evaluate(
    async ({ frames, seconds, fps }) => {
      const bitmaps = [];
      for (const f of frames) {
        const bytes = Uint8Array.from(atob(f.data), (ch) => ch.charCodeAt(0));
        bitmaps.push({
          t: f.t,
          bmp: await createImageBitmap(new Blob([bytes], { type: "image/jpeg" })),
        });
      }
      const c = document.getElementById("c");
      c.width = bitmaps[0].bmp.width;
      c.height = bitmaps[0].bmp.height;
      const ctx = c.getContext("2d");
      const stream = c.captureStream(0);
      const track = stream.getVideoTracks()[0];
      const rec = new MediaRecorder(stream, {
        mimeType: "video/webm;codecs=vp9",
        videoBitsPerSecond: 2_500_000,
      });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((r) => (rec.onstop = r));
      rec.start();
      const t0 = bitmaps[0].t;
      let i = 0;
      for (let n = 0; n < seconds * fps; n++) {
        const t = t0 + n / fps;
        while (i + 1 < bitmaps.length && bitmaps[i + 1].t <= t) i++;
        ctx.drawImage(bitmaps[i].bmp, 0, 0);
        track.requestFrame();
        await new Promise((r) => setTimeout(r, 1000 / fps));
      }
      rec.stop();
      await done;
      const buf = new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer());
      let s = "";
      for (let k = 0; k < buf.length; k += 0x8000)
        s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
      return btoa(s);
    },
    { frames, seconds, fps: FPS },
  );
  return Buffer.from(b64, "base64");
}

// ---------- capturing ----------

/** A visible pointer, because a screencast does not draw the mouse. */
async function addPointer(page) {
  await page.evaluate(() => {
    if (document.getElementById("nx-pointer")) return;
    const p = document.createElement("div");
    p.id = "nx-pointer";
    p.setAttribute(
      "style",
      "position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;" +
        "background:rgba(167,139,250,.55);border:2px solid #fff;box-shadow:0 0 0 4px rgba(124,58,237,.35);" +
        "pointer-events:none;z-index:2147483647;transition:transform .12s",
    );
    document.body.appendChild(p);
    addEventListener("mousemove", (e) => {
      p.style.left = `${e.clientX}px`;
      p.style.top = `${e.clientY}px`;
    });
    addEventListener("mousedown", () => (p.style.transform = "scale(.7)"));
    addEventListener("mouseup", () => (p.style.transform = ""));
  });
}

async function glide(page, locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await sleep(250);
}

async function click(page, locator) {
  await glide(page, locator);
  await locator.click();
}

async function type(page, locator, text) {
  await click(page, locator);
  await locator.pressSequentially(text, { delay: 45 });
}

/** Records the page while `act` runs, at least `seconds` long. */
async function record(page, seconds, act) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", (f) => {
    frames.push({ data: f.data, t: f.metadata.timestamp });
    void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  const opts = { format: "jpeg", quality: 88, maxWidth: VIEW.width, maxHeight: VIEW.height };
  await cdp.send("Page.startScreencast", opts);
  // A new document ends the screencast; start it again for each one.
  const again = (frame) => {
    if (frame === page.mainFrame()) void cdp.send("Page.startScreencast", opts).catch(() => {});
  };
  page.on("framenavigated", again);
  const started = Date.now();
  await act();
  const left = seconds * 1000 - (Date.now() - started);
  if (left > 0) await sleep(left);
  page.off("framenavigated", again);
  await cdp.send("Page.stopScreencast");
  await cdp.detach();
  if (frames.length === 0) throw new Error("no frames captured");
  // A still page sends no frames, so the length is the time spent, holding the last frame.
  return { frames, seconds: Math.max(seconds, Math.ceil((Date.now() - started) / 1000)) };
}

async function still(browser, page, name, title, opts = {}) {
  const png = await page.screenshot(opts);
  const file = `stills/${name}.webp`;
  writeFileSync(join(OUT, file), await toWebp(browser, png));
  manifest.items.push({ kind: "still", name, title, file, ...VIEW });
  log(`still ${file}`);
}

async function loop(browser, page, name, title, seconds, act) {
  const { frames, seconds: s } = await record(page, seconds, act);
  const file = `loops/${name}.webm`;
  const poster = `loops/${name}.webp`;
  writeFileSync(join(OUT, file), await toWebm(browser, frames, s));
  // The poster is the end state: the result of the action, which is what a still should show.
  writeFileSync(join(OUT, poster), await toWebp(browser, await page.screenshot()));
  manifest.items.push({ kind: "loop", name, title, file, poster, seconds: s, fps: FPS, ...VIEW });
  log(`loop ${file} (${s}s, ${frames.length} frames)`);
}

// ---------- the simulated company ----------

async function captureSim(browser) {
  const dash = join(root, "packages", "dashboard");
  const port = 5199;
  const vite = start(
    process.execPath,
    [join(root, "node_modules/vite/bin/vite.js"), "--port", `${port}`, "--strictPort"],
    {
      cwd: dash,
      env: { ...process.env, VITE_NEXUS_SOURCE: "sim", VITE_SIM_SEED: "7" },
    },
  );
  vite.stdout.resume();
  vite.stderr.resume();
  const url = `http://127.0.0.1:${port}/`;
  await waitFor(url);
  const ctx = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 1,
    reducedMotion: "no-preference",
  });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByRole("button", { name: "Floor" }).waitFor();
  await sleep(8000); // let the simulated morning fill the office
  if (want("floor")) {
    await still(
      browser,
      page,
      "floor",
      "The office floor: every department at work (simulated company)",
    );
    await loop(
      browser,
      page,
      "floor",
      "The company at work (simulated company)",
      9,
      async () => {},
    );
  }
  const tabs = [
    ["work", "Work: goals, tickets and live runs (simulated company)"],
    ["money", "Money: budgets and spend by department (simulated company)"],
    ["govern", "Govern: cards waiting for you, and the kill switch (simulated company)"],
    ["people", "People: employees, teams and morale (simulated company)"],
    ["learn", "Learn: what the learning plane recorded (simulated company)"],
  ];
  for (const [tab, title] of tabs) {
    if (!want(tab)) continue;
    await page
      .getByRole("navigation", { name: "Console sections" })
      .getByRole("button", { name: new RegExp(`^${tab}`, "i") })
      .click();
    await sleep(1500);
    await still(browser, page, tab, title);
  }
  await ctx.close();
  vite.kill();
}

// ---------- the real product, on a throwaway vault ----------

function demoEnv(user) {
  const env = {
    PATH: dirname(process.execPath),
    HOME: user,
    USERPROFILE: user,
    APPDATA: join(user, "AppData", "Roaming"),
    LOCALAPPDATA: join(user, "AppData", "Local"),
    XDG_CONFIG_HOME: join(user, ".config"),
    TEMP: join(DEMO, "tmp"),
    TMP: join(DEMO, "tmp"),
    TMPDIR: join(DEMO, "tmp"),
    NODE_NO_WARNINGS: "1",
    LANG: "en_US.UTF-8",
  };
  for (const k of ["SystemRoot", "SYSTEMROOT", "windir", "ComSpec"])
    if (process.env[k]) env[k] = process.env[k];
  return env;
}

function nexusSync(bin, env, args, input) {
  const r = spawnSync(process.execPath, [bin, ...args], {
    env,
    input,
    encoding: "utf8",
    cwd: DEMO,
  });
  if (r.status !== 0) throw new Error(`nexus ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
}

async function captureReal(browser) {
  rmSync(DEMO, { recursive: true, force: true });
  const app = join(DEMO, "nexus");
  const user = join(DEMO, "user");
  mkdirSync(join(DEMO, "tmp"), { recursive: true });
  // The release layout, so pictures show `<demo>/nexus/nexus.mjs`, not this checkout's path.
  for (const p of ["nexus.mjs", "dashboard", "packs"])
    cpSync(join(root, "dist", p), join(app, p), { recursive: true });
  const bin = join(app, "nexus.mjs");
  // A user folder with three agents installed and none connected.
  mkdirSync(join(user, ".cursor"), { recursive: true });
  writeFileSync(join(user, ".cursor", "mcp.json"), '{\n  "mcpServers": {}\n}\n');
  mkdirSync(join(user, ".codex"), { recursive: true });
  writeFileSync(join(user, ".codex", "config.toml"), 'model = "gpt-5.5"\n');
  mkdirSync(join(user, ".gemini"), { recursive: true });
  writeFileSync(join(user, ".gemini", "settings.json"), "{}\n");
  const env = demoEnv(user);
  stopVault = () => spawnSync(process.execPath, [bin, "vault", "stop"], { env, cwd: DEMO });

  manifest.version = nexusSync(bin, env, ["--version"]).trim();
  log(`nexus ${manifest.version} in ${DEMO}`);
  nexusSync(
    bin,
    env,
    ["init", "--passphrase-stdin", "--workspace", join(DEMO, "workspace")],
    `${PASSPHRASE}\n${PASSPHRASE}\n`,
  );
  nexusSync(bin, env, ["vault", "start", "--tcp", "--passphrase-stdin"], `${PASSPHRASE}\n`);
  for (const g of [
    "Launch a small landing page for the spring sale",
    "Draft the November close pack",
  ]) {
    nexusSync(bin, env, ["goal", g]);
  }

  const dash = start(
    process.execPath,
    [bin, "dashboard", "--no-open", "--json", "--port", "8795"],
    { env, cwd: DEMO },
  );
  dash.stderr.resume();
  const listening = await new Promise((res, rej) => {
    let buf = "";
    dash.stdout.on("data", (d) => {
      buf += d;
      const line = buf.split("\n").find((l) => l.includes('"listening"'));
      if (line) res(JSON.parse(line));
    });
    dash.on("exit", (c) => rej(new Error(`dashboard exited ${c}`)));
    setTimeout(() => rej(new Error("dashboard did not start")), 20_000);
  });

  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, bypassCSP: true });
  const page = await ctx.newPage();
  await page.goto(listening.launch);
  await page.getByRole("button", { name: "Setup" }).click();
  await page.getByText("Coding agents").waitFor();
  await sleep(1500);
  await addPointer(page);
  if (want("setup"))
    await still(browser, page, "setup", "Setup: storage, agents and approvals, on your machine");

  if (want("connect-agent")) {
    await loop(
      browser,
      page,
      "connect-agent",
      "Connect a coding agent: see the exact change, then apply it",
      10,
      async () => {
        const row = page.locator(".agent-row", { hasText: "Cursor" });
        await click(page, row.getByRole("button", { name: "Connect" }));
        await page.getByRole("button", { name: "Apply this change" }).waitFor();
        await sleep(2200);
        await click(page, page.getByRole("button", { name: "Apply this change" }));
        await row.getByRole("button", { name: "Disconnect" }).waitFor();
        await sleep(1200);
      },
    );
  }

  if (want("move-storage")) {
    await loop(
      browser,
      page,
      "move-storage",
      "Move your data to another folder; it is copied, checked, then switched",
      12,
      async () => {
        await type(page, page.locator("#move-to"), join(DEMO, "data"));
        await sleep(700);
        await type(page, page.locator("#move-pass"), PASSPHRASE);
        await click(page, page.getByRole("button", { name: "Move data" }));
        await page.getByText(/Moved \d+ file/).waitFor({ timeout: 60_000 });
        await sleep(1500);
      },
    );
  }

  if (want("approve")) {
    const popup = ctx.waitForEvent("page");
    await page.getByRole("button", { name: "Open approval console" }).click();
    const con = await popup;
    await con.setViewportSize(VIEW);
    await con.waitForLoadState();
    await addPointer(con);
    await still(
      browser,
      con,
      "console-inbox",
      "The approval console: cards restated from vault data",
    );
    await loop(
      browser,
      con,
      "approve",
      "Approve a card in the vault console, with the presence check",
      10,
      async () => {
        await click(con, con.locator("a[href^='/cards/']").first());
        await con.waitForLoadState();
        await addPointer(con);
        await sleep(1200);
        await type(con, con.locator("input[name=secret]"), PASSPHRASE);
        await click(con, con.locator("button[value=approve]"));
        await con.waitForLoadState();
        await sleep(1500);
      },
    );
  }

  await ctx.close();
  dash.kill();
  stopVault();

  if (want("demo-cast")) captureCast(bin, env);
}

/** `nexus demo` as an asciicast v2 recording: a few KB of text, sharp at any size. */
function captureCast(bin, env) {
  const events = [];
  const r = spawnSync(process.execPath, [bin, "demo"], { env, cwd: DEMO, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`nexus demo failed: ${r.stderr}`);
  // spawnSync gives no timing, so replay line by line at a readable pace.
  let t = 0;
  for (const line of r.stdout.split("\n")) {
    t += line.trim() === "" ? 0.15 : 0.35;
    events.push([Number(t.toFixed(2)), "o", `${line}\r\n`]);
  }
  const header = {
    version: 2,
    width: 100,
    height: 32,
    title: "nexus demo",
    env: { TERM: "xterm-256color" },
  };
  const text = [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join("\n") + "\n";
  writeFileSync(join(OUT, "casts", "demo.cast"), clean(text, "the demo recording"));
  manifest.items.push({
    kind: "cast",
    name: "demo",
    title: "nexus demo: a scripted company, offline",
    file: "casts/demo.cast",
  });
  log("cast casts/demo.cast");
}

// ---------- main ----------

async function main() {
  if (!existsSync(join(root, "dist", "nexus.mjs"))) throw new Error("run `npm run build` first");
  for (const d of ["stills", "loops", "casts"]) mkdirSync(join(OUT, d), { recursive: true });
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
  try {
    await captureSim(browser);
    await captureReal(browser);
  } finally {
    await browser.close();
  }
  if (ONLY && existsSync(join(OUT, "manifest.json"))) {
    // A partial run replaces only what it captured.
    const old = JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8"));
    const fresh = new Set(manifest.items.map((i) => `${i.kind}:${i.name}`));
    manifest.items = [
      ...old.items.filter((i) => !fresh.has(`${i.kind}:${i.name}`)),
      ...manifest.items,
    ];
    manifest.version ||= old.version;
  }
  writeFileSync(
    join(OUT, "manifest.json"),
    clean(`${JSON.stringify(manifest, null, 2)}\n`, "the manifest"),
  );
  log(`wrote ${manifest.items.length} item(s) to ${OUT}`);
}

main()
  .catch((e) => {
    process.exitCode = 1;
    console.error(
      `capture failed: ${e instanceof Error ? (process.env.DEBUG ? e.stack : e.message) : e}`,
    );
  })
  .finally(() => {
    for (const c of children) if (c.exitCode === null) c.kill();
    stopVault();
    if (!values.keep) rmSync(DEMO, { recursive: true, force: true });
  });
