import type { FC } from 'react';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const TITLE = 'Runs on your Apple Watch';

// watchDenied: workouts on the watch are already refused, so only reading back runs is asked
export const WatchPermissionSheet: FC<{
  watchDenied: boolean;
  onContinue: () => void;
  onNotNow: () => void;
}> = ({ watchDenied, onContinue, onNotNow }) => (
  <SheetForm
    title={TITLE}
    onClose={onNotNow}
    actions={
      <>
        <Button onClick={onContinue}>Continue</Button>
        <Button kind="quiet" onClick={onNotNow}>
          Not now
        </Button>
      </>
    }
  >
    {watchDenied ? (
      <>
        <p className="body">openRun reads back the runs you finish to log them in your plan.</p>
        <p className="body">
          Workouts on your Watch stay off. Allow them in the Watch app: Apps › Workout › Connected
          Apps.
        </p>
      </>
    ) : (
      <p className="body">
        openRun puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads
        back the runs you finish to log them.
      </p>
    )}
  </SheetForm>
);
