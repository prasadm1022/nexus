/**
 * Talking to `nexus dashboard`, the server that serves this page. The session is an HttpOnly cookie
 * the browser sends by itself; a change also needs the session's CSRF token in `x-nexus-csrf`, which
 * `/v1/session` hands to this origin only.
 */

export interface SessionInfo {
  csrf: string;
  version?: string;
  home?: string;
  initialised?: boolean;
  vaultd?: boolean;
}

let session: Promise<SessionInfo | null> | null = null;

/** The session, fetched once. `null` when this page is not served by `nexus dashboard`. */
export function getSession(base = ""): Promise<SessionInfo | null> {
  session ??= fetch(`${base}/v1/session`, { cache: "no-store", credentials: "same-origin" })
    .then(async (r) => (r.ok ? ((await r.json()) as SessionInfo) : null))
    .catch(() => null);
  return session;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function parse<T>(r: Response): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new ApiError(r.status, body.error ?? `request failed (${r.status})`);
  return body as T;
}

export async function apiGet<T>(path: string, base = ""): Promise<T> {
  const r = await fetch(`${base}${path}`, { cache: "no-store", credentials: "same-origin" });
  return parse<T>(r);
}

export async function apiPost<T>(path: string, body: unknown = {}, base = ""): Promise<T> {
  const s = await getSession(base);
  const r = await fetch(`${base}${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(s ? { "x-nexus-csrf": s.csrf } : {}),
    },
    body: JSON.stringify(body),
  });
  return parse<T>(r);
}

/** Header for a POST from code that builds its own request (the timeline's operator calls). */
export async function csrfHeader(base = ""): Promise<Record<string, string>> {
  const s = await getSession(base);
  return s ? { "x-nexus-csrf": s.csrf } : {};
}
