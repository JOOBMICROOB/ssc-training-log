/**
 * A stand-in for Supabase on this computer: a real Postgres (PGlite) that runs the
 * SAME migrations as production, with the parts of Supabase's API the app uses in
 * front of it. Row-level security is the real thing: every request runs as the
 * signed-in user. For development and tests only; it never talks to the internet.
 */
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "supabase", "migrations");
// 0001–0013 are the first, never-used schema; the live app runs on these.
const LIVE = ["0014_app_state", "0015_new_athlete_trigger", "0016_multi_coach", "0017_coach_read_all", "0018_nutritionist", "0019_nutritionist_card", "0020_lock_roles", "0021_nutrition", "0022_food_barcodes", "0023_checkin_mealplans", "0024_guidelines_recipes", "0025_tracking", "0026_coach_private", "0027_recovery_summary", "0028_move_athlete", "0029_nutritionist_leads", "0030_move_keeps_program", "0031_verify_food", "0032_nutrition_drafts", "0033_food_catalog", "0034_catalog_lookups", "0035_food_reports", "0036_socials"];

const BOOT = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text,
    raw_user_meta_data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
  create table auth.refresh (token text primary key, user_id uuid not null references auth.users on delete cascade);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid $$;
  create function auth.role() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create publication supabase_realtime;
  create table auth.migrations (name text primary key, at timestamptz default now());
`;

// Files (Storage), added later: also for a test database that already exists.
const STORAGE = `
  create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text not null,
    owner uuid, metadata jsonb, created_at timestamptz default now(), unique (bucket_id, name));
  create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
`;

export const hashPassword = (pw, salt = randomBytes(12).toString("hex")) => `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
const passwordOk = (pw, stored) => {
  const [salt, hash] = String(stored).split(":");
  return !!hash && timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(pw, salt, 32));
};

export async function openDb({ dir, upTo } = {}) {
  if (dir) mkdirSync(dir, { recursive: true });
  const db = await PGlite.create({ ...(dir ? { dataDir: join(dir, "pg") } : {}), extensions: { pg_trgm } });
  const { rows } = await db.query("select 1 from pg_namespace where nspname = 'auth'");
  if (!rows.length) await db.exec(BOOT);
  await db.exec(STORAGE);
  const done = new Set((await db.query("select name from auth.migrations")).rows.map((r) => r.name));
  for (const m of LIVE) {
    if (upTo && m > upTo) break;
    if (done.has(m)) continue;
    await db.exec(readFileSync(join(MIGRATIONS, `${m}.sql`), "utf8"));
    // A test database from before the separate switch: who had the module there keeps it.
    if (m === "0025_tracking") await db.query("update app_profiles set tracking = nutrition where role = 'athlete'");
    await db.query("insert into auth.migrations (name) values ($1)", [m]);
  }
  return db;
}

/** Run `fn(tx)` the way the API would for this user (null = not signed in). */
export const asUser = (db, userId, fn) => db.transaction(async (tx) => {
  await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(userId ? { sub: userId, role: "authenticated" } : { role: "anon" })]);
  await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
  return fn(tx);
});

export async function createUser(db, { id = randomUUID(), email, password, meta = {} }) {
  await db.query("insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1, $2, $3, $4::text::jsonb)",
    [id, email.toLowerCase(), hashPassword(password), JSON.stringify(meta)]);
  return id;
}

const id = (s) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw httpError(400, `bad name ${s}`); return `"${s}"`; };
const httpError = (status, message, code = "") => Object.assign(new Error(message), { status, code });
const b64 = (x) => Buffer.from(x).toString("base64url");

export async function createBackend({ dir, log = () => {} } = {}) {
  const db = await openDb({ dir });
  const keyFile = dir && join(dir, "jwt.key");
  const secret = keyFile && existsSync(keyFile) ? readFileSync(keyFile, "utf8") : randomBytes(32).toString("hex");
  if (keyFile) writeFileSync(keyFile, secret, { mode: 0o600 });

  // --- tokens ---------------------------------------------------------------
  const sign = (claims) => { const h = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify(claims))}`; return `${h}.${createHmac("sha256", secret).update(h).digest("base64url")}`; };
  const verify = (token) => {
    const [h, p, s] = String(token ?? "").split(".");
    if (!s || createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url") !== s) return null;
    const c = JSON.parse(Buffer.from(p, "base64url").toString());
    return c.exp > Date.now() / 1000 ? c : null;
  };
  const userJson = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, app_metadata: { provider: "email" }, user_metadata: u.raw_user_meta_data, created_at: u.created_at, identities: [] });
  const session = async (u) => {
    const now = Math.floor(Date.now() / 1000), refresh_token = randomBytes(24).toString("hex");
    await db.query("insert into auth.refresh values ($1, $2)", [createHash("sha256").update(refresh_token).digest("hex"), u.id]);
    return { access_token: sign({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, iat: now, exp: now + 3600 }), token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token, user: userJson(u) };
  };
  const userBy = async (col, v) => (await db.query(`select * from auth.users where ${col} = $1`, [v])).rows[0];

  async function auth(path, method, params, body, uid) {
    if (path === "token" && params.get("grant_type") === "password") {
      const u = await userBy("email", String(body.email ?? "").toLowerCase());
      if (!u || !passwordOk(String(body.password ?? ""), u.encrypted_password)) throw httpError(400, "Invalid login credentials", "invalid_credentials");
      return session(u);
    }
    if (path === "token") {
      const h = createHash("sha256").update(String(body.refresh_token)).digest("hex");
      const { rows } = await db.query("select u.* from auth.refresh r join auth.users u on u.id = r.user_id where r.token = $1", [h]);
      if (!rows.length) throw httpError(400, "Invalid Refresh Token", "refresh_token_not_found");
      return session(rows[0]);
    }
    if (path === "signup") {
      if (await userBy("email", body.email.toLowerCase())) throw httpError(422, "User already registered", "user_already_exists");
      return session(await userBy("id", await createUser(db, { email: body.email, password: body.password, meta: body.data ?? {} })));
    }
    if (path === "user" && method === "GET") {
      const u = uid && (await userBy("id", uid));
      if (!u) throw httpError(401, "invalid JWT", "bad_jwt");
      return userJson(u);
    }
    if (path === "logout") return null;
    throw httpError(404, `auth/${path} is not in the sandbox`);
  }

  // --- rest -----------------------------------------------------------------
  const typeCache = new Map();
  async function columns(table) {
    if (!typeCache.has(table)) {
      const { rows } = await db.query(`select a.attname as name, format_type(a.atttypid, a.atttypmod) as type from pg_attribute a
        where a.attrelid = to_regclass($1) and a.attnum > 0 and not a.attisdropped`, [`public.${id(table)}`]);
      if (!rows.length) throw httpError(404, `Could not find the table 'public.${table}' in the schema cache`, "PGRST205");
      typeCache.set(table, new Map(rows.map((r) => [r.name, r.type])));
    }
    return typeCache.get(table);
  }
  const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "like", ilike: "ilike" };
  const splitList = (s) => (s.match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? []).map((x) => (x[0] === '"' ? x.slice(1, -1).replace(/\\(.)/g, "$1") : x));
  function condition(col, expr, types, args) {
    const type = types.get(col);
    if (!type) throw httpError(400, `column ${col} does not exist`, "42703");
    let not = "";
    if (expr.startsWith("not.")) { not = "not "; expr = expr.slice(4); }
    const at = expr.indexOf("."), op = expr.slice(0, at), v = expr.slice(at + 1);
    const arg = (x) => { args.push(x); return `$${args.length}::text::${type}`; };
    if (op === "is") return `${not}(${id(col)} is ${v === "null" ? "null" : v === "true" ? "true" : "false"})`;
    if (op === "in") { const list = splitList(v.replace(/^\(|\)$/g, "")); return list.length ? `${not}(${id(col)} in (${list.map(arg).join(", ")}))` : `${not}false`; }
    if (!OPS[op]) throw httpError(400, `operator ${op} is not in the sandbox`);
    return `${not}(${id(col)} ${OPS[op]} ${arg(op.endsWith("like") ? v.replace(/\*/g, "%") : v)})`;
  }
  const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "or"]);
  function where(params, types, args) {
    const parts = [];
    for (const [k, v] of params) {
      if (k === "or") parts.push(`(${splitTop(v.replace(/^\(|\)$/g, "")).map((c) => { const i = c.indexOf("."); return condition(c.slice(0, i), c.slice(i + 1), types, args); }).join(" or ")})`);
      else if (!RESERVED.has(k)) parts.push(condition(k, v, types, args));
    }
    return parts.length ? ` where ${parts.join(" and ")}` : "";
  }
  const splitTop = (s) => { const out = []; let depth = 0, cur = ""; for (const ch of s) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { out.push(cur); cur = ""; } else cur += ch; } return [...out, cur]; };
  const pick = (params) => { const s = params.get("select"); return !s || s === "*" ? "*" : s.split(",").map((c) => id(c.trim())).join(", "); };
  const asJson = (sql) => `with r as (${sql}) select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)::text as j from r`;

  async function rest(table, method, params, body, headers, uid) {
    const types = await columns(table), args = [], full = String(headers.prefer ?? "").includes("return=representation");
    const run = async (sql) => (await asUser(db, uid, (tx) => tx.query(sql, args))).rows;
    const order = (params.get("order") ?? "").split(",").filter(Boolean).map((o) => { const [c, dir] = o.split("."); return `${id(c)} ${dir === "desc" ? "desc nulls last" : "asc"}`; }).join(", ");
    const num = (k) => (params.has(k) ? ` ${k} ${Math.max(0, parseInt(params.get(k), 10))}` : "");
    if (method === "GET") return (await run(asJson(`select ${pick(params)} from ${id(table)}${where(params, types, args)}${order ? ` order by ${order}` : ""}${num("limit")}${num("offset")}`)))[0].j;
    let sql;
    if (method === "POST") {
      const list = Array.isArray(body) ? body : [body], cols = [...new Set(list.flatMap(Object.keys))];
      for (const c of cols) if (!types.has(c)) throw httpError(400, `Could not find the '${c}' column of '${table}' in the schema cache`, "PGRST204");
      args.push(JSON.stringify(list));
      const names = cols.map(id).join(", "), prefer = String(headers.prefer ?? "");
      let conflict = "";
      if (/resolution=/.test(prefer)) {
        const keys = (params.get("on_conflict") ?? (await db.query(`select string_agg(a.attname, ',') as k from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indisprimary and i.indrelid = to_regclass($1)`, [`public.${table}`])).rows[0].k).split(",");
        const set = cols.filter((c) => !keys.includes(c)).map((c) => `${id(c)} = excluded.${id(c)}`).join(", ");
        conflict = ` on conflict (${keys.map(id).join(", ")}) do ${prefer.includes("merge") && set ? `update set ${set}` : "nothing"}`;
      }
      sql = `insert into ${id(table)} (${names}) select ${names} from jsonb_populate_recordset(null::${id(table)}, $1::text::jsonb)${conflict}`;
    } else if (method === "PATCH") {
      args.push(JSON.stringify(body));
      const cols = Object.keys(body).map(id);
      sql = `update ${id(table)} t set ${cols.map((c) => `${c} = n.${c}`).join(", ")} from jsonb_populate_record(null::${id(table)}, $1::text::jsonb) n${where(params, types, args).replace(/\("/g, '(t."')}`;
      sql += full ? " returning t.*" : "";
      const rows = await run(full ? asJson(sql) : sql);
      return full ? rows[0].j : null;
    } else if (method === "DELETE") sql = `delete from ${id(table)}${where(params, types, args)}`;
    else throw httpError(405, method);
    const rows = await run(full ? asJson(`${sql} returning *`) : sql);
    return full ? rows[0].j : null;
  }

  async function rpc(name, body, uid) {
    const { rows } = await db.query(`select proretset as set, prorettype = 'void'::regtype as void, proargnames as names,
      (select array_agg(format_type(t, null) order by o) from unnest(proargtypes) with ordinality x(t, o)) as types
      from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [name]);
    if (!rows.length) throw httpError(404, `Could not find the function public.${name} in the schema cache`, "PGRST202");
    const f = rows[0], args = [], call = `${id(name)}(${Object.entries(body ?? {}).map(([k, v]) => { args.push(v == null ? null : typeof v === "object" ? JSON.stringify(v) : String(v)); return `${id(k)} := $${args.length}::text::${f.types[f.names.indexOf(k)]}`; }).join(", ")})`;
    const sql = f.void ? `select ${call}` : f.set ? asJson(`select * from ${call}`) : `select to_jsonb(${call})::text as j`;
    const res = await asUser(db, uid, (tx) => tx.query(sql, args));
    return f.void ? null : res.rows[0].j;
  }

  async function fn(name, body, uid) {
    if (name === "notify-athlete") { log(`(push not sent, sandbox) ${body.code}: ${body.title}`); return { ok: true, sent: false }; }
    if (name === "reset-athlete-password") {
      const { rows } = await db.query("select user_id from app_profiles where code = $1 and role = 'athlete' and coach_user_id = $2", [body.code, uid]);
      if (!rows.length) return { ok: false, error: "Not your athlete." };
      await db.query("update auth.users set encrypted_password = $1 where id = $2", [hashPassword(body.password), rows[0].user_id]);
      return { ok: true };
    }
    throw httpError(404, "Function not found");
  }

  // --- realtime (app_state only, the way the app uses it) --------------------
  const sockets = new Set();
  async function changed(table, method, body, uid) {
    if (!sockets.size || method === "GET") return;
    const cols = await columns(table);
    for (const row of Array.isArray(body) ? body : [body ?? {}]) for (const s of sockets) for (const [topic, subs] of s.topics) {
      const ids = subs.list.map((f, i) => [f, i + 1]).filter(([f]) => f.table === table && (!f.filter || f.filter === `user_id=eq.${row.user_id}`)).map(([, i]) => i);
      if (!ids.length || !subs.uid) continue;
      const key = cols.has("user_id") ? "user_id" : cols.has("key") ? "key" : null;
      if (!key || row[key] == null) continue;
      const seen = await asUser(db, subs.uid, (tx) => tx.query(`select to_jsonb(t)::text as j from ${id(table)} t where ${id(key)}::text = $1 limit 1`, [String(row[key])]));
      if (seen.rows.length) s.send([null, null, topic, "postgres_changes", { ids, data: { type: "UPDATE", schema: "public", table, commit_timestamp: new Date().toISOString(), columns: [...cols].map(([name, type]) => ({ name, type })), record: JSON.parse(seen.rows[0].j), old_record: {}, errors: null } }]);
    }
    void uid;
  }
  function message(sock, [join, ref, topic, event, payload]) {
    if (event === "phx_join") {
      const list = payload?.config?.postgres_changes ?? [];
      sock.topics.set(topic, { list, uid: verify(payload?.access_token)?.sub ?? null });
      sock.send([join, ref, topic, "phx_reply", { status: "ok", response: { postgres_changes: list.map((f, i) => ({ ...f, id: i + 1 })) } }]);
    } else {
      if (event === "access_token" && sock.topics.has(topic)) sock.topics.get(topic).uid = verify(payload?.access_token)?.sub ?? null;
      if (event === "phx_leave") sock.topics.delete(topic);
      sock.send([join, ref, topic, "phx_reply", { status: "ok", response: {} }]);
    }
  }
  function upgrade(req, socket) {
    const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const frame = (op, data) => { const n = data.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127, 0, 0, 0, 0]), Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255])]); if (socket.writable) socket.write(Buffer.concat([h, data])); };
    const sock = { topics: new Map(), send: (m) => frame(1, Buffer.from(JSON.stringify(m))) };
    sockets.add(sock);
    let buf = Buffer.alloc(0), parts = [];
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        const fin = buf[0] & 0x80, op = buf[0] & 15; let n = buf[1] & 127, at = 2;
        if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; }
        if (buf.length < at + 4 + n) return;
        const mask = buf.subarray(at, at + 4), data = Buffer.from(buf.subarray(at + 4, at + 4 + n)).map((x, i) => x ^ mask[i % 4]);
        buf = buf.subarray(at + 4 + n);
        if (op === 8) { socket.end(); return; }
        if (op === 9) { frame(10, data); continue; }
        if (op === 1 || op === 0) { parts.push(data); if (fin) { try { message(sock, JSON.parse(Buffer.concat(parts).toString())); } catch { /* not ours */ } parts = []; } }
      }
    });
    const gone = () => sockets.delete(sock);
    socket.on("close", gone); socket.on("error", gone);
  }

  // --- storage: the files next to the database, the rights from its policies --
  const held = new Map(), root = dir && join(dir, "files");
  const fileOf = (key) => join(root, createHash("sha256").update(key).digest("hex"));
  const put = (key, buf) => { if (!root) return held.set(key, buf); mkdirSync(root, { recursive: true }); writeFileSync(fileOf(key), buf); };
  const get = (key) => (root ? (existsSync(fileOf(key)) ? readFileSync(fileOf(key)) : null) : held.get(key) ?? null);
  const drop = (key) => (root ? rmSync(fileOf(key), { force: true }) : held.delete(key));
  async function storage(path, req, params, buf, uid, res, cors) {
    const signed = path.match(/^object\/sign\/([^/]+)\/(.+)$/);
    if (req.method === "GET" && signed) {
      const key = decodeURIComponent(`${signed[1]}/${signed[2]}`), file = verify(params.get("token"))?.url === key ? get(key) : null;
      if (!file) throw httpError(400, "not found");
      const { rows } = await db.query("select metadata ->> 'mimetype' as t from storage.objects where bucket_id || '/' || name = $1", [key]);
      const type = rows[0]?.t ?? "application/octet-stream", range = String(req.headers.range ?? "").match(/bytes=(\d+)-(\d*)/);
      cors = { ...cors, expires: new Date(verify(params.get("token")).exp * 1000).toUTCString() }; // like Supabase: the browser keeps it as long as the address works
      if (!range) { res.writeHead(200, { ...cors, "content-type": type, "content-length": file.length, "accept-ranges": "bytes" }); return res.end(file); }
      const a = +range[1], z = Math.min(range[2] ? +range[2] : file.length - 1, file.length - 1);
      res.writeHead(206, { ...cors, "content-type": type, "content-length": z - a + 1, "content-range": `bytes ${a}-${z}/${file.length}`, "accept-ranges": "bytes" });
      return res.end(file.subarray(a, z + 1));
    }
    const reply = (data) => { res.writeHead(200, { ...cors, "content-type": "application/json" }); res.end(JSON.stringify(data)); };
    const sign1 = path.match(/^object\/sign\/([^/]+)$/), one = path.match(/^object\/([^/]+)$/), up = path.match(/^object\/([^/]+)\/(.+)$/);
    if (req.method === "POST" && sign1) {
      const { paths, expiresIn } = JSON.parse(buf), { rows } = await asUser(db, uid, (tx) => tx.query("select name from storage.objects where bucket_id = $1 and name = any($2)", [sign1[1], paths]));
      return reply(paths.map((p) => { const ok = rows.some((r) => r.name === p), key = `${sign1[1]}/${p}`; return { path: p, error: ok ? null : "Either the object does not exist or you do not have access to it", signedURL: ok ? `/object/sign/${key}?token=${sign({ url: key, exp: Math.floor(Date.now() / 1000) + expiresIn })}` : null }; }));
    }
    if (req.method === "DELETE" && one) {
      const { rows } = await asUser(db, uid, (tx) => tx.query("delete from storage.objects where bucket_id = $1 and name = any($2) returning name", [one[1], JSON.parse(buf).prefixes]));
      rows.forEach((r) => drop(`${one[1]}/${r.name}`));
      return reply(rows);
    }
    if (req.method === "POST" && up) {
      const b = (await db.query("select * from storage.buckets where id = $1", [up[1]])).rows[0], type = String(req.headers["content-type"]), name = decodeURIComponent(up[2]);
      if (!b) throw httpError(404, "Bucket not found");
      if (b.file_size_limit && buf.length > b.file_size_limit) throw httpError(413, "The object exceeded the maximum allowed size");
      if (b.allowed_mime_types && !b.allowed_mime_types.includes(type)) throw httpError(415, `mime type ${type} is not supported`);
      await asUser(db, uid, (tx) => tx.query("insert into storage.objects (bucket_id, name, owner, metadata) values ($1, $2, $3, $4::text::jsonb)", [up[1], name, uid, JSON.stringify({ mimetype: type, size: buf.length })]));
      put(`${up[1]}/${name}`, buf);
      return reply({ Key: `${up[1]}/${name}` });
    }
    throw httpError(404, `storage/${path} is not in the sandbox`);
  }

  // --- http -----------------------------------------------------------------
  async function handle(req, res, next) {
    const url = new URL(req.url, "http://x");
    const m = url.pathname.match(/^\/(auth|rest|functions|storage)\/v1\/(.*)$/);
    if (!m) return next();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    const reply = (status, data) => { res.writeHead(status, { ...cors, "content-type": "application/json", "cache-control": "no-store" }); res.end(data == null ? "" : typeof data === "string" ? data : JSON.stringify(data)); };
    try {
      const parts = []; for await (const c of req) parts.push(c);
      const uid = verify((req.headers.authorization ?? "").replace(/^Bearer /i, ""))?.sub ?? null;
      if (m[1] === "storage") return await storage(m[2], req, url.searchParams, Buffer.concat(parts), uid, res, cors);
      const raw = Buffer.concat(parts).toString(), body = raw ? JSON.parse(raw) : undefined;
      let out;
      if (m[1] === "auth") out = await auth(m[2], req.method, url.searchParams, body ?? {}, uid);
      else if (m[1] === "functions") out = await fn(m[2], body ?? {}, uid);
      else if (m[2].startsWith("rpc/")) out = await rpc(m[2].slice(4), body, uid);
      else {
        out = await rest(m[2], req.method, url.searchParams, body, req.headers, uid);
        void changed(m[2], req.method, body, uid).catch(() => {});
        if (out && String(req.headers.accept).includes("vnd.pgrst.object")) { const rows = JSON.parse(out); if (rows.length !== 1) throw httpError(406, "JSON object requested, multiple (or no) rows returned", "PGRST116"); out = rows[0]; }
      }
      reply(out == null ? 204 : req.method === "POST" && m[1] === "rest" && !m[2].startsWith("rpc/") ? 201 : 200, out);
    } catch (e) {
      const pg = e.code && /^[0-9A-Z]{5}$/.test(e.code) && !e.status;
      const status = e.status ?? (e.code === "42501" ? 403 : e.code === "23505" ? 409 : pg ? 400 : 500);
      log(`${req.method} ${url.pathname} → ${status} ${e.message}`);
      reply(status, { code: e.code || String(status), error_code: e.code, message: e.message, msg: e.message, details: e.detail ?? null, hint: e.hint ?? null });
    }
  }
  return { db, handle, upgrade, close: () => db.close() };
}
