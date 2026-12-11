import { Component } from 'react';
import type { ReactNode } from 'react';
import { STORAGE_KEY } from '../lib/planSource';

function resetSavedPlan() {
  localStorage.removeItem(STORAGE_KEY);
  window.location.reload();
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="shell error-page">
        <h1 className="title">Something went wrong</h1>
        <p className="body">{error.message}</p>
        <button type="button" className="picker-generate" onClick={resetSavedPlan}>
          Reset saved plan
        </button>
      </main>
    );
  }
}
