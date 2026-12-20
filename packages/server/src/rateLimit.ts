import type { Request } from './http.js';

const LIMIT = 5;
const WINDOW_MS = 15 * 60_000;
// Above this many keys, a failure also clears every key with no failure left in the window.
const SWEEP_AT = 10_000;

/** Failed attempts per key (`ip:<address>`, `name:<lowercased>`), in memory. */
export class RateLimiter {
  readonly #failures = new Map<string, number[]>();

  /** Whether another attempt is allowed: every key has fewer than 5 failures in 15 minutes. */
  check(keys: readonly string[], now: Date): boolean {
    return keys.every((key) => this.#recent(key, now.getTime()).length < LIMIT);
  }

  fail(keys: readonly string[], now: Date): void {
    const at = now.getTime();
    if (this.#failures.size > SWEEP_AT) {
      for (const key of this.#failures.keys()) this.#recent(key, at);
    }
    for (const key of keys) this.#failures.set(key, [...this.#recent(key, at), at]);
  }

  #recent(key: string, at: number): number[] {
    const recent = (this.#failures.get(key) ?? []).filter((t) => at - t < WINDOW_MS);
    if (recent.length) this.#failures.set(key, recent);
    else this.#failures.delete(key);
    return recent;
  }
}

/** The socket's address, or the first `X-Forwarded-For` entry behind a trusted proxy. */
export function clientAddress(req: Request, trustProxy: boolean): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  if (trustProxy && first) return first;
  return req.raw.socket.remoteAddress ?? 'unknown';
}
