import { useState } from 'react';
import type { FC } from 'react';
import { EngineError, InvalidRequestError, PlanInvariantError, logFor } from '@openrun/engine';
import type { IsoDate, Plan, RunSession, StrengthSession } from '@openrun/engine';
import { addDays, weekEnd } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { ENGINE_BUG_MESSAGE, invalidMessage } from '../lib/setup/errors';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Row } from './ui/Row';

type Movable = RunSession | StrengthSession;

// By id, not weekOn: a lead-in week that starts mid-week ends on Sunday, not six days later
function weekOf(plan: Plan, session: Movable): Plan['weeks'][number] {
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === session.id));
  if (!week) throw new Error(`No week holds session ${session.id}`);
  return week;
}

// The days a session can move to. Same range as the engine (week start to Sunday, before the race,
// up to until), not in the past, not a tune-up day, and for a run not a day whose logged run would
// have to swap away
export function moveDays(plan: Plan, session: Movable, today: IsoDate, until?: IsoDate): IsoDate[] {
  const week = weekOf(plan, session);
  const monday = addDays(weekEnd(week), -6);
  const race = week.sessions.find((s) => s.kind === 'race');
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(
    (date) =>
      date !== session.date &&
      !week.sessions.some(
        (s) =>
          s.date === date &&
          (s.kind === 'tuneUp' || (session.kind === 'run' && logFor(plan, s.id) !== undefined)),
      ) &&
      date >= today &&
      date >= week.startDate &&
      (until === undefined || date <= until) &&
      (race === undefined || date < race.date),
  );
}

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
  const [error, setError] = useState<string>();
  const week = weekOf(plan, session);
  const monday = addDays(weekEnd(week), -6);
  const days = moveDays(plan, session, today, until);

  const move = (toDate: IsoDate) => {
    try {
      const name = session.kind === 'run' ? text.runName(session.nameId) : 'strength';
      const body = { op: 'moveSession' as const, args: { sessionId: session.id, toDate } };
      propose(body, `Move ${name} to ${formatDate(toDate, 'dayName')}`, (next) => {
        const moved = next.weeks
          .flatMap((w) => w.sessions)
          .find((s) => s.date === toDate && s.kind === session.kind);
        if (!moved) throw new Error(`The moved ${session.kind} is not on ${toDate}`);
        onMoved(moved.id);
      });
      onClose();
    } catch (e) {
      if (e instanceof InvalidRequestError) setError(invalidMessage(e));
      else if (e instanceof PlanInvariantError) {
        console.error(e);
        setError(ENGINE_BUG_MESSAGE);
      } else if (e instanceof EngineError) setError(e.message);
      else throw e;
    }
  };

  return (
    <SheetForm title="Move to another day" onClose={onClose} error={error} actions={null}>
      <ul className="rows">
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => {
          const names = week.sessions
            .filter((s) => s.date === date)
            .map((s) => text.sessionName(s, unit));
          return (
            <li key={date}>
              <Row
                title={`${formatDate(date, 'dayName')} ${formatDate(date, 'short')}`}
                sub={names.length > 0 ? names.join(', ') : 'Rest'}
                disabled={!days.includes(date)}
                onClick={() => move(date)}
              />
            </li>
          );
        })}
      </ul>
    </SheetForm>
  );
};
