import { rateLimitName } from './accounts.js';
import { RateLimiter, networkOf } from './rateLimit.js';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 20, 8, minutes));

describe('RateLimiter', () => {
  it('allows 5 failures in 15 minutes and refuses after them', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 5; i++) {
      expect(limiter.check(['ip:1'], at(i))).toBe(true);
      limiter.fail(['ip:1'], at(i));
    }
    expect(limiter.check(['ip:1'], at(5))).toBe(false);
  });

  it('takes another limit and window', () => {
    const limiter = new RateLimiter(2, 60 * 60_000);
    limiter.fail(['ip:1'], at(0));
    limiter.fail(['ip:1'], at(1));
    expect(limiter.check(['ip:1'], at(59))).toBe(false);
    expect(limiter.check(['ip:1'], at(60))).toBe(true);
  });

  it('allows again once the oldest failure is 15 minutes old', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 5; i++) limiter.fail(['ip:1'], at(i));
    expect(limiter.check(['ip:1'], at(14))).toBe(false);
    expect(limiter.check(['ip:1'], at(15))).toBe(true);
  });

  it('refuses when any one of the keys is over the limit', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 5; i++) limiter.fail(['ip:1', 'name:ann'], at(0));
    expect(limiter.check(['ip:2', 'name:ann'], at(1))).toBe(false);
    expect(limiter.check(['ip:1', 'name:bob'], at(1))).toBe(false);
    expect(limiter.check(['ip:2', 'name:bob'], at(1))).toBe(true);
  });

  it('takes back a failure recorded before an attempt that then succeeded', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 4; i++) limiter.fail(['ip:1'], at(i));
    limiter.fail(['ip:1'], at(4));
    expect(limiter.check(['ip:1'], at(5))).toBe(false);
    limiter.refund(['ip:1'], at(4));
    expect(limiter.check(['ip:1'], at(5))).toBe(true);
    limiter.refund(['ip:1'], at(4));
    limiter.fail(['ip:1'], at(5));
    expect(limiter.check(['ip:1'], at(5))).toBe(false);
  });

  it('forgets a key whose only failure was taken back', () => {
    const limiter = new RateLimiter();
    limiter.fail(['ip:1', 'name:x'], at(0));
    expect(limiter.size).toBe(2);
    limiter.refund(['ip:1', 'name:x'], at(0));
    expect(limiter.size).toBe(0);
  });
});

describe('rateLimitName', () => {
  it('is a short key the same for any case and surrounding spaces', () => {
    expect(rateLimitName(' ADA ')).toBe(rateLimitName('ada'));
    expect(rateLimitName('ada')).not.toBe(rateLimitName('bo'));
    expect(rateLimitName('x'.repeat(100_000))).toMatch(/^name:[0-9a-f]{64}$/);
  });
});

describe('networkOf', () => {
  it('gives an IPv6 address’s /64, however it is written', () => {
    expect(networkOf('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(networkOf('2001:0DB8:0001:0002::9')).toBe('2001:db8:1:2::/64');
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(networkOf('::1')).toBe('0:0:0:0::/64');
    expect(networkOf('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  });

  it('leaves an IPv4 address, mapped or not, and anything else unchanged', () => {
    expect(networkOf('203.0.113.1')).toBe('203.0.113.1');
    expect(networkOf('::ffff:203.0.113.1')).toBe('::ffff:203.0.113.1');
    expect(networkOf('unknown')).toBe('unknown');
  });
});
