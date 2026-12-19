import { useRef, useState } from 'react';
import type { FC } from 'react';
import type {
  ActivityRecord,
  IsoDate,
  LoadHr,
  Plan,
  RaceResult,
  RunSummary,
} from '@openrun/engine';
import { chainEnd, chainPart, logFor } from '@openrun/engine';
import { ActivitySheet } from '../components/ActivitySheet';
import { ActivitySuggestion } from '../components/ActivitySuggestion';
import { DayPanel } from '../components/DayPanel';
import { DayRows } from '../components/DayRows';
import { MissedSuggestion } from '../components/MissedSuggestion';
import { PaceSuggestion } from '../components/PaceSuggestion';
import { RaceResultSheet } from '../components/RaceResultSheet';
import { SkipSuggestion } from '../components/SkipSuggestion';
import { WeekStrip } from '../components/WeekStrip';
import type { WeekHandle } from '../components/WeekStrip';
import { Button, IconButton } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { Notice } from '../components/ui/Notice';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { sessionsOn } from '../lib/dates';
import { dayTitle, isOutside, mainSession, shownRange } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { formatDate } from '../lib/format';
import type { PendingTreadmill } from '../lib/import/importState';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import type { WatchState } from '../lib/watch/sync';
import type { Go } from '../useHashRoute';

type Goal = { onPick: () => void; onDismiss: () => void };
type AddRaceResult = { distanceM: number; date: IsoDate; onSave: (result: RaceResult) => void };

const GOAL_TITLE = 'Pick your next goal';

function GoalCard({ onPick, onDismiss }: Goal) {
  return (
    <Notice label={GOAL_TITLE} text={GOAL_TITLE}>
      <Button onClick={onPick}>Set up next plan</Button>
      <Button kind="quiet" onClick={onDismiss}>
        Not now
      </Button>
    </Notice>
  );
}

const RESULT_TITLE = 'Add your race result';

function RaceResultCard({ distanceM, date, onSave }: AddRaceResult) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Notice label={RESULT_TITLE}>
        <Button onClick={() => setOpen(true)}>{RESULT_TITLE}</Button>
      </Notice>
      {open && (
        <RaceResultSheet
          distanceM={distanceM}
          date={date}
          onSave={onSave}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// next: the plan that follows `plan`; goalResult: the saved result of the plan's own race; goal:
// the fallback base asks for a goal; raceResult: the recovery asks for the race's result; indoor:
// the ids of the sessions run on a treadmill; hr: what the load of an activity is measured with;
// importSettled: the Health import at launch has ended, so the missed runs and the activities of
// the last days are not ones it is about to bring
export const Today: FC<{
  plan: Plan;
  next?: Plan | undefined;
  date: IsoDate;
  today: IsoDate;
  go: Go;
  runs: readonly RunSummary[];
  activities: readonly ActivityRecord[];
  hr: LoadHr;
  pendingIds: readonly string[];
  pendingTreadmill: readonly PendingTreadmill[];
  indoor: readonly string[];
  goalResult?: RaceResult | undefined;
  propose: Propose;
  update: (plan: Plan) => void;
  saveLog: (plan: Plan, sessionId: string) => void;
  watch: WatchState;
  onTurnOn: () => void;
  importSettled: boolean;
  importFailedAt?: string;
  // The runs were imported; only the activities were not
  importFailedActivitiesOnly?: boolean;
  goal?: Goal | undefined;
  raceResult?: AddRaceResult | undefined;
}> = ({
  plan,
  next,
  date,
  today,
  go,
  runs,
  activities,
  hr,
  pendingIds,
  pendingTreadmill,
  indoor,
  goalResult,
  propose,
  update,
  saveLog,
  watch,
  onTurnOn,
  importSettled,
  importFailedAt,
  importFailedActivitiesOnly,
  goal,
  raceResult,
}) => {
  // An open-ended base shows only the days before its follower takes over; the suggestions and the
  // log still change the whole plan
  const shown = chainPart(plan, next) ?? plan;
  const ctx: DayContext = {
    plan: shown,
    end: shown === plan ? undefined : chainEnd(plan, next),
    today,
    pendingIds,
    goalResult,
    activities,
  };
  const { start, end } = shownRange(ctx);
  const week = useRef<WeekHandle>(null);
  const [adding, setAdding] = useState(false);
  const goTo = (d: IsoDate) => go({ name: 'today' }, d);
  const main = mainSession(sessionsOn(shown, date));
  const runId = main && logFor(shown, main.id)?.runId;
  return (
    <div className="today">
      <ScreenHeader
        title={dayTitle(date, today)}
        sub={formatDate(date, 'full')}
        aside={
          date !== today && (
            // The button leaves with the press, so the focus goes to the day
            <Button kind="quiet" onClick={() => week.current?.pickAndFocus(today)}>
              Today
            </Button>
          )
        }
        action={
          <IconButton icon="profile" label="Settings" href={toHash({ name: 'settings' }, date)} />
        }
      />
      <WeekStrip ref={week} ctx={ctx} date={date} onPick={goTo} />
      {importFailedAt !== undefined && (
        <Notice
          role="status"
          text={`${importFailedActivitiesOnly ? 'Activities' : 'Runs'} couldn't be imported (last tried ${new Date(
            importFailedAt,
          ).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`}
        />
      )}
      <PaceSuggestion
        plan={plan}
        today={today}
        pendingIds={pendingIds}
        date={date}
        propose={propose}
        update={update}
      />
      <SkipSuggestion
        plan={plan}
        today={today}
        pendingIds={pendingIds}
        propose={propose}
        update={update}
      />
      {importSettled && (
        <>
          <ActivitySuggestion
            plan={plan}
            activities={activities}
            hr={hr}
            today={today}
            pendingIds={pendingIds}
            propose={propose}
            update={update}
          />
          <MissedSuggestion
            plan={plan}
            today={today}
            pendingIds={pendingIds}
            propose={propose}
            update={update}
            goTo={goTo}
          />
        </>
      )}
      {goal && <GoalCard {...goal} />}
      {raceResult && <RaceResultCard {...raceResult} />}
      {isOutside(date, ctx) ? (
        <Notice
          text={`Outside this plan (${formatDate(start, 'long')} – ${formatDate(end, 'long')}).`}
        >
          <Button onClick={() => goTo(start)}>Go to plan start</Button>
        </Notice>
      ) : (
        <>
          <DayPanel
            ctx={ctx}
            date={date}
            run={runs.find((r) => r.id === runId)}
            add={
              date >= today && (
                <button type="button" className="add-activity" onClick={() => setAdding(true)}>
                  <Icon name="plus" size={20} />
                  Add an activity
                </button>
              )
            }
          />
          <DayRows
            key={date}
            ctx={ctx}
            plan={plan}
            date={date}
            pendingTreadmill={pendingTreadmill}
            indoor={indoor}
            runIds={runs.map((r) => r.id)}
            saveLog={saveLog}
            watch={watch}
            onTurnOn={onTurnOn}
          />
        </>
      )}
      {adding && (
        <ActivitySheet
          plan={plan}
          today={today}
          date={date}
          until={chainEnd(plan, next)}
          pendingIds={pendingIds}
          propose={propose}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
};
