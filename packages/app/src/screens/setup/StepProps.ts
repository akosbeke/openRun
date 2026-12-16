import type { DistanceUnit } from '@openrun/engine';
import type { SetupDraft } from '../../lib/setup/draft';
import type { DraftPatch } from './useSetupDraft';

export type StepProps = {
  draft: SetupDraft;
  update: (patch: DraftPatch) => void;
  // Only in the first setup; a later one uses the app unit
  onUnit?: ((unit: DistanceUnit) => void) | undefined;
};

// Sets one answer, or removes it when the value is undefined, so an unset answer has no key
export function setAnswer<T extends object, K extends keyof T & string>(
  answers: T,
  key: K,
  value: T[K] | undefined,
): T {
  const rest = Object.fromEntries(Object.entries(answers).filter(([k]) => k !== key));
  return (value === undefined ? rest : { ...rest, [key]: value }) as T;
}
