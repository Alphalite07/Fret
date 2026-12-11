import { Component, type ErrorInfo, type ReactNode } from 'react';

interface RoomErrorBoundaryProps {
  children: ReactNode;
}

interface RoomErrorBoundaryState {
  hasError: boolean;
}

export class RoomErrorBoundary extends Component<RoomErrorBoundaryProps, RoomErrorBoundaryState> {
  state: RoomErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): RoomErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Studio room failed to render', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <section role="alert" className="rounded-xl border border-rose-400/20 bg-rose-950/20 p-5">
          <h2 className="text-sm font-semibold text-rose-200">This room hit an unexpected problem.</h2>
          <p className="mt-1 text-xs text-rose-200/70">Your project data is still available. You can try rendering the room again.</p>
          <button
            type="button"
            className="mt-4 rounded-lg border border-rose-300/30 px-3 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300"
            onClick={() => this.setState({ hasError: false })}
          >
            Try again
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}
