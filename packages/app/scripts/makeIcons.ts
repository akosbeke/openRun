/// <reference types="node" />
// Draws the logo's icons from its master drawing (brand/logo.svg) with Playwright's Chromium.
// Run with Node 24: npm run icons -w @openrun/app
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';

const GRID = 100;
const BACKGROUND = '#141416';
const WHITE = '#FFFFFF';
const ORANGE = '#EC8350';
// --ink of the light theme in tokens.css; the dark theme's is WHITE
const INK = '#141416';

export interface IconOptions {
  background?: string;
  track: string;
  straight: string;
  radius?: number;
  // Moves the straight right, to widen the gap where it would close at 16 px
  straightShift?: number;
  // Width and height in the file, for a reader that needs them
  size?: number;
}

// The master drawing on its 100 by 100 grid; keep brand/logo.svg and the spec in step with it
export function iconSvg({
  background,
  track,
  straight,
  radius = 0,
  straightShift = 0,
  size,
}: IconOptions): string {
  const rect =
    background === undefined
      ? ''
      : `<rect width="${GRID}" height="${GRID}" rx="${radius}" fill="${background}"/>`;
  const shift = straightShift === 0 ? '' : ` transform="translate(${straightShift} 0)"`;
  const box = size === undefined ? '' : ` width="${size}" height="${size}"`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}"${box}>${rect}` +
    '<g transform="translate(50 50) scale(0.9) translate(-54 -50)">' +
    `<path d="M53 31H37A19 19 0 0 0 37 69H63A19 19 0 0 0 81.44 54.6" fill="none" stroke="${track}" stroke-width="12.5"/>` +
    `<circle cx="81.44" cy="54.6" r="6.25" fill="${track}"/>` +
    `<path d="M53 24.75H62.3L57.9 37.25H53ZM52 24.8H54V37.2H52Z" fill="${track}"/>` +
    `<path d="M66.1 24.75H90A6.25 6.25 0 0 1 90 37.25H61.7Z" fill="${straight}"${shift}/>` +
    '</g></svg>'
  );
}

const standard = { background: BACKGROUND, track: WHITE, straight: ORANGE };

async function render(
  page: Page,
  svg: string,
  size: number,
  transparent: boolean,
): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  return page.screenshot({ type: 'png', omitBackground: transparent });
}

async function main(): Promise<void> {
  // Imported here: Playwright's import fails inside a unit test
  const { chromium } = await import('@playwright/test');
  const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
  const ASSETS = join(APP, 'ios/App/App/Assets.xcassets');
  const ICON_SET = join(ASSETS, 'AppIcon.appiconset');
  const LAUNCH_LOGO = join(ASSETS, 'LaunchLogo.imageset');
  mkdirSync(join(APP, 'public'), { recursive: true });
  mkdirSync(join(APP, 'brand'), { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // Chromium writes an RGB PNG, with no alpha, when the whole page is opaque
    const opaque = (svg: string, size: number) => render(page, svg, size, false);
    writeFileSync(join(ICON_SET, 'AppIcon.png'), await opaque(iconSvg(standard), 1024));
    writeFileSync(
      join(ICON_SET, 'AppIcon-dark.png'),
      await render(page, iconSvg({ track: WHITE, straight: ORANGE }), 1024, true),
    );
    writeFileSync(
      join(ICON_SET, 'AppIcon-tinted.png'),
      await opaque(iconSvg({ background: '#000000', track: WHITE, straight: '#B0B0B0' }), 1024),
    );
    writeFileSync(join(APP, 'public/apple-touch-icon.png'), await opaque(iconSvg(standard), 180));
    writeFileSync(
      join(APP, 'public/favicon.svg'),
      iconSvg({ ...standard, radius: 22.5, straightShift: 2 }),
    );
    for (const [name, ink] of [
      ['LaunchLogo.svg', INK],
      ['LaunchLogo-dark.svg', WHITE],
    ] as const)
      writeFileSync(join(LAUNCH_LOGO, name), iconSvg({ track: ink, straight: ink, size: 200 }));
    writeFileSync(join(APP, 'brand/logo.svg'), iconSvg({ track: '#FFFFFF', straight: '#EC8350' }));
  } finally {
    await browser.close();
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
