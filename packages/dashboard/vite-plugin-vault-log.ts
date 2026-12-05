import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { Plugin } from "vite";

/**
 * The recording endpoint. Everything the console emits is appended to one
 * compact NDJSON file, and any consumer — this dashboard, a notebook, an agent
 * writing its own producer — can read it back from a byte offset.
 *
 *   POST /api/log   { "lines": [...], "rotate": false }      → { offset, file }
 *   GET  /api/log?from=<byte>                                → { offset, data, file }
 *
 * Segment boundaries belong to the writer, not to this endpoint: a log line is
 * relative to the lines before it (ts deltas, elided types, the string table),
 * so cutting a file in the middle would produce a tail nobody can decode. The
 * recorder seals with `rotate: true` after ~4 MB and starts a fresh file with
 * its own header; here we only compress the sealed segment and move on.
 *
 * Nothing here is required for the console to work: a blocked or 404 endpoint
 * just means no recording.
 */
const MAX_BYTES = 64 * 1024 * 1024;

export function vaultLog(): Plugin {
  const dir = path.resolve(process.cwd(), ".nexus-log");
  let file = "";
  let bytes = 0;
  let seq = 0;

  const startFile = (): void => {
    fs.mkdirSync(dir, { recursive: true });
    seq += 1;
    file = path.join(dir, `session-${Date.now().toString(36)}-${seq}.ndjson`);
    bytes = 0;
    fs.writeFileSync(file, "");
  };

  const rotate = (): void => {
    if (!file || !fs.existsSync(file)) {
      startFile();
      return;
    }
    const closed = file;
    try {
      // compress the finished segment, then drop the plain copy: the log is
      // read-only once rotated, so there is no reason to keep both
      fs.writeFileSync(`${closed}.gz`, zlib.gzipSync(fs.readFileSync(closed)));
      fs.unlinkSync(closed);
    } catch {
      /* a failed rotation must never take the recorder down */
    }
    startFile();
  };

  return {
    name: "nexus-vault-log",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/log", (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");

        if (req.method === "GET") {
          const from = Math.max(0, Number(url.searchParams.get("from") ?? 0)) || 0;
          let data = "";
          let offset = 0;
          if (file && fs.existsSync(file)) {
            const all = fs.readFileSync(file);
            offset = all.length;
            if (from < all.length) data = all.subarray(from).toString("utf8");
          }
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ offset, data, file: path.basename(file) }));
          return;
        }

        if (req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk;
          });
          req.on("end", () => {
            try {
              const parsed = JSON.parse(body || "{}") as { lines?: unknown; rotate?: unknown };
              const lines = Array.isArray(parsed.lines)
                ? parsed.lines.filter((l): l is string => typeof l === "string")
                : [];
              const seal = parsed.rotate === true;
              if (!file) startFile();
              if (lines.length) {
                const chunk = `${lines.join("\n")}\n`;
                fs.appendFileSync(file, chunk);
                bytes += Buffer.byteLength(chunk);
              }
              // the writer asked for a clean cut, or we hit the hard ceiling
              if (seal || bytes > MAX_BYTES) rotate();
              res.setHeader("content-type", "application/json");
              res.end(JSON.stringify({ offset: bytes, file: path.basename(file) }));
            } catch {
              res.statusCode = 400;
              res.end('{"error":"bad batch"}');
            }
          });
          return;
        }

        res.statusCode = 405;
        res.end();
      });
    },
  };
}
