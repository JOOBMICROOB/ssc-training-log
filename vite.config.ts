import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(async ({ mode }) => ({
  // `npm run sandbox`: the app with a local test database (see sandbox/). Never part of a build.
  plugins: [react(), ...(mode === "sandbox" ? [(await import("./sandbox/plugin.mjs")).sandbox()] : [])],
  ...(mode === "sandbox" ? { server: { port: 5174, strictPort: true, watch: { ignored: ["**/.local-db/**"] } }, preview: { port: 5174, strictPort: true }, build: { outDir: ".sandbox-dist" }, cacheDir: "node_modules/.vite-sandbox" } : {}),
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts", "sandbox/**/*.test.mjs"],
  },
}));
