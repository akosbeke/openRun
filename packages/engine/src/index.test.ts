import { ENGINE_VERSION } from './index.js';
test('exposes a semver engine version', () => {
  expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
});

test('exposes the plan operations', async () => {
  const api = await import('./index.js');
  for (const name of ['diffPlans', 'regenerateFrom', 'recalibrate', 'repeatWeek', 'extendPlan']) {
    expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
  }
});

test('exposes the request validator', async () => {
  const api = await import('./index.js');
  expect(typeof (api as Record<string, unknown>).validateRequest).toBe('function');
});

test('exposes the plan chain rules', async () => {
  const api = await import('./index.js');
  for (const name of ['chainEnd', 'followOn', 'checkChain']) {
    expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
  }
});
