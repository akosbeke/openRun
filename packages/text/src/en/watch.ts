import { kphPer } from '@openrun/engine';
import type { DistanceUnit, StepCode, StepLabel } from '@openrun/engine';

const STEP_NAMES: Record<StepCode, string> = {
  warmup: 'Warm-up',
  run: 'Run',
  walk: 'Walk',
  recover: 'Recover',
  cooldown: 'Cool-down',
};

const speed = (kph: number, unit: DistanceUnit): string =>
  `${(kph / kphPer(unit)).toFixed(1)} ${unit === 'mi' ? 'mph' : 'km/h'}`;

// "Run 11.4 km/h", "Warm-up, up to 6.0 mph"
export function watchStep(label: StepLabel): string {
  const name = STEP_NAMES[label.step];
  if (label.unit === undefined) return name;
  return label.kph !== undefined
    ? `${name} ${speed(label.kph, label.unit)}`
    : `${name}, up to ${speed(label.maxKph, label.unit)}`;
}
