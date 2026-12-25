import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import type {
  ActivityRecord,
  ActivitySession,
  DistanceUnit,
  IsoDate,
  Plan,
  RaceResult,
  RaceSession,
  Reason,
  RunSession,
  RunSummary,
  Session,
  SessionLog,
  StrengthSession,
  TuneUpSession,
} from '@plansays/engine';
import {
  InvalidRequestError,
  STANDARD_DISTANCES,
  distanceMetres,
  linkableRuns,
  logFor,
  plannedId,
  runBestEfforts,
  strengthChecklist,
} from '@plansays/engine';
import { canSetStartTime, startTimeOf } from '@plansays/training';
import type { StartTime, StartTimes } from '@plansays/training';
import { BackLink } from '../components/BackLink';
import { HeatSheet } from '../components/HeatSheet';
import { LinkSheet, runLinkRows } from '../components/LinkSheet';
import type { RunLinkRequest } from '../components/LinkSheet';
import { LogSheet, logStart } from '../components/LogSheet';
import { MoveSheet } from '../components/MoveSheet';
import { RaceResultSheet } from '../components/RaceResultSheet';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { HeroBody, useSessionHero } from '../components/SessionHero';
import type { SessionHero } from '../components/SessionHero';
import { SessionSheet } from '../components/SessionSheet';
import { ShortenSheet } from '../components/ShortenSheet';
import { StartTimeSheet } from '../components/StartTimeSheet';
import { StepList } from '../components/StepList';
import { StrengthBlock } from '../components/StrengthBlock';
import { WatchStatus } from '../components/WatchStatus';
import { Button, IconButton } from '../components/ui/Button';
import { HeroHead, fillProps } from '../components/ui/EffortPanel';
import { Icon } from '../components/ui/Icon';
import { Notice } from '../components/ui/Notice';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { Segmented } from '../components/ui/Segmented';
import { findSession } from '../lib/dates';
import { startTimeText } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { factLine } from '../lib/format';
import type { PendingTreadmill } from '../lib/import/importState';
import type { Propose } from '../lib/planStore';
import { fitnessSourceLines } from '../lib/raceStats';
import { toHash } from '../lib/route';
import { otherReasons, purposeOf } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { unbroken } from '@plansays/text';
import type { Mode, Text } from '@plansays/text';
import type { WatchState } from '../lib/watch/sync';
import type { Go } from '../useHashRoute';

const MODES: readonly Mode[] = ['outdoor', 'treadmill'];

const TextPanel = ({ title, texts }: { title: string; texts: readonly string[] }) =>
  texts.length > 0 && (
    <Panel title={title} label={title}>
      <ul className="workout-texts">
        {texts.map((text, i) => (
          <li key={i}>{unbroken(text)}</li>
        ))}
      </ul>
    </Panel>
  );

// None for a reason in a damaged plan, or one of a later version, that has no words here
function knownReason(reason: Reason, unit: DistanceUnit, text: Text): string[] {
  try {
    return [text.reason(reason, unit)];
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    console.warn('Leaving out a reason this version does not know', e);
    return [];
  }
}

// The reasons the hero does not show already
function Why({ session, hero }: { session: Session; hero: SessionHero }) {
  const unit = useUnit();
  const text = useText();
  const purpose = purposeOf(session);
  const texts = [...(purpose ? [purpose] : []), ...otherReasons(session)]
    .filter((reason) => reason !== hero.reason)
    .flatMap((reason) => knownReason(reason, unit, text));
  return <TextPanel title={text.plan.session.page.why} texts={texts} />;
}

// back: the plan's page
type ReadOnly = { readOnly?: { back: string } | undefined };

// notices: the app-wide warnings, shown under the hero
type Notices = { notices?: ReactNode };

type OnLog = (entry: SessionLog) => void;

// indoor holds the ids of the sessions run on a treadmill; pendingTreadmill the treadmill runs
// the watch recorded that wait for their speeds; runs the stored run records
type Indoor = {
  indoor: readonly string[];
  setTreadmill: (sessionId: string, on: boolean) => void;
  pendingTreadmill: PendingTreadmill[];
  runs: readonly RunSummary[];
};

// counted: runs without their copies; takenRunIds: the runs linked in any plan or waiting for their
// treadmill speeds, with their copies. onLink returns the session's id after the link, as a move to
// the day of the run changes it, and throws the engine's refusal
type Link = {
  counted: readonly RunSummary[];
  takenRunIds: ReadonlySet<string>;
  onLink: (link: RunLinkRequest) => string;
};

// The stored activities, which make a planned one done
type Activities = { activities: readonly ActivityRecord[] };

type Watch = { watch: WatchState; onTurnOn: () => void };

// until: the plan's last day in its chain; startTimes: of the current plan only; onStartTime:
// by planned id; without a time removes it, and throws the engine's refusal
type ChangeProps = {
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  until?: IsoDate;
  propose: Propose;
  startTimes?: StartTimes | undefined;
  onStartTime: (plannedId: string, time?: StartTime) => void;
  go: Go;
};

type PageProps = ChangeProps & ReadOnly & Notices;

// A workout of a past plan or of the follower is read-only: nothing on it can be changed
function Page({
  session,
  ctx,
  hero: { effort, bars, figures, mark, ...head },
  readOnly,
  notices,
  children,
  plan,
  date,
  today,
  until,
  propose,
  startTimes,
  onStartTime,
  go,
}: PageProps & {
  session: Session;
  ctx: DayContext;
  hero: SessionHero;
  children: ReactNode;
}) {
  const text = useText();
  // A sync can put another session on this page while the start time sheet is open
  const [sheet, setSheet] = useState<
    'session' | 'move' | 'shorten' | 'heat' | { startTimeOf: Session }
  >();
  const close = () => setSheet(undefined);
  const movable = session.kind === 'run' || session.kind === 'strength' ? session : undefined;
  const timed = typeof sheet === 'object' ? sheet.startTimeOf : session;
  const time = startTimeOf({ startTimes }, timed);
  return (
    <div className="workout-page columns">
      <div {...fillProps('effort-hero', effort)} data-session={session.id}>
        <PageHeader
          back={
            <BackLink
              className="icon-button"
              href={readOnly?.back ?? toHash({ name: 'today' }, session.date)}
            >
              <Icon name="back" />
            </BackLink>
          }
          sub={factLine(
            text.format.date(session.date, 'long'),
            startTimeText(session, { ...ctx, startTimes }, text),
          )}
          action={
            // Whatever else can change, a start time can be set
            !readOnly &&
            canSetStartTime(plan, session, today) && (
              <IconButton
                icon="more"
                label={text.plan.session.page.more}
                onClick={() => setSheet('session')}
              />
            )
          }
        />
        <HeroHead {...head} icon={mark} page />
        <HeroBody bars={bars} figures={figures} size="hero" />
      </div>
      <div className="workout-body">
        {notices}
        {children}
      </div>
      {sheet === 'session' && (
        <SessionSheet
          plan={plan}
          session={session}
          today={today}
          pendingIds={ctx.pendingIds}
          {...(until !== undefined && { until })}
          onMove={() => setSheet('move')}
          onShorten={() => setSheet('shorten')}
          onHeat={() => setSheet('heat')}
          {...(time !== undefined && { time })}
          onStartTime={() => setSheet({ startTimeOf: session })}
          onClose={close}
        />
      )}
      {sheet === 'move' && movable && (
        <MoveSheet
          plan={plan}
          session={movable}
          today={today}
          pendingIds={ctx.pendingIds}
          {...(until !== undefined && { until })}
          propose={propose}
          onMoved={(id) => go({ name: 'workout', id }, date, { replace: true })}
          onClose={close}
        />
      )}
      {sheet === 'shorten' && session.kind === 'run' && (
        <ShortenSheet
          plan={plan}
          session={session}
          today={today}
          propose={propose}
          onClose={close}
        />
      )}
      {sheet === 'heat' && session.kind === 'run' && (
        <HeatSheet plan={plan} session={session} today={today} propose={propose} onClose={close} />
      )}
      {typeof sheet === 'object' && (
        <StartTimeSheet
          {...(time !== undefined && { time })}
          onSave={(next) => onStartTime(plannedId(timed), next)}
          onClose={close}
        />
      )}
    </div>
  );
}

const TIME_TRIAL_M = 5000;

// In whole seconds, as a typed time is. An indoor distance is the watch's estimate, so no result
// comes from it
function timeTrialTime(run: RunSummary | undefined): number | undefined {
  if (run?.location !== 'outdoor') return undefined;
  const best = runBestEfforts(run, []).find((e) => e.distanceM === TIME_TRIAL_M);
  return best && Math.round(best.timeS);
}

// The distances Update race time offers
const RESULT_DISTANCES_M = STANDARD_DISTANCES.map(distanceMetres);

// A tune-up takes its result from its day on
const takesResult = (distanceM: number, date: IsoDate, today: IsoDate) =>
  today >= date && RESULT_DISTANCES_M.includes(distanceM);

function RunPage({
  run,
  onLog,
  indoor,
  setTreadmill,
  pendingTreadmill,
  runs,
  counted,
  takenRunIds,
  onLink,
  watch,
  onTurnOn,
  ...page
}: PageProps & Indoor & Link & Watch & { run: RunSession; onLog: OnLog }) {
  const unit = useUnit();
  const text = useText();
  const words = text.plan.session;
  const { page: labels } = words;
  const { plan, date, today, propose, readOnly, go } = page;
  const [open, setOpen] = useState<'log' | 'link' | 'result'>();
  const mode: Mode = indoor.includes(run.id) ? 'treadmill' : 'outdoor';
  const pendingIds = pendingTreadmill.map((t) => t.sessionId);
  const pending = pendingTreadmill.find((t) => t.sessionId === run.id);
  const log = logFor(plan, run.id);
  const record = runs.find((r) => r.id === log?.runId);
  const ctx = { plan, today, pendingIds };
  const hero = useSessionHero(run, ctx, record, mode);
  // An open session can be linked before its day, to a run made earlier
  const started = today >= run.date;
  // A treadmill run done before its planned day takes its speeds at once
  const loggable = !readOnly && (started || pending !== undefined);
  const linkable = readOnly || pending ? [] : linkableRuns(plan, run, counted, takenRunIds);
  const trialTimeS = timeTrialTime(record);
  return (
    <Page {...page} session={run} ctx={ctx} hero={hero}>
      {/* Kept on the device that sends the workout to a watch, so not in the web view */}
      {!readOnly && !__SERVED__ && (
        <Segmented
          label={labels.whereYouRun}
          options={MODES.map((value) => ({ value, label: labels.where[value] }))}
          value={mode}
          onChange={(m) => setTreadmill(run.id, m === 'treadmill')}
        />
      )}
      <Panel label={labels.steps}>
        <StepList session={run} mode={mode} />
      </Panel>
      {!readOnly && !log && !pending && (
        <Panel>
          <WatchStatus state={watch} session={run} today={today} onTurnOn={onTurnOn} />
        </Panel>
      )}
      <Why session={run} hero={hero} />
      {(log || loggable || linkable.length > 0) && (
        <Panel>
          {log && (
            <Row
              icon={log.status === 'done' ? 'check' : 'activity'}
              title={words.log(log)}
              ownWords
              end={
                !readOnly &&
                // The engine takes no log before its day, only a link does
                started && (
                  <Button kind="quiet" onClick={() => setOpen('log')}>
                    {labels.editLog}
                  </Button>
                )
              }
            />
          )}
          {!log && loggable && (
            <Row
              icon={pending ? 'sliders' : 'activity'}
              title={pending ? words.addSpeeds : words.logRun}
              ownWords
              onClick={() => setOpen('log')}
            />
          )}
          {linkable.length > 0 && (
            <Row icon="plus" title={words.linkRun} ownWords onClick={() => setOpen('link')} />
          )}
          {record && (
            <Row
              icon="activity"
              title={labels.viewRun}
              ownWords
              href={toHash({ name: 'run', id: record.id }, date)}
            />
          )}
          {!readOnly && started && run.templateId === 'time-trial-5k' && (
            <Row icon="flag" title={labels.addResult} ownWords onClick={() => setOpen('result')} />
          )}
        </Panel>
      )}
      {open === 'log' && (
        <LogSheet
          plan={plan}
          run={run}
          {...logStart(
            mode === 'treadmill',
            pending,
            runs.map((r) => r.id),
          )}
          onLog={onLog}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open === 'link' && (
        <LinkSheet
          title={words.linkRun}
          plan={plan}
          rows={runLinkRows(run, linkable, unit, text)}
          onLink={(link) => {
            const id = onLink(link);
            if (id !== run.id) go({ name: 'workout', id }, date, { replace: true });
          }}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open === 'result' && (
        <RaceTimeSheet
          today={today}
          propose={propose}
          initial={{
            distanceM: TIME_TRIAL_M,
            date: run.date,
            ...(trialTimeS !== undefined && { timeS: trialTimeS }),
          }}
          source="timeTrial"
          onClose={() => setOpen(undefined)}
        />
      )}
    </Page>
  );
}

// onRaceResult: saves the goal race's result, while that race's plan is current; raceResult: the
// result saved
type OnRaceResult = {
  onRaceResult?: ((result: RaceResult) => void) | undefined;
  raceResult?: RaceResult | undefined;
};

// The length is a figure when the title doesn't have it
function withDistance(
  hero: SessionHero,
  race: RaceSession | TuneUpSession,
  unit: DistanceUnit,
  text: Text,
): SessionHero {
  if (text.plan.session.titleHasLength(race, unit)) return hero;
  const last = hero.figures.at(-1) ?? [];
  return {
    ...hero,
    figures: [
      ...hero.figures.slice(0, -1),
      [
        ...last,
        {
          label: text.plan.session.figure.distance,
          value: text.format.distanceParts(race.distanceM, unit),
        },
      ],
    ],
  };
}

function RacePage({
  race,
  onRaceResult,
  raceResult,
  pendingIds,
  ...page
}: PageProps &
  OnRaceResult & { race: RaceSession | TuneUpSession; pendingIds: readonly string[] }) {
  const unit = useUnit();
  const text = useText();
  const words = text.plan.session;
  const { page: labels } = words;
  const { plan, today, propose, readOnly } = page;
  const [open, setOpen] = useState(false);
  const ctx = { plan, today, pendingIds, goalResult: raceResult };
  const hero = withDistance(useSessionHero(race, ctx, undefined), race, unit, text);
  const goalRace = race.kind === 'race';
  const asksResult =
    !readOnly &&
    (goalRace
      ? onRaceResult !== undefined && today >= race.date
      : takesResult(race.distanceM, race.date, today));
  const close = () => setOpen(false);
  return (
    <Page {...page} session={race} ctx={ctx} hero={hero}>
      {goalRace && (
        <TextPanel
          title={words.figure.fitnessToday}
          texts={fitnessSourceLines(plan, today, unit, text, 'ownLine')}
        />
      )}
      <Why session={race} hero={hero} />
      {asksResult && (
        <Panel>
          {goalRace && raceResult ? (
            <Row
              icon="flag"
              title={labels.result(raceResult.timeS)}
              ownWords
              end={
                <Button kind="quiet" onClick={() => setOpen(true)}>
                  {labels.editResult}
                </Button>
              }
            />
          ) : (
            <Row icon="flag" title={labels.addResult} ownWords onClick={() => setOpen(true)} />
          )}
        </Panel>
      )}
      {open && goalRace && onRaceResult && (
        <RaceResultSheet
          distanceM={race.distanceM}
          date={race.date}
          {...(raceResult && { timeS: raceResult.timeS })}
          onSave={onRaceResult}
          onClose={close}
        />
      )}
      {open && !goalRace && (
        <RaceTimeSheet
          today={today}
          propose={propose}
          initial={{ distanceM: race.distanceM, date: race.date }}
          source="tuneUp"
          onClose={close}
        />
      )}
    </Page>
  );
}

function StrengthPage({ session, ...page }: PageProps & { session: StrengthSession }) {
  const { plan, today } = page;
  const ctx = { plan, today, pendingIds: [] };
  const hero = useSessionHero(session, ctx, undefined);
  return (
    <Page {...page} session={session} ctx={ctx} hero={hero}>
      <StrengthBlock items={strengthChecklist(plan, session.id)} />
      <Why session={session} hero={hero} />
    </Page>
  );
}

// An activity is not sent to the Watch and can't be moved or shortened, only given a start time or
// removed
function ActivityPage({
  session,
  activities,
  ...page
}: PageProps & Activities & { session: ActivitySession }) {
  const { plan, today, readOnly, propose, go } = page;
  const ctx = { plan, today, pendingIds: [], activities };
  const hero = useSessionHero(session, ctx, undefined);
  const { change, plan: words } = useText();
  const unit = useUnit();
  return (
    <Page {...page} session={session} ctx={ctx} hero={hero}>
      <Why session={session} hero={hero} />
      {!readOnly && session.date >= today && (
        <Panel>
          <Row
            icon="trash"
            title={change(
              { kind: 'removeActivity', date: session.date, type: session.type },
              { unit, today },
            )}
            ownWords
            sub={words.session.page.removeActivityNote}
            onClick={() =>
              propose(
                { op: 'removeActivity', args: { sessionId: session.id } },
                { afterApply: () => go({ name: 'today' }, session.date, { replace: true }) },
              )
            }
          />
        </Panel>
      )}
    </Page>
  );
}

export const Workout: FC<
  PageProps & Indoor & Link & Activities & Watch & OnRaceResult & { id: string; onLog: OnLog }
> = ({
  id,
  onRaceResult,
  raceResult,
  onLog,
  indoor,
  setTreadmill,
  pendingTreadmill,
  runs,
  counted,
  takenRunIds,
  onLink,
  activities,
  watch,
  onTurnOn,
  ...page
}) => {
  const { plan: words, shared } = useText();
  const { plan, date, readOnly, notices } = page;
  const session = findSession(plan, id);
  switch (session?.kind) {
    case 'run':
      return (
        <RunPage
          {...page}
          run={session}
          onLog={onLog}
          indoor={indoor}
          setTreadmill={setTreadmill}
          pendingTreadmill={pendingTreadmill}
          runs={runs}
          counted={counted}
          takenRunIds={takenRunIds}
          onLink={onLink}
          watch={watch}
          onTurnOn={onTurnOn}
        />
      );
    case 'race':
    case 'tuneUp':
      return (
        <RacePage
          {...page}
          race={session}
          pendingIds={pendingTreadmill.map((t) => t.sessionId)}
          onRaceResult={onRaceResult}
          raceResult={raceResult}
        />
      );
    case 'strength':
      return <StrengthPage {...page} session={session} />;
    case 'activity':
      return <ActivityPage {...page} session={session} activities={activities} />;
    case undefined:
      return (
        <div className="workout">
          {notices}
          <Notice
            text={
              <h1>{readOnly ? words.session.page.notInPastPlan : words.session.page.notInPlan}</h1>
            }
          >
            <BackLink
              className="button button-primary"
              href={readOnly?.back ?? toHash({ name: 'today' }, date)}
              label={readOnly ? shared.back : shared.place.today}
            />
          </Notice>
        </div>
      );
    default: {
      const unknown: never = session;
      throw new Error(`Unknown session kind: ${(unknown as Session).kind}`);
    }
  }
};
