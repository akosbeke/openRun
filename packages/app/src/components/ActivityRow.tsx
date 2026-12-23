import type { ReactNode } from 'react';
import type { ActivityRecord, ActivityType } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { activityDistance, climbText } from '../lib/format';
import { OWN_WORDS } from '../lib/ownWords';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { IconSvg } from './ui/Icon';

const GLYPHS: Record<ActivityType, ReactNode> = {
  walk: (
    <>
      <circle cx="12.5" cy="4.5" r="1.8" />
      <path d="m10 21 2-6-2-3 1.5-4.5L8 10v3M11.5 7.5l2.5 3.5 3 1M12 15l3 6" />
    </>
  ),
  hike: <path d="M3 19.5 9.5 8l4 6.5 2-3 5.5 8z" />,
  cycle: (
    <>
      <circle cx="6" cy="16" r="3.5" />
      <circle cx="18" cy="16" r="3.5" />
      <path d="M6 16h6l-2.5-7h6L12 16M15.5 9 18 16M6 16l3.5-7M8 9h3M15.5 9l-1-3h2" />
    </>
  ),
  swim: (
    <>
      <circle cx="16.5" cy="7" r="1.8" />
      <path d="m6 12 4.5-3.5 3 3M3 16c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0M3 20c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0" />
    </>
  ),
  row: <path d="M3 14h18l-3 4.5H6zM7 4l9 10" />,
  elliptical: (
    <>
      <ellipse cx="12" cy="13" rx="8.5" ry="5" />
      <path d="M12 13V4M9 4h6" />
    </>
  ),
  stairs: <path d="M4 20h4v-4h4v-4h4V8h4V4" />,
  crossCountrySki: (
    <>
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="M12.5 8 10 13l3.5 2-1 4M12.5 8l3.5 3.5M8 9l-2 9M3 20.5h18" />
    </>
  ),
  downhillSki: (
    <>
      <circle cx="9" cy="5" r="1.8" />
      <path d="M4 12.5 20 20M8.5 8.5l3.5 3-2.5 3.5 4 1.5M12 11.5l3-1" />
    </>
  ),
  snowboard: (
    <>
      <circle cx="11" cy="4.5" r="1.8" />
      <path d="m5 19.5 14-5M10.5 8l2 3.5-3.5 4M12.5 11.5l3.5.5M8 9.5l2.5-1.5" />
    </>
  ),
  strength: <path d="M7 7v10M17 7v10M4 9.5v5M20 9.5v5M7 12h10" />,
  hiit: <path d="M13 3 5.5 13.5h6L10.5 21 18 10.5h-6z" />,
  yoga: (
    <>
      <circle cx="12" cy="5" r="2" />
      <path d="M12 8.5v5M5.5 10.5c2.2.6 4.3.9 6.5.9s4.3-.3 6.5-.9M5 19c2.2-2.4 4.5-3.5 7-3.5s4.8 1.1 7 3.5" />
    </>
  ),
  pilates: (
    <>
      <circle cx="6" cy="12.5" r="1.8" />
      <path d="M3 18h18M8.5 14.5h6l4-5" />
    </>
  ),
  dance: (
    <>
      <circle cx="7.5" cy="17.5" r="2.5" />
      <circle cx="17.5" cy="15.5" r="2.5" />
      <path d="M10 17.5V6l10-2v11.5" />
    </>
  ),
  climbing: (
    <>
      <path d="M5 21 8 3h8l3 18" />
      <circle cx="11" cy="8" r="1" />
      <circle cx="14" cy="12.5" r="1" />
      <circle cx="10.5" cy="16.5" r="1" />
    </>
  ),
  paddle: <path d="M6.5 17.5 17.5 6.5M3 19l2-4 4 4-4 2zM21 5l-2 4-4-4 4-2z" />,
  teamSport: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M5.5 6.5c3 2.5 3 8.5 0 11M18.5 6.5c-3 2.5-3 8.5 0 11M3.5 12h17" />
    </>
  ),
  racketSport: (
    <>
      <ellipse cx="14.5" cy="9.5" rx="5" ry="6" transform="rotate(45 14.5 9.5)" />
      <path d="M10.5 13.5 4 20" />
      <circle cx="6" cy="6" r="1.5" />
    </>
  ),
  other: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M7.5 12h2.5l1.5-3 2 6 1.5-3h1.5" />
    </>
  ),
};

export const ActivityGlyph = ({ type, size = 22 }: { type: ActivityType; size?: number }) => (
  <IconSvg size={size}>{GLYPHS[type]}</IconSvg>
);

// A workout from Health that is not a run. dated: shows its date, which a day's own list leaves out
export function ActivityRow({
  activity,
  dated = true,
}: {
  activity: ActivityRecord;
  dated?: boolean;
}) {
  const unit = useUnit();
  const text = useText();
  const { type, date, durationS, avgHr, ascentM } = activity;
  const distance = activityDistance(activity.distanceM, unit, text);
  const time = text.format.activityTime(durationS);
  const climb = climbText(ascentM, unit, text);
  const extra = [
    climb,
    avgHr === undefined ? undefined : text.format.heartRate(Math.round(avgHr)),
  ].filter(Boolean);
  return (
    <li>
      <div className="past-run-row activity-row">
        <span className="activity-glyph">
          <ActivityGlyph type={type} />
        </span>
        <span className="past-run-main">
          <span className={`past-run-name ${OWN_WORDS}`}>{text.activityName(type)}</span>
          {dated && (
            <span className="past-run-date">
              {unbroken(text.format.date(date, 'weekdayShort'))}
            </span>
          )}
          {extra.length > 0 && <span className="past-run-date">{unbroken(extra.join(' · '))}</span>}
        </span>
        <span className="past-run-stats">
          <span className="past-run-distance">{distance ?? time}</span>
          {distance !== undefined && <span className="past-run-pace">{time}</span>}
        </span>
      </div>
    </li>
  );
}
