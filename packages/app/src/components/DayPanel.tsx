import { averagePaceS, logFor } from '@openrun/engine';
import type {
  DistanceUnit,
  IsoDate,
  PlanRequest,
  RaceSession,
  RunSession,
  RunSummary,
  Session,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import { nextRunAfter, sessionsOn } from '../lib/dates';
import { averageHr, dayTitle, mainSession, restLine, sessionState } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import {
  SKIP_WORDS,
  capitalized,
  formatAbout,
  formatPaceWithUnit,
  formatRaceRange,
  formatRaceTime,
  formatRunDistance,
} from '../lib/format';
import { toHash } from '../lib/route';
import {
  EFFORT_NAMES,
  STRENGTH_WORDS,
  mainPaceText,
  purposeText,
  sessionRowText,
  shapeBars,
  tuneUpTarget,
} from '../lib/session';
import { useUnit } from '../lib/unit';
import { useRunTrack } from '../lib/useRunTrack';
import { WorkoutShape } from './WorkoutShape';
import { EffortPanel } from './ui/EffortPanel';
import { Figures } from './ui/Figures';
import type { Figure } from './ui/Figures';
import { Icon } from './ui/Icon';

type PanelProps<S> = { ctx: DayContext; date: IsoDate; session: S };

const workoutHref = (session: { id: string }, date: IsoDate) =>
  toHash({ name: 'workout', id: session.id }, date);

// A race the runner gave no name is named after its distance, so the distance is not repeated
function nameAndSize(
  session: Session,
  request: PlanRequest,
  unit: DistanceUnit,
  separator: string,
): string {
  const { name, size } = sessionRowText(session, request, unit);
  const unnamed = session.kind === 'race' && request.kind === 'race' && !request.race.name;
  return unnamed ? name : `${name}${separator}${size}`;
}

function RunPanel({
  ctx,
  date,
  session,
  run,
}: PanelProps<RunSession> & { run?: RunSummary | undefined }) {
  const unit = useUnit();
  const state = sessionState(session, ctx);
  const recorded = state === 'done' ? run : undefined;
  const track = useRunTrack(recorded);
  const { name, size } = sessionRowText(session, ctx.plan.request, unit);
  const href = workoutHref(session, date);
  if (state === 'skipped') {
    const reason = logFor(ctx.plan, session.id)?.skipReason;
    return (
      <EffortPanel
        kicker="Skipped"
        icon="chevron"
        title={`${name}\n${size}`}
        {...(reason !== undefined && { sub: capitalized(SKIP_WORDS[reason]) })}
        href={href}
      />
    );
  }

  const planned = (): Figure[] => {
    const pace = mainPaceText(session, 'outdoor', unit);
    return [
      { label: 'Time', value: formatAbout(session.estimatedDurationS) },
      ...(pace === undefined ? [] : [{ label: 'Pace', value: pace }]),
    ];
  };
  const actual = (done: RunSummary): Figure[] => {
    const pace = averagePaceS(done, unit);
    const hr = track.kind === 'ready' ? averageHr(track.track) : undefined;
    return [
      { label: 'Time', value: formatRaceTime(done.movingS) },
      ...(pace === undefined ? [] : [{ label: 'Pace', value: formatPaceWithUnit(pace, unit) }]),
      ...(hr === undefined ? [] : [{ label: 'Heart rate', value: `${hr} bpm` }]),
    ];
  };
  const purpose = purposeText(session, unit);
  const ran = state === 'done' || state === 'waiting';
  const word = state === 'done' ? 'Done' : 'Recorded';
  return (
    <EffortPanel
      effort={session.effort}
      kicker={ran ? word : EFFORT_NAMES[session.effort]}
      icon={ran ? 'check' : 'chevron'}
      title={`${name}\n${recorded ? formatRunDistance(recorded.distanceM, unit) : size}`}
      {...(purpose !== undefined && { sub: purpose })}
      href={href}
    >
      <WorkoutShape bars={shapeBars(session, ctx.plan.profile)} size="panel" tone="onFill" />
      <Figures figures={recorded ? actual(recorded) : planned()} />
    </EffortPanel>
  );
}

// In two rows, as the three figures don't fit beside each other on a small phone
const RaceFigures = ({ goalTimeS, forecast, targetTimeS }: RaceSession) => (
  <>
    <Figures
      figures={[
        ...(goalTimeS === undefined ? [] : [{ label: 'Goal', value: formatRaceTime(goalTimeS) }]),
        { label: 'Fitness today', value: formatRaceTime(targetTimeS) },
      ]}
    />
    {forecast && (
      <Figures
        figures={[
          { label: 'Estimated finish', value: formatRaceRange(forecast.fastS, forecast.slowS) },
        ]}
      />
    )}
  </>
);

function RacePanel({ ctx, date, session }: PanelProps<RaceSession | TuneUpSession>) {
  const unit = useUnit();
  const goalRace = session.date === ctx.today ? 'Race day' : 'Race';
  return (
    <EffortPanel
      effort={session.effort}
      kicker={session.kind === 'tuneUp' ? 'Tune-up' : goalRace}
      icon="flag"
      title={nameAndSize(session, ctx.plan.request, unit, '\n')}
      href={workoutHref(session, date)}
    >
      {session.kind === 'tuneUp' ? (
        <Figures figures={[{ value: tuneUpTarget(session) }]} />
      ) : (
        <RaceFigures {...session} />
      )}
    </EffortPanel>
  );
}

const StrengthPanel = ({ date, session }: Omit<PanelProps<StrengthSession>, 'ctx'>) => (
  <EffortPanel
    kicker="Strength"
    icon="chevron"
    title={capitalized(STRENGTH_WORDS[session.type])}
    sub={`${session.minutes} min, ${session.intensity}`}
    href={workoutHref(session, date)}
  />
);

function NextRun({ ctx, date }: { ctx: DayContext; date: IsoDate }) {
  const unit = useUnit();
  const next = nextRunAfter(ctx.plan, date);
  if (!next) return null;
  return (
    <a
      className="next-run on-fill"
      style={{ background: `var(--fill-${next.effort})` }}
      href={workoutHref(next, date)}
    >
      <span className="next-run-text">
        <span className="next-run-day">{dayTitle(next.date, ctx.today)}</span>{' '}
        <span className="next-run-name">{nameAndSize(next, ctx.plan.request, unit, ', ')}</span>
      </span>
      <Icon name="chevron" />
    </a>
  );
}

// run: the record behind the day's run, when its log has one
export function DayPanel({
  ctx,
  date,
  run,
}: {
  ctx: DayContext;
  date: IsoDate;
  run?: RunSummary | undefined;
}) {
  const main = mainSession(sessionsOn(ctx.plan, date));
  switch (main?.kind) {
    case 'run':
      return <RunPanel ctx={ctx} date={date} session={main} run={run} />;
    case 'race':
    case 'tuneUp':
      return <RacePanel ctx={ctx} date={date} session={main} />;
    case 'strength':
      return <StrengthPanel date={date} session={main} />;
    case undefined:
      return (
        <>
          <EffortPanel icon="rest" title="Rest" sub={restLine(date, ctx)} />
          <NextRun ctx={ctx} date={date} />
        </>
      );
  }
}
