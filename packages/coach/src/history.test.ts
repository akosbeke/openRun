/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { generatePlan } from '@plansays/engine';
import type { Plan, PlanRequest } from '@plansays/engine';
import type { ArchivedPlan } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRANTS, planOf } from './data.js';
import type { CoachData, Grants } from './data.js';
import { ENGLISH, noPlanData, raceData } from './fixtures.test-helpers.js';
import { PreviewBook } from './preview.js';
import { READ_TOOLS } from './readtools.js';
import { callTool, listTools } from './tool.js';

const call = (data: CoachData, grants: Grants = DEFAULT_GRANTS) =>
  callTool(
    READ_TOOLS,
    {
      data,
      text: ENGLISH,
      grants,
      now: new Date('2026-12-09T10:00:00Z'),
      previews: new PreviewBook(() => 'id'),
      apply: () => '',
    },
    'past_plans',
    {},
  );

const racePlan = planOf(raceData()) as Plan;
const basePlan = generatePlan(
  JSON.parse(
    readFileSync(new URL('../../engine/fixtures/baseOpenEnded.json', import.meta.url), 'utf8'),
  ) as PlanRequest,
);

const raced: ArchivedPlan = {
  id: 'race-1',
  plan: racePlan,
  history: [],
  outcome: 'completed',
  archivedAt: '2027-01-25T08:00:00.000Z',
  raceResult: { distanceM: 10000, timeS: 3060, date: '2027-01-24' },
};
const dropped: ArchivedPlan = {
  id: 'base-1',
  plan: basePlan,
  history: [],
  outcome: 'abandoned',
  archivedAt: '2027-03-02T18:30:00.000Z',
};
const based: ArchivedPlan = {
  id: 'base-2',
  plan: basePlan,
  history: [],
  outcome: 'completed',
  archivedAt: '2026-12-01T09:00:00.000Z',
  end: '2027-01-10',
};

describe('past_plans', () => {
  it('lists archived plans newest first with kind, goal, start, end, outcome and race result', () => {
    const result = call(raceData({ pastPlans: [raced, based, dropped] }));
    expect(result.isError).toBeUndefined();
    expect(result.text.split('\n')).toEqual([
      'Base plan · 14 Dec 2026 to 2 Mar 2027 · abandoned',
      'Race, 10 km · Sun 24 Jan · 23 Nov 2026 to 24 Jan 2027 · completed · race result 10 km in 51:00 on 24 Jan 2027',
      'Base plan · 14 Dec 2026 to 10 Jan 2027 · completed',
    ]);
    expect(result.data).toEqual({
      plans: [
        {
          id: 'base-1',
          kind: 'base',
          goal: { kind: 'base' },
          start: '2026-12-14',
          end: '2027-03-02',
          outcome: 'abandoned',
          raceResult: null,
        },
        {
          id: 'race-1',
          kind: 'race',
          goal: {
            kind: 'race',
            name: null,
            distanceM: 10000,
            date: '2027-01-24',
            goalTimeS: null,
          },
          start: '2026-11-23',
          end: '2027-01-24',
          outcome: 'completed',
          raceResult: { distanceM: 10000, timeS: 3060, date: '2027-01-24' },
        },
        {
          id: 'base-2',
          kind: 'base',
          goal: { kind: 'base' },
          start: '2026-12-14',
          end: '2027-01-10',
          outcome: 'completed',
          raceResult: null,
        },
      ],
    });
  });

  it('says so when there are no past plans, with or without a current plan', () => {
    expect(call(noPlanData())).toEqual({
      text: 'No past plans in Plan Says Run yet.',
      data: { plans: [] },
    });
    expect(call(raceData()).text).toBe('No past plans in Plan Says Run yet.');
  });

  it('needs fitness see', () => {
    const names = (fitness: Grants['fitness']) =>
      listTools(READ_TOOLS, { ...DEFAULT_GRANTS, fitness }).map((t) => t.name);
    expect(names('none')).not.toContain('past_plans');
    expect(names('see')).toContain('past_plans');
    expect(call(raceData(), { ...DEFAULT_GRANTS, fitness: 'none' })).toEqual({
      text: 'Not allowed: fitness is not shared with the assistant.',
      isError: true,
    });
  });
});
