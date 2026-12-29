import type { Region } from "./muscleMap";

/**
 * The body on the share card, front and back: our own drawing. No outline: loose, soft muscle
 * shapes make the body, and the trained ones light up. Half a body is drawn, as points from the
 * middle outwards; the other half is its mirror image. The woman is the same drawing with other
 * proportions and her hair up.
 */
type P = [number, number];
type Shape = { r?: Region; p: P[]; arm?: boolean };

const FOREARM: Shape = { r: "forearms", arm: true, p: [[53, 142], [60, 140], [66, 154], [70, 172], [68, 181], [62, 172], [55, 156]] };
const DELT: Shape = { r: "delts", p: [[33, 70], [42, 72], [49, 80], [51, 91], [47, 95], [41, 86], [35, 79]] };
const FRONT: Shape[] = [
  { r: "traps", p: [[9, 57], [14, 61], [26, 66], [14, 68], [8, 65]] },
  DELT, FOREARM,
  { r: "chest", p: [[2.5, 77], [12, 73], [27, 74], [35, 84], [33, 95], [24, 101], [10, 101], [2.5, 97]] },
  { r: "biceps", arm: true, p: [[44, 101], [49, 101], [55, 112], [58, 126], [55, 133], [50, 126], [45, 113]] },
  { r: "abs", p: [[2.5, 108], [8, 106], [14, 107], [15, 114], [14, 120], [8, 121], [2.5, 120]] },
  { r: "abs", p: [[2.5, 127], [8, 125], [14, 126], [15, 132], [14, 138], [8, 139], [2.5, 138]] },
  { r: "abs", p: [[2.5, 145], [8, 144], [14, 145], [14, 160], [9, 176], [2.5, 184]] },
  { p: [[20, 109], [27, 106], [34, 104], [32, 122], [30, 142], [32, 156], [26, 165], [20, 158], [20, 134]] },
  { r: "quads", p: [[35, 171], [39, 188], [40, 212], [37, 236], [33, 252], [32, 232], [33, 204], [32, 184]] },
  { r: "quads", p: [[24, 175], [28, 190], [28, 216], [27, 242], [22, 261], [15, 255], [13, 234], [16, 208], [19, 188]] },
  { p: [[5, 196], [11, 195], [11, 212], [8, 232], [5, 216]] },
  { r: "calves", p: [[27, 278], [31, 296], [30, 320], [26, 345], [24, 322], [24, 296]] },
  { r: "calves", p: [[13, 280], [18, 296], [18, 322], [17, 345], [12, 324], [10, 300]] },
];
const BACK: Shape[] = [
  { r: "traps", p: [[2.5, 53], [8, 58], [27, 68], [18, 78], [10, 96], [2.5, 112]] },
  DELT, FOREARM,
  { r: "lats", p: [[11, 112], [16, 98], [25, 86], [34, 91], [36, 106], [32, 126], [23, 146], [13, 136], [8, 122]] },
  { r: "lats", p: [[2.5, 132], [8, 145], [18, 156], [13, 170], [2.5, 176]] },
  { r: "triceps", arm: true, p: [[43, 100], [49, 100], [56, 112], [59, 126], [55, 133], [49, 126], [44, 113]] },
  { r: "glutes", p: [[2.5, 184], [13, 178], [28, 175], [36, 187], [34, 201], [22, 209], [8, 208], [2.5, 201]] },
  { r: "hams", p: [[27, 216], [36, 213], [38, 232], [34, 256], [29, 262], [25, 242]] },
  { r: "hams", p: [[6, 215], [19, 216], [21, 236], [19, 258], [14, 264], [8, 246]] },
  { r: "calves", p: [[22, 278], [29, 279], [33, 296], [30, 318], [24, 332], [21, 306]] },
  { r: "calves", p: [[9, 280], [17, 277], [17, 304], [16, 332], [10, 316], [7, 298]] },
];
const HEAD: P[] = [[0, 6], [9, 8], [14, 17], [14, 28], [10, 39], [5, 45], [0, 46]];

/** Her proportions: how wide the body is at each height, compared with his. */
const WIDTH: P[] = [[0, .94], [44, .9], [60, .84], [80, .84], [105, .82], [138, .8], [160, 1], [185, 1.06], [215, 1.03], [270, .95], [320, .9], [400, .88]];
const width = (y: number) => { const i = Math.max(1, WIDTH.findIndex(([h]) => h >= y)), [h0, w0] = WIDTH[i - 1], [h1, w1] = WIDTH[i]; return w0 + ((y - h0) / (h1 - h0)) * (w1 - w0); };
/** Her arm keeps its line from shoulder to hand, only thinner and closer to the body. */
const armMiddle = (y: number) => 47 + (y - 95) * .27;
const hers = (p: P[], arm = false): P[] => p.map(([x, y]) => (arm ? [armMiddle(y) - 6.5 + (x - armMiddle(y)) * .8, y] : [x * width(y), y]));

/** A closed, flowing line through the points. */
function flow(p: P[]): string {
  const n = p.length, at = (i: number) => p[(i + n) % n], f = (v: number) => v.toFixed(1), k = 0.16;
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(b[0] + (c[0] - a[0]) * k)} ${f(b[1] + (c[1] - a[1]) * k)} ${f(c[0] - (e[0] - b[0]) * k)} ${f(c[1] - (e[1] - b[1]) * k)} ${f(c[0])} ${f(c[1])}`;
  }
  return `${d}Z`;
}
const REST = 'fill="#fff" opacity=".42"';
const mirrored = (p: P[]): P[] => [...p, ...p.slice(1, -1).reverse().map(([x, y]): P => [-x, y])];

function figure(view: "front" | "back", female: boolean, lit: Set<Region>, accent: string): string {
  const fit = (p: P[], arm = false) => (female ? hers(p, arm) : p);
  const half = (view === "front" ? FRONT : BACK).map((s) =>
    `<path d="${flow(fit(s.p, s.arm))}" ${s.r && lit.has(s.r) ? `fill="${accent}"` : REST}/>`).join("");
  return `<g ${REST}>${female ? '<circle cy="-1" r="6"/>' : ""}<path d="${flow(mirrored(fit(HEAD)))}"/></g>${half}<g transform="scale(-1 1)">${half}</g>`;
}

/** Front and back next to each other: muscles at rest in see-through white, the trained ones in `accent`. */
export function bodyMapSvg(lit: Region[], female: boolean, accent: string): string {
  const on = new Set(lit);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="16 -8 348 356" width="1044" height="1068"><g transform="translate(90)">${figure("front", female, on, accent)}</g><g transform="translate(290)">${figure("back", female, on, accent)}</g></svg>`;
}
