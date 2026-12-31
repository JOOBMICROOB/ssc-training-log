import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { registerSw } from "./registerSw";
import "./theme.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
// A new version never reloads the page under someone's hands: not on the training page, not while typing or with a sheet open.
// As soon as they go elsewhere in the app or put the phone away it happens by itself.
registerSw(() => document.visibilityState === "hidden" || (!document.querySelector("#trainBody, [data-nu-sheet]") && ![...document.querySelectorAll(".n-shade")].some((x) => getComputedStyle(x).display !== "none") && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "")));
