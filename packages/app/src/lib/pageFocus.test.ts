import { afterEach, vi } from 'vitest';
import { focusOn, focusPage, focusPressed } from './pageFocus';

const TODAY = '#/today?date=2026-12-11';
const WORKOUT = '#/workout/a?date=2026-12-11';
const SETTINGS = '#/settings?date=2026-12-11';

const show = (html: string) => {
  document.body.innerHTML = html;
};
const PAGE = `
  <main>
    <h1>Today</h1>
    <a id="profile" href="${SETTINGS}">Settings</a>
    <a id="panel" href="${WORKOUT}">Easy run</a>
    <input />
  </main>
  <nav><a id="tab" href="#/plan?date=2026-12-11">Plan</a></nav>`;

const focused = () => document.activeElement;
const title = () => document.querySelector('h1');

describe('focusPage', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  afterEach(() => {
    // Wherever it goes, the page keeps its scroll, and shows no ring before any input
    for (const call of focus.mock.calls)
      expect(call).toEqual([{ preventScroll: true, focusVisible: false }]);
    focus.mockClear();
    document.body.replaceChildren();
  });

  it.each([
    ['a push to another screen', 'push', SETTINGS, TODAY],
    ['a push from the hash the app opens on', 'push', SETTINGS, ''],
    ['a replace by another screen', 'replace', TODAY, SETTINGS],
    ['a link in the page to another tab', 'tab', TODAY, '#/plan'],
    ['a moved session', 'replace', '#/workout/b?date=2026-12-11', WORKOUT],
    ['the next setup step', 'push', '#/setup/race', '#/setup/kind'],
    ['a redirect to another setup step', 'replace', '#/setup/start', '#/setup/preview'],
    ['a way back to a page without a link to the one left', 'pop', TODAY, '#/zones'],
    ['a way back from a tab, which only the tab bar links to', 'pop', SETTINGS, '#/plan'],
  ] as const)('%s focuses the title', (_case, nav, hash, left) => {
    show(PAGE);
    focusPage({ nav, hash, left });
    expect(focused()).toBe(title());
    expect(title()?.getAttribute('tabindex')).toBe('-1');
  });

  it.each([
    ['the panel', WORKOUT, 'panel'],
    ['the Settings button', SETTINGS, 'profile'],
    [
      'the panel, also when the page left moved to another day',
      '#/workout/a?date=2026-12-12',
      'panel',
    ],
  ])('Back focuses %s that opened the page', (_case, left, id) => {
    show(PAGE);
    focusPage({ nav: 'pop', hash: TODAY, left });
    expect(focused()?.id).toBe(id);
  });

  it.each([
    ['the row that opened the page', '<a id="now" href="#/plan">Spring 10K</a>', 'now'],
    ['the title when only the way back leads there', '', 'title'],
  ])('Back leaves out the back button, for %s', (_case, row, id) => {
    show(`
      <main>
        <a data-back href="#/plan">Back</a>
        <h1 id="title">Your plans</h1>
        ${row}
      </main>`);
    focusPage({ nav: 'pop', hash: '#/plans', left: '#/plan?date=2026-12-11' });
    expect(focused()?.id).toBe(id);
  });

  it.each([
    ['a tap on the tab bar', { nav: 'tab', hash: '#/plan', left: TODAY, byTabBar: true }],
    ['another day', { nav: 'replace', hash: '#/today?date=2026-12-12', left: TODAY }],
    ['a first day from the hash the app opens on', { nav: 'replace', hash: TODAY, left: '' }],
    ['the first page', { nav: 'replace', hash: TODAY }],
  ] as const)('%s moves nothing', (_case, place) => {
    show(PAGE);
    focusPage(place);
    expect(focus).not.toHaveBeenCalled();
    expect(title()?.hasAttribute('tabindex')).toBe(false);
  });

  it('leaves the focus to an open sheet', () => {
    show(`${PAGE}<div class="sheet-backdrop"></div>`);
    focusPage({ nav: 'push', hash: TODAY, left: '#/setup/preview' });
    expect(focus).not.toHaveBeenCalled();
  });

  it('leaves the focus on a part of the page that took it', () => {
    show(PAGE);
    const input = document.querySelector('input');
    input?.focus({ preventScroll: true, focusVisible: false });
    focusPage({ nav: 'push', hash: TODAY, left: SETTINGS });
    expect(focused()).toBe(input);
  });
});

// A click here gives no focus, as a tap in Safari
describe('focusPressed', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  let stop: () => void;
  beforeEach(() => {
    stop = focusPressed();
    show(`
      <input id="field" />
      <label id="label" for="box">Label</label><input id="box" type="checkbox" />
      <select id="select"></select>
      <button id="button"><svg id="icon"></svg></button>
      <a id="link" href="#/plan"><span id="text">Plan</span></a>
      <button id="off" disabled><span id="off-text">Off</span></button>
      <p id="plain">Text</p>`);
    focus.mockClear();
  });
  afterEach(() => {
    stop();
    document.body.replaceChildren();
  });
  const click = (id: string) => {
    const target = document.getElementById(id);
    if (!target) throw new Error(`no #${id}`);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };

  it.each([
    ['button', 'button'],
    ['icon', 'button'],
    ['link', 'link'],
    ['text', 'link'],
  ])('a click on the %s focuses the %s, without scrolling or a ring', (id, control) => {
    click(id);
    expect(focused()?.id).toBe(control);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true, focusVisible: false }]]);
  });

  describe('the ring of a focus the app sets', () => {
    const ring = { preventScroll: true };
    const noRing = { preventScroll: true, focusVisible: false };
    const button = () => {
      const el = document.getElementById('button');
      if (!el) throw new Error('no #button');
      return el;
    };
    const press = () => button().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
    const tap = () => button().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

    it.each([
      ['does not show before any input', [], noRing],
      ['does not show after a tap', [tap], noRing],
      ['is left to the browser after a key', [press], ring],
      ['does not show after a tap that follows typing', [press, tap], noRing],
      ['is left to the browser after a key that follows a tap', [tap, press], ring],
    ])('%s', (_case, inputs, options) => {
      for (const input of inputs) input();
      focusOn(button());
      expect(focus.mock.calls).toEqual([[options]]);
    });

    it('sees an input that the page keeps to itself', () => {
      button().addEventListener('keydown', (e) => e.stopPropagation());
      press();
      focusOn(button());
      expect(focus.mock.calls).toEqual([[ring]]);
    });

    it('forgets the last input when it ends', () => {
      press();
      stop();
      focusOn(button());
      expect(focus.mock.calls).toEqual([[noRing]]);
    });
  });

  it('focuses the control before its own click handler runs', () => {
    let opener: Element | null = null;
    document.getElementById('button')?.addEventListener('click', () => (opener = focused()));
    click('icon');
    expect(opener).toBe(document.getElementById('button'));
  });

  it('does nothing when the control has the focus already', () => {
    document.getElementById('button')?.focus();
    focus.mockClear();
    click('icon');
    expect(focus).not.toHaveBeenCalled();
  });

  it.each(['label', 'box', 'select', 'plain', 'off', 'off-text'])(
    'a click on the %s leaves the focus where it is',
    (id) => {
      const field = document.getElementById('field');
      field?.focus();
      click(id);
      expect(focused()).toBe(field);
    },
  );
});
