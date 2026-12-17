import type { FC } from 'react';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const TITLE = 'Runs on your Apple Watch';

export const WatchPermissionSheet: FC<{ onContinue: () => void; onNotNow: () => void }> = ({
  onContinue,
  onNotNow,
}) => (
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
    <p className="body">
      openRun puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads
      back the runs you finish to log them.
    </p>
  </SheetForm>
);
