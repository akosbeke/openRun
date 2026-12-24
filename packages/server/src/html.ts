import type { Language } from '@plansays/text';

export class Html {
  constructor(readonly value: string) {}
}

type Part = Html | string | number | boolean | null | undefined | readonly Part[];

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

function render(part: Part): string {
  if (part instanceof Html) return part.value;
  if (Array.isArray(part)) return part.map(render).join('');
  if (part === null || part === undefined || part === false) return '';
  return escapeHtml(String(part));
}

export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.reduce((out, s, i) => out + render(parts[i - 1]) + s));
}

export function raw(trusted: string): Html {
  return new Html(trusted);
}

export function page(language: Language, title: string, body: Html): Html {
  return html`<!doctype html>
    <html lang="${language}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>${title} · Plan Says Run</title>
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body>
        ${body}
      </body>
    </html> `;
}

export const STYLESHEET = `:root {
  --bg: #f3f3f1;
  --panel: #ffffff;
  --ink: #141416;
  --ink-2: #62626a;
  --line: #e3e3e0;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0e0e10;
    --panel: #1b1b1f;
    --ink: #ffffff;
    --ink-2: #a5a5ae;
    --line: #303036;
  }
}
body {
  margin: 0;
  padding: 24px 16px;
  background: var(--bg);
  color: var(--ink);
  font: 16px/1.4 -apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif;
}
main {
  max-width: 420px;
  margin: 0 auto;
  padding: 20px;
  background: var(--panel);
  border-radius: 16px;
}
label {
  display: block;
  margin: 12px 0 4px;
  color: var(--ink-2);
}
input,
select {
  box-sizing: border-box;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg);
  color: var(--ink);
  font: inherit;
}
fieldset {
  margin: 16px 0 0;
  padding: 0;
  border: 0;
}
legend {
  font-weight: 600;
}
button {
  margin: 16px 8px 0 0;
  padding: 10px 16px;
  border: 0;
  border-radius: 999px;
  background: var(--ink);
  color: var(--bg);
  font: inherit;
}
form.inline {
  display: inline;
}
form.inline button {
  margin: 4px 4px 0 0;
  padding: 6px 12px;
}
.actions {
  margin-top: 16px;
}
main:has(table) {
  max-width: 720px;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: 8px 4px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
.error {
  color: #c4302b;
}
.hint {
  margin: 4px 0 0;
  color: var(--ink-2);
  font-size: 14px;
}
a {
  color: inherit;
}
`;

/**
 * Shows and runs each copy button: data-copy names the field, and data-copied is said in the
 * element after the button. Not navigator.clipboard, which a plain http address doesn't have.
 */
export const COPY_SCRIPT = `for (const button of document.querySelectorAll('button[data-copy]')) {
  const field = document.getElementById(button.dataset.copy);
  button.hidden = false;
  button.addEventListener('click', () => {
    field.focus();
    field.setSelectionRange(0, field.value.length);
    if (document.execCommand('copy')) {
      button.nextElementSibling.textContent = button.dataset.copied;
    }
  });
}
`;
