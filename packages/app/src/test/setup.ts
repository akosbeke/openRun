import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// The default, en-US, would start setup in miles
Object.defineProperty(navigator, 'language', { configurable: true, get: () => 'en-IE' });

afterEach(cleanup);
// happy-dom copies the entry's state to the next one when the hash is set; a browser starts it empty
afterEach(() => history.replaceState(null, ''));
