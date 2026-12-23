import { entriesOf } from '../src/entries.js';
import { textFor } from '../src/text.js';
import { REVIEWS, main, reviewPage, rowsOf } from './review.js';
import { SECTIONS } from './review.sections.js';

const languages = Object.keys(REVIEWS) as (keyof typeof REVIEWS)[];

describe.each(languages)('the review list: %s', (language) => {
  const rows = rowsOf(language);
  const page = reviewPage(language);

  it('has every entry once, numbered from 1 in the order of the page', () => {
    expect(rows.map((r) => r.entry).sort()).toEqual([...entriesOf(textFor('en')).keys()].sort());
    expect([...page.matchAll(/<li id="r(\d+)"/g)].map(([, n]) => Number(n))).toEqual(
      rows.map((_, i) => i + 1),
    );
  });

  it('has no section, and no part of one, without a row', () => {
    const empty = Object.values(SECTIONS)
      .flat()
      .filter((part) => !rows.some((r) => r.entry === part || r.entry.startsWith(`${part}.`)));
    expect(empty).toEqual([]);
    expect(Object.keys(SECTIONS).filter((id) => !rows.some((r) => r.section === id))).toEqual([]);
  });

  it('needs no script and nothing from the network', () => {
    expect(page).not.toMatch(/<script|<link|<img|@import|url\(/);
    expect(page).not.toMatch(/(?:src|href)="(?!#)/);
  });
});

it('shows a row by its number, with the English and the translation', () => {
  const row = rowsOf('hu').find((r) => r.entry === 'adjust.proposal.changesInWeek');
  expect(row?.pairs.slice(0, 2)).toEqual([
    { english: 'Week 1 changes', translated: 'Az 1. hét változásai' },
    { english: 'Week 2 changes', translated: 'A 2. hét változásai' },
  ]);
  expect(reviewPage('hu')).toContain(
    `<li id="r${row?.number}" data-entry="adjust.proposal.changesInWeek"><span class="number">${row?.number}</span>`,
  );
});

it('starts with the rows to look at first, each with another way to say it', () => {
  const { firstTitle, or, unsure } = REVIEWS.hu;
  const [, first = ''] = reviewPage('hu').split(/<section id="[^"]*">/);
  expect(first.startsWith(`<h2>${firstTitle}</h2>`)).toBe(true);
  expect([...first.matchAll(/<b>(.*?)<\/b> ([^<]*)/g)].map(([, b, other]) => [b, other])).toEqual(
    unsure.map((row) => [`${or}:`, row.or]),
  );
});

it('says how to call it for a language without a list', () => {
  const errors: string[] = [];
  const write = () => {
    throw new Error('nothing to write');
  };
  expect(main(['en'], write, undefined, (s) => errors.push(s))).toBe(1);
  expect(main([], write, undefined, (s) => errors.push(s))).toBe(1);
  const usage = `usage: text:review -- <${languages.join(' | ')}>`;
  expect(errors).toEqual([usage, usage]);
});
