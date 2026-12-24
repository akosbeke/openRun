import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const css = read('./tokens.css');
const indexHtml = read('../../index.html');
// What stands between the braces of a rule
const bodyOf = (file: string, selector: string) =>
  read(`./${file}`).split(`\n${selector} {`)[1]?.split('}')[0];

// The custom properties of the first block that opens with this selector
function block(selector: string, from = css): Record<string, string> {
  const start = from.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block`);
  const body = from.slice(start, from.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = '', value = '']) => [name, value]),
  );
}

const light = block(':root');
const dark = block(":root[data-theme='dark']");
const darkByMedia = block(":root:not([data-theme='light'])");

function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a hex colour: ${hex}`);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG 2 contrast ratio
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function token(theme: Record<string, string>, name: string): string {
  const value = theme[name];
  if (value === undefined) throw new Error(`Missing ${name}`);
  return value;
}

describe('colour tokens', () => {
  describe.each([
    ['light', light],
    ['dark', dark],
  ])('%s theme', (_, theme) => {
    it.each(
      ['--ink', '--ink-2'].flatMap((ink) =>
        ['--bg', '--panel', '--inset'].map((ground) => [ink, ground] as const),
      ),
    )('%s is readable on %s', (ink, ground) => {
      expect(contrast(token(theme, ink), token(theme, ground))).toBeGreaterThanOrEqual(4.5);
    });
  });

  describe.each([
    ['light', light],
    ['dark', dark],
  ])('%s tab bar', (_, theme) => {
    it.each([
      ['--ink', '--bar-active'],
      ['--ink-2', '--bar'],
    ])('%s is readable on %s', (ink, ground) => {
      expect(contrast(token(theme, ink), token(theme, ground))).toBeGreaterThanOrEqual(4.5);
    });
  });

  it.each([1, 2, 3, 4, 5])('text is readable on panel fill %i', (n) => {
    expect(contrast(token(light, '--on-fill'), token(light, `--fill-${n}`))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ])('the page behind a sheet gets darker in the %s theme', (_, theme) => {
    expect(token(theme, '--backdrop')).toMatch(/^rgb\(0 0 0 \/ 0\.\d+\)$/);
    expect(read('./sheet.css')).toMatch(/\.sheet-backdrop \{[^}]*background: var\(--backdrop\)/);
  });

  it('keeps the same fills in both themes', () => {
    expect(Object.keys(dark).filter((name) => /fill/.test(name))).toEqual([]);
  });

  it('gives the chosen dark theme and the system dark theme the same values', () => {
    expect(Object.keys(dark)).toContain('--bg');
    expect(darkByMedia).toEqual(dark);
  });

  it.each([
    ['light', '#splash', light],
    ['chosen dark', ":root[data-theme='dark'] #splash", dark],
    ['system dark', ":root:not([data-theme='light']) #splash", dark],
  ])('the loading screen has the colours of the %s theme', (_, selector, theme) => {
    expect(block(selector, indexHtml)).toEqual({
      '--splash-bg': token(theme, '--bg'),
      '--splash-ink': token(theme, '--ink'),
    });
  });
});

const STYLES = import.meta.dirname;
const SOURCE = join(STYLES, '..');

const styles = readdirSync(STYLES)
  .filter((file) => file.endsWith('.css'))
  .map((file) => read(`./${file}`))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const code = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^test\//.test(file))
  .map((file) => readFileSync(join(SOURCE, file), 'utf8'))
  .join('\n');

// Classes whose last part the code fills in, such as `choice-${variant}`
const BUILT = [
  'button-quiet',
  'choice-chip',
  'figures-2',
  'figures-3',
  'preview-after',
  'preview-before',
  'week-bar-dim',
  'week-bar-outline',
];

describe('classes and tokens', () => {
  it('every class in the styles is used', () => {
    const selectors = [...styles.matchAll(/([^{};]+)\{/g)].map(([, selector = '']) => selector);
    const classes = new Set(
      selectors.flatMap((s) => [...s.matchAll(/\.([a-z][\w-]*)/gi)].map(([, name = '']) => name)),
    );
    expect(classes.size).toBeGreaterThan(100);
    const isUsed = (name: string) =>
      BUILT.includes(name)
        ? code.includes(`${name.slice(0, name.lastIndexOf('-') + 1)}\${`)
        : new RegExp(`['"\`\\s]${name}['"\`\\s]`).test(code);
    expect([...classes].filter((name) => !isUsed(name))).toEqual([]);
  });

  it('every token is used', () => {
    const names = new Set([...css.matchAll(/^\s*(--[\w-]+):/gm)].map(([, name = '']) => name));
    // The code puts the number behind these two
    const isUsed = (name: string) =>
      /^--(fill|effort)-\d$/.test(name)
        ? code.includes(`var(${name.slice(0, -1)}\${`)
        : styles.includes(`var(${name})`) || code.includes(`'${name}'`);
    expect([...names].filter((name) => !isUsed(name))).toEqual([]);
  });

  it('every token the styles use has a value', () => {
    const names = new Set([...styles.matchAll(/var\((--[\w-]+)/g)].map(([, name = '']) => name));
    // Set in the styles, or by the code on an element
    const isSet = (name: string) => styles.includes(`${name}:`) || code.includes(`'${name}'`);
    expect([...names].filter((name) => !isSet(name))).toEqual([]);
  });
});

describe('the focus ring', () => {
  it('is in ink for every control, from one rule', () => {
    expect(bodyOf('base.css', ':focus-visible')).toMatch(/outline: 2px solid var\(--ink\)/);
    const rings = [...styles.matchAll(/([^{};]+)\{([^{}]*)/g)]
      .filter(([, selector = '', body = '']) => /:focus/.test(selector) && /outline: \d/.test(body))
      .map(([, selector = '']) => selector.trim());
    // The grabber of a sheet has its ring around the bar
    expect(rings).toEqual([':focus-visible', '.sheet-grabber:focus-visible::before']);
  });

  it('stands inside a filled panel, whose ink is dark in both themes', () => {
    expect(bodyOf('ui.css', '.on-fill:focus-visible')).toMatch(/outline-offset: -\d/);
  });
});

describe('text size', () => {
  it('follows the setting of iOS, where the normal size is 17 px', () => {
    const ios = css.split('@supports (-webkit-touch-callout: none) {')[1]?.split('\n}')[0];
    expect(ios).toMatch(/html \{\s*font: -apple-system-body;/);
    expect(ios).toMatch(/:root \{\s*--u: clamp\(0\.8px, calc\(1rem \/ 17\), 2px\);/);
  });

  // The tab bar, the day numbers of the week and the text in charts keep their size
  const FIXED = [
    '.tabbar a',
    '.week-number',
    '.chart-number',
    '.chart-phase',
    '.pace-chart-text',
    '.fitness-chart-text',
    '.volume-value',
    '.volume-labels',
  ];
  const inPx = [...styles.matchAll(/([^{};]+)\{([^{}]*)/g)]
    .filter(([, , body = '']) =>
      /(^|[\s;])(font-size|line-height|font):(?! max\(16px,)[^;]*\dpx/.test(body),
    )
    .map(([, selector = '']) => selector.trim());

  it('every other text follows the size the runner set', () => {
    expect(inPx.filter((selector) => !FIXED.includes(selector))).toEqual([]);
  });

  it.each(FIXED)('%s keeps its size', (selector) => {
    expect(inPx).toContain(selector);
  });

  it.each([
    ['ui.css', '.panel-title'],
    ['plan.css', '.plan-week-title'],
  ])('a title in a panel in %s, %s, stays under the title of its page', (file, selector) => {
    const sizes = bodyOf(file, selector)?.match(
      /(font-size|line-height): calc\(\d+ \* var\(--u-title\)\)/g,
    );
    expect(sizes).toHaveLength(2);
  });

  it('a date or time field leaves out the look of iOS, which is wider than the page', () => {
    expect(read('./setup.css')).toMatch(
      /\.setup-input:is\(\[type='date'\], \[type='time'\]\) \{[^}]*appearance: none/,
    );
  });

  it('text in a field is never under 16 px, as iOS would zoom in', () => {
    for (const [file, selector] of [
      ['setup.css', '.setup-input'],
      ['setup.css', '.json-input'],
      ['activity.css', '.zones-limit'],
    ] as const)
      expect(bodyOf(file, selector)).toMatch(/font-size: max\(16px,/);
  });
});

it.each([
  ['base.css', '.measure-num'],
  ['setup.css', '.setup-input-num'],
  ['setup.css', '.stepper-value'],
  ['activity.css', '.zones-max-value'],
  ['activity.css', '.zones-limit'],
])('numbers in %s %s have tabular figures', (file, selector) => {
  expect(bodyOf(file, selector)).toContain('font-variant-numeric: tabular-nums');
});
