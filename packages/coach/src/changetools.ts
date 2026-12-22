import {
  ACTIVITY_TYPES,
  FEET_PER_METRE,
  InvalidRequestError,
  activitySuggestion,
  diffPlans,
  distanceMetres,
  metresPer,
  missedSuggestion,
  paceCheck,
  recalibrate,
  shortenLimits,
  skipSuggestion,
} from '@openrun/engine';
import type {
  ActivityType,
  ChangeNote,
  Effort,
  IsoDate,
  PaceSuggestion,
  Plan,
  Proposal,
  ShortenTarget,
  StandardDistance,
  Style,
  Trip,
  Weekday,
} from '@openrun/engine';
import {
  NoPlanError,
  applyOperation,
  changeNote,
  makeOperation,
  proposalOf,
} from '@openrun/training';
import type { NoteExtra, Operation, TrainingDocument } from '@openrun/training';
import { historyOf, loadHr, planOf, unitOf } from './data.js';
import type { Category, CoachData, Grants } from './data.js';
import {
  changeLabel,
  changedCategories,
  historyEntry,
  sharedNote,
  undoLabel,
} from './operation.js';
import type { ChangeBody } from './operation.js';
import { previewSummary } from './preview.js';
import { dateArg } from './readtools.js';
import { dateText, hoursMinutesText, sessionLine, text } from './text.js';
import { CHANGES_PLAN, READ_ONLY } from './tool.js';
import type { CoachContext, Tool, ToolResult } from './tool.js';
import type { JsonSchema } from './schema.js';

const NO_PLAN = 'No plan in openRun yet.';
const ASK = 'Show this to the runner and apply_change only after they say yes. Preview id:';

const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const EFFORT_OF: Record<string, Effort> = { easy: 2, moderate: 3, hard: 5 };
const RESULT_DISTANCES: Record<string, StandardDistance> = {
  '5K': '5k',
  '10K': '10k',
  Half: 'half',
  Marathon: 'marathon',
};

const notAllowed = (category: Category): ToolResult => ({
  text: `Not allowed: ${category} is not shared with the assistant.`,
  isError: true,
});

const deniedCategory = (categories: readonly Category[], grants: Grants): Category | undefined =>
  categories.find((c) => grants[c] !== 'change');

type PreviewOptions = NoteExtra & {
  // Stored instead of the note the change makes itself
  note?: ChangeNote;
  // The grants the change needs whatever it touches; a move needs only what it moves
  own?: readonly Category[];
};

// An undo has no proposal of its own: it brings back the plan the app's undo leaves
function proposalFor(
  doc: TrainingDocument,
  plan: Plan,
  body: ChangeBody,
  now: { today: IsoDate; at: string },
  waiting: readonly string[],
): Proposal {
  if (body.op !== 'undo') return proposalOf(doc, body, now, waiting);
  const proposed = applyOperation(doc, makeOperation(body, now, waiting)).doc.chain?.current.plan;
  if (proposed === undefined) throw new NoPlanError();
  return { proposed, diff: diffPlans(plan, proposed), warnings: [] };
}

function previewChange(
  ctx: CoachContext,
  plan: Plan,
  body: ChangeBody,
  { note: given, own = ['plan'], ...extra }: PreviewOptions = {},
): ToolResult {
  const { data, grants, previews } = ctx;
  const { doc, today, waiting } = data;
  const base = doc.chain;
  if (base === undefined) throw new NoPlanError();
  const now = { today, at: ctx.now.toISOString() };
  const proposal = proposalFor(doc, plan, body, now, waiting);
  const categories = [...new Set([...own, ...changedCategories(proposal)])];
  const denied = deniedCategory(categories, grants);
  if (denied) return notAllowed(denied);
  const unit = unitOf(data);
  const context = { unit, today };
  const id = previews.newId();
  let label: string;
  let shown: { note?: ChangeNote } = {};
  let operation: Operation;
  if (body.op === 'undo') {
    const { note } = historyEntry(historyOf(data), body.args.entryId);
    label = undoLabel(sharedNote(note, grants), context);
    operation = makeOperation(body, now, waiting);
  } else {
    const note = given ?? changeNote(body, plan, unit, extra);
    label = changeLabel(note, context);
    shown = { note };
    operation = makeOperation({ ...body, entry: { id, note } }, now, waiting);
  }
  const after = applyOperation(doc, operation).doc;
  const summary = previewSummary(proposal, data, label, after);
  previews.add({
    id,
    summary,
    operation,
    label,
    ...shown,
    categories,
    base,
    createdAt: ctx.now,
  });
  return {
    text: `${summary}\n${ASK} ${id}`,
    data: { previewId: id, summary, label, ...shown },
  };
}

// The tool works on the plan; with none it says so instead of previewing
const withPlan =
  (make: (ctx: CoachContext, args: Record<string, unknown>, plan: Plan) => ToolResult) =>
  (ctx: CoachContext, args: Record<string, unknown>): ToolResult => {
    const plan = planOf(ctx.data);
    return plan ? make(ctx, args, plan) : { text: NO_PLAN };
  };

const date = (value: unknown, field: string): IsoDate => dateArg(value, field) as IsoDate;

// 'm:ss' or 'h:mm:ss', as the app's time fields take it
function timeArg(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  const parts = (value as string).trim().split(':');
  const fail = () => new InvalidRequestError(field, 'must be a time as h:mm:ss or m:ss');
  if (parts.length < 2 || parts.length > 3) throw fail();
  if (!parts.every((p, i) => (i === 0 ? /^\d{1,3}$/ : /^\d{2}$/).test(p))) throw fail();
  const [h = 0, m = 0, s = 0] = parts.length === 3 ? parts.map(Number) : [0, ...parts.map(Number)];
  const total = h * 3600 + m * 60 + s;
  if (m > 59 || s > 59 || total === 0) throw fail();
  return total;
}

// A blank name counts as none
function tuneUpName(value: unknown): string | undefined {
  const name = ((value as string | undefined) ?? '').trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    throw new InvalidRequestError('name', 'must be one line of text');
  }
  return name === '' ? undefined : name;
}

function shortenTarget(
  ctx: CoachContext,
  args: Record<string, unknown>,
  plan: Plan,
): ShortenTarget {
  const { sessionId, distance, minutes } = args as {
    sessionId: string;
    distance?: number;
    minutes?: number;
  };
  const { today } = ctx.data;
  const unit = unitOf(ctx.data);
  const limits = shortenLimits(plan, sessionId, today);
  if (!limits) throw new InvalidRequestError('sessionId', 'is not a run that can be shortened');
  // As the app's sheet: a plan by distance shortens a run with a distance in the unit
  const byDistance =
    plan.profile.planBy === 'distance' &&
    limits.minM !== undefined &&
    limits.currentM !== undefined;
  if (byDistance) {
    if (minutes !== undefined) {
      throw new InvalidRequestError(
        'minutes',
        `this run is shortened by distance; give distance in ${unit}`,
      );
    }
    if (distance === undefined) throw new InvalidRequestError('distance', 'is required');
    return { metres: distance * metresPer(unit) };
  }
  if (distance !== undefined) {
    throw new InvalidRequestError('distance', 'this run is shortened by time; give minutes');
  }
  if (minutes === undefined) throw new InvalidRequestError('minutes', 'is required');
  return { seconds: Math.round(minutes * 60) };
}

function paceSuggestion(plan: Plan, data: CoachData): PaceSuggestion | undefined {
  const suggestion = paceCheck(plan, data.today)?.suggestion;
  if (!suggestion) return undefined;
  // As the app: no card when no plan week is left to recalibrate
  try {
    recalibrate(plan, suggestion.result, data.today, data.waiting);
    return suggestion;
  } catch (e) {
    if (e instanceof InvalidRequestError) return undefined;
    throw e;
  }
}

function activityCard(plan: Plan, data: CoachData) {
  const suggestion = activitySuggestion(
    plan,
    data.doc.activities,
    loadHr(data),
    data.today,
    data.waiting,
  );
  const activity = suggestion && data.doc.activities.find((a) => a.id === suggestion.activityId);
  return suggestion && activity ? { suggestion, activity } : undefined;
}

const COMPARISON_WORDS = {
  harder: 'harder than',
  aboutAs: 'about as hard as',
  nearly: 'nearly as hard as',
};
const RUN_WORDS = { long: 'long run', quality: 'workout' };
const SKIP_WORDS = { ill: 'ill', injured: 'injured', tiredOrSore: 'tired or sore' };

function suggestions(ctx: CoachContext, plan: Plan): ToolResult {
  const { data } = ctx;
  const { today } = data;
  const unit = unitOf(data);
  const cards: { id: string; text: string; [fact: string]: unknown }[] = [];

  const found = activityCard(plan, data);
  if (found) {
    const { suggestion: s, activity } = found;
    const choices = [...(s.canShorten ? ['shorten'] : []), ...(s.canEase ? ['ease'] : [])];
    // The activity's type and length are runs data
    const what =
      ctx.grants.runs === 'none'
        ? 'A recent activity'
        : `Your ${hoursMinutesText(Math.max(1, Math.round(activity.durationS / 60)))} ${text.activityNoun(activity.type)}`;
    cards.push({
      id: 'activity',
      text: `${what} ${s.when} was ${COMPARISON_WORDS[s.comparison]} your ${RUN_WORDS[s.run]} ${s.runDay}. Choices: ${choices.join(', ')}.`,
      sessionId: s.sessionId,
      run: s.run,
      choices,
    });
  }

  const missed = missedSuggestion(plan, today, data.waiting);
  if (missed) {
    cards.push({
      id: 'missed',
      text: `${missed.fullWeek ? 'You’ve missed a week of runs.' : `You’ve missed ${missed.missed} runs since ${dateText(missed.since, 'day')}.`} Accepting eases back in.`,
      missed: missed.missed,
      since: missed.since,
      fullWeek: missed.fullWeek,
    });
  }

  const pace = paceSuggestion(plan, data);
  if (pace) {
    cards.push({
      id: 'pace',
      text: `The last sessions look ${pace.direction === 'up' ? 'easier' : 'harder'} than planned. Accepting updates paces to VDOT ${pace.toVdot.toFixed(1)}.`,
      direction: pace.direction,
      fromVdot: pace.fromVdot,
      toVdot: pace.toVdot,
    });
  }

  const skip = skipSuggestion(plan, today);
  const skipped =
    skip && plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === skip.sessionId);
  if (skip && skipped) {
    const offer =
      skip.kind === 'away'
        ? `go_away from ${skip.trip.start} to ${skip.trip.end}`
        : `ease_off from ${skip.window.start} for ${skip.window.days} days`;
    cards.push({
      id: 'skip',
      text: `Skipped ${sessionLine(skipped, unit)} · ${SKIP_WORDS[skip.reason]}. Nothing to accept; the runner may want ${offer}.`,
      sessionId: skip.sessionId,
      reason: skip.reason,
      ...(skip.kind === 'away' ? { trip: skip.trip } : { window: skip.window }),
    });
  }

  if (cards.length === 0) return { text: 'No suggestions today.', data: { suggestions: [] } };
  return {
    text: cards.map((c) => `${c.id}: ${c.text}`).join('\n'),
    data: { suggestions: cards },
  };
}

function acceptSuggestion(
  ctx: CoachContext,
  args: Record<string, unknown>,
  plan: Plan,
): ToolResult {
  const { data } = ctx;
  const { id, choice } = args as {
    id: 'activity' | 'missed' | 'pace';
    choice?: 'shorten' | 'ease';
  };
  const none = () => new InvalidRequestError('id', 'no such suggestion today');
  switch (id) {
    case 'activity': {
      const found = activityCard(plan, data);
      if (!found) throw none();
      const { suggestion, activity } = found;
      if (choice === undefined) {
        throw new InvalidRequestError(
          'choice',
          'is required for the activity card: shorten or ease',
        );
      }
      if (choice === 'shorten' ? !suggestion.canShorten : !suggestion.canEase) {
        throw new InvalidRequestError('choice', `${choice} is not offered for this activity`);
      }
      const op = choice === 'shorten' ? 'shortenForActivity' : 'easeForActivity';
      // The activity's type is runs data
      return previewChange(
        ctx,
        plan,
        { op, args: { suggestion } },
        ctx.grants.runs === 'none' ? {} : { activityType: activity.type },
      );
    }
    case 'missed':
      if (!missedSuggestion(plan, data.today, data.waiting)) throw none();
      return previewChange(ctx, plan, { op: 'easeBackIn', args: {} });
    case 'pace': {
      const pace = paceSuggestion(plan, data);
      if (!pace) throw none();
      return previewChange(
        ctx,
        plan,
        { op: 'recalibrate', args: { result: pace.result } },
        { note: { kind: 'pacesFromTraining' } },
      );
    }
  }
}

function applyChange(ctx: CoachContext, args: Record<string, unknown>): ToolResult {
  const id = args.preview_id as string;
  // A retried apply whose first answer was lost
  const saved = ctx.previews.has(id) ? undefined : ctx.alreadyApplied?.(id);
  if (saved) {
    if (saved.note === undefined) return { text: 'Already applied.' };
    const note = sharedNote(saved.note, ctx.grants);
    const { data } = ctx;
    const label = changeLabel(note, { unit: unitOf(data), today: data.today });
    return { text: `Already applied: ${label}.`, data: { label, note } };
  }
  const preview = ctx.previews.take(id, ctx.data.doc.chain, ctx.now);
  const denied = deniedCategory(preview.categories, ctx.grants);
  if (denied) return notAllowed(denied);
  const { note, operation } = preview;
  // Worded again, as the day can have changed since the preview
  const context = { unit: unitOf(ctx.data), today: ctx.data.today };
  const label = note === undefined ? preview.label : changeLabel(note, context);
  const named = { label, ...(note !== undefined && { note }) };
  // An activity suggestion holds how hard the activity was, which is runs data
  const hidden =
    ctx.grants.runs === 'none' &&
    (operation.op === 'shortenForActivity' || operation.op === 'easeForActivity');
  return {
    text: ctx.apply({ ...preview, label }),
    data: hidden ? named : { ...named, operation },
  };
}

const schema = (
  properties: Record<string, JsonSchema>,
  required: readonly string[] = [],
): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length > 0 && { required }),
  additionalProperties: false,
});

const DATE = (what: string): JsonSchema => ({
  type: 'string',
  description: `${what} (YYYY-MM-DD)`,
});
const TIME = (what: string): JsonSchema => ({
  type: 'string',
  description: `${what}, as h:mm:ss or m:ss`,
});
const SESSION_ID: JsonSchema = {
  type: 'string',
  description: 'Session id from plan_week or session_detail',
};
const MONDAY = DATE('First Monday the change applies to, today or later, inside the plan');

const change = (
  name: string,
  title: string,
  description: string,
  inputSchema: JsonSchema,
  body: (ctx: CoachContext, args: Record<string, unknown>, plan: Plan) => ChangeBody,
  {
    alsoFor,
    typed,
  }: {
    alsoFor?: Category;
    // The temperature or elevation as the runner gave it
    typed?: (args: Record<string, unknown>) => number;
  } = {},
): Tool => ({
  name,
  title,
  description: `${description} Returns a preview; nothing changes until apply_change.`,
  category: 'plan',
  access: 'change',
  annotations: READ_ONLY,
  ...(alsoFor && { alsoFor }),
  inputSchema,
  // A tool open to two grants needs only the grants of what its change touches
  run: withPlan((ctx, args, plan) =>
    previewChange(ctx, plan, body(ctx, args, plan), {
      ...(alsoFor && { own: [] }),
      ...(typed && { value: typed(args) }),
    }),
  ),
});

export const CHANGE_TOOLS: readonly Tool[] = [
  change(
    'move_session',
    'Move a session',
    "Moves a run or strength session to another day of the same week, today or later. A session already on that day swaps into the moved session's day.",
    schema({ sessionId: SESSION_ID, toDate: DATE('Day to move it to') }, ['sessionId', 'toDate']),
    ({ data }, args) => {
      const toDate = date(args.toDate, 'toDate');
      if (toDate < data.today) throw new InvalidRequestError('toDate', 'is in the past');
      return { op: 'moveSession', args: { sessionId: args.sessionId as string, toDate } };
    },
    { alsoFor: 'strength' },
  ),
  change(
    'shorten_session',
    'Shorten a run',
    "Makes one planned run shorter. A plan set by distance takes distance in the runner's unit (km or mi); a plan set by time takes minutes. Give one of them.",
    schema(
      {
        sessionId: SESSION_ID,
        distance: { type: 'number', description: "New length in the runner's unit (km or mi)" },
        minutes: { type: 'number', description: 'New length in minutes' },
      },
      ['sessionId'],
    ),
    (ctx, args, plan) => ({
      op: 'shortenSession',
      args: { sessionId: args.sessionId as string, target: shortenTarget(ctx, args, plan) },
    }),
  ),
  change(
    'ease_off',
    'Ease off',
    'For a runner not feeling 100% (tired, ill, sore): makes the runs in a window of days easy and short. Use it when the runner reports pain or illness.',
    schema(
      {
        start: DATE('First day, today or later'),
        days: { type: 'integer', minimum: 3, maximum: 14, description: 'How many days, 3 to 14' },
      },
      ['start', 'days'],
    ),
    (_ctx, args) => ({
      op: 'easeOff',
      args: { window: { start: date(args.start, 'start'), days: args.days as number } },
    }),
  ),
  change(
    'go_away',
    'Going away',
    'For a trip or a break of up to 28 days: no running, or easy runs only. The plan is rebuilt around it. It cannot include race day.',
    schema(
      {
        start: DATE('First day away, today or later'),
        end: DATE('Last day away'),
        running: {
          type: 'string',
          enum: ['none', 'easy'],
          description: 'none: a break; easy: easy runs only',
        },
      },
      ['start', 'end', 'running'],
    ),
    (_ctx, args) => ({
      op: 'goAway',
      args: {
        trip: {
          start: date(args.start, 'start'),
          end: date(args.end, 'end'),
          running: args.running as Trip['running'],
        },
      },
    }),
  ),
  change(
    'change_days',
    'Change running days',
    'Changes which weekdays the runner can run, the long run day and runs per week, from a Monday on. Earlier weeks stay as they are.',
    schema(
      {
        from: MONDAY,
        days: schema(
          {
            availableDays: {
              type: 'array',
              items: { type: 'string', enum: WEEKDAYS },
              description: 'Weekdays the runner can run',
            },
            longRunDay: {
              type: 'string',
              enum: WEEKDAYS,
              description: 'One of the available days',
            },
            runsPerWeek: {
              type: 'integer',
              minimum: 1,
              maximum: 7,
              description: 'At most the number of available days; at least 2 for a race plan',
            },
          },
          ['availableDays', 'longRunDay', 'runsPerWeek'],
        ),
      },
      ['from', 'days'],
    ),
    (_ctx, args) => {
      const days = args.days as {
        availableDays: Weekday[];
        longRunDay: Weekday;
        runsPerWeek: number;
      };
      return { op: 'changeDays', args: { change: { from: date(args.from, 'from'), days } } };
    },
  ),
  change(
    'change_style',
    'Volume and difficulty',
    'Changes how the plan grows (steady: close to what the runner runs now; progressive: grows towards race day) and how hard it is (comfortable, balanced: about one hard session a week, challenging), from a Monday on.',
    schema(
      {
        from: MONDAY,
        style: schema(
          {
            volume: { type: 'string', enum: ['steady', 'progressive'] },
            difficulty: { type: 'string', enum: ['comfortable', 'balanced', 'challenging'] },
          },
          ['volume', 'difficulty'],
        ),
      },
      ['from', 'style'],
    ),
    (_ctx, args) => ({
      op: 'changeStyle',
      args: { change: { from: date(args.from, 'from'), style: args.style as Style } },
    }),
  ),
  change(
    'add_tune_up',
    'Add a tune-up race',
    'Adds a shorter race before the goal race, at least two weeks before it and before the taper. The plan eases around it. Leave goalTime out to use the predicted time.',
    schema(
      {
        date: DATE('Race day, today or later'),
        distance: {
          type: 'number',
          description: "Race distance in the runner's unit (km or mi), shorter than the goal race",
        },
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 60,
          description: 'Race name, 1 to 60 characters (default: Tune-up <distance>)',
        },
        goalTime: TIME('Goal time'),
      },
      ['date', 'distance'],
    ),
    ({ data }, args) => {
      const unit = unitOf(data);
      const distanceM = Math.round((args.distance as number) * metresPer(unit));
      const name = tuneUpName(args.name);
      const goalTimeS = timeArg(args.goalTime, 'goalTime');
      return {
        op: 'addTuneUp',
        args: {
          race: {
            date: date(args.date, 'date'),
            distanceM,
            ...(name !== undefined && { name }),
            ...(goalTimeS !== undefined && { goalTimeS }),
          },
        },
      };
    },
  ),
  change(
    'set_goal_time',
    'Goal time',
    "Sets the runner's target time for race day, or clears it when goalTime is left out. Paces don't change.",
    schema({ goalTime: TIME('Goal time for the race') }),
    (_ctx, args) => {
      const goalTimeS = timeArg(args.goalTime, 'goalTime');
      return { op: 'setGoalTime', args: goalTimeS === undefined ? {} : { goalTimeS } };
    },
  ),
  change(
    'plan_activity',
    'Add an activity',
    'Plans another sport (a hike, a ride, a game) on a day. A long or hard run next to it moves to another day or gets shorter.',
    schema(
      {
        date: DATE('Day of the activity, today or later'),
        type: { type: 'string', enum: ACTIVITY_TYPES },
        minutes: { type: 'integer', minimum: 1, description: 'How long, in minutes' },
        effort: { type: 'string', enum: ['easy', 'moderate', 'hard'] },
      },
      ['date', 'type', 'minutes'],
    ),
    (_ctx, args) => ({
      op: 'addActivity',
      args: {
        activity: {
          date: date(args.date, 'date'),
          type: args.type as ActivityType,
          minutes: args.minutes as number,
          ...(args.effort !== undefined && { effort: EFFORT_OF[args.effort as string] as Effort }),
        },
      },
    }),
  ),
  change(
    'remove_activity',
    'Remove an activity',
    'Removes a planned activity (another sport) from the plan. Runs moved for it stay where they are.',
    schema({ sessionId: SESSION_ID }, ['sessionId']),
    (_ctx, args) => ({ op: 'removeActivity', args: { sessionId: args.sessionId as string } }),
  ),
  change(
    'hot_day',
    'Hot day',
    'Marks a run day as hot so its paces slow down; when very hot the run goes by effort and heart rate. Temperature in °C for a runner in km, °F for a runner in mi.',
    schema(
      {
        date: DATE('Day of a planned run, today or later'),
        temperature: { type: 'integer', description: 'Expected temperature, °C (km) or °F (mi)' },
      },
      ['date', 'temperature'],
    ),
    ({ data }, args) => {
      const t = args.temperature as number;
      const celsius = unitOf(data) === 'mi' ? Math.round(((t - 32) * 5) / 9) : t;
      return { op: 'hotDay', args: { day: { date: date(args.date, 'date'), celsius } } };
    },
    { typed: (args) => args.temperature as number },
  ),
  change(
    'clear_hot_day',
    'Not hot after all',
    'Removes a hot day marked earlier, so the run goes back to its normal paces.',
    schema({ date: DATE('The hot day') }, ['date']),
    (_ctx, args) => ({ op: 'clearHotDay', args: { date: date(args.date, 'date') } }),
  ),
  change(
    'altitude_stay',
    'At altitude',
    'Records a stay at altitude so the paces of runs in it slow down; very high, runs go by effort and heart rate. Elevation in metres for a runner in km, feet for a runner in mi.',
    schema(
      {
        start: DATE('First day, today or later'),
        days: { type: 'integer', minimum: 1, description: 'How many days' },
        elevation: { type: 'integer', description: 'Elevation, m (km) or ft (mi)' },
      },
      ['start', 'days', 'elevation'],
    ),
    ({ data }, args) => {
      const elevation = args.elevation as number;
      const metres = unitOf(data) === 'mi' ? Math.round(elevation / FEET_PER_METRE) : elevation;
      return {
        op: 'atAltitude',
        args: {
          stay: { window: { start: date(args.start, 'start'), days: args.days as number }, metres },
        },
      };
    },
    { typed: (args) => args.elevation as number },
  ),
  change(
    'recalibrate',
    'Update race time',
    'Updates the paces from a recent race or time trial result. Not for the goal race itself, which the runner enters in the app.',
    schema(
      {
        distance: { type: 'string', enum: Object.keys(RESULT_DISTANCES) },
        time: TIME('Finish time'),
        date: DATE('Day of the result, today or earlier'),
      },
      ['distance', 'time', 'date'],
    ),
    ({ data }, args) => {
      const day = date(args.date, 'date');
      if (day > data.today) throw new InvalidRequestError('date', 'is in the future');
      const distanceM = distanceMetres(
        RESULT_DISTANCES[args.distance as string] as StandardDistance,
      );
      const timeS = timeArg(args.time, 'time') as number;
      return { op: 'recalibrate', args: { result: { distanceM, timeS, date: day } } };
    },
  ),
  change(
    'undo_change',
    'Undo a change',
    'Undoes a change from recent_changes, and every change made after it.',
    schema({ changeId: { type: 'string', description: 'Change id from recent_changes' } }, [
      'changeId',
    ]),
    ({ data }, args) => {
      const changeId = args.changeId as string;
      if (!historyOf(data).some((h) => h.id === changeId)) {
        throw new InvalidRequestError(
          'changeId',
          'is not a change that can be undone; see recent_changes',
        );
      }
      return { op: 'undo', args: { entryId: changeId } };
    },
  ),
  {
    name: 'suggestions',
    title: 'Suggestions',
    description:
      'Lists the suggestion cards the app shows today: a big activity before a hard run, missed runs, paces that look off, a skipped run. Each has an id for accept_suggestion; a skipped run points at ease_off or go_away instead.',
    category: 'plan',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: schema({}),
    run: withPlan((ctx, _args, plan) => suggestions(ctx, plan)),
  },
  {
    name: 'accept_suggestion',
    title: 'Accept a suggestion',
    description:
      'Previews the change a suggestion card offers. The activity card needs a choice: shorten or ease, as suggestions lists. Returns a preview; nothing changes until apply_change.',
    category: 'plan',
    access: 'change',
    annotations: READ_ONLY,
    inputSchema: schema(
      {
        id: { type: 'string', enum: ['activity', 'missed', 'pace'] },
        choice: { type: 'string', enum: ['shorten', 'ease'] },
      },
      ['id'],
    ),
    run: withPlan(acceptSuggestion),
  },
  {
    name: 'apply_change',
    title: 'Apply a change',
    description:
      "Applies a previewed change to the runner's plan. Call it only after showing the preview's summary and getting the runner's clear yes. A preview from before another change must be made again.",
    category: 'plan',
    access: 'change',
    alsoFor: 'strength',
    annotations: CHANGES_PLAN,
    inputSchema: schema({ preview_id: { type: 'string', description: 'Id from the preview' } }, [
      'preview_id',
    ]),
    run: applyChange,
  },
];
