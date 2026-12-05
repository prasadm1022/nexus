/**
 * The door of `nexus dashboard`. Everything it serves is on loopback, but loopback is not private:
 * any page in the person's browser can send requests to 127.0.0.1, and a DNS-rebinding page can
 * make them look same-origin. So, in this order, failing closed:
 *
 * 1. `Host` must be this server's own loopback address and port (stops DNS rebinding).
 * 2. A session opens only through a single-use launch link printed in the terminal, and lives in an
 *    HttpOnly, SameSite=Strict cookie.
 * 3. Every API read needs the session.
 * 4. Every change also needs an exact `Origin`, a same-origin Fetch-Metadata site (when the browser
 *    sends one), a JSON body and the session's CSRF token in `x-nexus-csrf`. The custom header alone
 *    forces a CORS preflight that this server never answers, so a foreign page cannot send it.
 *
 * Sessions, launch keys and CSRF tokens are the approval console's (`Sessions`), already tested.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { Sessions, type Session } from "@nexus/console";

export const DASHBOARD_COOKIE = "nexus_dashboard";
export const CSRF_HEADER = "x-nexus-csrf";

/**
 * `style-src-attr 'unsafe-inline'` is for the `style="…"` attributes Solid writes (positions,
 * widths, colours). It allows no `<style>` element and no script. Everything else is same-origin.
 */
export const DASHBOARD_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; " +
  "img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; " +
  "form-action 'none'; frame-ancestors 'none'";

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": DASHBOARD_CSP,
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

export const secure = (res: ServerResponse): void => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
};

export interface GateOptions {
  now(): number;
  random(bytes: number): Buffer;
  /** Defaults: 12 h idle, 24 h maximum, launch link good for 10 minutes. */
  idleMs?: number;
  maxMs?: number;
  launchTtlMs?: number;
}

export type Verdict = { ok: true; session: Session } | { ok: false; status: number; error: string };

export class Gate {
  private readonly sessions: Sessions;
  private hosts = new Set<string>();
  private origins = new Set<string>();

  constructor(o: GateOptions) {
    this.sessions = new Sessions({
      now: o.now,
      random: o.random,
      idleMs: o.idleMs ?? 12 * 60 * 60_000,
      maxMs: o.maxMs ?? 24 * 60 * 60_000,
      launchTtlMs: o.launchTtlMs ?? 10 * 60_000,
    });
  }

  /** Called once the port is known. Only these `Host` values and origins are ever accepted. */
  bind(port: number): void {
    this.hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
    this.origins = new Set([...this.hosts].map((h) => `http://${h}`));
  }

  newLaunchKey(): string {
    return this.sessions.newLaunchKey();
  }

  hostOk(req: IncomingMessage): boolean {
    const host = req.headers.host;
    return typeof host === "string" && this.hosts.has(host.toLowerCase());
  }

  /** Spends the key. The caller sets the cookie on success. */
  redeem(key: string | null): Session | undefined {
    return key ? this.sessions.redeem(key) : undefined;
  }

  session(req: IncomingMessage): Session | undefined {
    return this.sessions.get(cookieValue(req.headers.cookie, DASHBOARD_COOKIE));
  }

  /** A read: the session is enough. */
  read(req: IncomingMessage): Verdict {
    const session = this.session(req);
    return session
      ? { ok: true, session }
      : { ok: false, status: 401, error: "no session: open the link `nexus dashboard` printed" };
  }

  /** A change: session, Origin, Fetch Metadata, JSON and CSRF, all required. */
  write(req: IncomingMessage): Verdict {
    const read = this.read(req);
    if (!read.ok) return read;
    const origin = req.headers.origin;
    if (typeof origin !== "string" || !this.origins.has(origin.toLowerCase())) {
      return { ok: false, status: 403, error: "cross-origin request refused" };
    }
    const site = req.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin") {
      return { ok: false, status: 403, error: "cross-site request refused" };
    }
    const type = String(req.headers["content-type"] ?? "")
      .split(";")[0]
      ?.trim()
      .toLowerCase();
    if (type !== "application/json") {
      return { ok: false, status: 415, error: "send JSON" };
    }
    const token = req.headers[CSRF_HEADER];
    if (!this.sessions.csrfOk(read.session, typeof token === "string" ? token : undefined)) {
      return { ok: false, status: 403, error: "missing or wrong CSRF token" };
    }
    return read;
  }

  cookieFor(session: Session): string {
    return `${DASHBOARD_COOKIE}=${session.id}; HttpOnly; SameSite=Strict; Path=/`;
  }
}

export function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{20,64}$/.test(v) ? v : undefined;
    }
  }
  return undefined;
}
