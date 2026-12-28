import { Component, type ReactNode } from "react";

/** A bug on one screen shows a way back instead of a white page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: 28, textAlign: "center", background: "#fff", color: "#161d25", font: "400 16px/1.5 Figtree, system-ui, sans-serif" }}>
        <b style={{ fontSize: 22, fontWeight: 600 }}>Something went wrong</b>
        <span>Reload to carry on where you left off.</span>
        <button onClick={() => window.location.reload()} style={{ marginTop: 12, minHeight: 50, padding: "0 28px", border: 0, borderRadius: 18, background: "#161d25", color: "#fff", font: "600 16px/1 Figtree, system-ui, sans-serif" }}>Reload</button>
      </div>
    );
  }
}
