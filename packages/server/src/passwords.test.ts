import { MIN_PASSWORD_LENGTH, PasswordHasher, PasswordHasherBusyError } from './passwords.js';
import { gatedDerive } from './test-helpers.js';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('stores scrypt with its parameters and a random salt', async () => {
    const a = await hasher.hash('correct horse');
    const b = await hasher.hash('correct horse');
    expect(a).toMatch(/^scrypt\$131072\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('accepts the right password and refuses a wrong one', async () => {
    const stored = await hasher.hash('correct horse');
    expect(await hasher.verify('correct horse', stored)).toBe(true);
    expect(await hasher.verify('correct horsf', stored)).toBe(false);
    expect(await hasher.verify('', stored)).toBe(false);
  });

  it('throws on a stored value that is not a password hash', async () => {
    await expect(hasher.verify('x', 'plain')).rejects.toThrow(TypeError);
  });

  it('runs at most 2 hashes at once and refuses a third without starting it', async () => {
    const gate = gatedDerive();
    const limited = new PasswordHasher({ derive: gate.derive });
    const first = limited.hash('password one');
    const second = limited.hash('password two');
    expect(gate.started()).toBe(2);
    await expect(limited.hash('password three')).rejects.toThrow(PasswordHasherBusyError);
    expect(gate.started()).toBe(2);
    gate.release();
    await Promise.all([first, second]);
    const third = limited.hash('password three');
    gate.release();
    await expect(third).resolves.toMatch(/^scrypt\$/);
  });

  it('frees its slot when a hash fails', async () => {
    const failing = new PasswordHasher({
      maxConcurrent: 1,
      derive: () => Promise.reject(new RangeError('boom')),
    });
    await expect(failing.hash('password one')).rejects.toThrow(RangeError);
    await expect(failing.hash('password one')).rejects.toThrow(RangeError);
  });

  it('asks for at least 10 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
  });
});
