import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Two pages, one app: the athlete app and the coach console (each its own icon on a home screen).
const PAGES = { main: "index.html", coach: "coach.html" };

export default defineConfig(async ({ mode }) => ({
  // `npm run sandbox`: the app with a local test database (see sandbox/). Never part of a build.
  plugins: [react(), ...(mode === "sandbox" ? [(await import("./sandbox/plugin.mjs")).sandbox()] : [])],
  build: { rollupOptions: { input: PAGES } },
  ...(mode === "sandbox" ? { server: { port: 5174, strictPort: true, watch: { ignored: ["**/.local-db/**"] } }, preview: { port: 5175, strictPort: true }, build: { outDir: ".sandbox-dist", rollupOptions: { input: PAGES } },
    // The test database is on the page's own address, so it also works from a phone on the wifi.
    define: { "import.meta.env.VITE_SUPABASE_URL": "globalThis.location.origin" }, cacheDir: "node_modules/.vite-sandbox" } : {}),
  test: { env: { VITE_SUPABASE_URL: "http://localhost:5174", VITE_SUPABASE_ANON_KEY: "sandbox" }, // tests never know the real database
   
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts", "sandbox/**/*.test.mjs"],
  },
}));
