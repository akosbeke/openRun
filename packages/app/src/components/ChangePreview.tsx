import { useState } from 'react';
import type { FC } from 'react';
import { explain } from '@openrun/engine';
import type { IsoDate, PlanDiff, Profile, Proposal, Session } from '@openrun/engine';
import { weekOn } from '../lib/dates';
import { formatDate } from '../lib/format';
import { sessionBars, sessionRowText } from '../lib/session';
import { useUnit } from '../lib/unit';
import { Sheet } from './Sheet';
import { WorkoutShape } from './WorkoutShape';

type Day = PlanDiff['days'][number];
type WeekGroup = { index: number; days: Day[] };

const SHOWN_WEEKS = 2;

function groupByWeek(proposal: Proposal): WeekGroup[] {
  const groups: WeekGroup[] = [];
  for (const day of proposal.diff.days) {
    const week = weekOn(proposal.proposed, day.date);
    if (!week) throw new Error(`Changed day ${day.date} is outside the proposed plan`);
    const last = groups[groups.length - 1];
    if (last?.index === week.index) last.days.push(day);
    else groups.push({ index: week.index, days: [day] });
  }
  return groups;
}

function weeksText(groups: readonly WeekGroup[]): string {
  const first = groups[0];
  const last = groups[groups.length - 1];
  if (!first || !last) return 'Proposed change';
  return first === last
    ? `Proposed change · Week ${first.index}`
    : `Proposed change · Weeks ${first.index}–${last.index}`;
}

function Side({
  sessions,
  profile,
  side,
}: {
  sessions: readonly Session[];
  profile: Profile;
  side: 'before' | 'after';
}) {
  const unit = useUnit();
  if (sessions.length === 0) {
    return <span className={`preview-side preview-${side} preview-name`}>Rest</span>;
  }
  const texts = sessions.map((s) => sessionRowText(s, unit));
  return (
    <span className={`preview-side preview-${side}`}>
      {sessions.map((s) => (
        <WorkoutShape key={s.id} bars={sessionBars(s, profile)} size="micro" />
      ))}
      <span className="preview-name">{texts.map((t) => t.name).join(' + ')}</span>
      <span className="preview-size">{texts.map((t) => t.size).join(' · ')}</span>
    </span>
  );
}

function DayRow({ day, profile }: { day: Day; profile: Profile }) {
  return (
    <li className="preview-row">
      <span className="preview-date">{dayText(day.date)}</span>
      <Side sessions={day.before} profile={profile} side="before" />
      <span className="preview-arrow" aria-hidden="true">
        →
      </span>
      <Side sessions={day.after} profile={profile} side="after" />
    </li>
  );
}

const dayText = (date: IsoDate) => `${formatDate(date, 'weekday')} ${formatDate(date, 'day')}`;

export const ChangePreview: FC<{
  proposal: Proposal;
  label: string;
  onApply: () => void;
  onCancel: () => void;
  onChangeGoalTime?: () => void;
}> = ({ proposal, label, onApply, onCancel, onChangeGoalTime }) => {
  const unit = useUnit();
  const [expanded, setExpanded] = useState(false);
  const groups = groupByWeek(proposal);
  const shown = expanded ? groups : groups.slice(0, SHOWN_WEEKS);
  const hidden = groups.length - shown.length;
  const profile = proposal.proposed.profile;
  const empty = groups.length === 0;

  return (
    <Sheet title="Proposed change" onClose={onCancel}>
      <div className="preview">
        <header className="preview-head">
          <p className="preview-eyebrow">{weeksText(groups)}</p>
          <h2 className="preview-title">{label}</h2>
        </header>
        {empty ? (
          <p className="preview-empty">Nothing changes.</p>
        ) : (
          <div className="preview-days">
            {shown.map((group) => (
              <section key={group.index} className="preview-week">
                {groups.length > 1 && <h3 className="preview-week-heading">Week {group.index}</h3>}
                <ul aria-label={`Week ${group.index} changes`}>
                  {group.days.map((day) => (
                    <DayRow key={day.date} day={day} profile={profile} />
                  ))}
                </ul>
              </section>
            ))}
            {hidden > 0 && (
              <button type="button" className="preview-more" onClick={() => setExpanded(true)}>
                {hidden} more {hidden === 1 ? 'week' : 'weeks'} changed
              </button>
            )}
          </div>
        )}
        {proposal.warnings.length > 0 && (
          <div className="preview-warnings">
            {proposal.warnings.map((w, i) => (
              <p key={i}>{explain(w, unit)}</p>
            ))}
            {onChangeGoalTime &&
              proposal.warnings.some((w) => w.code === 'REALIGN_LATE' && w.params.goal) && (
                <button type="button" className="today-link" onClick={onChangeGoalTime}>
                  Change goal time
                </button>
              )}
          </div>
        )}
        <div className="preview-actions">
          {!empty && (
            <button type="button" className="preview-apply" onClick={onApply}>
              Apply
            </button>
          )}
          <button type="button" className="preview-cancel" onClick={onCancel}>
            Cancel
          </button>
        </div>
        <p className="preview-note">
          Applied changes go to Plan › History, where you can undo them.
        </p>
      </div>
    </Sheet>
  );
};
