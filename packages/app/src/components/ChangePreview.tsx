import { useState } from 'react';
import type { FC } from 'react';
import { explain } from '@openrun/engine';
import type { IsoDate, Plan, PlanDiff, Proposal, Session } from '@openrun/engine';
import { weekOn } from '../lib/dates';
import { formatDate } from '../lib/format';
import { tapHaptic } from '../lib/haptics';
import { sessionBars, sessionRowText } from '../lib/session';
import { useUnit } from '../lib/unit';
import { ActivityGlyph } from './ActivityRow';
import { Sheet } from './Sheet';
import { WorkoutShape } from './WorkoutShape';
import { Button } from './ui/Button';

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

function weeksText(groups: readonly WeekGroup[]): string | undefined {
  const first = groups[0];
  const last = groups[groups.length - 1];
  if (!first || !last) return undefined;
  return first === last ? `Week ${first.index}` : `Weeks ${first.index}–${last.index}`;
}

function Side({
  sessions,
  plan,
  side,
}: {
  sessions: readonly Session[];
  plan: Plan;
  side: 'before' | 'after';
}) {
  const unit = useUnit();
  if (sessions.length === 0) {
    return <span className={`preview-side preview-${side} preview-name`}>Rest</span>;
  }
  const texts = sessions.map((s) => sessionRowText(s, plan.request, unit));
  return (
    <span className={`preview-side preview-${side}`}>
      {sessions.map((s) =>
        s.kind === 'activity' ? (
          <ActivityGlyph key={s.id} type={s.type} size={16} />
        ) : (
          <WorkoutShape key={s.id} bars={sessionBars(s, plan.profile)} size="micro" />
        ),
      )}
      <span className="preview-name">{texts.map((t) => t.name).join(' + ')}</span>
      <span className="preview-size">{texts.map((t) => t.size).join(' · ')}</span>
    </span>
  );
}

function DayRow({ day, plan }: { day: Day; plan: Plan }) {
  return (
    <li className="preview-row">
      <span className="preview-date">{dayText(day.date)}</span>
      <Side sessions={day.before} plan={plan} side="before" />
      <span className="preview-arrow" aria-hidden="true">
        →
      </span>
      <span className="visually-hidden">becomes</span>
      <Side sessions={day.after} plan={plan} side="after" />
    </li>
  );
}

const dayText = (date: IsoDate) => `${formatDate(date, 'weekday')} ${formatDate(date, 'day')}`;

export const ChangePreview: FC<{
  proposal: Proposal;
  label: string;
  // The plan or its runs changed since the proposal was made, so applying it would undo that
  outdated?: boolean;
  onApply: () => void;
  onCancel: () => void;
  onChangeGoalTime?: () => void;
}> = ({ proposal, label, outdated = false, onApply, onCancel, onChangeGoalTime }) => {
  const unit = useUnit();
  const [expanded, setExpanded] = useState(false);
  const groups = groupByWeek(proposal);
  const shown = expanded ? groups : groups.slice(0, SHOWN_WEEKS);
  const hidden = groups.length - shown.length;
  const { proposed } = proposal;
  const weeks = weeksText(groups);
  const empty = groups.length === 0;

  return (
    <Sheet title="Proposed change" onClose={onCancel}>
      <div className="sheet-form">
        <header>
          <h2 className="sheet-title">{label}</h2>
          {weeks !== undefined && <p className="sheet-sub">{weeks}</p>}
        </header>
        {empty ? (
          <p className="body">Nothing changes.</p>
        ) : (
          <div>
            {shown.map((group) => (
              <section key={group.index}>
                {groups.length > 1 && <h3 className="preview-week-heading">Week {group.index}</h3>}
                <ul aria-label={`Week ${group.index} changes`}>
                  {group.days.map((day) => (
                    <DayRow key={day.date} day={day} plan={proposed} />
                  ))}
                </ul>
              </section>
            ))}
            {hidden > 0 && (
              <Button kind="quiet" onClick={() => setExpanded(true)}>
                {hidden} more {hidden === 1 ? 'week' : 'weeks'} changed
              </Button>
            )}
          </div>
        )}
        {proposal.warnings.length > 0 && (
          <div className="preview-warnings" role="group" aria-label="Warnings">
            {proposal.warnings.map((w, i) => (
              <p key={i}>{explain(w, unit)}</p>
            ))}
            {onChangeGoalTime &&
              proposal.warnings.some((w) => w.code === 'REALIGN_LATE' && w.params.goal) && (
                <Button kind="quiet" onClick={onChangeGoalTime}>
                  Change goal time
                </Button>
              )}
          </div>
        )}
        {outdated && (
          <p role="alert" className="sheet-message">
            Your runs or your plan changed while this was open. Close it and make the change again.
          </p>
        )}
        <div className="sheet-actions">
          {!empty && !outdated && (
            <Button
              onClick={() => {
                tapHaptic();
                onApply();
              }}
            >
              Apply
            </Button>
          )}
          <Button kind="quiet" onClick={onCancel}>
            {outdated ? 'Close' : 'Cancel'}
          </Button>
        </div>
        <p className="sheet-note">Applied changes go to Plan › History, where you can undo them.</p>
      </div>
    </Sheet>
  );
};
