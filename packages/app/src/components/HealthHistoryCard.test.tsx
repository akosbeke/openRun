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
        'Plan Says Run reads every run in Apple Health, from any app and as far back as it goes, to show your totals and records. Only workouts, distance and heart rate are read, and they stay on this phone or your own server. Only if you turn on the calendar, or make a calendar link on your server, do their times and distances go to a calendar too.',
      ),
    ).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Read my runs' });
    expect(button.className).toContain('button-primary');
    fireEvent.click(button);
    expect(onAsk).toHaveBeenCalledOnce();
  });

  it('shows how far reading has got', () => {
    const { container } = render(
      <HealthHistoryCard kind="reading" read={118} total={262} at="2025-05-20T07:00:00Z" />,
    );
    expect(screen.getByRole('status').textContent).toBe('Reading your runs from Apple Health');
    expect(screen.getByRole('region', { name: 'Reading your runs' })).toBeTruthy();
    expect(screen.getByText('118/262')).toBeTruthy();
    expect(
      screen.getByText(
        "Now at May 2025. Runs fill in as they're read; you can keep using Plan Says Run.",
      ),
    ).toBeTruthy();
    const fill = container.querySelector<HTMLElement>('.reading-fill');
    expect(fill?.style.width).toBe('45%');
  });

  it('never counts more runs read than there are', () => {
    const { container } = render(<HealthHistoryCard kind="reading" read={270} total={262} />);
    expect(screen.getByText('262/262')).toBeTruthy();
    expect(container.querySelector<HTMLElement>('.reading-fill')?.style.width).toBe('100%');
    expect(screen.queryByText(/Now at/)).toBeNull();
  });

  it('shows reading without counts before the first page is read', () => {
    const { container } = render(<HealthHistoryCard kind="reading" />);
    expect(screen.getByRole('status').textContent).toBe('Reading your runs from Apple Health');
    expect(container.querySelector('.reading-count')).toBeNull();
    expect(container.querySelector<HTMLElement>('.reading-fill')?.style.width).toBe('0%');
    expect(
      screen.getByText("Runs fill in as they're read; you can keep using Plan Says Run."),
    ).toBeTruthy();
    expect(screen.queryByText(/Now at/)).toBeNull();
  });

  it('says where to allow access when Health has no runs', () => {
    render(<HealthHistoryCard kind="noneFound" />);
    expect(screen.getByRole('status').className).toContain('notice');
    expect(
      screen.getByText(
        "No runs were found in Apple Health. If you didn't allow Plan Says Run to read workouts, turn it on in iOS Settings › Apps › Health › Data Access & Devices › Plan Says Run.",
      ),
    ).toBeTruthy();
  });

  it('says past runs that failed are tried again', () => {
    render(<HealthHistoryCard kind="failed" />);
    expect(screen.getByRole('status').className).toContain('notice');
    expect(
      screen.getByText(
        "Some past runs couldn't be read. Plan Says Run tries again next time you open it.",
      ),
    ).toBeTruthy();
  });
});
