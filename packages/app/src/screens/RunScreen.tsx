import { useState } from 'react';
import type { ComponentProps } from 'react';
import {
  averagePaceS,
  hrSummary,
  repResults,
  runBestEfforts,
  timeInZones,
  unitSplits,
} from '@openrun/engine';
import type {
  DistanceUnit,
  IsoDate,
  PersonalRecords,
  Plan,
  RepResult,
  ResolvedZones,
  RunPlanned,
  RunSummary,
  TrackPoint,
} from '@openrun/engine';
import { BackToActivity } from '../components/BackToActivity';
import { HrChart } from '../components/HrChart';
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
import {
  formatClimb,
  formatDate,
  formatPace,
  formatPaceWithUnit,
  formatRaceTime,
  formatRunDistance,
} from '../lib/format';
import { recordName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';
import { useRunTrack } from '../lib/useRunTrack';
import type { TrackState } from '../lib/useRunTrack';

const DELETE_FAILED = "Couldn't delete the run on this device.";
const TRACK_UNREADABLE = "This run's details couldn't be read.";

const VERDICT_TEXT: Record<NonNullable<RepResult['verdict']>, string> = {
  inBand: 'in range',
  fast: 'fast',
  slow: 'slow',
};

const paceOf = (kph: number, unit: DistanceUnit) => formatPace(3600 / kph, unit);

function Reps({ planned }: { planned: RunPlanned }) {
  const unit = useUnit();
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
              <td role="cell">{rep.kph === undefined ? '–' : paceOf(rep.kph, unit)}</td>
              <td className="table-faint" role="cell">
                {paceOf(rep.band.maxKph, unit)}–{paceOf(rep.band.minKph, unit)}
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
  const efforts = runBestEfforts(run, track, records);
  if (efforts.length === 0) return null;
  return (
    <Panel title="Best efforts" label="Best efforts">
      <ul className="rows">
        {efforts.map(({ distanceM, timeS, record }) => (
          <li key={distanceM}>
            <Row
              title={recordName(distanceM)}
              {...(record && { sub: 'Your record' })}
              value={formatRaceTime(timeS)}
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

const linkedLog = (run: RunSummary, plan: Plan | undefined) =>
  plan?.log?.find((l) => l.status === 'done' && l.runId === run.id);

// linked: a done log points at the run, and stays done once the run is gone
function DeleteRun({ linked, onDelete }: { linked: boolean; onDelete: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirm = async () => {
    setOpen(false);
    setFailed(!(await onDelete()));
  };
  return (
    <div>
      {failed && (
        <p role="alert" className="activity-error">
          {DELETE_FAILED}
        </p>
      )}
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
                Cancel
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
  onDelete,
}: {
  run: RunSummary;
  track: TrackState;
  zones: ResolvedZones | undefined;
  date: IsoDate;
  plan?: Plan;
  // Left out while Records is still pending, so no run is called a record too soon
  records?: PersonalRecords<RunSummary>;
  // Reports whether the run was deleted
  onDelete: () => Promise<boolean>;
}) {
  const unit = useUnit();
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
        title={planned?.sessionName ?? 'Run'}
        sub={`${formatDate(run.date, 'weekday')} ${formatDate(run.date, 'short')} · ${
          run.location === 'outdoor' ? 'Outdoor' : 'Indoor'
        }`}
      />
      <Panel>
        <Figures
          columns={3}
          figures={[
            { label: 'Distance', value: formatRunDistance(run.distanceM, unit) },
            { label: 'Time', value: formatRaceTime(run.movingS) },
            {
              label: 'Avg pace',
              value: pace === undefined ? '–' : formatPaceWithUnit(pace, unit),
            },
            ...(hr ? [{ label: 'Avg HR', value: `${hr.avg} bpm` }] : []),
            ...(effort === undefined ? [] : [{ label: 'Effort', value: `${effort} /10` }]),
            ...(run.ascentM === undefined
              ? []
              : [{ label: 'Climb', value: formatClimb(run.ascentM, unit) }]),
            ...(run.descentM === undefined
              ? []
              : [{ label: 'Descent', value: formatClimb(run.descentM, unit) }]),
          ]}
        />
        {planned?.shape && (
          <div className="planned-shape">
            <p className="figure-label">Planned</p>
            <WorkoutShape bars={planned.shape} size="panel" />
          </div>
        )}
      </Panel>
      {planned && planned.reps.length > 0 && <Reps planned={planned} />}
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
        <Row title="Source" value={run.source.app} />
      </Panel>
      <DeleteRun linked={linked !== undefined} onDelete={onDelete} />
    </div>
  );
}

type RunRouteProps = Omit<ComponentProps<typeof RunScreen>, 'run' | 'track'> & {
  run: RunSummary | undefined;
};

export function RunRoute(props: RunRouteProps) {
  // What the page showed when a delete began: the run and its log's effort are gone before the page
  // changes
  const [deleting, setDeleting] = useState<RunRouteProps>();
  const { run, ...rest } = deleting ?? props;
  const track = useRunTrack(run);
  const onDelete = async () => {
    setDeleting((d) => d ?? props);
    const deleted = await props.onDelete();
    if (!deleted) setDeleting(undefined);
    return deleted;
  };
  if (run === undefined) {
    return (
      <div className="activity">
        <PageHeader back={<BackToActivity date={rest.date} />} title="Run" />
        <Panel>
          <p className="activity-text">This run is no longer here.</p>
        </Panel>
      </div>
    );
  }
  return <RunScreen {...rest} run={run} track={track} onDelete={onDelete} />;
}
