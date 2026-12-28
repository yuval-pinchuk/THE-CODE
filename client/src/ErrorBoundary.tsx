import React, { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { hasError: boolean };

/**
 * Root render-error catcher. Hebrew/English friendly, RTL-safe, no native dialogs.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ErrorBoundary]", error.message, info.componentStack);
  }

  private reload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        dir="auto"
        lang="he"
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: "1.5rem",
          boxSizing: "border-box",
          background:
            "radial-gradient(120% 80% at 50% 0%, #1a2740 0%, #0d1524 55%, #0a101c 100%)",
          color: "#e8eef8",
          fontFamily: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: "22rem" }}>
          <p style={{ margin: "0 0 0.5rem", fontSize: "1.25rem", fontWeight: 600 }}>
            משהו השתבש / Something went wrong
          </p>
          <p style={{ margin: "0 0 1.25rem", opacity: 0.85, lineHeight: 1.45, fontSize: "0.95rem" }}>
            רענון אמור לתקן. / A reload usually fixes it.
          </p>
          <button
            type="button"
            onClick={this.reload}
            style={{
              appearance: "none",
              border: "1px solid rgba(232, 238, 248, 0.35)",
              background: "rgba(232, 238, 248, 0.08)",
              color: "inherit",
              borderRadius: "0.5rem",
              padding: "0.65rem 1.25rem",
              fontSize: "1rem",
              cursor: "pointer",
            }}
          >
            רענן / Reload
          </button>
        </div>
      </div>
    );
  }
}
