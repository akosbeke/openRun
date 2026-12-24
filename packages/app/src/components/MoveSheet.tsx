import { useLayoutEffect, useRef } from 'react';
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

// The days a session can move to: the engine's from today on, and none once its own day is over
export const moveDays = (
  plan: Plan,
  session: Movable,
  today: IsoDate,
  until?: IsoDate,
): IsoDate[] =>
  session.date < today ? [] : acceptedDays(plan, session.id, until).filter((date) => date >= today);

export const MoveSheet: FC<{
  plan: Plan;
  session: Movable;
  today: IsoDate;
  // The plan's last day in its chain, as when a lined-up plan takes over mid-week
  until?: IsoDate;
  propose: Propose;
  onMoved: (newId: string) => void;
  onClose: () => void;
}> = ({ plan, session, today, until, propose, onMoved, onClose }) => {
  const unit = useUnit();
  const text = useText();
  const [error, setError] = useProblem();
  const days = moveDays(plan, session, today, until);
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

  // Opens at the session's own week, with the week before above it
  const ownWeek = useRef<HTMLElement>(null);
  const isOwn = (i: number) => i > 0 && weeks[i]?.week.sessions.some((s) => s.id === session.id);
  useLayoutEffect(() => {
    const sheet = ownWeek.current?.closest('[role="dialog"]');
    if (!ownWeek.current || !sheet) return;
    // Not scrollIntoView, which can scroll the page too while the sheet still moves in
    sheet.scrollTop +=
      ownWeek.current.getBoundingClientRect().top -
      sheet.getBoundingClientRect().top -
      parseFloat(getComputedStyle(sheet).scrollPaddingTop);
  }, []);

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
        {weeks.map(({ week, shown }, i) => (
          <section key={week.index} ref={isOwn(i) ? ownWeek : undefined}>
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
