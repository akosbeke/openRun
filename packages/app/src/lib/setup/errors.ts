import type { DistanceUnit } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { problemMessage } from '../problemMessage';
import type { OwnMessages } from '../problemMessage';

const OWN: OwnMessages = {
  // No plan was changed here
  general: 'No plan can be made from these answers.',
  'result-unrealistic': 'Results is not a realistic running result.',
};

// The line setup shows for an answer the engine refuses
export const setupMessage = (
  e: unknown,
  text: Text,
  unit: DistanceUnit,
  own?: OwnMessages,
): string => problemMessage(e, text, unit, { ...OWN, ...own });
