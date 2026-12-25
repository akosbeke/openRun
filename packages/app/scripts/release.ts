/// <reference types="node" />
// Publishes the root package.json's version when CHANGELOG.md has notes for it: the tag, the
// release branch and the GitHub release. Safe to repeat: it only does what is missing.
// CI runs it without npm ci, so it imports nothing that has to be installed.
// Runs with Node 24. Only CI runs it without --dry-run: node packages/app/scripts/release.ts --dry-run
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export type Section = { version: string; date: string; notes: string };

export type State = {
  version: string;
  notes: string | undefined;
  head: string;
  // All v* tags
  tags: string[];
  // The commit of v<version>
  tagCommit: string | undefined;
  // The commit of origin/release
  branchCommit: string | undefined;
  // branchCommit is an ancestor of the commit to release
  branchIsBehind: boolean;
  // The GitHub release exists
  released: boolean;
};

export type Step = { do: 'tag' | 'branch'; commit: string } | { do: 'release' };

export function compareVersions(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

const badHeading = (heading: string) =>
  new Error(`CHANGELOG.md: "${heading}" is not like "## 1.0.0 - 2026-12-31"`);

export function sections(changelog: string): Section[] {
  const text = changelog.replaceAll('\r\n', '\n');
  // Such as "##1.0.0", which would pass for text and publish nothing
  const mistyped = /^(?!## )#+ *v?\d+\.\d+\.\d+.*/m.exec(text)?.[0];
  if (mistyped !== undefined) throw badHeading(mistyped);
  return text
    .split(/^(?=## )/m)
    .filter((part) => part.startsWith('## '))
    .map((part) => {
      const [heading = '', ...lines] = part.split('\n');
      const [, version, date] = /^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})$/.exec(heading) ?? [];
      if (version === undefined || date === undefined) {
        throw badHeading(heading);
      }
      return { version, date, notes: lines.join('\n').trim() };
    });
}

export function stepsFor(state: State): Step[] {
  const { version, notes, head, tags, tagCommit, branchCommit, branchIsBehind, released } = state;
  if (notes === undefined) return [];
  const steps: Step[] = [];
  if (tagCommit === undefined) {
    const newer = tags.find(
      (tag) => /^v\d+\.\d+\.\d+$/.test(tag) && compareVersions(tag.slice(1), version) > 0,
    );
    if (newer) throw new Error(`Can't release ${version}: ${newer} is already released`);
    steps.push({ do: 'tag', commit: head });
  }
  // A run that broke after the tag is finished on the tag's commit
  const commit = tagCommit ?? head;
  if (branchCommit !== commit) {
    if (branchCommit !== undefined && !branchIsBehind) {
      throw new Error(
        `Can't release ${version}: release is at ${branchCommit}, which is not behind ${commit}`,
      );
    }
    steps.push({ do: 'branch', commit });
  }
  if (!released) steps.push({ do: 'release' });
  return steps;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function run(command: 'git' | 'gh', args: string[], input = ''): string {
  return execFileSync(command, args, { cwd: root, encoding: 'utf8', input }).trim();
}

function isAncestor(commit: string, of: string): boolean {
  try {
    run('git', ['merge-base', '--is-ancestor', commit, of]);
    return true;
  } catch (error) {
    // 1 means no, anything else is a failure
    if ((error as { status?: unknown }).status === 1) return false;
    throw error;
  }
}

function readState(version: string, notes: string): State {
  run('git', ['fetch', '--tags', 'origin']);
  const tag = `v${version}`;
  const tags = run('git', ['tag', '--list', 'v*']).split('\n');
  const head = run('git', ['rev-parse', 'HEAD']);
  const tagCommit = tags.includes(tag)
    ? run('git', ['rev-parse', `refs/tags/${tag}^{commit}`])
    : undefined;
  const branchCommit =
    run('git', ['ls-remote', 'origin', 'refs/heads/release']).split('\t')[0] || undefined;
  if (branchCommit) run('git', ['fetch', 'origin', 'refs/heads/release']);
  const releases = JSON.parse(
    run('gh', ['release', 'list', '--exclude-drafts', '--json', 'tagName', '--limit', '1000']),
  ) as { tagName: string }[];
  return {
    version,
    notes,
    head,
    tags,
    tagCommit,
    branchCommit,
    branchIsBehind: branchCommit !== undefined && isAncestor(branchCommit, tagCommit ?? head),
    released: releases.some(({ tagName }) => tagName === tag),
  };
}

function publish(step: Step, version: string, notes: string): void {
  if (step.do === 'tag') {
    run('git', ['push', 'origin', `${step.commit}:refs/tags/v${version}`]);
  } else if (step.do === 'branch') {
    run('git', ['push', 'origin', `${step.commit}:refs/heads/release`]);
  } else {
    const title = `Plan Says Run ${version}`;
    const args = ['--verify-tag', '--title', title, '--notes-file', '-'];
    run('gh', ['release', 'create', `v${version}`, ...args], notes);
  }
}

function main(): void {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const dryRun = values['dry-run'];
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    version: string;
  };
  const notes = sections(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).find(
    (section) => section.version === version,
  )?.notes;
  // An ordinary merge ends here, before anything touches the network
  if (notes === undefined) {
    console.log(`No notes for ${version}: nothing to release`);
    return;
  }
  const steps = stepsFor(readState(version, notes));
  if (steps.length === 0) console.log(`${version} is already released`);
  for (const step of steps) {
    const what = step.do === 'release' ? 'GitHub release' : `${step.do} at ${step.commit}`;
    console.log(`${dryRun ? 'Would publish' : 'Publishing'} ${version}: ${what}`);
    if (!dryRun) publish(step, version, notes);
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
