/// <reference types="node" />
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import ts from 'typescript';
import { entriesOf } from './entries.js';
import { LANGUAGES, textFor } from './text.js';

const languages = Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[];

// How a value is read aloud, which decides its ending, and the names in every case: grammar.test.ts of
// Hungarian and German
const NOT_TEXT_FILES = ['grammar.ts'];

const NOT_TEXT = new Set([
  // Codes that are not the argument of a call
  'dayMonth',
  'dayMonthYear',
  'link',
  'optional',
  'other',
  'strong',
  // The region of a format
  'en-GB',
  'en-…',
  'de',
  'de-…',
  // What only a developer reads
  'Not a month: …',
  'reason.code',
  'is not a known reason code',
]);

// Names a style, a code or a pattern, such as f.date(date, 'short')
const isCodeArgument = (node: ts.StringLiteralLike): boolean =>
  ts.isCallExpression(node.parent) && /^-?\p{Ll}[\p{L}]*$|\\/u.test(node.text);

const COMPARED = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.InKeyword,
]);

type Said = { readonly text: string; readonly pieces: readonly string[] };

// The texts written in a file. The pieces of a template stand around its values
function textsIn(file: ts.SourceFile): Said[] {
  const texts: Said[] = [];
  const add = (...pieces: string[]) => texts.push({ text: pieces.join('…'), pieces });
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isCaseClause(node)) return node.statements.forEach(visit);
    if (ts.isPropertyAssignment(node)) return visit(node.initializer);
    if (ts.isElementAccessExpression(node)) return visit(node.expression);
    if (ts.isBinaryExpression(node) && COMPARED.has(node.operatorToken.kind)) return;
    if (ts.isStringLiteralLike(node) && !isCodeArgument(node)) add(node.text);
    if (ts.isTemplateExpression(node)) {
      add(node.head.text, ...node.templateSpans.map((s) => s.literal.text));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return texts.filter(({ text }) => /\p{L}/u.test(text) && !NOT_TEXT.has(text));
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Whole words in one line. In any case, as a sentence starts with a capital
function patternOf({ text, pieces }: Said): RegExp {
  const start = /^\p{L}/u.test(text) ? '(?<!\\p{L})' : '';
  const end = /\p{L}$/u.test(text) ? '(?!\\p{L})' : '';
  return new RegExp(`${start}${pieces.map(escaped).join('.+?')}${end}`, 'iu');
}

describe.each(languages)('every text written for a language: %s', (language) => {
  const root = new URL(`./${language}/`, import.meta.url);
  const names = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !NOT_TEXT_FILES.includes(f),
  );
  const codeOf = (name: string) => readFileSync(new URL(name, root), 'utf8');

  it('is in an entry, said with one of its examples', () => {
    const lines = [...new Set([...entriesOf(textFor(language)).values()].flat())].join('\n');
    const unsaid = names.flatMap((name) => {
      const file = ts.createSourceFile(name, codeOf(name), ts.ScriptTarget.Latest, true);
      return textsIn(file)
        .filter((said) => !patternOf(said).test(lines))
        .map(({ text }) => `${name}: ${text}`);
    });
    expect(unsaid).toEqual([]);
  });

  // The test of a file that uses it can also say its texts
  it('has literal tests, beside its file or a file that uses it', () => {
    const isTested = (name: string) => existsSync(new URL(name.replace(/\.ts$/, '.test.ts'), root));
    const tested = names.filter(isTested);
    const untested = names.filter(
      (name) =>
        !isTested(name) &&
        !tested.some((user) => codeOf(user).includes(`/${basename(name, '.ts')}.js'`)),
    );
    expect(names).not.toEqual([]);
    expect(untested).toEqual([]);
  });
});
