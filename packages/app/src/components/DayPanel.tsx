import type { ActivityRecord, IsoDate, RunSummary, Session } from '@openrun/engine';
import { nextRunAfter, sessionsOn } from '../lib/dates';
import { dayTitle, mainSession, restLine } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { unbroken } from '../lib/format';
import { toHash } from '../lib/route';
import { dayEffort } from '../lib/session';
import { useUnit } from '../lib/unit';
import { ActivityRow } from './ActivityRow';
import { HeroBody, nameAndSize, useSessionHero } from './SessionHero';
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
  const { bars, figures, mark = 'chevron', ...head } = useSessionHero(session, ctx, run);
  return (
    <EffortPanel {...head} icon={mark} href={workoutHref(session, date)} session={session.id}>
      <HeroBody bars={bars} figures={figures} size="panel" />
    </EffortPanel>
  );
}

function NextRun({ ctx, date }: { ctx: DayContext; date: IsoDate }) {
  const unit = useUnit();
  const next = nextRunAfter(ctx.plan, date);
  if (!next) return null;
  return (
    <a {...fillProps('next-run', dayEffort(next, ctx.plan.profile))} href={workoutHref(next, date)}>
      <span className="next-run-text">
        <span className="next-run-day">{dayTitle(next.date, ctx.today)}</span>{' '}
        <span className="next-run-name">
          {unbroken(nameAndSize(next, ctx.plan.request, unit, ', '))}
        </span>
      </span>
      <Icon name="chevron" />
    </a>
  );
}

function Activities({ activities }: { activities: readonly ActivityRecord[] }) {
  if (activities.length === 0) return null;
  return (
    <Panel label="Activities">
      <ul className="past-run-list">
        {activities.map((a) => (
          <ActivityRow key={a.id} activity={a} dated={false} />
        ))}
      </ul>
    </Panel>
  );
}

// run: the record behind the day's run, when its log has one; activities: those of every day
export function DayPanel({
  ctx,
  date,
  run,
  activities = [],
}: {
  ctx: DayContext;
  date: IsoDate;
  run?: RunSummary | undefined;
  activities?: readonly ActivityRecord[];
}) {
  const main = mainSession(sessionsOn(ctx.plan, date));
  const own = <Activities activities={activities.filter((a) => a.date === date)} />;
  return main ? (
    <>
      <SessionPanel ctx={ctx} date={date} session={main} run={run} />
      {own}
    </>
  ) : (
    <>
      <EffortPanel icon="rest" title="Rest" sub={restLine(date, ctx)} />
      {own}
      <NextRun ctx={ctx} date={date} />
    </>
  );
}
