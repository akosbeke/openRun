import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { anchorOf } from '../app/scripts/markdown.ts';

const LIST = new URL('../../docs/FEATURES.md', import.meta.url);
const ON_GITHUB = 'https://github.com/akosbeke/plan-says-run/blob/release/docs/FEATURES.md';
const PLACE = '<!-- docs/FEATURES.md -->';

const escaped = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

const refuse = (text: string): never => {
  throw new Error(`docs/FEATURES.md has Markdown that the website can't show: ${text}`);
};

const BOLD = /\*\*([^*]+)\*\*/g;
const LINK = /(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(text: string): string {
  if (/[*`|[\]]/.test(text.replace(BOLD, '').replace(LINK, ''))) refuse(text);
  return escaped(text)
    .replace(BOLD, '<strong>$1</strong>')
    .replace(LINK, (_, label: string, to: string) => {
      return `<a href="${new URL(to, ON_GITHUB).href}">${label}</a>`;
    });
}

// A paragraph or a list
function block(text: string): string {
  if (/^(#|>|\d+\. )/.test(text)) refuse(text);
  if (!text.startsWith('- ')) return `<p>${inline(text.replace(/\s+/g, ' '))}</p>`;
  const items = text
    .slice(2)
    .split('\n- ')
    .map((item) => `<li>${inline(item.replace(/\s+/g, ' '))}</li>`);
  return `<ul>${items.join('')}</ul>`;
}

const blocks = (text: string): string =>
  text
    .trim()
    .split(/\n{2,}/)
    .map(block)
    .join('');

// The title and what stands under it, the contents, and a section for each "## " group
export function featuresHtml(markdown: string): string {
  const [top = '', ...groups] = markdown.split(/^## /m);
  const [, title = '', intro = ''] = /^# (.+)\n([^]*)$/.exec(top) ?? refuse(top);
  const sections = groups.map((group) => {
    const end = group.indexOf('\n');
    const name = group.slice(0, end);
    return { id: anchorOf(name), name: inline(name), body: blocks(group.slice(end)) };
  });
  const contents = sections.map(({ id, name }) => `<li><a href="#${id}">${name}</a></li>`);
  return [
    `<div class="list-intro"><h1>${inline(title)}</h1>${blocks(intro)}</div>`,
    `<nav class="contents" aria-label="Contents"><ul>${contents.join('')}</ul></nav>`,
    ...sections.map(
      ({ id, name, body }) =>
        `<section class="group" id="${id}"><h2>${name}</h2><div>${body}</div></section>`,
    ),
  ].join('\n');
}

export const featuresPage = (): Plugin => ({
  name: 'features-page',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace(PLACE, () => featuresHtml(readFileSync(LIST, 'utf8'))),
  },
});
