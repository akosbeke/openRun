import { Component } from 'react';
import type { ContextType, ReactNode } from 'react';
import { storedText } from '../lib/language';
import { PLAN_KEY } from '../lib/planStore';
import { clearDraft } from '../lib/setup/storage';
import { flushStorage, writeStorage } from '../lib/storage';
import { TextContext } from '../lib/text';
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

// React logs the error itself, so none of it is shown
type State = { failed: boolean; notReset: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  static override contextType = TextContext;
  declare context: ContextType<typeof TextContext> | undefined;
  override state: State = { failed: false, notReset: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  private reset = async () => {
    if (!(await resetSavedPlan())) this.setState({ notReset: true });
  };

  override render() {
    if (!this.state.failed) return this.props.children;
    // Whatever broke, this page has its words
    const words = (this.context ?? storedText()).shell.error;
    return (
      <main className="shell">
        <div className="plan">
          <h1 className="page-title">{words.title}</h1>
          <Notice text={words.body}>
            <Button onClick={() => void this.reset()}>{words.reset}</Button>
          </Notice>
          {this.state.notReset && <Notice text={words.notReset} role="alert" />}
        </div>
      </main>
    );
  }
}
