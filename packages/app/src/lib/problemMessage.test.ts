import { EngineError, InvalidRequestError, PlanInvariantError } from '@plansays/engine';
import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { useProblem } from './problemMessage';
import type { OwnMessages } from './problemMessage';

const say = (e: unknown, own?: OwnMessages) => {
  const { result } = renderHook(() => useProblem());
  act(() => result.current[1](e, own && (() => own)));
  return result.current[0];
};
const GENERAL = "This change can't be applied. Your plan is unchanged.";

const tooLong = new InvalidRequestError('trip.end', 'a trip lasts at most 28 days', {
  code: 'trip-too-long',
  params: { days: 28 },
});

describe('useProblem', () => {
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
    ['a request error', new InvalidRequestError('race.date', 'secret'), 'invalid race.date'],
    [
      'a broken plan rule',
      new PlanInvariantError('growth', 5, 'secret'),
      'rule growth broken in week 5',
    ],
    ['an internal fault', new EngineError('secret'), 'engine fault'],
  ])(
    'shows the general line for %s without a problem, and logs it once without its message',
    (_, e, what) => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(say(e)).toBe(GENERAL);
      expect(logged).toHaveBeenCalledExactlyOnceWith(`An engine error without a problem: ${what}`);
      logged.mockRestore();
    },
  );

  it('has no sentence before a problem or once it is cleared', () => {
    const { result } = renderHook(() => useProblem());
    expect(result.current[0]).toBeUndefined();
    act(() => result.current[1](tooLong));
    expect(result.current[0]).toBeDefined();
    act(() => result.current[1](undefined));
    expect(result.current[0]).toBeUndefined();
  });

  it('rethrows what is not an engine error', () => {
    expect(() => say(new TypeError('boom'))).toThrow(TypeError);
  });
});

// Every file that reads a `.message`, with what happens to it. Only the developer view shows an
// engine's
const READS_A_MESSAGE: Record<string, string> = {
  '../screens/setup/steps/PreviewStep.tsx': 'made by setupMessage',
  '../screens/setup/steps/StartStep.tsx': 'made by setupMessage',
  '../screens/Picker.tsx': 'the developer view',
  './planSource.ts': 'the developer view',
  './planStore.ts': 'kept beside an unreadable plan and never shown',
  './watch/indoor.ts': 'console only',
  './export/useExport.ts': 'console only',
  './import/activityImport.ts': 'console only',
  './import/importState.ts': 'console only',
  './restore/run.ts': 'console only',
  '../demo/launch.ts': 'console only',
};

describe('the sentences of the app', () => {
  const sources = import.meta.glob<string>('../**/*.{ts,tsx}', {
    eager: true,
    query: '?raw',
    import: 'default',
  });

  it('are never made from an engine message', () => {
    const own = Object.entries(sources).filter(([path]) => !/\.test\.tsx?$|\/test\//.test(path));
    expect(own.length).toBeGreaterThan(100);
    const reads = own.filter(([, source]) => /\.message\b/.test(source)).map(([path]) => path);
    expect(reads.sort()).toEqual(Object.keys(READS_A_MESSAGE).sort());
  });
});
