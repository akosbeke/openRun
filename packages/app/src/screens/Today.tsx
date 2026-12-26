import { useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';
import type {
  ActivityRecord,
  IsoDate,
  LoadHr,
  Plan,
  RaceResult,
  RunSummary,
  SessionLog,
} from '@plansays/engine';
import { chainEnd, chainPart, logFor } from '@plansays/engine';
import type { StartTimes } from '@plansays/training';
import type { SyncedChange } from '@plansays/text';
import { ActivitySheet } from '../components/ActivitySheet';
import { ActivitySuggestion } from '../components/ActivitySuggestion';
import { DayPanel } from '../components/DayPanel';
import { DayRows } from '../components/DayRows';
import { ImportFailedNotice } from '../components/ImportFailedNotice';
import type { OnLink } from '../components/LinkSheet';
import { MissedSuggestion } from '../components/MissedSuggestion';
import { PaceSuggestion } from '../components/PaceSuggestion';
import { RecheckCard } from '../components/RecheckCard';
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
import type { PendingTreadmill } from '../lib/import/importState';
import type { DismissArgs, Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import type { WatchState } from '../lib/watch/sync';
import type { Go } from '../useHashRoute';

type Goal = { onPick: () => void; onDismiss: () => void };
type AddRaceResult = { distanceM: number; date: IsoDate; onSave: (result: RaceResult) => void };
type Recheck = { change: SyncedChange; behind: number; onOpen: () => void };

function GoalCard({ onPick, onDismiss }: Goal) {
  const { plan, shared } = useText();
  return (
    <Notice label={plan.today.pickGoal} text={plan.today.pickGoal}>
      <Button onClick={onPick}>{plan.next.setUp}</Button>
      <Button kind="quiet" onClick={onDismiss}>
        {shared.notNow}
      </Button>
    </Notice>
  );
}

function RaceResultCard({ distanceM, date, onSave }: AddRaceResult) {
  const { addRaceResult } = useText().plan.today;
  const [open, setOpen] = useState(false);
  return (
    <>
      <Notice label={addRaceResult}>
        <Button onClick={() => setOpen(true)}>{addRaceResult}</Button>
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
// the last days are not ones it is about to bring; recheck: a change synced to the server waits for
// the runner to check it again; note: the browser demo's, the first notice
export const Today: FC<{
  plan: Plan;
  next?: Plan | undefined;
  date: IsoDate;
  today: IsoDate;
  go: Go;
  runs: readonly RunSummary[];
  activities: readonly ActivityRecord[];
  startTimes?: StartTimes | undefined;
  hr: LoadHr;
  pendingIds: readonly string[];
  pendingTreadmill: readonly PendingTreadmill[];
  indoor: readonly string[];
  goalResult?: RaceResult | undefined;
  propose: Propose;
  onDismiss: (args: DismissArgs) => void;
  onLog: (entry: SessionLog) => void;
  counted: readonly RunSummary[];
  takenRunIds: ReadonlySet<string>;
  onLink: OnLink;
  watch: WatchState;
  onTurnOn: () => void;
  calendarStopped?: boolean; // the switch is on, but the calendar isn't updated
  garminStopped?: boolean; // connected, but the runs don't reach the watch
  importSettled: boolean;
  importFailedAt?: string;
  // The runs were imported; only the activities were not
  importFailedActivitiesOnly?: boolean;
  goal?: Goal | undefined;
  raceResult?: AddRaceResult | undefined;
  recheck?: Recheck | undefined;
  note?: ReactNode;
}> = ({
  plan,
  next,
  date,
  today,
  go,
  runs,
  activities,
  startTimes,
  hr,
  pendingIds,
  pendingTreadmill,
  indoor,
  goalResult,
  propose,
  onDismiss,
  onLog,
  counted,
  takenRunIds,
  onLink,
  watch,
  onTurnOn,
  calendarStopped = false,
  garminStopped = false,
  importSettled,
  importFailedAt,
  importFailedActivitiesOnly,
  goal,
  raceResult,
  recheck,
  note,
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
    startTimes,
  };
  const { start, end } = shownRange(ctx);
  const text = useText();
  const week = useRef<WeekHandle>(null);
  const [adding, setAdding] = useState(false);
  const goTo = (d: IsoDate) => go({ name: 'today' }, d);
  const main = mainSession(sessionsOn(shown, date));
  const runId = main && logFor(shown, main.id)?.runId;
  return (
    <div className="today columns">
      <ScreenHeader
        title={dayTitle(date, today, text)}
        sub={text.format.date(date, 'full')}
        aside={
          date !== today && (
            // The button leaves with the press, so the focus goes to the day
            <Button kind="quiet" onClick={() => week.current?.pickAndFocus(today)}>
              {text.shared.nearDayTitle.today}
            </Button>
          )
        }
        action={
          <IconButton
            icon="profile"
            label={text.shared.place.settings}
            href={toHash({ name: 'settings' }, date)}
          />
        }
      />
      <WeekStrip ref={week} ctx={ctx} date={date} onPick={goTo} />
      {note}
      {importFailedAt !== undefined && (
        <ImportFailedNotice at={importFailedAt} activitiesOnly={importFailedActivitiesOnly} />
      )}
      {recheck && <RecheckCard {...recheck} today={today} />}
      <PaceSuggestion
        plan={plan}
        today={today}
        pendingIds={pendingIds}
        date={date}
        propose={propose}
        onDismiss={onDismiss}
      />
      <SkipSuggestion plan={plan} today={today} propose={propose} onDismiss={onDismiss} />
      {importSettled && (
        <>
          <ActivitySuggestion
            plan={plan}
            activities={activities}
            hr={hr}
            today={today}
            pendingIds={pendingIds}
            propose={propose}
            onDismiss={onDismiss}
          />
          <MissedSuggestion
            plan={plan}
            today={today}
            pendingIds={pendingIds}
            propose={propose}
            onDismiss={onDismiss}
            goTo={goTo}
          />
        </>
      )}
      {goal && <GoalCard {...goal} />}
      {raceResult && <RaceResultCard {...raceResult} />}
      {isOutside(date, ctx) ? (
        <Notice text={text.plan.today.outsidePlan(start, end)}>
          <Button onClick={() => goTo(start)}>{text.plan.today.goToStart}</Button>
        </Notice>
      ) : (
        <>
          <div className="column">
            <DayPanel
              ctx={ctx}
              date={date}
              run={runs.find((r) => r.id === runId)}
              add={
                date >= today && (
                  <button type="button" className="add-activity" onClick={() => setAdding(true)}>
                    <Icon name="plus" size={20} />
                    {text.plan.today.addActivity}
                  </button>
                )
              }
            />
          </div>
          <div className="column">
            <DayRows
              key={date}
              ctx={ctx}
              plan={plan}
              date={date}
              pendingTreadmill={pendingTreadmill}
              indoor={indoor}
              runIds={runs.map((r) => r.id)}
              onLog={onLog}
              counted={counted}
              takenRunIds={takenRunIds}
              onLink={onLink}
              watch={watch}
              onTurnOn={onTurnOn}
              calendarStopped={calendarStopped}
              garminStopped={garminStopped}
            />
          </div>
        </>
      )}
      {adding && (
        <ActivitySheet
          today={today}
          date={date}
          until={chainEnd(plan, next)}
          propose={propose}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
};
