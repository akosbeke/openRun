import type { Client } from '../lib/sync/client';
import type { TrackStore } from '../lib/trackStore';

class TrackNotLoadedError extends Error {
  override readonly name = 'TrackNotLoadedError';
}

// The server has the tracks: one is loaded when it is first read, and kept until the page closes
export function serverTracks(client: Pick<Client, 'track'>): TrackStore {
  const loaded = new Map<string, string>();
  return {
    async read(id) {
      const known = loaded.get(id);
      if (known !== undefined) return known;
      const answer = await client.track(id);
      if (!Array.isArray(answer)) {
        if (answer.status === 'notFound') return undefined;
        throw new TrackNotLoadedError(`The server's answer for a track was ${answer.status}`);
      }
      const track = JSON.stringify(answer);
      loaded.set(id, track);
      return track;
    },
    async write(id, data) {
      loaded.set(id, data);
    },
    async remove(id) {
      loaded.delete(id);
    },
    list: async () => [...loaded.keys()],
  };
}
