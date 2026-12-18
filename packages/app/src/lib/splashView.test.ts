import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dayTarget, splashView } from './splashView';

const FILLED =
  '<a class="effort-panel on-fill" style="background: rgb(236, 131, 80); border-radius: 28px"></a>';

function show(html: string, rect = new DOMRect(16, 240, 358, 340)) {
  document.body.innerHTML = html;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect);
}

beforeEach(() => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', 844);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it("reads the colour, place and corners of the day's filled panel", () => {
  const rect = new DOMRect(16, 240, 358, 340);
  show(`<div class="today">${FILLED}</div>`, rect);
  expect(dayTarget()).toEqual({ colour: 'rgb(236, 131, 80)', rect, radius: 28 });
});

it('finds nothing for a neutral panel', () => {
  show('<div class="today"><div class="effort-panel"></div></div>');
  expect(dayTarget()).toBeUndefined();
});

it('finds nothing on a page other than Today', () => {
  show(FILLED);
  expect(dayTarget()).toBeUndefined();
});

it('does not take the next run under a rest day', () => {
  show('<div class="today"><div class="effort-panel"></div><a class="next-run on-fill"></a></div>');
  expect(dayTarget()).toBeUndefined();
});

it('finds nothing when less than half of the panel is on the screen', () => {
  const today = `<div class="today">${FILLED}</div>`;
  show(today, new DOMRect(16, 675, 358, 340));
  expect(dayTarget()).toBeUndefined();
  show(today, new DOMRect(16, -171, 358, 340));
  expect(dayTarget()).toBeUndefined();
  show(today, new DOMRect(16, 674, 358, 340));
  expect(dayTarget()).toBeDefined();
});

it('has no view without a loading screen', () => {
  expect(splashView()).toBeUndefined();
});

it('ends at once in a browser without the Web Animations API', async () => {
  const { animate } = Element.prototype;
  Reflect.deleteProperty(Element.prototype, 'animate');
  try {
    vi.resetModules();
    const { splashView } = await import('./splashView');
    document.body.innerHTML = '<div id="splash" data-state="still"></div>';
    const view = splashView();
    if (!view) throw new Error('no view');
    await view.finalLap(() => undefined);
    await view.fade();
    view.remove();
    expect(document.getElementById('splash')).toBeNull();
  } finally {
    Element.prototype.animate = animate;
  }
});
