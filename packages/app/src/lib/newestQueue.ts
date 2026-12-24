type Waiting = {
  start: () => Promise<unknown>;
  resolve: (r: unknown) => void;
  reject: (e: unknown) => void;
};

// Runs one request at a time; of the requests that wait, only the newest runs. The others resolve
// to undefined
export function createNewestQueue() {
  let busy = false;
  let waiting: Waiting | undefined;

  async function drain<T>(start: () => Promise<T>): Promise<T> {
    busy = true;
    try {
      return await start();
    } finally {
      const next = waiting;
      waiting = undefined;
      if (next) drain(next.start).then(next.resolve, next.reject);
      else busy = false;
    }
  }

  return function enqueue<T>(start: () => Promise<T>): Promise<T | undefined> {
    if (!busy) return drain(start);
    waiting?.resolve(undefined);
    return new Promise(
      (resolve, reject) => (waiting = { start, resolve: resolve as Waiting['resolve'], reject }),
    );
  };
}
