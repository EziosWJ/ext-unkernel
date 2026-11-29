import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";

/**
 * Prevent Vite from emitting unused duplicate binaries from unkernel/dist/web.mjs
 * (`unkernel.wasm` 11.9 MiB, `kwvk-naga.wasm` 1.5 MiB, `virgl.mjs` 113 KiB).
 * Runtime boot explicitly passes `./assets/unkernel.wasm.gz` fetched on demand.
 */
function pruneUnkernelSdkAssets(): Plugin {
  return {
    name: "ext-unkernel:prune-sdk-assets",
    enforce: "pre",
    transform(code, id) {
      const normalized = id.replace(/\\/g, "/");
      if (!normalized.endsWith("/unkernel/dist/web.mjs")) return null;
      return code
        .replace(
          'new URL("./unkernel.wasm", import.meta.url)',
          'new URL("./assets/unkernel.wasm.gz", globalThis.location?.href ?? "http://localhost/")',
        )
        .replace(
          'new URL("./virgl.mjs", import.meta.url)',
          'new URL("./assets/virgl.mjs", globalThis.location?.href ?? "http://localhost/")',
        )
        .replace(
          'new URL("./kwvk-naga.wasm", import.meta.url)',
          'new URL("./assets/kwvk-naga.wasm", globalThis.location?.href ?? "http://localhost/")',
        );
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [pruneUnkernelSdkAssets(), react()],
  build: {
    outDir: "web",
    emptyOutDir: true,
    target: "esnext",
  },
  worker: {
    format: "es",
  },
  test: {
    environment: "node",
  },
});
