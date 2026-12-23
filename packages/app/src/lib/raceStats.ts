import { fitnessBasis } from '@plansays/engine';
import type { DistanceUnit, IsoDate, Plan } from '@plansays/engine';
import type { FitnessSource, Text } from '@plansays/text';

function fitnessSource(plan: Plan, result: ReturnType<typeof fitnessBasis>): FitnessSource {
  if (plan.profile.vdotEstimated || !result) return { from: 'level' };
  const { source } = result;
  if (source === undefined) return { from: 'entered', race: result };
  switch (source) {
    case 'tuneUp': {
      const tuneUp = plan.weeks
        .flatMap((w) => w.sessions)
        .find((s) => s.kind === 'tuneUp' && s.date === result.date);
      return tuneUp?.kind === 'tuneUp'
        ? { from: 'tuneUp', race: tuneUp, inPlan: true }
        : { from: 'tuneUp', race: result, inPlan: false };
    }
    case 'timeTrial':
    case 'training':
      return { from: source, date: result.date };
  }
}

// Says where "Fitness today" comes from, and whether a coming time trial will check it. use: how the
// first line is read
export function fitnessSourceLines(
  plan: Plan,
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
  use: 'ownLine' | 'inSentence' = 'inSentence',
): string[] {
  const { fitness } = text.progress;
  const result = fitnessBasis(plan.request);
  const first = fitness.source(fitnessSource(plan, result), use, unit);
  if (result?.source) return [first];
  const trial = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.templateId === 'time-trial-5k' && s.date >= today);
  return trial ? [first, fitness.timeTrialCheck(trial.date)] : [first];
}
