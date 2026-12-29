import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CoachConsole } from "./app/CoachConsole";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { registerSw } from "./registerSw";
import "./theme.css";

/** /coach (coach.html): the console on its own, so a coach's phone never downloads the athlete app. */
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div style={{ minHeight: "100%", background: "var(--n-bg)" }}>
      <ErrorBoundary><CoachConsole /></ErrorBoundary>
    </div>
  </StrictMode>,
);
// A new version never lands in the middle of typing or in an open window.
registerSw(() => !document.querySelector(".cc-modal-scrim, .cc-menu, .cc-editing") && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? ""));
