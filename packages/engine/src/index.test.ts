import { ENGINE_VERSION } from './index.js';
test('exposes a semver engine version', () => {
  expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
});
