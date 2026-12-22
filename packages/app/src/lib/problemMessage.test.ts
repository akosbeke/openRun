import { EngineError, InvalidRequestError, PlanInvariantError } from '@openrun/engine';
import { textFor } from '@openrun/text';
import { vi } from 'vitest';
import { problemMessage } from './problemMessage';
import type { OwnMessages } from './problemMessage';

const say = (e: unknown, own?: OwnMessages) => problemMessage(e, textFor('en'), 'km', own);
const GENERAL = "This change can't be applied. Your plan is unchanged.";

const tooLong = new InvalidRequestError('trip.end', 'a trip lasts at most 28 days', {
  code: 'trip-too-long',
  params: { days: 28 },
});

describe('problemMessage', () => {
  it('words the problem and logs nothing', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(say(tooLong)).toBe('A trip can be up to 28 days. For longer, start a new plan.');
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("prefers the screen's own sentence", () => {
    expect(say(tooLong, { 'trip-too-long': 'Too long.' })).toBe('Too long.');
    expect(say(tooLong, { 'trip-too-long': ({ params }) => `Over ${params.days}.` })).toBe(
      'Over 28.',
    );
    expect(say(tooLong, { 'trip-on-race': 'Too long.' })).not.toBe('Too long.');
  });

  it.each([
    ['a request error', new InvalidRequestError('race.date', 'must be an object')],
    ['a broken plan rule', new PlanInvariantError('growth', 5, 'too steep')],
    ['an internal fault', new EngineError('No return ramp band for 30 days off')],
  ])('shows the general line for %s without a problem, and logs it once', (_, e) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(say(e)).toBe(GENERAL);
    expect(logged).toHaveBeenCalledExactlyOnceWith(e);
    logged.mockRestore();
  });

  it('rethrows what is not an engine error', () => {
    expect(() => say(new TypeError('boom'))).toThrow(TypeError);
  });
});

describe('the sentences of the app', () => {
  // Raw, so a screen that reads an engine message again is caught
  const sources = import.meta.glob<string>('../**/*.{ts,tsx}', {
    eager: true,
    query: '?raw',
    import: 'default',
  });

  it('are never made from an engine message or its field', () => {
    const own = Object.entries(sources).filter(([path]) => !/\.test\.tsx?$|\/test\//.test(path));
    expect(own.length).toBeGreaterThan(100);
    const found = own.filter(([, source]) =>
      /plainFields|SUBJECTS|DATE_MESSAGES|FIELD_MESSAGES|message\.(includes|match|startsWith)\(/.test(
        source,
      ),
    );
    expect(found.map(([path]) => path)).toEqual([]);
  });
});
