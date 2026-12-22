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
  RunSession,
  RunSummary,
  Session,
  SessionLog,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import {
  isAppleSource,
  linkableRuns,
  logFor,
  runBestEfforts,
  shortenLimits,
  strengthChecklist,
} from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { HeatSheet } from '../components/HeatSheet';
import { LinkSheet } from '../components/LinkSheet';
import type { RunLinkRequest } from '../components/LinkSheet';
import { LogSheet, logStart } from '../components/LogSheet';
import { MoveSheet, moveDays } from '../components/MoveSheet';
import { RaceResultSheet } from '../components/RaceResultSheet';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { HeroBody, useSessionHero } from '../components/SessionHero';
import type { SessionHero } from '../components/SessionHero';
import { SessionSheet, heatOff } from '../components/SessionSheet';
import { ShortenSheet } from '../components/ShortenSheet';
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
import type { PendingTreadmill } from '../lib/import/importState';
import {
  activityLabel,
  capitalized,
  formatDate,
  formatDistance,
  formatLog,
  formatRaceTime,
  formatRunDistance,
} from '../lib/format';
import type { Propose } from '../lib/planStore';
import { fitnessSourceLines } from '../lib/raceStats';
import { toHash } from '../lib/route';
import { purposeText, whyTexts } from '../lib/session';
import type { Mode } from '../lib/session';
import { useUnit } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import type { Go } from '../useHashRoute';
import { MAIN } from './setup/steps/FitnessStep';

const MODES: { value: Mode; label: string }[] = [
  { value: 'outdoor', label: 'Outdoor' },
  { value: 'treadmill', label: 'Treadmill' },
];

const TextPanel = ({ title, texts }: { title: string; texts: readonly string[] }) =>
  texts.length > 0 && (
    <Panel title={title} label={title}>
      <ul className="workout-texts">
        {texts.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </Panel>
  );

// The reasons the hero does not show already
function Why({ session, hero }: { session: Session; hero: SessionHero }) {
  const unit = useUnit();
  const texts = [purposeText(session, unit), ...whyTexts(session, unit)]
    .filter((text) => text !== undefined)
    .filter((text) => text !== hero.sub);
  return <TextPanel title="Why this session" texts={texts} />;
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

// until: the plan's last day in its chain
type MoveProps = {
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  until?: IsoDate;
  propose: Propose;
  go: Go;
};

type PageProps = MoveProps & ReadOnly & Notices;

// A move changes the session id, which would orphan its log
const canMove = (session: RunSession | StrengthSession, { plan, today, until }: MoveProps) =>
  session.date >= today &&
  logFor(plan, session.id) === undefined &&
  moveDays(plan, session, today, until).length > 0;

const canChange = (session: RunSession | StrengthSession, move: MoveProps) =>
  canMove(session, move) ||
  (session.kind === 'run' &&
    (shortenLimits(move.plan, session.id, move.today) !== undefined ||
      heatOff(move.plan, session, move.today) === undefined));

// A workout of a past plan or of the follower is read-only: nothing on it can be changed
function Page({
  session,
  hero: { effort, bars, figures, mark, ...head },
  readOnly,
  notices,
  children,
  ...move
}: PageProps & { session: Session; hero: SessionHero; children: ReactNode }) {
  const { plan, date, today, until, propose, go } = move;
  const [sheet, setSheet] = useState<'session' | 'move' | 'shorten' | 'heat'>();
  const close = () => setSheet(undefined);
  const movable = session.kind === 'run' || session.kind === 'strength' ? session : undefined;
  return (
    <div className="workout-page">
      <div {...fillProps('effort-hero', effort)} data-session={session.id}>
        <PageHeader
          back={
            <BackLink
              className="icon-button"
              href={readOnly?.back ?? toHash({ name: 'today' }, session.date)}
              label="Back"
            >
              <Icon name="back" />
            </BackLink>
          }
          sub={formatDate(session.date, 'long')}
          action={
            !readOnly &&
            movable &&
            canChange(movable, move) && (
              <IconButton icon="more" label="More" onClick={() => setSheet('session')} />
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
      {sheet === 'session' && movable && (
        <SessionSheet
          plan={plan}
          session={movable}
          today={today}
          {...(until !== undefined && { until })}
          onMove={() => setSheet('move')}
          onShorten={() => setSheet('shorten')}
          onHeat={() => setSheet('heat')}
          onClose={close}
        />
      )}
      {sheet === 'move' && movable && (
        <MoveSheet
          plan={plan}
          session={movable}
          today={today}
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

const LINK = 'Link a run';

// Apple's own app is left out, as in the runs list
const runDetails = ({ movingS, source }: RunSummary): string =>
  `${formatRaceTime(movingS)}${isAppleSource(source.bundleId) ? '' : ` · ${source.app}`}`;

// The distances Update race time offers
const RESULT_DISTANCES_M = MAIN.map((o) => o.distanceM);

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
  const { plan, date, today, propose, readOnly, go } = page;
  const [open, setOpen] = useState<'log' | 'link' | 'result'>();
  const mode: Mode = indoor.includes(run.id) ? 'treadmill' : 'outdoor';
  const pendingIds = pendingTreadmill.map((t) => t.sessionId);
  const pending = pendingTreadmill.find((t) => t.sessionId === run.id);
  const log = logFor(plan, run.id);
  const record = runs.find((r) => r.id === log?.runId);
  const hero = useSessionHero(run, { plan, today, pendingIds }, record, mode);
  // An open session can be linked before its day, to a run made earlier in the week
  const started = today >= run.date;
  const linkable = readOnly || pending ? [] : linkableRuns(plan, run, counted, [...takenRunIds]);
  const trialTimeS = timeTrialTime(record);
  return (
    <Page {...page} session={run} hero={hero}>
      {!readOnly && (
        <Segmented
          label="Where you run"
          options={MODES}
          value={mode}
          onChange={(m) => setTreadmill(run.id, m === 'treadmill')}
        />
      )}
      <Panel label="Steps">
        <StepList session={run} mode={mode} />
      </Panel>
      {!readOnly && !log && !pending && (
        <Panel>
          <WatchStatus state={watch} session={run} today={today} onTurnOn={onTurnOn} />
        </Panel>
      )}
      <Why session={run} hero={hero} />
      {(log || (started && !readOnly) || linkable.length > 0) && (
        <Panel>
          {log && (
            <Row
              icon={log.status === 'done' ? 'check' : 'activity'}
              title={formatLog(log)}
              end={
                !readOnly &&
                // The engine takes no log before its day, only a link does
                started && (
                  <Button kind="quiet" onClick={() => setOpen('log')}>
                    Edit
                  </Button>
                )
              }
            />
          )}
          {!log && !readOnly && started && (
            <Row
              icon={pending ? 'sliders' : 'activity'}
              title={pending ? 'Add your treadmill speeds' : 'Log run'}
              onClick={() => setOpen('log')}
            />
          )}
          {linkable.length > 0 && <Row icon="plus" title={LINK} onClick={() => setOpen('link')} />}
          {record && (
            <Row
              icon="activity"
              title="View run"
              href={toHash({ name: 'run', id: record.id }, date)}
            />
          )}
          {!readOnly && started && run.templateId === 'time-trial-5k' && (
            <Row icon="flag" title="Add your result" onClick={() => setOpen('result')} />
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
          title={LINK}
          plan={plan}
          rows={linkable.map((r) => ({
            session: run,
            run: r,
            title: `${formatDate(r.date, 'weekday')} ${formatDate(r.date, 'short')}`,
            sub: runDetails(r),
            value: formatRunDistance(r.distanceM, unit),
          }))}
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

// The title can name a race by its distance alone, such as Marathon, so its length is a figure then
function withDistance(hero: SessionHero, metres: number, unit: DistanceUnit): SessionHero {
  const distance = formatDistance(metres, unit);
  if (hero.title.includes(distance)) return hero;
  const last = hero.figures.at(-1) ?? [];
  return {
    ...hero,
    figures: [...hero.figures.slice(0, -1), [...last, { label: 'Distance', value: distance }]],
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
  const { plan, today, propose, readOnly } = page;
  const [open, setOpen] = useState(false);
  const ctx = { plan, today, pendingIds, goalResult: raceResult };
  const hero = withDistance(useSessionHero(race, ctx, undefined), race.distanceM, unit);
  const goalRace = race.kind === 'race';
  const asksResult =
    !readOnly &&
    (goalRace
      ? onRaceResult !== undefined && today >= race.date
      : takesResult(race.distanceM, race.date, today));
  const close = () => setOpen(false);
  return (
    <Page {...page} session={race} hero={hero}>
      {goalRace && (
        <TextPanel
          title="Fitness today"
          texts={fitnessSourceLines(plan, today, unit).map(capitalized)}
        />
      )}
      <Why session={race} hero={hero} />
      {asksResult && (
        <Panel>
          {goalRace && raceResult ? (
            <Row
              icon="flag"
              title={`Your result: ${formatRaceTime(raceResult.timeS)}`}
              end={
                <Button kind="quiet" onClick={() => setOpen(true)}>
                  Edit result
                </Button>
              }
            />
          ) : (
            <Row icon="flag" title="Add your result" onClick={() => setOpen(true)} />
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
  const hero = useSessionHero(session, { plan, today, pendingIds: [] }, undefined);
  return (
    <Page {...page} session={session} hero={hero}>
      <StrengthBlock items={strengthChecklist(plan, session.id)} />
      <Why session={session} hero={hero} />
    </Page>
  );
}

// An activity is not sent to the Watch and can't be moved or shortened, only removed
function ActivityPage({
  session,
  activities,
  ...page
}: PageProps & Activities & { session: ActivitySession }) {
  const { plan, today, readOnly, propose, go } = page;
  const hero = useSessionHero(session, { plan, today, pendingIds: [], activities }, undefined);
  const remove = activityLabel('Remove', session.type);
  return (
    <Page {...page} session={session} hero={hero}>
      <Why session={session} hero={hero} />
      {!readOnly && session.date >= today && (
        <Panel>
          <Row
            icon="trash"
            title={remove}
            sub="Runs moved for it stay where they are"
            onClick={() =>
              propose({ op: 'removeActivity', args: { sessionId: session.id } }, remove, () =>
                go({ name: 'today' }, session.date, { replace: true }),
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
              <h1>
                {readOnly
                  ? 'This session is not in this plan.'
                  : 'This session is not in the current plan.'}
              </h1>
            }
          >
            <BackLink
              className="button button-primary"
              href={readOnly?.back ?? toHash({ name: 'today' }, date)}
              label={readOnly ? 'Back' : 'Today'}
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
