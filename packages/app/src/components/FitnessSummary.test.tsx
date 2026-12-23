import { render, screen, within } from '@testing-library/react';
import { vdotFromResult } from '@plansays/engine';
import type { FitnessEntry } from '@plansays/engine';
import { FitnessSummary } from './FitnessSummary';

const at = (date: FitnessEntry['date'], timeS: number): FitnessEntry => ({
  date,
  vdot: vdotFromResult(10000, timeS),
  cause: { kind: 'plan', planKind: 'race' },
});

const log = [at('2026-09-22', 3300), at('2026-11-14', 3171), at('2026-12-01', 3121)];

describe('FitnessSummary', () => {
  it('shows the four race times from the latest fitness', () => {
    render(
      <FitnessSummary
        log={[{ ...at('2026-12-01', 3121), vdot: 38.2 }]}
        date="2026-12-15"
        today="2026-12-15"
      />,
    );
    expect(screen.getByRole('region', { name: 'If you raced today' })).toBeTruthy();
    for (const [label, time] of [
      ['5K', '25:04'],
      ['10K', '52:01'],
      ['Half', '1:55:20'],
      ['Marathon', '3:58:29'],
    ] as const) {
      expect(screen.getByText(label).parentElement?.textContent).toContain(time);
    }
  });

  it('says how much the 10K estimate changed and links to the Fitness page', () => {
    render(<FitnessSummary log={log} date="2026-12-15" today="2026-12-15" />);
    expect(screen.getByText(/10K .* faster since 22 Sep/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'If you raced today' }).getAttribute('href')).toBe(
      '#/fitness?date=2026-12-15',
    );
    expect(screen.queryByRole('link', { name: 'Fitness' })).toBeNull();
  });

  it('names each step of the trend for screen readers', () => {
    render(<FitnessSummary log={log} date="2026-12-15" today="2026-12-15" />);
    expect(
      screen.getByRole('img', {
        name: 'Estimated 10K: 55:00 on 22 Sep, 52:51 on 14 Nov, 52:01 on 1 Dec',
      }),
    ).toBeTruthy();
  });

  it('puts the trend and the change under the four figures', () => {
    render(<FitnessSummary log={log} date="2026-12-15" today="2026-12-15" />);
    const region = screen.getByRole('region', { name: 'If you raced today' });
    expect([...region.querySelectorAll('.figure-label')].map((l) => l.textContent)).toEqual([
      '5K',
      '10K',
      'Half',
      'Marathon',
    ]);
    const marathon = screen.getByText('Marathon');
    const image = within(region).getByRole('img');
    expect(marathon.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const change = within(region).getByText(/10K .* faster since 22 Sep/);
    expect(image.compareDocumentPosition(change) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders nothing for an empty log', () => {
    const { container } = render(<FitnessSummary log={[]} date="2026-12-15" today="2026-12-15" />);
    expect(container.textContent).toBe('');
    expect(within(container).queryByRole('img')).toBeNull();
  });
});
