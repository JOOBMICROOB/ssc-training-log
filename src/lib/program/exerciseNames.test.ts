import { describe, expect, it } from "vitest";
import { exName, nameKey, nameMatches, resolveName, sameExercise, standardName } from "./exerciseNames";

const DB = ["COMPETITION SQUAT", "PAUSE SQUAT", "COMPETITION BENCH", "CLOSE-GRIP BENCH", "LARSEN BENCH PRESS", "COMPETITION DEADLIFT", "ROMANIAN DEADLIFT", "LATERAL RAISES", "LEG PRESS", "ADDUCTOR MACHINE", "CHEST-SUPPORTED ROW"];
const typed = (s: string) => exName(resolveName(s, DB));

describe("typing an exercise", () => {
  it("lands on one name, however it is typed", () => {
    for (const s of ["comp bench", "Comp Bench press", "COMP BENCH", "competition benchpress", " Comp.  bench ", "cOMP bENCH pRESS", "bench press comp"]) expect(typed(s)).toBe("Comp Benchpress");
    for (const s of ["close grip bench", "CLOSE-GRIP BENCHPRESS", "closegrip bench press"]) expect(typed(s)).toBe("Close-Grip Benchpress");
    expect(typed("comp squats")).toBe("Comp Squat");
    expect(typed("rdl")).toBe("Romanian Deadlift");
    expect(typed("legpress")).toBe("Leg Press");
    expect(typed("lateral raise")).toBe("Lateral Raises");
  });
  it("forgives one wrong letter, but never swaps real words", () => {
    expect(typed("comp deadlfit")).toBe("Comp Deadlift");
    expect(typed("larsn bench")).toBe("Larsen Benchpress");
    expect(typed("abductor machine")).toBe("Abductor Machine");
  });
  it("keeps a new exercise as its own", () => {
    expect(typed("2ct paused BENCH")).toBe("2CT Paused Benchpress");
    expect(typed("bulgarian split squats")).toBe("Bulgarian Split Squats");
    expect(typed("tempo squat 320")).toBe("Tempo Squat 320");
    expect(resolveName("  ", DB)).toBe("");
  });
  it("is stable: resolving a result changes nothing", () => {
    for (const s of [...DB, "2ct paused bench", "Seal row on bench"]) expect(resolveName(resolveName(s, DB), DB)).toBe(resolveName(s, DB));
  });
});

describe("the same exercise", () => {
  it("only when every real word matches", () => {
    expect(sameExercise("PAUSED DIPS", "Dips paused")).toBe(true);
    expect(sameExercise("Pull-ups", "Pullups")).toBe(true);
    expect(sameExercise("Tempo squat 3-2-0", "TEMPO SQUAT 320")).toBe(true);
    for (const [a, b] of [["Comp bench", "Paused bench"], ["2CT paused bench", "3CT paused bench"], ["Lateral raises", "Lateral raises cable"], ["Leg press", "Single leg legpress"], ["Comp squat", "Comp squats flats"], ["Bench", "Comp bench"], ["Chest press machine", "Chest press"], ["Abductor machine", "Adductor machine"], ["Dips", "Dip belt squat"]]) expect(sameExercise(a, b)).toBe(false);
  });
  it("leaves the furniture alone", () => {
    expect(standardName("Seal row on bench")).toBe("SEAL ROW ON BENCH");
    expect(standardName("Bench dips")).toBe("BENCH DIPS");
  });
  it("key of an empty name is empty", () => expect(nameKey("  ")).toBe(""));
});

describe("showing and searching", () => {
  it("writes every stored form the same way", () => {
    for (const s of ["COMP BENCHPRESS", "Comp benchpress", "comp bench"]) expect(exName(s)).toBe("Comp Benchpress");
    expect(exName("SSB SQUAT")).toBe("SSB Squat");
    expect(exName("BICEP CURLS OF CHOICE")).toBe("Bicep Curls of Choice");
    expect(exName("TRICEP SINGLE ARM PUSHDOWN (D-HANDLE)")).toBe("Tricep Single Arm Pushdown (D-Handle)");
    expect(exName("Tempo squats met belt 320")).toBe("Tempo Squats met Belt 320");
    expect(exName(undefined)).toBe("");
  });
  it("finds a name typed another way", () => {
    expect(nameMatches("COMPETITION BENCH", "comp bench press")).toBe(true);
    expect(nameMatches("COMP BENCHPRESS", "comp benchp")).toBe(true);
    expect(nameMatches("COMP SQUAT", "bench")).toBe(false);
  });
});
