import { T } from "../../../lib/i18n";
import { fmtKg } from "../../../lib/calc/records";
import type { SharedSet } from "../../../lib/social/shared";
import { MAX_SECONDS, VideoError } from "../../../lib/social/video";

/** "5 × 140 kg", "45 s", "12 reps", and "4 × 5 × 140 kg" with the sets a coach filled in: what was done, in one line. */
export function setText(s: Pick<SharedSet, "kg" | "reps" | "secs"> & { sets?: number | null }): string {
  const kg = s.kg != null ? `${fmtKg(s.kg)} kg` : "";
  if (s.secs) return kg ? `${s.secs} s, ${kg}` : `${s.secs} s`;
  if (s.sets) return s.reps ? `${s.sets} × ${s.reps}${kg ? ` × ${kg}` : ` ${T("reps")}`}` : `${s.sets} ${s.sets === 1 ? T("set") : T("sets")}${kg ? `, ${kg}` : ""}`;
  if (!s.reps) return kg || T("Done");
  return kg ? `${s.reps} × ${kg}` : `${s.reps} ${s.reps === 1 ? T("rep") : T("reps")}`;
}
export const rpeText = (rpe: number | null) => (rpe == null ? "" : `@${String(rpe).replace(".", ",")}`);

const WHY: Record<VideoError["why"], () => string> = {
  long: () => T`This video is longer than ${MAX_SECONDS} seconds. Make it shorter in your photos first.`,
  unreadable: () => T("This video can't be opened here. Try another one."),
  phone: () => T("This phone can't prepare the video. Update the phone or the browser and try again."),
  stuck: () => T("The video stopped halfway. Try again and keep the app open."),
  stopped: () => "",
};
/** Why a video didn't go through. */
export const videoWhy = (e: unknown): string => e instanceof VideoError ? WHY[e.why]() : /too many/.test(String(e)) ? T("You shared a lot today. Try again tomorrow.") : T("It didn't get through. Your video is still here: try again.");
