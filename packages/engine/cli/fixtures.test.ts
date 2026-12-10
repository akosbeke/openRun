/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { RUNNERS } from '../src/fixtures/runners.js';

describe('fixture files', () => {
  for (const [name, request] of Object.entries(RUNNERS)) {
    it(`${name}.json matches its runner`, () => {
      const file = new URL(`../fixtures/${name}.json`, import.meta.url);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(request);
    });
  }
});
