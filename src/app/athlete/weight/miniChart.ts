import { T } from "../../../lib/i18n";
import { shortDay } from "../../../lib/nutrition/calc";
import { blocksOf, firstPeriod, periodDays, sorted, trendPaths, trendSeries, type Weigh } from "../../../lib/nutrition/weight";

/**
 * The weight page's chart, small and still, for the card on the dashboard: every weigh-in of the
 * current block a dot (everything as long as the block has fewer than three), the 7-day average the line. Inner SVG for a viewBox of 320 × 130.
 */
export function miniChart(weights: Weigh[], today: string, startsOn = 1, weeks?: Parameters<typeof blocksOf>[0]): string {
  const w = sorted(weights), W = 320, H = 130, L = 34, R = 6, TOP = 8, B = 20;
  if (!w.length) return `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">${T("Log a weight to start your graph")}</text>`;
  const rhythm = { today, startsOn, blocks: blocksOf(weeks) }, { from, to } = periodDays(firstPeriod(w, rhythm), w, rhythm);
  const points = trendSeries(w, from, to, today);
  const vals = points.flatMap((p) => [p.trend, p.kg]).filter((v): v is number => v != null);
  if (!vals.length) return `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">${T("No weigh-ins yet")}</text>`;
  const low = Math.min(...vals), high = Math.max(...vals), pad = Math.max(0.4, (high - low) * 0.12), lo = low - pad, hi = high + pad;
  const x = (i: number) => (L + (i / (points.length - 1)) * (W - L - R)).toFixed(1), y = (v: number) => (TOP + ((hi - v) / (hi - lo)) * (H - TOP - B)).toFixed(1);
  const { d, est } = trendPaths(points, (i, v) => `${x(i)} ${y(v)}`);
  const ticks = high - low < 0.3 ? [(high + low) / 2] : [low, high];
  return ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${+y(v) + 4}" text-anchor="end">${v.toFixed(1).replace(".", ",")}</text>`).join("")
    + points.map((p, i) => (p.kg == null ? "" : `<circle cx="${x(i)}" cy="${y(p.kg)}" r="2.4" class="dot" style="animation-delay:${Math.round((i / points.length) * 620)}ms"/>`)).join("")
    + (est ? `<path d="${est}" class="est"/>` : "") + `<path d="${d}" pathLength="1" class="line"/><text x="${L}" y="${H - 3}">${shortDay(points[0].date)}</text><text x="${W - R}" y="${H - 3}" text-anchor="end">${shortDay(to)}</text>`;
}
