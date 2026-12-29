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
registerSw();
