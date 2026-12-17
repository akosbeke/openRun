import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { openPlace } from '../lib/navigation';
import { BackLink } from './BackLink';

const TODAY = '#/today?date=2026-12-12';

const openFrom = (from: string | undefined) => {
  history.replaceState(from === undefined ? { index: 0 } : { index: 1, from }, '', '#/workout/a');
  openPlace();
};

describe('BackLink', () => {
  afterEach(() => vi.restoreAllMocks());

  it('goes back once to the page it came from, without following href', () => {
    openFrom('#/plan?date=2026-12-11');
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    render(<BackLink className="icon-button" href={TODAY} label="Back" />);
    const followed = fireEvent.click(screen.getByRole('link'));
    expect(followed).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('#/workout/a');
  });

  it('goes back only once for a double click', () => {
    openFrom('#/plan');
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    render(<BackLink className="icon-button" href={TODAY} label="Back" />);
    const link = screen.getByRole('link');
    fireEvent.click(link);
    expect(fireEvent.click(link)).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('with nothing before it, replaces the page with href', () => {
    openFrom(undefined);
    const back = vi.spyOn(history, 'back');
    const { length } = history;
    render(<BackLink className="icon-button" href={TODAY} label="Back" />);
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));
    expect(window.location.hash).toBe(TODAY);
    expect(history.length).toBe(length);
    expect(back).not.toHaveBeenCalled();
  });

  it('leaves a modified click to the browser', () => {
    openFrom('#/plan');
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    render(<BackLink className="icon-button" href={TODAY} label="Back" />);
    window.addEventListener('click', (e) => e.preventDefault(), { once: true });
    fireEvent.click(screen.getByRole('link'), { metaKey: true });
    expect(back).not.toHaveBeenCalled();
  });

  it.each([
    ['#/plan', 'Plan'],
    ['#/activity', 'Activity'],
    ['#/records', 'Records'],
    ['#/fitness', 'Fitness'],
    ['#/settings', 'Settings'],
    ['#/run/r1', 'Run'],
    ['#/workout/b', 'Workout'],
    ['#/past/x', 'Past plan'],
    ['#/setup/kind', 'Back'],
  ])('opened from %s, it names that screen and links to it', (from, name) => {
    openFrom(from);
    render(<BackLink className="icon-button" href={TODAY} label="Today" />);
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(from);
  });

  it('keeps its label when it came from the screen href names, whatever the date', () => {
    openFrom('#/today?date=2026-12-20');
    render(<BackLink className="icon-button" href={TODAY} label="Back" />);
    expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
  });

  it('with an icon inside, its name says where it goes', () => {
    openFrom(undefined);
    const { rerender } = render(
      <BackLink className="icon-button" href={TODAY} label="Back">
        <svg />
      </BackLink>,
    );
    expect(screen.getByRole('link', { name: 'Back to Today' }).textContent).toBe('');
    openFrom('#/plan');
    rerender(
      <BackLink className="icon-button" href={TODAY} label="Today">
        <svg />
      </BackLink>,
    );
    expect(screen.getByRole('link', { name: 'Back to Plan' })).toBeTruthy();
    openFrom('#/setup/kind');
    rerender(
      <BackLink className="icon-button" href={TODAY} label="Today">
        <svg />
      </BackLink>,
    );
    expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
  });
});
