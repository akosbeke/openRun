import { fireEvent, render, screen } from '@testing-library/react';
import { PlanInvariantError, atAltitude } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { expectNoKm, renderInMiles } from '../test/miles';
import { proposing } from '../test/propose';
import { fixturePlans } from '../test/plans';
import { renderInRegion } from '../test/region';
import { AltitudeSheet } from './AltitudeSheet';

vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, atAltitude: vi.fn(engine.atAltitude) };
});

const TODAY = '2026-12-11';
const { benchmark } = fixturePlans;

const show = (plan: Plan = benchmark, render_: (ui: ReactElement) => unknown = render) => {
  const { propose, proposed } = proposing(plan, TODAY, [], render_ === renderInMiles ? 'mi' : 'km');
  const onClose = vi.fn();
  render_(<AltitudeSheet plan={plan} today={TODAY} propose={propose} onClose={onClose} />);
  return { propose: proposed, onClose };
};

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const preview = () => screen.getByRole('button', { name: 'Preview' }) as HTMLButtonElement;
const stay = (from: string, to: string, elevation: string) => {
  type('From', from);
  type('To', to);
  type(/^Elevation in /, elevation);
};

describe('AltitudeSheet', () => {
  it('writes the height without paces in the numbers of the region', () => {
    show(benchmark, (ui) => renderInRegion('DE', ui));
    expect(screen.getByText(/^Above 2\.500 m the run goes by effort/)).toBeTruthy();
  });

  it('proposes the stay with its length in days and says so in the preview title', () => {
    const { propose, onClose } = show();
    expect(screen.getByRole('heading', { name: 'At altitude' })).toBeTruthy();
    stay('2026-12-14', '2026-12-20', '2000');
    fireEvent.click(preview());
    expect(atAltitude).toHaveBeenLastCalledWith(
      benchmark,
      { window: { start: '2026-12-14', days: 7 }, metres: 2000 },
      TODAY,
    );
    expect(propose.mock.calls[0]?.[1]).toBe('At 2,000 m 14–20 Dec');
    expect(propose.mock.calls[0]?.[0].proposed.adjustments).toContainEqual({
      kind: 'altitude',
      window: { start: '2026-12-14', days: 7 },
      metres: 2000,
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each(['2,500', '2.500', '2 500', '2\u00a0500', '2’500'])(
    'takes the elevation with a separator, as the hint writes it: %s',
    (typed) => {
      const { propose } = show();
      stay('2026-12-14', '2026-12-20', typed);
      fireEvent.click(preview());
      expect(propose.mock.calls[0]?.[1]).toBe('At 2,500 m 14–20 Dec');
    },
  );

  it('takes feet from a miles runner and records whole metres', () => {
    const { propose } = show(benchmark, renderInMiles);
    expect(screen.getByLabelText('Elevation in ft')).toBeTruthy();
    expectNoKm();
    stay('2026-12-14', '2026-12-20', '6500');
    fireEvent.click(preview());
    expect(atAltitude).toHaveBeenLastCalledWith(
      benchmark,
      { window: { start: '2026-12-14', days: 7 }, metres: 1981 },
      TODAY,
    );
    expect(propose.mock.calls[0]?.[1]).toBe('At 6,500 ft 14–20 Dec');
  });

  it('names the longest stay for 29 days and proposes nothing', () => {
    const { propose, onClose } = show();
    stay('2026-12-14', '2027-01-11', '2000');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe('A stay can be up to 28 days.');
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives the range in metres', () => {
    show();
    stay('2026-12-14', '2026-12-20', '900');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter an elevation from 1,001 to 5,000\u00a0m.',
    );
  });

  it('gives the range in whole feet that map inside it for a miles runner', () => {
    show(benchmark, renderInMiles);
    stay('2026-12-14', '2026-12-20', '900');
    fireEvent.click(preview());
    // m = round(ft / 3.28084): 3,283 ft rounds to 1,001 m and 16,405 ft to 5,000 m
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter an elevation from 3,283 to 16,405\u00a0ft.',
    );
  });

  it('asks for a start from today on', () => {
    show();
    stay('2026-12-01', '2026-12-05', '2000');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe('Pick a start date from today on.');
  });

  it('offers no Preview until both dates and a whole elevation are given', () => {
    show();
    expect(preview().disabled).toBe(true);
    type('From', '2026-12-14');
    type('To', '2026-12-20');
    expect(preview().disabled).toBe(true);
    type(/^Elevation in /, '2.5');
    expect(preview().disabled).toBe(true);
    type(/^Elevation in /, '2000');
    expect(preview().disabled).toBe(false);
    type('To', '2026-12-10');
    expect(preview().disabled).toBe(true);
  });

  it('shows a plain message for an engine bug and keeps the plan', () => {
    vi.mocked(atAltitude).mockImplementationOnce(() => {
      throw new PlanInvariantError('dates', 3, 'out of order');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose } = show();
    stay('2026-12-14', '2026-12-20', '2000');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(propose).not.toHaveBeenCalled();
  });
});
