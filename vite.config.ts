import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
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
