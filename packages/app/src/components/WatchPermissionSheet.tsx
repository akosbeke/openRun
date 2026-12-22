import type { FC } from 'react';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

const TITLE = 'Runs on your Apple Watch';
const NO_WATCH_TITLE = 'Your finished runs';

// watchDenied: workouts on the watch are already refused, so only reading back runs is asked;
// noWatch: none is paired, so the watch is not mentioned
export const WatchPermissionSheet: FC<{
  watchDenied: boolean;
  noWatch?: boolean;
  onContinue: () => void;
  onNotNow: () => void;
}> = ({ watchDenied, noWatch = false, onContinue, onNotNow }) => {
  const { shared } = useText();
  return (
    <SheetForm
      title={noWatch ? NO_WATCH_TITLE : TITLE}
      onClose={onNotNow}
      actions={
        <>
          <Button onClick={onContinue}>{shared.continue}</Button>
          <Button kind="quiet" onClick={onNotNow}>
            {shared.notNow}
          </Button>
        </>
      }
    >
      {noWatch ? (
        <p className="body">
          openRun reads the runs you finish from Apple Health, whichever app saved them there. You
          can then link each one to your plan.
        </p>
      ) : watchDenied ? (
        <>
          <p className="body">openRun reads back the runs you finish to log them in your plan.</p>
          <p className="body">
            Workouts on your Watch stay off. Allow them in the Watch app: Apps › Workout › Connected
            Apps.
          </p>
        </>
      ) : (
        <p className="body">
          openRun puts your next week of runs on your Apple Watch, with pace alerts on reps, and
          reads back the runs you finish to log them.
        </p>
      )}
    </SheetForm>
  );
};
