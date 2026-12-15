import type { FC } from 'react';

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

export const HealthHistoryCard: FC<
  | { kind: 'ask'; onAsk: () => void }
  | { kind: 'reading'; read?: number; total?: number; at?: string }
  | { kind: 'noneFound' }
  | { kind: 'failed' }
> = (props) => {
  switch (props.kind) {
    case 'ask':
      return (
        <section className="history-card">
          <h2 className="history-card-heading">See your past runs</h2>
          <p className="body">
            openRun reads every run in Apple Health, from any app and as far back as it goes, to
            show your totals and records. Only workouts, distance and heart rate are read, and they
            stay on this phone.
          </p>
          <button type="button" className="history-card-button" onClick={props.onAsk}>
            Read my runs
          </button>
        </section>
      );
    case 'reading': {
      // Counts are absent until the first page is read
      const { total, at } = props;
      const read =
        props.read === undefined || total === undefined ? undefined : Math.min(props.read, total);
      const share = read === undefined || !total ? 0 : Math.round((read / total) * 100);
      return (
        <section className="history-card">
          <div className="history-card-head">
            <span role="status" className="history-card-title">
              Reading your runs from Apple Health
            </span>
            {read !== undefined && (
              <span className="history-card-count">
                {read}/{total}
              </span>
            )}
          </div>
          <div className="history-card-bar">
            <div className="history-card-fill" style={{ width: `${share}%` }} />
          </div>
          <p className="history-card-note">
            {at !== undefined && `Now at ${MONTH.format(new Date(at))}. `}
            Runs fill in as they&apos;re read; you can keep using openRun.
          </p>
        </section>
      );
    }
    case 'noneFound':
      return (
        <p role="status" className="history-card body">
          No runs found in Apple Health. If you didn&apos;t allow openRun to read workouts, turn it
          on in Settings under Health, Data Access &amp; Devices.
        </p>
      );
    case 'failed':
      return (
        <p role="status" className="history-card body">
          Some past runs couldn&apos;t be read. openRun tries again next time you open it.
        </p>
      );
  }
};
