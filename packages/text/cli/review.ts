/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { entriesOf } from '../src/entries.js';
import { LANGUAGE_NAMES } from '../src/languages.js';
import type { Language } from '../src/languages.js';
import { textFor } from '../src/text.js';
import { GERMAN } from './review.de.js';
import { HUNGARIAN } from './review.hu.js';
import { SECTIONS } from './review.sections.js';
import type { ReviewWords, SectionId } from './review.sections.js';

type Translation = Exclude<Language, 'en'>;

export const REVIEWS: Record<Translation, ReviewWords> = { hu: HUNGARIAN, de: GERMAN };

type Pair = { readonly english: string; readonly translated: string };
export type Row = {
  readonly number: number;
  readonly entry: string;
  readonly section: SectionId;
  readonly pairs: readonly Pair[];
};

const SECTION_IDS = Object.keys(SECTIONS) as SectionId[];

function sectionOf(entry: string): SectionId {
  let found: { id: SectionId; length: number } | undefined;
  for (const id of SECTION_IDS) {
    for (const part of SECTIONS[id]) {
      if (entry !== part && !entry.startsWith(`${part}.`)) continue;
      if (found === undefined || part.length > found.length) found = { id, length: part.length };
    }
  }
  if (found === undefined) throw new Error(`No section holds ${entry}`);
  return found.id;
}

// Two examples can give the same words
function pairsOf(entry: string, english: readonly string[], translated: readonly string[]): Pair[] {
  if (english.length !== translated.length) throw new Error(`Not the same texts: ${entry}`);
  const pairs = english.map((text, i) => ({ english: text, translated: translated[i] ?? '' }));
  return pairs.filter(
    (p, i) =>
      pairs.findIndex((q) => q.english === p.english && q.translated === p.translated) === i,
  );
}

// Every entry, numbered by its place, so that a number stays when a text changes
export function rowsOf(language: Translation): Row[] {
  const translated = entriesOf(textFor(language));
  const entries = [...entriesOf(textFor('en'))].map(([entry, english]) => ({
    entry,
    section: sectionOf(entry),
    pairs: pairsOf(entry, english, translated.get(entry) ?? []),
  }));
  return SECTION_IDS.flatMap((id) => entries.filter((e) => e.section === id)).map((e, i) => ({
    number: i + 1,
    ...e,
  }));
}

const escaped = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const STYLE = `
:root {
  color-scheme: light dark;
  --page: light-dark(#fff, #16181b);
  --text: light-dark(#15181c, #f1f3f5);
  --quiet: light-dark(#5d6671, #a3acb6);
  --line: light-dark(#e2e6ea, #30353b);
  --accent: light-dark(#0a5fb4, #7dbbff);
  --other: light-dark(#eef5fc, #1e2b39);
}
* { box-sizing: border-box; }
body {
  margin: 0 auto; padding: 24px 16px 64px; max-width: 1120px;
  background: var(--page); color: var(--text);
  font: 17px/1.45 system-ui, sans-serif; overflow-wrap: anywhere;
}
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 12px; }
h2 {
  position: sticky; top: 0; margin: 48px 0 0; padding: 12px 0; font-size: 21px; line-height: 1.25;
  background: var(--page); border-bottom: 2px solid var(--text);
}
p { margin: 0 0 12px; max-width: 68ch; }
a { color: var(--accent); }
nav ul { margin: 0; padding: 0; list-style: none; columns: 17em; }
nav li { padding: 5px 0; break-inside: avoid; }
summary { padding: 8px 0; font-weight: 600; cursor: pointer; }
.intro { margin-top: 12px; }
.rows { margin: 0; padding: 0; list-style: none; }
.rows > li {
  display: grid; grid-template-columns: 48px minmax(0, 1fr);
  padding: 12px 0; border-bottom: 1px solid var(--line); scroll-margin-top: 56px;
}
.rows > li:target { background: var(--other); }
.number { color: var(--quiet); font-size: 14px; line-height: 21px; font-variant-numeric: tabular-nums; }
a.number { color: var(--accent); }
.pair + .pair { margin-top: 10px; }
.pair > *, .other { white-space: pre-line; }
.english { color: var(--quiet); font-size: 14px; line-height: 21px; }
.translated { font-weight: 500; }
.other { margin-top: 6px; padding: 6px 10px; border-radius: 6px; background: var(--other); }
.other b { font-weight: 600; color: var(--accent); }
.note { margin-top: 6px; color: var(--quiet); font-size: 14px; }
@media (min-width: 760px) {
  .pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; }
  .english { font-size: 15px; line-height: 24.65px; }
  .number { line-height: 24.65px; }
  .beside { margin-left: calc(50% + 16px); }
}
`;

// One file that needs nothing else: no script, no network
export function reviewPage(language: Translation): string {
  const words = REVIEWS[language];
  const rows = rowsOf(language);

  const pair = ({ english, translated }: Pair): string =>
    `<div class="pair"><div class="english" lang="en">${escaped(english)}</div><div class="translated">${escaped(translated)}</div></div>`;

  const row = ({ number, entry, pairs }: Row): string =>
    `<li id="r${number}" data-entry="${escaped(entry)}"><span class="number">${number}</span><div>${pairs.map(pair).join('')}</div></li>`;

  const unsure = ({ entry, english, or, note }: ReviewWords['unsure'][number]): string => {
    const found = rows.find((r) => r.entry === entry);
    if (found === undefined) throw new Error(`No entry ${entry}`);
    const said = found.pairs.filter((p) => english === undefined || p.english === english);
    const [only] = said;
    if (only === undefined || said.length > 1) throw new Error(`Not one text of ${entry}`);
    if (only.translated === or) throw new Error(`${entry} already says "${or}"`);
    const where = words.sections[found.section];
    return `<li><a class="number" href="#r${found.number}">${found.number}</a><div>${pair(only)}<div class="beside"><div class="other"><b>${escaped(words.or)}:</b> ${escaped(or)}</div><div class="note">${escaped(note === undefined ? where : `${where}. ${note}`)}</div></div></div></li>`;
  };

  const section = (id: string, title: string, items: readonly string[], intro = ''): string =>
    `<section id="${id}"><h2>${escaped(title)}</h2>${intro}<ol class="rows">${items.join('\n')}</ol></section>`;

  const first = section(
    'first',
    words.firstTitle,
    words.unsure.map(unsure),
    `<p class="intro">${escaped(words.firstIntro)}</p>`,
  );
  const sections = SECTION_IDS.map((id) =>
    section(id, words.sections[id], rows.filter((r) => r.section === id).map(row)),
  );
  const links = [
    `<li><a href="#first">${escaped(words.firstTitle)}</a></li>`,
    ...SECTION_IDS.map((id) => `<li><a href="#${id}">${escaped(words.sections[id])}</a></li>`),
  ];

  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaped(words.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${escaped(words.title)}</h1>
${words.intro.map((p) => `<p>${escaped(p)}</p>`).join('\n')}
<nav><details><summary>${escaped(words.contents)}</summary><ul>${links.join('')}</ul></details></nav>
<main>
${[first, ...sections].join('\n')}
</main>
</body>
</html>
`;
}

const isTranslation = (language: string | undefined): language is Translation =>
  language !== undefined && Object.hasOwn(REVIEWS, language);

// Returns the exit code
export function main(
  [language]: readonly string[],
  write: (language: Translation, page: string) => string,
  print: (s: string) => void = console.log,
  printError: (s: string) => void = console.error,
): number {
  if (!isTranslation(language)) {
    printError(`usage: text:review -- <${Object.keys(REVIEWS).join(' | ')}>`);
    return 1;
  }
  const path = write(language, reviewPage(language));
  print(`${LANGUAGE_NAMES[language]}: ${rowsOf(language).length} rows in ${path}`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2), (language, page) => {
    // Beside the compiled files, which git ignores
    const path = fileURLToPath(new URL(`../review-${language}.html`, import.meta.url));
    writeFileSync(path, page);
    return path;
  });
}
