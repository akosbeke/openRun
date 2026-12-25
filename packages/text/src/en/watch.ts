import type { StepCode, StepLabel } from '@plansays/engine';
import type { Format } from '../format.js';
import { STEP_NAMES } from './names.js';

const LABELS: Record<StepCode, string> = {
  ...STEP_NAMES,
  warmup: 'Warm-up',
  cooldown: 'Cool-down',
};

// "Run 11.4 km/h", "Warm-up, up to 6.0 mph"
export const watchStep =
  (f: Format) =>
  (label: StepLabel): string => {
    const name = LABELS[label.step];
    if (label.unit === undefined) return name;
    const { unit } = label;
    const speed = (kph: number) => f.measure(f.speedNumber(kph, unit), f.speedUnit(unit));
    return label.kph !== undefined
      ? `${name} ${speed(label.kph)}`
      : `${name}, up to ${speed(label.maxKph)}`;
  };

// The pace an easy step is not to be run faster than, after its name: "max 6:10/km"
export const watchLimit = (pace: string): string => `max ${pace}`;
