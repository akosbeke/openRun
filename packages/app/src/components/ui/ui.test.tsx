import { textFor } from '@plansays/text';
import type { Measure } from '@plansays/text';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, onTestFinished, vi } from 'vitest';
import { Button, IconButton } from './Button';
import { EffortPanel } from './EffortPanel';
import { Figures } from './Figures';
import { Group } from './Group';
import { Notice } from './Notice';
import { PageHeader } from './PageHeader';
import { Panel } from './Panel';
import { Row } from './Row';
import { ScreenHeader } from './ScreenHeader';
import { Segmented } from './Segmented';
import { SwitchRow } from './Switch';

const tapHaptic = vi.hoisted(() => vi.fn());
vi.mock('../../lib/haptics', () => ({ tapHaptic }));
afterEach(() => tapHaptic.mockReset());

describe('Row', () => {
  it('is one link named by its title, sub line and value when it has a target', () => {
    render(<Row icon="watch" title="Zones" sub="From your age" value="Max 188" href="#/zones" />);
    const link = screen.getByRole('link', { name: 'Zones From your age Max 188' });
    expect(link.getAttribute('href')).toBe('#/zones');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is a button when it has an action', () => {
    const onClick = vi.fn();
    render(<Row title="Log run" onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('cannot be pressed while disabled, and then shows no chevron but keeps its sub line', () => {
    const onClick = vi.fn();
    const { container } = render(
      <Row title="Tune-up race" sub="Only for a race" onClick={onClick} disabled />,
    );
    const button = screen.getByRole('button', { name: 'Tune-up race Only for a race' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('is plain text without a chevron when it does nothing', () => {
    const { container } = render(<Row title="Ready" sub="On your watch" />);
    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('shows a chevron when it opens something, unless it has its own end', () => {
    const { container, rerender } = render(<Row title="Zones" href="#/zones" />);
    expect(container.querySelectorAll('svg')).toHaveLength(1);
    rerender(<Row title="Zones" href="#/zones" end={<span>New</span>} />);
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.getByText('New')).toBeTruthy();
  });

  it('gives its button to a ref', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Row ref={ref} title="Log run" onClick={() => {}} />);
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Log run' }));
  });

  it('opens a new tab only for a link to another site', () => {
    const { rerender } = render(<Row title="Source code" href="https://example.com" external />);
    const link = screen.getByRole('link', { name: 'Source code' });
    expect([link.getAttribute('target'), link.getAttribute('rel')]).toEqual([
      '_blank',
      'noreferrer',
    ]);
    rerender(<Row title="Zones" href="#/zones" />);
    const zones = screen.getByRole('link', { name: 'Zones' });
    expect([zones.getAttribute('target'), zones.getAttribute('rel')]).toEqual([null, null]);
  });
});

describe('Group', () => {
  it('is a region named by its heading, with the rows in a panel and the note under it', () => {
    const { container } = render(
      <Group label="You" note="Only on this phone.">
        <Row title="Units" />
      </Group>,
    );
    const region = screen.getByRole('region', { name: 'You' });
    expect(within(region).getByRole('heading', { level: 2, name: 'You' })).toBeTruthy();
    const panel = container.querySelector('.panel');
    expect(panel?.textContent?.trim()).toBe('Units');
    const note = within(region).getByText('Only on this phone.');
    expect(panel?.contains(note)).toBe(false);
  });
});

describe('SwitchRow', () => {
  const row = (on: boolean, onChange = () => {}) => (
    <SwitchRow title="Workouts" sub="Not removed yet." on={on} onChange={onChange} />
  );

  it('is one switch named by its title and described by its sub line', () => {
    render(row(true));
    const control = screen.getByRole('switch', {
      name: 'Workouts',
      description: 'Not removed yet.',
    });
    expect(screen.getAllByRole('switch')).toEqual([control]);
  });

  it('has no description without a sub line', () => {
    render(<SwitchRow title="Workouts" on onChange={() => {}} />);
    expect(screen.getByRole('switch').getAttribute('aria-describedby')).toBeNull();
  });

  it('is checked only when it is on', () => {
    const { rerender } = render(row(true));
    const checked = () => (screen.getByRole('switch') as HTMLInputElement).checked;
    expect(checked()).toBe(true);
    rerender(row(false));
    expect(checked()).toBe(false);
  });

  it('changes once for a click on its title or the switch, and not on the sub line', () => {
    const onChange = vi.fn();
    render(row(false, onChange));
    fireEvent.click(screen.getByText('Not removed yet.'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Workouts'));
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('EffortPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is one link that holds the title as a heading', () => {
    render(
      <EffortPanel
        effort={4}
        kicker="Threshold"
        icon="chevron"
        title="Tempo 8 km"
        sub="Strong and steady."
        href="#/workout/a"
      >
        <p>48 min</p>
      </EffortPanel>,
    );
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('#/workout/a');
    expect(within(link).getByRole('heading', { level: 2, name: 'Tempo 8\u00a0km' })).toBeTruthy();
    for (const text of ['Threshold', 'Strong and steady.', '48 min'])
      expect(within(link).getByText(text)).toBeTruthy();
  });

  it('is not a link without a target', () => {
    render(<EffortPanel effort={2} kicker="Easy" icon="check" title="Easy run" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Easy run' })).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('makes a title over two lines smaller, and a shorter one large again', () => {
    // 10 characters a line. The last line's descenders stick out of its box
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return Math.ceil((this.textContent ?? '').length / 10) * 50 + 5;
    });
    const panel = (title: string) => (
      <>
        <style>{'.hero-title { line-height: 50px }'}</style>
        <EffortPanel effort={5} kicker="Race" icon="flag" title={title} />
      </>
    );
    const isSmall = () => screen.getByRole('heading').classList.contains('hero-title-small');
    const { rerender } = render(panel('Two lines of title'));
    expect(isSmall()).toBe(false);
    rerender(panel('Frankfurt Mainova Half Marathon'));
    expect(isSmall()).toBe(true);
    rerender(panel('Spring 10K'));
    expect(isSmall()).toBe(false);
  });

  it('fits the title again when the panel gets wider or narrower', () => {
    let width = 300;
    let resized = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() =>
      width < 250 ? 150 : 100,
    );
    const { unmount } = render(
      <>
        <style>{'.hero-title { line-height: 50px }'}</style>
        <EffortPanel effort={5} kicker="Race" icon="flag" title="Spring Half" />
      </>,
    );
    const isSmall = () => screen.getByRole('heading').classList.contains('hero-title-small');
    expect(isSmall()).toBe(false);
    width = 200;
    resized();
    expect(isSmall()).toBe(true);
    width = 300;
    resized();
    expect(isSmall()).toBe(false);
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  // happy-dom has no document.fonts, as an old browser
  it.each([true, false])(
    'fits the title again once its font is there, with sizes observed: %s',
    (observes) => {
      if (!observes) vi.stubGlobal('ResizeObserver', undefined);
      const fonts = new EventTarget();
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
      onTestFinished(() => void Reflect.deleteProperty(document, 'fonts'));
      const remove = vi.spyOn(fonts, 'removeEventListener');
      let height = 100;
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
      const { unmount } = render(
        <>
          <style>{'.hero-title { line-height: 50px }'}</style>
          <EffortPanel effort={5} kicker="Race" icon="flag" title="Spring Half" />
        </>,
      );
      const title = screen.getByRole('heading');
      const isSmall = () => title.classList.contains('hero-title-small');
      expect(isSmall()).toBe(false);
      height = 150;
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(isSmall()).toBe(true);
      unmount();
      height = 100;
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(isSmall()).toBe(true);
      expect(remove).toHaveBeenCalledOnce();
    },
  );

  it('works where the browser cannot observe sizes', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<EffortPanel effort={2} kicker="Easy" icon="check" title="Easy run" />);
    expect(screen.getByRole('heading', { name: 'Easy run' })).toBeTruthy();
  });
});

describe('ScreenHeader', () => {
  it('makes a title with a word wider than its line smaller, and a shorter one large again', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(150);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.textContent ?? '').length * 20;
    });
    const isSmall = () => screen.getByRole('heading').classList.contains('screen-title-small');
    const { rerender } = render(<ScreenHeader title="Wednesday" />);
    expect(isSmall()).toBe(true);
    rerender(<ScreenHeader title="Friday" />);
    expect(isSmall()).toBe(false);
  });
});

describe('Segmented', () => {
  const options = [
    { value: 'outdoor', label: 'Outdoor' },
    { value: 'treadmill', label: 'Treadmill' },
  ] as const;

  it('is a named group with the chosen option pressed', () => {
    render(<Segmented label="Where" options={options} value="outdoor" onChange={() => {}} />);
    const group = screen.getByRole('group', { name: 'Where' });
    const pressed = within(group)
      .getAllByRole('button')
      .map((b) => [b.textContent, b.getAttribute('aria-pressed')]);
    expect(pressed).toEqual([
      ['Outdoor', 'true'],
      ['Treadmill', 'false'],
    ]);
  });

  it('reports a new choice, but not the one already made', () => {
    const onChange = vi.fn();
    render(<Segmented label="Where" options={options} value="outdoor" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Outdoor' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(tapHaptic).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('treadmill');
    expect(tapHaptic).toHaveBeenCalledTimes(1);
  });

  it('clears an optional choice on a second tap', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Segmented label="Where" options={options} value="outdoor" onChange={onChange} optional />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Outdoor' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(tapHaptic).toHaveBeenCalledTimes(1);
    rerender(
      <Segmented label="Where" options={options} value={undefined} onChange={onChange} optional />,
    );
    const pressed = screen.getAllByRole('button').map((b) => b.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['false', 'false']);
  });
});

describe('IconButton', () => {
  it('is named by its label, with the icon hidden from screen readers', () => {
    const onClick = vi.fn();
    render(<IconButton icon="more" label="More" onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'More' });
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does nothing when it is disabled', () => {
    const onClick = vi.fn();
    render(<IconButton icon="back" label="Previous" disabled onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Previous' });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is a link when it has a target', () => {
    render(<IconButton icon="profile" label="Settings" href="#/settings" />);
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('#/settings');
  });
});

describe('Button', () => {
  it('is a button for an action and a link for a target', () => {
    const onClick = vi.fn();
    render(
      <>
        <Button onClick={onClick}>Save</Button>
        <Button kind="quiet" href="#/plan">
          See the plan
        </Button>
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'See the plan' }).getAttribute('href')).toBe('#/plan');
  });

  it('cannot be followed or pressed while disabled', () => {
    const onClick = vi.fn();
    render(
      <Button href="#/plan" onClick={onClick} disabled>
        See the plan
      </Button>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See the plan' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Notice', () => {
  it('is a region with its label as the name, and holds its buttons', () => {
    render(
      <Notice label="Pace suggestion" text="Your last runs were faster.">
        <Button>Review</Button>
      </Notice>,
    );
    const region = screen.getByRole('region', { name: 'Pace suggestion' });
    expect(within(region).getByText('Your last runs were faster.')).toBeTruthy();
    expect(within(region).getByRole('button', { name: 'Review' })).toBeTruthy();
  });

  it('can be announced when it appears', () => {
    render(<Notice role="status" text="Saved." />);
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });
});

describe('headers', () => {
  it('a screen header has the title as h1, a sub line and its controls', () => {
    render(
      <ScreenHeader
        title="Today"
        sub="Saturday 19 December"
        aside={<button>Back to now</button>}
        action={<IconButton icon="profile" label="Settings" href="#/settings" />}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
    expect(screen.getByText('Saturday 19 December')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to now' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
  });

  it('a page header has an h1 only when it has a title', () => {
    const back = <a href="#/today">Back to Today</a>;
    const { rerender } = render(<PageHeader back={back} title="Settings" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    rerender(<PageHeader back={back} sub="Thursday 17 December" />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText('Thursday 17 December')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Today' })).toBeTruthy();
  });
});

describe('Panel', () => {
  it('shows its title as a heading and is a region when it has a label', () => {
    render(
      <Panel title="Records" label="Your records">
        <p>5K</p>
      </Panel>,
    );
    const region = screen.getByRole('region', { name: 'Your records' });
    expect(within(region).getByRole('heading', { level: 2, name: 'Records' })).toBeTruthy();
    expect(within(region).getByText('5K')).toBeTruthy();
  });

  it('makes the title a link with a chevron when it has a target', () => {
    render(
      <Panel title="Records" href="#/records">
        <p>5K</p>
      </Panel>,
    );
    const heading = screen.getByRole('heading', { level: 2 });
    const link = within(heading).getByRole('link', { name: 'Records' });
    expect(link.getAttribute('href')).toBe('#/records');
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has no link without a target', () => {
    render(
      <Panel title="Records">
        <p>5K</p>
      </Panel>,
    );
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('Figures', () => {
  const { format } = textFor('en');
  const figure = (label: string, value: Measure) => {
    const { container } = render(<Figures figures={[{ label, value }]} />);
    const texts = (selector: string) =>
      [...container.querySelectorAll(selector)].map((el) => el.textContent);
    return {
      label: texts('.figure-label'),
      value: texts('.figure-value'),
      nums: texts('.measure-num'),
      units: texts('.measure-unit'),
    };
  };

  it('sets the numbers apart from the units, and the qualifier beside the label', () => {
    expect(figure('Time', format.aboutParts(3900))).toEqual({
      label: ['Time about'],
      value: ['1 h 05 min'],
      nums: ['1', '05'],
      units: ['h', 'min'],
    });
  });

  it('keeps the words after a number in the value', () => {
    const { label, value } = figure('Verseny', [
      { text: '12', num: true },
      { text: 'hét múlva', num: false },
    ]);
    expect([label, value]).toEqual([['Verseny'], ['12 hét múlva']]);
  });

  it('keeps every word of a longer qualifier', () => {
    const { label, value } = figure('Pace', format.paceCeilingParts(327, 'km'));
    expect([label, value]).toEqual([['Pace no faster than'], ['5:27 /km']]);
  });

  it('has only its label when the value starts with a number', () => {
    const { label, value } = figure('Distance', format.distanceParts(10_000, 'km'));
    expect([label, value]).toEqual([['Distance'], ['10 km']]);
  });

  it('shows a value without a number as it is', () => {
    const { label, value } = figure('Race', [{ text: 'Today', num: false }]);
    expect([label, value]).toEqual([['Race'], ['Today']]);
  });
});
