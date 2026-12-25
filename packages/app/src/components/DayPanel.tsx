import type { ReactNode } from 'react';
import type {
  ActivityRecord,
  ActivitySession,
  IsoDate,
  RunSummary,
  Session,
} from '@plansays/engine';
import { nextRunAfter, sessionsOn } from '../lib/dates';
import {
  dayTitle,
  mainSession,
  planSays,
  restLine,
  sessionState,
  startTimeText,
} from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { factLine } from '../lib/format';
import { toHash } from '../lib/route';
import { dayEffort } from '../lib/session';
import { nameClass } from '../lib/ownWords';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { ActivityGlyph, ActivityRow } from './ActivityRow';
import { HeroBody, useSessionHero } from './SessionHero';
import { EffortPanel, fillProps } from './ui/EffortPanel';
import { Icon } from './ui/Icon';
import { Panel } from './ui/Panel';

const workoutHref = (session: { id: string }, date: IsoDate) =>
  toHash({ name: 'workout', id: session.id }, date);

function SessionPanel({
  ctx,
  date,
  session,
  run,
}: {
  ctx: DayContext;
  date: IsoDate;
  session: Session;
  run: RunSummary | undefined;
}) {
  const text = useText();
  const { bars, figures, mark = 'chevron', kicker, ...head } = useSessionHero(session, ctx, run);
  return (
    <EffortPanel
      {...head}
      kicker={factLine(planSays(session, ctx, text) ?? kicker, startTimeText(session, ctx, text))}
      icon={mark}
      href={workoutHref(session, date)}
      session={session.id}
    >
      <HeroBody bars={bars} figures={figures} size="panel" />
    </EffortPanel>
  );
}

function NextRun({ ctx, date }: { ctx: DayContext; date: IsoDate }) {
  const unit = useUnit();
  const text = useText();
  const next = nextRunAfter(ctx.plan, date);
  if (!next) return null;
  return (
    <a {...fillProps('next-run', dayEffort(next, ctx.plan.profile))} href={workoutHref(next, date)}>
      <span className="next-run-text">
        <span className="next-run-day">
          {factLine(dayTitle(next.date, ctx.today, text), startTimeText(next, ctx, text))}
        </span>{' '}
        <span className={nameClass('next-run-name', next)}>
          {text.plan.session.nameAndSize(next, unit, { unbroken: true })}
        </span>
      </span>
      <Icon name="chevron" />
    </a>
  );
}

// A planned activity under the day's run, linking to its page
function PlannedRow({ ctx, session }: { ctx: DayContext; session: ActivitySession }) {
  const unit = useUnit();
  const text = useText();
  const state = sessionState(session, ctx);
  const done = state === 'done';
  const note = factLine(
    text.plan.session.activityNote(state, session.effort),
    startTimeText(session, ctx, text),
  );
  return (
    <li>
      <a
        className="past-run-row activity-row planned-row"
        href={workoutHref(session, session.date)}
      >
        <span className="activity-glyph">
          <ActivityGlyph type={session.type} />
        </span>
        <span className="past-run-main">
          <span className={nameClass('past-run-name', session)}>
            {text.sessionName(session, unit)}
          </span>{' '}
          {note !== undefined && <span className="past-run-date">{note}</span>}
        </span>{' '}
        <span className="past-run-stats">
          <span className="past-run-distance">{text.plan.session.size(session, unit)}</span>
        </span>
        <span className={done ? 'plan-day-mark plan-day-done' : 'plan-day-mark'}>
          <Icon name={done ? 'check' : 'chevron'} size={18} />
        </span>
      </a>
    </li>
  );
}

function Activities({
  ctx,
  planned,
  logged,
}: {
  ctx: DayContext;
  planned: readonly ActivitySession[];
  logged: readonly ActivityRecord[];
}) {
  const { activities } = useText().plan.today;
  if (planned.length === 0 && logged.length === 0) return null;
  return (
    <Panel label={activities}>
      <ul className="past-run-list">
        {planned.map((s) => (
          <PlannedRow key={s.id} ctx={ctx} session={s} />
        ))}
        {logged.map((a) => (
          <ActivityRow key={a.id} activity={a} dated={false} />
        ))}
      </ul>
    </Panel>
  );
}

// run: the record behind the day's run, when its log has one; add: what lets the runner plan an
// activity on the day
export function DayPanel({
  ctx,
  date,
  run,
  add,
}: {
  ctx: DayContext;
  date: IsoDate;
  run?: RunSummary | undefined;
  add?: ReactNode;
}) {
  const text = useText();
  const sessions = sessionsOn(ctx.plan, date);
  const main = mainSession(sessions);
  const own = (
    <Activities
      ctx={ctx}
      planned={sessions.filter((s): s is ActivitySession => s !== main && s.kind === 'activity')}
      logged={(ctx.activities ?? []).filter((a) => a.date === date)}
    />
  );
  // A day of a planned activity alone is no running day either, so the next run shows under it
  const next = (!main || main.kind === 'activity') && <NextRun ctx={ctx} date={date} />;
  return (
    <>
      {main ? (
        <SessionPanel ctx={ctx} date={date} session={main} run={run} />
      ) : (
        <EffortPanel
          kicker={date === ctx.today ? text.plan.session.planSays.rest : undefined}
          icon="rest"
          title={text.plan.rest.title}
          ownWords
          sub={restLine(date, ctx, text)}
        />
      )}
      {own}
      {add}
      {next}
    </>
  );
}
