import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { RACE_PLAN_ID } from '../src/demo/example';
import { DEMO_KEY } from '../src/demo/state';
import { DEMO_CODES, checkBuild } from './checkBuild';

let dist: string;
beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'openrun-dist-'));
  mkdirSync(join(dist, 'assets'));
});
afterEach(() => rmSync(dist, { recursive: true }));

const write = (file: string, content: string) => writeFileSync(join(dist, file), content);

it('accepts a build without the demo', () => {
  write('index.html', '<script src="/assets/app.js"></script>');
  write('assets/app.js', 'start("openrun.plan")');
  expect(() => checkBuild(dist)).not.toThrow();
});

it('looks for the values that the demo has', () => {
  expect(DEMO_CODES).toEqual([DEMO_KEY, RACE_PLAN_ID]);
});

it.each(DEMO_CODES)('refuses %s in any file, naming the file', (code) => {
  write('assets/app.js', 'start()');
  write('assets/launch.js', `save("${code}")`);
  expect(() => checkBuild(dist)).toThrow(`${join('assets', 'launch.js')} has ${code}`);
});

it('refuses a build without JavaScript, which would have nothing to check', () => {
  write('index.html', '');
  expect(() => checkBuild(dist)).toThrow('has no JavaScript');
});

it('refuses a folder that is not there', () => {
  expect(() => checkBuild(join(dist, 'missing'))).toThrow('ENOENT');
});
