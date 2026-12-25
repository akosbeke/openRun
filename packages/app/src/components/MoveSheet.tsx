import type { FC } from 'react';
import { moveDays as acceptedDays, inMoveRange } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, StrengthSession } from '@plansays/engine';
import { daysOf } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Row } from './ui/Row';

export type Movable = RunSession | StrengthSession;

// The days a session can move to: the engine's from today on, and none once its own day is over.
// waiting: the treadmill runs waiting for their speeds
export const moveDays = (
  plan: Plan,
  session: Movable,
  today: IsoDate,
  waiting: readonly string[],
  until?: IsoDate,
): IsoDate[] =>
  session.date < today
    ? []
    : acceptedDays(plan, session.id, until, waiting).filter((date) => date >= today);

export const MoveSheet: FC<{
  plan: Plan;
  session: Movable;
  today: IsoDate;
  pendingIds: readonly string[];
  // The plan's last day in its chain, as when a lined-up plan takes over mid-week
  until?: IsoDate;
  propose: Propose;
  onMoved: (newId: string) => void;
  onClose: () => void;
}> = ({ plan, session, today, pendingIds, until, propose, onMoved, onClose }) => {
  const unit = useUnit();
  const text = useText();
  const [error, setError] = useProblem();
  const days = moveDays(plan, session, today, pendingIds, until);
  // The days in its range, also those that are off
  const weeks = plan.weeks
    .map((week) => ({
      week,
      shown: daysOf(week).filter(
        (date) =>
          date >= today &&
          (until === undefined || date <= until) &&
          inMoveRange(plan, session, date),
      ),
    }))
    .filter(({ shown }) => shown.length > 0);

  const move = (toDate: IsoDate) => {
    try {
      const afterApply = (next: Plan) => {
        const moved = next.weeks
          .flatMap((w) => w.sessions)
          .find((s) => s.date === toDate && s.kind === session.kind);
        if (!moved) throw new Error(`The moved ${session.kind} is not on ${toDate}`);
        onMoved(moved.id);
      };
      propose({ op: 'moveSession', args: { sessionId: session.id, toDate } }, { afterApply });
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <SheetForm
      title={text.adjust.sessionOption.move.title}
      onClose={onClose}
      error={error}
      actions={null}
    >
      <div>
        {weeks.map(({ week, shown }) => (
          <section key={week.index}>
            <h3 className="sheet-week-heading">{text.plan.week.title(week.index)}</h3>
            <ul className="rows" aria-label={text.plan.week.days(week.index)}>
              {shown.map((date) => (
                <li key={date}>
                  <Row
                    title={text.format.date(date, 'dayNameShort')}
                    sub={text.adjust.move.day(
                      week.sessions.filter((s) => s.date === date),
                      unit,
                    )}
                    disabled={!days.includes(date)}
                    onClick={() => move(date)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </SheetForm>
  );
};
