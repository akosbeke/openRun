import { useState } from 'react';
import type { FC } from 'react';
import {
  InvalidRequestError,
  countsForPaceCheck,
  logFor,
  logSession,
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
} from '@openrun/engine';
import { formatDate, formatStepGoal, speedNumber, speedUnit } from '../lib/format';
import type { PendingTreadmill } from '../lib/import/importState';
import { invalidMessage } from '../lib/setup/errors';
import { useUnit } from '../lib/unit';
import { Sheet } from './Sheet';

type Where = NonNullable<SessionLog['where']>;

const STATUSES: { status: SessionLog['status']; label: string }[] = [
  { status: 'done', label: 'Done' },
  { status: 'skipped', label: 'Skipped' },
];

const PLACES: { where: Where; label: string }[] = [
  { where: 'treadmill', label: 'Treadmill' },
  { where: 'outdoors', label: 'Outdoors' },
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

export const LogSheet: FC<
  LogStart & {
    plan: Plan;
    run: RunSession;
    today: IsoDate;
    onSave: (plan: Plan) => void;
    onClose: () => void;
  }
> = ({ plan, run, today, initialWhere, initialEffort, runId, onSave, onClose }) => {
  const unit = useUnit();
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
  const [error, setError] = useState<string>();
  const showReps = status === 'done' && where === 'treadmill' && countsForPaceCheck(run);

  // Stepper speeds only count on the treadmill; speeds recorded outdoors stay if the saved log was outdoors too
  const keptSpeeds = showReps
    ? speeds
    : where === 'outdoors' && saved?.where === 'outdoors' && saved.repKph
      ? { repKph: saved.repKph }
      : undefined;

  const edit = (apply: () => void) => {
    apply();
    setError(undefined);
  };

  const save = () => {
    const base = { sessionId: run.id, date: run.date };
    const entry: SessionLog =
      status === 'skipped'
        ? { ...base, status, ...(skipReason !== undefined && { skipReason }) }
        : {
            ...base,
            status,
            where,
            ...(effort !== undefined && { effort }),
            ...keptSpeeds,
            ...(linkedRunId !== undefined && { runId: linkedRunId }),
          };
    try {
      onSave(logSession(plan, entry, today));
      onClose();
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      setError(FIELD_MESSAGES[e.field] ?? invalidMessage(e));
    }
  };

  return (
    <Sheet title="Log run" onClose={onClose}>
      <div className="log">
        <h2 className="adjust-title">
          Log run · {formatDate(run.date, 'weekday')} {formatDate(run.date, 'short')}
        </h2>
        <div className="segmented" role="group" aria-label="Outcome">
          {STATUSES.map((s) => (
            <button
              key={s.status}
              type="button"
              aria-pressed={status === s.status}
              onClick={() => edit(() => setStatus(s.status))}
            >
              {s.label}
            </button>
          ))}
        </div>
        {status === 'done' && (
          <div className="segmented" role="group" aria-label="Where you ran">
            {PLACES.map((p) => (
              <button
                key={p.where}
                type="button"
                aria-pressed={where === p.where}
                onClick={() => edit(() => setWhere(p.where))}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        {showReps && (
          <ul className="log-reps">
            {reps.map((rep, i) => {
              const kph = speeds.repKph[i];
              if (kph === undefined) throw new Error(`No speed for rep ${i + 1}`);
              const change = delta(kph, rep.plannedKph, unit);
              // Every rep moves to the app unit's grid, as a log has one unit for its speeds
              const set = (tenths: number) =>
                edit(() =>
                  setSpeeds(
                    speedsIn(
                      speeds.repKph.map((v, j) => stepSpeed(v, j === i ? tenths : 0, unit)),
                      unit,
                    ),
                  ),
                );
              return (
                <li key={i} className="log-rep" role="group" aria-label={`Rep ${i + 1}`}>
                  <span className="log-rep-goal">{formatStepGoal(rep.goal, unit)}</span>
                  <button
                    type="button"
                    className="log-step"
                    aria-label="Slower"
                    onClick={() => set(-1)}
                  >
                    –
                  </button>
                  <span className="log-rep-speed">
                    {speedNumber(kph, unit)} {speedUnit(unit)}
                  </span>
                  <button
                    type="button"
                    className="log-step"
                    aria-label="Faster"
                    onClick={() => set(1)}
                  >
                    +
                  </button>
                  <span className="log-rep-delta">{change}</span>
                </li>
              );
            })}
          </ul>
        )}
        {status === 'done' ? (
          <div className="log-field">
            <p className="label">Effort</p>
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
          <div className="log-field">
            <p className="label">Reason</p>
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
        {error !== undefined && (
          <p role="alert" className="setup-hint">
            {error}
          </p>
        )}
        <div className="preview-actions">
          <button type="button" className="preview-apply" onClick={save}>
            Save
          </button>
          <button type="button" className="preview-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
};
