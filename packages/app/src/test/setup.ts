import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// The tests expect English, whatever the machine speaks, and the default, en-US, would start setup in
// miles
Object.defineProperty(navigator, 'language', { configurable: true, get: () => 'en-IE' });
Object.defineProperty(navigator, 'languages', { configurable: true, get: () => ['en-IE'] });

// A phone; the server tests run in node, which has no window
if (typeof window !== 'undefined') Object.assign(window, { innerWidth: 390, innerHeight: 844 });

afterEach(cleanup);
// happy-dom copies the entry's state to the next one when the hash is set; a browser starts it empty.
// The server tests run in node, which has no history
afterEach(() => {
  if (typeof history !== 'undefined') history.replaceState(null, '');
});
