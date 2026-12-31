import { createClient } from "@supabase/supabase-js";
import type { Database } from "../types/database";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    "Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY — copy .env.example to .env.local.",
  );
}

/**
 * In a gym a request can hang without ever failing: the bars are there, nothing comes through. After a while it counts as
 * failed, so what waits behind it can be tried again. The answer is read here too, because that can hang just as well.
 */
const inTime = (readMs: number, writeMs: number): typeof fetch => async (input, init) => {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase(), stop = new AbortController(), given = init?.signal;
  const pass = () => stop.abort(given?.reason);
  if (given?.aborted) pass(); else given?.addEventListener("abort", pass, { once: true });
  const timer = setTimeout(() => stop.abort(new DOMException("No answer in time", "TimeoutError")), method === "GET" || method === "HEAD" || /\/auth\/v1\//.test(String(input instanceof Request ? input.url : input)) ? readMs : writeMs);
  try {
    const res = await fetch(input, { ...init, signal: stop.signal }), none = method === "HEAD" || res.status === 204 || res.status === 205 || res.status === 304;
    return new Response(none ? null : await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers: res.headers });
  } finally { clearTimeout(timer); given?.removeEventListener("abort", pass); }
};

/**
 * Shared Supabase client.
 * - persistSession + autoRefreshToken keep everyone logged in across visits
 *   (the brief's "no re-entering credentials each time").
 * - Realtime is used by the coach dashboard to see athlete logs live.
 */
export const supabase = createClient<Database>(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: { fetch: inTime(20_000, 60_000) },
});

/**
 * Separate client for the coach console. It uses its OWN auth storage key so a
 * coach and an athlete can be signed in at the same time in one browser without
 * clobbering each other's session (and so athlete data never resolves against a
 * coach's identity). In production they're different devices; this makes testing
 * both roles on one machine — and switching accounts — work correctly.
 */
export const coachSupabase = createClient<Database>(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: "sb-coach-auth",
  },
  global: { fetch: inTime(60_000, 90_000) }, // whole lists of athletes at once
});
