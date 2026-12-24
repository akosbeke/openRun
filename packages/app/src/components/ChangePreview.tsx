import { useState } from 'react';
import type { FC } from 'react';
import type { Plan, PlanDiff, Proposal, Session } from '@plansays/engine';
import { unbroken, weekSizes } from '@plansays/text';
import { weekOn } from '../lib/dates';
import { tapHaptic } from '../lib/haptics';
import { sessionBars } from '../lib/session';
import { nameClass } from '../lib/ownWords';
import { useText } from '../lib/text';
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
  const words = useText().adjust.proposal;
  const names = unbroken(words.names(sessions, unit));
  if (sessions.length === 0) {
    return <span className={nameClass(`preview-side preview-${side} preview-name`)}>{names}</span>;
  }
  return (
    <span className={`preview-side preview-${side}`}>
      {sessions.map((s) =>
        s.kind === 'activity' ? (
          <ActivityGlyph key={s.id} type={s.type} size={16} />
        ) : (
          <WorkoutShape key={s.id} bars={sessionBars(s, plan.profile)} size="micro" />
        ),
      )}
      <span className={nameClass('preview-name', ...sessions)}>{names}</span>
      <span className="preview-size">{unbroken(words.sizes(sessions, unit))}</span>
    </span>
  );
}

function DayRow({ day, plan }: { day: Day; plan: Plan }) {
  const { adjust, format } = useText();
  return (
    <li className="preview-row">
      <span className="preview-date">{format.date(day.date, 'weekdayDay')}</span>
      <Side sessions={day.before} plan={plan} side="before" />
      <span className="preview-arrow" aria-hidden="true">
        →
      </span>
      <span className="visually-hidden">{adjust.proposal.becomes}</span>
      <Side sessions={day.after} plan={plan} side="after" />
    </li>
  );
}

// What the weeks of a move across weeks add up to, before and after
function WeekTotals({ changes }: { changes: NonNullable<Proposal['weekChanges']> }) {
  const unit = useUnit();
  const { adjust, format, plan } = useText();
  return (
    <ul className="preview-totals">
      {changes.map(({ index, before, after }) => {
        const sizes = weekSizes(format, before, after, unit);
        return (
          <li key={index}>
            <span className="preview-total" aria-hidden="true">
              <span>{plan.week.title(index)}</span>
              <span>
                {unbroken(sizes.number)} → <b>{unbroken(sizes.after)}</b>
              </span>
            </span>
            <span className="visually-hidden">
              {unbroken(adjust.proposal.weekChangeSpoken(index, before, after, unit))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// A queued change the server worked out differently: the proposal is on the server's plan, and the
// runner applies or drops it. behind: the changes queued after it; busy: while the call runs
type Recheck = {
  behind: number;
  busy: boolean;
  error?: string | undefined;
  onDrop: () => void;
};

export const ChangePreview: FC<{
  proposal: Proposal;
  label: string;
  // The plan or its runs changed since the proposal was made, so applying it would undo that
  outdated?: boolean;
  onApply: () => void;
  onCancel: () => void;
  onChangeGoalTime?: () => void;
  recheck?: Recheck;
}> = ({ proposal, label, outdated = false, onApply, onCancel, onChangeGoalTime, recheck }) => {
  const unit = useUnit();
  const text = useText();
  const words = text.adjust.proposal;
  const [expanded, setExpanded] = useState(false);
  const groups = groupByWeek(proposal);
  const shown = expanded ? groups : groups.slice(0, SHOWN_WEEKS);
  const hidden = groups.length - shown.length;
  const { proposed } = proposal;
  const first = groups[0];
  const last = groups[groups.length - 1];
  const empty = groups.length === 0;

  return (
    <Sheet title={words.title} onClose={recheck?.busy ? undefined : onCancel}>
      <div className="sheet-form">
        <header>
          <h2 className="sheet-title preview-title">{unbroken(label)}</h2>
          {first && last && <p className="sheet-sub">{words.weeks(first.index, last.index)}</p>}
        </header>
        {recheck && <p className="preview-warnings">{words.recheck.why}</p>}
        {empty ? (
          <>
            <p className="body">{words.nothing}</p>
            {recheck && <p className="body">{words.recheck.nothing}</p>}
          </>
        ) : (
          <div>
            {shown.map((group) => (
              <section key={group.index}>
                {groups.length > 1 && (
                  <h3 className="sheet-week-heading">{text.plan.week.title(group.index)}</h3>
                )}
                <ul aria-label={words.changesInWeek(group.index)}>
                  {group.days.map((day) => (
                    <DayRow key={day.date} day={day} plan={proposed} />
                  ))}
                </ul>
              </section>
            ))}
            {hidden > 0 && (
              <Button kind="quiet" onClick={() => setExpanded(true)}>
                {words.moreWeeks(hidden)}
              </Button>
            )}
          </div>
        )}
        {proposal.weekChanges && <WeekTotals changes={proposal.weekChanges} />}
        {proposal.warnings.length > 0 && (
          <div className="preview-warnings" role="group" aria-label={text.plan.details.warnings}>
            {proposal.warnings.map((w, i) => (
              <p key={i}>{unbroken(text.reason(w, unit))}</p>
            ))}
            {onChangeGoalTime &&
              proposal.warnings.some((w) => w.code === 'REALIGN_LATE' && w.params.goal) && (
                <Button kind="quiet" onClick={onChangeGoalTime}>
                  {words.changeGoalTime}
                </Button>
              )}
          </div>
        )}
        {outdated && (
          <p role="alert" className="sheet-message">
            {words.outdated}
          </p>
        )}
        {recheck?.error !== undefined && (
          <p role="alert" className="sheet-message">
            {unbroken(recheck.error)}
          </p>
        )}
        <div className="sheet-actions">
          {!empty && !outdated && (
            <Button
              disabled={recheck?.busy === true}
              onClick={() => {
                tapHaptic();
                onApply();
              }}
            >
              {words.apply}
            </Button>
          )}
          {recheck ? (
            <Button kind="quiet" disabled={recheck.busy} onClick={recheck.onDrop}>
              {words.recheck.drop}
            </Button>
          ) : (
            <Button kind="quiet" onClick={onCancel}>
              {outdated ? text.shared.close : text.shared.cancel}
            </Button>
          )}
        </div>
        {recheck !== undefined && recheck.behind > 0 && (
          <p className="sheet-note">{words.recheck.behind(recheck.behind)}</p>
        )}
        <p className="sheet-note">{words.historyNote}</p>
      </div>
    </Sheet>
  );
};
