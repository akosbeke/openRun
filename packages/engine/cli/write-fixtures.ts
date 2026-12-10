/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { RUNNERS } from '../src/fixtures/runners.js';

for (const [name, request] of Object.entries(RUNNERS)) {
  const file = new URL(`../../fixtures/${name}.json`, import.meta.url);
  writeFileSync(file, `${JSON.stringify(request, null, 2)}\n`);
}
