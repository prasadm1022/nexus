// Bundle the nexus CLI into one file: dist/nexus.mjs (Node 24.11+, ESM, no install step needed).
// Usage: npm run build
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = resolve(root, "packages/cli/src/main.ts");
if (!existsSync(entry)) {
  console.error(`missing ${entry}; the CLI package has no main.ts yet`);
  process.exit(1);
}
const version = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version;
const outfile = resolve(root, "dist/nexus.mjs");
mkdirSync(dirname(outfile), { recursive: true });

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  tsconfig: resolve(root, "tsconfig.json"),
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __hvCreateRequire } from 'node:module';\nconst require = __hvCreateRequire(import.meta.url);",
  },
  define: { __NEXUS_VERSION__: JSON.stringify(version), __NEXUS_BUNDLED__: "true" },
  legalComments: "linked",
  logLevel: "info",
});

// The packs are data the bundle reads from beside itself (see PACKS_ROOT in @nexus/packs).
const packsOut = resolve(dirname(outfile), "packs");
rmSync(packsOut, { recursive: true, force: true });
cpSync(resolve(root, "packages/packs/packs"), packsOut, { recursive: true });

const sum = createHash("sha256").update(readFileSync(outfile)).digest("hex");
writeFileSync(`${outfile}.sha256`, `${sum}  nexus.mjs\n`);
console.log(`built ${outfile}\nsha256 ${sum}`);

// v3.0 was named Hades and shipped dist/hades.mjs. This shim keeps `node hades.mjs ...` working in
// Nexus 1.0 and goes in Nexus 2.0. It points argv[1] at nexus.mjs before loading it, so whatever re-launches
// "this program" (the vault daemon, `connect`) launches nexus.mjs, not the shim.
const shim = `#!/usr/bin/env node
// Hades is now Nexus. This file runs nexus.mjs and goes away in Nexus 2.0.
import { fileURLToPath } from "node:url";
process.stderr.write("hades is now nexus: run \`node nexus.mjs\` instead. This shim goes in Nexus 2.0.\\n");
process.argv[1] = fileURLToPath(new URL("./nexus.mjs", import.meta.url));
await import("./nexus.mjs");
`;
writeFileSync(resolve(dirname(outfile), "hades.mjs"), shim);

// The dashboard: static files in dist/dashboard, served by the CLI on loopback.
const vite = resolve(root, "node_modules/vite/bin/vite.js");
// Built for `nexus dashboard`: the live company from the same origin that serves the page. The
// simulator stays the default of `npm run dashboard:dev`.
const dash = spawnSync(process.execPath, [vite, "build"], {
  cwd: resolve(root, "packages/dashboard"),
  stdio: "inherit",
  env: { ...process.env, VITE_NEXUS_SOURCE: "vault", VITE_VAULT_URL: "same-origin" },
});
if (dash.status !== 0) {
  console.error("dashboard build failed");
  process.exit(dash.status ?? 1);
}
console.log(`built ${resolve(root, "dist/dashboard")}`);
