import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// The default, en-US, would start setup in miles
Object.defineProperty(navigator, 'language', { configurable: true, get: () => 'en-IE' });

afterEach(cleanup);
