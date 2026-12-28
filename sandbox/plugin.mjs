import { existsSync, rmSync } from "node:fs";
import { createBackend } from "./backend.mjs";
import { ATHLETES, PASSWORD, STAFF, seed } from "./seed.mjs";

const DIR = new URL("../.local-db", import.meta.url).pathname;

/** Vite plugin: the sandbox database and API on the same address as the app itself. */
export function sandbox() {
  let ready;
  const start = () => (ready ??= (async () => {
    if (process.env.SANDBOX_RESET && existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
    const api = await createBackend({ dir: DIR, log: (m) => console.log(`  [sandbox] ${m}`) });
    const { rows } = await api.db.query("select count(*)::int as n from auth.users");
    if (!rows[0].n) { await seed(api.db); console.log("  [sandbox] new test database made"); }
    console.log(`\n  Test accounts (password for all: ${PASSWORD})\n  Athlete app  /       ${ATHLETES.map((a) => a.code).join(" · ")}\n  Coach        /coach  ${STAFF.map((s) => s.email).join(" · ")}\n`);
    const stop = () => { void api.close().finally(() => process.exit(0)); };
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
    return api;
  })());
  const attach = (server) => {
    void start();
    server.middlewares.use((req, res, next) => { start().then((api) => api.handle(req, res, next)).catch(next); });
    server.httpServer?.on("upgrade", (req, socket) => { if (req.url?.startsWith("/realtime/")) void start().then((api) => api.upgrade(req, socket)); });
  };
  return { name: "ssc-sandbox", configureServer: attach, configurePreviewServer: attach };
}
