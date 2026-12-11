import type { IsoDate, Plan } from '@openrun/engine';
import { addDays, localToday, sessionsOn } from '../lib/dates';
import { formatDate } from '../lib/format';
import { sessionBars } from '../lib/session';
import { WorkoutShape } from './WorkoutShape';

function mondayOf(date: IsoDate): IsoDate {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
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
          </button>
        );
      })}
    </div>
  );
}
