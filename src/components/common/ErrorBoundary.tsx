import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "../../lib/errors";

interface Props {
  /** where the boundary sits, for the log */
  name: string;
  /** rendered instead of the children after a crash */
  fallback: (error: Error, reset: () => void) => ReactNode;
  children: ReactNode;
}

/** Keeps a crash in one part of the UI (e.g. a reader) from blanking the whole window. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(`${this.props.name} crashed`, Object.assign(error, { stack: `${error.stack ?? ""}${info.componentStack ?? ""}` }));
  }

  reset = () => this.setState({ error: null });

  render() {
    return this.state.error ? this.props.fallback(this.state.error, this.reset) : this.props.children;
  }
}
