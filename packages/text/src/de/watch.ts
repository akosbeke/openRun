import type { StepCode, StepLabel } from '@plansays/engine';
import type { Format } from '../format.js';
import { STEP_NAMES } from './names.js';

const LABELS: Record<StepCode, string> = {
  ...STEP_NAMES,
  warmup: 'Einlaufen',
  cooldown: 'Auslaufen',
};

// Short, as the Watch has one line for the name, "max." and the speed
const WITH_MAX: Record<StepCode, string> = {
  ...STEP_NAMES,
  run: 'Lauf',
  recover: 'Trab',
  warmup: 'Einl.',
  cooldown: 'Ausl.',
};

// "Laufen 11,4 km/h", "Einl. max. 9,7 km/h"
export const watchStep =
  (f: Format) =>
  (label: StepLabel): string => {
    if (label.unit === undefined) return LABELS[label.step];
    const { unit } = label;
    const speed = (kph: number) => f.measure(f.speedNumber(kph, unit), f.speedUnit(unit));
    return label.kph !== undefined
      ? `${LABELS[label.step]} ${speed(label.kph)}`
      : `${WITH_MAX[label.step]} max. ${speed(label.maxKph)}`;
  };

// The pace an easy step is not to be run faster than, after its name: "max. 6:10/km"
export const watchLimit = (pace: string): string => `max. ${pace}`;
