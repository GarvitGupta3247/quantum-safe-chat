// Chat formatting must never let a message inject markup, and the composer backdrop must keep every
// character so it lines up with the textarea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatEditorHtml, formatMessageHtml } from '../../src/format.js';

const textOf = (html) => html.replace(/<[^>]*>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('bold, italic, strikethrough, code and blocks', () => {
  assert.equal(formatMessageHtml('hi *there*'), 'hi <strong>there</strong>');
  assert.equal(formatMessageHtml('_soft_ and ~gone~'), '<em>soft</em> and <s>gone</s>');
  assert.equal(formatMessageHtml('run `npm *test*`'), 'run <code>npm *test*</code>');
  assert.equal(formatMessageHtml('*_both_*'), '<strong><em>both</em></strong>');
  assert.equal(formatMessageHtml('```\nline 1\nline 2\n```'), '<code class="fmt-pre">line 1\nline 2</code>');
  assert.equal(formatMessageHtml('*multi word bold*!'), '<strong>multi word bold</strong>!');
});

test('things that only look like markers stay plain', () => {
  for (const text of ['snake_case_name', '5 * 3 * 2', '* not bold *', '**', 'a*b*c', '*open\nclose*', 'price: 3*4', '~', '``']) {
    assert.equal(formatMessageHtml(text), text.replace(/&/g, '&amp;'), text);
  }
});

test('no markup injection through text, markers, or nesting', () => {
  const attacks = [
    '<img src=x onerror=alert(1)>',
    '*<script>alert(1)</script>*',
    '_"><svg onload=alert(1)>_',
    '`</code><script>x</script>`',
    '```</code><iframe src=//evil>```',
    "*a' onmouseover='x*",
    '~<a href="javascript:alert(1)">x</a>~',
  ];
  for (const text of attacks) {
    for (const html of [formatMessageHtml(text), formatEditorHtml(text)]) {
      const tags = html.match(/<\/?([a-z]+)/g) ?? [];
      for (const tag of tags) assert.match(tag, /^<\/?(strong|em|s|code|span)$/, `${text} -> ${html}`);
      assert.doesNotMatch(html, /<(?!\/?(strong|em|s|code|span)[ >])/);
      assert.doesNotMatch(html.replace(/<span class="fmt-[a-z]+">|<code class="fmt-pre">/g, ''), /<[a-z]+ /, 'only fixed class attributes');
    }
  }
});

test('the composer backdrop keeps every character, in order', () => {
  const alphabet = ['a', 'b', ' ', '\n', '*', '_', '~', '`', '<', '&', '"', "'", 'é', '😀'];
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let n = 0; n < 2000; n += 1) {
    const length = Math.floor(random() * 40);
    let text = '';
    for (let i = 0; i < length; i += 1) text += alphabet[Math.floor(random() * alphabet.length)];
    const shown = textOf(formatEditorHtml(text));
    assert.equal(text.endsWith('\n') ? shown.slice(0, -1) : shown, text, JSON.stringify(text));
  }
});
