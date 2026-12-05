/**
 * `nexus dashboard`: one loopback server for the built dashboard, the live company timeline and the
 * settings and agent routes. Every request passes the `Gate` first (see gate.ts).
 *
 *   GET  /launch?key=…           single-use link from the terminal: sets the session, then /
 *   GET  /                       the dashboard (needs the session)
 *   GET  /assets/*               the dashboard's hashed files (public: it is the same code anyone can build)
 *   GET  /v1/session             the CSRF token and what this server is
 *   *    /v1/trace/*, /v1/operator/*   the timeline (`@nexus/trace`), mounted unchanged
 *   GET  /api/host               this machine's CPU, memory and disk, for the host panel
 *   *    /v1/<route>             the API routes the CLI registers (storage, agents, console link)
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Session } from "@nexus/console";
import { scrub } from "@nexus/vault";
import { Gate, secure, type GateOptions } from "./gate";

const MAX_BODY = 64 * 1024;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

export interface ApiRequest {
  method: "GET" | "POST";
  path: string;
  /** Parsed JSON for a POST, `{}` for a GET. Each route validates it with zod. */
  body: unknown;
  query: URLSearchParams;
  session: Session;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

export type ApiRoute = (req: ApiRequest) => Promise<ApiResponse> | ApiResponse;

export interface DashboardAppOptions extends GateOptions {
  /** The built dashboard (`dist/dashboard`). Missing: the server still runs the API and says so on `/`. */
  staticRoot?: string | undefined;
  /** The timeline handler from `@nexus/trace`, for `/v1/trace/*` and `/v1/operator/*`. */
  trace?: { handler(req: IncomingMessage, res: ServerResponse): void } | undefined;
  /** `"GET /v1/agents"` → handler. Routes under `/v1/` only. */
  routes?: Record<string, ApiRoute>;
  /** The host panel's reading. */
  hostMetrics?: (() => unknown) | undefined;
  /** Shown by `/v1/session`. */
  about?: () => Record<string, unknown>;
}

export interface DashboardApp {
  handler(req: IncomingMessage, res: ServerResponse): void;
  gate: Gate;
}

export function createDashboardApp(o: DashboardAppOptions): DashboardApp {
  const gate = new Gate(o);
  const root =
    o.staticRoot && existsSync(join(o.staticRoot, "index.html"))
      ? resolve(o.staticRoot)
      : undefined;
  const routes = o.routes ?? {};

  const json = (res: ServerResponse, status: number, body: unknown): void => {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(text),
      "cache-control": "no-store",
    });
    res.end(text);
  };

  const page = (res: ServerResponse, status: number, title: string, text: string): void => {
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} · Nexus</title></head><body><h1>${esc(title)}</h1><p>${esc(text)}</p></body></html>`;
    res.writeHead(status, {
      "content-type": "text/html; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
    });
    res.end(body);
  };

  /** A file under the static root, or undefined. Never follows `..` out of it. */
  const fileFor = (pathname: string): string | undefined => {
    if (!root) return undefined;
    let rel: string;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return undefined;
    }
    if (rel.includes("\0")) return undefined;
    const full = normalize(join(root, rel));
    if (full !== root && !full.startsWith(root + sep)) return undefined;
    try {
      return statSync(full).isFile() ? full : undefined;
    } catch {
      return undefined;
    }
  };

  const sendFile = (res: ServerResponse, file: string, immutable: boolean): void => {
    res.writeHead(200, {
      "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": statSync(file).size,
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-store",
    });
    createReadStream(file).pipe(res);
  };

  const readJson = async (req: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const b = chunk as Buffer;
      size += b.length;
      if (size > MAX_BODY) throw new Error("body too large");
      chunks.push(b);
    }
    return size === 0 ? {} : (JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
  };

  const api = async (
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    session: Session,
  ): Promise<void> => {
    const method = req.method === "POST" ? "POST" : "GET";
    const route = routes[`${method} ${url.pathname}`];
    if (!route) {
      json(res, 404, { error: "no route" });
      return;
    }
    let body: unknown = {};
    if (method === "POST") {
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { error: "the body must be JSON, at most 64 KB" });
        return;
      }
    }
    try {
      const out = await route({
        method,
        path: url.pathname,
        body,
        query: url.searchParams,
        session,
      });
      json(res, out.status, out.body);
    } catch (e) {
      // Through the scrubber: an exception is text that could carry something it should not.
      json(res, 500, { error: "the request failed", detail: scrub(messageOf(e)) });
    }
  };

  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    secure(res);
    if (!gate.hostOk(req)) {
      json(res, 421, { error: "wrong host" });
      return;
    }
    const url = new URL(req.url ?? "/", "http://dashboard.invalid");
    const { pathname } = url;
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "POST") {
      res.writeHead(405, { allow: "GET, POST" }).end();
      return;
    }

    if (pathname === "/launch" && method === "GET") {
      const session = gate.redeem(url.searchParams.get("key"));
      if (!session) {
        page(
          res,
          403,
          "This link was already used or has expired",
          "Run nexus dashboard again for a new one.",
        );
        return;
      }
      res.writeHead(303, {
        "set-cookie": gate.cookieFor(session),
        location: "/",
        "cache-control": "no-store",
      });
      res.end();
      return;
    }

    const isApi = pathname.startsWith("/v1/") || pathname === "/api/host";
    if (isApi) {
      const verdict = method === "POST" ? gate.write(req) : gate.read(req);
      if (!verdict.ok) {
        json(res, verdict.status, { error: verdict.error });
        return;
      }
      if (pathname === "/v1/session" && method === "GET") {
        json(res, 200, { csrf: verdict.session.csrf, ...(o.about?.() ?? {}) });
        return;
      }
      if (pathname === "/api/host" && method === "GET") {
        json(
          res,
          o.hostMetrics ? 200 : 404,
          o.hostMetrics ? o.hostMetrics() : { error: "no probe" },
        );
        return;
      }
      if (pathname.startsWith("/v1/trace/") || pathname.startsWith("/v1/operator/")) {
        if (!o.trace) {
          json(res, 503, { error: "the timeline is not running" });
          return;
        }
        o.trace.handler(req, res);
        return;
      }
      void api(req, res, url, verdict.session);
      return;
    }

    if (method !== "GET") {
      json(res, 405, { error: "method not allowed" });
      return;
    }
    // Hashed build output: public and cacheable, it is the same code anyone can build from source.
    if (pathname.startsWith("/assets/")) {
      const file = fileFor(pathname);
      if (file) sendFile(res, file, true);
      else json(res, 404, { error: "not found" });
      return;
    }
    if (!gate.session(req)) {
      page(
        res,
        401,
        "Open the link from your terminal",
        "Run nexus dashboard; it prints a one-time link that opens this page.",
      );
      return;
    }
    if (!root) {
      page(
        res,
        503,
        "The dashboard is not built",
        "Run npm run build, then nexus dashboard again. The API is running.",
      );
      return;
    }
    const file = pathname === "/" ? join(root, "index.html") : fileFor(pathname);
    if (file) sendFile(res, file, false);
    else sendFile(res, join(root, "index.html"), false);
  };

  return { handler, gate };
}

export interface ListeningDashboard {
  app: DashboardApp;
  port: number;
  origin: string;
  /** A fresh single-use link. Print it; never log it. */
  launchUrl(): string;
  close(): Promise<void>;
}

/** Bind on 127.0.0.1. Port 0 picks a free one; a busy preferred port falls back to a free one. */
export async function listenDashboard(
  app: DashboardApp,
  opts: { port?: number; strictPort?: boolean } = {},
): Promise<ListeningDashboard> {
  const server: Server = createServer({ maxHeaderSize: 16 * 1024 }, app.handler);
  server.headersTimeout = 10_000;
  server.requestTimeout = 0; // the timeline stream is long-lived
  server.keepAliveTimeout = 5_000;
  const bind = (port: number) =>
    new Promise<void>((ok, fail) => {
      server.once("error", fail);
      server.listen({ host: "127.0.0.1", port }, () => {
        server.off("error", fail);
        ok();
      });
    });
  const wanted = opts.port ?? 8787;
  try {
    await bind(wanted);
  } catch (e) {
    if (opts.strictPort || (e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    await bind(0);
  }
  const port = (server.address() as AddressInfo).port;
  app.gate.bind(port);
  const origin = `http://127.0.0.1:${port}`;
  return {
    app,
    port,
    origin,
    launchUrl: () => `${origin}/launch?key=${app.gate.newLaunchKey()}`,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

/** Where the built dashboard is: beside the bundle (`dist/dashboard`), or in the checkout's `dist`. */
export function findStaticRoot(candidates: readonly string[]): string | undefined {
  return candidates.find(
    (c) =>
      existsSync(join(c, "index.html")) &&
      readFileSync(join(c, "index.html"), "utf8").includes('<div id="root">'),
  );
}

const messageOf = (e: unknown): string =>
  (e instanceof Error ? e.message : "unknown error").replace(/\s+/g, " ").slice(0, 200);
