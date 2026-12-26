import { useState } from 'react';
import { linkableRuns, logFor } from '@plansays/engine';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RunSession,
  RunSummary,
  Session,
  SessionLog,
} from '@plansays/engine';
import type { Text } from '@plansays/text';
import { sessionsOn } from '../lib/dates';
import { mainSession, sessionState, startTimeText } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { factLine } from '../lib/format';
import type { PendingTreadmill } from '../lib/import/importState';
import { toHash } from '../lib/route';
import { typedName } from '../lib/ownWords';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import { CalendarStopped } from './CalendarStopped';
import { GarminStopped } from './GarminStopped';
import { LinkSheet, runDetails, runLinkRows } from './LinkSheet';
import type { OnLink } from './LinkSheet';
import { LogSheet, logStart } from './LogSheet';
import { WatchStatus } from './WatchStatus';
import type { IconName } from './ui/Icon';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

// What the log of a run still asks for
function logRow(
  run: RunSession,
  ctx: DayContext,
  { plan: { session: words } }: Text,
): { icon: IconName; title: string } | undefined {
  switch (sessionState(run, ctx)) {
    case 'today':
    case 'missed':
      return { icon: 'activity', title: words.logRun };
    case 'waiting':
      return { icon: 'sliders', title: words.addSpeeds };
    case 'done':
      // Linking can log a run before its day, and the engine takes no edit of that log until then
      return ctx.today >= run.date && logFor(ctx.plan, run.id)?.effort === undefined
        ? { icon: 'feel', title: words.howDidItFeel }
        : undefined;
    default:
      return undefined;
  }
}

function SessionRow({
  ctx,
  session,
  date,
  unit,
}: {
  ctx: DayContext;
  session: Session;
  date: IsoDate;
  unit: DistanceUnit;
}) {
  const text = useText();
  const words = text.plan.session;
  const sub = factLine(words.note(session), startTimeText(session, ctx, text));
  return (
    <Row
      icon={session.kind === 'strength' ? 'strength' : 'activity'}
      title={words.nameAndSize(session, unit)}
      ownWords={!typedName(session)}
      {...(sub !== undefined && { sub })}
      href={toHash({ name: 'workout', id: session.id }, date)}
    />
  );
}

// The rows under the day's panel. plan: the whole plan a log goes into, as ctx holds only the part
// before a follower takes over; indoor: the ids of the sessions run on a treadmill; runIds: the
// stored run records; counted: those records without their copies; takenRunIds: the ones that can't be
// linked; calendarStopped: the switch is on, but the calendar isn't updated; garminStopped: connected, but
// the runs don't reach the watch until the runner does something
export function DayRows({
  ctx,
  plan,
  date,
  pendingTreadmill,
  indoor,
  runIds,
  onLog,
  counted,
  takenRunIds,
  onLink,
  watch,
  onTurnOn,
  calendarStopped,
  garminStopped,
}: {
  ctx: DayContext;
  plan: Plan;
  date: IsoDate;
  pendingTreadmill: readonly PendingTreadmill[];
  indoor: readonly string[];
  runIds: readonly string[];
  onLog: (entry: SessionLog) => void;
  counted: readonly RunSummary[];
  takenRunIds: ReadonlySet<string>;
  onLink: OnLink;
  watch: WatchState;
  onTurnOn: () => void;
  calendarStopped: boolean;
  garminStopped: boolean;
}) {
  const unit = useUnit();
  const text = useText();
  const [open, setOpen] = useState<'log' | 'link'>();
  const close = () => setOpen(undefined);
  const sessions = sessionsOn(ctx.plan, date);
  const main = mainSession(sessions);
  const run = main?.kind === 'run' ? main : undefined;
  const log = run && logRow(run, ctx, text);
  const waiting = run !== undefined && sessionState(run, ctx) === 'waiting';
  // A run of another day would move the session, so only the workout page offers it
  const linkable =
    run && !waiting
      ? linkableRuns(plan, run, counted, takenRunIds).filter((r) => r.date === date)
      : [];
  const [first] = linkable;
  return (
    <>
      <Panel>
        {log && <Row {...log} onClick={() => setOpen('log')} />}
        {first && (
          <Row
            icon="plus"
            title={text.plan.session.linkRun}
            ownWords
            sub={
              linkable.length > 1
                ? text.plan.session.runsOnDay(linkable.length)
                : `${text.format.runDistance(first.distanceM, unit)} · ${runDetails(first, text)}`
            }
            onClick={() => setOpen('link')}
          />
        )}
        {/* A planned activity is listed with the day's activities */}
        {sessions
          .filter((s) => s !== main && s.kind !== 'activity')
          .map((s) => (
            <SessionRow key={s.id} ctx={ctx} session={s} date={date} unit={unit} />
          ))}
        {run && !waiting && !logFor(plan, run.id) && (
          <WatchStatus state={watch} session={run} today={ctx.today} onTurnOn={onTurnOn} />
        )}
        {calendarStopped && <CalendarStopped date={date} />}
        {garminStopped && <GarminStopped date={date} />}
      </Panel>
      {run && open === 'log' && (
        <LogSheet
          plan={plan}
          run={run}
          {...logStart(
            indoor.includes(run.id),
            pendingTreadmill.find((t) => t.sessionId === run.id),
            runIds,
          )}
          onLog={onLog}
          onClose={close}
        />
      )}
      {run && open === 'link' && (
        <LinkSheet
          title={text.plan.session.linkRun}
          plan={plan}
          rows={runLinkRows(run, linkable, unit, text)}
          onLink={onLink}
          onClose={close}
        />
      )}
    </>
  );
}
