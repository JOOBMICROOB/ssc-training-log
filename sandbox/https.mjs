import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

export const HTTPS_PORT = 5443;
const DIR = new URL("../.local-cert", import.meta.url).pathname;

/** Addresses of this Mac on the home network. */
const lan = () => Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a.address);

/** A certificate made here for this Mac only: phones only give the camera to https pages. A browser
 *  doesn't know it, so it warns once. It is never installed anywhere and stays out of git. */
function certificate(ips) {
  const key = join(DIR, "key.pem"), cert = join(DIR, "cert.pem"), names = join(DIR, "names.txt"), san = ["DNS:localhost", ...ips.map((i) => `IP:${i}`)].join(",");
  if (!existsSync(cert) || !existsSync(key) || !existsSync(names) || readFileSync(names, "utf8") !== san) {
    mkdirSync(DIR, { recursive: true });
    const conf = join(DIR, "cert.cnf");
    writeFileSync(conf, `[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=SSC test version\n[ext]\nsubjectAltName=${san}\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\n`);
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "90", "-keyout", key, "-out", cert, "-config", conf], { stdio: "ignore" });
    writeFileSync(names, san);
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

/** The same test version once more, on https, for a phone on the same wifi. */
export function serveHttps(server) {
  const ips = lan();
  let web;
  try { web = createServer(certificate(ips), server.middlewares); } catch (e) { console.log(`  [sandbox] no https, so no camera on a phone: ${e.message}`); return; }
  web.on("upgrade", (...a) => server.httpServer.emit("upgrade", ...a)); // live updates
  web.on("error", (e) => console.log(`  [sandbox] https: ${e.message}`));
  web.listen(HTTPS_PORT, () => console.log(`\n  On your phone, with camera (same wifi):\n${ips.map((i) => `    https://${i}:${HTTPS_PORT}/\n`).join("")}`));
  server.httpServer.once("close", () => web.close());
}
