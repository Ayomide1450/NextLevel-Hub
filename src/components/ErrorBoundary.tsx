"use client";
import { Component, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

/**
 * Wraps a specific risky widget (AI chat, a third-party embed, anything that
 * could throw) so that widget crashing doesn't take down the entire page
 * around it. React error boundaries must be class components — there's no
 * hook equivalent (useEffect can't catch render-phase errors).
 */
export default class ErrorBoundary extends Component<
  { children: ReactNode; fallbackTitle?: string },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode; fallbackTitle?: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    fetch("/api/log-client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: error.message, stack: error.stack, url: typeof window !== "undefined" ? window.location.href : "" }),
    }).catch(() => {});
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-muted rounded-2xl p-6 text-center">
          <AlertTriangle size={20} className="text-coral mx-auto mb-2" />
          <p className="text-sm text-ink/65">{this.props.fallbackTitle || "This section couldn't load. The rest of the page is unaffected."}</p>
        </div>
      );
    }
    return this.props.children;
  }
}
