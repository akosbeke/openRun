import type { FC } from 'react';
import { Sheet } from './Sheet';

const TITLE = 'Runs on your Apple Watch';

export const WatchPermissionSheet: FC<{ onContinue: () => void; onNotNow: () => void }> = ({
  onContinue,
  onNotNow,
}) => (
  <Sheet title={TITLE} onClose={onNotNow}>
    <div className="race-time">
      <h2 className="adjust-title">{TITLE}</h2>
      <p className="body">
        openRun puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads
        back the runs you finish to log them.
      </p>
      <div className="preview-actions">
        <button type="button" className="preview-apply" onClick={onContinue}>
          Continue
        </button>
        <button type="button" className="preview-cancel" onClick={onNotNow}>
          Not now
        </button>
      </div>
    </div>
  </Sheet>
);
