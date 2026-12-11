import type { SetupDraft } from '../../lib/setup/draft';

export type StepProps = {
  draft: SetupDraft;
  update: (patch: Partial<SetupDraft>) => void;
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
