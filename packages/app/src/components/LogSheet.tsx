import { useState } from 'react';
import type { FC } from 'react';
import {
  InvalidRequestError,
  countsForPaceCheck,
  kphPer,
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
import { unbroken } from '@openrun/text';
import type { Format } from '@openrun/text';
import type { PendingTreadmill } from '../lib/import/importState';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Segmented } from './ui/Segmented';
import { SwitchRow } from './ui/Switch';

type Where = NonNullable<SessionLog['where']>;

const STATUSES: readonly SessionLog['status'][] = ['done', 'skipped'];

const PLACES: readonly Where[] = ['treadmill', 'outdoors'];

const REASONS: readonly SkipReason[] = ['noTime', 'ill', 'injured', 'tiredOrSore', 'other'];

const EFFORTS = Array.from({ length: 10 }, (_, i) => i + 1);

// Between the speeds as shown, so it always matches them
function delta(
  kph: number,
  planned: number,
  unit: DistanceUnit,
  format: Format,
): string | undefined {
  const shown = (v: number) => Number((v / kphPer(unit)).toFixed(1));
  const change = Number((shown(kph) - shown(planned)).toFixed(1));
  if (change === 0) return undefined;
  return `${change > 0 ? '+' : '−'}${format.decimal(Math.abs(change), 1)}`;
}

// The seconds of the pace as shown
const shownPaceS = (kph: number, unit: DistanceUnit) => Math.round((3600 / kph) * kphPer(unit));

// As delta, between the paces as shown
function paceDelta(
  kph: number,
  planned: number,
  unit: DistanceUnit,
  format: Format,
): string | undefined {
  const change = shownPaceS(kph, unit) - shownPaceS(planned, unit);
  if (change === 0) return undefined;
  return `${change > 0 ? '+' : '−'}${format.raceTime(Math.abs(change))}`;
}

// By 0.1 km/h, or by more until the pace shown changes, as fast paces are closer than a second
function stepShownPace(kph: number, tenths: number, unit: DistanceUnit): number {
  const next = stepSpeed(kph, tenths, 'km');
  return next === kph || shownPaceS(next, unit) !== shownPaceS(kph, unit)
    ? next
    : stepShownPace(next, tenths, unit);
}

// Rep speeds with the unit they were typed in, as a log stores them
type Speeds = Pick<SessionLog, 'repUnit'> & { readonly repKph: readonly number[] };

const speedsIn = (repKph: readonly number[], unit: DistanceUnit): Speeds => ({
  repKph,
  ...(unit === 'mi' && { repUnit: unit }),
});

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
  const words = text.adjust.log;
  const { figure, logRun, state } = text.plan.session;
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
  const [error, setError] = useProblem();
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
      throw new InvalidRequestError('entry.effort', 'is required for this run', {
        code: 'effort-missing',
      });
    }
    return { effort, ...speeds };
  };

  const save = () => {
    try {
      if (onLink) onLink(treadmillEntry());
      else onLog(logEntry());
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <SheetForm
      title={onLink ? text.runName(run.nameId) : logRun}
      sub={text.format.date(day, 'weekdayShort')}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button onClick={save}>{text.shared.save}</Button>
          <Button kind="quiet" onClick={onClose}>
            {text.shared.cancel}
          </Button>
        </>
      }
    >
      {!onLink && (
        <Segmented
          label={words.outcome}
          options={STATUSES.map((value) => ({ value, label: state[value] }))}
          value={status}
          onChange={(s) => edit(() => setStatus(s))}
        />
      )}
      {!onLink && status === 'done' && (
        <Segmented
          label={words.where}
          options={PLACES.map((value) => ({ value, label: words.ranAt[value] }))}
          value={where}
          onChange={(w) => edit(() => setWhere(w))}
        />
      )}
      {hasReps && outdoors && (
        <SwitchRow
          title={words.addPaces}
          sub={words.addPacesHint}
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
            const change = (outdoors ? paceDelta : delta)(kph, planned, unit, text.format);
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
                <div className="log-rep" role="group" aria-label={words.rep(i + 1)}>
                  <span className="log-rep-goal">
                    {unbroken(text.format.stepGoal(rep.goal, unit))}
                  </span>
                  <div className="stepper">
                    <button
                      type="button"
                      aria-label={outdoors ? words.faster : words.slower}
                      onClick={() => set(minusTenths)}
                    >
                      −
                    </button>
                    <output className="stepper-value log-rep-speed">
                      {unbroken(
                        outdoors
                          ? text.format.paceWithUnit(3600 / kph, unit)
                          : text.format.measure(
                              text.format.speedNumber(kph, unit),
                              text.format.speedUnit(unit),
                            ),
                      )}
                    </output>
                    <button
                      type="button"
                      aria-label={outdoors ? words.slower : words.faster}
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
          <p className="setup-label">{figure.effort}</p>
          <div className="log-choices log-effort" role="group" aria-label={figure.effort}>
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
          <p className="setup-label">{words.reason}</p>
          <div className="log-choices" role="group" aria-label={words.reason}>
            {REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                aria-pressed={skipReason === reason}
                onClick={() => edit(() => setSkipReason(reason))}
              >
                {text.shared.skipReasonTitle[reason]}
              </button>
            ))}
          </div>
        </div>
      )}
    </SheetForm>
  );
};
