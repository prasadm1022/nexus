import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { hostMetrics } from "./vite-plugin-host-metrics.ts";
import { vaultLog } from "./vite-plugin-vault-log.ts";

// The dev server only. Users get the built files from `nexus dashboard`, which serves them
// together with the trace API on one loopback port.
export default defineConfig({
  plugins: [solid(), hostMetrics(), vaultLog()],
  server: {
    host: "127.0.0.1",
    port: 5178,
    strictPort: false,
  },
  build: {
    target: "es2022",
    outDir: "../../dist/dashboard",
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
});
