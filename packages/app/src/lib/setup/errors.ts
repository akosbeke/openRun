import type { InvalidRequestError } from '@openrun/engine';

// Subjects for the request fields an answered draft can still get wrong; others fall back to the field's last name
// A plan invariant broken by the engine's own output is a bug, not something the runner can fix
export const ENGINE_BUG_MESSAGE = "This change can't be applied. Your plan is unchanged.";

const SUBJECTS: Record<string, string> = {
  'race.date': 'the race date',
  'recoveringFrom.date': 'the race date',
  'fitness.results.date': 'the result date',
  'runner.longRunDay': 'the long run day',
  'strength.sessionsPerWeek': 'strength sessions per week',
};

const words = (id: string) =>
  id
    .split('.')
    .flatMap((part) => part.split(/(?=[A-Z])/))
    .join(' ')
    .toLowerCase();

const capitalize = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

// Engine messages name other fields as identifiers ('startDate', 'race.date'); say them in words
function plainFields(message: string): string {
  return message.replace(/\b[a-z]+(?:\.[a-z]+|[A-Z][a-z]+)+\b/g, (id) => `the ${words(id)}`);
}

// One plain sentence for an engine request error, without field identifiers
export function invalidMessage(e: InvalidRequestError): string {
  const path = e.field.replace(/\[\d+\]/g, '');
  const leaf = path.split('.').pop() ?? '';
  const subject = SUBJECTS[path] ?? words(leaf);
  return capitalize(`${subject === '' ? '' : `${subject} `}${plainFields(e.message)}.`);
}
