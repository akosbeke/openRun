import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords.js';

describe('passwords', () => {
  it('stores scrypt with its parameters and a random salt', () => {
    const a = hashPassword('correct horse');
    const b = hashPassword('correct horse');
    expect(a).toMatch(/^scrypt\$131072\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('accepts the right password and refuses a wrong one', () => {
    const stored = hashPassword('correct horse');
    expect(verifyPassword('correct horse', stored)).toBe(true);
    expect(verifyPassword('correct horsf', stored)).toBe(false);
    expect(verifyPassword('', stored)).toBe(false);
  });

  it('throws on a stored value that is not a password hash', () => {
    expect(() => verifyPassword('x', 'plain')).toThrow(TypeError);
  });

  it('asks for at least 10 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
  });
});
