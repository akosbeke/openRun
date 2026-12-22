import type { FC } from 'react';
import { localToday } from '../lib/dates';
import { useText } from '../lib/text';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';
import { Panel } from './ui/Panel';

export const HealthHistoryCard: FC<
  | { kind: 'ask'; onAsk: () => void }
  | { kind: 'reading'; read?: number; total?: number; at?: string }
  | { kind: 'noneFound' }
  | { kind: 'failed' }
> = (props) => {
  const words = useText().health.history;
  switch (props.kind) {
    case 'ask':
      return (
        <Panel title={words.ask.title} label={words.ask.title}>
          <p className="activity-text">{words.ask.body}</p>
          <Button onClick={props.onAsk}>{words.ask.action}</Button>
        </Panel>
      );
    case 'reading': {
      // Counts are absent until the first page is read
      const { total, at } = props;
      const read =
        props.read === undefined || total === undefined ? undefined : Math.min(props.read, total);
      const share = read === undefined || !total ? 0 : Math.round((read / total) * 100);
      return (
        <Panel label={words.reading.label}>
          <div className="reading-head">
            <span role="status" className="reading-title">
              {words.reading.status}
            </span>
            {read !== undefined && total !== undefined && (
              <span className="reading-count">{words.reading.count(read, total)}</span>
            )}
          </div>
          <div className="reading-bar">
            <div className="reading-fill" style={{ width: `${share}%` }} />
          </div>
          <p className="activity-note">
            {words.reading.note(at === undefined ? undefined : localToday(new Date(at)))}
          </p>
        </Panel>
      );
    }
    case 'noneFound':
      return <Notice role="status" text={words.noneFound} />;
    case 'failed':
      return <Notice role="status" text={words.failed} />;
  }
};
