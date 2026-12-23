/// <reference types="node" />
import { fileURLToPath } from 'node:url';
import { InvalidRequestError, PlanTooLongError, generatePlan } from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../engine/src/fixtures/runners.js';
import { errorText, formatPlan, main } from './preview.js';

const plan = generatePlan(RUNNERS.benchmark as PlanRequest);

describe('formatPlan', () => {
  const text = formatPlan(plan, { why: false });
  const lines = text.split('\n');

  it('shows the race date', () => {
    expect(text).toContain('2027-01-24');
  });

  it('prints one header row per week with total km', () => {
    const headers = lines.filter((l) => /^Week \d+/.test(l));
    expect(headers).toHaveLength(9);
    for (const h of headers) expect(h).toMatch(/\d+(\.\d)? km/);
  });

  it('marks week 4 as a cutback', () => {
    expect(lines.find((l) => l.startsWith('Week 4 '))).toContain('Cutback');
    expect(lines.find((l) => l.startsWith('Week 3 '))).not.toContain('Cutback');
  });

  it('prints explanations only with why', () => {
    expect(text).not.toContain('Why:');
    expect(formatPlan(plan, { why: true })).toContain('Why:');
  });

  it('prints strength rows with their type and intensity, and the race with its distance', () => {
    expect(lines).toContain(
      '  2026-11-26  thu  Strength                            lower, moderate',
    );
    expect(lines.find((l) => l.includes('2027-01-24'))).toMatch(/10K race\s+10\.0 km\s+E5$/);
  });

  it('ends with the explained warnings', () => {
    const at = lines.indexOf('Warnings');
    expect(at).toBeGreaterThan(0);
    expect(lines.slice(at + 1)).toHaveLength(plan.warnings.length);
    expect(lines.at(-1)).toMatch(/^ {2}Week 9: a light lower-body strength session became/);
  });

  it('prints a plan in miles with its distances and reasons in miles', () => {
    const request = {
      ...(RUNNERS.half205Hilly as PlanRequest),
      unit: 'mi' as const,
    };
    const miles = formatPlan(generatePlan(request), { why: true });
    expect(miles).toMatch(/^Week 1 .* \d+\.\d mi$/m);
    expect(miles).toMatch(/Half marathon\s+13\.1 mi/);
    expect(miles).toContain('Why: Cruise miles');
    expect(miles).not.toMatch(/\d km\b/);
  });

  it('shows minutes for a plan by time', () => {
    const runWalk = formatPlan(generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest), {
      why: false,
    });
    const [header, row] = runWalk.split('\n');
    expect(header).toMatch(/^Week 1 .* \d+ min$/);
    expect(row).toMatch(/Run\/walk\s+\d+ min\s+E2$/);
  });
});

describe('errorText', () => {
  it('names the field of a request error', () => {
    expect(errorText(new InvalidRequestError('runner.level', 'must be an integer'))).toBe(
      'InvalidRequestError: runner.level must be an integer',
    );
  });

  it('prints other engine errors without a stack', () => {
    expect(errorText(new PlanTooLongError('2027-01-04'))).toBe(
      'PlanTooLongError: Race is too far away; latest sensible start date is 2027-01-04',
    );
  });

  it('prints the stack of an unexpected error', () => {
    const e = new TypeError('boom');
    expect(errorText(e)).toBe(e.stack);
    expect(errorText(e)).toContain('preview.test.ts');
  });
});

describe('main', () => {
  const capture = (args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = main(
      args,
      (s) => out.push(s),
      (s) => err.push(s),
    );
    return { code, out: out.join('\n'), err: err.join('\n') };
  };

  it('prints usage and fails without a request file', () => {
    const { code, out, err } = capture(['--why']);
    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toBe('usage: preview <request.json> [--why]');
  });

  it('prints the plan of a request file', () => {
    const file = fileURLToPath(new URL('../../engine/fixtures/benchmark.json', import.meta.url));
    const { code, out, err } = capture([file]);
    expect(code).toBe(0);
    expect(err).toBe('');
    expect(out).toBe(formatPlan(plan, { why: false }));
  });

  it('fails on a file it cannot read', () => {
    const { code, err } = capture(['/nonexistent/request.json']);
    expect(code).toBe(1);
    expect(err).toContain('ENOENT');
  });
});
