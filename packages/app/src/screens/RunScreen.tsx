import { useState } from 'react';
import type { ComponentProps } from 'react';
import {
  averagePaceS,
  hrSummary,
  linkableSessions,
  repResults,
  runBestEfforts,
  timeInZones,
  unitSplits,
} from '@plansays/engine';
import type {
  IsoDate,
  PersonalRecords,
  Plan,
  ResolvedZones,
  RunPlanned,
  RunNameId,
  RunSession,
  RunSummary,
  SessionLog,
  TrackPoint,
} from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { BackToActivity } from '../components/BackToActivity';
import { HrChart } from '../components/HrChart';
import { LinkSheet } from '../components/LinkSheet';
import type { OnLink } from '../components/LinkSheet';
import { SheetForm } from '../components/SheetForm';
import { SplitsTable } from '../components/SplitsTable';
import { WorkoutShape } from '../components/WorkoutShape';
import { ZoneBar } from '../components/ZoneBar';
import { Button } from '../components/ui/Button';
import { Figures } from '../components/ui/Figures';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { findSession } from '../lib/dates';
import type { PendingTreadmill } from '../lib/import/importState';
import { toHash } from '../lib/route';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { useRunTrack } from '../lib/useRunTrack';
import type { TrackState } from '../lib/useRunTrack';

function Reps({ planned }: { planned: RunPlanned }) {
  const unit = useUnit();
  const { format, progress } = useText();
  const { reps } = progress.run;
  return (
    <Panel title={reps.heading} label={reps.heading}>
      {/* The roles stay when the styles lay its rows out in two lines, for large text */}
      <table className="table table-dense rep-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">
              {reps.column.rep}
            </th>
            <th scope="col" role="columnheader">
              {reps.column.pace}
            </th>
            <th scope="col" role="columnheader">
              {reps.column.target}
            </th>
            <th scope="col" role="columnheader">
              <span className="visually-hidden">{reps.column.result}</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {repResults(planned).map((rep, i) => (
            <tr key={i} role="row">
              <th scope="row" role="rowheader">
                {reps.name(i + 1)}
              </th>
              <td role="cell">{rep.kph === undefined ? '–' : format.pace(3600 / rep.kph, unit)}</td>
              <td className="table-faint" role="cell">
                {reps.target(rep.band, unit)}
              </td>
              <td role="cell">
                {rep.verdict === 'inBand' && (
                  <span className="row-check">
                    <Icon name="check" size={16} />
                  </span>
                )}
                {rep.verdict !== undefined && reps.verdict[rep.verdict]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function ZonesSection({
  track,
  zones,
  date,
}: {
  track: readonly TrackPoint[];
  zones: ResolvedZones | undefined;
  date: IsoDate;
}) {
  const { zones: words } = useText().progress.run;
  return (
    <Panel title={words.heading} label={words.heading}>
      {zones && <ZoneBar seconds={timeInZones(track, zones.limits)} />}
      <Row title={zones ? words.edit : words.setUp} href={toHash({ name: 'zones' }, date)} />
    </Panel>
  );
}

function BestEfforts({
  run,
  track,
  records,
}: {
  run: RunSummary;
  track: readonly TrackPoint[];
  records: PersonalRecords<RunSummary> | undefined;
}) {
  const { format, progress } = useText();
  const { bestEfforts } = progress.run;
  const efforts = runBestEfforts(run, track, records);
  if (efforts.length === 0) return null;
  return (
    <Panel title={bestEfforts.heading} label={bestEfforts.heading}>
      <ul className="rows">
        {efforts.map(({ distanceM, timeS, record }) => (
          <li key={distanceM}>
            <Row
              title={progress.records.distance(distanceM)}
              {...(record && { sub: bestEfforts.record })}
              value={format.raceTime(timeS)}
            />
          </li>
        ))}
      </ul>
      {run.location === 'indoor' && <p className="activity-note">{bestEfforts.indoorNote}</p>}
    </Panel>
  );
}

// pendingTreadmill: the treadmill runs that wait for their speeds; takenRunIds: the runs linked in
// any plan or waiting for their speeds, with their copies; copies: the ids of this run's recordings, as
// two apps can record one run
type LinkProps = {
  pendingTreadmill: readonly PendingTreadmill[];
  takenRunIds: ReadonlySet<string>;
  copies: ReadonlySet<string>;
  onLink: OnLink;
  onUnlink: (runId: string) => void;
};

type LinkedLog = SessionLog & { readonly runId: string };

const linkedLogs = (plan: Plan | undefined): readonly LinkedLog[] =>
  plan?.log?.filter((l): l is LinkedLog => l.status === 'done' && l.runId !== undefined) ?? [];

function linkedNameId(plan: Plan, log: SessionLog): RunNameId {
  const session = findSession(plan, log.sessionId);
  if (session?.kind !== 'run') throw new Error(`No run ${log.sessionId} for its log`);
  return session.nameId;
}

function UnlinkRun({
  planned,
  attached,
  onUnlink,
}: {
  planned: RunNameId;
  // The log was made by hand, so it stays
  attached: boolean;
  // Throws the engine's refusal
  onUnlink: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { progress, shared } = useText();
  const { unlink } = progress.run;
  const [error, setError] = useProblem();
  const close = () => {
    setOpen(false);
    setError(undefined);
  };
  const confirm = () => {
    try {
      onUnlink();
      close();
    } catch (e) {
      setError(e);
    }
  };
  return (
    <>
      <Panel>
        <Row title={unlink.from(planned)} onClick={() => setOpen(true)} />
      </Panel>
      {open && (
        <SheetForm
          title={unlink.title}
          onClose={close}
          error={error}
          actions={
            <>
              <Button onClick={confirm}>{unlink.confirm}</Button>
              <Button kind="quiet" onClick={close}>
                {shared.cancel}
              </Button>
            </>
          }
        >
          <p className="body">{unbroken(unlink.body(planned, attached))}</p>
        </SheetForm>
      )}
    </>
  );
}

function LinkRun({
  run,
  plan,
  sessions,
  onLink,
}: {
  run: RunSummary;
  plan: Plan;
  sessions: readonly RunSession[];
  onLink: OnLink;
}) {
  const unit = useUnit();
  const text = useText();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Panel>
        <Row title={text.progress.run.link} onClick={() => setOpen(true)} />
      </Panel>
      {open && (
        <LinkSheet
          title={text.progress.run.link}
          plan={plan}
          rows={sessions.map((session) => ({
            session,
            run,
            title: text.runName(session.nameId),
            sub: text.format.date(session.date, 'weekdayShort'),
            value: text.plan.session.size(session, unit),
          }))}
          onLink={onLink}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// Links the run to a planned one, or unlinks it; nothing without one to link to. Each part holds its
// own sheet, which goes with it when the plan changes underneath
function PlannedLink({
  run,
  plan,
  until,
  linked,
  pendingTreadmill,
  takenRunIds,
  onLink,
  onUnlink,
}: Omit<LinkProps, 'copies'> & {
  run: RunSummary;
  plan: Plan;
  until?: IsoDate;
  linked: LinkedLog | undefined;
}) {
  if (linked) {
    return (
      <UnlinkRun
        key={linked.sessionId}
        planned={linkedNameId(plan, linked)}
        attached={linked.runAttached === true}
        onUnlink={() => onUnlink(linked.runId)}
      />
    );
  }
  if (takenRunIds.has(run.id)) return null;
  const waiting = pendingTreadmill.map((t) => t.sessionId);
  const sessions = linkableSessions(plan, run.date, waiting, until);
  if (sessions.length === 0) return null;
  return <LinkRun run={run} plan={plan} sessions={sessions} onLink={onLink} />;
}

// linked: a done log points at the run, and stays done once the run is gone
function DeleteRun({ linked, onDelete }: { linked: boolean; onDelete: () => Promise<void> }) {
  const { progress, shared } = useText();
  const words = progress.run.delete;
  const [open, setOpen] = useState(false);
  const confirm = async () => {
    setOpen(false);
    await onDelete();
  };
  return (
    <div>
      <Button kind="quiet" onClick={() => setOpen(true)}>
        {words.open}
      </Button>
      {open && (
        <SheetForm
          title={words.title}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button onClick={() => void confirm()}>{words.confirm}</Button>
              <Button kind="quiet" onClick={() => setOpen(false)}>
                {shared.cancel}
              </Button>
            </>
          }
        >
          <p className="body">{unbroken(words.body(linked))}</p>
        </SheetForm>
      )}
    </div>
  );
}

export function RunScreen({
  run,
  track,
  zones,
  date,
  plan,
  records,
  deleting = false,
  onDelete,
  copies,
  ...link
}: LinkProps & {
  run: RunSummary;
  track: TrackState;
  zones: ResolvedZones | undefined;
  date: IsoDate;
  plan?: Plan;
  // The plan's last day in its chain, when the plan after it takes over sooner
  until?: IsoDate;
  // Left out while Records is still pending, so no run is called a record too soon
  records?: PersonalRecords<RunSummary>;
  deleting?: boolean;
  // Leaves the page; a change storage refuses is shown by the app-wide notice
  onDelete: () => Promise<void>;
}) {
  const unit = useUnit();
  const text = useText();
  const { run: words } = text.progress;
  const { planned } = run;
  const pace = averagePaceS(run, unit);
  const points = track.kind === 'ready' ? track.track : [];
  const hr = hrSummary(points);
  const logs = linkedLogs(plan);
  const own = logs.find((l) => l.runId === run.id);
  const linked = own ?? logs.find((l) => copies.has(l.runId));
  // The linked log holds the effort the runner last gave; the record keeps the Watch rating
  const effort = linked?.effort ?? run.effort;
  const splits = run.location === 'outdoor' ? unitSplits(points, unit) : [];
  return (
    <div className="activity columns">
      <PageHeader
        back={<BackToActivity date={date} />}
        title={planned ? text.runName(planned.nameId) : text.shared.unplannedRun}
        ownWords
        sub={`${text.format.date(run.date, 'weekdayShort')} · ${words.location[run.location]}`}
      />
      <div className="column">
        <Panel>
          <Figures
            columns={3}
            figures={[
              {
                label: words.figure.distance,
                value: text.format.runDistanceParts(run.distanceM, unit),
              },
              { label: words.figure.time, value: text.format.raceTimeParts(run.movingS) },
              {
                label: words.figure.averagePace,
                value:
                  pace === undefined
                    ? [{ text: '–', num: true }]
                    : text.format.paceWithUnitParts(pace, unit),
              },
              ...(hr
                ? [{ label: words.figure.averageHr, value: text.format.heartRateParts(hr.avg) }]
                : []),
              ...(effort === undefined
                ? []
                : [{ label: words.figure.effort, value: words.effort(effort) }]),
              ...(run.ascentM === undefined
                ? []
                : [
                    { label: words.figure.climb, value: text.format.climbParts(run.ascentM, unit) },
                  ]),
              ...(run.descentM === undefined
                ? []
                : [
                    {
                      label: words.figure.descent,
                      value: text.format.climbParts(run.descentM, unit),
                    },
                  ]),
            ]}
          />
          {planned?.shape && (
            <div className="planned-shape">
              <p className="figure-label">{words.planned}</p>
              <WorkoutShape bars={planned.shape} size="panel" />
            </div>
          )}
        </Panel>
        {planned?.reps.some((r) => r.kph !== undefined) && <Reps planned={planned} />}
        {track.kind === 'unreadable' && (
          <Panel>
            <p className="activity-text">{words.trackUnreadable}</p>
          </Panel>
        )}
        {splits.length > 0 && (
          <Panel title={words.splits.heading} label={words.splits.heading}>
            <SplitsTable splits={splits} />
          </Panel>
        )}
      </div>
      <div className="column">
        <BestEfforts run={run} track={points} records={records} />
        {hr && (
          <Panel title={words.heartRate.heading} label={words.heartRate.heading}>
            <HrChart
              track={points}
              over={run.location === 'outdoor' ? 'distance' : 'time'}
              avg={hr.avg}
              max={hr.max}
            />
          </Panel>
        )}
        {hr && <ZonesSection track={points} zones={zones} date={date} />}
        <Panel>
          <Row title={words.source} value={text.sourceName(run.source)} />
        </Panel>
        {plan && !deleting && <PlannedLink {...link} run={run} plan={plan} linked={linked} />}
        <DeleteRun linked={own !== undefined} onDelete={onDelete} />
      </div>
    </div>
  );
}

type RunRouteProps = Omit<ComponentProps<typeof RunScreen>, 'run' | 'track' | 'deleting'> & {
  run: RunSummary | undefined;
};

export function RunRoute(props: RunRouteProps) {
  // What the page showed when a delete began: the run and its log's effort are gone before the page
  // changes
  const { progress, shared } = useText();
  const [deleting, setDeleting] = useState<RunRouteProps>();
  const { run, ...rest } = deleting ?? props;
  const track = useRunTrack(run);
  const onDelete = async () => {
    setDeleting((d) => d ?? props);
    await props.onDelete();
  };
  if (run === undefined) {
    return (
      <div className="activity">
        <PageHeader back={<BackToActivity date={rest.date} />} title={shared.place.run} />
        <Panel>
          <p className="activity-text">{progress.run.missing}</p>
        </Panel>
      </div>
    );
  }
  return (
    <RunScreen
      {...rest}
      run={run}
      track={track}
      deleting={deleting !== undefined}
      onDelete={onDelete}
    />
  );
}
