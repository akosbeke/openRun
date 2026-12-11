import * as engine from '@openrun/engine';
import type { PlanRequest } from '@openrun/engine';
import { afterEach, vi } from 'vitest';
import {
  FIXTURES,
  describeRequest,
  generateFromJson,
  loadRequest,
  saveRequest,
  STORAGE_KEY,
} from './planSource';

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
      expect(generateFromJson(JSON.stringify(f.request)).ok, f.id).toBe(true);
    }
  });
});

describe('describeRequest', () => {
  it('describes a race request with distance, date and level', () => {
    expect(describeRequest(fixture('benchmark').request)).toBe(
      'Race · 10K · 24 Jan 2027 · level 4',
    );
  });

  it('labels a custom distance in km', () => {
    const r = fixture('benchmark').request;
    if (r.kind !== 'race') throw new Error('expected race');
    const custom: PlanRequest = { ...r, race: { ...r.race, distance: { customM: 15000 } } };
    expect(describeRequest(custom)).toBe('Race · 15 km · 24 Jan 2027 · level 4');
  });

  it('describes open-ended base, run/walk and recovery', () => {
    expect(describeRequest(fixture('baseOpenEnded').request)).toMatch(
      /^Base · open-ended · level \d$/,
    );
    expect(describeRequest(fixture('runWalkFirstTimer').request)).toBe('Run/walk · level 1');
    expect(describeRequest(fixture('recoveryAfterMarathon').request)).toMatch(
      /^Recovery · after marathon · level \d$/,
    );
  });

  it('describes a base request with a week count', () => {
    const r = fixture('baseOpenEnded').request;
    if (r.kind !== 'base') throw new Error('expected base');
    expect(describeRequest({ ...r, base: { ceilingKm: r.base.ceilingKm, weeks: 8 } })).toMatch(
      /^Base · 8 weeks · level \d$/,
    );
  });
});

describe('generateFromJson', () => {
  it('reports invalid JSON', () => {
    const g = generateFromJson('{');
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.message.startsWith('Not valid JSON')).toBe(true);
  });

  it('names the field of an unknown key', () => {
    const json = JSON.stringify({ ...fixture('benchmark').request, extra: 1 });
    const g = generateFromJson(json);
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.message).toContain('extra');
  });

  it('gives just the message for a top-level error', () => {
    const g = generateFromJson('null');
    expect(g).toEqual({ ok: false, message: 'must be an object' });
  });

  it('does not report an engine SyntaxError as invalid JSON', () => {
    vi.spyOn(engine, 'generatePlan').mockImplementation(() => {
      throw new SyntaxError('engine bug');
    });
    expect(() => generateFromJson(JSON.stringify(fixture('benchmark').request))).toThrow(
      'engine bug',
    );
  });

  it('returns the request and plan on success', () => {
    const g = generateFromJson(JSON.stringify(fixture('benchmark').request));
    expect(g.ok && g.plan.weeks.length).toBeGreaterThan(0);
  });
});

describe('loadRequest', () => {
  it('reports none when nothing is stored', () => {
    expect(loadRequest({ getItem: () => null })).toEqual({ status: 'none' });
  });

  it('reports invalid with the reason when the stored value is corrupt', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = loadRequest({ getItem: () => 'garbage' });
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.message).toMatch(/^Not valid JSON/);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('reports invalid with the engine message when the stored request is rejected', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = loadRequest({ getItem: () => '{"kind":"race"}' });
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.message).not.toMatch(/^Not valid JSON/);
  });

  it.each(['null', '42', '"x"', '[]'])(
    'reports invalid when the stored value %s is not an object',
    (stored) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const r = loadRequest({ getItem: () => stored });
      expect(r.status).toBe('invalid');
    },
  );

  it('restores a stored request', () => {
    const stored = fixture('marathon315').request;
    const r = loadRequest({ getItem: () => JSON.stringify(stored) });
    expect(r.status === 'ok' && r.request).toEqual(stored);
  });

  it('reads the key that saveRequest writes', () => {
    const data = new Map<string, string>();
    saveRequest({ setItem: (k, v) => void data.set(k, v) }, fixture('beginner5k').request);
    expect(data.has(STORAGE_KEY)).toBe(true);
    const r = loadRequest({ getItem: (k) => data.get(k) ?? null });
    expect(r.status === 'ok' && r.request).toEqual(fixture('beginner5k').request);
  });
});
