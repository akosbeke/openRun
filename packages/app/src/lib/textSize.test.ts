import { watchTextSize } from './textSize';

let stop: () => void = () => {};
let resize: (size: number) => void;
const disconnect = vi.fn();

// size: the text size as a multiple of the normal one. The probe is 100 wide at the normal size
beforeEach(() => {
  disconnect.mockReset();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
        resize = (size) => callback([{ contentRect: { width: 100 * size } }]);
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

const text = () => document.documentElement.dataset['text'];

it('marks the page as large from 1.35 times the normal text size', () => {
  stop = watchTextSize();
  resize(1);
  expect(text()).toBeUndefined();
  resize(1.34);
  expect(text()).toBeUndefined();
  resize(1.35);
  expect(text()).toBe('large');
});

it('follows a change while the app is open', () => {
  stop = watchTextSize();
  resize(2);
  expect(text()).toBe('large');
  resize(1.2);
  expect(text()).toBeUndefined();
});

it('leaves nothing behind when it ends', () => {
  const before = document.body.childElementCount;
  stop = watchTextSize();
  resize(2);
  stop();
  expect(disconnect).toHaveBeenCalled();
  expect(text()).toBeUndefined();
  expect(document.body.childElementCount).toBe(before);
});
