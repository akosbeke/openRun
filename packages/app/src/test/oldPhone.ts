import { oldValueChanges } from '../lib/oldNames';

// A file saved by a version from when the app was called openRun, as the first launch after it reads it
export function movedPhone(phone: Record<string, string>): Record<string, string> {
  const changes = oldValueChanges(Object.keys(phone), (key) => phone[key] ?? null);
  if (changes?.remove.length !== Object.keys(phone).length) throw new Error('Not all keys moved');
  return Object.fromEntries(changes.set);
}
