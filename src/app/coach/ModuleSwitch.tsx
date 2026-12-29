import { useState } from "react";
import { Icon } from "./Icon";

export type Module = "training" | "nutrition";
const KEY = "ssc.coach.module";
/** Which environment the coach was in last on this computer. Without the right: Training. */
export function useModule(allowed: boolean): [Module, (m: Module) => void] {
  const [m, set] = useState<Module>(() => { try { return localStorage.getItem(KEY) === "nutrition" ? "nutrition" : "training"; } catch { return "training"; } });
  return [allowed ? m : "training", (v) => { set(v); try { localStorage.setItem(KEY, v); } catch { /* only for next time */ } }];
}
/** The emblem opens the other half of the app; in Nutrition it is green. */
export function ModuleSwitch({ value, onPick }: { value: Module; onPick: (m: Module) => void }) {
  const other: Module = value === "training" ? "nutrition" : "training", to = other === "nutrition" ? "Open Nutrition" : "Open Training";
  return <button type="button" className={`cc-swap ${value}`} aria-label={to} title={to} onClick={() => onPick(other)}><i /><span>{value === "training" ? "Training" : "Nutrition"}</span><Icon name="swap" className="sm" /></button>;
}
