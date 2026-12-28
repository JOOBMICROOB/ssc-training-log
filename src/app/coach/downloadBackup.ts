import { getDashboard } from "../../lib/data/athleteData";
import { peekProgram } from "./coachProgram";

/**
 * Save a copy of everything this console holds — every athlete's dashboard (logs, PRs,
 * bodyweight, notes) plus the programs built for them — as one JSON file on the coach's
 * own computer. Reads what is already in memory: no database traffic, nothing changes.
 */
export function backupData(athletes: { athleteId: string; name: string }[]) {
  return {
    app: "SSC Training Log",
    savedAt: new Date().toISOString(),
    athletes: athletes.map((a) => ({
      athleteId: a.athleteId,
      name: a.name,
      dashboard: getDashboard(a.athleteId),
      program: peekProgram(a.athleteId),
    })),
  };
}

export function downloadBackup(athletes: { athleteId: string; name: string }[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(backupData(athletes))], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `ssc-backup-${new Date().toLocaleDateString("sv-SE")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
