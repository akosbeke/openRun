import { logFor } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { addDays, localToday, sessionsOn } from '../lib/dates';
import { formatDate } from '../lib/format';
import { sessionBars } from '../lib/session';
import { WorkoutShape } from './WorkoutShape';

function mondayOf(date: IsoDate): IsoDate {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

// Ink tick for a done run, ink strike for a skipped one
function LogMark({ status }: { status: 'done' | 'skipped' }) {
  return (
    <svg
      className="weekstrip-mark"
      viewBox="0 0 12 12"
      width={12}
      height={12}
      role="img"
      aria-label={status}
    >
      <path
        d={status === 'done' ? 'M2 6.5 L5 9.5 L10 2.5' : 'M2 6 L10 6'}
        fill="none"
        stroke="var(--ink)"
        strokeWidth={1.5}
      />
    </svg>
  );
}

export function WeekStrip({
  plan,
  date,
  onPick,
}: {
  plan: Plan;
  date: IsoDate;
  onPick: (date: IsoDate) => void;
}) {
  const monday = mondayOf(date);
  const today = localToday(new Date());
  return (
    <div className="weekstrip" role="group" aria-label="Week">
      {Array.from({ length: 7 }, (_, i) => {
        const day = addDays(monday, i);
        const sessions = sessionsOn(plan, day);
        return (
          <button
            key={day}
            type="button"
            className="weekstrip-day"
            aria-label={formatDate(day, 'long')}
            aria-pressed={day === date}
            aria-current={day === today ? 'date' : undefined}
            onClick={() => onPick(day)}
          >
            <span className="weekstrip-weekday">{formatDate(day, 'weekday').charAt(0)}</span>
            <span className="weekstrip-number">{formatDate(day, 'day')}</span>
            <span className="weekstrip-shapes">
              {sessions.length === 0 ? (
                <span className="weekstrip-empty" />
              ) : (
                sessions.map((s) => (
                  <WorkoutShape key={s.id} bars={sessionBars(s, plan.profile)} size="micro" />
                ))
              )}
            </span>
            {sessions.map((s) => {
              const log = logFor(plan, s.id);
              return log && <LogMark key={s.id} status={log.status} />;
            })}
          </button>
        );
      })}
    </div>
  );
}
