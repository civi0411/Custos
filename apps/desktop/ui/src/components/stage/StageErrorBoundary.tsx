import React from 'react';

interface StageErrorBoundaryProps {
  fallback: React.ReactNode;
  resetKey?: string;
  children: React.ReactNode;
}

interface StageErrorBoundaryState {
  hasError: boolean;
}

/**
 * Isolates pod-specific Stage renderers/lineage cards so a faulty pod component
 * automatically falls back to core Sovereign Stage renderers (Law L4).
 */
export class StageErrorBoundary extends React.Component<
  StageErrorBoundaryProps,
  StageErrorBoundaryState
> {
  constructor(props: StageErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): StageErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: StageErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}
