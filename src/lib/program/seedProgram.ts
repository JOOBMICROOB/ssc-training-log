import type { WeekTemplate } from "./program";

/**
 * Blank week: the default until the coach publishes a program. Every athlete starts
 * here (no sessions), so nothing is programmed until it's built in the console.
 */
export const DEFAULT_WEEK: WeekTemplate = Array.from({ length: 7 }, () => ({ rest: true, exercises: [] }));
