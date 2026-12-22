import { InvalidRequestError } from '@openrun/engine';

// The words for a code, which in a stored plan may be one this version does not know
export function wordFor<Code extends string>(
  words: Record<Code, string>,
  code: Code,
  field: string,
  unknown: string,
): string {
  if (!Object.hasOwn(words, code)) throw new InvalidRequestError(field, unknown);
  return words[code];
}

export const runNameFor = <Id extends string>(names: Record<Id, string>, id: Id): string =>
  wordFor(names, id, 'templateId', `Unknown template "${id}"`);

export const strengthWordFor = <Code extends string>(
  words: Record<Code, string>,
  code: Code,
  what: 'type' | 'intensity',
): string => wordFor(words, code, 'reason.params', `names an unknown strength ${what}`);
