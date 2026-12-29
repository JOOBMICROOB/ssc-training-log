import type { Region } from "./muscleMap";

/**
 * The body on the share card, front and back: our own drawing. A faint silhouette with
 * only the trained muscles on it, each as one soft shape. Half a body is drawn, as points
 * from the middle outwards; the other half is its mirror image. The woman is the same
 * drawing with other proportions and her hair up.
 */
type P = [number, number];
type Shape = { r: Region; p: P[]; arm?: boolean };

const FOREARM: Shape = { r: "forearms", arm: true, p: [[53, 142], [60, 140], [66, 154], [70, 172], [68, 181], [62, 172], [55, 156]] };
const DELT: Shape = { r: "delts", p: [[33, 70], [42, 72], [49, 80], [51, 91], [47, 95], [41, 86], [35, 79]] };
const FRONT: Shape[] = [
  { r: "traps", p: [[8, 57], [14, 61], [26, 66], [14, 68], [7, 65]] },
  DELT, FOREARM,
  { r: "chest", p: [[3, 77], [12, 73], [27, 74], [35, 84], [33, 95], [24, 101], [10, 101], [3, 97]] },
  { r: "biceps", arm: true, p: [[44, 101], [49, 101], [55, 112], [58, 126], [55, 133], [50, 126], [45, 113]] },
  { r: "abs", p: [[3, 109], [8, 107], [14, 109], [15, 130], [14, 156], [9, 176], [3, 184]] },
  { r: "quads", p: [[24, 177], [32, 177], [38, 193], [38, 218], [33, 246], [24, 262], [16, 253], [14, 230], [16, 202]] },
];
const BACK: Shape[] = [
  { r: "traps", p: [[3, 56], [9, 60], [27, 68], [18, 78], [10, 96], [3, 112]] },
  DELT, FOREARM,
  { r: "lats", p: [[10, 112], [16, 97], [25, 86], [34, 92], [36, 106], [32, 126], [23, 146], [10, 162], [4, 152], [4, 128]] },
  { r: "triceps", arm: true, p: [[43, 100], [49, 100], [56, 112], [59, 126], [55, 133], [49, 126], [44, 113]] },
  { r: "glutes", p: [[3, 185], [13, 178], [28, 176], [36, 187], [34, 201], [22, 209], [8, 208], [3, 201]] },
  { r: "hams", p: [[8, 217], [22, 217], [36, 214], [37, 232], [31, 255], [20, 263], [11, 254], [7, 236]] },
  { r: "calves", p: [[10, 283], [18, 279], [28, 281], [32, 296], [28, 315], [19, 324], [11, 314], [8, 298]] },
];

const HEAD: P[] = [[0, 6], [9, 8], [15, 17], [15, 28], [11, 40], [5, 46], [0, 47]];
/** Down the neck, along the arm to the hand and back, down the leg and up the inside. */
const OUTLINE: P[] = [[0, 40], [7, 44], [8, 55], [17, 62], [34, 66], [46, 70]];
const OUTLINE_ARM: P[] = [[54, 80], [56, 97], [62, 117], [65, 136], [72, 156], [77, 181], [85, 197], [88, 211], [83, 220], [76, 212], [70, 195], [60, 173], [51, 153], [47, 137], [42, 120]];
const OUTLINE_LEG: P[] = [[38, 108], [36, 124], [33, 141], [35, 160], [41, 184], [43, 210], [40, 244], [34, 270], [36, 300], [33, 330], [28, 362], [33, 386], [29, 396], [16, 396], [12, 380], [13, 350], [8, 318], [7, 290], [9, 272], [5, 240], [2, 210], [0, 204]];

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
const mirrored = (p: P[]): P[] => [...p, ...p.slice(1, -1).reverse().map(([x, y]): P => [-x, y])];

function figure(view: "front" | "back", female: boolean, lit: Set<Region>, accent: string): string {
  const fit = (p: P[], arm = false) => (female ? hers(p, arm) : p);
  const outline = mirrored([...fit(OUTLINE), ...fit(OUTLINE_ARM, true), ...fit(OUTLINE_LEG)]);
  const half = (view === "front" ? FRONT : BACK).filter((s) => lit.has(s.r)).map((s) =>
    `<path d="${flow(fit(s.p, s.arm))}" fill="${accent}"/>`).join("");
  return `<g fill="#fff" opacity=".3">${female ? '<circle cy="1" r="8"/>' : ""}<path d="${flow(mirrored(fit(HEAD)))}"/><path d="${flow(outline)}"/></g>${half}<g transform="scale(-1 1)">${half}</g>`;
}

/** Front and back next to each other: the body white and see-through, the trained muscles in `accent`. */
export function bodyMapSvg(lit: Region[], female: boolean, accent: string): string {
  const on = new Set(lit);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -8 380 408" width="1140" height="1224"><g transform="translate(92)">${figure("front", female, on, accent)}</g><g transform="translate(288)">${figure("back", female, on, accent)}</g></svg>`;
}
