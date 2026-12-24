// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OFFERED, textFor } from '@plansays/text';
import { expect, it } from 'vitest';
import { FORMATS } from '../src/lib/nativeLanguage';

const ios = fileURLToPath(new URL('../ios/App/', import.meta.url));
const read = (path: string) => readFileSync(ios + path, 'utf8');
const infoPlist = read('App/Info.plist');
const project = read('App.xcodeproj/project.pbxproj');

it.each(OFFERED)('asks for access in the words of the text package: %s', (language) => {
  const path = `App/${language}.lproj/InfoPlist.strings`;
  expect(existsSync(ios + path)).toBe(true);
  const texts = [...read(path).matchAll(/^(\w+) = "(.*)";$/gm)].map(([, key, text]) => [key, text]);
  expect(texts).toEqual([
    ['NSCalendarsFullAccessUsageDescription', textFor(language).calendar.purpose],
    ['NSHealthShareUsageDescription', textFor(language).health.purpose],
  ]);
});

it('has no other permission text, and falls back to English', () => {
  const texts = infoPlist.matchAll(/<key>(\w+UsageDescription)<\/key>\s*<string>(.*)<\/string>/g);
  expect([...texts].map(([, key, text]) => [key, text])).toEqual([
    ['NSCalendarsFullAccessUsageDescription', textFor('en').calendar.purpose],
    ['NSHealthShareUsageDescription', textFor('en').health.purpose],
  ]);
  expect(infoPlist).toMatch(/<key>CFBundleDevelopmentRegion<\/key>\s*<string>en<\/string>/);
});

it('lists every language in the Xcode project, and puts the texts in the app', () => {
  const regions = /knownRegions = \(([^)]*)\)/.exec(project)?.[1]?.match(/\w+/g);
  expect(regions?.filter((region) => region !== 'Base').sort()).toEqual([...OFFERED].sort());
  // The file of each language, by its id in the project
  const files = [
    ...project.matchAll(/(\w+) \/\* .* \*\/ = {.*path = (\w+)\.lproj\/InfoPlist\.strings;/g),
  ];
  const inApp = /InfoPlist\.strings \*\/ = {\s*isa = PBXVariantGroup;\s*children = \(([^)]*)\)/
    .exec(project)?.[1]
    ?.match(/\w+(?= \/\*)/g)
    ?.map((id) => files.find(([, file]) => file === id)?.[2]);
  expect(inApp?.sort()).toEqual([...OFFERED].sort());
  expect(project).toContain('/* InfoPlist.strings in Resources */,');
});

it('has the English notification in iOS until the app has handed over its words', () => {
  const swift = readFileSync(
    `${ios}../../../capacitor-watch/ios/Sources/PlansaysCapacitorWatch/LanguageStore.swift`,
    'utf8',
  );
  const { title, body } = textFor('en').health.notification.missedRuns;
  expect(swift).toContain(`title: "${title}"`);
  expect(swift).toContain(`body: "${body('{time}', '{day}')}"`);
  const { dayFormat, timeFormat } = FORMATS.en;
  expect(swift).toContain(`dayFormat: "${dayFormat}", timeFormat: "${timeFormat}"`);
});
