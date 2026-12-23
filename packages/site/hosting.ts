import type { HeaderRules } from '../app/scripts/demoHosting.ts';

const POLICY = [
  "default-src 'none'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export const SITE_RULES: HeaderRules = {
  '/*': {
    'Content-Security-Policy': POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  },
  '/assets/*': { 'Cache-Control': 'public, max-age=31536000, immutable' },
};
