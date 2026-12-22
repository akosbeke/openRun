import { expect, it } from 'vitest';
import config from '../capacitor.config';

it('keeps plugin replies, the server key among them, out of the device log', () => {
  expect(config.loggingBehavior).toBe('none');
});
