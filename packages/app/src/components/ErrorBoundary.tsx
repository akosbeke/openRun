import { Component } from 'react';
import type { ReactNode } from 'react';
import { LEGACY_KEY, PLAN_KEY } from '../lib/planStore';
import { clearDraft } from '../lib/setup/storage';
import { writeStorage } from '../lib/storage';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

// The draft goes too: a broken draft would otherwise crash setup again after the reload
function resetSavedPlan() {
  writeStorage.removeItem(PLAN_KEY);
  writeStorage.removeItem(LEGACY_KEY);
  clearDraft(writeStorage);
  window.location.reload();
}

const TEXT =
  "openRun can't show this page. Close it and open it again. If that doesn't help, resetting deletes the saved plan on this device.";

// React logs the error itself, so none of it is shown
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="shell">
        <div className="plan">
          <h1 className="page-title">Something went wrong</h1>
          <Notice text={TEXT}>
            <Button onClick={resetSavedPlan}>Reset saved plan</Button>
          </Notice>
        </div>
      </main>
    );
  }
}
