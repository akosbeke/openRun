import { readFileSync } from 'node:fs';
import { heroHtml } from './makeReadmeImage';

const PHONE = 'data:image/png;base64,PHONE';
const WATCH = 'data:image/png;base64,WATCH';

it('shows the name, the tagline, the logo and both screens', () => {
  const html = heroHtml({ phone: PHONE, watch: WATCH });
  const page = new DOMParser().parseFromString(html, 'text/html');
  expect(page.querySelector('h1')?.textContent).toBe('Plan Says Run');
  expect(page.querySelector('p')?.textContent).toBe('A running plan that adapts to you.');
  expect(page.querySelector('svg')).not.toBeNull();
  expect([...page.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([
    PHONE,
    WATCH,
  ]);
});

it('hero.png is 2400 by 1120 with transparent corners, under 1 MB', () => {
  // Vitest runs in packages/app
  const bytes = readFileSync(`${process.cwd()}/../../docs/images/hero.png`);
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]]).toEqual([2400, 1120, 6]);
  expect(bytes.length).toBeLessThan(1_000_000);
});
