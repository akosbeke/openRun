import { readFileSync } from 'node:fs';
import { iosVersionConfig } from './iosVersion';

it.each([
  ['the number of commits', 231, 231],
  ['build 1 without git', undefined, 1],
])('gives the iPhone app the product version and %s', (_, commits, build) => {
  expect(iosVersionConfig('1.0.0', commits)).toBe(
    `MARKETING_VERSION = 1.0.0\nCURRENT_PROJECT_VERSION = ${build}\n`,
  );
});

it('leaves the version of the App target to the xcconfig files', () => {
  // Vitest runs in packages/app. A value in the project file would win over them
  const project = readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8');
  // Debug and Release of the two test targets and the seeder
  expect(project.match(/MARKETING_VERSION =/g)).toHaveLength(6);
  expect(project.match(/CURRENT_PROJECT_VERSION =/g)).toHaveLength(6);
});

it('has a version to fall back on, before the file that ios:sync writes', () => {
  // The last value counts
  expect(readFileSync('ios/App/Signing.xcconfig', 'utf8')).toContain(
    'MARKETING_VERSION = 0.0.0\nCURRENT_PROJECT_VERSION = 1\n#include? "Version.local.xcconfig"\n',
  );
});
