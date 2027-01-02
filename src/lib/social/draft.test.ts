import { expect, it } from "vitest";
import { draftPost, emptyDraft } from "./draft";

const up = (s: string) => s.toUpperCase(), d = (o: object) => draftPost({ ...emptyDraft(), ...o }, false, up);
it("a coach posts a message, a set or a video, or nothing yet", () => {
  expect(d({})).toBe(null); expect(d({ text: "  " })).toBe(null);
  expect(d({ text: " Nice week " })).toMatchObject({ note: "Nice week", exercise: null, sets: null });
  expect(d({ exercise: "squat", sets: "4", reps: "5", kg: "142,5" })).toMatchObject({ exercise: "SQUAT", sets: 4, reps: 5, kg: 142.5, note: null, pr: null });
  expect(draftPost(emptyDraft(), true, up)).toMatchObject({ note: null, exercise: null });
});
it("says what isn't right instead of sending it", () => {
  expect(d({ reps: "5" })).toMatch(/exercise/); expect(d({ exercise: "squat", reps: "5-8" })).toMatch(/Reps/); expect(d({ exercise: "squat", sets: "99" })).toMatch(/Sets/); expect(d({ exercise: "squat", kg: "0" })).toMatch(/Kg/);
});
