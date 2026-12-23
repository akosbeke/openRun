import { countsForPaceCheck, watchWorkout, weekdayOf } from '@openrun/engine';
import type {
  DistanceUnit,
  Effort,
  IsoDate,
  RunSession,
  Step,
  WatchWorkout,
} from '@openrun/engine';
import type { FoundRun, FoundTrackPoint } from '@openrun/training';

export const DEMO_SOURCE = { bundleId: 'demo', name: 'Demo' };
export const RUNNER_AGE = 34;
export const MAX_HR = 220 - RUNNER_AGE;

const SAMPLE_S = 5;
const START_HR = 95;
// Seconds in which the heart rate covers about two thirds of the way to its target
const HR_LAG_S = 40;
// Heart rate drifts up by a beat for every DRIFT_S past DRIFT_FROM_S
const DRIFT_FROM_S = 1800;
const DRIFT_S = 360;
const SPEED_SPREAD = 0.015;
// How far under the easy ceiling easy running is
const EASY_SHARE = 0.96;
const RECOVER_KPH = 7.5;
const WALK_KPH = 5.5;
const OPEN_STEP_S = 300;
// For run steps with neither a pace band nor a ceiling: strides, hills, fartlek
const EFFORT_KPH: Record<Effort, number> = { 1: 8.5, 2: 9.5, 3: 11, 4: 12, 5: 13 };
// Share of the max heart rate the effort settles at
const EFFORT_HR: Record<Effort, number> = { 1: 0.64, 2: 0.72, 3: 0.8, 4: 0.87, 5: 0.93 };

// The local wall-clock time of a day as an instant
export const localInstant = (date: IsoDate, hour: number, minute = 0): Date => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return new Date(`${date}T${pad(hour)}:${pad(minute)}`);
};

// Small seeded generator (mulberry32), giving numbers from 0 to 1
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function plannedKphOf({ kind, target }: Step): number {
  if (kind === 'walk') return WALK_KPH;
  if (kind === 'recover') return RECOVER_KPH;
  if (target.pace) return 7200 / (target.pace.fast + target.pace.slow);
  if (target.paceCeiling) return (3600 / target.paceCeiling) * EASY_SHARE;
  return EFFORT_KPH[target.effort];
}

// A time or distance goal is met exactly; the other figure follows from the speed
function ran(step: Step, kph: number): { durationS: number; distanceM: number } {
  const mps = kph / 3.6;
  const { goal } = step;
  if (goal.type === 'distance') {
    return { durationS: round1(goal.metres / mps), distanceM: goal.metres };
  }
  const durationS = goal.type === 'time' ? goal.seconds : OPEN_STEP_S;
  return { durationS, distanceM: round1(durationS * mps) };
}

type Segment = { step: Step; durationS: number; distanceM: number };

// Share of a step's distance covered at a share of its time: the pace sways, the total stays
function covered(share: number, durationS: number): number {
  const waves = Math.max(1, Math.round(durationS / 90));
  return share + (0.05 * Math.sin(2 * Math.PI * waves * share)) / (2 * Math.PI * waves);
}

function trackOf(segments: readonly Segment[], random: () => number): FoundTrackPoint[] {
  const totalS = round1(segments.reduce((sum, s) => sum + s.durationS, 0));
  const track: FoundTrackPoint[] = [{ t: 0, d: 0, hr: START_HR }];
  let hr = START_HR;
  let t = 0;
  let fromS = 0;
  let fromM = 0;
  for (const { step, durationS, distanceM } of segments) {
    const toS = fromS + durationS;
    const easing = step.kind === 'run' ? step.target.effort : 1;
    while (t < totalS) {
      const next = Math.min(t + SAMPLE_S, totalS);
      if (next > toS + 0.01) break;
      const share = Math.min(1, (next - fromS) / durationS);
      hr += (EFFORT_HR[easing] * MAX_HR - hr) * (1 - Math.exp(-(next - t) / HR_LAG_S));
      const drift = Math.max(0, next - DRIFT_FROM_S) / DRIFT_S;
      t = next;
      track.push({
        t,
        d: round1(fromM + distanceM * covered(share, durationS)),
        hr: Math.round(hr + drift + (random() - 0.5) * 2),
      });
    }
    fromS = toS;
    fromM += distanceM;
  }
  return track;
}

// The rating (1-10) the runner gives the run. A session the pace check counts stays between its
// "easy" and "hard" ratings, so the ratings alone suggest no new paces
function ratingOf(session: RunSession, segments: readonly Segment[]): number {
  if (session.templateId === 'time-trial-5k') return 9;
  const total = (of: (s: Segment) => number) => segments.reduce((sum, s) => sum + of(s), 0);
  const mean = total((s) => s.step.target.effort * s.durationS) / total((s) => s.durationS);
  const rating = Math.round(mean) + 1;
  return countsForPaceCheck(session) ? Math.min(7, Math.max(6, rating)) : rating;
}

export function simulateRun(
  session: RunSession,
  options: { id: string; unit: DistanceUnit; seed: number; speedFactor?: number },
): { run: FoundRun; workout: WatchWorkout } {
  const { id, unit, seed, speedFactor = 1 } = options;
  const random = seeded(seed);
  const steps = [
    session.warmup,
    ...session.blocks.flatMap((b) => Array.from({ length: b.repeat }, () => b.steps).flat()),
    session.cooldown,
  ].filter((step) => step !== undefined);
  const segments = steps.map((step) => {
    const factor = step.target.pace ? speedFactor : 1;
    const kph = plannedKphOf(step) * factor * (1 + (random() - 0.5) * SPEED_SPREAD);
    return { step, ...ran(step, kph) };
  });
  const track = trackOf(segments, random);
  const { t: movingS, d: distanceM } = track.at(-1) as FoundTrackPoint;
  const elapsedS = Math.ceil(movingS + random() * 90);
  const weekend = ['sat', 'sun'].includes(weekdayOf(session.date));
  const start = localInstant(session.date, weekend ? 9 : 6, Math.floor(random() * 45));
  const climbM = (distanceM / 1000) * (4 + random() * 6);
  return {
    workout: watchWorkout(session, 'outdoor', unit),
    run: {
      workoutId: id,
      planId: id,
      start: start.toISOString(),
      end: new Date(start.getTime() + elapsedS * 1000).toISOString(),
      indoor: false,
      distanceM,
      movingS,
      elapsedS,
      steps: segments.map(({ durationS, distanceM }) => ({ durationS, distanceM })),
      effort: ratingOf(session, segments),
      track,
      source: DEMO_SOURCE,
      ascentM: Math.round(climbM),
      descentM: Math.round(climbM * (0.9 + random() * 0.2)),
    },
  };
}
