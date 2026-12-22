import type { FC } from 'react';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

// watchDenied: workouts on the watch are already refused, so only reading back runs is asked;
// noWatch: none is paired, so the watch is not mentioned
export const WatchPermissionSheet: FC<{
  watchDenied: boolean;
  noWatch?: boolean;
  onContinue: () => void;
  onNotNow: () => void;
}> = ({ watchDenied, noWatch = false, onContinue, onNotNow }) => {
  const { shared, watch } = useText();
  const { title, body } =
    watch.permission[noWatch ? 'noWatch' : watchDenied ? 'watchDenied' : 'workoutsAndRuns'];
  return (
    <SheetForm
      title={title}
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
      {body.map((paragraph, i) => (
        <p key={i} className="body">
          {paragraph}
        </p>
      ))}
    </SheetForm>
  );
};
