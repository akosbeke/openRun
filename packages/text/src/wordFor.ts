import { InvalidRequestError } from '@plansays/engine';

// The words for a code, which in a stored plan may be one this version does not know
export function wordFor<Code extends string, Word>(
  words: Record<Code, Word>,
  code: Code,
  field: string,
  unknown: string,
): Word {
  if (!Object.hasOwn(words, code)) throw new InvalidRequestError(field, unknown);
  return words[code];
}

export const runNameFor = <Id extends string, Word>(names: Record<Id, Word>, id: Id): Word =>
  wordFor(names, id, 'templateId', `Unknown template "${id}"`);

export const strengthWordFor = <Code extends string, Word>(
  words: Record<Code, Word>,
  code: Code,
  what: 'type' | 'intensity' | 'placement',
): Word => wordFor(words, code, 'reason.params', `names an unknown strength ${what}`);
