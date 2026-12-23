import type { TrackPoint } from '@plansays/engine';
import { expect, it, vi } from 'vitest';
import type { Client } from '../lib/sync/client';
import { serverTracks } from './tracks';

const track: TrackPoint[] = [{ t: 0, d: 0, hr: 120 }];

it('asks the server for a track once', async () => {
  const ask = vi.fn<Client['track']>(async () => track);
  const tracks = serverTracks({ track: ask });
  expect(await tracks.list()).toEqual([]);
  expect(await tracks.read('r1')).toBe(JSON.stringify(track));
  expect(await tracks.read('r1')).toBe(JSON.stringify(track));
  expect(ask).toHaveBeenCalledExactlyOnceWith('r1');
  expect(await tracks.list()).toEqual(['r1']);
});

it('reads a track written here without the server', async () => {
  const ask = vi.fn<Client['track']>();
  const tracks = serverTracks({ track: ask });
  await tracks.write('r1', '[]');
  expect(await tracks.read('r1')).toBe('[]');
  expect(ask).not.toHaveBeenCalled();
});

it('has no track the server lacks, and asks again for one that was removed here', async () => {
  const ask = vi.fn<Client['track']>(async () => ({ status: 'notFound' }));
  const tracks = serverTracks({ track: ask });
  await tracks.write('r1', '[]');
  await tracks.remove('r1');
  expect(await tracks.read('r1')).toBeUndefined();
});

it.each(['offline', 'unauthorized', 'invalid', 'updateApp', 'updateServer'] as const)(
  'fails, and asks again later, when the server answers %s',
  async (status) => {
    const ask = vi.fn<Client['track']>().mockResolvedValueOnce({ status });
    ask.mockResolvedValueOnce(track);
    const tracks = serverTracks({ track: ask });
    await expect(tracks.read('r1')).rejects.toThrow(status);
    expect(await tracks.read('r1')).toBe(JSON.stringify(track));
  },
);
