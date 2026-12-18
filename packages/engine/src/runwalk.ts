import { InvalidRequestError } from './errors.js';
import { HR_ZONE_FOR_EFFORT } from './hr.js';
import { getTemplate } from './library.js';
import { sessionId } from './steps.js';
import {
  RUN_WALK_BOOKEND_S,
  RUN_WALK_EASY_WALK_S,
  RUN_WALK_EXTENSION_S,
  RUN_WALK_TABLE,
} from './tables.js';
import type { Block, Effort, IsoDate, Profile, RunSession, Step } from './types.js';

const RUN_EFFORT: Effort = 2;
const WALK_EFFORT: Effort = 1;

// The first row whose run is longer than the runner can run now, else the last row
export function runWalkStartIndex(canRunContinuouslyMinutes: number | undefined): number {
  if (canRunContinuouslyMinutes === undefined) return 0;
  const index = RUN_WALK_TABLE.findIndex((row) => row.runS > canRunContinuouslyMinutes * 60);
  return index === -1 ? RUN_WALK_TABLE.length - 1 : index;
}

export function runWalkWeeksNeeded(
  canRunContinuouslyMinutes: number | undefined,
  targetContinuousMin: 20 | 30,
): number {
  if (canRunContinuouslyMinutes !== undefined && canRunContinuouslyMinutes >= targetContinuousMin) {
    return 0;
  }
  const targetIndex = RUN_WALK_TABLE.findIndex((row) => row.runS >= targetContinuousMin * 60);
  return targetIndex - runWalkStartIndex(canRunContinuouslyMinutes) + 1;
}

function step(kind: 'run' | 'walk', seconds: number, profile: Profile): Step {
  const effort = kind === 'run' ? RUN_EFFORT : WALK_EFFORT;
  return {
    kind,
    goal: { type: 'time', seconds },
    target: { effort, ...(profile.hrZones ? { hrZone: HR_ZONE_FOR_EFFORT[effort] } : {}) },
  };
}

const goalSeconds = (s: Step): number => (s.goal.type === 'time' ? s.goal.seconds : 0);

export const runWalkDurationS = (session: RunSession): number =>
  [session.warmup, session.cooldown].reduce((sum, s) => sum + (s ? goalSeconds(s) : 0), 0) +
  session.blocks.reduce(
    (sum, b) => sum + b.repeat * b.steps.reduce((t, s) => t + goalSeconds(s), 0),
    0,
  );

export function runWalkSession(input: {
  weekIndex: number;
  date: IsoDate;
  slot: number;
  longer: boolean;
  profile: Profile;
}): RunSession {
  const { weekIndex, date, slot, longer, profile } = input;
  const row = RUN_WALK_TABLE[weekIndex];
  if (!row) {
    throw new InvalidRequestError(
      'weekIndex',
      `weekIndex must be 0 to ${RUN_WALK_TABLE.length - 1}, got ${weekIndex}`,
    );
  }
  const extendFinalRun = longer && row.repeat < 2;
  const repeat = longer && !extendFinalRun ? row.repeat + 1 : row.repeat;
  const extension = extendFinalRun ? RUN_WALK_EXTENSION_S : 0;
  const hasTail = row.tailRunS !== undefined;

  const mainRunS = row.runS + (hasTail ? 0 : extension);
  const blocks: Block[] = [
    {
      repeat,
      steps: [
        step('run', mainRunS, profile),
        ...(row.walkS > 0 ? [step('walk', row.walkS, profile)] : []),
      ],
    },
  ];
  if (row.tailRunS !== undefined) {
    blocks.push({ repeat: 1, steps: [step('run', row.tailRunS + extension, profile)] });
  }

  const warmup = step('walk', RUN_WALK_BOOKEND_S, profile);
  const cooldown = step('walk', RUN_WALK_BOOKEND_S, profile);
  const template = getTemplate('run-walk');
  const session: RunSession = {
    kind: 'run',
    id: sessionId(date, 'run', slot),
    date,
    templateId: 'run-walk',
    name: template.name,
    purpose: template.purpose,
    quality: false,
    effort: RUN_EFFORT,
    why: [{ code: 'RUN_WALK_WEEK', params: { row: weekIndex + 1 } }],
    estimatedDurationS: 0,
    warmup,
    blocks,
    cooldown,
  };
  return { ...session, estimatedDurationS: runWalkDurationS(session) };
}

// The optional extra session of a run/walk week: a walk, no running
export function easyWalkSession(input: {
  date: IsoDate;
  slot: number;
  profile: Profile;
}): RunSession {
  const template = getTemplate('run-walk');
  return {
    kind: 'run',
    id: sessionId(input.date, 'run', input.slot),
    date: input.date,
    templateId: 'run-walk',
    name: 'Easy walk',
    purpose: template.purpose,
    quality: false,
    effort: WALK_EFFORT,
    why: [
      { code: 'SESSION_PURPOSE', params: { templateId: 'run-walk', purpose: template.purpose } },
    ],
    estimatedDurationS: RUN_WALK_EASY_WALK_S,
    blocks: [{ repeat: 1, steps: [step('walk', RUN_WALK_EASY_WALK_S, input.profile)] }],
  };
}
