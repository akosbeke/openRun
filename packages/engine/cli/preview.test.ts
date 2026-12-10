import { RUNNERS } from '../src/fixtures/runners.js';
import { generatePlan } from '../src/generate.js';
import type { PlanRequest } from '../src/types.js';
import { formatPlan } from './preview.js';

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
});
