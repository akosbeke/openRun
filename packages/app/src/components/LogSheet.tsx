import { useState } from 'react';
import type { FC } from 'react';
import {
  InvalidRequestError,
  countsForPaceCheck,
  logFor,
  pacedReps,
  stepSpeed,
} from '@openrun/engine';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RunSession,
  SessionLog,
  SkipReason,
  TreadmillEntry,
} from '@openrun/engine';
import {
  formatDate,
  formatPace,
  formatPaceWithUnit,
  formatRaceTime,
  formatStepGoal,
  speedNumber,
  speedUnit,
} from '../lib/format';
import type { PendingTreadmill } from '../lib/import/importState';
import { engineErrorMessage } from '../lib/setup/errors';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Segmented } from './ui/Segmented';
import { SwitchRow } from './ui/Switch';

type Where = NonNullable<SessionLog['where']>;

const STATUSES: { value: SessionLog['status']; label: string }[] = [
  { value: 'done', label: 'Done' },
  { value: 'skipped', label: 'Skipped' },
];

const PLACES: { value: Where; label: string }[] = [
  { value: 'treadmill', label: 'Treadmill' },
  { value: 'outdoors', label: 'Outdoors' },
];

const REASONS: { reason: SkipReason; label: string }[] = [
  { reason: 'noTime', label: 'No time' },
  { reason: 'ill', label: 'Ill' },
  { reason: 'injured', label: 'Injured' },
  { reason: 'tiredOrSore', label: 'Tired or sore' },
  { reason: 'other', label: 'Other' },
];

const EFFORTS = Array.from({ length: 10 }, (_, i) => i + 1);

// Between the speeds as shown, so it always matches them
function delta(kph: number, planned: number, unit: DistanceUnit): string | undefined {
  const change = Number(speedNumber(kph, unit)) - Number(speedNumber(planned, unit));
  const size = Math.abs(change).toFixed(1);
  if (size === '0.0') return undefined;
  return `${change > 0 ? '+' : '−'}${size}`;
}

const secondsOf = (pace: string): number => {
  const [min, sec] = pace.split(':').map(Number);
  return (min ?? 0) * 60 + (sec ?? 0);
};

// As delta, between the paces as shown
function paceDelta(kph: number, planned: number, unit: DistanceUnit): string | undefined {
  const shown = (v: number) => secondsOf(formatPace(3600 / v, unit));
  const change = shown(kph) - shown(planned);
  if (change === 0) return undefined;
  return `${change > 0 ? '+' : '−'}${formatRaceTime(Math.abs(change))}`;
}

// By 0.1 km/h, or by more until the pace shown changes, as fast paces are closer than a second
function stepShownPace(kph: number, tenths: number, unit: DistanceUnit): number {
  const next = stepSpeed(kph, tenths, 'km');
  const shown = (v: number) => formatPace(3600 / v, unit);
  return next === kph || shown(next) !== shown(kph) ? next : stepShownPace(next, tenths, unit);
}

// Rep speeds with the unit they were typed in, as a log stores them
type Speeds = Pick<SessionLog, 'repUnit'> & { readonly repKph: readonly number[] };

const speedsIn = (repKph: readonly number[], unit: DistanceUnit): Speeds => ({
  repKph,
  ...(unit === 'mi' && { repUnit: unit }),
});

const FIELD_MESSAGES: Record<string, string> = {
  'entry.skipReason': 'Pick a reason for skipping.',
};

type LogStart = {
  initialWhere: Where;
  // The Watch rating of a treadmill run waiting for its speeds
  initialEffort?: number;
  // The Watch run this log was recorded from.
  runId?: string;
};

// What the log of a run opens with. pending: the run waits for its treadmill speeds; runIds: the
// stored run records, as a log links only to a run that was kept
export const logStart = (
  treadmill: boolean,
  pending: PendingTreadmill | undefined,
  runIds: readonly string[],
): LogStart => ({
  initialWhere: pending || treadmill ? 'treadmill' : 'outdoors',
  ...(pending?.effort !== undefined && { initialEffort: pending.effort }),
  ...(pending?.workoutId !== undefined &&
    runIds.includes(pending.workoutId) && { runId: pending.workoutId }),
});

// Both throw the engine's refusal. onLink: asks only for what linking a treadmill run needs;
// runDate: the day of that run, which can differ from the session's
type OnSave =
  | { onLog: (entry: SessionLog) => void; onLink?: never; runDate?: never }
  | { onLink: (treadmill: TreadmillEntry) => void; runDate: IsoDate; onLog?: never };

export const LogSheet: FC<
  LogStart & OnSave & { plan: Plan; run: RunSession; onClose: () => void }
> = ({ plan, run, initialWhere, initialEffort, runId, onLog, onLink, runDate, onClose }) => {
  const unit = useUnit();
  const text = useText();
  const day = runDate ?? run.date;
  const saved = logFor(plan, run.id);
  const linkedRunId = saved?.runId ?? runId;
  const reps = pacedReps(run, unit);
  const [status, setStatus] = useState(saved?.status ?? 'done');
  const [where, setWhere] = useState<Where>(saved?.where ?? initialWhere);
  const [effort, setEffort] = useState(saved?.effort ?? initialEffort);
  const [skipReason, setSkipReason] = useState(saved?.skipReason);
  const [speeds, setSpeeds] = useState<Speeds>(() =>
    saved?.repKph
      ? speedsIn(saved.repKph, saved.repUnit ?? 'km')
      : speedsIn(
          reps.map((r) => r.plannedKph),
          unit,
        ),
  );
  const savedOutdoors = saved?.where === 'outdoors' ? saved.repKph : undefined;
  const [withPaces, setWithPaces] = useState(savedOutdoors !== undefined);
  // In km/h whatever the unit, as a log takes a speed run outdoors only on the km/h grid
  const plannedOutdoors = pacedReps(run, 'km').map((r) => r.plannedKph);
  const [outdoorKph, setOutdoorKph] = useState<readonly number[]>(savedOutdoors ?? plannedOutdoors);
  const [error, setError] = useState<string>();
  const outdoors = where === 'outdoors';
  const hasReps = status === 'done' && countsForPaceCheck(run);
  const showReps = hasReps && (!outdoors || withPaces);
  const shownSpeeds: Speeds = outdoors ? { repKph: outdoorKph } : speeds;

  const edit = (apply: () => void) => {
    apply();
    setError(undefined);
  };

  const logEntry = (): SessionLog => {
    const base = { sessionId: run.id, date: run.date };
    return status === 'skipped'
      ? { ...base, status, ...(skipReason !== undefined && { skipReason }) }
      : {
          ...base,
          status,
          where,
          ...(effort !== undefined && { effort }),
          ...(showReps && shownSpeeds),
          ...(linkedRunId !== undefined && { runId: linkedRunId }),
          ...(saved?.runAttached && { runAttached: true }),
        };
  };

  const treadmillEntry = (): TreadmillEntry => {
    if (effort === undefined) {
      throw new InvalidRequestError('entry.effort', 'is required for this run');
    }
    return { effort, ...speeds };
  };

  const save = () => {
    try {
      if (onLink) onLink(treadmillEntry());
      else onLog(logEntry());
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, FIELD_MESSAGES));
    }
  };

  return (
    <SheetForm
      title={onLink ? text.runName(run.nameId) : 'Log run'}
      sub={`${formatDate(day, 'weekday')} ${formatDate(day, 'short')}`}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button onClick={save}>Save</Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      {!onLink && (
        <Segmented
          label="Outcome"
          options={STATUSES}
          value={status}
          onChange={(s) => edit(() => setStatus(s))}
        />
      )}
      {!onLink && status === 'done' && (
        <Segmented
          label="Where you ran"
          options={PLACES}
          value={where}
          onChange={(w) => edit(() => setWhere(w))}
        />
      )}
      {hasReps && outdoors && (
        <SwitchRow
          title="Add your rep paces"
          sub="They count for your pace suggestions."
          on={withPaces}
          onChange={() => edit(() => setWithPaces((on) => !on))}
        />
      )}
      {showReps && (
        <ul>
          {reps.map((rep, i) => {
            const kph = shownSpeeds.repKph[i];
            const planned = outdoors ? plannedOutdoors[i] : rep.plannedKph;
            if (kph === undefined || planned === undefined)
              throw new Error(`No speed for rep ${i + 1}`);
            const change = (outdoors ? paceDelta : delta)(kph, planned, unit);
            // On the treadmill every rep moves to the app unit's grid, as a log has one unit for its
            // speeds
            const set = (tenths: number) =>
              edit(() =>
                outdoors
                  ? setOutdoorKph(
                      outdoorKph.map((v, j) => (j === i ? stepShownPace(v, tenths, unit) : v)),
                    )
                  : setSpeeds(
                      speedsIn(
                        speeds.repKph.map((v, j) => stepSpeed(v, j === i ? tenths : 0, unit)),
                        unit,
                      ),
                    ),
              );
            // A faster pace is a lower number, so the signs swap
            const minusTenths = outdoors ? 1 : -1;
            return (
              <li key={i}>
                <div className="log-rep" role="group" aria-label={`Rep ${i + 1}`}>
                  <span className="log-rep-goal">{formatStepGoal(rep.goal, unit)}</span>
                  <div className="stepper">
                    <button
                      type="button"
                      aria-label={outdoors ? 'Faster' : 'Slower'}
                      onClick={() => set(minusTenths)}
                    >
                      −
                    </button>
                    <output className="stepper-value log-rep-speed">
                      {outdoors
                        ? formatPaceWithUnit(3600 / kph, unit)
                        : `${speedNumber(kph, unit)} ${speedUnit(unit)}`}
                    </output>
                    <button
                      type="button"
                      aria-label={outdoors ? 'Slower' : 'Faster'}
                      onClick={() => set(-minusTenths)}
                    >
                      +
                    </button>
                  </div>
                  <span className="log-rep-delta">{change}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {status === 'done' ? (
        <div className="setup-field">
          <p className="setup-label">Effort</p>
          <div className="log-choices log-effort" role="group" aria-label="Effort">
            {EFFORTS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={effort === n}
                onClick={() => edit(() => setEffort(n))}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="setup-field">
          <p className="setup-label">Reason</p>
          <div className="log-choices" role="group" aria-label="Reason">
            {REASONS.map((r) => (
              <button
                key={r.reason}
                type="button"
                aria-pressed={skipReason === r.reason}
                onClick={() => edit(() => setSkipReason(r.reason))}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </SheetForm>
  );
};
