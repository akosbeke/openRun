import { EngineError, InvalidRequestError, PlanInvariantError } from '@openrun/engine';
import type { DistanceUnit } from '@openrun/engine';

// Subjects for the request fields an answered draft can still get wrong; others fall back to the field's last name
// A plan invariant broken by the engine's own output is a bug, not something the runner can fix
export const ENGINE_BUG_MESSAGE = "This change can't be applied. Your plan is unchanged.";

const SUBJECTS: Record<string, string> = {
  'race.date': 'the race date',
  'race.goalTimeS': 'goal time',
  'recoveringFrom.date': 'the race date',
  'fitness.results.date': 'the result date',
  'runner.longRunDay': 'the long run day',
  'strength.sessionsPerWeek': 'strength sessions per week',
  'trip.start': 'the start date',
  'window.start': 'the start date',
  'entry.date': 'the run date',
  'entry.repKph': 'rep speed',
};

// The engine's goal pace range, 2:30 to 15:00 per km, rounded inwards in miles
export const goalPaceMessage = (unit: DistanceUnit): string =>
  unit === 'mi'
    ? 'Goal time must give a pace from 4:02 to 24:08 per mile.'
    : 'Goal time must give a pace from 2:30 to 15:00 per km.';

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

// The line a sheet shows for an engine error; anything that is not an engine error is rethrown
export function engineErrorMessage(e: unknown, fieldMessages: Record<string, string> = {}): string {
  if (e instanceof InvalidRequestError) return fieldMessages[e.field] ?? invalidMessage(e);
  if (e instanceof PlanInvariantError) {
    console.error(e);
    return ENGINE_BUG_MESSAGE;
  }
  if (e instanceof EngineError) {
    // Any other engine error is an internal fault: keep a trace of it
    console.error(e);
    return e.message;
  }
  throw e;
}
