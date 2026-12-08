const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('real Markdown renderer encodes raw HTML and blocks script URL schemes, preserving ordinary links', async () => {
  const { default: ReactMarkdown } = await import('react-markdown');
  const html = renderToStaticMarkup(React.createElement(ReactMarkdown, null,
    '<img src=x onerror=alert(1)>\n\n[unsafe](javascript:alert(1))\n\n[safe](https://example.com)'));
  assert.doesNotMatch(html, /<img[^>]*onerror=/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /href="https:\/\/example.com"/);
});
