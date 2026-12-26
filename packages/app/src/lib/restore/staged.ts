import { fileName, type FileBackend } from '../fileStorage';
import type { KeyChanges } from './merge';

// None of these names ends in .json, so the storage never loads them as values
const PREFIX = 'plansays.restore.';
const STAGED = '.staged';
const markerName = (prefix: string) => `${prefix}marker`;
const stagedName = (key: string, prefix = PREFIX) => `${prefix}${key}${STAGED}`;
const MARKER = markerName(PREFIX);

type Marker = { readonly set: readonly string[]; readonly remove: readonly string[] };

const isKeys = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((key) => typeof key === 'string');

// undefined when the marker was not written whole: the restore was then never decided
function parseMarker(text: string): Marker | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    if (e instanceof SyntaxError) return undefined;
    throw e;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  if (!('set' in parsed && isKeys(parsed.set))) return undefined;
  if (!('remove' in parsed && isKeys(parsed.remove))) return undefined;
  return { set: parsed.set, remove: parsed.remove };
}

// Writes the new values beside the old ones, then the marker that decides the restore. finishStaged
// puts them in place at the next launch.
export async function commitStaged(backend: FileBackend, changes: KeyChanges): Promise<void> {
  const keys = [...changes.set.keys()];
  const marker: Marker = { set: keys, remove: changes.remove };
  try {
    // One left by an earlier commit would decide over the values staged now
    await backend.remove(MARKER);
    for (const [key, value] of changes.set) await backend.write(stagedName(key), value);
    await backend.write(MARKER, JSON.stringify(marker));
  } catch (e) {
    try {
      // The marker first: a whole marker without its staged files would be half a restore
      await backend.remove(MARKER).catch(() => backend.write(MARKER, '')); // empty counts as absent
      for (const key of keys) await backend.remove(stagedName(key));
    } catch (cleanupError) {
      console.error('Could not clean up after a failed restore', cleanupError);
    }
    throw e;
  }
}

// Completes a decided restore, or clears one that was not. Returns true when it completed one. Can
// run again after a kill at any step.
export async function finishStaged(backend: FileBackend, prefix = PREFIX): Promise<boolean> {
  const names = new Set(await backend.list());
  const markerFile = markerName(prefix);
  const marker = names.has(markerFile)
    ? parseMarker((await backend.read(markerFile)) ?? '')
    : undefined;
  if (marker) {
    for (const key of marker.set) {
      const staged = stagedName(key, prefix);
      // A missing one was moved before a kill
      if (names.delete(staged)) await backend.rename(staged, fileName(key));
    }
    for (const key of marker.remove) await backend.remove(fileName(key));
  }
  for (const name of names) {
    if (name.startsWith(prefix) && name.endsWith(STAGED)) await backend.remove(name);
  }
  if (names.has(markerFile)) await backend.remove(markerFile);
  return marker !== undefined;
}
