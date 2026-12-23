import { html, page, raw } from './html.js';

describe('html', () => {
  it('escapes markup and quotes in every interpolation', () => {
    const name = `<script>alert("x")</script>'&`;
    expect(html`<p title="${name}">${name}</p>`.value).toBe(
      '<p title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39;&amp;">' +
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39;&amp;</p>',
    );
  });

  it('keeps trusted fragments and nested templates as they are', () => {
    expect(html`<div>${raw('<b>x</b>')}${html`<i>${'<'}</i>`}</div>`.value).toBe(
      '<div><b>x</b><i>&lt;</i></div>',
    );
  });

  it('joins lists and leaves out empty values', () => {
    const items = ['<a>', html`<li>b</li>`];
    expect(html`${items}${undefined}${null}${false}`.value).toBe('&lt;a&gt;<li>b</li>');
    expect(html`${0}`.value).toBe('0');
  });

  it('wraps a body in a page with an escaped title', () => {
    const doc = page('hu', '<Sign in>', html`<main>x</main>`).value;
    expect(doc.startsWith('<!doctype html>')).toBe(true);
    expect(doc).toContain('<html lang="hu">');
    expect(doc).toContain('<title>&lt;Sign in&gt; · Plan Says Run</title>');
    expect(doc).toContain('<main>x</main>');
    expect(doc).toMatch(/<link rel="stylesheet" href="\/style.css"/);
  });
});
