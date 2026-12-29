import { existsSync, rmSync } from "node:fs";
import { createBackend } from "./backend.mjs";
import { serveHttps } from "./https.mjs";
import { ATHLETES, PASSWORD, STAFF, addGuides, addNewFoods, addSamples, seed } from "./seed.mjs";

const DIR = new URL("../.local-db", import.meta.url).pathname;

/** Vite plugin: the sandbox database and API on the same address as the app itself. */
export function sandbox() {
  let ready;
  const start = () => (ready ??= (async () => {
    if (process.env.SANDBOX_RESET && existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
    const api = await createBackend({ dir: DIR, log: (m) => console.log(`  [sandbox] ${m}`) });
    const { rows } = await api.db.query("select count(*)::int as n from auth.users");
    if (!rows[0].n) { await seed(api.db); console.log("  [sandbox] new test database made"); }
    else { const added = await addNewFoods(api.db); if (added.length) console.log(`  [sandbox] products added: ${added.join(", ")}`); if (await addSamples(api.db)) console.log("  [sandbox] check-ins and meal plans added"); if (await addGuides(api.db)) console.log("  [sandbox] guidelines and recipes added"); }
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
  const withPhone = (server) => { attach(server); if (server.httpServer && server.config.server.host) serveHttps(server); };
  return { name: "ssc-sandbox", configureServer: withPhone, configurePreviewServer: attach };
}
