import { useEffect, useMemo, useRef, useState } from "react";
import "../nutrition/nutrition.css";
import { getDashboard, hydrateFromServer, subscribeDashboard } from "../../../lib/data/athleteData";
import { localIso, meetAhead } from "../../../lib/data/meets";
import { blocksOf, classLimit, className, sorted } from "../../../lib/nutrition/weight";
import { screenIn } from "../motion";
import { wirePullToRefresh } from "../pullToRefresh";
import { I, UndoBar, type Undo } from "../nutrition/ui";
import { WeightView, type WeightData } from "./WeightView";

/** Bodyweight in Training: the shared weight page with its own bar. */
export function WeightPage({ athleteId, onClose }: { athleteId: string; onClose: () => void }) {
  const [dash, setDash] = useState(0), [undo, setUndo] = useState<Undo | null>(null), [today, setToday] = useState(localIso()), view = useRef<HTMLDivElement>(null);
  useEffect(() => subscribeDashboard(() => setDash((n) => n + 1)), []);
  useEffect(() => { const f = () => setToday(localIso()); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  useEffect(() => { screenIn(view.current!); return wirePullToRefresh(view.current!, () => hydrateFromServer(athleteId)); }, [athleteId]);
  const w = useMemo((): WeightData => {
    const d = getDashboard(athleteId), next = (d.competitions ?? []).filter((m) => d.optedInComps?.includes(m.id) && !m.monthOnly && meetAhead(m, today)).sort((a, b) => a.date.localeCompare(b.date))[0];
    return {
      athleteId, today, weights: sorted(d.bwEntries ?? []), classLimit: classLimit(d.athlete.goalClass), className: className(d.athlete.goalClass),
      meet: next ? { name: next.name, date: next.date } : null, goal: null, startsOn: d.weekStartsOn ?? 1, blocks: blocksOf(d.publishedWeeks),
      say: (text, undo) => setUndo({ text, undo, id: Date.now() + Math.random() }),
    };
  }, [athleteId, today, dash]);
  return (
    <div className="n">
      <div className="n-bar"><div className="n-bar-l"><button className="n-round" aria-label="Back to dashboard" onClick={onClose}><I n="back" /></button><img className="n-logo" src="/assets/logo-emblem-white.png" alt="Home" onClick={onClose} /></div></div>
      <div className="n-view" data-scroll="" ref={view}><h1>Bodyweight</h1><WeightView w={w} /></div>
      <UndoBar u={undo} onGone={() => setUndo(null)} />
    </div>
  );
}
