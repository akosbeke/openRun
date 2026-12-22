// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });

// The messages about literal text in a component that returns this JSX
async function found(jsx: string, filePath = 'src/screens/Page.tsx'): Promise<string[]> {
  const code = `export const Page = ({ a, b, n }) => ${jsx};\n`;
  const [result] = await eslint.lintText(code, { filePath });
  const messages = result?.messages ?? [];
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  return messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
}

const MESSAGE = 'Put text in packages/text and read it with useText().';

describe('the lint rule for literal text', () => {
  it.each([
    ['text in an element', '<p>Save</p>'],
    ['text in a fragment', '<>Save</>'],
    ['a letter English does not have', '<p>Ő</p>'],
    ['a string', "<p>{'Save'}</p>"],
    ['a template', '<p>{`Week ${n}`}</p>'],
    ['a joined string', "<p>{'Week ' + n}</p>"],
    ['text picked by a condition', "<p>{a ? 'Save' : n}</p>"],
    ['the other side of a condition', "<p>{a ? n : 'Save'}</p>"],
    ['a condition in a condition', "<p>{a ? n : b ? n : 'Save'}</p>"],
    ['text shown when something holds', "<p>{a && 'Save'}</p>"],
    ['text in place of a missing value', "<p>{a ?? 'Save'}</p>"],
    ['a template picked by a condition', '<p>{a && `Week ${n}`}</p>'],
    ['aria-label', '<p aria-label="Save" />'],
    ['aria-description', '<p aria-description="Save" />'],
    ['title', '<p title="Save" />'],
    ['placeholder', '<input placeholder="Name" />'],
    ['alt', '<img alt="A map" />'],
    ['label', "<Row label={'Save'} />"],
    ['a template in a label', '<Row label={`Week ${n}`} />'],
    ['a label picked by a condition', "<Row label={a ? 'Save' : undefined} />"],
    ['value', '<Row value="Not set" />'],
    ['sub', "<Row sub={a && 'Not set'} />"],
    ['text', '<Notice text="Not saved" />'],
    ['eyebrow', '<Frame eyebrow="New plan" />'],
    ['why', '<Frame why="It helps" />'],
    ['hint', '<Field hint="Optional" />'],
    ['heading', '<Group heading="Warm-up" />'],
    ['end', "<Row end={a ? 'Done' : n} />"],
    ['action', '<Header action="Edit" />'],
    ['none', '<List none="No runs yet" />'],
    ['label in an object', "<Tabs options={[{ id: n, label: 'Save' }]} />"],
    ['title in an object', "<Page head={{ title: 'Save' }} />"],
    ['sub in an object', "<Page head={{ sub: a ? 'Not set' : n }} />"],
    ['text in an object', '<Page notice={{ text: `Week ${n}` }} />'],
    ['detail in an object', "<Page {...{ detail: 'Calm weeks' }} />"],
    ['none in an object', "<>{[{ none: 'No runs yet' }].map(a)}</>"],
  ])('reports %s', async (_, jsx) => {
    expect(await found(jsx)).toEqual([MESSAGE]);
  });

  it.each([
    ['classes', "<p className={a ? 'panel' : `row-${n}`} />"],
    ['an id', '<p id={`week-${n}`} />'],
    ['a route', '<Link to="/plan" />'],
    ['the kind of a field', '<input inputMode="decimal" />'],
    ['codes', '<Icon name="share" kind="quiet" role="status" />'],
    ['a dot between facts', '<p>{a} · {b}</p>'],
    ['facts joined by a dot', '<Row sub={`${a} · ${b}`} />'],
    ['digits', '<input placeholder="22:30" />'],
    ['digits in an element', '<p>42 {7}</p>'],
    ['a value from the text package', '<p title={a.title}>{a.name}</p>'],
    ['a code in a call', "<p title={a.date(n, 'long')}>{a.weekday(n, 'short')}</p>"],
    ['the code of an option', "<Tabs options={[{ value: 'km', label: a.km }]} />"],
    ['a code in a call in an object', "<Page head={{ sub: a.date(n, 'long') }} />"],
    [
      'codes of what an end or action shows',
      '<Row end={<Icon name="share" />} action={a(\'x\')} />',
    ],
    ['a code that is compared', "<p>{a === 'today' && n}</p>"],
  ])('leaves %s alone', async (_, jsx) => {
    expect(await found(jsx)).toEqual([]);
  });

  // Review catches these
  it.each([['a constant', "{ const X = 'Save'; return <p>{X}</p>; }"]])(
    'has a known limit: text in %s is not seen',
    async (_, jsx) => {
      expect(await found(jsx)).toEqual([]);
    },
  );

  it.each(['src/screens/Page.test.tsx', 'src/test/page.tsx', 'src/screens/Picker.tsx'])(
    'leaves %s out',
    async (file) => {
      expect(await found('<p>Save</p>', file)).toEqual([]);
    },
  );
});
