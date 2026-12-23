import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { unbroken } from '@plansays/text';
import { addActivity } from '@plansays/engine';
import type { ActivityType, IsoDate, Plan } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { vi } from 'vitest';
import { raceSession } from '../lib/dates';
import { TextContext } from '../lib/text';
import { proposing } from '../test/propose';
import { fixturePlans, withActivity } from '../test/plans';
import { ActivitySheet } from './ActivitySheet';

const { benchmark } = fixturePlans;
const TODAY = '2026-12-11';
const DAY = '2026-12-18';

const show = (
  plan: Plan = benchmark,
  date?: IsoDate,
  { pendingIds = [], until = '2027-01-24' }: { pendingIds?: string[]; until?: IsoDate } = {},
) => {
  const { propose, proposed } = proposing(plan, TODAY, pendingIds);
  const onClose = vi.fn();
  render(
    <ActivitySheet
      today={TODAY}
      {...(date !== undefined && { date })}
      until={until}
      propose={propose}
      onClose={onClose}
    />,
  );
  return { propose: proposed, onClose };
};

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const select = () => screen.getByLabelText('Activity') as HTMLSelectElement;
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;
const fill = (date: IsoDate, minutes: string) => {
  type('Date', date);
  type('Time in minutes', minutes);
};

describe('ActivitySheet', () => {
  it('proposes the activity with the chosen type, minutes and effort', () => {
    const { propose, onClose } = show();
    expect(screen.getByRole('heading', { name: 'Add an activity' })).toBeTruthy();
    fireEvent.change(select(), { target: { value: 'hike' } });
    fill(DAY, '180');
    fireEvent.click(screen.getByRole('button', { name: 'Hard' }));
    fireEvent.click(submit());
    expect(propose).toHaveBeenCalledWith(
      addActivity(benchmark, { date: DAY, type: 'hike', minutes: 180, effort: 5 }, TODAY),
      'Add hike',
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers Easy, Moderate and Hard with none chosen, and leaves the effort out then', () => {
    const { propose } = show();
    fireEvent.change(select(), { target: { value: 'cycle' } });
    fill(DAY, '90');
    const efforts = within(screen.getByRole('group', { name: 'Effort' })).getAllByRole('button');
    expect(efforts.map((b) => b.textContent)).toEqual(['Easy', 'Moderate', 'Hard']);
    expect(efforts.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);
    fireEvent.click(submit());
    fireEvent.click(screen.getByRole('button', { name: 'Easy' }));
    fireEvent.click(submit());
    fireEvent.click(screen.getByRole('button', { name: 'Moderate' }));
    fireEvent.click(submit());
    const activity = { date: DAY, type: 'cycle', minutes: 90 } as const;
    expect(propose.mock.calls).toEqual([
      [addActivity(benchmark, activity, TODAY), 'Add ride'],
      [addActivity(benchmark, { ...activity, effort: 2 }, TODAY), 'Add ride'],
      [addActivity(benchmark, { ...activity, effort: 3 }, TODAY), 'Add ride'],
    ]);
  });

  it('clears the effort when the chosen one is tapped again', () => {
    const { propose } = show();
    fill(DAY, '90');
    const hard = screen.getByRole('button', { name: 'Hard' });
    fireEvent.click(hard);
    expect(hard.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(hard);
    expect(hard.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(submit());
    expect(propose).toHaveBeenCalledWith(
      addActivity(benchmark, { date: DAY, type: 'hike', minutes: 90 }, TODAY),
      'Add hike',
    );
  });

  it('lists every activity by name, in order, with Hike chosen', () => {
    show();
    const names = [...select().options].map((o) => o.textContent ?? '');
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(names).toContain('Downhill ski');
    expect(names).not.toContain('downhillSki');
    expect(select().value).toBe('hike');
  });

  it('sorts by the alphabet of the language of the app', () => {
    // In Hungarian "cs" is a letter after "c"
    const names: Partial<Record<ActivityType, string>> = { hike: 'Csapat', walk: 'Cukor' };
    const sorted = (language: 'en' | 'hu') => {
      const text = { ...textFor(language), activityName: (t: ActivityType) => names[t] ?? 'Z' };
      render(
        <TextContext.Provider value={text}>
          <ActivitySheet today={TODAY} until={DAY} propose={vi.fn()} onClose={vi.fn()} />
        </TextContext.Provider>,
      );
      const shown = [...(screen.getByRole('combobox') as HTMLSelectElement).options];
      cleanup();
      return shown.slice(0, 2).map((o) => o.textContent);
    };
    expect(sorted('en')).toEqual(['Csapat', 'Cukor']);
    expect(sorted('hu')).toEqual(['Cukor', 'Csapat']);
  });

  it('starts on the day it is opened for, or on no day', () => {
    show(benchmark, DAY);
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe(DAY);
    expect((screen.getByLabelText('Date') as HTMLInputElement).min).toBe(TODAY);
  });

  it('keeps Preview change disabled until a date and a whole number of minutes are given', () => {
    show();
    expect(submit().disabled).toBe(true);
    type('Date', DAY);
    expect(submit().disabled).toBe(true);
    for (const bad of ['', '0', '1.5', '-5', 'abc']) {
      type('Time in minutes', bad);
      expect(submit().disabled).toBe(true);
    }
    type('Time in minutes', '45');
    expect(submit().disabled).toBe(false);
  });

  it('shows the engine’s error for a race day', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    const { propose, onClose } = show();
    fill(race.date, '60');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe('That day is a race. Pick another date.');
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    type('Date', DAY);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['a day before today', '2026-12-10', '60', 'Pick a date from today on.'],
    ['a day after the plan', '2027-12-01', '60', 'Pick a date inside your plan.'],
    ['too long a time', DAY, '2000', 'Give a time of 10 to 1440 minutes.'],
    ['too short a time', DAY, '5', 'Give a time of 10 to 1440 minutes.'],
  ])('says so in plain words for %s', (_, date, minutes, message) => {
    show();
    fill(date, minutes);
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(unbroken(message));
  });

  it('leaves a run that is done and waiting for import where it is', () => {
    const pendingIds = ['2026-12-12-run-1'];
    const { propose } = show(benchmark, undefined, { pendingIds });
    fill('2026-12-13', '240');
    fireEvent.click(submit());
    const activity = { date: '2026-12-13', type: 'hike', minutes: 240 } as const;
    const kept = addActivity(benchmark, activity, TODAY, pendingIds);
    expect(kept).not.toEqual(addActivity(benchmark, activity, TODAY));
    expect(propose).toHaveBeenCalledWith(kept, 'Add hike');
  });

  it('ends the date at the plan’s last day and refuses a later one', () => {
    const { propose } = show(benchmark, undefined, { until: '2026-12-31' });
    expect((screen.getByLabelText('Date') as HTMLInputElement).max).toBe('2026-12-31');
    fill('2027-01-05', '60');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe('Pick a date inside your plan.');
    expect(propose).not.toHaveBeenCalled();
  });

  it('refuses a third activity on one day', () => {
    const two = withActivity(
      withActivity(benchmark, { date: DAY, type: 'yoga', minutes: 30 }, TODAY),
      { date: DAY, type: 'walk', minutes: 30 },
      TODAY,
    );
    show(two);
    fill(DAY, '60');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'That day has 2 activities already. Pick another date.',
    );
  });
});
