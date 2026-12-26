import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFileStorage, type FileBackend } from '../fileStorage';
import type { KeyChanges } from './merge';
import { commitStaged, finishStaged } from './staged';

const OLD = {
  'plansays.plan': 'old plan',
  'plansays.runSummaries': 'old runs',
  'plansays.unit': 'km',
  'plansays.setupDraft': 'old draft',
};
const NEW = {
  'plansays.plan': 'new plan',
  'plansays.runSummaries': 'new runs',
  'plansays.unit': 'km',
  'plansays.fitness': 'new fitness',
};
const CHANGES: KeyChanges = {
  set: new Map([
    ['plansays.plan', 'new plan'],
    ['plansays.runSummaries', 'new runs'],
    ['plansays.fitness', 'new fitness'],
  ]),
  remove: ['plansays.setupDraft', 'plansays.import'],
};
const MARKER = 'plansays.restore.marker';
const staged = (key: string) => `plansays.restore.${key}.staged`;

const filesOf = (state: Record<string, string>) =>
  new Map(Object.entries(state).map(([key, value]) => [`${key}.json`, value]));

const half = (text: string) => text.slice(0, text.length / 2);

const healthyBackend = (files: Map<string, string>): FileBackend => ({
  async read(name) {
    const data = files.get(name);
    if (data === undefined) throw new Error('no such file');
    return data;
  },
  write: async (name, data) => void files.set(name, data),
  remove: async (name) => void files.delete(name),
  list: async () => [...files.keys()],
  // As iOS does: the target goes first, even when there is nothing to move
  async rename(from, to) {
    files.delete(to);
    const data = files.get(from);
    if (data === undefined) throw new Error('no such file');
    files.set(to, data);
    files.delete(from);
  },
});

// Operation n does half its work (a write keeps half its text; a rename has deleted its target but
// not moved), and nothing runs after it
function dyingBackend(files: Map<string, string>, n: number) {
  const healthy = healthyBackend(files);
  let ops = 0;
  const run = async <T>(whole: () => Promise<T>, partly: () => void = () => undefined) => {
    const op = ops++;
    if (op < n) return whole();
    if (op === n) partly();
    throw new Error('killed');
  };
  const backend: FileBackend = {
    read: (name) => run(() => healthy.read(name)),
    write: (name, data) =>
      run(
        () => healthy.write(name, data),
        () => files.set(name, half(data)),
      ),
    remove: (name) => run(() => healthy.remove(name)),
    list: () => run(() => healthy.list()),
    rename: (from, to) =>
      run(
        () => healthy.rename(from, to),
        () => files.delete(to),
      ),
  };
  return { backend, ops: () => ops };
}

async function stateOf(files: Map<string, string>): Promise<Record<string, string>> {
  const storage = await createFileStorage(healthyBackend(files));
  const keys = new Set([...Object.keys(OLD), ...Object.keys(NEW), 'plansays.import']);
  return Object.fromEntries(
    [...keys].flatMap((key) => {
      const value = storage.getItem(key);
      return value === null ? [] : [[key, value]];
    }),
  );
}

const restoreFiles = (files: Map<string, string>) =>
  [...files.keys()].filter((name) => name.startsWith('plansays.restore'));

async function restore(backend: FileBackend): Promise<void> {
  await commitStaged(backend, CHANGES);
  await finishStaged(backend);
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('staged restore', () => {
  it('decides the restore on commit and completes it on finish', async () => {
    const files = filesOf(OLD);
    const backend = healthyBackend(files);
    await commitStaged(backend, CHANGES);
    expect(await stateOf(files)).toEqual(OLD);
    expect(await finishStaged(backend)).toBe(true);
    expect(files).toEqual(filesOf(NEW));
    expect(await finishStaged(backend)).toBe(false);
  });

  it('ends in the old or the new state wherever the app is killed', async () => {
    const counting = dyingBackend(filesOf(OLD), Infinity);
    await restore(counting.backend);
    const ends = new Set<string>();
    for (let n = 0; n < counting.ops(); n++) {
      const killed = filesOf(OLD);
      await expect(restore(dyingBackend(killed, n).backend)).rejects.toThrow('killed');
      // The next launch may be killed as well; the last round is not
      for (let m = 0, done = false; !done; m++) {
        const files = new Map(killed);
        done = await finishStaged(dyingBackend(files, m).backend).then(
          () => true,
          () => false,
        );
        await finishStaged(healthyBackend(files));
        const state = await stateOf(files);
        expect([OLD, NEW], `killed at ${n}, then at ${m}`).toContainEqual(state);
        expect(restoreFiles(files)).toEqual([]);
        ends.add(JSON.stringify(state['plansays.plan']));
      }
    }
    expect(ends.size).toBe(2);
  });

  it('changes nothing and leaves no staged file when a write fails', async () => {
    const writes = CHANGES.set.size + 1; // and the marker
    for (let failing = 0; failing < writes; failing++) {
      const files = filesOf(OLD);
      const backend = healthyBackend(files);
      const failure = new Error('disk full');
      let count = 0;
      backend.write = async (name, data) => {
        const fails = count++ === failing;
        files.set(name, fails ? half(data) : data);
        if (fails) throw failure;
      };
      await expect(commitStaged(backend, CHANGES)).rejects.toBe(failure);
      expect(count).toBe(failing + 1);
      expect(files).toEqual(filesOf(OLD));
    }
  });

  // The marker is written whole, but its write fails and it cannot be removed
  function stuckMarker(files: Map<string, string>, failure: Error, canOverwrite: boolean) {
    const backend = healthyBackend(files);
    let failed = false;
    backend.write = async (name, data) => {
      if (failed && !canOverwrite) throw new Error('io');
      files.set(name, data);
      if (failed || name !== MARKER) return;
      failed = true;
      throw failure;
    };
    backend.remove = async (name) => {
      if (failed && name === MARKER) throw new Error('io');
      files.delete(name);
    };
    return backend;
  }

  it('empties a marker it cannot remove, so the failed restore is not completed later', async () => {
    const files = filesOf(OLD);
    const failure = new Error('disk full');
    await expect(commitStaged(stuckMarker(files, failure, true), CHANGES)).rejects.toBe(failure);
    expect(files).toEqual(filesOf(OLD).set(MARKER, ''));
    expect(await finishStaged(healthyBackend(files))).toBe(false);
    expect(files).toEqual(filesOf(OLD));
  });

  it('keeps the staged files when the marker can be neither removed nor emptied', async () => {
    const files = filesOf(OLD);
    const failure = new Error('disk full');
    await expect(commitStaged(stuckMarker(files, failure, false), CHANGES)).rejects.toBe(failure);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('new plan');
    // The marker is still whole, so its staged files must still be there
    expect(await finishStaged(healthyBackend(files))).toBe(true);
    expect(await stateOf(files)).toEqual(NEW);
  });

  it('does not let a marker left by an earlier commit decide a later one', async () => {
    const files = filesOf(OLD);
    await commitStaged(healthyBackend(files), {
      set: new Map([['plansays.plan', 'earlier plan']]),
      remove: ['plansays.unit'],
    });
    const stagedWrite = 2; // after the marker's removal and one staged value
    await expect(commitStaged(dyingBackend(files, stagedWrite).backend, CHANGES)).rejects.toThrow(
      'killed',
    );
    expect(await finishStaged(healthyBackend(files))).toBe(false);
    expect(files).toEqual(filesOf(OLD));
  });

  it('clears a staged file the marker does not name', async () => {
    const files = filesOf(OLD);
    files.set(staged('plansays.theme'), 'dark');
    await restore(healthyBackend(files));
    expect(files).toEqual(filesOf(NEW));
  });

  it('finishes nothing without a marker, and clears staged files', async () => {
    const files = filesOf(OLD);
    files.set(staged('plansays.plan'), 'new plan');
    expect(await finishStaged(healthyBackend(files))).toBe(false);
    expect(files).toEqual(filesOf(OLD));
  });

  it.each([
    ['half-written', '{"set":["plansays.plan"],"rem'],
    ['empty', ''],
    ['null', 'null'],
    ['without a remove list', '{"set":["plansays.plan"]}'],
    ['with a key that is not text', '{"set":["plansays.plan",1],"remove":[]}'],
  ])('ignores a marker that is %s', async (_case, marker) => {
    const files = filesOf(OLD);
    files.set(staged('plansays.plan'), 'new plan');
    files.set(MARKER, marker);
    expect(await finishStaged(healthyBackend(files))).toBe(false);
    expect(files).toEqual(filesOf(OLD));
  });

  it('rejects without touching a file when the marker cannot be read', async () => {
    const files = filesOf(OLD);
    const backend = healthyBackend(files);
    await commitStaged(backend, CHANGES);
    const before = new Map(files);
    backend.read = () => Promise.reject(new Error('locked'));
    await expect(finishStaged(backend)).rejects.toThrow('locked');
    expect(files).toEqual(before);
  });
});
