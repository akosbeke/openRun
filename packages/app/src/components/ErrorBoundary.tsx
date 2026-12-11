import { Component } from 'react';
import type { ReactNode } from 'react';
import { LEGACY_KEY, PLAN_KEY } from '../lib/planStore';
import { clearDraft } from '../lib/setup/storage';
import { writeStorage } from '../lib/storage';

// The draft goes too: a broken draft would otherwise crash setup again after the reload
function resetSavedPlan() {
  writeStorage.removeItem(PLAN_KEY);
  writeStorage.removeItem(LEGACY_KEY);
  clearDraft(writeStorage);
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
