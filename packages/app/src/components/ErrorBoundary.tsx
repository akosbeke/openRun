import { Component } from 'react';
import type { ReactNode } from 'react';
import { PLAN_KEY } from '../lib/planStore';
import { clearDraft } from '../lib/setup/storage';
import { flushStorage, writeStorage } from '../lib/storage';
import { errorName } from '../lib/wipe/launch';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

// The draft goes too: a broken draft would otherwise crash setup again after the reload. False when
// the plan stays, and then the draft does too
async function resetSavedPlan(): Promise<boolean> {
  if (!writeStorage.removeItem(PLAN_KEY)) return false;
  try {
    await flushStorage([PLAN_KEY]);
  } catch (e) {
    console.error(`Could not reset the saved plan: ${errorName(e)}`);
    return false;
  }
  clearDraft(writeStorage);
  window.location.reload();
  return true;
}

const TEXT =
  "openRun can't show this page. Close it and open it again. If that doesn't help, resetting deletes the saved plan on this device.";

const NOT_RESET = "Couldn't reset. Nothing was changed. Close openRun and open it again.";

// React logs the error itself, so none of it is shown
type State = { failed: boolean; notReset: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false, notReset: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  private reset = async () => {
    if (!(await resetSavedPlan())) this.setState({ notReset: true });
  };

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="shell">
        <div className="plan">
          <h1 className="page-title">Something went wrong</h1>
          <Notice text={TEXT}>
            <Button onClick={() => void this.reset()}>Reset saved plan</Button>
          </Notice>
          {this.state.notReset && <Notice text={NOT_RESET} role="alert" />}
        </div>
      </main>
    );
  }
}
