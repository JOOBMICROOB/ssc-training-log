import type { CheckinField } from "../../../lib/nutrition/types";

/** The questions of the daily check-in; `low`/`high` = a 1 to 5 scale. */
export const CHECKIN: Record<CheckinField, { name: string; low?: string; high?: string; unit?: string; max?: number }> = {
  sleep_hours: { name: "Hours of sleep", unit: "h", max: 16 }, sleep: { name: "Sleep quality", low: "Poor", high: "Great" }, energy: { name: "Energy", low: "Empty", high: "Full" }, hunger: { name: "Hunger", low: "None", high: "Very hungry" },
  stress: { name: "Stress", low: "Calm", high: "A lot" }, recovery: { name: "Recovery", low: "Sore, tired", high: "Fresh" }, wellbeing: { name: "How you feel", low: "Low", high: "Great" },
  steps: { name: "Steps", unit: "", max: 100000 }, cardio_min: { name: "Cardio", unit: "min", max: 600 }, resting_hr: { name: "Resting heart rate", unit: "bpm", max: 200 }, bp_sys: { name: "Blood pressure, upper", unit: "mmHg", max: 260 }, bp_dia: { name: "Blood pressure, lower", unit: "mmHg", max: 180 },
};
