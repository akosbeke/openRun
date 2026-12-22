import { InvalidRequestError } from '@openrun/engine';
import type { RunNameId } from '@openrun/engine';

export const RUN_NAMES: Record<RunNameId, string> = {
  easy: 'Easy run',
  'recovery-run': 'Recovery run',
  'easy-strides': 'Easy run with strides',
  'fartlek-light': 'Light fartlek',
  'hill-sprints': 'Short hill sprints',
  'fartlek-structured': 'Structured fartlek',
  'hill-repeats': 'Hill repeats',
  'reps-200': '200 m reps',
  'reps-400': '400 m reps',
  'intervals-800': '800 m intervals',
  'intervals-1000': 'Kilometre intervals',
  'intervals-1000m': '1000 m intervals',
  'intervals-1200': '1200 m intervals',
  'intervals-3min': 'Three-minute intervals',
  pyramid: 'Pyramid',
  'cruise-1k': 'Cruise kilometres',
  'cruise-1mi': 'Cruise miles',
  'cruise-2k': 'Cruise 2 km',
  'cruise-1.5mi': 'Cruise 1.5 miles',
  'tempo-continuous': 'Continuous tempo',
  'tempo-split': 'Split tempo',
  'threshold-speed': 'Threshold, then speed',
  progression: 'Progression run',
  'marathon-pace': 'Marathon-pace run',
  'long-easy': 'Long run',
  'long-progressive': 'Progressive long run',
  'long-fast-finish': 'Long run, fast finish',
  'long-mp-blocks': 'Long run with marathon-pace blocks',
  'time-trial-5k': '5K time trial',
  sharpener: 'Race-week sharpener',
  'run-walk': 'Run/walk',
  'easy-walk': 'Easy walk',
};

export function runName(id: RunNameId): string {
  // A plan read back from storage may name a session this version does not know
  if (!Object.hasOwn(RUN_NAMES, id)) {
    throw new InvalidRequestError('templateId', `Unknown template "${id}"`);
  }
  return RUN_NAMES[id];
}

export const lowerFirst = (name: string): string =>
  `${name.charAt(0).toLowerCase()}${name.slice(1)}`;

// The names with a comma, which would break the sentence around them
const IN_SENTENCE: Partial<Record<RunNameId, string>> = {
  'threshold-speed': 'threshold and speed run',
  'long-fast-finish': 'long run with a fast finish',
};

// "Add the effort for your ___"
export const runNameInSentence = (id: RunNameId): string => {
  const name = lowerFirst(runName(id));
  return IN_SENTENCE[id] ?? name;
};
