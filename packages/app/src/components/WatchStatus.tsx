import type { FC } from 'react';
import { WATCH_DAYS } from '@openrun/engine';
import type { IsoDate, RunSession } from '@openrun/engine';
import { addDays } from '../lib/dates';
import type { WatchState } from '../lib/watch/sync';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';
import { Row } from './ui/Row';

const DENIED = 'Allow openRun in the Watch app: Apps › Workout › Connected Apps';
export const UNSUPPORTED = "Couldn't reach an Apple Watch. Check that one is paired.";
const FAILED = "Couldn't send to your watch. It will try again when you open openRun.";

const ON_WATCH = 'On your Apple Watch';

function syncedLine(
  state: Extract<WatchState, { kind: 'synced' }>,
  run: RunSession,
  today: IsoDate,
) {
  const { result } = state;
  if ('error' in result) {
    switch (result.error) {
      case 'notAuthorized':
        return DENIED;
      case 'unsupported':
        return UNSUPPORTED;
      default:
        return FAILED;
    }
  }
  if (result.sessionIds.includes(run.id)) return ON_WATCH;
  return run.date > addDays(today, WATCH_DAYS - 1)
    ? 'Goes to your watch in the week before'
    : 'Open openRun to send it to your watch';
}

export const WatchStatus: FC<{
  state: WatchState;
  session: RunSession;
  today: IsoDate;
  onTurnOn: () => void;
}> = ({ state, session, today, onTurnOn }) => {
  // A past run is never sent, so a status line would only mislead
  if (session.date < today) return null;
  switch (state.kind) {
    case 'idle':
    case 'needsPermission':
    case 'noWatch':
      return null;
    case 'off':
      return (
        <Row
          icon="watch"
          title="Apple Watch sync is off."
          end={
            <Button kind="quiet" onClick={onTurnOn}>
              Turn on
            </Button>
          }
        />
      );
    case 'denied':
      return <Row icon="watch" title={DENIED} />;
    case 'synced': {
      const line = syncedLine(state, session, today);
      return (
        <Row
          icon="watch"
          title={line}
          end={
            line === ON_WATCH && (
              <span className="row-check">
                <Icon name="check" />
              </span>
            )
          }
        />
      );
    }
  }
};
