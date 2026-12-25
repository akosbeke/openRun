import { act, render, screen, within } from '@testing-library/react';
import { generatePlan, hrSummary, logSession, summarize } from '@plansays/engine';
import { textFor, unbroken } from '@plansays/text';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  RunRecord,
  RunSession,
  SessionLog,
} from '@plansays/engine';
import { vi } from 'vitest';
import { addDays, raceSession, sessionsOn } from '../lib/dates';
import type { DayContext } from '../lib/dayState';
import { toHash } from '../lib/route';
import { mainPaceParts, purposeOf } from '../lib/session';
import runFixture from '../test/fixtures/run.json';
import { wordsOf } from '../test/measure';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans, withActivity, withTuneUp } from '../test/plans';
import { ActivityGlyph } from './ActivityRow';
import { DayPanel } from './DayPanel';
import { Icon } from './ui/Icon';
import type { IconName } from './ui/Icon';

const text = textFor('en');
const explain = text.reason;

const tracks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), remove: vi.fn() }));
vi.mock('../lib/storage', async (original) => ({
  ...(await original<typeof import('../lib/storage')>()),
  trackStore: () => tracks,
}));
afterEach(() => vi.resetAllMocks());

const { benchmark } = fixturePlans;
const RUN_DAY = '2026-11-26';
const STRENGTH_DAY = '2026-11-25';
const REST_DAY = '2026-11-27';

const runOn = (plan: Plan, date: IsoDate): RunSession => {
  const run = sessionsOn(plan, date).find((s) => s.kind === 'run');
  if (!run) throw new Error(`expected a run on ${date}`);
  return run;
};
const cruise = runOn(benchmark, RUN_DAY);
const raceOf = (plan: Plan) => {
  const race = raceSession(plan);
  if (!race) throw new Error('expected a race');
  return race;
};
const record = runFixture as RunRecord;

const ctx = (today: IsoDate, over: Partial<DayContext> = {}): DayContext => ({
  plan: benchmark,
  today,
  pendingIds: [],
  ...over,
});
const logged = (entry: Partial<SessionLog>): Plan =>
  logSession(benchmark, { sessionId: cruise.id, date: RUN_DAY, status: 'done', ...entry }, RUN_DAY);

// The parts of the panel as a runner reads them
const panel = () => screen.getByRole('heading', { level: 2 }).closest('.effort-panel');
const kicker = () => panel()?.querySelector('.hero-kicker')?.textContent;
const icon = () => panel()?.querySelector('.hero-kicker svg')?.innerHTML;
const iconOf = (name: IconName) =>
  render(<Icon name={name} />).container.querySelector('svg')?.innerHTML;
const title = () => screen.getByRole('heading', { level: 2 }).textContent;
const figures = () => [...(panel()?.querySelectorAll('.figure') ?? [])].map((f) => f.textContent);
const target = (id: string, date: IsoDate) => toHash({ name: 'workout', id }, date);
const expectLinkTo = (id: string, date: IsoDate) => {
  expect(panel()?.tagName).toBe('A');
  expect(panel()?.getAttribute('href')).toBe(target(id, date));
  expect(panel()?.querySelector('a, button')).toBeNull();
};
const plannedFigures = [
  'Time about 38 min',
  `Pace ${wordsOf(mainPaceParts(cruise, benchmark.profile, 'outdoor', 'km', text))}`,
];

describe('DayPanel on a run day', () => {
  it('marks the panel with its session, so it can grow into that page', () => {
    const { container } = render(<DayPanel ctx={ctx(RUN_DAY)} date={RUN_DAY} />);
    expect(container.querySelector('[data-session]')?.getAttribute('data-session')).toBe(cruise.id);
  });

  it.each([
    ['today', RUN_DAY, 'Plan says threshold'],
    ['to come', '2026-11-23', 'Threshold'],
    ['missed', '2026-12-01', 'Threshold'],
  ])('shows a run %s in its effort with the planned figures', (_state, today, above) => {
    render(<DayPanel ctx={ctx(today)} date={RUN_DAY} />);
    expect(kicker()).toBe(above);
    expect(title()).toBe(
      `${text.runName(cruise.nameId)}\n${unbroken(text.plan.session.size(cruise, 'km'))}`,
    );
    const purpose = purposeOf(cruise);
    if (!purpose) throw new Error('expected a purpose');
    expect(within(panel() as HTMLElement).getByText(text.reason(purpose, 'km'))).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Effort shape/ })).toBeTruthy();
    expect(figures()).toEqual(plannedFigures);
    expect((panel() as HTMLElement).style.background).toBe('var(--fill-4)');
    expectLinkTo(cruise.id, RUN_DAY);
  });

  it('shows what was recorded for a done run, with the heart rate once its track is read', async () => {
    let finish: (track: string) => void = () => undefined;
    tracks.read.mockReturnValue(new Promise<string>((resolve) => (finish = resolve)));
    const plan = logged({ where: 'outdoors', runId: record.id });
    render(<DayPanel ctx={ctx(RUN_DAY, { plan })} date={RUN_DAY} run={summarize(record)} />);
    expect(kicker()).toBe('Done');
    expect(title()).toBe(`${text.runName(cruise.nameId)}\n5.00\u00a0km`);
    expect(figures()).toEqual(['Time 27:30', 'Pace 5:30 /km']);
    await act(async () => finish(JSON.stringify(record.track)));
    expect(figures()).toEqual([
      'Time 27:30',
      'Pace 5:30 /km',
      `Heart rate ${hrSummary(record.track)?.avg} bpm`,
    ]);
    expectLinkTo(cruise.id, RUN_DAY);
  });

  it('shows no heart rate when the track has none', async () => {
    const track = record.track.map(({ t, d }) => ({ t, d }));
    tracks.read.mockResolvedValue(JSON.stringify(track));
    const plan = logged({ where: 'outdoors', runId: record.id });
    render(<DayPanel ctx={ctx(RUN_DAY, { plan })} date={RUN_DAY} run={summarize(record)} />);
    await act(async () => undefined);
    expect(tracks.read).toHaveBeenCalled();
    expect(figures()).toEqual(['Time 27:30', 'Pace 5:30 /km']);
  });

  it('keeps the planned figures of a done run without a record', () => {
    render(<DayPanel ctx={ctx(RUN_DAY, { plan: logged({ where: 'outdoors' }) })} date={RUN_DAY} />);
    expect(kicker()).toBe('Done');
    expect(icon()).toBe(iconOf('check'));
    expect(title()).toBe(
      `${text.runName(cruise.nameId)}\n${unbroken(text.plan.session.size(cruise, 'km'))}`,
    );
    expect(figures()).toEqual(plannedFigures);
    expectLinkTo(cruise.id, RUN_DAY);
  });

  it('says a treadmill run that waits for its speeds is recorded', () => {
    render(<DayPanel ctx={ctx('2026-12-01', { pendingIds: [cruise.id] })} date={RUN_DAY} />);
    expect(kicker()).toBe('Recorded');
    expect(icon()).toBe(iconOf('chevron'));
    expect(title()).toBe(
      `${text.runName(cruise.nameId)}\n${unbroken(text.plan.session.size(cruise, 'km'))}`,
    );
    expect(figures()).toEqual(plannedFigures);
    expectLinkTo(cruise.id, RUN_DAY);
  });

  it('says a treadmill run of today that waits for its speeds is recorded', () => {
    render(<DayPanel ctx={ctx(RUN_DAY, { pendingIds: [cruise.id] })} date={RUN_DAY} />);
    expect(kicker()).toBe('Recorded');
  });

  it('shows a skipped run without colour, with the reason in place of the figures', () => {
    const plan = logged({ status: 'skipped', skipReason: 'tiredOrSore' });
    render(<DayPanel ctx={ctx(RUN_DAY, { plan })} date={RUN_DAY} />);
    expect(kicker()).toBe('Skipped');
    expect(title()).toBe(
      `${text.runName(cruise.nameId)}\n${unbroken(text.plan.session.size(cruise, 'km'))}`,
    );
    expect(screen.getByText('Tired or sore')).toBeTruthy();
    expect(figures()).toEqual([]);
    expect(screen.queryByRole('img')).toBeNull();
    expect((panel() as HTMLElement).style.background).toBe('');
    expectLinkTo(cruise.id, RUN_DAY);
  });

  it('shows an easy run with strides as Easy, as a panel and as the next run', () => {
    const plan = fixturePlans.baseOpenEnded;
    const day = '2026-12-14';
    expect(runOn(plan, day).templateId).toBe('easy-strides');
    const { unmount } = render(<DayPanel ctx={ctx(day, { plan })} date={day} />);
    expect(kicker()).toBe('Plan says easy');
    expect((panel() as HTMLElement).style.background).toBe('var(--fill-2)');
    expect(figures()[1]).toBe('Pace no faster than 6:17 /km');
    unmount();
    const second = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.templateId === 'hill-sprints');
    if (!second) throw new Error('expected hill sprints');
    const eve = addDays(second.date, -1);
    const rest: Plan = {
      ...plan,
      weeks: plan.weeks.map((w) => ({ ...w, sessions: w.sessions.filter((s) => s.date !== eve) })),
    };
    render(<DayPanel ctx={ctx(eve, { plan: rest })} date={eve} />);
    expect(screen.getByRole('link', { name: /^Tomorrow/ }).style.background).toBe('var(--fill-2)');
  });

  it('gives the same average heart rate as the page of the run', async () => {
    const track = [
      { t: 0, d: 0, hr: 100 },
      { t: 100, d: 300, hr: 140 },
      { t: 400, d: 1200, hr: 160 },
    ];
    tracks.read.mockResolvedValue(JSON.stringify(track));
    const plan = logged({ where: 'outdoors', runId: record.id });
    render(<DayPanel ctx={ctx(RUN_DAY, { plan })} date={RUN_DAY} run={summarize(record)} />);
    await act(async () => undefined);
    expect(figures()).toContain(`Heart rate ${hrSummary(track)?.avg} bpm`);
  });

  it('sizes a run without a distance by its time', () => {
    const plan = fixturePlans.runWalkFirstTimer;
    const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('expected a run');
    expect(run.estimatedDistanceM).toBeUndefined();
    render(<DayPanel ctx={ctx(run.date, { plan })} date={run.date} />);
    expect(title()).toMatch(new RegExp(`^${text.runName(run.nameId)}\n\\d+\\smin$`));
  });

  it('shows the planned and the recorded run in miles', async () => {
    tracks.read.mockResolvedValue(JSON.stringify(record.track));
    const { rerender } = renderInMiles(<DayPanel ctx={ctx(RUN_DAY)} date={RUN_DAY} />);
    expect(title()).toMatch(/\smi$/);
    expect(figures()[1]).toMatch(/\/mi$/);
    expectNoKm();
    const plan = logged({ where: 'outdoors', runId: record.id });
    rerender(<DayPanel ctx={ctx(RUN_DAY, { plan })} date={RUN_DAY} run={summarize(record)} />);
    await act(async () => undefined);
    expect(title()).toBe(`${text.runName(cruise.nameId)}\n3.11\u00a0mi`);
    expect(figures()[1]).toMatch(/\/mi$/);
    expectNoKm();
  });
});

describe('DayPanel on a race day', () => {
  const { request } = benchmark;
  if (request.kind !== 'race') throw new Error('benchmark is a race');
  const named = (race: Partial<typeof request.race>): Plan =>
    generatePlan({ ...request, race: { ...request.race, ...race } });

  const figureRows = () =>
    [...(panel()?.querySelectorAll('.figures') ?? [])].map((row) =>
      [...row.querySelectorAll('.figure')].map((f) => f.textContent),
    );

  it('shows the goal beside the fitness, with the estimate under them, on race day', () => {
    const plan = named({ name: 'Spring 10K', goalTimeS: 3000 });
    const race = raceOf(plan);
    if (!race.forecast) throw new Error('expected a forecast');
    render(<DayPanel ctx={ctx(race.date, { plan })} date={race.date} />);
    expect(kicker()).toBe('Plan says race');
    expect(title()).toBe('Spring 10K\n10\u00a0km');
    expect(figureRows()).toEqual([
      ['Goal 50:00', `Fitness today ${text.format.raceTime(race.targetTimeS)}`],
      [`Estimated finish ${text.format.raceRange(race.forecast.fastS, race.forecast.slowS)}`],
    ]);
    expect(screen.queryByRole('img')).toBeNull();
    expectLinkTo(race.id, race.date);
  });

  it('says Race before and after the day, and leaves out a goal that is not set', () => {
    const race = raceOf(benchmark);
    const { rerender } = render(<DayPanel ctx={ctx(RUN_DAY)} date={race.date} />);
    expect(kicker()).toBe('Race');
    expect(figureRows().map((row) => row.map((f) => f?.split(' ')[0]))).toEqual([
      ['Fitness'],
      ['Estimated'],
    ]);
    rerender(<DayPanel ctx={ctx(addDays(race.date, 1))} date={race.date} />);
    expect(kicker()).toBe('Race');
  });

  it('says Race day once the race of today has a result', () => {
    const { date, distanceM } = raceOf(benchmark);
    const goalResult = { distanceM, date, timeS: 3000 };
    render(<DayPanel ctx={ctx(date, { goalResult })} date={date} />);
    expect(kicker()).toBe('Race day');
  });

  it('shows a race name that looks like HTML as literal text', () => {
    const plan = named({ name: '<b>Fut</b>' });
    const { date } = raceOf(plan);
    const { container } = render(<DayPanel ctx={ctx(date, { plan })} date={date} />);
    expect(title()).toBe('<b>Fut</b>\n10\u00a0km');
    expect(container.querySelector('b')).toBeNull();
  });

  it.each([
    ['10k', '10K race'],
    ['half', 'Half marathon'],
    [{ customM: 15_000 }, '15 km race'],
  ] as const)('does not repeat the distance of an unnamed race (%j)', (distance, name) => {
    const plan = named({ distance });
    const { date } = raceOf(plan);
    const { unmount } = render(<DayPanel ctx={ctx(date, { plan })} date={date} />);
    expect(title()).toBe(unbroken(name));
    unmount();
    const eve = addDays(date, -1);
    render(<DayPanel ctx={ctx(eve, { plan })} date={eve} />);
    expect(
      screen.getByRole('link', { name: `Tomorrow ${name.replace(' km', '\u00a0km')}` }),
    ).toBeTruthy();
  });

  it('keeps the distance of a race the runner named like one', () => {
    const plan = named({ name: '10 km race' });
    const { date } = raceOf(plan);
    render(<DayPanel ctx={ctx(date, { plan })} date={date} />);
    expect(title()).toBe('10\u00a0km race\n10\u00a0km');
  });

  it('shows a tune-up with its target', () => {
    const plan = withTuneUp(
      benchmark,
      { date: '2026-11-28', distanceM: 5000, name: 'Parkrun' },
      '2026-11-23',
    );
    const tuneUp = sessionsOn(plan, '2026-11-28').find((s) => s.kind === 'tuneUp');
    if (tuneUp?.kind !== 'tuneUp') throw new Error('expected a tune-up');
    const { rerender } = render(<DayPanel ctx={ctx('2026-11-28', { plan })} date="2026-11-28" />);
    expect(kicker()).toBe('Plan says tune-up');
    expect(title()).toBe('Parkrun\n5\u00a0km');
    expect(figures()).toEqual([`Predicted ${text.format.raceTime(tuneUp.targetTimeS)}`]);
    expect(screen.queryByRole('img')).toBeNull();
    expectLinkTo(tuneUp.id, '2026-11-28');
    rerender(<DayPanel ctx={ctx(RUN_DAY, { plan })} date="2026-11-28" />);
    expect(kicker()).toBe('Tune-up');
  });
});

describe('DayPanel without a run', () => {
  it('shows a strength day as one link, without colour', () => {
    const strength = sessionsOn(benchmark, STRENGTH_DAY).find((s) => s.kind === 'strength');
    if (strength?.kind !== 'strength') throw new Error('expected strength');
    render(<DayPanel ctx={ctx(STRENGTH_DAY)} date={STRENGTH_DAY} />);
    expect(kicker()).toBe('Plan says strength');
    expect(title()).toBe('Upper body');
    expect(screen.getByText(`${strength.minutes} min, ${strength.intensity}`)).toBeTruthy();
    expect(figures()).toEqual([]);
    expect((panel() as HTMLElement).style.background).toBe('');
    expectLinkTo(strength.id, STRENGTH_DAY);
  });

  it('shows rest, and tomorrow’s run as a link under it', () => {
    render(<DayPanel ctx={ctx(REST_DAY)} date={REST_DAY} />);
    expect(kicker()).toBe('Plan says');
    expect(title()).toBe('Rest');
    expect(screen.getByText('Nothing planned today.')).toBeTruthy();
    expect(panel()?.tagName).toBe('DIV');
    const next = runOn(benchmark, '2026-11-28');
    const link = screen.getByRole('link', { name: 'Tomorrow Structured fartlek, 6.1\u00a0km' });
    expect(link.getAttribute('href')).toBe(target(next.id, REST_DAY));
    expect(link.style.background).toBe(`var(--fill-${next.effort})`);
  });

  it.each([
    ['to come', '2026-11-24'],
    ['past', '2026-11-28'],
  ])('says nothing above Rest on a day %s', (_state, today) => {
    render(<DayPanel ctx={ctx(today)} date={REST_DAY} />);
    expect(kicker()).toBe('');
    expect(title()).toBe('Rest');
  });

  it('says only Strength above a strength day to come', () => {
    render(<DayPanel ctx={ctx('2026-11-24')} date={STRENGTH_DAY} />);
    expect(kicker()).toBe('Strength');
  });

  it('names the weekday of a next run that is not tomorrow', () => {
    render(<DayPanel ctx={ctx('2026-11-24')} date={REST_DAY} />);
    expect(screen.getByRole('link', { name: /^Saturday Structured fartlek/ })).toBeTruthy();
  });

  it('names today’s run as such on the rest day before it', () => {
    render(<DayPanel ctx={ctx('2026-11-28')} date={REST_DAY} />);
    expect(screen.getByRole('link', { name: /^Today Structured fartlek/ })).toBeTruthy();
  });

  it('names an unnamed race of another length in miles the day before it', () => {
    const plan = customRacePlan();
    const eve = addDays(raceOf(plan).date, -1);
    renderInMiles(<DayPanel ctx={ctx(eve, { plan })} date={eve} />);
    expect(screen.getByRole('link', { name: 'Tomorrow 9.3\u00a0mi race' })).toBeTruthy();
    expectNoKm();
  });

  it('shows rest alone after the last session of the plan', () => {
    const last = benchmark.weeks.at(-1)?.sessions.at(-1);
    if (!last) throw new Error('expected a last session');
    const after = addDays(last.date, 1);
    render(<DayPanel ctx={ctx(after)} date={after} />);
    expect(title()).toBe('Rest');
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('DayPanel with activities', () => {
  const hike = (date: IsoDate): ActivityRecord => ({
    id: `hike-${date}`,
    source: { bundleId: 'com.apple.health.test' },
    start: `${date}T08:00:00.000Z`,
    end: `${date}T11:02:00.000Z`,
    date,
    type: 'hike',
    durationS: 10920,
    distanceM: 12000,
    avgHr: 118,
    ascentM: 640,
  });
  const follows = (a: Node, b: Node) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const activities = () => screen.getByRole('region', { name: 'Activities' });

  it('shows the day’s activities below the session', () => {
    render(<DayPanel ctx={ctx(RUN_DAY, { activities: [hike(RUN_DAY)] })} date={RUN_DAY} />);
    expect(follows(panel() as Node, activities())).toBe(true);
    const row = within(activities()).getByRole('listitem');
    expect(within(row).getByText('Hike')).toBeTruthy();
    expect(within(row).getByText('640 m climb · 118 bpm')).toBeTruthy();
    expect(row.textContent).not.toContain('Thu 26 Nov');
  });

  it('a rest day with a hike shows the hike between Rest and the next run', () => {
    render(<DayPanel ctx={ctx(REST_DAY, { activities: [hike(REST_DAY)] })} date={REST_DAY} />);
    expect(title()).toBe('Rest');
    expect(screen.getByText('Nothing planned today.')).toBeTruthy();
    const next = screen.getByRole('link', { name: /^Tomorrow / });
    expect(follows(panel() as Node, activities())).toBe(true);
    expect(follows(activities(), next)).toBe(true);
    expect(within(activities()).getByText('Hike')).toBeTruthy();
  });

  it('shows no activities panel on a day without one', () => {
    render(<DayPanel ctx={ctx(REST_DAY, { activities: [] })} date={REST_DAY} />);
    expect(screen.queryByRole('region', { name: 'Activities' })).toBeNull();
  });
});

describe('DayPanel with a planned activity', () => {
  const TODAY = '2026-11-23';
  const hiked = withActivity(
    benchmark,
    { date: REST_DAY, type: 'hike', minutes: 180, effort: 5 },
    TODAY,
  );
  const planned = sessionsOn(hiked, REST_DAY).find((s) => s.kind === 'activity');
  if (planned?.kind !== 'activity') throw new Error('expected a planned hike');
  const logged = (date: IsoDate, type: ActivityRecord['type']): ActivityRecord => ({
    id: `${type}-${date}`,
    source: { bundleId: 'com.apple.health.test' },
    start: `${date}T08:00:00.000Z`,
    end: `${date}T11:02:00.000Z`,
    date,
    type,
    durationS: 10920,
  });
  const activities = () => screen.getByRole('region', { name: 'Activities' });

  it('a planned activity shows Planned, then Done when a matching activity is logged', () => {
    const { unmount } = render(<DayPanel ctx={ctx(TODAY, { plan: hiked })} date={REST_DAY} />);
    expect(kicker()).toBe('Planned activity');
    expect(icon()).toBe(
      render(<ActivityGlyph type="hike" size={18} />).container.querySelector('svg')?.innerHTML,
    );
    expect(title()).toBe('Hike');
    expect(
      within(panel() as HTMLElement).getByText(
        explain({ code: 'PLANNED_ACTIVITY', params: { type: 'hike' } }, 'km'),
      ),
    ).toBeTruthy();
    expect(figures()).toEqual(['Time 3 h', 'Effort Hard']);
    expect((panel() as HTMLElement).style.background).toBe('');
    expectLinkTo(planned.id, REST_DAY);
    expect(screen.queryByRole('region', { name: 'Activities' })).toBeNull();
    // The hike moved the runs around it, so the next one is not tomorrow's
    expect(document.querySelector('a.next-run')?.textContent).toMatch(/^(Sunday|Monday) /);
    unmount();

    const hike = logged(REST_DAY, 'hike');
    render(<DayPanel ctx={ctx(REST_DAY, { plan: hiked, activities: [hike] })} date={REST_DAY} />);
    expect(kicker()).toBe('Planned activity · done');
    expect(panel()?.querySelector('.hero-kicker > svg')?.innerHTML).toBe(iconOf('check'));
    expect(within(activities()).getByText('Hike')).toBeTruthy();
  });

  it('is not done for an activity of another type or day', () => {
    render(
      <DayPanel
        ctx={ctx(REST_DAY, {
          plan: hiked,
          activities: [logged(REST_DAY, 'walk'), logged('2026-11-26', 'hike')],
        })}
        date={REST_DAY}
      />,
    );
    expect(kicker()).toBe('Planned activity');
  });

  it('shows only the time when the effort is not set', () => {
    const plan = withActivity(benchmark, { date: REST_DAY, type: 'cycle', minutes: 95 }, TODAY);
    render(<DayPanel ctx={ctx(TODAY, { plan })} date={REST_DAY} />);
    expect(title()).toBe('Ride');
    expect(figures()).toEqual(['Time 1 h 35 min']);
  });

  it('shows a planned activity on a run day as a row in Activities, under the run', () => {
    const plan = withActivity(
      benchmark,
      { date: RUN_DAY, type: 'yoga', minutes: 30, effort: 2 },
      TODAY,
    );
    const yoga = sessionsOn(plan, RUN_DAY).find((s) => s.kind === 'activity');
    if (!yoga) throw new Error('expected a planned yoga session');
    const { unmount } = render(<DayPanel ctx={ctx(TODAY, { plan })} date={RUN_DAY} />);
    expect(kicker()).toBe('Threshold');
    const link = within(activities()).getByRole('link', { name: /^Yoga/ });
    expect(link.getAttribute('href')).toBe(target(yoga.id, RUN_DAY));
    expect(link.textContent).toContain('Planned · easy');
    expect(link.textContent).toContain('30 min');
    unmount();

    render(
      <DayPanel
        ctx={ctx(RUN_DAY, { plan, activities: [logged(RUN_DAY, 'yoga')] })}
        date={RUN_DAY}
      />,
    );
    const done = within(activities()).getByRole('link', { name: /^Yoga/ });
    expect(done.textContent).toContain('Done · easy');
    expect(done.querySelector('.plan-day-done svg')?.innerHTML).toBe(iconOf('check'));
    expect(within(activities()).getAllByRole('listitem')).toHaveLength(2);
  });

  it('does not speak as the plan for an activity the runner planned for today', () => {
    render(<DayPanel ctx={ctx(REST_DAY, { plan: hiked })} date={REST_DAY} />);
    expect(kicker()).toBe('Planned activity');
  });

  it('a past planned activity that was not done says only its effort', () => {
    const plan = withActivity(
      benchmark,
      { date: RUN_DAY, type: 'yoga', minutes: 30, effort: 2 },
      TODAY,
    );
    render(<DayPanel ctx={ctx(REST_DAY, { plan })} date={RUN_DAY} />);
    const row = within(activities()).getByRole('link', { name: /^Yoga/ });
    expect(row.textContent).toContain('Easy');
    expect(row.textContent).not.toContain('Planned');
  });
});

describe('DayPanel with a start time', () => {
  const startTimes = { [cruise.id]: '18:00' };

  it('shows it beside the word above the title', () => {
    render(<DayPanel ctx={ctx(RUN_DAY, { startTimes })} date={RUN_DAY} />);
    expect(kicker()).toBe('Plan says threshold · 18:00');
  });

  it('shows none once the run is logged', async () => {
    const plan = logged({ effort: 5 });
    render(<DayPanel ctx={ctx(RUN_DAY, { plan, startTimes })} date={RUN_DAY} />);
    await act(async () => undefined);
    expect(kicker()).toBe('Done');
    expect(screen.queryByText(/18:00/)).toBeNull();
  });

  it('shows it on the next run under a rest day', () => {
    const next = runOn(benchmark, '2026-11-28');
    const at = ctx(REST_DAY, { startTimes: { [next.id]: '09:00' } });
    render(<DayPanel ctx={at} date={REST_DAY} />);
    expect(screen.getByRole('link', { name: /^Tomorrow · 09:00 / })).toBeTruthy();
  });

  it('shows it on an activity beside the run', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-12-19', type: 'yoga', minutes: 30 },
      '2026-12-11',
    );
    const yoga = sessionsOn(plan, '2026-12-19').find((s) => s.kind === 'activity');
    const at = ctx('2026-12-19', { plan, startTimes: { [yoga?.id ?? '']: '20:00' } });
    render(<DayPanel ctx={at} date="2026-12-19" />);
    expect(screen.getByText('Planned · 20:00')).toBeTruthy();
    expect(kicker()).not.toContain('20:00');
  });

  it('shows none for a run that waits for its treadmill speeds', () => {
    render(<DayPanel ctx={ctx(RUN_DAY, { startTimes, pendingIds: [cruise.id] })} date={RUN_DAY} />);
    expect(kicker()).toBe('Recorded');
  });

  it('shows none for a planned activity that is done', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-12-19', type: 'yoga', minutes: 30 },
      '2026-12-11',
    );
    const yoga = sessionsOn(plan, '2026-12-19').find((s) => s.kind === 'activity');
    const done: ActivityRecord = {
      id: 'a1',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-12-19T07:00:00.000Z',
      end: '2026-12-19T08:00:00.000Z',
      date: '2026-12-19',
      type: 'yoga',
      durationS: 3600,
    };
    const at = ctx('2026-12-19', {
      plan,
      activities: [done],
      startTimes: { [yoga?.id ?? '']: '20:00' },
    });
    render(<DayPanel ctx={at} date="2026-12-19" />);
    expect(screen.getByText('Done')).toBeTruthy();
    expect(screen.queryByText(/20:00/)).toBeNull();
  });
});
