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
  const { format } = useText();
  switch (props.kind) {
    case 'ask':
      return (
        <Panel title="See your past runs" label="See your past runs">
          <p className="activity-text">
            openRun reads every run in Apple Health, from any app and as far back as it goes, to
            show your totals and records. Only workouts, distance and heart rate are read, and they
            stay on this phone.
          </p>
          <Button onClick={props.onAsk}>Read my runs</Button>
        </Panel>
      );
    case 'reading': {
      // Counts are absent until the first page is read
      const { total, at } = props;
      const read =
        props.read === undefined || total === undefined ? undefined : Math.min(props.read, total);
      const share = read === undefined || !total ? 0 : Math.round((read / total) * 100);
      return (
        <Panel label="Reading your runs">
          <div className="reading-head">
            <span role="status" className="reading-title">
              Reading your runs from Apple Health
            </span>
            {read !== undefined && (
              <span className="reading-count">
                {read}/{total}
              </span>
            )}
          </div>
          <div className="reading-bar">
            <div className="reading-fill" style={{ width: `${share}%` }} />
          </div>
          <p className="activity-note">
            {at !== undefined && `Now at ${format.date(localToday(new Date(at)), 'monthYear')}. `}
            Runs fill in as they&apos;re read; you can keep using openRun.
          </p>
        </Panel>
      );
    }
    case 'noneFound':
      return (
        <Notice
          role="status"
          text="No runs found in Apple Health. If you didn't allow openRun to read workouts, turn it on in Settings under Health, Data Access & Devices."
        />
      );
    case 'failed':
      return (
        <Notice
          role="status"
          text="Some past runs couldn't be read. openRun tries again next time you open it."
        />
      );
  }
};
