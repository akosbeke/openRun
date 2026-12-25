import type { StepCode, StepLabel } from '@plansays/engine';
import type { Format } from '../format.js';
import { STEP_NAMES } from './names.js';

const LABELS: Record<StepCode, string> = {
  ...STEP_NAMES,
  warmup: 'Bemelegítés',
  cooldown: 'Levezetés',
};

// Short, as the Watch has one line for the name and its speed
const WITH_SPEED: Record<StepCode, string> = {
  ...STEP_NAMES,
  recover: 'Pih.',
  warmup: 'Bemel.',
  cooldown: 'Levez.',
};

// "Futás 11,4 km/h", "Bemel. max 9,7 km/h"
export const watchStep =
  (f: Format) =>
  (label: StepLabel): string => {
    if (label.unit === undefined) return LABELS[label.step];
    const name = WITH_SPEED[label.step];
    const { unit } = label;
    const speed = (kph: number) => f.measure(f.speedNumber(kph, unit), f.speedUnit(unit));
    return label.kph !== undefined
      ? `${name} ${speed(label.kph)}`
      : `${name} max ${speed(label.maxKph)}`;
  };

// The pace an easy step is not to be run faster than, after its name: "max. 6:10/km"
export const watchLimit = (pace: string): string => `max. ${pace}`;
