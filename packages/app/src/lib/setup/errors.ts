import type { DistanceUnit } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { errorText } from '../problemMessage';
import type { OwnMessages } from '../problemMessage';

// The line setup shows for an answer the engine refuses
export const setupMessage = (
  e: unknown,
  text: Text,
  unit: DistanceUnit,
  own?: OwnMessages,
): string => errorText(e, text, unit, { ...text.setup.problem, ...own });
