/**
 * The door of `nexus dashboard`: Host, launch link, session cookie, Origin, Fetch Metadata, CSRF and
 * the static root. Real HTTP on 127.0.0.1 with a fake clock; no browser.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDashboardApp, listenDashboard, type ListeningDashboard } from "../src/dashboard/app";

interface Res {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

let n = 0;
const random = (bytes: number): Buffer => Buffer.alloc(bytes, ++n);

let dir: string;
let server: ListeningDashboard;
let host: string;
let now = 1_000_000;
const seen: unknown[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "nexus-dash-"));
  mkdirSync(join(dir, "static/assets"), { recursive: true });
  writeFileSync(join(dir, "static/index.html"), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dir, "static/assets/app-1.js"), "console.log(1)");
  writeFileSync(join(dir, "secret.txt"), "outside the root");
  const app = createDashboardApp({
    now: () => now,
    random,
    staticRoot: join(dir, "static"),
    routes: {
      "GET /v1/ping": () => ({ status: 200, body: { pong: true } }),
      "POST /v1/echo": (r) => {
        seen.push(r.body);
        return { status: 200, body: { got: r.body } };
      },
    },
    hostMetrics: () => ({ cpu: 0.5 }),
    about: () => ({ version: "test" }),
  });
  server = await listenDashboard(app, { port: 0 });
  host = `127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

function call(
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port: server.port, method, path, headers: { host, ...headers } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (text += c));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }),
        );
      },
    );
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function signIn(): Promise<{ cookie: string; csrf: string }> {
  const key = new URL(server.launchUrl()).searchParams.get("key") ?? "";
  const r = await call("GET", `/launch?key=${key}`);
  expect(r.status).toBe(303);
  const set = String(r.headers["set-cookie"]);
  expect(set).toMatch(/HttpOnly/);
  expect(set).toMatch(/SameSite=Strict/);
  const cookie = set.split(";")[0] ?? "";
  const s = await call("GET", "/v1/session", { cookie });
  return { cookie, csrf: (JSON.parse(s.body) as { csrf: string }).csrf };
}

describe("nexus dashboard server", () => {
  it("refuses a Host that is not its own (DNS rebinding)", async () => {
    const r = await call("GET", "/", { host: `evil.example:${server.port}` });
    expect(r.status).toBe(421);
  });

  it("sends a strict CSP and no-framing headers on every response", async () => {
    const r = await call("GET", "/");
    expect(r.headers["content-security-policy"]).toMatch(/default-src 'none'/);
    expect(r.headers["content-security-policy"]).toMatch(/frame-ancestors 'none'/);
    expect(r.headers["x-frame-options"]).toBe("DENY");
  });

  it("shows the page and the API only to a session from a launch link", async () => {
    expect((await call("GET", "/")).status).toBe(401);
    expect((await call("GET", "/v1/ping")).status).toBe(401);
    expect((await call("GET", "/api/host")).status).toBe(401);
    const { cookie } = await signIn();
    const page = await call("GET", "/", { cookie });
    expect(page.status).toBe(200);
    expect(page.body).toContain('id="root"');
    expect(JSON.parse((await call("GET", "/v1/ping", { cookie })).body)).toEqual({ pong: true });
    expect(JSON.parse((await call("GET", "/api/host", { cookie })).body)).toEqual({ cpu: 0.5 });
  });

  it("spends a launch key once, and refuses an expired one", async () => {
    const key = new URL(server.launchUrl()).searchParams.get("key") ?? "";
    expect((await call("GET", `/launch?key=${key}`)).status).toBe(303);
    expect((await call("GET", `/launch?key=${key}`)).status).toBe(403);
    const late = new URL(server.launchUrl()).searchParams.get("key") ?? "";
    now += 11 * 60_000;
    expect((await call("GET", `/launch?key=${late}`)).status).toBe(403);
  });

  it("serves hashed assets to anyone, but nothing outside the static root", async () => {
    expect((await call("GET", "/assets/app-1.js")).status).toBe(200);
    const { cookie } = await signIn();
    for (const path of [
      "/assets/../../secret.txt",
      "/assets/%2e%2e/%2e%2e/secret.txt",
      "/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
    ]) {
      for (const headers of [{} as Record<string, string>, { cookie }]) {
        const r = await call("GET", path, headers);
        expect(r.body, path).not.toContain("outside the root");
      }
    }
  });

  it("takes a change only with the session, its own Origin, JSON and the CSRF token", async () => {
    const { cookie, csrf } = await signIn();
    const origin = `http://${host}`;
    const ok = {
      cookie,
      origin,
      "content-type": "application/json",
      "x-nexus-csrf": csrf,
      "sec-fetch-site": "same-origin",
    };
    const body = JSON.stringify({ a: 1 });
    expect((await call("POST", "/v1/echo", ok, body)).status).toBe(200);

    const without = (k: keyof typeof ok) => {
      const h: Record<string, string> = { ...ok };
      delete h[k];
      return h;
    };
    expect((await call("POST", "/v1/echo", without("cookie"), body)).status).toBe(401);
    expect((await call("POST", "/v1/echo", without("origin"), body)).status).toBe(403);
    expect((await call("POST", "/v1/echo", without("x-nexus-csrf"), body)).status).toBe(403);
    expect(
      (await call("POST", "/v1/echo", { ...ok, origin: "http://evil.example" }, body)).status,
    ).toBe(403);
    expect(
      (await call("POST", "/v1/echo", { ...ok, "sec-fetch-site": "cross-site" }, body)).status,
    ).toBe(403);
    expect(
      (await call("POST", "/v1/echo", { ...ok, "x-nexus-csrf": "x".repeat(43) }, body)).status,
    ).toBe(403);
    expect(
      (await call("POST", "/v1/echo", { ...ok, "content-type": "text/plain" }, body)).status,
    ).toBe(415);
    expect(seen).toEqual([{ a: 1 }]);
  });

  it("answers 503 for the timeline when there is no company yet", async () => {
    const { cookie } = await signIn();
    expect((await call("GET", "/v1/trace/snapshot", { cookie })).status).toBe(503);
  });
});
