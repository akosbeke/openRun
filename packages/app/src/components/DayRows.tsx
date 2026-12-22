import { useState } from 'react';
import { logFor } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, RunSession, Session, SessionLog } from '@openrun/engine';
import { sessionsOn } from '../lib/dates';
import { mainSession, sessionState } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { capitalized, unbroken } from '../lib/format';
import type { PendingTreadmill } from '../lib/import/importState';
import { toHash } from '../lib/route';
import { sessionRowText } from '../lib/session';
import { useUnit } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import { LogSheet, logStart } from './LogSheet';
import { WatchStatus } from './WatchStatus';
import type { IconName } from './ui/Icon';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

// What the log of a run still asks for
function logRow(run: RunSession, ctx: DayContext): { icon: IconName; title: string } | undefined {
  switch (sessionState(run, ctx)) {
    case 'today':
    case 'missed':
      return { icon: 'activity', title: 'Log run' };
    case 'waiting':
      return { icon: 'sliders', title: 'Add your treadmill speeds' };
    case 'done':
      // Linking can log a run before its day, and the engine takes no edit of that log until then
      return ctx.today >= run.date && logFor(ctx.plan, run.id)?.effort === undefined
        ? { icon: 'feel', title: 'How did it feel?' }
        : undefined;
    default:
      return undefined;
  }
}

function SessionRow({
  session,
  ctx,
  date,
  unit,
}: {
  session: Session;
  ctx: DayContext;
  date: IsoDate;
  unit: DistanceUnit;
}) {
  const { name, size, note } = sessionRowText(session, ctx.plan.request, unit);
  return (
    <Row
      icon={session.kind === 'strength' ? 'strength' : 'activity'}
      title={unbroken(`${name}, ${size}`)}
      {...(note !== undefined && { sub: capitalized(note) })}
      href={toHash({ name: 'workout', id: session.id }, date)}
    />
  );
}

// The rows under the day's panel. plan: the whole plan a log goes into, as ctx holds only the part
// before a follower takes over; indoor: the ids of the sessions run on a treadmill; runIds: the
// stored run records
export function DayRows({
  ctx,
  plan,
  date,
  pendingTreadmill,
  indoor,
  runIds,
  onLog,
  watch,
  onTurnOn,
}: {
  ctx: DayContext;
  plan: Plan;
  date: IsoDate;
  pendingTreadmill: readonly PendingTreadmill[];
  indoor: readonly string[];
  runIds: readonly string[];
  onLog: (entry: SessionLog) => void;
  watch: WatchState;
  onTurnOn: () => void;
}) {
  const unit = useUnit();
  const [logging, setLogging] = useState(false);
  const sessions = sessionsOn(ctx.plan, date);
  const main = mainSession(sessions);
  const run = main?.kind === 'run' ? main : undefined;
  const log = run && logRow(run, ctx);
  return (
    <>
      <Panel>
        {log && <Row {...log} onClick={() => setLogging(true)} />}
        {/* A planned activity is listed with the day's activities */}
        {sessions
          .filter((s) => s !== main && s.kind !== 'activity')
          .map((s) => (
            <SessionRow key={s.id} session={s} ctx={ctx} date={date} unit={unit} />
          ))}
        {run && !logFor(plan, run.id) && sessionState(run, ctx) !== 'waiting' && (
          <WatchStatus state={watch} session={run} today={ctx.today} onTurnOn={onTurnOn} />
        )}
      </Panel>
      {run && logging && (
        <LogSheet
          plan={plan}
          run={run}
          {...logStart(
            indoor.includes(run.id),
            pendingTreadmill.find((t) => t.sessionId === run.id),
            runIds,
          )}
          onLog={onLog}
          onClose={() => setLogging(false)}
        />
      )}
    </>
  );
}
