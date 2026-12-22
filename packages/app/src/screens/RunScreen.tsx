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
} from '@openrun/engine';
import type {
  IsoDate,
  PersonalRecords,
  Plan,
  RepResult,
  ResolvedZones,
  RunPlanned,
  RunNameId,
  RunSession,
  RunSummary,
  SessionLog,
  TrackPoint,
} from '@openrun/engine';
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
import { recordName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { sessionSize } from '../lib/session';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { useRunTrack } from '../lib/useRunTrack';
import type { TrackState } from '../lib/useRunTrack';

const TRACK_UNREADABLE = "This run's details couldn't be read.";

const VERDICT_TEXT: Record<NonNullable<RepResult['verdict']>, string> = {
  inBand: 'in range',
  fast: 'fast',
  slow: 'slow',
};

function Reps({ planned }: { planned: RunPlanned }) {
  const unit = useUnit();
  const { format } = useText();
  const paceOf = (kph: number) => format.pace(3600 / kph, unit);
  return (
    <Panel title="Plan vs actual" label="Plan vs actual">
      {/* The roles stay when the styles lay its rows out in two lines, for large text */}
      <table className="table table-dense rep-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">
              Rep
            </th>
            <th scope="col" role="columnheader">
              Pace
            </th>
            <th scope="col" role="columnheader">
              Target
            </th>
            <th scope="col" role="columnheader">
              <span className="visually-hidden">Result</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {repResults(planned).map((rep, i) => (
            <tr key={i} role="row">
              <th scope="row" role="rowheader">
                Rep {i + 1}
              </th>
              <td role="cell">{rep.kph === undefined ? '–' : paceOf(rep.kph)}</td>
              <td className="table-faint" role="cell">
                {paceOf(rep.band.maxKph)}–{paceOf(rep.band.minKph)}
              </td>
              <td role="cell">
                {rep.verdict === 'inBand' && (
                  <span className="row-check">
                    <Icon name="check" size={16} />
                  </span>
                )}
                {rep.verdict !== undefined && VERDICT_TEXT[rep.verdict]}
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
  return (
    <Panel title="Heart rate zones" label="Heart rate zones">
      {zones && <ZoneBar seconds={timeInZones(track, zones.limits)} />}
      <Row
        title={zones ? 'Edit zones' : 'Set your max heart rate'}
        href={toHash({ name: 'zones' }, date)}
      />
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
  const text = useText();
  const efforts = runBestEfforts(run, track, records);
  if (efforts.length === 0) return null;
  return (
    <Panel title="Best efforts" label="Best efforts">
      <ul className="rows">
        {efforts.map(({ distanceM, timeS, record }) => (
          <li key={distanceM}>
            <Row
              title={recordName(distanceM, text)}
              {...(record && { sub: 'Your record' })}
              value={text.format.raceTime(timeS)}
            />
          </li>
        ))}
      </ul>
      {run.location === 'indoor' && (
        <p className="activity-note">
          From your watch&apos;s distance, so these don&apos;t count as records.
        </p>
      )}
    </Panel>
  );
}

// pendingTreadmill: the treadmill runs that wait for their speeds; takenRunIds: the runs linked in
// any plan or waiting for their speeds, with their copies
type LinkProps = {
  pendingTreadmill: readonly PendingTreadmill[];
  takenRunIds: ReadonlySet<string>;
  onLink: OnLink;
  onUnlink: (runId: string) => void;
};

const linkedLog = (run: RunSummary, plan: Plan | undefined) =>
  plan?.log?.find((l) => l.status === 'done' && l.runId === run.id);

function linkedNameId(plan: Plan, log: SessionLog): RunNameId {
  const session = findSession(plan, log.sessionId);
  if (session?.kind !== 'run') throw new Error(`No run ${log.sessionId} for its log`);
  return session.nameId;
}

const LINK = 'Link to a planned run';

function UnlinkRun({
  name,
  attached,
  onUnlink,
}: {
  name: string;
  // The log was made by hand, so it stays
  attached: boolean;
  // Throws the engine's refusal
  onUnlink: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { shared } = useText();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  const close = () => {
    setOpen(false);
    setError(undefined);
  };
  const confirm = () => {
    try {
      onUnlink();
      close();
    } catch (e) {
      setError(problemMessage(e));
    }
  };
  return (
    <>
      <Panel>
        <Row title={`Unlink from ${name}`} onClick={() => setOpen(true)} />
      </Panel>
      {open && (
        <SheetForm
          title="Unlink this run?"
          onClose={close}
          error={error}
          actions={
            <>
              <Button onClick={confirm}>Unlink</Button>
              <Button kind="quiet" onClick={close}>
                {shared.cancel}
              </Button>
            </>
          }
        >
          <p className="body">
            {attached
              ? `${name} stays done, with the log you made.`
              : `${name} will be open again.`}{' '}
            The run stays in Activity.
          </p>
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
        <Row title={LINK} onClick={() => setOpen(true)} />
      </Panel>
      {open && (
        <LinkSheet
          title={LINK}
          plan={plan}
          rows={sessions.map((session) => ({
            session,
            run,
            title: text.runName(session.nameId),
            sub: text.format.date(session.date, 'weekdayShort'),
            value: sessionSize(session, unit, text.format),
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
  linked,
  pendingTreadmill,
  takenRunIds,
  onLink,
  onUnlink,
}: LinkProps & { run: RunSummary; plan: Plan; linked: SessionLog | undefined }) {
  const text = useText();
  if (linked) {
    return (
      <UnlinkRun
        key={linked.sessionId}
        name={text.runName(linkedNameId(plan, linked))}
        attached={linked.runAttached === true}
        onUnlink={() => onUnlink(run.id)}
      />
    );
  }
  if (takenRunIds.has(run.id)) return null;
  const waiting = pendingTreadmill.map((t) => t.sessionId);
  const sessions = linkableSessions(plan, run.date, waiting);
  if (sessions.length === 0) return null;
  return <LinkRun run={run} plan={plan} sessions={sessions} onLink={onLink} />;
}

// linked: a done log points at the run, and stays done once the run is gone
function DeleteRun({ linked, onDelete }: { linked: boolean; onDelete: () => Promise<void> }) {
  const { shared } = useText();
  const [open, setOpen] = useState(false);
  const confirm = async () => {
    setOpen(false);
    await onDelete();
  };
  return (
    <div>
      <Button kind="quiet" onClick={() => setOpen(true)}>
        Delete run
      </Button>
      {open && (
        <SheetForm
          title="Delete this run?"
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button onClick={() => void confirm()}>Delete</Button>
              <Button kind="quiet" onClick={() => setOpen(false)}>
                {shared.cancel}
              </Button>
            </>
          }
        >
          <p className="body">
            Its track and heart rate are removed.{linked && ' The session stays done.'}
          </p>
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
  ...link
}: LinkProps & {
  run: RunSummary;
  track: TrackState;
  zones: ResolvedZones | undefined;
  date: IsoDate;
  plan?: Plan;
  // Left out while Records is still pending, so no run is called a record too soon
  records?: PersonalRecords<RunSummary>;
  deleting?: boolean;
  // Leaves the page; a change storage refuses is shown by the app-wide notice
  onDelete: () => Promise<void>;
}) {
  const unit = useUnit();
  const text = useText();
  const { planned } = run;
  const pace = averagePaceS(run, unit);
  const points = track.kind === 'ready' ? track.track : [];
  const hr = hrSummary(points);
  const linked = linkedLog(run, plan);
  // The linked log holds the effort the runner last gave; the record keeps the Watch rating
  const effort = linked?.effort ?? run.effort;
  const splits = run.location === 'outdoor' ? unitSplits(points, unit) : [];
  return (
    <div className="activity">
      <PageHeader
        back={<BackToActivity date={date} />}
        title={planned ? text.runName(planned.nameId) : text.shared.unplannedRun}
        sub={`${text.format.date(run.date, 'weekdayShort')} · ${
          run.location === 'outdoor' ? 'Outdoor' : 'Indoor'
        }`}
      />
      <Panel>
        <Figures
          columns={3}
          figures={[
            { label: 'Distance', value: text.format.runDistanceParts(run.distanceM, unit) },
            { label: 'Time', value: text.format.raceTimeParts(run.movingS) },
            {
              label: 'Avg pace',
              value:
                pace === undefined
                  ? [{ text: '–', num: true }]
                  : text.format.paceWithUnitParts(pace, unit),
            },
            ...(hr ? [{ label: 'Avg HR', value: text.format.heartRateParts(hr.avg) }] : []),
            ...(effort === undefined
              ? []
              : [{ label: 'Effort', value: text.format.measureParts(String(effort), '/10') }]),
            ...(run.ascentM === undefined
              ? []
              : [{ label: 'Climb', value: text.format.climbParts(run.ascentM, unit) }]),
            ...(run.descentM === undefined
              ? []
              : [{ label: 'Descent', value: text.format.climbParts(run.descentM, unit) }]),
          ]}
        />
        {planned?.shape && (
          <div className="planned-shape">
            <p className="figure-label">Planned</p>
            <WorkoutShape bars={planned.shape} size="panel" />
          </div>
        )}
      </Panel>
      {planned?.reps.some((r) => r.kph !== undefined) && <Reps planned={planned} />}
      {track.kind === 'unreadable' && (
        <Panel>
          <p className="activity-text">{TRACK_UNREADABLE}</p>
        </Panel>
      )}
      {splits.length > 0 && (
        <Panel title="Splits" label="Splits">
          <SplitsTable splits={splits} />
        </Panel>
      )}
      <BestEfforts run={run} track={points} records={records} />
      {hr && (
        <Panel title="Heart rate" label="Heart rate">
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
        <Row title="Source" value={text.sourceName(run.source)} />
      </Panel>
      {plan && !deleting && <PlannedLink {...link} run={run} plan={plan} linked={linked} />}
      <DeleteRun linked={linked !== undefined} onDelete={onDelete} />
    </div>
  );
}

type RunRouteProps = Omit<ComponentProps<typeof RunScreen>, 'run' | 'track' | 'deleting'> & {
  run: RunSummary | undefined;
};

export function RunRoute(props: RunRouteProps) {
  // What the page showed when a delete began: the run and its log's effort are gone before the page
  // changes
  const { shared } = useText();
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
          <p className="activity-text">This run is no longer here.</p>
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
