import { describe, expect, it } from 'vitest';
import { createNewestQueue } from './newestQueue';

describe('createNewestQueue', () => {
  it('runs one request at a time and, of those that wait, only the newest', async () => {
    const enqueue = createNewestQueue();
    const started: string[] = [];
    let finish: () => void = () => undefined;
    const first = enqueue(async () => {
      started.push('first');
      await new Promise<void>((resolve) => (finish = resolve));
      return 'first';
    });
    const request = (name: string) =>
      enqueue(async () => {
        started.push(name);
        return name;
      });
    const second = request('second');
    const third = request('third');
    expect(started).toEqual(['first']);

    finish();
    expect(await Promise.all([first, second, third])).toEqual(['first', undefined, 'third']);
    expect(started).toEqual(['first', 'third']);
  });

  it('goes on after a request that fails', async () => {
    const enqueue = createNewestQueue();
    const failing = enqueue(() => Promise.reject(new Error('no')));
    const next = enqueue(async () => 'next');
    await expect(failing).rejects.toThrow('no');
    expect(await next).toBe('next');
    expect(await enqueue(async () => 'later')).toBe('later');
  });
});
