import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Plan, Proposal } from '@plansays/engine';
import { PlanInvariantError, addActivity, addTuneUp } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { renderInRegion } from '../test/region';
import { TuneUpSheet } from './TuneUpSheet';

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, addTuneUp: vi.fn(engine.addTuneUp) };
});

const TODAY = '2026-12-11';

const show = (plan: Plan = fixturePlans.benchmark, region?: string) => {
  const { propose, proposed } = proposing(plan, TODAY);
  const onClose = vi.fn();
  const sheet = <TuneUpSheet plan={plan} today={TODAY} propose={propose} onClose={onClose} />;
  if (region === undefined) render(sheet);
  else renderInRegion(region, sheet);
  return { propose: proposed, onClose };
};

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;
const distances = () =>
  screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).closest('label')?.textContent);

describe('TuneUpSheet', () => {
  it('offers only distances shorter than the main race', () => {
    show(fixturePlans.half205Hilly);
    expect(distances()).toEqual(['1\u00a0mile', '5K', '10K', 'Other']);
  });

  it('offers 1 mile, 5K and Other for a 10K race, and 1 mile and Other for a 5K race', () => {
    show();
    expect(distances()).toEqual(['1\u00a0mile', '5K', 'Other']);
    cleanup();
    show(fixturePlans.beginner5k);
    expect(distances()).toEqual(['1\u00a0mile', 'Other']);
  });

  it('name prefills from the distance until edited', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Add a tune-up race' })).toBeTruthy();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
    pick('5K');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tune-up 5K');
    pick('1\u00a0mile');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tune-up 1 mile');
    type('Name', 'Parkrun');
    pick('5K');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Parkrun');
  });

  const sentRace = () => vi.mocked(addTuneUp).mock.lastCall?.[1];

  it('sends no name for an untouched suggestion, which the label still shows', () => {
    const { propose } = show(fixturePlans.half205Hilly);
    type('Date', '2026-12-14');
    pick('10K');
    fireEvent.click(submit());
    expect(sentRace()).toEqual({ date: '2026-12-14', distanceM: 10_000 });
    expect(propose.mock.calls[0]?.[1]).toBe('Tune-up race: Tune-up 10K, 14 Dec');
  });

  it('shows the suggestion again after the name was emptied and left, and sends none', () => {
    show();
    type('Date', '2026-12-19');
    pick('5K');
    type('Name', 'Parkrun');
    type('Name', ' ');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe(' ');
    expect(submit().disabled).toBe(false);
    fireEvent.blur(screen.getByLabelText('Name'));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tune-up 5K');
    fireEvent.click(submit());
    expect(sentRace()).toEqual({ date: '2026-12-19', distanceM: 5000 });
  });

  it('sends no name when the suggestion was typed back', () => {
    show();
    type('Date', '2026-12-19');
    pick('5K');
    type('Name', 'Parkrun');
    type('Name', 'Tune-up 5K ');
    fireEvent.click(submit());
    expect(sentRace()).toEqual({ date: '2026-12-19', distanceM: 5000 });
  });

  it('shows and names another distance in the numbers of the region', () => {
    show(fixturePlans.benchmark, 'DE');
    pick('Other');
    expect(screen.getByPlaceholderText('7,5')).toBeTruthy();
    for (const typed of ['6,2', '6.2']) {
      type('Other distance in km', typed);
      expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Tune-up 6,2 km');
    }
  });

  it('says how to write another distance once a field it cannot read is left', () => {
    show(fixturePlans.benchmark, 'DE');
    pick('Other');
    const field = screen.getByLabelText('Other distance in km');
    const hint = screen.getAllByRole('status')[0];
    type('Other distance in km', '7,');
    expect(hint?.textContent).toBe('');
    fireEvent.blur(field);
    expect(hint?.textContent).toBe('Write the distance as 5 or 7,5.');
    type('Other distance in km', ',5');
    expect(hint?.textContent).toBe('');
  });

  it('Preview change stays disabled until date and distance are valid', () => {
    show();
    expect(submit().disabled).toBe(true);
    type('Date', '2026-12-19');
    expect(submit().disabled).toBe(true);
    pick('Other');
    expect(submit().disabled).toBe(true);
    type('Other distance in km', '0');
    expect(submit().disabled).toBe(true);
    for (const bad of ['1e1', '0x10', '-5', '7.']) {
      type('Other distance in km', bad);
      expect(submit().disabled).toBe(true);
    }
    type('Other distance in km', '7,5');
    expect(submit().disabled).toBe(false);
    type('Date', '');
    expect(submit().disabled).toBe(true);
    type('Date', '2026-12-19');
    const [, hint] = screen.getAllByRole('status');
    if (!hint) throw new Error('expected the hint of the goal time');
    expect(hint.textContent).toBe('');
    type('Goal time', 'fast');
    expect(submit().disabled).toBe(true);
    expect(hint.textContent).toBe('Write the time as 22:30 or 1:05:00.');
    type('Goal time', '22:30');
    expect(hint.textContent).toBe('');
    expect(screen.getAllByRole('status')[1]).toBe(hint);
  });

  it('proposes addTuneUp with the label "Tune-up race: Parkrun 5K, 14 Dec"', () => {
    const { propose, onClose } = show(fixturePlans.half205Hilly);
    type('Date', '2026-12-14');
    pick('5K');
    type('Name', ' Parkrun 5K ');
    fireEvent.click(submit());
    expect(addTuneUp).toHaveBeenLastCalledWith(
      fixturePlans.half205Hilly,
      { date: '2026-12-14', distanceM: 5000, name: 'Parkrun 5K' },
      TODAY,
      [],
    );
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Tune-up race: Parkrun 5K, 14 Dec');
    expect(proposal.diff.days.length).toBeGreaterThan(0);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says why a day with a run that is done cannot hold a tune-up', () => {
    const { propose, proposed } = proposing(fixturePlans.benchmark, '2026-12-12', [
      '2026-12-12-run-1',
    ]);
    render(
      <TuneUpSheet
        plan={fixturePlans.benchmark}
        today="2026-12-12"
        propose={propose}
        onClose={vi.fn()}
      />,
    );
    type('Date', '2026-12-12');
    pick('5K');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'You already ran that day. Pick another date.',
    );
    expect(proposed).not.toHaveBeenCalled();
  });

  it('says why a day with a planned activity cannot hold a tune-up', () => {
    const hiking = addActivity(
      fixturePlans.benchmark,
      { date: '2026-12-19', type: 'hike', minutes: 120 },
      TODAY,
    ).proposed;
    const { propose } = show(hiking);
    type('Date', '2026-12-19');
    pick('5K');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'You planned an activity that day. Pick another date.',
    );
    expect(propose).not.toHaveBeenCalled();
  });

  it('an empty goal time uses the predicted time; h:mm:ss or mm:ss parses to seconds', () => {
    show();
    type('Date', '2026-12-19');
    pick('5K');
    fireEvent.click(submit());
    expect(vi.mocked(addTuneUp).mock.lastCall?.[1]).not.toHaveProperty('goalTimeS');
    type('Goal time', '22:30');
    fireEvent.click(submit());
    expect(vi.mocked(addTuneUp).mock.lastCall?.[1]).toMatchObject({ goalTimeS: 1350 });
    type('Goal time', '0:22:30');
    fireEvent.click(submit());
    expect(vi.mocked(addTuneUp).mock.lastCall?.[1]).toMatchObject({ goalTimeS: 1350 });
  });

  it('Other takes km, as metres', () => {
    show();
    type('Date', '2026-12-19');
    pick('Other');
    type('Other distance in km', '7.5');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tune-up 7.5 km');
    fireEvent.click(submit());
    expect(vi.mocked(addTuneUp).mock.lastCall?.[1]).toMatchObject({ distanceM: 7500 });
  });

  it('shows the hint under Goal time', () => {
    show();
    expect(screen.getByText('Leave empty to use your predicted time.')).toBeTruthy();
  });

  it.each([
    ['benchmark', '2026-12-10', undefined, 'Pick a date from today on.'],
    ['benchmark', '2027-02-01', undefined, 'Pick a date inside your plan.'],
    ['benchmark', '2027-01-11', undefined, 'Pick a date at least two weeks before your race.'],
    ['marathon315', '2027-04-02', undefined, 'Pick a date before your taper starts.'],
    [
      'benchmark',
      '2026-12-22',
      '2026-12-19',
      'Pick a date at least a week from your other tune-up.',
    ],
  ] as const)('maps the real %s race.date error for %s to plain copy', (id, date, first, line) => {
    const base = fixturePlans[id];
    const plan = first
      ? addTuneUp(base, { date: first, distanceM: 5000, name: 'First' }, TODAY).proposed
      : base;
    show(plan);
    type('Date', date);
    pick('1\u00a0mile');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(line);
  });

  it('says a goal time outside a running pace plainly', () => {
    show();
    type('Date', '2026-12-19');
    pick('5K');
    type('Goal time', '5:00');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a goal time that gives a pace from 2:30 to 15:00 per km.',
    );
  });

  it('says an engine bug plainly and logs it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(addTuneUp).mockImplementationOnce(() => {
      throw new PlanInvariantError('raceDay', 1, 'broken');
    });
    show();
    type('Date', '2026-12-19');
    pick('5K');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('clears the error when a field changes', () => {
    show();
    type('Date', '2027-01-11');
    pick('5K');
    fireEvent.click(submit());
    expect(screen.getByRole('alert')).toBeTruthy();
    type('Date', '2026-12-19');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names a typed race and its limits in miles', () => {
    const { propose } = proposing(fixturePlans.benchmark, TODAY, [], 'mi');
    renderInMiles(
      <TuneUpSheet
        plan={fixturePlans.benchmark}
        today={TODAY}
        propose={propose}
        onClose={vi.fn()}
      />,
    );
    type('Date', '2026-12-19');
    pick('Other');
    type('Other distance in miles', '5');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tune-up 5 mi');
    fireEvent.click(submit());
    expect(vi.mocked(addTuneUp).mock.lastCall?.[1]).toMatchObject({ distanceM: 8047 });
    type('Other distance in miles', '0.3');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'Pick a distance of at least 0.7\u00a0mi, shorter than your race.',
    );
    pick('5K');
    type('Goal time', '5:00');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a goal time that gives a pace from 4:02 to 24:08 per mile.',
    );
    expectNoKm();
  });

  it('accepts the least distance it names in miles and refuses one under 1 km', () => {
    const { propose, proposed } = proposing(fixturePlans.benchmark, TODAY, [], 'mi');
    renderInMiles(
      <TuneUpSheet
        plan={fixturePlans.benchmark}
        today={TODAY}
        propose={propose}
        onClose={vi.fn()}
      />,
    );
    type('Date', '2026-12-19');
    pick('Other');
    type('Other distance in miles', '0.62');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'Pick a distance of at least 0.7\u00a0mi, shorter than your race.',
    );
    expect(proposed).not.toHaveBeenCalled();
    type('Other distance in miles', '0.7');
    fireEvent.click(submit());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(proposed).toHaveBeenCalledOnce();
  });
});
