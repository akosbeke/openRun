import { useId, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { averagePaceS, hrSummary, repResults, timeInZones, unitSplits } from '@openrun/engine';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RepResult,
  ResolvedZones,
  RunPlanned,
  RunSummary,
  TrackPoint,
} from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { HrChart } from '../components/HrChart';
import { Sheet } from '../components/Sheet';
import { SplitsTable } from '../components/SplitsTable';
import { StatBlock } from '../components/StatBlock';
import { ZoneBar } from '../components/ZoneBar';
import {
  formatDate,
  formatPace,
  formatPaceWithUnit,
  formatRaceTime,
  formatRunDistance,
} from '../lib/format';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';
import { useRunTrack } from '../lib/useRunTrack';
import type { TrackState } from '../lib/useRunTrack';

const DELETE_FAILED = "Couldn't delete the run on this device.";
const TRACK_UNREADABLE = "This run's details couldn't be read.";

const VERDICT_TEXT: Record<NonNullable<RepResult['verdict']>, string> = {
  inBand: '✓ in range',
  fast: 'fast',
  slow: 'slow',
};

const paceOf = (kph: number, unit: DistanceUnit) => formatPace(3600 / kph, unit);

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="run-section" aria-labelledby={id}>
      <h2 id={id} className="run-section-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Reps({ planned }: { planned: RunPlanned }) {
  const unit = useUnit();
  return (
    <Section title="Plan vs actual">
      <table className="run-table">
        <thead>
          <tr>
            <th scope="col">Rep</th>
            <th scope="col">Pace</th>
            <th scope="col">Target</th>
            <th scope="col">
              <span className="visually-hidden">Result</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {repResults(planned).map((rep, i) => (
            <tr key={i}>
              <th scope="row">Rep {i + 1}</th>
              <td>{rep.kph === undefined ? '–' : paceOf(rep.kph, unit)}</td>
              <td className="run-table-faint">
                {paceOf(rep.band.maxKph, unit)}–{paceOf(rep.band.minKph, unit)}
              </td>
              <td className={`run-verdict run-verdict-${rep.verdict ?? 'none'}`}>
                {rep.verdict === undefined ? '' : VERDICT_TEXT[rep.verdict]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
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
  const href = toHash({ name: 'zones' }, date);
  return (
    <Section title="Heart rate zones">
      {zones === undefined ? (
        <a className="today-link" href={href}>
          Set your max heart rate
        </a>
      ) : (
        <>
          <ZoneBar seconds={timeInZones(track, zones.limits)} />
          <a className="today-link" href={href}>
            Edit zones
          </a>
        </>
      )}
    </Section>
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
    <>
      {failed && (
        <p role="alert" className="setup-hint">
          {DELETE_FAILED}
        </p>
      )}
      <button type="button" className="today-link" onClick={() => setOpen(true)}>
        Delete run
      </button>
      {open && (
        <Sheet title="Delete run" onClose={() => setOpen(false)}>
          <div className="log">
            <h2 className="adjust-title">Delete this run?</h2>
            <p className="body">
              Its track and heart rate are removed.{linked && ' The session stays done.'}
            </p>
            <div className="preview-actions">
              <button type="button" className="preview-apply" onClick={() => void confirm()}>
                Delete
              </button>
              <button type="button" className="preview-cancel" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}

export function RunScreen({
  run,
  track,
  zones,
  date,
  plan,
  onDelete,
}: {
  run: RunSummary;
  track: TrackState;
  zones: ResolvedZones | undefined;
  date: IsoDate;
  plan?: Plan;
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
    <div className="workout run">
      <header className="workout-header">
        <BackLink href={toHash({ name: 'activity' }, date)} label="Activity" />
      </header>
      <div className="run-head">
        <p className="label">
          {formatDate(run.date, 'weekday')} {formatDate(run.date, 'short')} ·{' '}
          {run.location === 'outdoor' ? 'Outdoor' : 'Indoor'}
        </p>
        <h1 className="display">{planned?.sessionName ?? 'Run'}</h1>
        {planned && <p className="run-planned">Planned: {planned.sessionName}</p>}
      </div>
      <div className="stats run-stats">
        <StatBlock label="Distance" value={formatRunDistance(run.distanceM, unit)} />
        <StatBlock label="Time" value={formatRaceTime(run.movingS)} />
        <StatBlock
          label="Avg pace"
          value={pace === undefined ? '–' : formatPaceWithUnit(pace, unit)}
        />
        {hr && <StatBlock label="Avg HR" value={`${hr.avg} bpm`} />}
        {effort !== undefined && <StatBlock label="Effort" value={`${effort} /10`} />}
      </div>
      {planned && planned.reps.length > 0 && <Reps planned={planned} />}
      {track.kind === 'unreadable' && <p className="body">{TRACK_UNREADABLE}</p>}
      {splits.length > 0 && (
        <Section title="Splits">
          <SplitsTable splits={splits} />
        </Section>
      )}
      {hr && (
        <Section title="Heart rate">
          <HrChart
            track={points}
            over={run.location === 'outdoor' ? 'distance' : 'time'}
            avg={hr.avg}
            max={hr.max}
          />
        </Section>
      )}
      {hr && <ZonesSection track={points} zones={zones} date={date} />}
      <dl className="run-source">
        <dt>Source</dt>
        <dd>{run.source.app}</dd>
      </dl>
      <DeleteRun linked={linked !== undefined} onDelete={onDelete} />
    </div>
  );
}

export function RunRoute({
  run,
  ...rest
}: Omit<ComponentProps<typeof RunScreen>, 'run' | 'track'> & { run: RunSummary | undefined }) {
  const track = useRunTrack(run);
  if (run === undefined) {
    return (
      <div className="workout">
        <p className="body">This run is no longer here.</p>
        <BackLink
          className="today-link"
          href={toHash({ name: 'activity' }, rest.date)}
          label="Activity"
        />
      </div>
    );
  }
  return <RunScreen run={run} track={track} {...rest} />;
}
