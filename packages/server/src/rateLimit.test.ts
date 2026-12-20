import { RateLimiter } from './rateLimit.js';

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
});
