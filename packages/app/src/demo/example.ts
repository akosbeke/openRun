import { WEEKDAYS, countsForPaceCheck, plannedId, sourceOf, weekdayOf } from '@plansays/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  IsoDate,
  Plan,
  PlanRequest,
  RunRecord,
  RunSession,
  Session,
  Weekday,
} from '@plansays/engine';
import { applyOperation, emptyDocument, makeOperation } from '@plansays/training';
import type { Outcome, OperationBody, StartTime, TrainingDocument } from '@plansays/training';
import { addDays, nextMonday, weekOn } from '../lib/dates';
import { trackJson } from '../lib/trainingStore';
import { DEMO_SOURCE, MAX_HR, RUNNER_AGE, localInstant, seeded, simulateRun } from './simulateRun';

// The message is logged, so it holds no stored data
export class NotMadeError extends Error {
  override readonly name = 'NotMadeError';
}

export const RACE_PLAN_ID = 'demo-race';
export const BASE_PLAN_ID = 'demo-base';

const BASE_WEEKS = 6;
const REST_HR = 52;
const FAST_FACTOR = 1.04;

type Starts = { baseStart: IsoDate; raceStart: IsoDate };

function requests(today: IsoDate, { baseStart, raceStart }: Starts) {
  const from = WEEKDAYS.indexOf(weekdayOf(today));
  const day = (offset: number): Weekday => WEEKDAYS[(from + offset) % WEEKDAYS.length] as Weekday;
  const common = {
    runner: {
      level: 3,
      runsPerWeek: 4,
      availableDays: [0, 2, 4, 5].map(day),
      longRunDay: day(5),
      injuryHistory: false,
      age: RUNNER_AGE,
    },
    style: { volume: 'progressive', difficulty: 'balanced' },
    strength: {
      enabled: true,
      sessionsPerWeek: 1,
      availableDays: [day(2)],
      legDay: 'withHardRuns',
      focus: 'overall',
      minutes: 45,
      equipment: 'gym',
    },
  } as const;
  const fitness = (date: IsoDate, timeS: number, weeklyVolumeKm: number, longestRunKm: number) => ({
    results: [{ distanceM: 5000, timeS, date }],
    weeklyVolumeKm,
    longestRunKm,
  });
  const base: PlanRequest = {
    ...common,
    kind: 'base',
    startDate: baseStart,
    base: { weeks: BASE_WEEKS, ceilingKm: 34 },
    fitness: fitness(addDays(baseStart, -9), 26 * 60, 24, 9),
  };
  const race: PlanRequest = {
    ...common,
    kind: 'race',
    startDate: raceStart,
    race: { date: addDays(raceStart, 69), distance: '10k', elevation: 'flat' },
    fitness: fitness(addDays(raceStart, -3), 25 * 60, 32, 11),
  };
  return { base, race };
}

function chainOf({ chain }: TrainingDocument) {
  if (!chain) throw new NotMadeError('the example has no plan');
  return chain;
}

const sessionsOf = (plan: Plan) => plan.weeks.flatMap((w) => w.sessions);

const isQuality = (plan: Plan, s: RunSession) =>
  weekdayOf(s.date) !== plan.request.runner.longRunDay && countsForPaceCheck(s);

// The one run the runner skipped: the first easy one of the week two weeks ago
function missedId(race: Plan, monday: IsoDate): string {
  const missed = weekOn(race, addDays(monday, -14))?.sessions.find(
    (s) => s.kind === 'run' && s.templateId === 'easy',
  );
  if (!missed) throw new NotMadeError('the example has no easy run to miss');
  return missed.id;
}

// The latest quality session before today
function fastId(race: Plan, today: IsoDate): string {
  const fast = sessionsOf(race)
    .filter((s) => s.kind === 'run' && s.date < today && isQuality(race, s))
    .at(-1);
  if (!fast) throw new NotMadeError('the example has no quality run to speed up');
  return fast.id;
}

function strengthActivity(id: string, date: IsoDate, seed: number): ActivityRecord {
  const random = seeded(seed);
  const durationS = Math.round((42 + random() * 8) * 60);
  const start = localInstant(date, 18, Math.floor(random() * 45));
  const avgHr = Math.round(108 + random() * 14);
  return {
    id,
    source: sourceOf(DEMO_SOURCE),
    start: start.toISOString(),
    end: new Date(start.getTime() + durationS * 1000).toISOString(),
    date,
    type: 'strength',
    durationS,
    avgHr,
    maxHr: avgHr + Math.round(28 + random() * 12),
  };
}

// Around a working day, at the hours the recorded sessions have
function plannedTime({ kind, date }: Session): StartTime {
  if (kind === 'strength') return '18:00';
  return ['sat', 'sun'].includes(weekdayOf(date)) ? '09:00' : '06:30';
}

// A made-up runner halfway through a plan, built the way the app would have recorded them
export function buildExample({ today, unit }: { today: IsoDate; unit: DistanceUnit }): {
  doc: TrainingDocument;
  tracks: ReadonlyMap<string, string>;
} {
  const monday = addDays(nextMonday(today), -7);
  const raceStart = addDays(monday, -35);
  const starts = { raceStart, baseStart: addDays(raceStart, -7 * BASE_WEEKS) };
  const { base, race } = requests(today, starts);
  let doc = emptyDocument;
  const records: RunRecord[] = [];

  const apply = (body: OperationBody, date: IsoDate): Outcome => {
    const at = localInstant(date, 12).toISOString();
    const applied = applyOperation(doc, makeOperation(body, { today: date, at }, []));
    doc = applied.doc;
    return applied.outcome;
  };

  const importRun = (session: RunSession, date: IsoDate, speedFactor: number) => {
    const n = records.length + 1;
    const id = `demo-run-${today}-${n}`;
    const { run, workout } = simulateRun(session, { id, unit, seed: n, speedFactor });
    const outcome = apply(
      {
        op: 'importRuns',
        args: {
          runs: [{ ...run, date }],
          unreadable: [],
          sent: { [id]: { plannedId: plannedId(session), workout } },
          recordOnly: false,
          fromWatch: [],
          treadmill: [],
          efforts: [],
          moveEntryId: `demo-move-${n}`,
        },
      },
      date,
    );
    if (outcome.kind !== 'import' || outcome.warnings.length > 0 || outcome.logged.length !== 1) {
      throw new NotMadeError(`the run of ${date} was not imported cleanly`);
    }
    records.push(...outcome.records);
  };

  apply({ op: 'startPlan', args: { id: BASE_PLAN_ID, unit, request: base } }, starts.baseStart);
  apply({ op: 'lineUp', args: { request: race } }, starts.baseStart);
  apply({ op: 'setHr', args: { setting: { maxHr: MAX_HR, restHr: REST_HR } } }, starts.baseStart);

  for (let date = starts.baseStart; date < today; date = addDays(date, 1)) {
    apply({ op: 'advance', args: {} }, date);
    const { plan } = chainOf(doc).current;
    const isRace = plan.request.kind === 'race';
    for (const session of sessionsOf(plan).filter((s) => s.date === date)) {
      if (session.kind === 'run') {
        if (isRace && session.id === missedId(plan, monday)) continue;
        importRun(session, date, isRace && session.id === fastId(plan, today) ? FAST_FACTOR : 1);
      } else if (session.kind === 'strength') {
        const n = doc.activities.length + 1;
        const record = strengthActivity(`demo-strength-${today}-${n}`, date, n);
        apply({ op: 'recordActivities', args: { records: [record] } }, date);
      }
    }
  }
  apply({ op: 'advance', args: {} }, today);
  const upcoming = sessionsOf(chainOf(doc).current.plan).filter((s) => s.date > today);
  for (const session of upcoming.slice(0, 2)) {
    const args = {
      planId: chainOf(doc).currentId,
      plannedId: plannedId(session),
      time: plannedTime(session),
    };
    apply({ op: 'setStartTime', args }, today);
  }
  // No operation can name a lined up plan; the app rebuilds the follower's id from its request
  const chain = { ...chainOf(doc), currentId: RACE_PLAN_ID };
  return { doc: { ...doc, chain }, tracks: trackJson(records) };
}
