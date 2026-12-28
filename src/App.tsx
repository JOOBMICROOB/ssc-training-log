import { lazy, Suspense, useEffect, useState } from "react";
import { AthleteApp } from "./app/AthleteApp";
import { ErrorBoundary } from "./app/ErrorBoundary";

/**
 * Top-level router: the athlete phone app at the root link, the coach (and
 * nutritionist) console at /coach. Plain History routing, no router dependency.
 * The console is a download of its own, so phones never fetch the coach's code.
 */
const CoachConsole = lazy(() => import("./app/CoachConsole").then((m) => ({ default: m.CoachConsole })));

const isCoachPath = (p: string) => p.replace(/\/+$/, "").endsWith("/coach");

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname);

  // Keep the view in sync with back/forward navigation.
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const isCoach = isCoachPath(path);

  // Navy backdrop for the athlete app so overscroll never flashes a light gap.
  useEffect(() => {
    document.body.classList.toggle("athlete-route", !isCoach);
    return () => document.body.classList.remove("athlete-route");
  }, [isCoach]);

  return (
    <div style={{ minHeight: "100%", background: isCoach ? "var(--bg)" : "var(--navy-2)" }}>
      <ErrorBoundary>
        {isCoach ? <Suspense fallback={null}><CoachConsole /></Suspense> : <AthleteApp />}
      </ErrorBoundary>
    </div>
  );
}
