import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { HealthHistoryCard } from './HealthHistoryCard';

describe('HealthHistoryCard', () => {
  it('asks to read past runs from Health', () => {
    const onAsk = vi.fn();
    render(<HealthHistoryCard kind="ask" onAsk={onAsk} />);
    expect(screen.getByRole('heading', { name: 'See your past runs' })).toBeTruthy();
    expect(
      screen.getByText(
        'openRun reads every run in Apple Health, from any app and as far back as it goes, to show your totals and records. Only workouts, distance and heart rate are read, and they stay on this phone.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Read my runs' }));
    expect(onAsk).toHaveBeenCalledOnce();
  });

  it('shows how far reading has got', () => {
    const { container } = render(
      <HealthHistoryCard kind="reading" read={118} total={262} at="2025-05-20T07:00:00Z" />,
    );
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Reading your runs from Apple Health');
    expect(status.textContent).toContain('118/262');
    expect(
      screen.getByText(
        "Now at May 2025. Runs fill in as they're read; you can keep using openRun.",
      ),
    ).toBeTruthy();
    const fill = container.querySelector<HTMLElement>('.history-card-fill');
    expect(fill?.style.width).toBe('45%');
  });

  it('never counts more runs read than there are', () => {
    const { container } = render(<HealthHistoryCard kind="reading" read={270} total={262} />);
    expect(screen.getByRole('status').textContent).toContain('262/262');
    expect(container.querySelector<HTMLElement>('.history-card-fill')?.style.width).toBe('100%');
    expect(screen.queryByText(/Now at/)).toBeNull();
  });

  it('says where to allow access when Health has no runs', () => {
    render(<HealthHistoryCard kind="noneFound" />);
    expect(
      screen.getByText(
        "No runs found in Apple Health. If you didn't allow openRun to read workouts, turn it on in Settings under Health, Data Access & Devices.",
      ),
    ).toBeTruthy();
  });

  it('says past runs that failed are tried again', () => {
    render(<HealthHistoryCard kind="failed" />);
    expect(
      screen.getByText(
        "Some past runs couldn't be read. openRun tries again next time you open it.",
      ),
    ).toBeTruthy();
  });
});
