import type { StepCode, StepLabel } from '@openrun/engine';
import type { Format } from '../format.js';

const STEP_NAMES: Record<StepCode, string> = {
  warmup: 'Warm-up',
  run: 'Run',
  walk: 'Walk',
  recover: 'Recover',
  cooldown: 'Cool-down',
};

// "Run 11.4 km/h", "Warm-up, up to 6.0 mph"
export const watchStep =
  (f: Format) =>
  (label: StepLabel): string => {
    const name = STEP_NAMES[label.step];
    if (label.unit === undefined) return name;
    const { unit } = label;
    const speed = (kph: number) => f.measure(f.speedNumber(kph, unit), f.speedUnit(unit));
    return label.kph !== undefined
      ? `${name} ${speed(label.kph)}`
      : `${name}, up to ${speed(label.maxKph)}`;
  };
