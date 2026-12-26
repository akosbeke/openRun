import { clearSessionCookie, sessionCookie } from './sessions.js';

describe('the session cookie', () => {
  it('is HttpOnly, SameSite=Lax, for the whole site and 14 days', () => {
    expect(sessionCookie('abc', new URL('http://localhost:8080'))).toBe(
      'plansays_session=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600',
    );
  });

  it('is Secure unless the server runs on localhost', () => {
    expect(sessionCookie('abc', new URL('http://127.0.0.1:8080'))).not.toContain('Secure');
    expect(sessionCookie('abc', new URL('https://run.example.com'))).toBe(
      '__Host-plansays_session=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600; Secure',
    );
    expect(clearSessionCookie(new URL('https://run.example.com'))).toBe(
      '__Host-plansays_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure',
    );
  });
});
