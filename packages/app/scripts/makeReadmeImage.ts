/// <reference types="node" />
// Writes docs/images/hero.png, the picture at the top of the README: a day of the browser demo on a
// phone, and docs/images/watch.png on a watch. Run with Node 24: npm run readme:image -w @plansays/app
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Browser } from '@playwright/test';
import { iconSvg } from './makeIcons.ts';

const WIDTH = 1200;
const HEIGHT = 560;
// The example's own today is always an easy run; two days later is a run in the panel's orange
const NOW = '2027-04-06T09:41:00+02:00';
const SHOWN_DAY = /^Thursday 8 April/;
const SHOWN_RUN = /Continuous tempo/;

const FONT_WEIGHTS = [400, 600, 800];

const dataUrl = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`;

function fontFaces(): string {
  const require = createRequire(import.meta.url);
  return FONT_WEIGHTS.map((weight) => {
    const file = require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff2`);
    const url = dataUrl('font/woff2', readFileSync(file));
    return `@font-face{font-family:Inter;font-weight:${weight};src:url(${url})}`;
  }).join('');
}

const STATUS_ICONS =
  '<svg viewBox="0 0 54 14" fill="#fff">' +
  '<rect x="0" y="9" width="3.5" height="5" rx="1"/><rect x="5" y="6.5" width="3.5" height="7.5" rx="1"/>' +
  '<rect x="10" y="3.5" width="3.5" height="10.5" rx="1"/><rect x="15" y="0" width="3.5" height="14" rx="1"/>' +
  '<rect x="22.5" y=".5" width="27" height="13" rx="4" fill="none" stroke="#fff" opacity=".5"/>' +
  '<rect x="24.5" y="2.5" width="23" height="9" rx="2.5"/><rect x="51" y="4.5" width="2" height="5" rx="1" opacity=".5"/>' +
  '</svg>';

export function heroHtml({ phone, watch }: { phone: string; watch: string }): string {
  const icon = iconSvg({
    background: '#FFFFFF',
    track: '#141416',
    straight: '#EC8350',
    radius: 22.5,
  });
  return `<!doctype html><style>
*{box-sizing:border-box;margin:0}
html,body{background:transparent}
main{position:relative;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;border-radius:32px;background:#EC8350;color:#150703;font-family:Inter}
.words{position:absolute;left:72px;top:50%;width:510px;transform:translateY(-50%)}
.words svg{display:block;width:92px}
h1{margin-top:30px;font-size:74px;font-weight:800;letter-spacing:-.045em;line-height:1;white-space:nowrap}
p{margin-top:20px;font-size:29px;font-weight:600;letter-spacing:-.02em;line-height:1.3}
.phone{position:absolute;left:662px;top:40px;width:288px;padding:9px;border-radius:50px;background:#000;box-shadow:0 0 0 2px #3a3a40,0 24px 60px #15070366}
.screen{position:relative;height:620px;overflow:hidden;border-radius:41px;background:#0E0E10}
.status{display:flex;justify-content:space-between;align-items:center;height:42px;padding:6px 22px 0 28px;color:#fff;font-size:14px;font-weight:600}
.status svg{width:44px}
.screen img{display:block;width:100%}
.watch{position:absolute;left:942px;top:222px;width:196px}
.strap{position:absolute;left:34px;width:128px;height:236px;background:#26262a}
.strap.up{bottom:50%;border-radius:22px 22px 0 0;mask:linear-gradient(transparent,#000 45%)}
.strap.down{top:50%;border-radius:0 0 22px 22px;mask:linear-gradient(#000 55%,transparent)}
.crown{position:absolute;right:-7px;top:62px;width:10px;height:36px;border-radius:4px;background:#3a3a40}
.case{position:relative;padding:12px;border-radius:52px;background:#000;box-shadow:0 0 0 3px #3a3a40,0 16px 40px #15070373}
.case img{display:block;width:100%;border-radius:38px}
</style><style>${fontFaces()}</style>
<main>
<div class="words">${icon}<h1>Plan Says Run</h1><p>A running plan that adapts to you.</p></div>
<div class="phone"><div class="screen"><div class="status"><span>9:41</span>${STATUS_ICONS}</div><img src="${phone}"></div></div>
<div class="watch"><div class="strap up"></div><div class="strap down"></div><div class="crown"></div><div class="case"><img src="${watch}"></div></div>
</main>`;
}

async function capturePhone(browser: Browser, url: string): Promise<Buffer> {
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    locale: 'en-IE',
    timezoneId: 'Europe/Berlin',
  });
  await page.addInitScript(() => Object.assign(window, { plansaysSkipSplash: true }));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(url);
  await page.getByRole('button', { name: 'Hide', exact: true }).click();
  await page.getByRole('button', { name: SHOWN_DAY }).click();
  await page.getByRole('heading', { level: 2, name: SHOWN_RUN }).waitFor();
  return page.screenshot({ animations: 'disabled' });
}

async function main(): Promise<void> {
  // Imported here: Playwright's import fails inside a unit test
  const { chromium } = await import('@playwright/test');
  const { createServer } = await import('vite');
  const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
  const IMAGES = join(APP, '../../docs/images');
  const server = await createServer({ root: APP, mode: 'demo', server: { port: 5182 } });
  const browser = await chromium.launch();
  try {
    await server.listen();
    const url = server.resolvedUrls?.local[0];
    if (url === undefined) throw new Error('The demo has no local address');
    const phone = dataUrl('image/png', await capturePhone(browser, url));
    const watch = dataUrl('image/png', readFileSync(join(IMAGES, 'watch.png')));
    const page = await browser.newPage({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 2,
    });
    await page.setContent(heroHtml({ phone, watch }));
    await page.evaluate(() => document.fonts.ready);
    writeFileSync(join(IMAGES, 'hero.png'), await page.screenshot({ omitBackground: true }));
  } finally {
    await browser.close();
    await server.close();
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
