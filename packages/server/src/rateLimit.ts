import { isIPv6 } from 'node:net';
import type { Request } from './http.js';

// Above this many keys, a failure also clears every key with no failure left in the window.
const SWEEP_AT = 10_000;

/** Failed attempts per key (`ip:<address>`, `name:<hash>`), in memory. */
export class RateLimiter {
  readonly #failures = new Map<string, number[]>();

  constructor(
    readonly limit = 5,
    readonly windowMs = 15 * 60_000,
  ) {}

  /** Whether another attempt is allowed: every key has fewer than `limit` failures in the window. */
  check(keys: readonly string[], now: Date): boolean {
    return keys.every((key) => this.#recent(key, now.getTime()).length < this.limit);
  }

  fail(keys: readonly string[], now: Date): void {
    const at = now.getTime();
    if (this.#failures.size > SWEEP_AT) {
      for (const key of this.#failures.keys()) this.#recent(key, at);
    }
    for (const key of keys) this.#failures.set(key, [...this.#recent(key, at), at]);
  }

  /** Removes one failure recorded at `now` by `fail`, for an attempt that turned out right. */
  refund(keys: readonly string[], now: Date): void {
    const at = now.getTime();
    for (const key of keys) {
      const failures = this.#failures.get(key);
      const index = failures?.lastIndexOf(at) ?? -1;
      if (failures && index !== -1) failures.splice(index, 1);
      if (failures?.length === 0) this.#failures.delete(key);
    }
  }

  /** How many keys are held. */
  get size(): number {
    return this.#failures.size;
  }

  #recent(key: string, at: number): number[] {
    const recent = (this.#failures.get(key) ?? []).filter((t) => at - t < this.windowMs);
    if (recent.length) this.#failures.set(key, recent);
    else this.#failures.delete(key);
    return recent;
  }
}

/** The socket's address, or the last `X-Forwarded-For` entry (the trusted proxy's) behind one. */
export function clientAddress(req: Request, trustProxy: boolean): string {
  const forwarded = req.headers['x-forwarded-for'];
  const header = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  const last = header?.split(',').at(-1)?.trim();
  if (trustProxy && last) return last;
  return req.raw.socket.remoteAddress ?? 'unknown';
}

/**
 * An IPv6 address's /64, which one subscriber usually holds whole; any other address unchanged,
 * IPv4-mapped ones included.
 */
export function networkOf(address: string): string {
  const bare = address.split('%')[0] ?? address;
  if (!isIPv6(bare) || bare.includes('.')) return address;
  const [head = '', tail] = bare.split('::');
  const groups = (part: string | undefined) => (part ? part.split(':') : []);
  const zeros = Array<string>(8 - groups(head).length - groups(tail).length).fill('0');
  const full = tail === undefined ? groups(head) : [...groups(head), ...zeros, ...groups(tail)];
  return `${full
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}
