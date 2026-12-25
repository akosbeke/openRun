import type { FC } from 'react';
import { WATCH_DAYS } from '@plansays/engine';
import type { IsoDate, RunSession } from '@plansays/engine';
import type { WatchRunStatus } from '@plansays/text';
import { addDays } from '../lib/dates';
import { useText } from '../lib/text';
import type { WatchState } from '../lib/watch/sync';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';
import { Row } from './ui/Row';

type Synced = Extract<WatchState, { kind: 'synced' }>;

function syncedStatus({ result }: Synced, run: RunSession, today: IsoDate): WatchRunStatus {
  if ('error' in result) return result.error;
  if (result.sessionIds.includes(run.id)) return 'sent';
  if (result.missing?.includes(run.id)) return 'failed';
  return run.date > addDays(today, WATCH_DAYS - 1) ? 'weekBefore' : 'notSent';
}

export const WatchStatus: FC<{
  state: WatchState;
  session: RunSession;
  today: IsoDate;
  onTurnOn: () => void;
}> = ({ state, session, today, onTurnOn }) => {
  const { watch } = useText();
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
          title={watch.run.off}
          ownWords
          end={
            <Button kind="quiet" onClick={onTurnOn}>
              {watch.turnOn}
            </Button>
          }
        />
      );
    case 'denied':
      return <Row icon="watch" title={watch.run.notAuthorized} />;
    case 'synced': {
      const status = syncedStatus(state, session, today);
      return (
        <Row
          icon="watch"
          title={watch.run[status]}
          end={
            status === 'sent' && (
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
