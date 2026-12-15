import type { FC } from 'react';
import { WATCH_DAYS } from '@openrun/engine';
import type { IsoDate, RunSession } from '@openrun/engine';
import { addDays } from '../lib/dates';
import type { WatchState } from '../lib/watch/sync';

const DENIED = 'Allow openRun in the Watch app: Apps › Workout › Connected Apps';
export const UNSUPPORTED = "Couldn't reach an Apple Watch. Check that one is paired.";
const FAILED = "Couldn't send to your watch. It will try again when you open openRun.";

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
  if (result.sessionIds.includes(run.id)) return 'On your Apple Watch';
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
      return null;
    case 'off':
      return (
        <p className="body">
          Apple Watch sync is off.{' '}
          <button type="button" className="today-link" onClick={onTurnOn}>
            Turn on
          </button>
        </p>
      );
    case 'denied':
      return <p className="body">{DENIED}</p>;
    case 'synced':
      return <p className="body">{syncedLine(state, session, today)}</p>;
  }
};
