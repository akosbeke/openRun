import type { PlanKind } from '@plansays/engine';
import type { DraftResult, SetupDraft } from './draft';
import type { SetupStep } from '@plansays/text';

const TAIL: readonly SetupStep[] = ['start', 'strength', 'style', 'preview'];

export function stepsFor(kind: PlanKind | undefined): readonly SetupStep[] {
  switch (kind) {
    case undefined:
      return ['kind'];
    case 'race':
      return ['kind', 'race', 'you', 'week', 'fitness', ...TAIL];
    case 'runWalk':
      return ['kind', 'you', 'week', 'runWalk', ...TAIL];
    case 'base':
      return ['kind', 'base', 'you', 'week', 'fitness', ...TAIL];
    case 'recovery':
      return ['kind', 'recovery', 'you', 'week', 'fitness', ...TAIL];
  }
}

const resultComplete = (r: DraftResult): boolean =>
  r.distanceM > 0 && r.timeS > 0 && r.date !== undefined;

function fitnessValid(f: SetupDraft['fitness']): boolean {
  if (f?.result === undefined || f.weeklyVolumeKm === undefined || f.longestRunKm === undefined) {
    return false;
  }
  if (f.result !== 'none' && !resultComplete(f.result)) return false;
  return f.longer === undefined || resultComplete(f.longer);
}

function strengthValid(s: SetupDraft['strength']): boolean {
  if (s?.mode === 'off') return true;
  const sessions = s?.sessionsPerWeek ?? 0;
  return (
    s?.mode === 'checklist' &&
    sessions >= 1 &&
    (s.availableDays?.length ?? 0) >= sessions &&
    s.legDay !== undefined &&
    s.focus !== undefined &&
    s.minutes !== undefined &&
    s.equipment !== undefined
  );
}

function weekValid(w: SetupDraft['week']): boolean {
  return (
    (w?.runsPerWeek ?? 0) >= 1 &&
    w?.longRunDay !== undefined &&
    (w.availableDays?.includes(w.longRunDay) ?? false)
  );
}

function ownAnswerValid(d: SetupDraft, step: SetupStep): boolean {
  switch (step) {
    case 'kind':
      return d.kind !== undefined;
    case 'race':
      return (
        d.race?.date !== undefined &&
        d.race.distance !== undefined &&
        d.race.elevation !== undefined &&
        d.race.goalTimeS !== null
      );
    case 'base':
      return d.base?.ceilingKm !== undefined && d.base.weeks !== undefined;
    case 'recovery':
      return d.recovery?.distance !== undefined && d.recovery.date !== undefined;
    case 'you':
      return d.you?.level !== undefined && d.you.injuryHistory !== undefined;
    case 'week':
      return weekValid(d.week);
    case 'fitness':
      return fitnessValid(d.fitness);
    case 'runWalk':
      return (d.runWalk?.minutes ?? -1) >= 0;
    case 'start':
      return d.startDate !== undefined;
    case 'strength':
      return strengthValid(d.strength);
    case 'style':
      return d.style !== undefined;
    case 'preview':
      return true;
  }
}

export function stepValid(d: SetupDraft, step: SetupStep): boolean {
  const path = stepsFor(d.kind);
  const at = path.indexOf(step);
  if (at === -1) return false;
  if (step === 'preview') return path.slice(0, at).every((s) => ownAnswerValid(d, s));
  return ownAnswerValid(d, step);
}

export function firstIncomplete(d: SetupDraft): SetupStep {
  return stepsFor(d.kind).find((s) => !stepValid(d, s)) ?? 'preview';
}

export function nextStep(d: SetupDraft, step: SetupStep): SetupStep | undefined {
  const path = stepsFor(d.kind);
  const at = path.indexOf(step);
  return at === -1 ? undefined : path[at + 1];
}

export function prevStep(d: SetupDraft, step: SetupStep): SetupStep | undefined {
  const path = stepsFor(d.kind);
  const at = path.indexOf(step);
  return at <= 0 ? undefined : path[at - 1];
}

export function canOpen(d: SetupDraft, step: SetupStep): boolean {
  const path = stepsFor(d.kind);
  const at = path.indexOf(step);
  return at !== -1 && path.slice(0, at).every((s) => stepValid(d, s));
}

const WEEK_FIELDS = ['availableDays', 'runsPerWeek', 'longRunDay'];

export type AnswerStep = Exclude<SetupStep, 'kind' | 'preview'>;

// The step whose answer an engine error about a request field (e.g. 'runner.runsPerWeek') points at
export function stepForField(field: string, kind: PlanKind): AnswerStep {
  const [head, sub = ''] = field.split(/[.[]/);
  switch (head) {
    case 'race':
      return 'race';
    case 'base':
      return 'base';
    case 'recoveringFrom':
      return 'recovery';
    case 'runner':
      if (WEEK_FIELDS.includes(sub)) return 'week';
      return sub === 'canRunContinuouslyMinutes' ? 'runWalk' : 'you';
    case 'fitness':
      return kind === 'runWalk' ? 'runWalk' : 'fitness';
    case 'strength':
      return 'strength';
    case 'style':
      return 'style';
    default:
      return 'start';
  }
}
