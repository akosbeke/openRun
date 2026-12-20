import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const MIN_PASSWORD_LENGTH = 10;

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/** Derives the key; runs on Node's thread pool, so the server keeps answering meanwhile. */
export type Derive = (
  password: string,
  salt: Buffer,
  keyBytes: number,
  params: ScryptParams,
) => Promise<Buffer>;

// OWASP's first scrypt setting: 128 MiB and about a quarter of a second per hash.
const PARAMS: ScryptParams = { N: 2 ** 17, r: 8, p: 1 };
const KEY_BYTES = 32;
const MAX_MEMORY = 256 * 1024 * 1024;

export const scryptDerive: Derive = (password, salt, keyBytes, params) =>
  new Promise((resolve, reject) => {
    scrypt(password, salt, keyBytes, { ...params, maxmem: MAX_MEMORY }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });

/** More hashes are running than the server allows at once; nothing was started. */
export class PasswordHasherBusyError extends Error {
  override name = 'PasswordHasherBusyError';
}

/** scrypt hashes, at most `maxConcurrent` at once (each takes 128 MiB). */
export class PasswordHasher {
  readonly #maxConcurrent: number;
  readonly #derive: Derive;
  #running = 0;

  constructor(opts: { maxConcurrent?: number; derive?: Derive } = {}) {
    this.#maxConcurrent = opts.maxConcurrent ?? 2;
    this.#derive = opts.derive ?? scryptDerive;
  }

  /** `scrypt$N$r$p$salt$key`, salt and key in base64url. */
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await this.#run(() => this.#derive(password, salt, KEY_BYTES, PARAMS));
    const { N, r, p } = PARAMS;
    return ['scrypt', N, r, p, salt.toString('base64url'), key.toString('base64url')].join('$');
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const [scheme, n, r, p, salt, key, ...rest] = stored.split('$');
    if (scheme !== 'scrypt' || !n || !r || !p || !salt || !key || rest.length) {
      throw new TypeError('The stored password hash is not an scrypt hash');
    }
    const expected = Buffer.from(key, 'base64url');
    const actual = await this.#run(() =>
      this.#derive(password, Buffer.from(salt, 'base64url'), expected.length, {
        N: Number(n),
        r: Number(r),
        p: Number(p),
      }),
    );
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  async #run(derive: () => Promise<Buffer>): Promise<Buffer> {
    if (this.#running >= this.#maxConcurrent) throw new PasswordHasherBusyError('busy');
    this.#running++;
    try {
      return await derive();
    } finally {
      this.#running--;
    }
  }
}
