import { useState } from 'react';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { openPlace, pushHash, swipeGoesBack } from '../lib/navigation';
import { Sheet } from './Sheet';

const open = (onClose = vi.fn()) => {
  const view = render(
    <Sheet title="Adjust" onClose={onClose}>
      <button type="button">Inside</button>
      <p>Some text</p>
      <input type="range" aria-label="Range" />
      <input type="text" aria-label="Text" />
      <input type="date" aria-label="Date" />
      <select aria-label="Select" />
      <textarea aria-label="Text area" />
      <input type="radio" aria-label="Radio" />
      <ul data-testid="list" />
    </Sheet>,
  );
  return { ...view, onClose };
};

const dialog = () => screen.getByRole('dialog', { name: 'Adjust' });

function backdrop(): HTMLElement {
  const parent = dialog().parentElement;
  if (!parent) throw new Error('expected a backdrop');
  return parent;
}

const grabber = () => screen.getByRole('button', { name: 'Dismiss' });

type Finger = { x?: number; y: number };

// One touch event with its own clock, so a test sets the speed of a drag
function touch(
  type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
  target: Element,
  fingers: Finger[],
  ms: number,
) {
  const touches = fingers.map(({ x = 100, y }) => ({ clientX: x, clientY: y }));
  const event = createEvent[type](target, { touches });
  Object.defineProperty(event, 'timeStamp', { value: ms });
  fireEvent(target, event);
  return event;
}

const START_Y = 300;

// A finger that moves down by dy (and sideways by dx) in ms, then lifts
function drag(target: Element, dy: number, { dx = 0, ms = 1000 } = {}) {
  const STEPS = 20;
  touch('touchStart', target, [{ y: START_Y }], 0);
  for (let i = 1; i <= STEPS; i++) {
    const at = { x: 100 + (dx * i) / STEPS, y: START_Y + (dy * i) / STEPS };
    touch('touchMove', target, [at], (ms * i) / STEPS);
  }
  return touch('touchEnd', target, [], ms);
}

// Past the sheet's way out
const settle = () => act(() => vi.advanceTimersByTime(1000));

describe('Sheet', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is a modal dialog named by its title that takes focus', () => {
    open();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it('keeps the swipe back from leaving the page while it is open', () => {
    history.replaceState(null, '', '#/today');
    openPlace();
    pushHash('#/settings');
    const { unmount } = open();
    expect(swipeGoesBack()).toBe(false);
    unmount();
    expect(swipeGoesBack()).toBe(true);
  });

  it('closes on Escape', () => {
    const { onClose } = open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes on a backdrop tap, not on a tap inside', () => {
    const { onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Inside' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(backdrop());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('starts with a Dismiss button that closes it, and keeps the focus on the sheet', () => {
    const { onClose } = open();
    expect(dialog().firstElementChild).toBe(grabber());
    expect(document.activeElement).toBe(dialog());
    fireEvent.click(grabber());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('gives focus back when it closes, without scrolling the page', () => {
    render(<button type="button">Opener</button>);
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    const { unmount } = open();
    const focus = vi.spyOn(opener, 'focus');
    unmount();
    expect(document.activeElement).toBe(opener);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true, focusVisible: false }]]);
  });

  describe('closing without its opener', () => {
    const page = (button: boolean, sheet: boolean, link = false) => (
      <main>
        <h1>Today</h1>
        {button && <button type="button">Opener</button>}
        {link && <a href="#/plan">Row</a>}
        {sheet && <Sheet title="Adjust" onClose={vi.fn()} children={null} />}
      </main>
    );
    const title = () => screen.getByRole('heading', { level: 1 });

    it('gives the focus to the title when the opener is gone', () => {
      const { rerender } = render(page(true, false));
      screen.getByRole('button', { name: 'Opener' }).focus();
      rerender(page(true, true));
      expect(document.activeElement).toBe(dialog());
      rerender(page(false, false));
      expect(document.activeElement).toBe(title());
    });

    it('gives the focus to the title when nothing had it, as after a tap in Safari', () => {
      const { rerender } = render(page(true, true));
      rerender(page(true, false));
      expect(document.activeElement).toBe(title());
    });

    it('leaves the focus where the next page put it', () => {
      const { rerender } = render(page(true, false, true));
      screen.getByRole('button', { name: 'Opener' }).focus();
      rerender(page(true, true, true));
      const row = screen.getByRole('link', { name: 'Row' });
      row.focus();
      rerender(page(false, false, true));
      expect(document.activeElement).toBe(row);
    });

    it('leaves the focus to a sheet that opens as it closes', () => {
      const { rerender } = render(page(true, true));
      rerender(
        <>
          {page(false, false)}
          <Sheet title="Preview" onClose={vi.fn()} children={null} />
        </>,
      );
      expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Preview' }));
    });
  });

  describe('pulled down', () => {
    it.each([
      ['the grabber', grabber],
      ['its text', () => screen.getByText('Some text')],
      ['a button', () => screen.getByRole('button', { name: 'Inside' })],
      ['a radio', () => screen.getByRole('radio', { name: 'Radio' })],
    ])('closes once after more than 120 px on %s', (_, target) => {
      const { onClose } = open();
      drag(target(), 121);
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('follows the finger and springs back from 120 px', () => {
      const { onClose } = open();
      const text = screen.getByText('Some text');
      touch('touchStart', text, [{ y: START_Y }], 0);
      touch('touchMove', text, [{ y: START_Y + 120 }], 1000);
      expect(dialog().style.getPropertyValue('--pull')).toBe('120px');
      touch('touchEnd', text, [], 2000);
      settle();
      expect(dialog().style.getPropertyValue('--pull')).toBe('');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes on a short flick faster than 0.5 px/ms', () => {
      const { onClose } = open();
      drag(grabber(), 60, { ms: 100 });
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('stays when the finger flicks back up before it lifts', () => {
      const { onClose } = open();
      touch('touchStart', grabber(), [{ y: START_Y }], 0);
      touch('touchMove', grabber(), [{ y: START_Y + 260 }], 1000);
      touch('touchMove', grabber(), [{ y: START_Y + 130 }], 1080);
      touch('touchEnd', grabber(), [], 1085);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it.each([
      [10, 0],
      [29, 0],
      [30, 1],
    ])('a fast slip of %i px closes it %i times', (dy, times) => {
      const { onClose } = open();
      drag(grabber(), dy, { ms: 10 });
      settle();
      expect(onClose).toHaveBeenCalledTimes(times);
    });

    it('stays after a short drag slower than 0.5 px/ms', () => {
      const { onClose } = open();
      drag(grabber(), 60, { ms: 150 });
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('stays when the finger is fast but rests before it lifts', () => {
      const { onClose } = open();
      touch('touchStart', grabber(), [{ y: START_Y }], 0);
      touch('touchMove', grabber(), [{ y: START_Y + 60 }], 50);
      touch('touchEnd', grabber(), [], 400);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it.each([
      ['the sheet', dialog],
      ['a list inside it', () => screen.getByTestId('list')],
    ])('leaves the drag to the browser while %s is scrolled', (_, scroller) => {
      const { onClose } = open();
      Object.defineProperty(scroller(), 'scrollTop', { value: 40 });
      drag(screen.getByTestId('list'), 300);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes from the grabber while the sheet is scrolled', () => {
      const { onClose } = open();
      Object.defineProperty(dialog(), 'scrollTop', { value: 40 });
      drag(grabber(), 121);
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it.each(['Range', 'Text', 'Date', 'Select', 'Text area'])(
      'leaves a drag on the %s field alone',
      (label) => {
        const { onClose } = open();
        drag(screen.getByLabelText(label), 300);
        settle();
        expect(onClose).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['up', -300, 0],
      ['sideways', 150, 200],
    ])('leaves a drag %s to the browser, also when it then goes down', (_, dy, dx) => {
      const { onClose } = open();
      const text = screen.getByText('Some text');
      touch('touchStart', text, [{ y: START_Y }], 0);
      const first = touch('touchMove', text, [{ x: 100 + dx, y: START_Y + dy }], 100);
      expect(first.defaultPrevented).toBe(false);
      touch('touchMove', text, [{ y: START_Y + 300 }], 1000);
      touch('touchEnd', text, [], 1001);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('leaves a drag to the browser once it scrolls', () => {
      const { onClose } = open();
      const text = screen.getByText('Some text');
      touch('touchStart', text, [{ y: START_Y }], 0);
      const move = createEvent.touchMove(text, {
        touches: [{ clientX: 100, clientY: START_Y + 200 }],
        cancelable: false,
      });
      fireEvent(text, move);
      touch('touchEnd', text, [], 1000);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('leaves a drag that selects text alone', () => {
      const { onClose } = open();
      const text = screen.getByText('Some text');
      touch('touchStart', text, [{ y: START_Y }], 0);
      document.getSelection()?.selectAllChildren(text);
      touch('touchMove', text, [{ y: START_Y + 200 }], 1000);
      touch('touchEnd', text, [], 1100);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('does not take a tap that shakes a little for a drag', () => {
      const { onClose } = open();
      const inside = screen.getByRole('button', { name: 'Inside' });
      touch('touchStart', inside, [{ y: START_Y }], 0);
      const move = touch('touchMove', inside, [{ y: START_Y + 5 }], 5);
      const end = touch('touchEnd', inside, [], 6);
      expect([move.defaultPrevented, end.defaultPrevented]).toEqual([false, false]);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('a drag that ends on a button does not press it', () => {
      open();
      const end = drag(screen.getByRole('button', { name: 'Inside' }), 60);
      expect(end.defaultPrevented).toBe(true);
    });

    it('a click on Dismiss on its way out does not close it twice', () => {
      const { onClose } = open();
      drag(grabber(), 200);
      fireEvent.click(grabber());
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('a second finger lets the sheet spring back', () => {
      const { onClose } = open();
      const text = screen.getByText('Some text');
      touch('touchStart', text, [{ y: START_Y }], 0);
      touch('touchMove', text, [{ y: START_Y + 200 }], 500);
      touch('touchStart', text, [{ y: START_Y + 200 }, { y: 100 }], 600);
      expect(dialog().style.getPropertyValue('--pull')).toBe('');
      touch('touchMove', text, [{ y: START_Y + 400 }, { y: 100 }], 700);
      touch('touchEnd', text, [{ y: START_Y + 400 }], 800);
      touch('touchEnd', text, [], 900);
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('springs back when the system takes the touch away', () => {
      const { onClose } = open();
      touch('touchStart', grabber(), [{ y: START_Y }], 0);
      touch('touchMove', grabber(), [{ y: START_Y + 200 }], 500);
      touch('touchCancel', grabber(), [], 600);
      settle();
      expect(dialog().style.getPropertyValue('--pull')).toBe('');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('Escape and a backdrop tap on its way out do not close it twice', () => {
      const { onClose } = open();
      drag(grabber(), 200);
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(backdrop());
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('does not close again when a button closed it on its way out', () => {
      const onClose = vi.fn();
      function Screen() {
        const [shown, setShown] = useState(true);
        const close = () => {
          onClose();
          setShown(false);
        };
        return (
          shown && (
            <Sheet title="Adjust" onClose={close}>
              <button type="button" onClick={close}>
                Cancel
              </button>
            </Sheet>
          )
        );
      }
      render(<Screen />);
      drag(grabber(), 200);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('does not close when it is taken off the page on its way out', () => {
      const onClose = vi.fn();
      const { unmount } = render(<Sheet title="Adjust" onClose={onClose} children={null} />);
      drag(grabber(), 200);
      expect(backdrop().dataset['pull']).toBe('closing');
      unmount();
      settle();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('comes back when its owner keeps it open', () => {
      open();
      drag(grabber(), 200);
      expect(backdrop().dataset['pull']).toBe('closing');
      settle();
      expect(backdrop().dataset['pull']).toBeUndefined();
      expect(dialog().style.getPropertyValue('--pull')).toBe('');
    });
  });

  describe('locked, without an onClose', () => {
    const sheet = (onClose: (() => void) | undefined) => (
      <Sheet title="Adjust" onClose={onClose}>
        <p>Some text</p>
      </Sheet>
    );
    const atRest = () => {
      expect(backdrop().dataset['pull']).toBeUndefined();
      expect(dialog().style.getPropertyValue('--pull')).toBe('');
    };

    it('disables Dismiss, until it is unlocked', () => {
      const { rerender } = render(sheet(undefined));
      expect((grabber() as HTMLButtonElement).disabled).toBe(true);
      rerender(sheet(vi.fn()));
      expect((grabber() as HTMLButtonElement).disabled).toBe(false);
    });

    it('stays on Escape and on a backdrop tap', () => {
      render(sheet(undefined));
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(backdrop());
      atRest();
    });

    it.each([
      ['Dismiss', grabber],
      ['its text', () => screen.getByText('Some text')],
    ])('does not move with a pull on %s', (_, target) => {
      render(sheet(undefined));
      touch('touchStart', target(), [{ y: START_Y }], 0);
      touch('touchMove', target(), [{ y: START_Y + 200 }], 100);
      atRest();
      touch('touchEnd', target(), [], 110);
      atRest();
    });

    it('springs back when it is locked during a pull, and that pull no longer closes it', () => {
      const onClose = vi.fn();
      const { rerender } = render(sheet(onClose));
      const text = screen.getByText('Some text');
      touch('touchStart', text, [{ y: START_Y }], 0);
      touch('touchMove', text, [{ y: START_Y + 200 }], 500);
      rerender(sheet(undefined));
      atRest();
      rerender(sheet(onClose));
      touch('touchMove', text, [{ y: START_Y + 300 }], 600);
      touch('touchEnd', text, [], 700);
      settle();
      atRest();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('springs back when it is locked on its way out', () => {
      const onClose = vi.fn();
      const { rerender } = render(sheet(onClose));
      drag(grabber(), 200);
      expect(backdrop().dataset['pull']).toBe('closing');
      rerender(sheet(undefined));
      atRest();
      settle();
      rerender(sheet(onClose));
      settle();
      expect(onClose).not.toHaveBeenCalled();
      drag(grabber(), 200);
      settle();
      expect(onClose).toHaveBeenCalledOnce();
    });
  });
});
