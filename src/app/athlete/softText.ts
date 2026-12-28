/**
 * Calm casing for labels the data layer (or the coach) wrote in ALL CAPS:
 * "SQUAT + BENCH" → "Squat + bench", "SSB SQUAT" → "SSB squat". Only touches text that
 * is entirely upper case; anything already mixed ("Leg curl") is left exactly as typed.
 * Display only — never store the result (exercise names are matched by their own text).
 */
const KEEP = new Set(["RPE", "AMRAP", "GL", "IPF", "SBD", "EZ", "OHP", "RM", "BK", "EK", "WK", "VK", "PK", "TBD", "USA"]);
export function soft(s: string | undefined | null): string {
  const t = s ?? "";
  if (t !== t.toUpperCase() || !/[A-Z]{3}/.test(t)) return t;
  const out = t.replace(/[\p{L}]+/gu, (w) => {
    if (w === "KG") return "kg";
    if (KEEP.has(w) || (w.length >= 2 && w.length <= 4 && !/[AEIOUYÀ-Ü]/.test(w))) return w;
    return w.toLowerCase();
  });
  return out.replace(/^([^\p{L}\d]*)(\p{Ll})/u, (_, a: string, b: string) => a + b.toUpperCase());
}

/** "SUN 3 JAN" / "21 DEC 2026" → "Sun 3 Jan" / "21 Dec 2026". */
export const softDate = (s: string | undefined | null): string =>
  (s ?? "").replace(/\b(SUN|MON|TUE|WED|THU|FRI|SAT|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g, (m) => m[0] + m.slice(1).toLowerCase());
