import type { ReactNode } from 'react';
import { averagePaceS, hrSummary, logFor } from '@plansays/engine';
import type {
  DistanceUnit,
  Effort,
  Profile,
  RaceSession,
  Reason,
  RunSession,
  RunSummary,
  Session,
  ShapeBar,
} from '@plansays/engine';
import type { Text } from '@plansays/text';
import { shapeBars } from '@plansays/training';
import { sessionState } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { dayEffort, mainPaceParts, otherReasons, purposeOf } from '../lib/session';
import type { Mode } from '../lib/session';
import { typedName } from '../lib/ownWords';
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
  ownWords: boolean; // the title is Plan Says Run's own, nothing the runner typed
  sub?: string;
  // The reason that sub gives, when it gives one
  reason?: Reason;
  bars?: readonly ShapeBar[];
  figures: readonly (readonly Figure[])[];
}

function plannedFigures(
  run: RunSession,
  profile: Profile,
  mode: Mode,
  unit: DistanceUnit,
  text: Text,
): Figure[] {
  const { figure } = text.plan.session;
  const pace = mainPaceParts(run, profile, mode, unit, text);
  return [
    { label: figure.time, value: text.format.aboutParts(run.estimatedDurationS) },
    ...(pace === undefined ? [] : [{ label: figure.pace, value: pace }]),
  ];
}

function recordedFigures(
  run: RunSummary,
  track: TrackState,
  unit: DistanceUnit,
  text: Text,
): Figure[] {
  const { figure } = text.plan.session;
  const pace = averagePaceS(run, unit);
  const hr = track.kind === 'ready' ? hrSummary(track.track)?.avg : undefined;
  return [
    { label: figure.time, value: text.format.raceTimeParts(run.movingS) },
    ...(pace === undefined
      ? []
      : [{ label: figure.pace, value: text.format.paceWithUnitParts(pace, unit) }]),
    ...(hr === undefined
      ? []
      : [{ label: figure.heartRate, value: text.format.heartRateParts(hr) }]),
  ];
}

// In two rows, as the three figures don't fit beside each other on a small phone
const raceFigures = (
  { goalTimeS, forecast, targetTimeS }: RaceSession,
  {
    format,
    plan: {
      session: { figure },
    },
  }: Text,
): Figure[][] => [
  [
    ...(goalTimeS === undefined
      ? []
      : [{ label: figure.goal, value: format.raceTimeParts(goalTimeS) }]),
    { label: figure.fitnessToday, value: format.raceTimeParts(targetTimeS) },
  ],
  ...(forecast === undefined
    ? []
    : [
        [
          {
            label: figure.estimatedFinish,
            value: format.raceRangeParts(forecast.fastS, forecast.slowS),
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
  const words = text.plan.session;
  const state = sessionState(session, ctx);
  const recorded = session.kind === 'run' && state === 'done' ? run : undefined;
  const track = useRunTrack(recorded);
  const { profile } = ctx.plan;
  const ownWords = !typedName(session);
  switch (session.kind) {
    case 'run': {
      if (state === 'skipped') {
        const reason = logFor(ctx.plan, session.id)?.skipReason;
        return {
          kicker: words.state.skipped,
          title: words.title(session, unit),
          ownWords,
          ...(reason !== undefined && { sub: text.shared.skipReasonTitle[reason] }),
          figures: [],
        };
      }
      const purpose = purposeOf(session);
      const effort = dayEffort(session, profile);
      return {
        effort,
        kicker:
          state === 'done' || state === 'waiting' ? words.state[state] : text.effortName[effort],
        ...(state === 'done' && { mark: 'check' }),
        title: words.title(session, unit, recorded?.distanceM),
        ownWords,
        ...(purpose && { sub: text.reason(purpose, unit), reason: purpose }),
        bars: shapeBars(session, profile),
        figures: [
          recorded
            ? recordedFigures(recorded, track, unit, text)
            : plannedFigures(session, profile, mode, unit, text),
        ],
      };
    }
    case 'race':
      return {
        effort: session.effort,
        kicker: session.date === ctx.today ? words.kicker.raceDay : words.kicker.race,
        mark: 'flag',
        title: words.title(session, unit),
        ownWords,
        figures: raceFigures(session, text),
      };
    case 'tuneUp':
      return {
        effort: session.effort,
        kicker: words.kicker.tuneUp,
        mark: 'flag',
        title: words.title(session, unit),
        ownWords,
        figures: [[{ value: words.tuneUpTarget(session) }]],
      };
    case 'strength':
      return {
        kicker: words.kicker.strength,
        title: words.strengthTitle[session.type],
        ownWords,
        sub: words.strengthLength(session),
        figures: [],
      };
    case 'activity': {
      const done = state === 'done';
      const [why] = otherReasons(session);
      return {
        kicker: done ? words.kicker.activityDone : words.kicker.activity,
        glyph: <ActivityGlyph type={session.type} size={18} />,
        ...(done && { mark: 'check' }),
        title: text.activityName(session.type),
        ownWords,
        ...(why && { sub: text.reason(why, unit), reason: why }),
        figures: [
          [
            {
              label: words.figure.time,
              value: text.format.hoursMinutesParts(session.minutes * 60),
            },
            ...(session.effort === undefined
              ? []
              : [
                  {
                    label: words.figure.effort,
                    value: [{ text: words.activityEffort[session.effort], num: false }],
                  },
                ]),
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
