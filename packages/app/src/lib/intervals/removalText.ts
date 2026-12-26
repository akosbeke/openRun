import type { Text } from '@plansays/text';
import type { GarminSync } from './useIntervalsSync';

// How removing the runs went, whatever kept it from working
export const garminRemovalText = (
  removal: GarminSync['removal'],
  { removal: words }: Text['garmin'],
): string | undefined => removal && words[removal === 'offline' ? 'failed' : removal];
