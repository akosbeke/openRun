import { textFor } from '@plansays/text';
import * as engine from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';
import { afterEach, vi } from 'vitest';
import { FIXTURES, describeRequest, generateFromJson } from './planSource';

const text = textFor('en');

const ids = [
  'benchmark',
  'runWalkFirstTimer',
  'beginner5k',
  'half205Hilly',
  'marathon315',
  'firstMarathonInjury',
  'baseOpenEnded',
  'recoveryAfterMarathon',
];

const fixture = (id: string) => {
  const f = FIXTURES.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};

afterEach(() => vi.restoreAllMocks());

describe('FIXTURES', () => {
  it('lists the eight example requests in order', () => {
    expect(FIXTURES.map((f) => f.id)).toEqual(ids);
  });

  it('generates a plan for every fixture', () => {
    for (const f of FIXTURES) {
      expect(generateFromJson(JSON.stringify(f.request), 'km').ok, f.id).toBe(true);
    }
  });
});

describe('describeRequest', () => {
  it('describes a race request with distance, date and level', () => {
    expect(describeRequest(fixture('benchmark').request, 'km', text)).toBe(
      'Race · 10K · 24 Jan 2027 · level 4',
    );
  });

  it('labels a custom distance in the unit', () => {
    const r = fixture('benchmark').request;
    if (r.kind !== 'race') throw new Error('expected race');
    const custom: PlanRequest = { ...r, race: { ...r.race, distance: { customM: 15000 } } };
    expect(describeRequest(custom, 'km', text)).toBe('Race · 15 km · 24 Jan 2027 · level 4');
    expect(describeRequest(custom, 'mi', text)).toBe('Race · 9.3 mi · 24 Jan 2027 · level 4');
  });

  it('describes open-ended base, run/walk and recovery', () => {
    expect(describeRequest(fixture('baseOpenEnded').request, 'km', text)).toMatch(
      /^Base · open-ended · level \d$/,
    );
    expect(describeRequest(fixture('runWalkFirstTimer').request, 'km', text)).toBe(
      'Run/walk · level 1',
    );
    expect(describeRequest(fixture('recoveryAfterMarathon').request, 'km', text)).toMatch(
      /^Recovery · after marathon · level \d$/,
    );
  });

  it('describes a base request with a week count', () => {
    const r = fixture('baseOpenEnded').request;
    if (r.kind !== 'base') throw new Error('expected base');
    expect(
      describeRequest({ ...r, base: { ceilingKm: r.base.ceilingKm, weeks: 8 } }, 'km', text),
    ).toMatch(/^Base · 8 weeks · level \d$/);
  });
});

describe('generateFromJson', () => {
  it('reports invalid JSON', () => {
    const g = generateFromJson('{', 'km');
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.message.startsWith('Not valid JSON')).toBe(true);
  });

  it('names the field of an unknown key', () => {
    const json = JSON.stringify({ ...fixture('benchmark').request, extra: 1 });
    const g = generateFromJson(json, 'km');
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.message).toContain('extra');
  });

  it('gives just the message for a top-level error', () => {
    const g = generateFromJson('null', 'km');
    expect(g).toEqual({ ok: false, message: 'must be an object' });
  });

  it('does not report an engine SyntaxError as invalid JSON', () => {
    vi.spyOn(engine, 'generatePlan').mockImplementation(() => {
      throw new SyntaxError('engine bug');
    });
    expect(() => generateFromJson(JSON.stringify(fixture('benchmark').request), 'km')).toThrow(
      'engine bug',
    );
  });

  it('returns the request and plan on success', () => {
    const g = generateFromJson(JSON.stringify(fixture('benchmark').request), 'km');
    expect(g.ok && g.plan.weeks.length).toBeGreaterThan(0);
  });

  it('plans in the unit it is given, whatever the request says', () => {
    const request = fixture('benchmark').request;
    const unitOf = (r: PlanRequest, unit: 'km' | 'mi') => {
      const g = generateFromJson(JSON.stringify(r), unit);
      if (!g.ok) throw new Error(g.message);
      expect(g.plan.request.unit).toBe(g.request.unit);
      return g.request.unit;
    };
    expect(unitOf(request, 'mi')).toBe('mi');
    expect(unitOf({ ...request, unit: 'mi' }, 'km')).toBeUndefined();
  });

  it('gives just the message for a top-level error in miles', () => {
    expect(generateFromJson('null', 'mi')).toEqual({ ok: false, message: 'must be an object' });
  });
});
