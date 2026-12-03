import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in component tree:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div className="h-screen w-screen flex flex-col items-center justify-center bg-[var(--color-canvas)] text-[var(--color-editor-fg)] p-6 select-none font-sans">
          <div className="w-12 h-12 rounded-xl bg-task-blocked/10 border border-task-blocked/20 flex items-center justify-center text-task-blocked mb-4 text-xl font-mono">
            !
          </div>
          <h2 className="text-lg font-semibold tracking-tight mb-2">Something went wrong</h2>
          <p className="text-xs text-[var(--color-fg-muted)] max-w-md text-center mb-4 font-mono">
            {this.state.error?.message || 'An unexpected rendering error occurred.'}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false });
              window.location.reload();
            }}
            className="px-4 py-2 rounded-lg bg-task-done text-on-accent text-xs font-medium hover:bg-task-done transition cursor-pointer"
          >
            Reload Workspace
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
