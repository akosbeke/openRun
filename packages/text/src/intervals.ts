import { MILE_M, watchWorkout } from '@plansays/engine';
import type { DistanceUnit, RunSession, Step, WatchMode, WatchStep } from '@plansays/engine';
import type { Text } from './text.js';

type Mark = 'warmup' | 'recovery' | 'cooldown';

// In intervals.icu "m" is minutes, and the decimal sign is a point in every language
function lengthOf({ goal, goalUnit }: WatchStep): string | undefined {
  switch (goal.type) {
    case 'open':
      return undefined;
    case 'time': {
      const total = Math.round(goal.seconds);
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return `${minutes > 0 ? `${minutes}m` : ''}${seconds > 0 || minutes === 0 ? `${seconds}s` : ''}`;
    }
    case 'distance': {
      if (goalUnit === 'mi') return `${Math.round((goal.metres / MILE_M) * 2) / 2}mi`;
      const metres = Math.round(goal.metres);
      return metres >= 1000 && metres % 100 === 0 ? `${metres / 1000}km` : `${metres}mtr`;
    }
  }
}

// The words of a run as an intervals.icu workout: a note, an empty line and the steps, which it reads
// from the text. Nothing for a run with an open step, which has no length to send
export function intervalsWords(
  run: RunSession,
  mode: WatchMode,
  unit: DistanceUnit,
  text: Text,
): { name: string; description: string } | undefined {
  const { format } = text;
  const pace = (sPerKm: number) => format.pace(sPerKm, unit);
  const per = format.paceUnit(unit);

  // sent: the same step as the Apple Watch gets it
  const line = (step: Step, sent: WatchStep, mark?: Mark): string | undefined => {
    const length = lengthOf(sent);
    if (length === undefined) return undefined;
    const { pace: range, paceCeiling } = step.target;
    const outdoor = mode === 'outdoor';
    // Without the brackets intervals.icu takes the pace out of the name
    const limit =
      outdoor && !range && paceCeiling !== undefined
        ? ` (${text.watchLimit(`${pace(paceCeiling)}${per}`)})`
        : '';
    const target = outdoor && range ? ` ${pace(range.slow)}-${pace(range.fast)}${per} Pace` : '';
    const intensity = mark === undefined ? '' : ` intensity=${mark}`;
    return `- ${text.watchStep(sent.label)}${limit} ${length}${target}${intensity}`;
  };

  const workout = watchWorkout(run, mode, unit);
  const parts: (string | undefined)[][] = [];
  if (run.warmup && workout.warmup) parts.push([line(run.warmup, workout.warmup, 'warmup')]);
  run.blocks.forEach(({ repeat, steps }, i) => {
    const sent = workout.blocks[i]?.steps ?? [];
    // The walks of a walk are the training itself
    const hasWork = sent.some((s) => s.purpose === 'work');
    const lines = sent.map((s, j) =>
      line(steps[j] as Step, s, hasWork && s.purpose === 'recovery' ? 'recovery' : undefined),
    );
    const last = parts.at(-1);
    if (repeat > 1) parts.push([`${repeat}x`, ...lines]);
    else if (i > 0 && run.blocks[i - 1]?.repeat === 1 && last) last.push(...lines);
    else parts.push(lines);
  });
  if (run.cooldown && workout.cooldown) {
    parts.push([line(run.cooldown, workout.cooldown, 'cooldown')]);
  }
  if (parts.flat().includes(undefined)) return undefined;

  const { nameId, purpose } = run;
  const note = text.reason({ code: 'SESSION_PURPOSE', params: { nameId, purpose } }, unit);
  return {
    name: text.runName(nameId),
    // A repeat needs an empty line before and after it
    description: [note, ...parts.map((lines) => lines.join('\n'))].join('\n\n'),
  };
}
