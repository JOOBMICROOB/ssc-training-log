/** The app's line icons (24×24, stroke = text colour). One set for athlete and coach. */
export const ICONS = {
  go: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="4"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  redo: '<path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/>',
  cup: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5c0 3 1.5 4.5 3.7 4.7M16 6h3.5c0 3-1.5 4.5-3.7 4.7M12 13v4M8.5 20h7M9.5 20c0-2 1-3 2.5-3s2.5 1 2.5 3"/>',
  bag: '<path d="M5.5 8h13l1 11.5h-15zM9 10V7a3 3 0 0 1 6 0v3"/>',
  book: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20.5A2.5 2.5 0 0 0 7.5 21H19M9 8h6"/>',
  pin: '<path d="M12 21s7-6 7-11.5A7 7 0 0 0 5 9.5C5 15 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  check: '<path d="M5 12.5 10 17l9-10"/>',
  home: '<path d="M4 11 12 4l8 7v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19zM10 20v-5h4v5"/>',
  bar: '<path d="M3 12h18M6.5 7v10M4 9.5v5M17.5 7v10M20 9.5v5"/>',
  up: '<path d="M4 17 10 11l4 4 6-8M15 7h5v5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>',
  leaf: '<path d="M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l7-7"/>',
  brush: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/>',
  out: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h9"/>',
  x: '<path d="m7 7 10 10M17 7 7 17"/>',
  list: '<path d="M5 7h14M5 12h14M5 17h9"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="3"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z"/>',
  share: '<path d="M12 15V4M8 7.5 12 4l4 3.5M6 12v6.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  run: '<circle cx="14.5" cy="5" r="1.7"/><path d="m8 20 3-5-2-3 3-4 3 3h3M9 9l3-1M11 15l3 1.5V21"/>',
} as const;
export type IconName = keyof typeof ICONS;
export const icon = (n: IconName, cls = "") => `<svg class="n-i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
