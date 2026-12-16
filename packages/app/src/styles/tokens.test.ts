import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const css = read('./tokens.css');

// The custom properties of the first block that opens with this selector
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block in tokens.css`);
  const body = css.slice(start, css.indexOf('}', start));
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

  // The phone's clock is white in the dark theme, over the scrim at the top of a workout
  it.each([1, 2, 3, 4, 5])('the status bar is readable on panel fill %i in the dark theme', (n) => {
    const scrim = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(token(dark, '--status-scrim'));
    if (!scrim) throw new Error('expected a scrim with an opacity');
    const [r = 0, g = 0, b = 0, alpha = 0] = scrim.slice(1).map(Number);
    const fill = token(light, `--fill-${n}`);
    const mixed = [r, g, b].map((over, i) => {
      const under = parseInt(fill.slice(1 + i * 2, 3 + i * 2), 16);
      return Math.round(over * alpha + under * (1 - alpha))
        .toString(16)
        .padStart(2, '0');
    });
    expect(contrast('#ffffff', `#${mixed.join('')}`)).toBeGreaterThanOrEqual(4.5);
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
});

it.each(['base.css', 'setup.css', 'sheet.css', 'ui.css'])(
  'numbers in %s have tabular figures',
  (file) => {
    const rules = read(`./${file}`).match(/[^{}]+\{[^{}]*var\(--font-num\)[^{}]*\}/g) ?? [];
    const proportional = rules.filter((rule) => !/font-variant-numeric: tabular-nums/.test(rule));
    expect(proportional).toEqual([]);
  },
);
