import { sections, stepsFor, type State } from './release';

describe('sections', () => {
  const changelog = `# Changelog

What this file is.

## 1.10.0 - 2027-02-01

### New

- One thing

### Updating

Any order.

## 1.9.0 - 2027-01-01

### Updating

The server first.
`;
  const expected = [
    {
      version: '1.10.0',
      date: '2027-02-01',
      notes: '### New\n\n- One thing\n\n### Updating\n\nAny order.',
    },
    { version: '1.9.0', date: '2027-01-01', notes: '### Updating\n\nThe server first.' },
  ];

  it('reads each release in order with its notes', () => {
    expect(sections(changelog)).toEqual(expected);
  });

  it('reads a file with Windows line ends', () => {
    expect(sections(changelog.replaceAll('\n', '\r\n'))).toEqual(expected);
  });

  it('finds nothing in an intro alone', () => {
    expect(sections('# Changelog\n\nWhat this file is.\n')).toEqual([]);
  });

  it.each([
    '## 1.0 - 2026-12-31',
    '## v1.0.0 - 2026-12-31',
    '## 1.0.0',
    '## Unreleased',
    '##1.0.0 - 2026-12-31',
    '# 1.0.0 - 2026-12-31',
    '### v1.0.0',
  ])('refuses the heading "%s"', (heading) => {
    expect(() => sections(`${heading}\n\nNotes\n`)).toThrow(heading);
  });
});

describe('stepsFor', () => {
  // The first release after v1.0.0, with nothing done yet
  const state: State = {
    version: '1.1.0',
    notes: 'Notes',
    head: 'H',
    tags: ['v1.0.0'],
    tagCommit: undefined,
    branchCommit: 'R',
    branchIsBehind: true,
    released: false,
  };
  const all = [{ do: 'tag', commit: 'H' }, { do: 'branch', commit: 'H' }, { do: 'release' }];

  it('does nothing without notes for the version', () => {
    expect(stepsFor({ ...state, notes: undefined })).toEqual([]);
  });

  it('tags, moves the branch and releases', () => {
    expect(stepsFor(state)).toEqual(all);
  });

  it('creates the branch the first time', () => {
    const first = { ...state, tags: [], branchCommit: undefined, branchIsBehind: false };
    expect(stepsFor(first)).toEqual(all);
  });

  it('does nothing when all is done', () => {
    const done = { ...state, tags: ['v1.0.0', 'v1.1.0'], tagCommit: 'T', branchCommit: 'T' };
    expect(stepsFor({ ...done, released: true })).toEqual([]);
  });

  it("finishes a broken run on the tag's commit", () => {
    expect(stepsFor({ ...state, tags: ['v1.0.0', 'v1.1.0'], tagCommit: 'T' })).toEqual([
      { do: 'branch', commit: 'T' },
      { do: 'release' },
    ]);
  });

  it('refuses a version below the newest tag', () => {
    expect(() => stepsFor({ ...state, tags: ['v1.10.0', 'v1.0.0'] })).toThrow('v1.10.0');
  });

  it('compares versions by number', () => {
    expect(stepsFor({ ...state, version: '1.10.0', tags: ['v1.9.0'] })).toEqual(all);
  });

  it('ignores tags that are not a version', () => {
    expect(stepsFor({ ...state, tags: ['v1.0.0', 'v2-test', 'v9.0.0-beta'] })).toEqual(all);
  });

  it('refuses to move the branch back or sideways', () => {
    expect(() => stepsFor({ ...state, branchIsBehind: false })).toThrow('release');
  });
});
