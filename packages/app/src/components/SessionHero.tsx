import type { ReactNode } from 'react';
import { averagePaceS, hrSummary, logFor } from '@openrun/engine';
import type {
  DistanceUnit,
  Effort,
  PlanRequest,
  Profile,
  RaceSession,
  RunSession,
  RunSummary,
  Session,
  ShapeBar,
} from '@openrun/engine';
import { shapeBars } from '@openrun/training';
import { sessionState } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import {
  SKIP_WORDS,
  activityName,
  capitalized,
  formatAbout,
  formatHoursMinutes,
  formatPaceWithUnit,
  formatRaceRange,
  formatRaceTime,
  formatRunDistance,
} from '../lib/format';
import {
  ACTIVITY_EFFORT_WORDS,
  EFFORT_NAMES,
  STRENGTH_WORDS,
  dayEffort,
  mainPaceText,
  purposeText,
  sessionRowText,
  tuneUpTarget,
  whyTexts,
} from '../lib/session';
import type { Mode } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { useRunTrack } from '../lib/useRunTrack';
import type { TrackState } from '../lib/useRunTrack';
import { ActivityGlyph } from './ActivityRow';
import { WorkoutShape } from './WorkoutShape';
import { Figures } from './ui/Figures';
import type { Figure } from './ui/Figures';

// What a session's panel on Today and the top of its page both show. effort left out: no colour;
// glyph: drawn before the kicker; mark: an icon for its kind or state; figures: in rows
export interface SessionHero {
  effort?: Effort;
  kicker: string;
  glyph?: ReactNode;
  mark?: 'check' | 'flag';
  title: string;
  sub?: string;
  bars?: readonly ShapeBar[];
  figures: readonly (readonly Figure[])[];
}

// A race the runner gave no name is named after its distance, so the distance is not repeated
export function nameAndSize(
  session: Session,
  request: PlanRequest,
  unit: DistanceUnit,
  separator: string,
): string {
  const { name, size } = sessionRowText(session, request, unit);
  const unnamed = session.kind === 'race' && request.kind === 'race' && !request.race.name;
  return unnamed ? name : `${name}${separator}${size}`;
}

function plannedFigures(
  run: RunSession,
  profile: Profile,
  mode: Mode,
  unit: DistanceUnit,
): Figure[] {
  const pace = mainPaceText(run, profile, mode, unit);
  return [
    { label: 'Time', value: formatAbout(run.estimatedDurationS) },
    ...(pace === undefined ? [] : [{ label: 'Pace', value: pace }]),
  ];
}

function recordedFigures(run: RunSummary, track: TrackState, unit: DistanceUnit): Figure[] {
  const pace = averagePaceS(run, unit);
  const hr = track.kind === 'ready' ? hrSummary(track.track)?.avg : undefined;
  return [
    { label: 'Time', value: formatRaceTime(run.movingS) },
    ...(pace === undefined ? [] : [{ label: 'Pace', value: formatPaceWithUnit(pace, unit) }]),
    ...(hr === undefined ? [] : [{ label: 'Heart rate', value: `${hr} bpm` }]),
  ];
}

// In two rows, as the three figures don't fit beside each other on a small phone
const raceFigures = ({ goalTimeS, forecast, targetTimeS }: RaceSession): Figure[][] => [
  [
    ...(goalTimeS === undefined ? [] : [{ label: 'Goal', value: formatRaceTime(goalTimeS) }]),
    { label: 'Fitness today', value: formatRaceTime(targetTimeS) },
  ],
  ...(forecast === undefined
    ? []
    : [
        [
          {
            label: 'Estimated finish',
            value: formatRaceRange(forecast.fastS, forecast.slowS),
          },
        ],
      ]),
];

// run: the record behind the session, when its log has one
export function useSessionHero(
  session: Session,
  ctx: DayContext,
  run: RunSummary | undefined,
  mode: Mode = 'outdoor',
): SessionHero {
  const unit = useUnit();
  const text = useText();
  const state = sessionState(session, ctx);
  const recorded = session.kind === 'run' && state === 'done' ? run : undefined;
  const track = useRunTrack(recorded);
  const { request, profile } = ctx.plan;
  switch (session.kind) {
    case 'run': {
      const { name, size } = sessionRowText(session, request, unit);
      if (state === 'skipped') {
        const reason = logFor(ctx.plan, session.id)?.skipReason;
        return {
          kicker: 'Skipped',
          title: `${name}\n${size}`,
          ...(reason !== undefined && { sub: capitalized(SKIP_WORDS[reason]) }),
          figures: [],
        };
      }
      const purpose = purposeText(session, unit, text);
      const effort = dayEffort(session, profile);
      const ran = state === 'done' || state === 'waiting';
      const word = state === 'done' ? 'Done' : 'Recorded';
      return {
        effort,
        kicker: ran ? word : EFFORT_NAMES[effort],
        ...(state === 'done' && { mark: 'check' }),
        title: `${name}\n${recorded ? formatRunDistance(recorded.distanceM, unit) : size}`,
        ...(purpose !== undefined && { sub: purpose }),
        bars: shapeBars(session, profile),
        figures: [
          recorded
            ? recordedFigures(recorded, track, unit)
            : plannedFigures(session, profile, mode, unit),
        ],
      };
    }
    case 'race':
      return {
        effort: session.effort,
        kicker: session.date === ctx.today ? 'Race day' : 'Race',
        mark: 'flag',
        title: nameAndSize(session, request, unit, '\n'),
        figures: raceFigures(session),
      };
    case 'tuneUp':
      return {
        effort: session.effort,
        kicker: 'Tune-up',
        mark: 'flag',
        title: nameAndSize(session, request, unit, '\n'),
        figures: [[{ value: tuneUpTarget(session) }]],
      };
    case 'strength':
      return {
        kicker: 'Strength',
        title: capitalized(STRENGTH_WORDS[session.type]),
        sub: `${session.minutes} min, ${session.intensity}`,
        figures: [],
      };
    case 'activity': {
      const done = state === 'done';
      const [why] = whyTexts(session, unit, text);
      return {
        kicker: done ? 'Planned activity · done' : 'Planned activity',
        glyph: <ActivityGlyph type={session.type} size={18} />,
        ...(done && { mark: 'check' }),
        title: activityName(session.type),
        ...(why !== undefined && { sub: why }),
        figures: [
          [
            { label: 'Time', value: formatHoursMinutes(session.minutes * 60) },
            ...(session.effort === undefined
              ? []
              : [{ label: 'Effort', value: capitalized(ACTIVITY_EFFORT_WORDS[session.effort]) }]),
          ],
        ],
      };
    }
    default: {
      const unknown: never = session;
      throw new Error(`Unknown session kind: ${(unknown as Session).kind}`);
    }
  }
}

export const HeroBody = ({
  bars,
  figures,
  size,
}: {
  bars: SessionHero['bars'] | undefined;
  figures: SessionHero['figures'];
  size: 'panel' | 'hero';
}) => (
  <>
    {bars && <WorkoutShape bars={bars} size={size} tone="onFill" />}
    {figures.map((row, i) => (
      <Figures key={i} figures={row} />
    ))}
  </>
);
