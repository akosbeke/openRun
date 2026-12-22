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
  sessionId: 'this session',
  runId: 'this run',
  'run.id': 'this run',
  'run.date': 'the run date',
};

// The engine's goal pace range, 2:30 to 15:00 per km, rounded inwards in miles
export const goalPaceMessage = (unit: DistanceUnit): string =>
  unit === 'mi'
    ? 'Goal time must give a pace from 4:02 to 24:08 per mile.'
    : 'Goal time must give a pace from 2:30 to 15:00 per km.';

// The engine's most for each typed distance, rounded inwards in miles. The setup ceiling stepper
// stays within the engine's range, so it needs none
const MOST: Record<DistanceUnit, { weekly: string; longest: string; race: string }> = {
  km: { weekly: '300 km', longest: '100 km', race: '50 km' },
  mi: { weekly: '186 mi', longest: '62 mi', race: '31 mi' },
};

const setupMessages = (unit: DistanceUnit): Record<string, string> => ({
  'fitness.weeklyVolumeKm': `Weekly volume must be at most ${MOST[unit].weekly}.`,
  'fitness.longestRunKm': `Longest run must be at most ${MOST[unit].longest}.`,
  'race.distance.customM': `Race distance must be more than 0 and at most ${MOST[unit].race}.`,
  // The least distance depends on fitness, so it is not named
  'race.distance': 'Race distance is too short to predict a time for.',
  'race.goalTimeS': goalPaceMessage(unit),
});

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

// The line setup shows for an answer the engine refuses
export const setupMessage = (e: InvalidRequestError, unit: DistanceUnit): string =>
  setupMessages(unit)[e.field] ?? invalidMessage(e);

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
