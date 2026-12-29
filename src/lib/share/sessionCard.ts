import type { Session } from "../program/program";
import { fmtKg } from "../calc/records";
import { exName } from "../program/exerciseNames";
import { musclesForSession, muscleMapSvg, type Region } from "./muscleMap";

/**
 * Builds shareable "session complete" PNGs: small, see-through stickers (not full-screen
 * frames), so once saved they drop onto a story and stay movable. One calm layout, left to
 * right, in the app's own letter. The athlete can swipe between:
 *   1. Session: the top set of each lift (+ PR), and one line with volume, sets and time.
 *   2. Muscles: what was trained, on the body map.
 *   3. Week: squat / bench / deadlift bests + total (only when all three were trained).
 */

export type ShareLift = { name: string; kg: string; reps: string; pr: boolean };
export type ShareData = {
  lifts: ShareLift[];
  volume: string;
  setsCount: number;
  durationLabel: string; // "" when the session clock is unknown
  muscles: Region[];
  // only present when squat, bench AND deadlift were trained this week
  weekly?: { squat: string; bench: string; deadlift: string; total: string };
};

export type ShareOption = { n: 1 | 2 | 3; title: string };

type Pr = { lift: string; value: string };

const fmtInt = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** "48 min", "1 h 12"; nothing under five minutes: then the sets were typed in afterwards. */
export const fmtDuration = (ms: number): string => {
  const min = Math.round(ms / 60000);
  if (min < 5) return "";
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
};

const LIFT_LABEL = { squat: "Squat", bench: "Bench", deadlift: "Deadlift" } as const;
const repsOf = (s: { repsDone: number | null; targetReps: string }) =>
  s.repsDone != null ? String(s.repsDone) : s.targetReps || "?";

/** Heaviest logged weight for a main lift across a list of sessions (0 if none). */
function bestWeight(sessions: Session[], lift: "squat" | "bench" | "deadlift"): number {
  let best = 0;
  for (const se of sessions)
    for (const e of se.exercises)
      if (e.mainLift === lift)
        for (const s of e.sets)
          if (s.weightKg != null && !s.failed && !s.prefill) best = Math.max(best, s.weightKg);
  return best;
}

export function buildShareData(session: Session, prs: Pr[], weekSessions: Session[] = []): ShareData {
  const order: ("squat" | "bench" | "deadlift")[] = ["squat", "bench", "deadlift"];
  const prFor = (l: string) => prs.find((p) => new RegExp(l, "i").test(p.lift));
  type Set1 = Session["exercises"][number]["sets"][number];
  const real = (s: Set1) => s.weightKg != null && !s.failed && !s.prefill;
  const topOf = (sets: Set1[]) => sets.filter(real).reduce<Set1 | null>((a, b) => (!a || (b.weightKg as number) > (a.weightKg as number) ? b : a), null);
  const row = (name: string, top: Set1, pr = false): ShareLift => ({ name, kg: `${fmtKg(top.weightKg as number)} kg`, reps: repsOf(top), pr });

  // Each S/B/D trained today: its heaviest set, and whether that is a PR.
  let lifts: ShareLift[] = order.flatMap((l) => {
    const top = topOf(session.exercises.filter((e) => e.mainLift === l).flatMap((e) => e.sets));
    if (!top) return [];
    const best = parseFloat((prFor(l === "deadlift" ? "dead" : l)?.value ?? "").replace(",", "."));
    return [row(LIFT_LABEL[l], top, isFinite(best) && (top.weightKg as number) > best)];
  });
  // A day without the big three shows its first exercises instead.
  if (!lifts.length) lifts = session.exercises.flatMap((e) => { const top = topOf(e.sets); return top ? [row(exName(e.name), top)] : []; }).slice(0, 3);

  // Total volume + set count, confirmed loads only.
  let vol = 0;
  let setsCount = 0;
  for (const e of session.exercises)
    for (const s of e.sets)
      if (s.weightKg != null && !s.prefill && !s.failed) {
        vol += s.weightKg * (s.repsDone != null ? s.repsDone : parseInt(s.targetReps, 10) || 1);
        setsCount += 1;
      }

  // Training time: the app's session clock (first real set → last set touched).
  const durationLabel =
    session.startedAt && session.editedAt && session.editedAt > session.startedAt
      ? fmtDuration(session.editedAt - session.startedAt)
      : "";

  // Weekly S/B/D — only when all three were trained this week.
  const all = [session, ...weekSessions];
  const ws = bestWeight(all, "squat");
  const wb = bestWeight(all, "bench");
  const wd = bestWeight(all, "deadlift");
  const weekly =
    ws > 0 && wb > 0 && wd > 0
      ? {
          squat: `${fmtKg(ws)} kg`,
          bench: `${fmtKg(wb)} kg`,
          deadlift: `${fmtKg(wd)} kg`,
          total: `${fmtKg(ws + wb + wd)} kg`,
        }
      : undefined;

  return {
    lifts,
    volume: `${fmtInt(vol)} kg`,
    setsCount,
    durationLabel,
    muscles: [...musclesForSession(session)],
    weekly,
  };
}

/** Which layouts are available for this session. */
export function shareOptions(data: ShareData): ShareOption[] {
  const opts: ShareOption[] = [{ n: 1, title: "SESSION" }];
  if (data.muscles.length) opts.push({ n: 2, title: "MUSCLES" });
  if (data.weekly) opts.push({ n: 3, title: "WEEK" });
  return opts;
}

/** The trained regions in plain words, grouped so the list stays short. */
const GROUPS: [string, Region[]][] = [
  ["Legs", ["quads", "hams", "calves"]], ["Glutes", ["glutes"]], ["Back", ["lats", "traps"]], ["Chest", ["chest"]],
  ["Shoulders", ["delts"]], ["Arms", ["biceps", "triceps", "forearms"]], ["Core", ["abs"]],
];
export const muscleWords = (m: Region[]): string[] => GROUPS.filter(([, rs]) => rs.some((x) => m.includes(x))).map(([w]) => w);

// --- rendering --------------------------------------------------------------

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

type Ctx = CanvasRenderingContext2D;
const W = 760, PAD = 48, R = W - PAD;
const WHITE = "#fff", SOFT = "rgba(255,255,255,.88)", LINE = "rgba(255,255,255,.45)", BLUE = "#9ed0ff", INK = "#0b1622";
const font = (weight: 500 | 600 | 700, px: number) => `${weight} ${px}px Figtree, system-ui, sans-serif`;

function text(ctx: Ctx, t: string, x: number, y: number, f: string, color: string, align: CanvasTextAlign = "left"): number {
  ctx.font = f; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
  ctx.fillText(t, x, y);
  return ctx.measureText(t).width;
}
function fit(ctx: Ctx, t: string, f: string, max: number): string {
  ctx.font = f;
  if (ctx.measureText(t).width <= max) return t;
  let s = t;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

type Item = { h: number; draw: (ctx: Ctx, y: number) => void };
const space = (h: number): Item => ({ h, draw: () => {} });
const rule: Item = { h: 2, draw: (ctx, y) => { ctx.fillStyle = LINE; ctx.fillRect(PAD, y, W - 2 * PAD, 2); } };

/** Name on the left (with a PR mark), the weight on the right, the reps quieter behind it. */
const liftRow = (name: string, kg: string, reps = "", pr = false): Item => ({
  h: 74,
  draw: (ctx, y) => {
    const base = y + 52;
    const repsW = reps ? text(ctx, ` × ${reps}`, R, base, font(500, 40), SOFT, "right") : 0;
    const kgW = text(ctx, kg, R - repsW, base, font(700, 48), WHITE, "right");
    const room = W - 2 * PAD - repsW - kgW - 28 - (pr ? 84 : 0);
    let px = 40; // a long name gets smaller first, only then shorter
    for (ctx.font = font(500, px); px > 30 && ctx.measureText(name).width > room; ctx.font = font(500, px)) px--;
    const nameW = text(ctx, fit(ctx, name, font(500, px), room), PAD, base, font(500, px), WHITE);
    if (!pr) return;
    ctx.fillStyle = BLUE;
    const x = PAD + nameW + 36, y0 = base - 14; // a pill drawn by hand: older iPhones have no roundRect
    ctx.beginPath(); ctx.arc(x, y0, 20, Math.PI / 2, -Math.PI / 2); ctx.arc(x + 26, y0, 20, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.shadowColor = "transparent"; text(ctx, "PR", PAD + nameW + 49, base - 5, font(700, 25), INK, "center"); ctx.restore();
  },
});
/** Up to three numbers next to each other, each with its word below. */
const statsRow = (stats: [string, string][]): Item => ({
  h: 78,
  draw: (ctx, y) => stats.forEach(([word, value], i) => {
    const x = PAD + (i * (W - 2 * PAD)) / 3;
    text(ctx, value, x, y + 34, font(700, 36), WHITE);
    text(ctx, word, x, y + 72, font(500, 27), SOFT);
  }),
});

/** Render one of the share layouts to a compact, transparent PNG. */
export async function renderCardPng(data: ShareData, option: 1 | 2 | 3 = 1): Promise<Blob> {
  try {
    // A canvas doesn't fetch letters by itself: ask for the weights it uses.
    await Promise.all(([500, 600, 700] as const).map((w) => document.fonts.load(font(w, 40))));
  } catch {
    /* offline: the phone's own letter */
  }

  const items: Item[] = [];
  if (option === 1) {
    for (const l of data.lifts) items.push(liftRow(l.name, l.kg, l.reps, l.pr));
    const stats: [string, string][] = [["Volume", data.volume], ["Sets", String(data.setsCount)]];
    if (data.durationLabel) stats.push(["Time", data.durationLabel]);
    if (data.lifts.length) items.push(space(18), rule, space(26));
    items.push(statsRow(stats));
  } else if (option === 2) {
    const map = await loadImage(`data:image/svg+xml;utf8,${encodeURIComponent(muscleMapSvg(new Set(data.muscles)))}`);
    const words = muscleWords(data.muscles), w = 380, h = Math.round((w * map.height) / map.width), lead = 54;
    items.push({
      h: Math.max(h, words.length * lead),
      draw: (ctx, y) => {
        const box = Math.max(h, words.length * lead);
        ctx.drawImage(map, PAD, y + (box - h) / 2, w, h);
        const top = y + (box - words.length * lead) / 2;
        words.forEach((word, i) => text(ctx, word, PAD + w + 60, top + i * lead + 40, font(600, 40), WHITE));
      },
    });
  } else {
    const w = data.weekly!;
    items.push(liftRow("Squat", w.squat), liftRow("Bench", w.bench), liftRow("Deadlift", w.deadlift), space(18), rule, space(12), liftRow("Week total", w.total));
  }

  // The wordmark, small, on the same left edge.
  items.push(space(36));
  try {
    const logo = await loadImage("/assets/logo-full-white.png"), w = 196, h = Math.round((w * logo.height) / logo.width);
    items.push({ h, draw: (ctx, y) => ctx.drawImage(logo, PAD, y, w, h) });
  } catch {
    items.push({ h: 34, draw: (ctx, y) => void text(ctx, "Specific Strength", PAD, y + 28, font(700, 32), WHITE) });
  }

  const padY = 40, canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = 2 * padY + items.reduce((n, it) => n + it.h, 0);
  const ctx = canvas.getContext("2d")!;
  ctx.shadowColor = "rgba(8,14,22,.72)"; // keeps white readable on a light photo
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 2;
  let y = padY;
  for (const it of items) { it.draw(ctx, y); y += it.h; }

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"),
  );
}
