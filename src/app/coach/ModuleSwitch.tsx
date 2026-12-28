import { useState } from "react";

export type Module = "training" | "nutrition";
const KEY = "ssc.coach.module";
/** Which environment the coach was in last on this computer. Without the right: Training. */
export function useModule(allowed: boolean): [Module, (m: Module) => void] {
  const [m, set] = useState<Module>(() => { try { return localStorage.getItem(KEY) === "nutrition" ? "nutrition" : "training"; } catch { return "training"; } });
  return [allowed ? m : "training", (v) => { set(v); try { localStorage.setItem(KEY, v); } catch { /* only for next time */ } }];
}
export function ModuleSwitch({ value, onPick }: { value: Module; onPick: (m: Module) => void }) {
  return <div className="cc-module" role="group" aria-label="Module">{(["training", "nutrition"] as const).map((m) => <button key={m} type="button" aria-pressed={value === m} onClick={() => onPick(m)}>{m === "training" ? "Training" : "Nutrition"}</button>)}</div>;
}
