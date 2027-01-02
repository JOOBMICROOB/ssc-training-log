import { T } from "../../../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../nutrition/nutrition.css";
import { getDashboard, hydrateFromServer, subscribeDashboard } from "../../../lib/data/athleteData";
import { localIso, meetAhead } from "../../../lib/data/meets";
import { blocksOf, classLimit, className, sorted } from "../../../lib/nutrition/weight";
import { screenIn } from "../motion";
import { wirePullToRefresh } from "../pullToRefresh";
import { I, UndoBar, type Undo } from "../nutrition/ui";
import { WeighCard, WeightView, type WeightData } from "./WeightView";

/** What the shared weight components need, from the side of Training. */
function useTrainingWeight(athleteId: string, say: WeightData["say"]): WeightData {
  const [dash, setDash] = useState(0), [today, setToday] = useState(localIso());
  useEffect(() => subscribeDashboard(() => setDash((n) => n + 1)), []);
  useEffect(() => { const f = () => setToday(localIso()); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  return useMemo((): WeightData => {
    const d = getDashboard(athleteId), next = (d.competitions ?? []).filter((m) => d.optedInComps?.includes(m.id) && !m.monthOnly && meetAhead(m, today)).sort((a, b) => a.date.localeCompare(b.date))[0];
    return {
      athleteId, today, weights: sorted(d.bwEntries ?? []), classLimit: classLimit(d.athlete.goalClass), className: className(d.athlete.goalClass),
      meet: next ? { name: next.name, date: next.date } : null, goal: null, startsOn: d.weekStartsOn ?? 1, blocks: blocksOf(d.publishedWeeks), say,
    };
  }, [athleteId, today, dash]);
}
const useUndo = () => { const [undo, setUndo] = useState<Undo | null>(null); return [undo, setUndo, (text: string, undo?: () => void) => setUndo({ text, undo, id: Date.now() + Math.random() })] as const; };

/** The same weigh-in card on the dashboard, which is plain HTML: it gets a small React root of its own. */
function HomeWeighIn({ athleteId }: { athleteId: string }) {
  const [undo, setUndo, say] = useUndo();
  return <><WeighCard w={useTrainingWeight(athleteId, say)} /><UndoBar u={undo} onGone={() => setUndo(null)} /></>;
}
export function mountWeighIn(el: HTMLElement | null, athleteId: string): () => void {
  if (!el) return () => {};
  const root = createRoot(el); root.render(<HomeWeighIn athleteId={athleteId} />);
  return () => { setTimeout(() => root.unmount(), 0); }; // React is still busy when a page closes
}

/** Bodyweight in Training: the shared weight page with its own bar. */
export function WeightPage({ athleteId, onClose }: { athleteId: string; onClose: () => void }) {
  const [undo, setUndo, say] = useUndo(), view = useRef<HTMLDivElement>(null), w = useTrainingWeight(athleteId, say);
  useEffect(() => { screenIn(view.current!); return wirePullToRefresh(view.current!, () => hydrateFromServer(athleteId)); }, [athleteId]);
  return (
    <div className="n">
      <div className="n-bar"><div className="n-bar-l"><button className="n-round" aria-label={T("Back to dashboard")} onClick={onClose}><I n="back" /></button><img className="n-logo" src="/assets/logo-emblem-white.png" alt={T("Home")} onClick={onClose} /></div></div>
      <div className="n-view" data-scroll="" ref={view}><h1>{T("Bodyweight")}</h1><WeightView w={w} /></div>
      <UndoBar u={undo} onGone={() => setUndo(null)} />
    </div>
  );
}
